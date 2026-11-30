"""مساعدات الأصناف والمناطق: مين يشوف إيه، وسعر البيع حسب منطقة المندوب."""
from __future__ import annotations
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session
from ..models import Product, Region, RegionProduct, User


def region_of_rep(db: Session, rep_id: int | None) -> Region | None:
    """منطقة المندوب: لو هو المندوب الثابت، أو المندوب الإضافي والزرار ON."""
    if rep_id is None:
        return None
    return db.scalar(select(Region).where(Region.active.is_(True), or_(
        Region.rep_id == rep_id, and_(Region.extra_rep_id == rep_id, Region.extra_rep_on.is_(True)))))


def region_rep_ids(db: Session, rep_id: int) -> list[int]:
    """المناديب اللي شغالين دلوقتي على نفس منطقة المندوب ده (الثابت + الإضافي لو ON). المندوب من غير منطقة = نفسه بس."""
    reg = region_of_rep(db, rep_id)
    if not reg:
        return [rep_id]
    return [x for x in (reg.rep_id, reg.extra_rep_id if reg.extra_rep_on else None) if x is not None]


def customer_owner(db: Session, rep_id: int) -> int:
    """العملاء بيتبعوا المنطقة: عميل جديد من المندوب الإضافي بيتسجّل على المندوب الثابت، فمتضيعش لما الإضافي يتقفل."""
    reg = region_of_rep(db, rep_id)
    return reg.rep_id if reg and reg.rep_id else rep_id


def extra_is_off(db: Session, rep_id: int) -> bool:
    """هل المندوب ده إضافي على منطقة ومقفول (OFF)؟ (عشان نقوله السبب بدل رسالة عامة)"""
    return bool(db.scalar(select(Region.id).where(Region.active.is_(True), Region.extra_rep_id == rep_id, Region.extra_rep_on.is_(False))))


def region_prices(db: Session, region_id: int) -> dict[int, int]:
    return {r.product_id: r.price_c for r in db.scalars(select(RegionProduct).where(RegionProduct.region_id == region_id))}


def visible_to(role: str, p: Product) -> bool:
    """ظهور الصنف حسب الدور (الإدارة والحسابات بيشوفوا كل حاجة)."""
    return {"sales": p.visible_sales, "buy": p.visible_buy, "rep": p.visible_reps}.get(role, True)


def can_see_cost(role: str) -> bool:
    """سعر الشراء بيظهر للإدارة والمشتريات والحسابات بس."""
    return role in ("admin", "buy", "acc")
