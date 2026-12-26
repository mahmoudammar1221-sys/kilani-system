"""أحوال الموظفين: حضور وانصراف وخصم وسلف ومرتب آخر الشهر (الإدارة بس).
السلفة والمرتب بيخرجوا من الخزينة بقيد، ومسجلين kind=fixed عشان الربح مايحسبش المرتبات مرتين (هي ضمن المصاريف الثابتة)."""
from datetime import date
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import BigInteger, Boolean, Column, Date, Integer, String, UniqueConstraint, select
from sqlalchemy.orm import Session
from ..db import engine, get_db
from ..models import Base, Expense, JournalEntry, User
from ..security import require
from ..services import accounting_rules as acc, audit, ledger, payroll
from ..util import month_bounds, today_cairo

router = APIRouter(prefix="/hr", tags=["hr"])


class Employee(Base):
    __tablename__ = "hr_employees"
    id = Column(Integer, primary_key=True)
    name = Column(String(120), nullable=False, unique=True)
    monthly_c = Column(BigInteger, nullable=False)


class Attendance(Base):
    __tablename__ = "hr_attendance"
    __table_args__ = (UniqueConstraint("employee_id", "day"),)
    id = Column(Integer, primary_key=True)
    employee_id = Column(Integer, nullable=False)
    day = Column(Date, nullable=False)
    check_in = Column(String(5))
    check_out = Column(String(5))
    absent = Column(Boolean, nullable=False, default=False)
    deduction_c = Column(BigInteger, nullable=False, default=0)


class Advance(Base):
    __tablename__ = "hr_advances"
    id = Column(Integer, primary_key=True)
    employee_id = Column(Integer, nullable=False)
    day = Column(Date, nullable=False)
    amount_c = Column(BigInteger, nullable=False)
    expense_id = Column(Integer)


class SalaryPaid(Base):
    __tablename__ = "hr_salaries"
    __table_args__ = (UniqueConstraint("employee_id", "month"),)
    id = Column(Integer, primary_key=True)
    employee_id = Column(Integer, nullable=False)
    month = Column(String(7), nullable=False)
    net_c = Column(BigInteger, nullable=False)


# الجداول الجديدة بتتعمل تلقائي من غير ما تلمس القديمة
Base.metadata.create_all(engine, tables=[t.__table__ for t in (Employee, Attendance, Advance, SalaryPaid)])


class EmpIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    monthly_c: int = Field(gt=0)


class DayIn(BaseModel):
    check_in: str | None = Field(default=None, max_length=5)
    check_out: str | None = Field(default=None, max_length=5)
    absent: bool = False
    deduction_c: int | None = Field(default=None, ge=0)


class AmountIn(BaseModel):
    amount_c: int = Field(gt=0)


def _emp(db, eid):
    e = db.scalar(select(Employee).where(Employee.id == eid).with_for_update())
    if not e:
        raise HTTPException(404, "الموظف غير موجود")
    return e


def _paid(db, eid, month):
    return db.scalar(select(SalaryPaid).where(SalaryPaid.employee_id == eid, SalaryPaid.month == month))


def _open(db, eid, day):
    if _paid(db, eid, f"{day:%Y-%m}"):
        raise HTTPException(409, "مرتب الشهر ده اتصرف خلاص")


def _sheet(db, e, month):
    y, m = map(int, month.split("-"))
    a, b = month_bounds(y, m)
    days = db.scalars(select(Attendance).where(Attendance.employee_id == e.id, Attendance.day >= a, Attendance.day < b).order_by(Attendance.day)).all()
    adv = db.scalars(select(Advance).where(Advance.employee_id == e.id, Advance.day >= a, Advance.day < b).order_by(Advance.id)).all()
    paid = _paid(db, e.id, month)
    return {"id": e.id, "name": e.name, **payroll.net_salary(e.monthly_c, [x.deduction_c for x in days], [x.amount_c for x in adv]),
            "paid_c": paid.net_c if paid else None,
            "days": [{"day": str(x.day), "check_in": x.check_in, "check_out": x.check_out, "absent": x.absent, "deduction_c": x.deduction_c} for x in days],
            "advances": [{"id": x.id, "day": str(x.day), "amount_c": x.amount_c} for x in adv]}


