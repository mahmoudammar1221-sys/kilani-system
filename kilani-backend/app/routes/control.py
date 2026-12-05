from datetime import date, datetime, timedelta, timezone
from io import BytesIO
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from ..config import settings
from ..db import get_db
from ..models import (Account, Anomaly, Approval, ChatMessage, Customer, DivisionDay, Expense, Handover, Invoice, JournalEntry,
                      JournalLine, Purchase, StaffLocation, User)
from ..schemas import (CloseIn, ChatIn, DecisionIn, ExpenseIn, HandoverIn, PingIn, StampIn, TrackingIn)
from ..security import ROLE_LABELS, current_user, require
from ..services import accounting_rules as acc, anomaly_rules, audit, cards, closing, ledger, profit, reports
from ..services.pure_extras import tracking_state
from ..util import CAIRO, month_bounds, now_utc, today_cairo

router = APIRouter()


# ---------- الخزينة والمصروفات ----------
@router.post("/expenses", tags=["treasury"])
def add_expense(d: ExpenseIn, db: Session = Depends(get_db), u: User = Depends(require("acc"))):
    day = d.day or today_cairo()
    if d.scope == "special":
        inv = db.get(Invoice, d.invoice_id) if d.invoice_id else None
        if not inv or inv.kind != "special":
            raise HTTPException(422, "التكلفة الخاصة لازم تتربط بفاتورة خاصة")
    elif d.invoice_id:
        raise HTTPException(422, "الربط بفاتورة للتكاليف الخاصة بس")
    e = Expense(kind=d.kind, category=d.category, amount_c=d.amount_c, day=day, note=d.note, created_by=u.id, scope=d.scope, invoice_id=d.invoice_id)
    db.add(e)
    db.flush()
    ledger.post(db, acc.expense_entry(d.category, d.amount_c), day=day, memo=f"مصروف {d.category}", source_type="expense", source_id=e.id, user=u)
    audit.log(db, u, "expense.create", "expense", e.id, amount=d.amount_c, category=d.category)
    return {"id": e.id}


@router.get("/expenses", tags=["treasury"])
def list_expenses(month: str = Query(pattern=r"^\d{4}-\d{2}$"), scope: str = "all", db: Session = Depends(get_db), u: User = Depends(require("acc"))):
    y, m = map(int, month.split("-"))
    a, b = month_bounds(y, m)
    q = select(Expense).where(Expense.day >= a, Expense.day < b).order_by(Expense.day.desc(), Expense.id.desc())
    if scope in ("regular", "special"):
        q = q.where(Expense.scope == scope)
    return [{"id": e.id, "day": str(e.day), "kind": e.kind, "category": e.category, "amount_c": e.amount_c, "note": e.note,
             "scope": e.scope, "invoice_id": e.invoice_id, "driver_id": e.driver_id} for e in db.scalars(q)]


@router.get("/handovers", tags=["treasury"])
def list_handovers(day: date | None = None, db: Session = Depends(get_db), u: User = Depends(require("acc"))):
    rows = db.execute(select(Handover, User.name).join(User, User.id == Handover.rep_id).where(Handover.day == (day or today_cairo()))).all()
    return [{"id": h.id, "rep": n, "expected_c": h.expected_c, "received_c": h.received_c, "diff_c": h.expected_c - h.received_c} for h, n in rows]


@router.post("/handovers", tags=["treasury"])
def handover(d: HandoverIn, db: Session = Depends(get_db), u: User = Depends(require("acc"))):
    """استلام كاش المندوب آخر اليوم: المتوقع بيتحسب من الفواتير، والفرق بيتسجّل عجز/زيادة ويتعلّم شذوذ."""
    day = today_cairo()
    expected = closing.cash_expected(db, d.rep_id, day)
    h = Handover(rep_id=d.rep_id, day=day, expected_c=expected, received_c=d.received_c, received_by=u.id, note=d.note)
    db.add(h)
    db.flush()
    ledger.post(db, acc.handover_entry(d.received_c, expected), day=day, memo="استلام كاش مندوب", source_type="handover", source_id=h.id, user=u)
    diff = expected - d.received_c
    if diff:
        db.add(Anomaly(rule="cash_difference", severity="high" if diff > 0 else "mid", ref_type="handover", ref_id=str(h.id),
                       text=f"{'عجز' if diff > 0 else 'زيادة'} {abs(diff)/100:,.2f} ج في عهدة المندوب"))
    audit.log(db, u, "handover", "rep", d.rep_id, expected=expected, received=d.received_c)
    return {"id": h.id, "expected_c": expected, "received_c": d.received_c, "diff_c": diff}


