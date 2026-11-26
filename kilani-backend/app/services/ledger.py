from datetime import date
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from ..models import Account, JournalEntry, JournalLine
from . import accounting_rules as acc


def _acc_ids(db: Session) -> dict[str, int]:
    return {c: i for i, c in db.execute(select(Account.id, Account.code)).all()}


def post(db: Session, lines, *, day: date, memo: str, source_type: str, source_id: int | None, user=None,
         reverses_id: int | None = None) -> JournalEntry:
    """بيسجّل قيد متزن. لو غير متزن بيرمي UnbalancedEntry والـTransaction كلها بتتلغي."""
    lines = acc.check_balanced(lines)
    ids = _acc_ids(db)
    e = JournalEntry(day=day, memo=memo, source_type=source_type, source_id=source_id,
                     created_by=getattr(user, "id", None), reverses_id=reverses_id)
    db.add(e)
    db.flush()
    for code, d, c in lines:
        if code not in ids:
            raise acc.UnbalancedEntry(f"حساب غير موجود: {code}")
        db.add(JournalLine(entry_id=e.id, account_id=ids[code], debit_c=d, credit_c=c))
    db.flush()
    return e


def reverse_entry(db: Session, entry_id: int, *, day: date, user=None, memo="قيد عكسي") -> JournalEntry:
    rows = db.execute(select(Account.code, JournalLine.debit_c, JournalLine.credit_c)
                      .join(Account, Account.id == JournalLine.account_id)
                      .where(JournalLine.entry_id == entry_id)).all()
    return post(db, acc.reverse([(c, d, cr) for c, d, cr in rows]), day=day, memo=memo, source_type="reverse",
                source_id=entry_id, user=user, reverses_id=entry_id)


def trial_balance(db: Session, upto: date | None = None):
    q = (select(Account.code, Account.name, Account.type, func.coalesce(func.sum(JournalLine.debit_c), 0),
                func.coalesce(func.sum(JournalLine.credit_c), 0))
         .select_from(Account).join(JournalLine, JournalLine.account_id == Account.id, isouter=True)
         .join(JournalEntry, JournalEntry.id == JournalLine.entry_id, isouter=True)
         .group_by(Account.code, Account.name, Account.type).order_by(Account.code))
    if upto:
        q = q.where((JournalEntry.day <= upto) | (JournalEntry.id.is_(None)))
    rows = db.execute(q).all()
    out = [{"code": c, "name": n, "type": t, "debit_c": int(d), "credit_c": int(cr), "balance_c": int(d - cr)} for c, n, t, d, cr in rows]
    return {"rows": out, **acc.trial_balance([(r["code"], r["debit_c"], r["credit_c"]) for r in out])}
