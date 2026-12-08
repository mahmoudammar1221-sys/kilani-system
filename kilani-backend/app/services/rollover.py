"""شهر جديد: بنكنس الشقة ونسيب العفش.
بيتشال: الفواتير والمشتريات والتحصيل والمصاريف وقفل الأيام والحركات والتنبيهات والشات.
بيفضل: الأصناف والموردين وأسعارهم والمناطق والعملاء (وديونهم) والموظفين والأكواد والمصاريف الثابتة وسجل المراقبة.
أرصدة المخزن والحسابات بتتحوّل لرصيد افتتاحي واحد، فمفيش فلوس ولا بضاعة بتضيع."""
from __future__ import annotations
from datetime import timedelta
from fastapi import HTTPException
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session
from ..models import (Approval, AppSecret, Invoice, JournalEntry, JournalLine, RepDayClose, StockMovement, User)
from ..util import today_cairo
from . import audit

# ترتيب الحذف (للـSQLite). في Postgres بنستخدم TRUNCATE مرة واحدة.
TABLES = ["rep_return_lines", "rep_returns", "invoice_lines", "expenses", "invoices", "distribution_lines", "distributions",
          "purchase_lines", "purchases", "collections", "rep_day_close_lines", "rep_day_closes", "handovers", "division_days",
          "approvals", "anomalies", "staff_locations", "chat_messages", "stock_movements", "journal_lines", "journal_entries"]


def blockers(db: Session) -> list[str]:
    day = today_cairo()
    out = []
    reps = db.execute(select(User.id, User.name).where(User.id.in_(select(Invoice.rep_id).where(Invoice.day == day, Invoice.rep_id.is_not(None))))).all()
    closed = {r for (r,) in db.execute(select(RepDayClose.rep_id).where(RepDayClose.day == day))}
    for rid, name in reps:
        if rid not in closed:
            out.append(f"المندوب «{name}» لسه ما قفلش يومه")
    n = db.scalar(select(func.count(Approval.id)).where(Approval.status == "pending")) or 0
    if n:
        out.append(f"فيه {n} طلب اعتماد لسه مستني قرار")
    return out


def period_start(db: Session):
    r = db.get(AppSecret, "period_start")
    return r.value if r and r.value else None


def run(db: Session, user: User, force: bool = False) -> dict:
    bl = blockers(db)
    if bl and not force:
        raise HTTPException(409, "قبل الشهر الجديد: " + "، ".join(bl) + ". خلّصهم الأول أو كمّل بـ«كمّل برضه».")
    day = today_cairo()
    stock = [(int(p), loc, int(q)) for p, loc, q in db.execute(
        select(StockMovement.product_id, StockMovement.location, func.sum(StockMovement.qty)).group_by(StockMovement.product_id, StockMovement.location)) if int(q) != 0]
    jr = [(int(a), pt, pid, int(d) - int(c)) for a, pt, pid, d, c in db.execute(
        select(JournalLine.account_id, JournalLine.party_type, JournalLine.party_id, func.sum(JournalLine.debit_c), func.sum(JournalLine.credit_c))
        .group_by(JournalLine.account_id, JournalLine.party_type, JournalLine.party_id)) if int(d) != int(c)]
    counts = {t: int(db.scalar(text(f"SELECT count(*) FROM {t}")) or 0) for t in ("invoices", "purchases", "collections", "expenses")}
    db.flush()
    if db.bind.dialect.name == "postgresql":
        db.execute(text("TRUNCATE TABLE " + ", ".join(TABLES)))
    else:
        for t in TABLES:
            db.execute(text(f"DELETE FROM {t}"))
    db.expire_all()
    for pid, loc, q in stock:
        db.add(StockMovement(product_id=pid, location=loc, qty=q, reason="opening", day=day - timedelta(days=1), ref_type=None, ref_id=None))
    if jr:
        je = JournalEntry(day=day, memo="رصيد افتتاحي — بداية شهر جديد", source_type="opening", source_id=None, created_by=user.id)
        db.add(je)
        db.flush()
        for a, pt, pid, net in jr:
            db.add(JournalLine(entry_id=je.id, account_id=a, party_type=pt, party_id=pid, debit_c=max(net, 0), credit_c=max(-net, 0)))
    row = db.get(AppSecret, "period_start")
    if row:
        row.value = str(day)
    else:
        db.add(AppSecret(key="period_start", value=str(day)))
    audit.log(db, user, "system.new_month", "system", None, **counts, forced=bool(bl))
    db.flush()
    return {"ok": True, "start": str(day), "removed": counts, "kept_stock_lines": len(stock), "kept_account_lines": len(jr)}
