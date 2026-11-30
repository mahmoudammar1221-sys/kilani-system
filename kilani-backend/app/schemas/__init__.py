from datetime import date, datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---- auth / users ----
class LoginIn(BaseModel):
    username: str | None = None          # أو كود التفعيل
    code: str | None = None
    password: str
    device_id: str | None = None


class ActivateIn(BaseModel):
    code: str = Field(min_length=4, max_length=12)
    password: str = Field(min_length=6)
    device_id: str


class ChangePasswordIn(BaseModel):
    old_password: str
    new_password: str = Field(min_length=6)


class TokenOut(BaseModel):
    access_token: str
    role: str
    role_label: str
    user_id: int
    name: str


class UserIn(BaseModel):
    username: str | None = None
    name: str
    role: Literal["admin", "rep", "sales", "buy", "acc", "driver"]
    password: str | None = Field(default=None, min_length=6)
    price_limit_pct: int = 5
    gift_limit_c: int = 6000


class UserOut(ORM):
    id: int
    username: str | None
    name: str
    role: str
    active: bool
    price_limit_pct: int
    gift_limit_c: int
    tracking_on: bool


class ProfileIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)


class CodeIn(BaseModel):
    """توليد كود: اختار الدور واكتب اسم الموظف، والسيرفر بيعمل الموظف والكود مع بعض."""
    app: Literal["reps", "sales", "buy", "acc", "driver"]
    holder_name: str | None = Field(default=None, max_length=120)
    user_id: int | None = None


class CodeOut(ORM):
    id: int
    app: str
    code: str
    holder_name: str | None
    status: str
    device_id: str | None
    user_id: int | None = None
    activated_at: datetime | None = None


# ---- catalog ----
class ProductIn(BaseModel):
    name: str
    category_id: int
    unit_type: Literal["piece", "bag", "tray"]
    pieces: int | None = None
    weight_g: int | None = None
    price_c: int = Field(ge=0)
    cost_c: int | None = Field(default=None, ge=0)
    perishable: bool = False
    min_stock: int = 0
    voice_keys: list[str] | None = None
    visible_sales: bool = True
    visible_buy: bool = True
    visible_reps: bool = True


class ProductPatch(BaseModel):
    """تعديل صنف (الإدارة بس). أي حقل مش مبعوت بيفضل زي ما هو."""
    name: str | None = Field(default=None, min_length=1, max_length=120)
    category_id: int | None = None
    unit_type: Literal["piece", "bag", "tray"] | None = None
    pieces: int | None = None
    weight_g: int | None = None
    price_c: int | None = Field(default=None, ge=0)      # السعر العام (للفواتير الخاصة)
    cost_c: int | None = Field(default=None, ge=0)       # سعر الشراء (واحد لكل المناطق)
    perishable: bool | None = None
    min_stock: int | None = Field(default=None, ge=0)
    voice_keys: list[str] | None = None
    visible_sales: bool | None = None
    visible_buy: bool | None = None
    visible_reps: bool | None = None
    active: bool | None = None


class PriceIn(BaseModel):
    price_c: int = Field(ge=0)


class ProductOut(ORM):
    id: int
    name: str
    category_id: int
    unit_type: str
    pieces: int | None
    weight_g: int | None
    price_c: int
    cost_c: int | None
    barcode: str
    perishable: bool
    min_stock: int
    active: bool
    visible_sales: bool = True
    visible_buy: bool = True
    visible_reps: bool = True


class ListIn(BaseModel):
    name: str
    product_ids: list[int]


class CustomerIn(BaseModel):
    name: str
    icon: str | None = "🏪"
    lat: float
    lng: float
    client_uuid: str | None = None


class CustomerOut(ORM):
    id: int
    name: str
    icon: str | None
    color: int
    rep_id: int | None
    lat: float | None
    lng: float | None
    status: str
    debt_c: int
    credit_c: int
    price_mul: float = 1.0


# ---- invoices ----
class LineIn(BaseModel):
    product_id: int
    kind: Literal["sale", "gift", "return_deduct", "return_replace"] = "sale"
    qty: int = Field(gt=0)
    price_c: int | None = Field(default=None, ge=0)