@router.get("/treasury/summary", tags=["treasury"])
def treasury(day: date | None = None, db: Session = Depends(get_db), u: User = Depends(require("acc"))):
    day = day or today_cairo()
    tb = {r["code"]: r for r in ledger.trial_balance(db)["rows"]}
    exp = db.execute(select(Expense.category, func.sum(Expense.amount_c)).where(Expense.day == day).group_by(Expense.category)).all()
    return {"cash_c": tb.get("1000", {}).get("balance_c", 0), "reps_cash_custody_c": tb.get("1210", {}).get("balance_c", 0),
            "expenses_today": {k: int(v) for k, v in exp}}


# ---------- قفل اليوم (المندوب) ----------
@router.get("/rep/close/preview", tags=["closing"])
def close_preview(db: Session = Depends(get_db), u: User = Depends(require("rep"))):
    return closing.preview(db, u.id, today_cairo())


@router.post("/rep/close", tags=["closing"])
def close_day(d: CloseIn, db: Session = Depends(get_db), u: User = Depends(require("rep"))):
    """نافذة التأكيد في الواجهة بتعرض الكاش المفروض تسليمه وتنبّه إن مفيش رجوع؛ وهنا confirm=true إجباري."""
    return closing.close_day(db, u, u.id, today_cairo(), d.actual, d.confirm)


# ---------- تقفيل الشفت (إدارة المبيعات / المشتريات) ----------
@router.get("/closing/{division}/days", tags=["closing"])
def division_days(division: str, month: str = Query(pattern=r"^\d{4}-\d{2}$"), db: Session = Depends(get_db),
                  u: User = Depends(require("sales", "buy", "acc"))):
    """أيقونات الأيام: بتتولّد بس للأيام اللي عدّت (قبل النهارده)."""
    if division not in ("sales", "buy"):
        raise HTTPException(404, "إدارة غير معروفة")
    y, m = map(int, month.split("-"))
    a, b = month_bounds(y, m)
    b = min(b, today_cairo())            # النهارده نفسه مش بيظهر
    stamps = {r.day: r for r in db.scalars(select(DivisionDay).where(DivisionDay.division == division, DivisionDay.day >= a, DivisionDay.day < b))}
    if division == "sales":
        rows = db.execute(select(Invoice.day, func.count(Invoice.id), func.sum(Invoice.due_c), func.sum(Invoice.ret_deduct_c + Invoice.ret_replace_c),
                                 func.sum(Invoice.gift_value_c), func.count(Invoice.id).filter(Invoice.loc_ok.is_(False)))
                          .where(Invoice.day >= a, Invoice.day < b).group_by(Invoice.day)).all()
        data = {r[0]: {"count": r[1], "total_c": int(r[2] or 0), "returns_c": int(r[3] or 0), "gifts_c": int(r[4] or 0), "loc_bad": r[5]} for r in rows}
    else:
        rows = db.execute(select(Purchase.day, func.count(Purchase.id), func.sum(Purchase.total_c)).where(Purchase.day >= a, Purchase.day < b).group_by(Purchase.day)).all()
        data = {r[0]: {"count": r[1], "total_c": int(r[2] or 0)} for r in rows}
    out, d = [], a
    while d < b:
        s = stamps.get(d)
        out.append({"day": str(d), **data.get(d, {"count": 0, "total_c": 0}), "stamped": bool(s and s.acc_stamp_at), "comment": s.acc_comment if s else None})
        d += timedelta(days=1)
    return out


