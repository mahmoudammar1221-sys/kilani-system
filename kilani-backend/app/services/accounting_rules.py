"""القواعد المحاسبية (قيد مزدوج) — دوال نقية بتطلّع سطور القيد (كود الحساب، مدين، دائن).
أي عملية في النظام بتولّد قيدها تلقائياً من هنا، وكل قيد لازم يكون متزن قبل ما يتحفظ.
"""
from __future__ import annotations
from .invoice_calc import InvoiceResult

CASH, REP_CASH, AR, REP_STOCK, MAIN_STOCK = "1000", "1210", "1100", "1200", "1300"
AP, CUST_CREDIT = "2000", "2100"
REVENUE, RETURNS, COGS, LOSS, GIFTS, SHORTAGE = "4000", "4100", "5000", "5100", "5200", "5300"
EXPENSE_ACCOUNTS = {
    "إيجار": "6100", "مرتبات": "6200", "كهرباء": "6300", "مياه": "6300", "نت وتليفونات": "6400",
    "بنزين": "6500", "صيانة عربيات": "6600", "صيانة": "6600", "تغيير زيت": "6600", "إصلاحات": "6600", "إطارات": "6600", "غسيل عربية": "6600", "رخصة وتأمين": "6600", "سلف": "6700", "تغليف": "6800", "عمولات": "6900", "تالف": LOSS,
}
OTHER_EXPENSE = "6990"
DRIVER_CATEGORIES = ("بنزين", "صيانة", "تغيير زيت", "إصلاحات", "إطارات", "غسيل عربية", "رخصة وتأمين", "أخرى")   # تكاليف عربية السواق
Entry = list  # [(account_code, debit_c, credit_c), ...]


class UnbalancedEntry(ValueError):
    pass


def check_balanced(lines: Entry) -> Entry:
    lines = [(a, int(d), int(c)) for a, d, c in lines if d or c]
    for a, d, c in lines:
        if d < 0 or c < 0 or (d and c):
            raise UnbalancedEntry(f"سطر غير صالح في {a}")
    if sum(d for _, d, _ in lines) != sum(c for _, _, c in lines):
        raise UnbalancedEntry("القيد غير متزن")
    if not lines:
        raise UnbalancedEntry("قيد فاضي")
    return lines


def invoice_entry(r: InvoiceResult, cash_account: str = REP_CASH, stock_account: str = REP_STOCK) -> Entry:
    """فاتورة مبيعات: الكاش بيدخل عهدة المندوب (مش الخزينة) لحد ما يسلّمه.
    الفاتورة الخاصة (من إدارة المبيعات) بتدخل الخزينة وتخصم من المخزن الرئيسي."""
    L = [
        (cash_account, r.paid_c, 0),
        (AR, r.unpaid_invoice_c, 0),
        (RETURNS, r.ret_deduct_c, 0),
        (CUST_CREDIT, r.credit_used_c, 0),
        (COGS, r.cogs_c, 0), (GIFTS, r.gift_cost_c, 0), (LOSS, r.replace_cost_c, 0),
        (REVENUE, 0, r.gross_c),
        (AR, 0, r.paid_to_old_c),
        (CUST_CREDIT, 0, r.credit_added_c),
        (stock_account, 0, r.cogs_c + r.gift_cost_c + r.replace_cost_c),
    ]
    return check_balanced(L)


def reverse(entry: Entry) -> Entry:
    """قيد عكسي (للتصحيح بدل الحذف)."""
    return check_balanced([(a, c, d) for a, d, c in entry])


def purchase_entry(total_c: int, paid_c: int, pay_account: str = CASH) -> Entry:
    if not (0 <= paid_c <= total_c):
        raise UnbalancedEntry("المدفوع للمورد لازم يكون بين صفر والإجمالي")
    return check_balanced([(MAIN_STOCK, total_c, 0), (pay_account, 0, paid_c), (AP, 0, total_c - paid_c)])


def supplier_payment_entry(amount_c: int) -> Entry:
    return check_balanced([(AP, amount_c, 0), (CASH, 0, amount_c)])


def distribution_entry(cost_c: int) -> Entry:
    """تحويل بضاعة من المخزن الرئيسي لعهدة المندوب (بالتكلفة)."""
    return check_balanced([(REP_STOCK, cost_c, 0), (MAIN_STOCK, 0, cost_c)])


def rep_return_entry(good_cost_c: int, spoiled_cost_c: int) -> Entry:
    """الراجع: السليم بيرجع المخزن الرئيسي بسعر الشراء (مش خسارة)، والتالف بيتسجّل خسارة."""
    return check_balanced([(MAIN_STOCK, good_cost_c, 0), (LOSS, spoiled_cost_c, 0), (REP_STOCK, 0, good_cost_c + spoiled_cost_c)])


def spoilage_entry(cost_c: int, source: str = REP_STOCK) -> Entry:
    """بضاعة اتعدمت على حساب الشركة (متبقي عيش آخر اليوم مثلاً)."""
    return check_balanced([(LOSS, cost_c, 0), (source, 0, cost_c)])


def shortage_entry(cost_c: int) -> Entry:
    """عجز بضاعة في عهدة المندوب (بيتراجع: على المندوب أو على الشركة حسب السبب)."""
    return check_balanced([(SHORTAGE, cost_c, 0), (REP_STOCK, 0, cost_c)])


def expense_entry(category: str, amount_c: int) -> Entry:
    acc = EXPENSE_ACCOUNTS.get(category, OTHER_EXPENSE)
    return check_balanced([(acc, amount_c, 0), (CASH, 0, amount_c)])


def handover_entry(received_c: int, expected_c: int) -> Entry:
    """المندوب يسلّم كاش الخزينة. الفرق بيتسجّل عجز (أو زيادة) ويتعلّم شذوذ."""
    L = [(CASH, received_c, 0), (REP_CASH, 0, expected_c)]
    diff = expected_c - received_c
    if diff > 0:
        L.append((SHORTAGE, diff, 0))
    elif diff < 0:
        L.append((SHORTAGE, 0, -diff))
    return check_balanced(L)


def collection_entry(amount_c: int) -> Entry:
    """تحصيل دين من عميل بدون فاتورة جديدة."""
    return check_balanced([(REP_CASH, amount_c, 0), (AR, 0, amount_c)])


def trial_balance(rows: list[tuple[str, int, int]]) -> dict:
    """rows: (account_code, sum_debit, sum_credit) → إجمالي مدين = دائن لازم."""
    d = sum(r[1] for r in rows)
    c = sum(r[2] for r in rows)
    return {"debit_c": d, "credit_c": c, "balanced": d == c}
