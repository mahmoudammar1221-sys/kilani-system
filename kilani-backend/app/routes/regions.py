"""المناطق: كل منطقة ليها مندوب ثابت (واحد بس) وأصناف بأسعار بيع خاصة بيها. سعر الشراء واحد على الصنف نفسه."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session
from ..db import get_db
from ..models import Customer, Product, Region, RegionProduct, User
from ..schemas import RegionIn, RegionPatch, RegionPriceIn
from ..security import require
from ..services import audit

router = APIRouter(prefix="/regions", tags=["regions"])


def _get(db: Session, rid: int) -> Region:
    r = db.get(Region, rid)
    if not r:
        raise HTTPException(404, "المنطقة غير موجودة")
    return r


def _taken(db: Session, rep_id: int, except_region_id: int) -> Region | None:
    """منطقة تانية شغالة المندوب ده عليها (ثابت أو إضافي)."""
    return db.scalar(select(Region).where(Region.active.is_(True), Region.id != except_region_id,
                                          or_(Region.rep_id == rep_id, Region.extra_rep_id == rep_id)))


def _set_extra(db: Session, region: Region, rep_id: int | None) -> None:
    """المندوب الإضافي: بيشتغل على نفس أصناف وأسعار وعملاء المنطقة بس لما الزرار يكون ON (بعربيته ومخزونه هو)."""
    if rep_id is not None:
        rep = db.get(User, rep_id)
        if not rep or rep.role != "rep" or not rep.active:
            raise HTTPException(422, "لازم تختار مندوب شغّال")
        if rep_id == region.rep_id:
            raise HTTPException(409, "ده المندوب الثابت للمنطقة — اختار مندوب تاني")
        other = _taken(db, rep_id, region.id)
        if other:
            raise HTTPException(409, f"المندوب ده على منطقة «{other.name}» — شيله منها الأول")
    region.extra_rep_id = rep_id
    if rep_id is None:
        region.extra_rep_on = False
    db.flush()


def _set_rep(db: Session, region: Region, rep_id: int | None) -> int:
    """بيربط مندوب بالمنطقة (مندوب واحد لكل منطقة، ومنطقة واحدة لكل مندوب). بيرجّع عدد العملاء اللي اتنقلوا للمندوب الجديد."""
    moved = 0
    if rep_id is not None:
        rep = db.get(User, rep_id)
        if not rep or rep.role != "rep" or not rep.active:
            raise HTTPException(422, "لازم تختار مندوب شغّال")
        if region.extra_rep_id == rep_id:
            raise HTTPException(409, "المندوب ده هو المندوب الإضافي في نفس المنطقة — شيله منه الأول")
        other = _taken(db, rep_id, region.id)
        if other:
            raise HTTPException(409, f"المندوب ده على منطقة «{other.name}» — شيله منها الأول")
    old = region.rep_id
    if old is not None and rep_id is not None and old != rep_id:
        # المنطقة هي اللي بتملك العملاء: عملاء المندوب القديم بيروحوا للمندوب الجديد
        moved = db.execute(update(Customer).where(Customer.rep_id == old).values(rep_id=rep_id)).rowcount or 0
    region.rep_id = rep_id
    db.flush()
    return moved


@router.get("")
def list_regions(db: Session = Depends(get_db), u: User = Depends(require())):
    prod_n = dict(db.execute(select(RegionProduct.region_id, func.count()).group_by(RegionProduct.region_id)).all())
    names = {x.id: x.name for x in db.scalars(select(User).where(User.role == "rep"))}
    cust_n = dict(db.execute(select(Customer.rep_id, func.count()).where(Customer.status != "rejected").group_by(Customer.rep_id)).all())
    return [{"id": r.id, "name": r.name, "active": r.active, "rep_id": r.rep_id, "rep_name": names.get(r.rep_id),
             "extra_rep_id": r.extra_rep_id, "extra_rep_name": names.get(r.extra_rep_id), "extra_rep_on": r.extra_rep_on,
             "products_count": int(prod_n.get(r.id, 0)), "customers_count": int(cust_n.get(r.rep_id, 0)) if r.rep_id else 0}
            for r in db.scalars(select(Region).order_by(Region.active.desc(), Region.id))]


@router.post("")
def create_region(d: RegionIn, db: Session = Depends(get_db), u: User = Depends(require())):
    if db.scalar(select(Region.id).where(Region.name == d.name, Region.active.is_(True))):
        raise HTTPException(409, "فيه منطقة بنفس الاسم")
    r = Region(name=d.name)
    db.add(r)
    db.flush()
    _set_rep(db, r, d.rep_id)
    audit.log(db, u, "region.create", "region", r.id, name=r.name, rep=d.rep_id)
    return {"id": r.id}


@router.patch("/{rid}")
def update_region(rid: int, d: RegionPatch, db: Session = Depends(get_db), u: User = Depends(require())):
    r = _get(db, rid)
    moved = 0
    if d.name is not None:
        r.name = d.name
    if "rep_id" in d.model_fields_set:
        moved = _set_rep(db, r, d.rep_id)
    if "extra_rep_id" in d.model_fields_set:
        _set_extra(db, r, d.extra_rep_id)
    if d.extra_rep_on is not None:
        if d.extra_rep_on and r.extra_rep_id is None:
            raise HTTPException(422, "اختار المندوب الإضافي الأول")
        r.extra_rep_on = d.extra_rep_on
    if d.active is not None:
        r.active = d.active
        if not d.active:
            r.rep_id, r.extra_rep_id, r.extra_rep_on = None, None, False
    db.flush()
    audit.log(db, u, "region.update", "region", rid, **d.model_dump(exclude_unset=True))
    return {"ok": True, "customers_moved": moved}


@router.delete("/{rid}")
def delete_region(rid: int, db: Session = Depends(get_db), u: User = Depends(require())):
    """بيوقف المنطقة (مش بيمسحها، عشان تاريخ الفواتير)، والمندوب بيتحرّر."""
    r = _get(db, rid)
    r.active, r.rep_id, r.extra_rep_id, r.extra_rep_on = False, None, None, False
    audit.log(db, u, "region.deactivate", "region", rid)
    return {"ok": True}


@router.get("/{rid}")
def region_detail(rid: int, db: Session = Depends(get_db), u: User = Depends(require())):
    r = _get(db, rid)
    rep = db.get(User, r.rep_id) if r.rep_id else None
    extra = db.get(User, r.extra_rep_id) if r.extra_rep_id else None
    rows = db.execute(select(RegionProduct, Product).join(Product, Product.id == RegionProduct.product_id)
                      .where(RegionProduct.region_id == rid).order_by(Product.category_id, Product.id)).all()
    return {"id": r.id, "name": r.name, "active": r.active, "rep_id": r.rep_id, "rep_name": rep.name if rep else None,
            "extra_rep_id": r.extra_rep_id, "extra_rep_name": extra.name if extra else None, "extra_rep_on": r.extra_rep_on,
            "products": [{"product_id": p.id, "name": p.name, "unit_type": p.unit_type, "active": p.active, "cost_c": p.cost_c,
                          "default_price_c": p.price_c, "price_c": rp.price_c, "margin_c": rp.price_c - p.cost_c,
                          "below_cost": rp.price_c < p.cost_c} for rp, p in rows]}


@router.put("/{rid}/products/{pid}")
def set_price(rid: int, pid: int, d: RegionPriceIn, db: Session = Depends(get_db), u: User = Depends(require())):
    """إضافة صنف للمنطقة أو تعديل سعر بيعه فيها. الفواتير اللي اتعملت قبل كده ما بتتغيّرش."""
    _get(db, rid)
    p = db.get(Product, pid)
    if not p:
        raise HTTPException(404, "الصنف غير موجود")
    rp = db.get(RegionProduct, (rid, pid))
    old = rp.price_c if rp else None
    if rp:
        rp.price_c = d.price_c
    else:
        db.add(RegionProduct(region_id=rid, product_id=pid, price_c=d.price_c))
    db.flush()
    audit.log(db, u, "region.price", "region", rid, product=pid, old=old, new=d.price_c)
    return {"ok": True, "below_cost": d.price_c < p.cost_c}


@router.delete("/{rid}/products/{pid}")
def remove_product(rid: int, pid: int, db: Session = Depends(get_db), u: User = Depends(require())):
    rp = db.get(RegionProduct, (rid, pid))
    if not rp:
        raise HTTPException(404, "الصنف مش في المنطقة دي")
    db.delete(rp)
    audit.log(db, u, "region.product.remove", "region", rid, product=pid)
    return {"ok": True}


@router.post("/{rid}/products/fill")
def fill_products(rid: int, db: Session = Depends(get_db), u: User = Depends(require())):
    """يضيف كل الأصناف الشغّالة اللي لسه مش في المنطقة بالسعر العام (وبعدها تعدّل أسعارها)."""
    _get(db, rid)
    have = set(db.scalars(select(RegionProduct.product_id).where(RegionProduct.region_id == rid)).all())
    n = 0
    for p in db.scalars(select(Product).where(Product.active.is_(True))):
        if p.id not in have:
            db.add(RegionProduct(region_id=rid, product_id=p.id, price_c=p.price_c))
            n += 1
    audit.log(db, u, "region.fill", "region", rid, added=n)
    return {"added": n}