@router.post("/closing/{division}/days/{day}/stamp", tags=["closing"])
def stamp_day(division: str, day: date, d: StampIn, db: Session = Depends(get_db), u: User = Depends(require("acc"))):
    """ختم المحاسب: راجعت واستلمت."""
    if day >= today_cairo():
        raise HTTPException(409, "اليوم لسه ما خلصش")
    row = db.get(DivisionDay, (division, day)) or DivisionDay(division=division, day=day)
    row.acc_stamp_by, row.acc_stamp_at, row.acc_comment = u.id, now_utc(), d.comment
    db.add(row)
    if division == "buy":
        for p in db.scalars(select(Purchase).where(Purchase.day == day)):
            p.locked = True
    audit.log(db, u, "day.stamp", division, str(day))
    return {"ok": True}


# ---------- الاعتمادات ----------
@router.get("/approvals", tags=["approvals"])
def approvals(division: str | None = None, status: str = "pending", db: Session = Depends(get_db), u: User = Depends(require("acc", "sales", "buy"))):
    q = select(Approval).where(Approval.status == status).order_by(Approval.id.desc())
    if division:
        q = q.where(Approval.division == division)
    return [{"id": a.id, "division": a.division, "kind": a.kind, "text": a.text, "ref_type": a.ref_type, "ref_id": a.ref_id,
             "requested_at": a.requested_at, "status": a.status} for a in db.scalars(q)]


@router.post("/approvals/{aid}/decision", tags=["approvals"])
def decide(aid: int, d: DecisionIn, db: Session = Depends(get_db), u: User = Depends(require())):
    """الإدارة العامة بتعتمد الأمور الإدارية (عميل جديد، تجاوز حد، مشتريات خاصة)."""
    a = db.scalar(select(Approval).where(Approval.id == aid).with_for_update())
    if not a or a.status != "pending":
        raise HTTPException(404, "الاعتماد غير موجود أو اتقرر قبل كده")
    a.status, a.decided_by, a.decided_at = d.decision, u.id, now_utc()
    if a.ref_type == "customer":
        c = db.get(Customer, a.ref_id)
        if c:
            c.status = "active" if d.decision == "ok" else "rejected"
    audit.log(db, u, "approval." + d.decision, "approval", aid, kind=a.kind)
    return {"ok": True}


# ---------- التقارير ----------
@router.get("/reports/dashboard", tags=["reports"])
def dashboard(request: Request, mode: str = Query("month", pattern="^(day|month|year)$"), day: date | None = None,
              scope: str = Query("all", pattern="^(all|regular|special)$"), db: Session = Depends(get_db),
              u: User = Depends(require("acc", "sales", "buy"))):
    t = today_cairo()
    d = reports.dashboard(db, mode, day or t, t, scope)
    return d if profit.is_unlocked(db, u, request) else profit.mask_dashboard(d)


@router.get("/reports/card/{card}", tags=["reports"])
def card_detail(request: Request, card: str, mode: str = Query("month", pattern="^(day|month|year)$"), day: date | None = None,
                scope: str = Query("all", pattern="^(all|regular|special)$"), db: Session = Depends(get_db),
                u: User = Depends(require("acc", "sales", "buy"))):
    """شاشة تفاصيل الكارت: الرقم + اتحسب ازاي + اللي ورا الرقم. بتطلع من نفس حساب الكارت بالظبط."""
    if card not in cards.KEYS:
        raise HTTPException(404, "كارت غير معروف")
    if card == "profit" and not profit.is_unlocked(db, u, request):
        raise HTTPException(403, "كارت الربح مقفول — ادخل الباسورد")
    t = today_cairo()
    return cards.detail(db, card, mode, day or t, t, scope)


@router.get("/reports/special", tags=["reports"])
def special_report(request: Request, mode: str = Query("month", pattern="^(day|month|year)$"), day: date | None = None, db: Session = Depends(get_db),
                   u: User = Depends(require("acc", "sales", "buy"))):
    d = reports.special_summary(db, mode, day or today_cairo())
    return d if profit.is_unlocked(db, u, request) else profit.mask_special(d)


@router.get("/reports/gifts", tags=["reports"])
def gifts(mode: str = Query("month", pattern="^(day|month|year)$"), day: date | None = None, db: Session = Depends(get_db),
          u: User = Depends(require("acc", "sales", "buy"))):
    return reports.gifts_report(db, mode, day or today_cairo())


