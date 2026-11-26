"""كشف الشذوذ والتلاعب — قواعد نقية بتاخد بيانات عادية (dict) وترجّع تنبيهات."""
from __future__ import annotations
from datetime import datetime
from zoneinfo import ZoneInfo

CAIRO = ZoneInfo("Africa/Cairo")


def _a(rule, severity, ref_type, ref_id, text):
    return {"rule": rule, "severity": severity, "ref_type": ref_type, "ref_id": ref_id, "text": text}


def duplicate_invoices(invoices: list[dict], window_min: int = 10) -> list[dict]:
    """نفس المندوب + نفس العميل + نفس الإجمالي في أقل من window_min دقيقة."""
    out, seen = [], {}
    for inv in sorted(invoices, key=lambda x: x["created_at"]):
        k = (inv["rep_id"], inv["customer_id"], inv["due_c"])
        prev = seen.get(k)
        if prev and (inv["created_at"] - prev["created_at"]).total_seconds() <= window_min * 60:
            out.append(_a("duplicate_invoice", "high", "invoice", inv["id"],
                          f"فاتورة {inv['no']} شبه مكررة مع {prev['no']} (نفس العميل والمبلغ)"))
        seen[k] = inv
    return out


def round_amounts(invoices: list[dict], base_c: int = 100_00, min_count: int = 3) -> list[dict]:
    """مبالغ مدوّرة بشكل مريب: عدد فواتير من مندوب بمضاعفات 100 جنيه بالظبط."""
    by = {}
    for inv in invoices:
        if inv["due_c"] > 0 and inv["due_c"] % base_c == 0:
            by.setdefault(inv["rep_id"], []).append(inv["no"])
    return [_a("round_amounts", "low", "user", rep, f"{len(nos)} فاتورة بمبالغ مدوّرة بالظبط: {', '.join(nos[:5])}")
            for rep, nos in by.items() if len(nos) >= min_count]


def off_hours(invoices: list[dict], start_h: int = 22, end_h: int = 5) -> list[dict]:
    out = []
    for inv in invoices:
        h = inv["created_at"].astimezone(CAIRO).hour
        if h >= start_h or h < end_h:
            out.append(_a("off_hours", "mid", "invoice", inv["id"], f"فاتورة {inv['no']} اتسجلت الساعة {h}:00"))
    return out


def location_mismatch(invoices: list[dict], tolerance_m: int = 100) -> list[dict]:
    return [_a("location_mismatch", "mid", "invoice", i["id"],
               f"فاتورة {i['no']} بعيدة {i['dist_m']} م عن المحل (الحد {tolerance_m} م)")
            for i in invoices if i.get("dist_m") is not None and i["dist_m"] > tolerance_m]


def cash_differences(handovers: list[dict], tolerance_c: int = 0) -> list[dict]:
    out = []
    for h in handovers:
        d = h["expected_c"] - h["received_c"]
        if abs(d) > tolerance_c:
            out.append(_a("cash_difference", "high" if d > 0 else "mid", "handover", h["id"],
                          f"{'عجز' if d > 0 else 'زيادة'} في عهدة المندوب {abs(d)/100:.2f} ج"))
    return out


def return_rate(per_rep: list[dict], max_ratio: float = 0.08) -> list[dict]:
    """per_rep: {rep_id, sales_c, returns_c}"""
    return [_a("return_rate", "mid", "user", r["rep_id"], f"نسبة المرتجع {r['returns_c']*100/r['sales_c']:.1f}% عالية")
            for r in per_rep if r["sales_c"] > 0 and r["returns_c"] / r["sales_c"] > max_ratio]


def run_all(invoices, handovers, per_rep) -> list[dict]:
    return (duplicate_invoices(invoices) + round_amounts(invoices) + off_hours(invoices) + location_mismatch(invoices)
            + cash_differences(handovers) + return_rate(per_rep))


def haversine_m(lat1, lng1, lat2, lng2) -> int:
    from math import radians, sin, cos, asin, sqrt
    p1, p2 = radians(lat1), radians(lat2)
    dl, dp = radians(lng2 - lng1), p2 - p1
    a = sin(dp / 2) ** 2 + cos(p1) * cos(p2) * sin(dl / 2) ** 2
    return int(2 * 6371000 * asin(sqrt(a)))
