"""فصل الشغل الخاص: أي صنف/مورد/عميل متعلّم «خاص» مابيظهرش في العادي والعكس."""
from fastapi import HTTPException
from sqlalchemy import Column, Integer, String, select
from ..db import engine
from ..models import Base


class ScopeTag(Base):
    __tablename__ = "scope_tags"
    kind = Column(String(10), primary_key=True)     # product | supplier | customer
    item_id = Column(Integer, primary_key=True)


Base.metadata.create_all(engine, tables=[ScopeTag.__table__])
AR = {"product": "صنف", "supplier": "المورد", "customer": "العميل"}


def special_ids(db, kind: str) -> set[int]:
    return set(db.scalars(select(ScopeTag.item_id).where(ScopeTag.kind == kind)))


def require(db, special: bool, **items):
    for kind, ids in items.items():
        tagged = special_ids(db, kind)
        if any((i in tagged) != special for i in ids):
            raise HTTPException(422, f"{AR[kind]} مش تبع الشغل {'الخاص' if special else 'العادي'} — راجع الإعدادات")