@router.get("/reports/export/{kind}", tags=["reports"])
def export(request: Request, kind: str, month: str = Query(pattern=r"^\d{4}-\d{2}$"), db: Session = Depends(get_db), u: User = Depends(require("acc", "sales", "buy"))):
    """تصدير Excel شهري للمبيعات والمشتريات والحسابات."""
    y, m = map(int, month.split("-"))
    a, b = month_bounds(y, m)
    fn = {"sales": reports.export_sales, "purchases": reports.export_purchases, "accounts": reports.export_accounts}.get(kind)
    if not fn:
        raise HTTPException(404, "نوع تقرير غير معروف")
    if (kind == "sales" and u.role == "buy") or (kind == "purchases" and u.role == "sales"):
        raise HTTPException(403, "مالكش صلاحية على التقرير ده")
    audit.log(db, u, "export", kind, month)
    data = fn(db, a, b, profit.is_unlocked(db, u, request)) if kind == "sales" else fn(db, a, b)
    return Response(data, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="{kind}-{month}.xlsx"'})


# ---------- المحاسبة ----------
@router.get("/accounting/trial-balance", tags=["accounting"])
def trial_balance(upto: date | None = None, db: Session = Depends(get_db), u: User = Depends(require("acc"))):
    return ledger.trial_balance(db, upto)


@router.get("/accounting/journal", tags=["accounting"])
def journal(limit: int = Query(100, le=500), db: Session = Depends(get_db), u: User = Depends(require("acc"))):
    out = []
    for e in db.scalars(select(JournalEntry).order_by(JournalEntry.id.desc()).limit(limit)):
        ls = db.execute(select(Account.code, Account.name, JournalLine.debit_c, JournalLine.credit_c).join(Account, Account.id == JournalLine.account_id).where(JournalLine.entry_id == e.id)).all()
        out.append({"id": e.id, "day": str(e.day), "memo": e.memo, "lines": [{"code": c, "name": n, "debit_c": d, "credit_c": cr} for c, n, d, cr in ls]})
    return out


@router.post("/accounting/anomalies/run", tags=["accounting"])
def run_anomalies(day: date | None = None, db: Session = Depends(get_db), u: User = Depends(require("acc"))):
    """بيفحص فواتير اليوم والعهدة ويسجّل التنبيهات (من غير تكرار)."""
    day = day or today_cairo()
    invs = [{"id": i.id, "no": i.no, "rep_id": i.rep_id, "customer_id": i.customer_id, "due_c": i.due_c, "created_at": i.created_at, "dist_m": i.dist_m}
            for i in db.scalars(select(Invoice).where(Invoice.day == day, Invoice.kind == "sales"))]
    hands = [{"id": h.id, "expected_c": h.expected_c, "received_c": h.received_c} for h in db.scalars(select(Handover).where(Handover.day == day))]
    per_rep = [{"rep_id": r, "sales_c": int(s or 0), "returns_c": int(rt or 0)} for r, s, rt in
               db.execute(select(Invoice.rep_id, func.sum(Invoice.gross_c), func.sum(Invoice.ret_deduct_c)).where(Invoice.day == day).group_by(Invoice.rep_id))]
    found = anomaly_rules.run_all(invs, hands, per_rep)
    added = 0
    for f in found:
        if not db.scalar(select(Anomaly.id).where(Anomaly.rule == f["rule"], Anomaly.ref_type == f["ref_type"], Anomaly.ref_id == str(f["ref_id"]))):
            db.add(Anomaly(rule=f["rule"], severity=f["severity"], ref_type=f["ref_type"], ref_id=str(f["ref_id"]), text=f["text"]))
            added += 1
    return {"found": len(found), "new": added}


@router.get("/accounting/anomalies", tags=["accounting"])
def anomalies(status: str = "open", db: Session = Depends(get_db), u: User = Depends(require("acc"))):
    return [{"id": a.id, "rule": a.rule, "severity": a.severity, "text": a.text, "ref_type": a.ref_type, "ref_id": a.ref_id, "status": a.status}
            for a in db.scalars(select(Anomaly).where(Anomaly.status == status).order_by(Anomaly.id.desc()))]


@router.patch("/accounting/anomalies/{aid}", tags=["accounting"])
def anomaly_status(aid: int, status: str, db: Session = Depends(get_db), u: User = Depends(require("acc"))):
    a = db.get(Anomaly, aid)
    if not a or status not in ("explained", "confirmed", "open"):
        raise HTTPException(422, "طلب غير صالح")
    a.status = status
    audit.log(db, u, "anomaly." + status, "anomaly", aid)
    return {"ok": True}


# ---------- التتبع ----------
@router.post("/tracking/toggle", tags=["tracking"])
def tracking_toggle(d: TrackingIn, db: Session = Depends(get_db), u: User = Depends(current_user)):
    """الموظف نفسه هو اللي بيشغّل/يقفل التتبع (وبيتسجّل)."""
    u.tracking_on = d.on
    audit.log(db, u, "tracking.on" if d.on else "tracking.off", "user", u.id)
    return {"on": u.tracking_on}


@router.post("/tracking/ping", tags=["tracking"])
def tracking_ping(d: PingIn, db: Session = Depends(get_db), u: User = Depends(current_user)):
    if not u.tracking_on:
        return {"stored": False}
    u.last_seen_at, u.last_lat, u.last_lng = now_utc(), d.lat, d.lng
    db.add(StaffLocation(user_id=u.id, lat=d.lat, lng=d.lng, acc_m=d.acc_m))
    return {"stored": True}


@router.get("/tracking/staff", tags=["tracking"])
def tracking_staff(db: Session = Depends(get_db), u: User = Depends(require("sales", "acc", "buy"))):
    now = now_utc()
    out = []
    for s in db.scalars(select(User).where(User.role.in_(("rep", "buy", "sales", "acc", "driver")), User.active.is_(True)).order_by(User.role, User.id)):
        if s.pass_hash is None:        # الكود اتولّد بس الموظف لسه ما فعّلش التطبيق
            st = {"state": "not_activated", "text": "لسه ما فعّلش التطبيق", "minutes": None}
        else:
            st = tracking_state(s.tracking_on, s.last_seen_at, now, settings.tracking_lost_after_min)
        out.append({"user_id": s.id, "name": s.name, "role": s.role, "role_label": ROLE_LABELS[s.role], "lat": s.last_lat, "lng": s.last_lng, **st})
    return out


@router.get("/tracking/heat", tags=["tracking"])
def tracking_heat(mode: str = "month", day: date | None = None, db: Session = Depends(get_db), u: User = Depends(require("sales", "acc"))):
    """نقاط الخريطة الحرارية (Leaflet): كثافة المبيعات حسب مكان العملاء + أماكن تواجد الموظفين."""
    a, b = reports.period(mode, day or today_cairo())
    rows = db.execute(select(Customer.lat, Customer.lng, func.sum(Invoice.gross_c - Invoice.ret_deduct_c)).join(Invoice, Invoice.customer_id == Customer.id)
                      .where(Invoice.day >= a, Invoice.day < b, Customer.lat.is_not(None)).group_by(Customer.id)).all()
    mx = max([float(r[2] or 0) for r in rows] + [1.0])
    return {"sales": [[r[0], r[1], round(float(r[2] or 0) / mx, 3)] for r in rows],
            "staff": tracking_staff(db, u)}


# ---------- الشات ----------
@router.get("/chat", tags=["chat"])
def chat_list(limit: int = Query(100, le=300), db: Session = Depends(get_db), u: User = Depends(current_user)):
    rows = db.execute(select(ChatMessage, User.name).join(User, User.id == ChatMessage.from_id).order_by(ChatMessage.id.desc()).limit(limit)).all()
    return [{"id": m.id, "from": n, "from_id": m.from_id, "kind": m.kind, "body": m.body, "voice_secs": m.voice_secs, "ts": m.ts} for m, n in reversed(rows)]


@router.post("/chat", tags=["chat"])
def chat_send(d: ChatIn, db: Session = Depends(get_db), u: User = Depends(current_user)):
    if d.kind == "text" and not (d.body or "").strip():
        raise HTTPException(422, "الرسالة فاضية")
    m = ChatMessage(from_id=u.id, kind=d.kind, body=d.body, voice_secs=d.voice_secs)
    db.add(m)
    db.flush()
    return {"id": m.id}