class InvoiceIn(BaseModel):
    client_uuid: str | None = Field(default=None, max_length=40)
    kind: Literal["sales", "special"] = "sales"
    customer_id: int
    rep_id: int | None = None
    lines: list[LineIn] = Field(min_length=1)
    pay_method: Literal["cash", "credit"] = "cash"
    paid_c: int | None = Field(default=None, ge=0)
    lat: float | None = None
    lng: float | None = None
    acc_m: int | None = None


class InvoiceOut(ORM):
    id: int
    no: str
    kind: str
    customer_id: int
    rep_id: int | None
    created_at: datetime
    day: date
    gross_c: int
    ret_deduct_c: int
    gift_value_c: int
    credit_used_c: int
    credit_added_c: int
    ret_replace_c: int
    due_c: int
    previous_debt_c: int
    paid_c: int
    paid_to_old_c: int
    unpaid_c: int
    carry_over_c: int
    profit_c: int
    pay_method: str
    dist_m: int | None
    loc_ok: bool | None
    edited: bool
    locked: bool


class SyncItem(BaseModel):
    invoice: InvoiceIn


class SyncBatch(BaseModel):
    items: list[InvoiceIn] = Field(max_length=200)


# ---- stock / purchasing ----
class QtyLine(BaseModel):
    product_id: int
    qty: int = Field(gt=0)


class DistributionIn(BaseModel):
    rep_id: int
    lines: list[QtyLine] = Field(min_length=1)


class PurchaseLineIn(BaseModel):
    product_id: int
    qty: int = Field(gt=0)
    cost_c: int = Field(ge=0)


class PurchaseIn(BaseModel):
    client_uuid: str | None = Field(default=None, max_length=40)
    supplier_id: int
    kind: Literal["regular", "special"] = "regular"
    lines: list[PurchaseLineIn] = Field(min_length=1)
    paid_c: int = Field(default=0, ge=0)


class SupplierIn(BaseModel):
    name: str


class SupplierPayIn(BaseModel):
    amount_c: int = Field(gt=0)


class PurchaseOut(ORM):
    id: int
    no: str
    kind: str
    supplier_id: int
    day: date
    total_c: int
    paid_c: int
    remaining_c: int


# ---- treasury / closing ----
class ExpenseIn(BaseModel):
    kind: Literal["fixed", "variable"] = "variable"
    category: str
    amount_c: int = Field(gt=0)
    note: str | None = None
    day: date | None = None
    scope: Literal["regular", "special"] = "regular"
    invoice_id: int | None = None          # إجباري لو scope=special


class HandoverIn(BaseModel):
    rep_id: int
    received_c: int = Field(ge=0)
    note: str | None = None


class CollectionIn(BaseModel):
    customer_id: int
    amount_c: int = Field(gt=0)


class CloseIn(BaseModel):
    actual: dict[int, int] = {}          # product_id → الكمية الفعلية معاه
    confirm: bool = False                # لازم true بعد نافذة التأكيد (مفيش رجوع)


class StampIn(BaseModel):
    comment: str | None = None


class DecisionIn(BaseModel):
    decision: Literal["ok", "rejected"]


class PingIn(BaseModel):
    lat: float
    lng: float
    acc_m: int | None = None


class TrackingIn(BaseModel):
    on: bool


class ChatIn(BaseModel):
    body: str | None = None
    kind: Literal["text", "voice"] = "text"
    voice_secs: int | None = None


# ---- regions ----
class RegionIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    rep_id: int | None = None


class RegionPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    rep_id: int | None = None            # لو اتبعت null يتشال المندوب من المنطقة
    extra_rep_id: int | None = None      # المندوب الإضافي (null = يتشال، وبيتقفل لوحده)
    extra_rep_on: bool | None = None     # ON/OFF للمندوب الإضافي
    active: bool | None = None


class RegionPriceIn(BaseModel):
    price_c: int = Field(ge=0)


# ---- الراجع (المندوب يسلّم المتبقي للمخزن) ----
class ReturnLineIn(BaseModel):
    product_id: int
    qty: int = Field(gt=0)
    condition: Literal["good", "spoiled"] = "good"


class RepReturnIn(BaseModel):
    rep_id: int
    lines: list[ReturnLineIn] = Field(min_length=1)


# ---- تكاليف عربية السواق ----
class DriverExpenseIn(BaseModel):
    category: str = Field(min_length=1, max_length=40)
    amount_c: int = Field(gt=0)
    note: str | None = Field(default=None, max_length=200)
    driver_id: int | None = None         # للإدارة/الحسابات بس (السواق بيسجّل على نفسه)
