"""كل الإعدادات من متغيرات البيئة (.env). مفيش أي مفتاح سري جوه الكود."""
import os
from dataclasses import dataclass

try:  # تحميل .env محلياً (على Koyeb/Neon بتتحط المتغيرات من لوحة التحكم)
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:  # pragma: no cover
    pass


def _bool(v: str | None, default=False) -> bool:
    return default if v is None else v.strip().lower() in ("1", "true", "yes", "on")


@dataclass(frozen=True)
class Settings:
    database_url: str = os.getenv("DATABASE_URL", "sqlite:///./kilani_dev.db")
    jwt_secret: str = os.getenv("JWT_SECRET", "")
    jwt_hours: int = int(os.getenv("JWT_HOURS", "12"))
    # يسمح لأي نطاق kilani-*.vercel.app (التوثيق بـBearer مش كوكيز فآمن). غيّره من CORS_ORIGIN_REGEX
    cors_origin_regex: str = os.getenv("CORS_ORIGIN_REGEX", r"^https://kilani-[a-z0-9-]+\.vercel\.app$")
    cors_origins: tuple = tuple(x.strip() for x in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",") if x.strip())
    dev_mode: bool = _bool(os.getenv("DEV_MODE"))
    org_admin_label: str = "إدارة مؤسسة الكيلاني"
    location_tolerance_m: int = int(os.getenv("LOCATION_TOLERANCE_M", "100"))
    special_purchase_limit_c: int = int(os.getenv("SPECIAL_PURCHASE_LIMIT_C", "5000000"))  # 50,000 ج
    tracking_lost_after_min: int = int(os.getenv("TRACKING_LOST_AFTER_MIN", "10"))
    driver_expense_alert_c: int = int(os.getenv("DRIVER_EXPENSE_ALERT_C", "100000"))   # 1,000 ج: أي تكلفة عربية فوقها بتتعلّم تنبيه
    groq_api_key: str = os.getenv("GROQ_API_KEY", "")
    groq_model: str = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")
    groq_stt_model: str = os.getenv("GROQ_STT_MODEL", "whisper-large-v3-turbo")
    tts_voice: str = os.getenv("TTS_VOICE", "ar-EG-ShakirNeural")
    admin_username: str = os.getenv("ADMIN_USERNAME", "admin")
    admin_password: str = os.getenv("ADMIN_PASSWORD", "")


settings = Settings()


def require_secret():
    if len(settings.jwt_secret) < 32:
        raise RuntimeError("JWT_SECRET لازم يكون 32 حرف على الأقل (شوف .env.example)")
