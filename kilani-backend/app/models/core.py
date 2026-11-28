from datetime import datetime
from sqlalchemy import BigInteger, Boolean, DateTime, ForeignKey, Integer, String, Text, JSON, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column
from .base import Base, Money, ts_col


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str | None] = mapped_column(String(60), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(10))            # admin | rep | sales | buy | acc | driver
    pass_hash: Mapped[str | None] = mapped_column(String(200))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    price_limit_pct: Mapped[int] = mapped_column(Integer, default=5)
    gift_limit_c: Mapped[int] = mapped_column(Money, default=6000)
    tracking_on: Mapped[bool] = mapped_column(Boolean, default=False)   # الموظف نفسه هو اللي بيشغّله
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_lat: Mapped[float | None]
    last_lng: Mapped[float | None]
    created_at: Mapped[datetime] = ts_col()


class ActivationCode(Base):
    __tablename__ = "activation_codes"
    id: Mapped[int] = mapped_column(primary_key=True)
    app: Mapped[str] = mapped_column(String(10))             # reps | sales | buy | acc | driver
    code: Mapped[str] = mapped_column(String(12), unique=True)
    holder_name: Mapped[str | None] = mapped_column(String(120))
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    status: Mapped[str] = mapped_column(String(10), default="active")   # active | stopped
    device_id: Mapped[str | None] = mapped_column(String(100))
    created_at: Mapped[datetime] = ts_col()
    activated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AuditLog(Base):
    """سجل مراقبة: بيتكتب بس، وفي Postgres فيه Trigger بيمنع التعديل والحذف (scripts/pg_guards.sql)."""
    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(BigInteger().with_variant(Integer, "sqlite"), primary_key=True)
    ts: Mapped[datetime] = ts_col()
    user_id: Mapped[int | None] = mapped_column(Integer)
    action: Mapped[str] = mapped_column(String(60))
    ref_type: Mapped[str | None] = mapped_column(String(30))
    ref_id: Mapped[str | None] = mapped_column(String(40))
    detail: Mapped[dict | None] = mapped_column(JSON)
