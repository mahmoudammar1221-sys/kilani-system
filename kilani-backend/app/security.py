import base64, hashlib, hmac, os, time
from typing import Callable
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session
from .config import settings, require_secret
from .db import get_db

_bearer = HTTPBearer(auto_error=False)
ROLES = ("admin", "rep", "sales", "buy", "acc", "driver")
ROLE_LABELS = {"admin": settings.org_admin_label, "rep": "مندوب", "sales": "إدارة المبيعات", "buy": "إدارة المشتريات", "acc": "المحاسب", "driver": "سواق"}


def hash_password(pw: str) -> str:
    salt = os.urandom(16)
    h = hashlib.scrypt(pw.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return "scrypt$" + base64.b64encode(salt).decode() + "$" + base64.b64encode(h).decode()


def verify_password(pw: str, stored: str | None) -> bool:
    try:
        _, s, h = (stored or "").split("$")
        calc = hashlib.scrypt(pw.encode(), salt=base64.b64decode(s), n=2**14, r=8, p=1, dklen=32)
        return hmac.compare_digest(calc, base64.b64decode(h))
    except Exception:
        return False


def make_token(user) -> str:
    require_secret()
    now = int(time.time())
    return jwt.encode({"sub": str(user.id), "role": user.role, "iat": now, "exp": now + settings.jwt_hours * 3600},
                      settings.jwt_secret, algorithm="HS256")


def current_user(cred: HTTPAuthorizationCredentials | None = Depends(_bearer), db: Session = Depends(get_db)):
    from .models import User
    if not cred:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "لازم تسجّل دخول")
    try:
        data = jwt.decode(cred.credentials, settings.jwt_secret, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "الجلسة انتهت، سجّل دخول تاني")
    u = db.get(User, int(data["sub"]))
    if not u or not u.active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "الحساب موقوف")
    return u


def require(*roles: str) -> Callable:
    """RBAC: الإدارة العامة (admin) بتعدّي دايماً، والباقي حسب الدور."""
    def dep(u=Depends(current_user)):
        if u.role != "admin" and u.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "مالكش صلاحية على العملية دي")
        return u
    return dep
