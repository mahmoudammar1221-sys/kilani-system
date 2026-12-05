"""مساعدات الأصناف والمناطق: مين يشوف إيه، وسعر البيع حسب منطقة المندوب."""
from __future__ import annotations
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session
from ..models import Product, Region, RegionProduct, User


def region_of_rep(db: Session, rep_id: int | None) -> Region | None:
    """منطقة المندوب (مندوب واحد لكل منطقة)."""
    if rep_id is None:
        return None
    reg = db.scalar(select(Region).where(Region.rep_id == rep_id, Region.active.is_(True)))
    if reg:
        return reg
    # مندوب إضافي: بيشتغل على المنطقة بس لما الزرار يبقى ON
    return db.scalar(select(Region).where(Region.extra_rep_id == rep_id, Region.extra_on.is_(True), Region.active.is_(True)))


def rep_scope_ids(db: Session, user) -> list[int]:
    """أرقام المناديب اللي المندوب ده يقدر يتعامل مع عملائهم: نفسه + مندوب المنطقة الأساسي لو هو مندوب إضافي شغّال."""
    ids = [user.id]
    reg = db.scalar(select(Region).where(Region.extra_rep_id == user.id, Region.extra_on.is_(True), Region.active.is_(True)))
    if reg and reg.rep_id:
        ids.append(reg.rep_id)
    return ids


def region_prices(db: Session, region_id: int) -> dict[int, int]:
    return {r.product_id: r.price_c for r in db.scalars(select(RegionProduct).where(RegionProduct.region_id == region_id))}


def visible_to(role: str, p: Product) -> bool:
    """ظهور الصنف حسب الدور (الإدارة والحسابات بيشوفوا كل حاجة)."""
    return {"sales": p.visible_sales, "buy": p.visible_buy, "rep": p.visible_reps}.get(role, True)


def can_see_cost(role: str) -> bool:
    """سعر الشراء بيظهر للإدارة والمشتريات والحسابات بس."""
    return role in ("admin", "buy", "acc")
