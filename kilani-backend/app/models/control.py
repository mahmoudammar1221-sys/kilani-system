from datetime import date, datetime
from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Integer, JSON, String, Text, CheckConstraint, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from .base import Base, Money, ts_col


class RepDayClose(Base):
    __tablename__ = "rep_day_closes"
    id: Mapped[int] = mapped_column(primary_key=True)
    rep_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    day: Mapped[date] = mapped_column(Date)
    closed_at: Mapped[datetime] = ts_col()
    status: Mapped[str] = mapped_column(String(6))           # green | red
    cash_expected_c: Mapped[int] = mapped_column(Money, default=0)
    spoilage_cost_c: Mapped[int] = mapped_column(Money, default=0)
    shortage_cost_c: Mapped[int] = mapped_column(Money, default=0)
    __table_args__ = (UniqueConstraint("rep_id", "day", name="uq_close_rep_day"),)


class RepDayCloseLine(Base):
    __tablename__ = "rep_day_close_lines"
    id: Mapped[int] = mapped_column(primary_key=True)
    close_id: Mapped[int] = mapped_column(ForeignKey("rep_day_closes.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"))
    opening: Mapped[int] = mapped_column(Integer)
    received: Mapped[int] = mapped_column(Integer)
    sold: Mapped[int] = mapped_column(Integer)
    gifts: Mapped[int] = mapped_column(Integer)
    replaced: Mapped[int] = mapped_column(Integer)
    expected: Mapped[int] = mapped_column(Integer)
    actual: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(8))
    returned: Mapped[int] = mapped_column(Integer, default=0, server_default="0")   # اللي سلّمه للمخزن (الراجع) قبل القفل


class Handover(Base):
    """استلام كاش المندوب في الخزينة آخر اليوم."""
    __tablename__ = "handovers"
    id: Mapped[int] = mapped_column(primary_key=True)
    rep_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    day: Mapped[date] = mapped_column(Date)
    expected_c: Mapped[int] = mapped_column(Money)
    received_c: Mapped[int] = mapped_column(Money)
    received_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    note: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = ts_col()


class DivisionDay(Base):
    """أيقونة يوم في تقفيل الشفت (مبيعات/مشتريات) + ختم المحاسب."""
    __tablename__ = "division_days"
    division: Mapped[str] = mapped_column(String(6), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    acc_stamp_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    acc_stamp_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    acc_comment: Mapped[str | None] = mapped_column(String(300))


class Approval(Base):
    __tablename__ = "approvals"
    id: Mapped[int] = mapped_column(primary_key=True)
    division: Mapped[str] = mapped_column(String(6))         # sales | buy  (المناديب جوه sales)
    kind: Mapped[str] = mapped_column(String(40))
    ref_type: Mapped[str | None] = mapped_column(String(20))
    ref_id: Mapped[int | None] = mapped_column(Integer)
    text: Mapped[str] = mapped_column(String(400))
    requested_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    requested_at: Mapped[datetime] = ts_col()
    status: Mapped[str] = mapped_column(String(10), default="pending")   # pending | ok | rejected
    decided_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Account(Base):
    __tablename__ = "accounts"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(8), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    type: Mapped[str] = mapped_column(String(10))            # asset|liability|equity|revenue|expense


class JournalEntry(Base):
    __tablename__ = "journal_entries"
    id: Mapped[int] = mapped_column(primary_key=True)
    day: Mapped[date] = mapped_column(Date, index=True)
    created_at: Mapped[datetime] = ts_col()
    memo: Mapped[str | None] = mapped_column(String(200))
    source_type: Mapped[str | None] = mapped_column(String(20))
    source_id: Mapped[int | None] = mapped_column(Integer)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    reverses_id: Mapped[int | None] = mapped_column(ForeignKey("journal_entries.id"))   # التصحيح بقيد عكسي


class JournalLine(Base):
    __tablename__ = "journal_lines"
    id: Mapped[int] = mapped_column(primary_key=True)
    entry_id: Mapped[int] = mapped_column(ForeignKey("journal_entries.id"), index=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id"), index=True)
    party_type: Mapped[str | None] = mapped_column(String(10))
    party_id: Mapped[int | None] = mapped_column(Integer)
    debit_c: Mapped[int] = mapped_column(Money, default=0)
    credit_c: Mapped[int] = mapped_column(Money, default=0)
    __table_args__ = (CheckConstraint("debit_c >= 0 AND credit_c >= 0 AND (debit_c = 0) <> (credit_c = 0)", name="ck_jl_side"),)


class Expense(Base):
    __tablename__ = "expenses"
    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(10))            # fixed | variable
    category: Mapped[str] = mapped_column(String(40))
    amount_c: Mapped[int] = mapped_column(Money)
    day: Mapped[date] = mapped_column(Date, index=True)
    note: Mapped[str | None] = mapped_column(String(200))
    scope: Mapped[str] = mapped_column(String(8), default="regular", server_default="regular")   # regular | special
    invoice_id: Mapped[int | None] = mapped_column(ForeignKey("invoices.id"))                    # الفاتورة الخاصة المرتبطة
    driver_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), index=True)            # تكاليف عربية سواق
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = ts_col()
    __table_args__ = (CheckConstraint("amount_c > 0", name="ck_exp_pos"),)


class FixedCost(Base):
    __tablename__ = "fixed_costs"
    name: Mapped[str] = mapped_column(String(40), primary_key=True)
    monthly_c: Mapped[int] = mapped_column(Money)


class Anomaly(Base):
    __tablename__ = "anomalies"
    id: Mapped[int] = mapped_column(primary_key=True)
    rule: Mapped[str] = mapped_column(String(30))
    severity: Mapped[str] = mapped_column(String(5))
    ref_type: Mapped[str] = mapped_column(String(20), default="")
    ref_id: Mapped[str] = mapped_column(String(40), default="")
    text: Mapped[str] = mapped_column(String(300))
    created_at: Mapped[datetime] = ts_col()
    status: Mapped[str] = mapped_column(String(10), default="open")   # open | explained | confirmed
    __table_args__ = (UniqueConstraint("rule", "ref_type", "ref_id", name="uq_anomaly"),)


class StaffLocation(Base):
    __tablename__ = "staff_locations"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    ts: Mapped[datetime] = ts_col()
    lat: Mapped[float] = mapped_column(Float)
    lng: Mapped[float] = mapped_column(Float)
    acc_m: Mapped[int | None]


class ChatMessage(Base):
    __tablename__ = "chat_messages"
    id: Mapped[int] = mapped_column(primary_key=True)
    from_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    kind: Mapped[str] = mapped_column(String(6), default="text")   # text | voice
    body: Mapped[str | None] = mapped_column(Text)
    voice_secs: Mapped[int | None]
    ts: Mapped[datetime] = ts_col()


class AppSecret(Base):
    """إعدادات حساسة (باسورد كارت الربح + الأدوار المسموح لها)."""
    __tablename__ = "app_secrets"
    key: Mapped[str] = mapped_column(String(40), primary_key=True)
    value: Mapped[str] = mapped_column(Text, default="")
