from datetime import datetime
from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, Numeric, String, Float, JSON, CheckConstraint, UniqueConstraint, false, true
from sqlalchemy.orm import Mapped, mapped_column
from .base import Base, Money, ts_col


class Category(Base):
    __tablename__ = "categories"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80), unique=True)
    sort: Mapped[int] = mapped_column(Integer, default=0)


class Product(Base):
    __tablename__ = "products"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id"))
    unit_type: Mapped[str] = mapped_column(String(8))        # piece | bag | tray
    pieces: Mapped[int | None]                               # لو كيس
    weight_g: Mapped[int | None]                             # لو طبق
    price_c: Mapped[int] = mapped_column(Money)
    cost_c: Mapped[int] = mapped_column(Money)
    barcode: Mapped[str] = mapped_column(String(13), unique=True)
    perishable: Mapped[bool] = mapped_column(Boolean, default=False)   # العيش: المتبقي بيتعدم آخر اليوم
    min_stock: Mapped[int] = mapped_column(Integer, default=0)         # تنبيه النواقص في المخزن الرئيسي
    voice_keys: Mapped[list | None] = mapped_column(JSON)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    # الظهور: الإدارة بتحدد الصنف يظهر لمين (الأصناف قائمة واحدة، والتطبيقات بتقرا منها)
    visible_sales: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    visible_buy: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    visible_reps: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    updated_at: Mapped[datetime] = ts_col()
    __table_args__ = (
        CheckConstraint("price_c >= 0 AND cost_c >= 0", name="ck_prod_money"),
        CheckConstraint("unit_type <> 'bag' OR COALESCE(pieces,0) > 0", name="ck_prod_bag"),
        CheckConstraint("unit_type <> 'tray' OR COALESCE(weight_g,0) > 0", name="ck_prod_tray"),
    )


class ProductList(Base):
    __tablename__ = "product_lists"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))


class ProductListItem(Base):
    __tablename__ = "product_list_items"
    list_id: Mapped[int] = mapped_column(ForeignKey("product_lists.id", ondelete="CASCADE"), primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), primary_key=True)


class Customer(Base):
    __tablename__ = "customers"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    icon: Mapped[str | None] = mapped_column(String(8))
    color: Mapped[int] = mapped_column(Integer, default=0)
    rep_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), index=True)
    lat: Mapped[float | None] = mapped_column(Float)
    lng: Mapped[float | None] = mapped_column(Float)
    status: Mapped[str] = mapped_column(String(10), default="pending")   # pending | active | rejected
    debt_c: Mapped[int] = mapped_column(Money, default=0)     # دين مرحّل: ما بيتصفّرش بالشهر الجديد
    credit_c: Mapped[int] = mapped_column(Money, default=0)   # رصيد دائن من مرتجع
    price_mul: Mapped[float] = mapped_column(Numeric(6, 4), default=1)
    created_at: Mapped[datetime] = ts_col()
    __table_args__ = (CheckConstraint("debt_c >= 0 AND credit_c >= 0", name="ck_cust_nonneg"),)


class Region(Base):
    """منطقة = مندوب ثابت + أصناف بأسعار بيع خاصة بيها. سعر الشراء واحد في كل المناطق (على الصنف نفسه)."""
    __tablename__ = "regions"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    rep_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), unique=True)   # مندوب واحد ثابت لكل منطقة
    extra_rep_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), unique=True)   # مندوب إضافي (بيشتغل بس لما يكون ON)
    extra_rep_on: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = ts_col()


class RegionProduct(Base):
    __tablename__ = "region_products"
    region_id: Mapped[int] = mapped_column(ForeignKey("regions.id", ondelete="CASCADE"), primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), primary_key=True)
    price_c: Mapped[int] = mapped_column(Money)
    __table_args__ = (CheckConstraint("price_c >= 0", name="ck_rp_price"),)
