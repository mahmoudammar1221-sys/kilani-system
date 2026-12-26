import secrets
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from ..config import settings
from ..db import get_db
from ..models import ActivationCode, AuditLog, RepDayClose, User
from ..schemas import ChangePasswordIn, ActivateIn, CodeIn, CodeOut, LoginIn, ProfileIn, TokenOut, UserIn, UserOut
from ..security import ROLE_LABELS, current_user, hash_password, make_token, require, verify_password
from ..services import audit
from ..util import today_cairo

router = APIRouter()
APP_ROLE = {"reps": "rep", "sales": "sales", "buy": "buy", "acc": "acc", "driver": "driver"}   # تطبيق الكود → دور الموظف


def _token(u: User) -> TokenOut:
    return TokenOut(access_token=make_token(u), role=u.role, role_label=ROLE_LABELS[u.role], user_id=u.id, name=u.name)


@router.post("/auth/activate", response_model=TokenOut, tags=["auth"])
def activate(d: ActivateIn, db: Session = Depends(get_db)):
    """أول تفعيل: الكود بيطلعه الإدارة، وبيتربط بالجهاز، والمستخدم بيحط كلمة سره."""
    c = db.scalar(select(ActivationCode).where(ActivationCode.code == d.code).with_for_update())
    since = datetime.now(timezone.utc) - timedelta(minutes=15)
    if (db.scalar(select(func.count(AuditLog.id)).where(AuditLog.action == "auth.fail", AuditLog.ts >= since)) or 0) >= 20:
        raise HTTPException(429, "محاولات كتير غلط. استنى ربع ساعة")
    if not c or c.status != "active":
        audit.log(db, None, "auth.fail", "code", 0)
        db.commit()
        raise HTTPException(403, "الكود غلط أو موقوف من الإدارة")
    if c.device_id and c.device_id != d.device_id:
        raise HTTPException(403, "الكود ده متفعّل على جهاز تاني")
    u = db.get(User, c.user_id) if c.user_id else None
    if not u or not u.active:
        raise HTTPException(403, "الكود مش مربوط بمستخدم")
    c.device_id, c.activated_at = d.device_id, c.activated_at or datetime.now(timezone.utc)
    u.pass_hash = hash_password(d.password)
    audit.log(db, u, "device.activate", "code", c.id, app=c.app)
    return _token(u)


@router.post("/auth/login", response_model=TokenOut, tags=["auth"])
def login(d: LoginIn, db: Session = Depends(get_db)):
    u = None
    if d.username:
        u = db.scalar(select(User).where(User.username == d.username))
    elif d.code:
        c = db.scalar(select(ActivationCode).where(ActivationCode.code == d.code))
        if c and c.status == "active" and (not c.device_id or c.device_id == d.device_id):
            u = db.get(User, c.user_id) if c.user_id else None
    if not u or not u.active or not verify_password(d.password, u.pass_hash):
        raise HTTPException(401, "بيانات الدخول غلط")
    return _token(u)


@router.get("/auth/me", response_model=UserOut, tags=["auth"])
def me(u: User = Depends(current_user)):
    return u


@router.patch("/auth/me", response_model=UserOut, tags=["auth"])
def update_me(d: ProfileIn, db: Session = Depends(get_db), u: User = Depends(require())):
    """تغيير اسم الإدارة (من الإعدادات)."""
    old, u.name = u.name, d.name.strip()
    audit.log(db, u, "profile.name", "user", u.id, old=old, new=u.name)
    return u


@router.post("/auth/change-password", tags=["auth"])
def change_password(d: ChangePasswordIn, db: Session = Depends(get_db), u: User = Depends(current_user)):
    if not verify_password(d.old_password, u.pass_hash):
        raise HTTPException(403, "كلمة السر الحالية غلط")
    u.pass_hash = hash_password(d.new_password)
    audit.log(db, u, "password.change", "user", u.id)
    return {"ok": True}


@router.post("/admin/users", response_model=UserOut, tags=["admin"])
def create_user(d: UserIn, db: Session = Depends(get_db), me: User = Depends(require())):
    if d.username and db.scalar(select(User).where(User.username == d.username)):
        raise HTTPException(409, "اسم المستخدم مستخدم قبل كده")
    u = User(username=d.username, name=d.name, role=d.role, price_limit_pct=d.price_limit_pct, gift_limit_c=d.gift_limit_c,
             pass_hash=hash_password(d.password) if d.password else None)
    db.add(u)
    db.flush()
    audit.log(db, me, "user.create", "user", u.id, role=u.role)
    return u


@router.get("/admin/users", response_model=list[UserOut], tags=["admin"])
def list_users(db: Session = Depends(get_db), me: User = Depends(require("sales", "buy", "acc"))):
    return db.scalars(select(User).order_by(User.id)).all()


@router.patch("/admin/users/{uid}/limits", response_model=UserOut, tags=["admin"])
def set_limits(uid: int, price_limit_pct: int, gift_limit_c: int, db: Session = Depends(get_db), me: User = Depends(require())):
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, "غير موجود")
    u.price_limit_pct, u.gift_limit_c = price_limit_pct, gift_limit_c
    audit.log(db, me, "user.limits", "user", uid, price=price_limit_pct, gift=gift_limit_c)
    return u


