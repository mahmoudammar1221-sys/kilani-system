"""إنشاء/تعديل الفاتورة: كل حاجة في Transaction واحدة (ACID) — فاتورة + أسطر + حركة مخزون + قيد محاسبي + تحديث العميل."""
from __future__ import annotations
from collections import defaultdict
from fastapi import HTTPException
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from . import scopes
from ..config import settings
from ..models import (Approval, Customer, Invoice, InvoiceLine, Product, RepDayClose, StockMovement, User, invoice_seq)
from ..schemas import InvoiceIn
from datetime import datetime
from ..util import today_cairo, CAIRO
from . import accounting_rules as acc, catalog, ledger, stock, audit, watch
from .anomaly_rules import haversine_m
from .invoice_calc import InvoiceError, Line, compute_invoice, limit_flags


REASON = {"sale": "sale", "gift": "gift", "return_replace": "replace"}   # نوع السطر → سبب حركة المخزون


def _err(code, msg):
    raise HTTPException(code, msg)


def _reverse_effects(db: Session, inv: Invoice, cust: Customer, user, day):
    """بيلغي تأثير فاتورة قديمة قبل إعادة حسابها (تعديل)."""
    cust.debt_c -= (inv.unpaid_c - inv.paid_to_old_c)
    cust.credit_c -= (inv.credit_added_c - inv.credit_used_c)
    if cust.debt_c < 0 or cust.credit_c < 0:
        _err(409, "مينفعش تعدّل الفاتورة دي: العميل اتعامل بعدها")
    loc = stock.MAIN if inv.kind == "special" else stock.loc_rep(inv.rep_id)
    for ln in db.scalars(select(InvoiceLine).where(InvoiceLine.invoice_id == inv.id)).all():
        if ln.kind in REASON:
            stock.move(db, ln.product_id, loc, ln.qty, "void_" + REASON[ln.kind], day, "invoice", inv.id)
    if inv.journal_entry_id:
        ledger.reverse_entry(db, inv.journal_entry_id, day=day, user=user, memo=f"تعديل فاتورة {inv.no}")
    for ln in db.scalars(select(InvoiceLine).where(InvoiceLine.invoice_id == inv.id)).all():
        db.delete(ln)
    for a in db.scalars(select(Approval).where(Approval.ref_type == "invoice", Approval.ref_id == inv.id,
                                               Approval.status == "pending")).all():
        db.delete(a)
    db.flush()


