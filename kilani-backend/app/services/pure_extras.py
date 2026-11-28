"""دوال نقية إضافية: تقسيم الديون، حالة التتبع، النسب."""
from __future__ import annotations
from calendar import monthrange
from datetime import date, datetime, timedelta, timezone
from fractions import Fraction


def split_debts(total_now_c: int, new_in_month_c: int, collected_old_c: int) -> dict:
    """يفرّق بين (ديون الشهر الحالي غير المحصّلة) و(الديون المرحّلة السابقة).
    total_now = المرحّل أول الشهر + الجديد في الشهر − المحصّل. التحصيل بيسدّد المرحّل الأول."""
    carried_start = max(0, total_now_c - new_in_month_c + collected_old_c)
    carried_left = max(0, carried_start - collected_old_c)
    carried_left = min(carried_left, total_now_c)
    return {"carried_c": carried_left, "current_month_c": total_now_c - carried_left, "total_c": total_now_c}


def tracking_state(tracking_on: bool, last_seen: datetime | None, now: datetime, lost_after_min: int = 10) -> dict:
    """بيفرّق بين إغلاق التتبع يدوياً وبين انقطاع الاتصال."""
    if not tracking_on:
        return {"state": "off_manual", "text": "الموظف قفل التتبع بنفسه", "minutes": None}
    if last_seen is None:
        return {"state": "lost", "text": "لسه ما بعتش موقع", "minutes": None}
    if last_seen.tzinfo is None:          # SQLite بيرجّع وقت من غير timezone (Postgres بيرجّعه كامل)
        last_seen = last_seen.replace(tzinfo=timezone.utc)
    m = int((now - last_seen).total_seconds() // 60)
    if m >= lost_after_min:
        return {"state": "lost", "text": f"انقطاع الاتصال منذ {m} دقيقة", "minutes": m}
    return {"state": "live", "text": "متصل", "minutes": m}


def fixed_for_days(monthly_total_c: int, days: int) -> int:
    return round(monthly_total_c / 30 * days)


def fixed_for_period(monthly_c: int, a: date, b: date, today: date) -> int:
    """نصيب الفترة [a, b) من تكلفة ثابتة شهرية: بتتقسم على أيام الشهر الفعلي (28/29/30/31) وبتتحسب لحد النهارده بس.
    شهر كامل = القيمة الشهرية بالظبط، والسنة = 12 شهر بالظبط (مش 365÷30)."""
    end = min(b, today + timedelta(days=1))
    total, y, m = Fraction(0), a.year, a.month
    while date(y, m, 1) < end:
        ms, dim = date(y, m, 1), monthrange(y, m)[1]
        days = (min(end, ms + timedelta(days=dim)) - max(a, ms)).days
        if days > 0:
            total += Fraction(monthly_c * days, dim)
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return int(round(total))
