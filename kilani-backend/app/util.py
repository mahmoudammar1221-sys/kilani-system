from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo
CAIRO = ZoneInfo("Africa/Cairo")


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def today_cairo() -> date:
    return datetime.now(CAIRO).date()


def cairo_day(dt: datetime) -> date:
    return dt.astimezone(CAIRO).date()


def month_bounds(y: int, m: int) -> tuple[date, date]:
    a = date(y, m, 1)
    return a, (date(y + 1, 1, 1) if m == 12 else date(y, m + 1, 1))


def ean13(serial: int) -> str:
    """باركود EAN-13 داخلي: 622 (مصر) + 4701 + رقم تسلسلي من 5 خانات + رقم التحقق."""
    base = f"6224701{serial % 100000:05d}"
    s = sum(int(c) * (3 if i % 2 else 1) for i, c in enumerate(base))
    return base + str((10 - s % 10) % 10)


def period(mode: str, d: date) -> tuple[date, date]:
    """الفترة [من، إلى) حسب النوع: يوم / شهر / سنة."""
    if mode == "day":
        return d, d + timedelta(days=1)
    if mode == "month":
        return month_bounds(d.year, d.month)
    return date(d.year, 1, 1), date(d.year + 1, 1, 1)