def create_or_edit(db: Session, user: User, d: InvoiceIn, invoice_id: int | None = None) -> tuple[Invoice, bool]:
    """بيرجّع (الفاتورة, هل_هي_مكررة). المكررة = نفس client_uuid اتبعتت قبل كده (مزامنة أوفلاين)."""
    if d.client_uuid and not invoice_id:
        dup = db.scalar(select(Invoice).where(Invoice.client_uuid == d.client_uuid))
        if dup:
            return dup, True
    special = d.kind == "special"
    if special:
        if user.role not in ("sales", "admin"):
            _err(403, "الفاتورة الخاصة من إدارة المبيعات بس")
        rep_id, location = None, stock.MAIN
    else:
        rep_id = user.id if user.role == "rep" else d.rep_id
        rep = db.get(User, rep_id) if rep_id else None
        if not rep or rep.role != "rep":
            _err(422, "لازم تحدد المندوب")
        location = stock.loc_rep(rep_id)
        stock.lock_rep(db, rep_id)
    day = today_cairo()
    if rep_id and db.scalar(select(RepDayClose.id).where(RepDayClose.rep_id == rep_id, RepDayClose.day == day)):
        _err(409, "اليوم اتقفل — مفيش فواتير أو تعديل بعد القفل")

    cust = db.scalar(select(Customer).where(Customer.id == d.customer_id).with_for_update())
    if not cust or cust.status == "rejected":
        _err(404, "العميل غير موجود")
    if user.role == "rep" and cust.rep_id not in catalog.rep_scope_ids(db, user):
        _err(403, "العميل ده مش على خطك")

    inv = None
    if invoice_id:
        inv = db.scalar(select(Invoice).where(Invoice.id == invoice_id).with_for_update())
        if not inv or inv.kind == "special" or inv.rep_id != rep_id:
            _err(404, "الفاتورة غير موجودة")
        if inv.locked or inv.day != day:
            _err(409, "الفاتورة مقفولة ومينفعش تتعدل")
        later = db.scalar(select(func.count(Invoice.id)).where(Invoice.customer_id == cust.id, Invoice.id > inv.id))
        if later:
            _err(409, "فيه فاتورة أحدث لنفس العميل — عدّل الأحدث الأول")
        _reverse_effects(db, inv, cust, user, day)

    pids = {l.product_id for l in d.lines}
    prods = {p.id: p for p in db.scalars(select(Product).where(Product.id.in_(pids), Product.active.is_(True))).all()}
    if len(prods) != len(pids):
        _err(422, "فيه صنف غير موجود أو موقوف")
    scopes.require(db, special, customer=[cust.id], product=list(prods))
    mul = float(cust.price_mul)
    if special:       # الفاتورة الخاصة (إدارة المبيعات): السعر العام للصنف
        if user.role == "sales":
            for p in prods.values():
                if not p.visible_sales:
                    _err(422, f"الصنف «{p.name}» مش متاح للمبيعات")
        raw = {pid: p.price_c for pid, p in prods.items()}
    else:             # فاتورة المندوب: سعر منطقته، والصنف لازم يكون في قايمة المنطقة
        reg = catalog.region_of_rep(db, rep_id)
        if not reg:
            _err(422, "المندوب ده مش متربط بمنطقة — كلّم الإدارة")
        rp = catalog.region_prices(db, reg.id)
        for pid, p in prods.items():
            if pid not in rp or not p.visible_reps:
                _err(422, f"الصنف «{p.name}» مش متاح في منطقتك")
        raw = {pid: rp[pid] for pid in prods}
    base = {pid: round(v * mul) for pid, v in raw.items()}
    lines, sale_checks = [], []
    for l in d.lines:
        p = prods[l.product_id]
        price = l.price_c if l.price_c is not None else base[p.id]
        lines.append(Line(l.kind, l.qty, price, p.cost_c))
        if l.kind == "sale":
            sale_checks.append((p.name, base[p.id], price))
    needs = defaultdict(int)          # للتحقق من الرصيد
    moves = defaultdict(int)          # حركة لكل (صنف، سبب) عشان قفل اليوم يفرّق بين المباع والهدايا والاستبدال
    for l in d.lines:
        if l.kind in REASON:
            needs[l.product_id] += l.qty
            moves[(l.product_id, REASON[l.kind])] += l.qty
    stock.require_available(db, location, dict(needs), {pid: p.name for pid, p in prods.items()})

    try:
        res = compute_invoice(lines, customer_credit_c=cust.credit_c, previous_debt_c=cust.debt_c,
                              paid_c=d.paid_c, pay_method=d.pay_method)
    except InvoiceError as e:
        _err(422, str(e))

    dist = loc_ok = None
    if d.lat is not None and d.lng is not None and cust.lat is not None:
        dist = haversine_m(d.lat, d.lng, cust.lat, cust.lng)
        loc_ok = dist <= settings.location_tolerance_m

    cust.debt_c = res.carry_over_c
    cust.credit_c = cust.credit_c - res.credit_used_c + res.credit_added_c
    fields = dict(gross_c=res.gross_c, ret_deduct_c=res.ret_deduct_c, ret_replace_c=res.ret_replace_c, gift_value_c=res.gift_value_c,
                  credit_used_c=res.credit_used_c, credit_added_c=res.credit_added_c, due_c=res.due_c,
                  previous_debt_c=res.previous_debt_c, paid_c=res.paid_c, paid_to_invoice_c=res.paid_to_invoice_c,
                  paid_to_old_c=res.paid_to_old_c, unpaid_c=res.unpaid_invoice_c, carry_over_c=res.carry_over_c,
                  cogs_c=res.cogs_c, gift_cost_c=res.gift_cost_c, replace_cost_c=res.replace_cost_c,
                  profit_c=res.profit_c, pay_method=res.pay_method, lat=d.lat, lng=d.lng, acc_m=d.acc_m,
                  dist_m=dist, loc_ok=loc_ok)
    if inv:
        for k, v in fields.items():
            setattr(inv, k, v)
        inv.edited = True
    else:
        no = "S-%d" % db.scalar(select(invoice_seq.next_value())) if db.bind.dialect.name == "postgresql" else \
            "S-%d" % ((db.scalar(select(func.coalesce(func.max(Invoice.id), 0))) or 0) + 1000)
        inv = Invoice(client_uuid=d.client_uuid, no=no, kind=d.kind, rep_id=rep_id, created_by=user.id,
                      customer_id=cust.id, day=day, **fields)
        db.add(inv)
    db.flush()
    for l, ln in zip(d.lines, lines):
        db.add(InvoiceLine(invoice_id=inv.id, product_id=l.product_id, kind=ln.kind, qty=ln.qty, price_c=ln.price_c, cost_c=ln.cost_c))
    for (pid, reason), q in moves.items():
        stock.move(db, pid, location, -q, reason, day, "invoice", inv.id)
    entry = acc.invoice_entry(res, cash_account=acc.CASH if special else acc.REP_CASH,
                              stock_account=acc.MAIN_STOCK if special else acc.REP_STOCK)
    je = ledger.post(db, entry, day=day, memo=f"فاتورة {inv.no}", source_type="invoice", source_id=inv.id, user=user)
    inv.journal_entry_id = je.id

    gift_val = sum(l.qty * l.price_c for l in lines if l.kind == "gift")
    if not special:
        r = db.get(User, rep_id)
        for f in limit_flags(sale_checks, gift_val, price_limit_pct=r.price_limit_pct, gift_limit_c=r.gift_limit_c):
            db.add(Approval(division="sales", kind="تجاوز حد", ref_type="invoice", ref_id=inv.id,
                            text=f"{f} — {cust.name} ({inv.no})", requested_by=user.id))
    audit.log(db, user, "invoice.edit" if inv.edited else "invoice.create", "invoice", inv.id, no=inv.no, total=res.total_due_c, loc_ok=loc_ok, cust=cust.name)
    # رقابة تلقائية
    if inv.edited:
        watch.flag(db, user, "invoice_edited", "mid", "invoice", inv.id, f"{user.name} عدّل الفاتورة {inv.no} ({cust.name}) بعد تسجيلها")
    if loc_ok is False:
        watch.flag(db, user, "loc_far", "mid", "invoice", inv.id, f"{user.name} فوّتر «{cust.name}» من مكان بعيد {dist} م عن المحل ({inv.no})")
    if not special:
        if res.gross_c > 0 and (res.ret_deduct_c + res.ret_replace_c) * 100 > res.gross_c * 30:
            watch.flag(db, user, "high_returns", "mid", "invoice", inv.id, f"مرتجع كبير في فاتورة {inv.no} ({cust.name}): أكتر من 30% من قيمة البيع")
        below = [ln for ln in lines if ln.kind == "sale" and ln.price_c < ln.cost_c]
        if below:
            watch.flag(db, user, "below_cost", "high", "invoice", inv.id, f"{user.name} باع بأقل من التكلفة في فاتورة {inv.no} ({cust.name})")
        hr = datetime.now(CAIRO).hour
        if hr < 6 or hr >= 23:
            watch.flag(db, user, "off_hours", "mid", "invoice", inv.id, f"فاتورة {inv.no} اتسجّلت في وقت غير معتاد ({hr}:00) بواسطة {user.name}")
    db.flush()
    return inv, False
