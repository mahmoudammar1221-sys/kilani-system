"""السواقين: تكاليف العربية (بنزين، تغيير زيت، إصلاحات...) بيسجّلها السواق بنفسه وبتدخل في التكاليف والربح فوراً.
مكان السواق على الخريطة من /tracking (نفس باقي الموظفين)."""
from datetime import date
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from ..config import settings
from ..db import get_db
from ..models import Anomaly, Expense, JournalEntry, User
from ..schemas import DriverExpenseIn
from ..security import current_user, require
from ..services import accounting_rules as acc, audit, ledger
from ..util import month_bounds, period, today_cairo

router = APIRouter(tags=["drivers"])


@router.get("/driver/categories")
def categories(u: User = Depends(current_user)):
    return list(acc.DRIVER_CATEGORIES)


def _target(db: Session, u: User, driver_id: int | None) -> User:
    """السواق بيسجّل على نفسه بس. الإدارة/الحسابات بيحدّدوا السواق."""
    if u.role == "driver":
        return u
    drv = db.get(User, driver_id) if driver_id else None
    if not drv or drv.role != "driver":
        raise HTTPException(422, "حدّد السواق")
    return drv


@router.post("/driver/expenses")
def add_expense(d: DriverExpenseIn, db: Session = Depends(get_db), u: User = Depends(require("driver", "acc"))):
    drv = _target(db, u, d.driver_id)
    cat = d.category if d.category in acc.DRIVER_CATEGORIES else "أخرى"
    day = today_cairo()
    e = Expense(kind="variable", category=cat, amount_c=d.amount_c, day=day, note=d.note, created_by=u.id, scope="regular", driver_id=drv.id)
    db.add(e)
    db.flush()
    ledger.post(db, acc.expense_entry(cat, d.amount_c), day=day, memo=f"{cat} — عربية {drv.name}", source_type="expense", source_id=e.id, user=u)
    if d.amount_c >= settings.driver_expense_alert_c:
        db.add(Anomaly(rule="driver_expense_high", severity="mid", ref_type="expense", ref_id=str(e.id),
                       text=f"{cat} {d.amount_c / 100:,.2f} ج على عربية {drv.name} (فوق الحد)"))
    audit.log(db, u, "driver.expense", "expense", e.id, driver=drv.id, category=cat, amount=d.amount_c)
    return {"id": e.id, "category": cat}


@router.get("/driver/expenses")
def my_expenses(month: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}$"), driver_id: int | None = None,
                db: Session = Depends(get_db), u: User = Depends(require("driver", "acc"))):
    drv = _target(db, u, driver_id)
    t = today_cairo()
    y, m = map(int, month.split("-")) if month else (t.year, t.month)
    a, b = month_bounds(y, m)
    rows = db.scalars(select(Expense).where(Expense.driver_id == drv.id, Expense.day >= a, Expense.day < b).order_by(Expense.day.desc(), Expense.id.desc())).all()
    return {"driver": drv.name, "total_c": sum(e.amount_c for e in rows),
            "items": [{"id": e.id, "day": str(e.day), "category": e.category, "amount_c": e.amount_c, "note": e.note, "can_delete": e.day == t} for e in rows]}


@router.delete("/driver/expenses/{eid}")
def delete_expense(eid: int, db: Session = Depends(get_db), u: User = Depends(require("driver", "acc"))):
    """تصحيح غلطة (مثلاً صفر زيادة): في نفس اليوم بس، وبيتسجّل قيد عكسي (مفيش حاجة بتتمسح من الدفاتر)."""
    e = db.get(Expense, eid)
    if not e or e.driver_id is None or (u.role == "driver" and e.driver_id != u.id):
        raise HTTPException(404, "غير موجود")
    if e.day != today_cairo():
        raise HTTPException(409, "التصحيح في نفس اليوم بس — كلّم الحسابات")
    je = db.scalar(select(JournalEntry).where(JournalEntry.source_type == "expense", JournalEntry.source_id == e.id).order_by(JournalEntry.id))
    if je:
        ledger.reverse_entry(db, je.id, day=today_cairo(), user=u, memo=f"تصحيح تكلفة عربية #{e.id}")
    for a_ in db.scalars(select(Anomaly).where(Anomaly.rule == "driver_expense_high", Anomaly.ref_type == "expense", Anomaly.ref_id == str(e.id))).all():
        db.delete(a_)
    audit.log(db, u, "driver.expense.delete", "expense", e.id, amount=e.amount_c, category=e.category)
    db.delete(e)
    return {"ok": True}


@router.get("/drivers/summary")
def drivers_summary(mode: str = Query("month", pattern="^(day|month|year)$"), day: date | None = None,
                    db: Session = Depends(get_db), u: User = Depends(require("acc"))):
    """تكاليف عربية كل سواق في الفترة: الإجمالي وحسب النوع."""
    a, b = period(mode, day or today_cairo())
    drivers = {x.id: x.name for x in db.scalars(select(User).where(User.role == "driver", User.active.is_(True)))}
    data = {i: {"driver_id": i, "name": n, "total_c": 0, "count": 0, "by_category": {}} for i, n in drivers.items()}
    for did, cat, tot, n in db.execute(select(Expense.driver_id, Expense.category, func.sum(Expense.amount_c), func.count(Expense.id))
                                       .where(Expense.driver_id.is_not(None), Expense.day >= a, Expense.day < b).group_by(Expense.driver_id, Expense.category)).all():
        row = data.setdefault(did, {"driver_id": did, "name": f"سواق {did}", "total_c": 0, "count": 0, "by_category": {}})
        row["total_c"] += int(tot)
        row["count"] += int(n)
        row["by_category"][cat] = int(tot)
    return {"period": {"mode": mode, "from": str(a), "to": str(b)}, "total_c": sum(r["total_c"] for r in data.values()),
            "drivers": sorted(data.values(), key=lambda r: -r["total_c"])}
