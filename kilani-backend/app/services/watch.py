"""رقابة تلقائية: أي حاجة مشبوهة بتتسجّل كتنبيه (Anomaly) وفي سجل المراقبة، وبتظهر للإدارة العامة فوراً."""
from sqlalchemy import select
from sqlalchemy.orm import Session
from ..models import Anomaly
from . import audit


def flag(db: Session, user, rule: str, severity: str, ref_type: str, ref_id, text: str) -> bool:
    """بيسجّل التنبيه مرة واحدة بس لكل (قاعدة، مرجع). بيرجّع True لو جديد."""
    rid = str(ref_id)
    if db.scalar(select(Anomaly.id).where(Anomaly.rule == rule, Anomaly.ref_type == ref_type, Anomaly.ref_id == rid)):
        return False
    db.add(Anomaly(rule=rule, severity=severity, ref_type=ref_type, ref_id=rid, text=text[:300]))
    audit.log(db, user, "alert." + rule, ref_type, rid, text=text, severity=severity)
    return True