def _spend(db, u, category, amount, name):
    day = today_cairo()
    x = Expense(kind="fixed", category=category, amount_c=amount, day=day, note=name, created_by=u.id, scope="regular")
    db.add(x)
    db.flush()
    ledger.post(db, acc.expense_entry(category, amount), day=day, memo=f"{category} {name}", source_type="expense", source_id=x.id, user=u)
    return x.id


@router.get("")
def sheets(month: str = Query(pattern=r"^\d{4}-(0[1-9]|1[0-2])$"), db: Session = Depends(get_db), u: User = Depends(require())):
    return [_sheet(db, e, month) for e in db.scalars(select(Employee).order_by(Employee.name))]


@router.post("/employees")
def add(d: EmpIn, db: Session = Depends(get_db), u: User = Depends(require())):
    if db.scalar(select(Employee.id).where(Employee.name == d.name.strip())):
        raise HTTPException(409, "الموظف موجود")
    e = Employee(name=d.name.strip(), monthly_c=d.monthly_c)
    db.add(e)
    db.flush()
    return {"id": e.id}


@router.put("/employees/{eid}/today")
def today(eid: int, d: DayIn, db: Session = Depends(get_db), u: User = Depends(require())):
    e, day = _emp(db, eid), today_cairo()
    _open(db, eid, day)
    r = db.scalar(select(Attendance).where(Attendance.employee_id == eid, Attendance.day == day))
    if not r:
        r = Attendance(employee_id=eid, day=day, absent=False, deduction_c=0)
        db.add(r)
    r.check_in, r.check_out = d.check_in or r.check_in, d.check_out or r.check_out
    if d.absent:
        r.absent, r.check_in, r.check_out = True, None, None
        r.deduction_c = payroll.absent_default(e.monthly_c) if d.deduction_c is None else d.deduction_c
    else:
        if r.absent:
            r.deduction_c = 0
        r.absent = False
        if d.deduction_c is not None:
            r.deduction_c = d.deduction_c
    audit.log(db, u, "hr.attendance", "employee", eid)
    return {"ok": True}


@router.post("/employees/{eid}/advance")
def advance(eid: int, d: AmountIn, db: Session = Depends(get_db), u: User = Depends(require())):
    e, day = _emp(db, eid), today_cairo()
    _open(db, eid, day)
    if d.amount_c > _sheet(db, e, f"{day:%Y-%m}")["net_c"]:
        raise HTTPException(422, "السلفة أكبر من الباقي من المرتب")
    db.add(Advance(employee_id=eid, day=day, amount_c=d.amount_c, expense_id=_spend(db, u, "سلف", d.amount_c, e.name)))
    audit.log(db, u, "hr.advance", "employee", eid, amount=d.amount_c)
    return {"ok": True}


@router.delete("/advances/{aid}")
def undo_advance(aid: int, db: Session = Depends(get_db), u: User = Depends(require())):
    a = db.get(Advance, aid)
    if not a:
        raise HTTPException(404, "غير موجود")
    _emp(db, a.employee_id)
    _open(db, a.employee_id, a.day)
    je = db.scalar(select(JournalEntry).where(JournalEntry.source_type == "expense", JournalEntry.source_id == a.expense_id))
    if je:
        ledger.reverse_entry(db, je.id, day=today_cairo(), user=u, memo="إلغاء سلفة")
    x = db.get(Expense, a.expense_id)
    if x:
        db.delete(x)
    audit.log(db, u, "hr.advance_undo", "employee", a.employee_id, amount=a.amount_c)
    db.delete(a)
    return {"ok": True}


@router.post("/employees/{eid}/pay")
def pay(eid: int, month: str = Query(pattern=r"^\d{4}-(0[1-9]|1[0-2])$"), db: Session = Depends(get_db), u: User = Depends(require())):
    e = _emp(db, eid)
    if month > f"{today_cairo():%Y-%m}":
        raise HTTPException(422, "مينفعش تصرف مرتب شهر لسه ماجاش")
    if _paid(db, eid, month):
        raise HTTPException(409, "المرتب اتصرف قبل كده")
    net = _sheet(db, e, month)["net_c"]
    if net < 0:
        raise HTTPException(422, "الخصومات والسلف أكبر من المرتب، راجعها")
    if net:
        _spend(db, u, "مرتبات", net, e.name)
    db.add(SalaryPaid(employee_id=eid, month=month, net_c=net))
    audit.log(db, u, "hr.salary", "employee", eid, amount=net, month=month)
    return {"net_c": net}
