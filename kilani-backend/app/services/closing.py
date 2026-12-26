"""قفل يوم المندوب: مقارنة المستلم بالمباع، إعدام المتبقي سريع التلف، تسجيل العجز، وقفل الفواتير."""
from __future__ import annotations
from datetime import date
from fastapi import HTTPException
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from ..models import (Anomaly, Collection, Handover, Invoice, InvoiceLine, Product, RepDayClose, RepDayCloseLine, StockMovement, User)
from . import accounting_rules as acc, ledger, stock, audit
from .reconciliation import RecRow, reconcile


def _sum(db, rep_id, day, reasons, sign=1):
    rows = db.execute(select(StockMovement.product_id, func.sum(StockMovement.qty))
                      .where(StockMovement.location == stock.loc_rep(rep_id), StockMovement.day == day,
                             StockMovement.reason.in_(reasons)).group_by(StockMovement.product_id)).all()
    return {p: sign * int(q) for p, q in rows}


def rows_for(db: Session, rep_id: int, day: date, actual: dict[int, int] | None = None) -> list[RecRow]:
    loc = stock.loc_rep(rep_id)
    opening = {p: int(q) for p, q in db.execute(select(StockMovement.product_id, func.sum(StockMovement.qty))
                                                .where(StockMovement.location == loc, StockMovement.day < day)
                                                .group_by(StockMovement.product_id)).all()}
    received = _sum(db, rep_id, day, ("distribution",))
    sold = _sum(db, rep_id, day, ("sale", "void_sale"), -1)
    gifts = _sum(db, rep_id, day, ("gift", "void_gift"), -1)
    repl = _sum(db, rep_id, day, ("replace", "void_replace"), -1)
    returned = _sum(db, rep_id, day, ("rep_return", "rep_spoil"), -1)      # الراجع: سلّمه للمخزن أو اتسجّل تالف
    ids = set(opening) | set(received) | set(sold) | set(gifts) | set(repl) | set(returned)
    prods = {p.id: p for p in db.scalars(select(Product).where(Product.id.in_(ids))).all()} if ids else {}
    out = []
    for pid in sorted(ids):
        r = RecRow(pid, opening.get(pid, 0), received.get(pid, 0), sold.get(pid, 0), gifts.get(pid, 0), repl.get(pid, 0), 0,
                   prods[pid].perishable, prods[pid].cost_c, returned.get(pid, 0))
        r.actual = (actual or {}).get(pid, r.expected)
        out.append(r)
    return out


def cash_expected(db: Session, rep_id: int, day: date) -> int:
    inv = db.scalar(select(func.coalesce(func.sum(Invoice.paid_c), 0)).where(Invoice.rep_id == rep_id, Invoice.day == day)) or 0
    col = db.scalar(select(func.coalesce(func.sum(Collection.amount_c), 0)).where(Collection.rep_id == rep_id, Collection.day == day)) or 0
    done = db.scalar(select(func.coalesce(func.sum(Handover.expected_c), 0)).where(Handover.rep_id == rep_id, Handover.day == day)) or 0
    return int(inv + col - done)


def preview(db: Session, rep_id: int, day: date, actual=None) -> dict:
    rows = rows_for(db, rep_id, day, actual)
    r = reconcile(rows)
    r["cash_expected_c"] = cash_expected(db, rep_id, day)
    r["already_closed"] = bool(db.scalar(select(RepDayClose.id).where(RepDayClose.rep_id == rep_id, RepDayClose.day == day)))
    return r


def close_day(db: Session, user: User, rep_id: int, day: date, actual: dict[int, int], confirm: bool) -> dict:
    if not confirm:
        raise HTTPException(422, "لازم تأكّد القفل — مفيش رجوع أو تعديل بعد القفل")
    stock.lock_rep(db, rep_id)
    if db.scalar(select(RepDayClose.id).where(RepDayClose.rep_id == rep_id, RepDayClose.day == day)):
        raise HTTPException(409, "اليوم اتقفل قبل كده")
    rows = rows_for(db, rep_id, day, actual)
    rec = reconcile(rows)
    cash = cash_expected(db, rep_id, day)
    c = RepDayClose(rep_id=rep_id, day=day, status=rec["overall"], cash_expected_c=cash,
                    spoilage_cost_c=rec["spoilage_cost_c"], shortage_cost_c=rec["shortage_cost_c"])
    db.add(c)
    db.flush()
    loc = stock.loc_rep(rep_id)
    status = {x["product_id"]: x["status"] for x in rec["rows"]}
    for r in rows:
        db.add(RepDayCloseLine(close_id=c.id, product_id=r.product_id, opening=r.opening, received=r.received, sold=r.sold,
                               gifts=r.gifts, replaced=r.replaced, returned=r.returned, expected=r.expected, actual=r.actual, status=status[r.product_id]))
        if r.diff != 0:   # نظبّط رصيد العربية على الفعلي ونسجّل الفرق
            stock.move(db, r.product_id, loc, r.diff, "shortage" if r.diff < 0 else "excess", day, "close", c.id)
        if r.spoil_qty:
            stock.move(db, r.product_id, loc, -r.spoil_qty, "spoilage", day, "close", c.id)
    if rec["shortage_cost_c"]:
        ledger.post(db, acc.shortage_entry(rec["shortage_cost_c"]), day=day, memo="عجز بضاعة قفل اليوم", source_type="close", source_id=c.id, user=user)
    if rec["spoilage_cost_c"]:
        ledger.post(db, acc.spoilage_entry(rec["spoilage_cost_c"]), day=day, memo="إعدام متبقي سريع التلف", source_type="close", source_id=c.id, user=user)
    for inv in db.scalars(select(Invoice).where(Invoice.rep_id == rep_id, Invoice.day == day)).all():
        inv.locked = True       # بعد القفل مفيش تعديل (وفي Postgres فيه Trigger بيحمي كمان)
    if rec["overall"] == "red":
        db.add(Anomaly(rule="stock_mismatch", severity="high", ref_type="close", ref_id=str(c.id),
                       text=f"قفل يوم المندوب {rep_id} فيه فروق في الكميات"))
    of_day = (Invoice.rep_id == rep_id, Invoice.day == day)
    sums = db.execute(select(*[func.coalesce(func.sum(x), 0) for x in (Invoice.due_c, Invoice.paid_c, Invoice.unpaid_c, Invoice.ret_deduct_c, Invoice.ret_replace_c)]).where(*of_day)).one()
    pieces = db.scalar(select(func.coalesce(func.sum(InvoiceLine.qty), 0)).join(Invoice, Invoice.id == InvoiceLine.invoice_id)
                       .where(*of_day, InvoiceLine.kind.in_(("return_deduct", "return_replace"))))
    audit.log(db, user, "day.close", "rep", rep_id, day=str(day), status=rec["overall"], cash=cash,
              sales=int(sums[0]), paid=int(sums[1]), credit=int(sums[2]), ret_ded=int(sums[3]), ret_rep=int(sums[4]), pieces=int(pieces))
    db.flush()
    return {"close_id": c.id, "status": rec["overall"], "cash_expected_c": cash, **rec}
