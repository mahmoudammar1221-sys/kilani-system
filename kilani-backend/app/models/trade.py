from datetime import date, datetime
from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Integer, JSON, Sequence, String, Text, CheckConstraint, UniqueConstraint, Index
from sqlalchemy.orm import Mapped, mapped_column
from .base import Base, Money, ts_col

invoice_seq = Sequence("invoice_no_seq", start=1000, metadata=Base.metadata)
purchase_seq = Sequence("purchase_no_seq", start=1000, metadata=Base.metadata)


class Invoice(Base):
    __tablename__ = "invoices"
    id: Mapped[int] = mapped_column(primary_key=True)
    client_uuid: Mapped[str | None] = mapped_column(String(40), unique=True)   # يمنع التكرار عند المزامنة
    no: Mapped[str] = mapped_column(String(20), unique=True)
    kind: Mapped[str] = mapped_column(String(10), default="sales")             # sales | special
    rep_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"))
    created_at: Mapped[datetime] = ts_col()
    day: Mapped[date] = mapped_column(Date, index=True)                        # يوم العمل بتوقيت القاهرة
    gross_c: Mapped[int] = mapped_column(Money)
    ret_deduct_c: Mapped[int] = mapped_column(Money, default=0)
    ret_replace_c: Mapped[int] = mapped_column(Money, default=0)
    gift_value_c: Mapped[int] = mapped_column(Money, default=0)
    credit_used_c: Mapped[int] = mapped_column(Money, default=0)
    credit_added_c: Mapped[int] = mapped_column(Money, default=0)
    due_c: Mapped[int] = mapped_column(Money)
    previous_debt_c: Mapped[int] = mapped_column(Money, default=0)
    paid_c: Mapped[int] = mapped_column(Money)                                 # إجمالي الكاش المستلم
    paid_to_invoice_c: Mapped[int] = mapped_column(Money)
    paid_to_old_c: Mapped[int] = mapped_column(Money, default=0)
    unpaid_c: Mapped[int] = mapped_column(Money)                               # متبقي الفاتورة الجديدة
    carry_over_c: Mapped[int] = mapped_column(Money, default=0)
    cogs_c: Mapped[int] = mapped_column(Money, default=0)
    gift_cost_c: Mapped[int] = mapped_column(Money, default=0)
    replace_cost_c: Mapped[int] = mapped_column(Money, default=0)
    profit_c: Mapped[int] = mapped_column(Money)
    pay_method: Mapped[str] = mapped_column(String(6))
    lat: Mapped[float | None] = mapped_column(Float)
    lng: Mapped[float | None] = mapped_column(Float)
    acc_m: Mapped[int | None]
    dist_m: Mapped[int | None]
    loc_ok: Mapped[bool | None] = mapped_column(Boolean)
    edited: Mapped[bool] = mapped_column(Boolean, default=False)
    locked: Mapped[bool] = mapped_column(Boolean, default=False)
    journal_entry_id: Mapped[int | None] = mapped_column(Integer)
    __table_args__ = (
        CheckConstraint("paid_to_invoice_c + unpaid_c = due_c", name="ck_inv_paid"),
        CheckConstraint("paid_c = paid_to_invoice_c + paid_to_old_c", name="ck_inv_paid2"),
        Index("ix_inv_rep_day", "rep_id", "day"),
    )


class InvoiceLine(Base):
    __tablename__ = "invoice_lines"
    id: Mapped[int] = mapped_column(primary_key=True)
    invoice_id: Mapped[int] = mapped_column(ForeignKey("invoices.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"))
    kind: Mapped[str] = mapped_column(String(14))            # sale | gift | return_deduct | return_replace
    qty: Mapped[int] = mapped_column(Integer)
    price_c: Mapped[int] = mapped_column(Money)
    cost_c: Mapped[int] = mapped_column(Money)
    __table_args__ = (CheckConstraint("qty > 0", name="ck_il_qty"),)


class StockMovement(Base):
    """المخزن الرئيسي (location='main') وسيارة كل مندوب (location='rep:<id>'): الرصيد = مجموع الحركات."""
    __tablename__ = "stock_movements"
    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    location: Mapped[str] = mapped_column(String(20), index=True)
    qty: Mapped[int] = mapped_column(Integer)                # موجب/سالب
    reason: Mapped[str] = mapped_column(String(20))          # purchase|distribution|sale|gift|replace|spoilage|shortage|void
    ref_type: Mapped[str | None] = mapped_column(String(20))
    ref_id: Mapped[int | None] = mapped_column(Integer)
    day: Mapped[date] = mapped_column(Date)
    created_at: Mapped[datetime] = ts_col()


