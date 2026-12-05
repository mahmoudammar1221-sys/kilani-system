"""حماية الربح: باسورد منفصل + أدوار مسموحة. الرقم نفسه بيتشال من رد السيرفر وهو مقفول (مش بس بيتخبّى في الشاشة)."""
from __future__ import annotations
import time
import jwt
from fastapi import HTTPException, Request
from sqlalchemy.orm import Session
from ..config import settings
from ..models import AppSecret, User
from ..security import hash_password, verify_password

PW, ROLES_KEY, TTL = "profit_pw", "profit_roles", 600     # 10 دقايق
OPTIONAL_ROLES = ("acc", "sales", "buy")


def _get(db: Session, key: str) -> str:
    r = db.get(AppSecret, key)
    return r.value if r else ""


def _put(db: Session, key: str, value: str) -> None:
    r = db.get(AppSecret, key)
    if r:
        r.value = value
    else:
        db.add(AppSecret(key=key, value=value))


def has_password(db: Session) -> bool:
    return bool(_get(db, PW))


def allowed_roles(db: Session) -> list[str]:
    return [x for x in _get(db, ROLES_KEY).split(",") if x in OPTIONAL_ROLES]


def can_try(db: Session, u: User) -> bool:
    return u.role == "admin" or u.role in allowed_roles(db)


def set_password(db: Session, new: str, current: str | None) -> None:
    if len(new) < 4:
        raise HTTPException(422, "الباسورد لازم 4 حروف أو أرقام على الأقل")
    if has_password(db) and not verify_password(current or "", _get(db, PW)):
        raise HTTPException(403, "الباسورد الحالي غلط")
    _put(db, PW, hash_password(new))


def set_roles(db: Session, roles: list[str]) -> None:
    _put(db, ROLES_KEY, ",".join(r for r in roles if r in OPTIONAL_ROLES))


def unlock(db: Session, u: User, password: str) -> str:
    if not can_try(db, u):
        raise HTTPException(403, "مالكش صلاحية على كارت الربح")
    if not has_password(db):
        raise HTTPException(409, "لسه مفيش باسورد للربح — حدده من الإعدادات الأول")
    if not verify_password(password, _get(db, PW)):
        raise HTTPException(403, "الباسورد غلط")
    now = int(time.time())
    return jwt.encode({"sub": str(u.id), "scope": "profit", "iat": now, "exp": now + TTL}, settings.jwt_secret, algorithm="HS256")


def is_unlocked(db: Session, u: User, request: Request) -> bool:
    t = request.headers.get("x-profit-token")
    if not t or not can_try(db, u):
        return False
    try:
        d = jwt.decode(t, settings.jwt_secret, algorithms=["HS256"])
        return d.get("scope") == "profit" and d.get("sub") == str(u.id)
    except jwt.PyJWTError:
        return False


def mask_dashboard(d: dict) -> dict:
    """بيشيل كل رقم يتحسب منه الربح (الربح نفسه + تكلفة البضاعة) من رد الداشبورد."""
    for c in d.get("cards", []):
        if c["key"] == "profit":
            c.update(value_c=None, sub=[], locked=True)
    for k in ("net_profit_c", "gross_profit_c", "cogs_c"):
        d[k] = None
    d["profit_locked"] = True
    return d


def mask_special(d: dict) -> dict:
    d["special_net_profit_c"] = None
    for i in d.get("invoices", []):
        i["profit_c"] = i["net_profit_c"] = None
    d["profit_locked"] = True
    return d
