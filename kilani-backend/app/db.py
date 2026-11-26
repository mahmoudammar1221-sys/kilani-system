import os
from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool
from sqlalchemy.orm import sessionmaker
from .config import settings

_url = settings.database_url
if _url.startswith("postgres://"):  # Neon/Heroku style
    _url = _url.replace("postgres://", "postgresql+psycopg://", 1)
elif _url.startswith("postgresql://"):
    _url = _url.replace("postgresql://", "postgresql+psycopg://", 1)

# Vercel serverless: مفيش pool دائم (كل طلب اتصال جديد) — استخدم رابط Neon الـpooler
_pool = {"poolclass": NullPool} if os.getenv("VERCEL") else {"pool_pre_ping": True}
engine = create_engine(_url, future=True, **_pool,
                       **({"connect_args": {"check_same_thread": False}} if _url.startswith("sqlite") else {}))
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db():
    """جلسة لكل طلب؛ العملية كلها Transaction واحدة: يا تتحفظ كلها يا تتلغي كلها (ACID)."""
    db = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