class Distribution(Base):
    __tablename__ = "distributions"
    id: Mapped[int] = mapped_column(primary_key=True)
    rep_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    day: Mapped[date] = mapped_column(Date)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = ts_col()


class DistributionLine(Base):
    __tablename__ = "distribution_lines"
    id: Mapped[int] = mapped_column(primary_key=True)
    distribution_id: Mapped[int] = mapped_column(ForeignKey("distributions.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"))
    qty: Mapped[int] = mapped_column(Integer)
    __table_args__ = (CheckConstraint("qty > 0", name="ck_dl_qty"),)


class Supplier(Base):
    __tablename__ = "suppliers"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    balance_c: Mapped[int] = mapped_column(Money, default=0)   # المتبقي للمورد


class SupplierProduct(Base):
    """أصناف كل مورد وسعر الشراء منه (الصنف الواحد ممكن يتورّد من أكتر من مورد بأسعار مختلفة)."""
    __tablename__ = "supplier_products"
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id", ondelete="CASCADE"), primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), primary_key=True)
    cost_c: Mapped[int] = mapped_column(Money)
    __table_args__ = (CheckConstraint("cost_c >= 0", name="ck_sp_cost"),)


class Purchase(Base):
    __tablename__ = "purchases"
    id: Mapped[int] = mapped_column(primary_key=True)
    client_uuid: Mapped[str | None] = mapped_column(String(40), unique=True)
    no: Mapped[str] = mapped_column(String(20), unique=True)
    kind: Mapped[str] = mapped_column(String(10), default="regular")   # regular | special
    supplier_id: Mapped[int] = mapped_column(ForeignKey("suppliers.id"))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = ts_col()
    day: Mapped[date] = mapped_column(Date, index=True)
    total_c: Mapped[int] = mapped_column(Money)
    paid_c: Mapped[int] = mapped_column(Money, default=0)      # المدفوع للمورد
    remaining_c: Mapped[int] = mapped_column(Money, default=0) # المتبقي للمورد
    locked: Mapped[bool] = mapped_column(Boolean, default=False)
    journal_entry_id: Mapped[int | None] = mapped_column(Integer)
    __table_args__ = (CheckConstraint("paid_c + remaining_c = total_c", name="ck_pur_paid"),)


class PurchaseLine(Base):
    __tablename__ = "purchase_lines"
    id: Mapped[int] = mapped_column(primary_key=True)
    purchase_id: Mapped[int] = mapped_column(ForeignKey("purchases.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"))
    qty: Mapped[int] = mapped_column(Integer)
    cost_c: Mapped[int] = mapped_column(Money)
    __table_args__ = (CheckConstraint("qty > 0", name="ck_pl_qty"),)


class Collection(Base):
    """تحصيل دين من عميل بدون فاتورة جديدة."""
    __tablename__ = "collections"
    id: Mapped[int] = mapped_column(primary_key=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"))
    rep_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    amount_c: Mapped[int] = mapped_column(Money)
    day: Mapped[date] = mapped_column(Date)
    created_at: Mapped[datetime] = ts_col()


class RepReturn(Base):
    """الراجع: بضاعة كانت مع المندوب وما اتباعتش، بيسلّمها للمخزن (بسعر الشراء). مش خسارة إلا التالف منها."""
    __tablename__ = "rep_returns"
    id: Mapped[int] = mapped_column(primary_key=True)
    rep_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    day: Mapped[date] = mapped_column(Date, index=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = ts_col()
    journal_entry_id: Mapped[int | None] = mapped_column(Integer)


class RepReturnLine(Base):
    __tablename__ = "rep_return_lines"
    id: Mapped[int] = mapped_column(primary_key=True)
    return_id: Mapped[int] = mapped_column(ForeignKey("rep_returns.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"))
    qty: Mapped[int] = mapped_column(Integer)
    condition: Mapped[str] = mapped_column(String(8))        # good (رجع المخزن) | spoiled (تالف)
    cost_c: Mapped[int] = mapped_column(Money)               # سعر الشراء وقت الإرجاع (متثبّت)
    __table_args__ = (CheckConstraint("qty > 0", name="ck_rrl_qty"),)
