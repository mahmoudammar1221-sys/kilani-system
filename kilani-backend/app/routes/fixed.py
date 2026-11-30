"""المصاريف الثابتة الشهرية (إيجار، مرتبات، كهرباء...): الحسابات هي اللي بتحدد قيمتها، والإدارة بتشوفها في كارت التكاليف."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session
from ..db import get_db
from ..models import FixedCost, User
from ..security import require
from ..services import audit

router = APIRouter(prefix="/fixed-costs", tags=["fixed-costs"])


class FixedIn(BaseModel):
    name: str = Field(min_length=2, max_length=40)
    monthly_c: int = Field(ge=0)


@router.get("")
def list_fixed(db: Session = Depends(get_db), u: User = Depends(require("acc"))):
    rows = db.scalars(select(FixedCost).order_by(FixedCost.name)).all()
    return {"items": [{"name": r.name, "monthly_c": r.monthly_c} for r in rows], "total_c": sum(r.monthly_c for r in rows)}


@router.put("")
def upsert_fixed(d: FixedIn, db: Session = Depends(get_db), u: User = Depends(require("acc"))):
    name = d.name.strip()
    r = db.get(FixedCost, name)
    old = r.monthly_c if r else None
    if r:
        r.monthly_c = d.monthly_c
    else:
        db.add(FixedCost(name=name, monthly_c=d.monthly_c))
    audit.log(db, u, "fixed.set", "fixed_cost", None, name=name, old=old, new=d.monthly_c)
    return {"ok": True}


@router.delete("/{name}")
def delete_fixed(name: str, db: Session = Depends(get_db), u: User = Depends(require("acc"))):
    r = db.get(FixedCost, name)
    if not r:
        raise HTTPException(404, "البند غير موجود")
    db.delete(r)
    audit.log(db, u, "fixed.delete", "fixed_cost", None, name=name, old=r.monthly_c)
    return {"ok": True}
