"""حساب المرتب (دالة نقية). كل المبالغ بالقروش."""
WORK_DAYS = 26  # الجمعة إجازة


def absent_default(monthly_c: int) -> int:
    return round(monthly_c / WORK_DAYS)


def net_salary(monthly_c: int, deductions, advances) -> dict:
    d, a = sum(deductions), sum(advances)
    return {"monthly_c": monthly_c, "deductions_c": d, "advances_c": a, "net_c": monthly_c - d - a}
