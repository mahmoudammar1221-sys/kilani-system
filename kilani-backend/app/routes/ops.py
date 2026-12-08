"""الموردين وأسعارهم، التنبيهات والرقابة، وشهر جديد."""
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from ..db import get_db
from ..models import AuditLog, Product, Supplier, SupplierProduct, User
from ..security import require, verify_password
from ..services import activity, audit, rollover

router = APIRouter()


class SPItem(BaseModel):
    product_id: int
    cost_c: int = Field(ge=0)


class SPIn(BaseModel):
    items: list[SPItem]


class NameIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)


class NewMonthIn(BaseModel):
    password: str
    confirm: str
    force: bool = False


# ---------- الموردين وأصنافهم ----------
@router.get("/suppliers/{sid}/products", tags=["purchasing"])
def supplier_products(sid: int, db: Session = Depends(get_db), u: User = Depends(require("buy", "acc"))):
    """أصناف المورد بسعر الشراء منه (اللي بيظهر لموظف المشتريات لما يختار المورد)."""
    if not db.get(Supplier, sid):
        raise HTTPException(404, "المورد غير موجود")
    q = (select(SupplierProduct.product_id, Product.name, SupplierProduct.cost_c, Product.cost_c)
         .join(Product, Product.id == SupplierProduct.product_id)
         .where(SupplierProduct.supplier_id == sid, Product.active.is_(True)).order_by(Product.name))
    if u.role == "buy":
        q = q.where(Product.visible_buy.is_(True))
    return [{"product_id": p, "name": n, "cost_c": c, "std_cost_c": sc} for p, n, c, sc in db.execute(q)]


@router.put("/suppliers/{sid}/products", tags=["purchasing"])
def set_supplier_products(sid: int, d: SPIn, db: Session = Depends(get_db), u: User = Depends(require())):
    """الإدارة بس: بتحدد أصناف المورد وسعر الشراء منه (بيستبدل القايمة القديمة)."""
    s = db.get(Supplier, sid)
    if not s:
        raise HTTPException(404, "المورد غير موجود")
    want = {i.product_id: i.cost_c for i in d.items}
    if want:
        found = set(db.scalars(select(Product.id).where(Product.id.in_(want))))
        if len(found) != len(want):
            raise HTTPException(422, "فيه صنف غير موجود")
    cur = {r.product_id: r for r in db.scalars(select(SupplierProduct).where(SupplierProduct.supplier_id == sid))}
    for pid, r in cur.items():
        if pid not in want:
            db.delete(r)
        elif r.cost_c != want[pid]:
            r.cost_c = want[pid]
    for pid, c in want.items():
        if pid not in cur:
            db.add(SupplierProduct(supplier_id=sid, product_id=pid, cost_c=c))
    audit.log(db, u, "supplier.products", "supplier", sid, count=len(want), name=s.name)
    return {"ok": True, "count": len(want)}


@router.patch("/suppliers/{sid}", tags=["purchasing"])
def rename_supplier(sid: int, d: NameIn, db: Session = Depends(get_db), u: User = Depends(require())):
    s = db.get(Supplier, sid)
    if not s:
        raise HTTPException(404, "المورد غير موجود")
    if db.scalar(select(Supplier.id).where(Supplier.name == d.name.strip(), Supplier.id != sid)):
        raise HTTPException(409, "فيه مورد بنفس الاسم")
    s.name = d.name.strip()
    return {"id": s.id, "name": s.name}


@router.get("/suppliers-compare", tags=["purchasing"])
def suppliers_compare(db: Session = Depends(get_db), u: User = Depends(require("buy", "acc"))):
    """الأصناف المتشابهة عند أكتر من مورد: كل مورد وسعره، وأرخص واحد."""
    rows = db.execute(select(SupplierProduct.product_id, Product.name, SupplierProduct.supplier_id, Supplier.name, SupplierProduct.cost_c)
                      .join(Product, Product.id == SupplierProduct.product_id).join(Supplier, Supplier.id == SupplierProduct.supplier_id)
                      .where(Product.active.is_(True)).order_by(Product.name, SupplierProduct.cost_c)).all()
    out: dict[int, dict] = {}
    for pid, pn, sid, sn, c in rows:
        o = out.setdefault(pid, {"product_id": pid, "name": pn, "suppliers": []})
        o["suppliers"].append({"supplier_id": sid, "name": sn, "cost_c": c})
    for o in out.values():
        o["cheapest_id"] = o["suppliers"][0]["supplier_id"]
    return sorted(out.values(), key=lambda o: (-len(o["suppliers"]), o["name"]))


# ---------- التنبيهات: مين عمل إيه ----------
@router.get("/admin/activity", tags=["admin"])
def activity_feed(after: int = 0, limit: int = Query(80, le=300), only: str = Query("all", pattern="^(all|alerts)$"),
                  db: Session = Depends(get_db), u: User = Depends(require())):
    last = int(db.scalar(select(func.coalesce(func.max(AuditLog.id), 0))) or 0)
    q = select(AuditLog, User.name, User.role).outerjoin(User, User.id == AuditLog.user_id).order_by(AuditLog.id.desc()).limit(limit)
    if after:
        q = q.where(AuditLog.id > after)
    if only == "alerts":
        q = q.where(AuditLog.action.like("alert.%"))
    ROLE = {"rep": "مندوب", "sales": "مبيعات", "buy": "مشتريات", "acc": "حسابات", "driver": "سواق", "admin": "الإدارة"}
    items = []
    for a, name, role in db.execute(q):
        who = f"{ROLE.get(role, '')} {name}".strip() if name else "النظام"
        icon, text, level = activity.describe(a.action, a.ref_type, a.ref_id, a.detail, who)
        items.append({"id": a.id, "ts": a.ts.isoformat() if a.ts else None, "who": who, "role": role, "icon": icon, "text": text, "level": level})
    return {"last_id": last, "items": items}


# ---------- شهر جديد ----------
@router.get("/admin/period", tags=["admin"])
def period(db: Session = Depends(get_db), u: User = Depends(require())):
    return {"start": rollover.period_start(db), "blockers": rollover.blockers(db)}


@router.post("/admin/new-month", tags=["admin"])
def new_month(d: NewMonthIn, db: Session = Depends(get_db), u: User = Depends(require())):
    if u.role != "admin":
        raise HTTPException(403, "الإدارة العامة بس")
    if d.confirm.strip() != "شهر جديد":
        raise HTTPException(422, "اكتب عبارة التأكيد «شهر جديد» بالظبط")
    if not verify_password(d.password, u.pass_hash):
        audit.log(db, u, "newmonth.bad_password")
        db.commit()
        raise HTTPException(403, "كلمة السر غلط")
    return rollover.run(db, u, d.force)
