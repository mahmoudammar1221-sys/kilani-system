from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from ..db import get_db
from ..models import User
from ..security import current_user, require
from ..services import audit, profit

router = APIRouter(prefix="/profit", tags=["profit"])


class UnlockIn(BaseModel):
    password: str = Field(min_length=1, max_length=100)


class SettingsIn(BaseModel):
    new_password: str | None = Field(default=None, max_length=100)
    current_password: str | None = Field(default=None, max_length=100)
    roles: list[str] | None = None


@router.get("/status")
def status(request: Request, db: Session = Depends(get_db), u: User = Depends(current_user)):
    return {"has_password": profit.has_password(db), "allowed": profit.can_try(db, u),
            "unlocked": profit.is_unlocked(db, u, request), "roles": profit.allowed_roles(db)}


@router.post("/unlock")
def unlock(d: UnlockIn, db: Session = Depends(get_db), u: User = Depends(current_user)):
    try:
        t = profit.unlock(db, u, d.password)
    except Exception:
        audit.log(db, u, "profit.unlock_failed", "profit", "-")
        db.commit()
        raise
    audit.log(db, u, "profit.unlock", "profit", "-")
    return {"token": t, "expires_in": profit.TTL}


@router.put("/settings")
def save_settings(d: SettingsIn, db: Session = Depends(get_db), u: User = Depends(require())):
    """الأدمن بس: يحدد/يغيّر باسورد الربح، ويحدد مين من الأدوار التانية مسموح له يحاول يفتحه."""
    if u.role != "admin":
        from fastapi import HTTPException
        raise HTTPException(403, "الأدمن بس")
    if d.new_password:
        profit.set_password(db, d.new_password, d.current_password)
        audit.log(db, u, "profit.password", "profit", "-")
    if d.roles is not None:
        profit.set_roles(db, d.roles)
        audit.log(db, u, "profit.roles", "profit", "-", roles=d.roles)
    return {"ok": True}
