from sqlalchemy.orm import Session
from ..models import AuditLog


def log(db: Session, user, action: str, ref_type: str | None = None, ref_id=None, **detail):
    db.add(AuditLog(user_id=getattr(user, "id", None), action=action, ref_type=ref_type,
                    ref_id=str(ref_id) if ref_id is not None else None, detail=detail or None))
