from datetime import date
from fastapi import HTTPException
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from ..models import StockMovement, Product, User


def loc_rep(rep_id: int) -> str:
    return f"rep:{rep_id}"


MAIN = "main"


def balance(db: Session, product_id: int, location: str) -> int:
    return int(db.scalar(select(func.coalesce(func.sum(StockMovement.qty), 0))
                         .where(StockMovement.product_id == product_id, StockMovement.location == location)) or 0)


def balances(db: Session, location: str) -> dict[int, int]:
    rows = db.execute(select(StockMovement.product_id, func.sum(StockMovement.qty))
                      .where(StockMovement.location == location).group_by(StockMovement.product_id)).all()
    return {p: int(q) for p, q in rows}


def lock_rep(db: Session, rep_id: int):
    """بيقفل صف المندوب لحد آخر الـTransaction عشان عمليتين على نفس عربيته ما يتخبطوش."""
    db.execute(select(User.id).where(User.id == rep_id).with_for_update())


def move(db: Session, product_id: int, location: str, qty: int, reason: str, day: date, ref_type=None, ref_id=None):
    db.add(StockMovement(product_id=product_id, location=location, qty=qty, reason=reason, day=day,
                         ref_type=ref_type, ref_id=ref_id))


def require_available(db: Session, location: str, needs: dict[int, int], names: dict[int, str]):
    """بيمنع إدخال كمية بيع/هدايا أكبر من الرصيد المتاح (في سيارة المندوب أو المخزن)."""
    bal = balances(db, location)
    for pid, need in needs.items():
        have = bal.get(pid, 0)
        if need > have:
            raise HTTPException(409, f"الرصيد المتاح من «{names.get(pid, pid)}» {have} بس، والمطلوب {need}")


def low_stock(db: Session):
    bal = balances(db, MAIN)
    out = []
    for p in db.scalars(select(Product).where(Product.active.is_(True))).all():
        q = bal.get(p.id, 0)
        if q <= p.min_stock:
            out.append({"product_id": p.id, "name": p.name, "qty": q, "min": p.min_stock})
    return out