@router.post("/admin/codes", response_model=CodeOut, tags=["admin"])
def create_code(d: CodeIn, db: Session = Depends(get_db), me: User = Depends(require())):
    """توليد كود تفعيل: اختار الدور واكتب اسم الموظف ← السيرفر بيعمل الموظف والكود مع بعض.
    (أو ابعت user_id لموظف موجود.) الموظف بيدخل الكود في تطبيقه ويحط كلمة سره."""
    role = APP_ROLE[d.app]
    if d.user_id:
        user = db.get(User, d.user_id)
        if not user or user.role != role:
            raise HTTPException(422, "الموظف ده مش بتاع التطبيق ده")
        name = d.holder_name or user.name
    else:
        name = (d.holder_name or "").strip()
        if len(name) < 2:
            raise HTTPException(422, "اكتب اسم الموظف")
        user = User(name=name, role=role)
        db.add(user)
        db.flush()
    for _ in range(10):
        code = f"{secrets.randbelow(900000) + 100000}"
        if not db.scalar(select(ActivationCode.id).where(ActivationCode.code == code)):
            break
    c = ActivationCode(app=d.app, code=code, holder_name=name, user_id=user.id)
    db.add(c)
    db.flush()
    audit.log(db, me, "code.create", "code", c.id, app=d.app, staff=user.id)
    return c


@router.get("/admin/codes", response_model=list[CodeOut], tags=["admin"])
def list_codes(db: Session = Depends(get_db), me: User = Depends(require())):
    return db.scalars(select(ActivationCode).order_by(ActivationCode.id.desc())).all()


@router.post("/admin/codes-stop-all", tags=["admin"])
def stop_all_codes(db: Session = Depends(get_db), me: User = Depends(require())):
    """بيوقف كل الأكواد وأصحابها فوراً. الفواتير والسجلات مابتتمسحش."""
    if me.role != "admin":
        raise HTTPException(403, "الإدارة العامة بس")
    rows = db.scalars(select(ActivationCode).where(ActivationCode.status == "active")).all()
    for c in rows:
        c.status = "stopped"
        x = db.get(User, c.user_id) if c.user_id else None
        if x and x.role != "admin":
            x.active = False
    audit.log(db, me, "code.stop_all", "code", 0, count=len(rows))
    return {"count": len(rows)}


@router.patch("/admin/codes/{cid}", response_model=CodeOut, tags=["admin"])
def code_status(cid: int, status: str, db: Session = Depends(get_db), me: User = Depends(require())):
    """إيقاف/تشغيل الكود. إيقاف الكود بيوقف الموظف نفسه (بيطلع من التطبيق فوراً)، وتشغيله بيرجّعه."""
    c = db.get(ActivationCode, cid)
    if not c or status not in ("active", "stopped"):
        raise HTTPException(422, "طلب غير صالح")
    c.status = status
    u = db.get(User, c.user_id) if c.user_id else None
    if u and u.role != "admin":
        u.active = status == "active"
    audit.log(db, me, "code." + status, "code", cid)
    return c


@router.post("/admin/codes/{cid}/reset-device", response_model=CodeOut, tags=["admin"])
def code_reset_device(cid: int, db: Session = Depends(get_db), me: User = Depends(require())):
    """فك ربط الكود بالجهاز (لو الموظف غيّر موبايله)."""
    c = db.get(ActivationCode, cid)
    if not c:
        raise HTTPException(404, "غير موجود")
    c.device_id = None
    audit.log(db, me, "code.reset_device", "code", cid)
    return c


@router.get("/admin/audit", tags=["admin"])
def audit_list(limit: int = 100, db: Session = Depends(get_db), me: User = Depends(require("acc"))):
    rows = db.scalars(select(AuditLog).order_by(AuditLog.id.desc()).limit(min(limit, 500))).all()
    return [{"id": r.id, "ts": r.ts, "user_id": r.user_id, "action": r.action, "ref_type": r.ref_type, "ref_id": r.ref_id, "detail": r.detail} for r in rows]


@router.post("/dev/reopen-day/{rep_id}", tags=["dev"])
def dev_reopen(rep_id: int, db: Session = Depends(get_db), me: User = Depends(require())):
    """وضع المطوّر فقط: مش موجود في حسابات المناديب، ومقفول تماماً في الإنتاج (DEV_MODE=false)."""
    if not settings.dev_mode:
        raise HTTPException(404, "غير موجود")
    c = db.scalar(select(RepDayClose).where(RepDayClose.rep_id == rep_id, RepDayClose.day == today_cairo()))
    if c:
        from ..models import Invoice
        for i in db.scalars(select(Invoice).where(Invoice.rep_id == rep_id, Invoice.day == c.day)).all():
            i.locked = False
        db.delete(c)
    audit.log(db, me, "dev.reopen", "rep", rep_id)
    return {"ok": True}
