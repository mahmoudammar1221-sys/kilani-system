"""حساب الفاتورة — دوال نقية (بدون قاعدة بيانات) عشان تتختبر بسهولة.
كل المبالغ بالقروش (int). الربح = صافي المبيعات − تكلفة المباع فعلياً (COGS) − تكلفة الهدايا − تكلفة الاستبدال.
المرتجع بالخصم بينقص الإيراد (والبضاعة بتتعدم على حساب الشركة)، والمرتجع بالاستبدال بياخد تكلفة صنف جديد خسارة.
"""
from __future__ import annotations
from dataclasses import dataclass, asdict
from typing import Iterable

KINDS = ("sale", "gift", "return_deduct", "return_replace")


class InvoiceError(ValueError):
    pass


@dataclass(frozen=True)
class Line:
    kind: str
    qty: int
    price_c: int
    cost_c: int


@dataclass
class InvoiceResult:
    gross_c: int            # إجمالي الأصناف المباعة
    ret_deduct_c: int       # مرتجع بيتخصم من الفاتورة
    ret_replace_c: int      # قيمة مرتجع بيتبدّل (معلومة فقط)
    gift_value_c: int       # قيمة الهدايا بسعر البيع (معلومة)
    sales_net_c: int        # gross - ret_deduct (ممكن يبقى سالب)
    credit_used_c: int      # رصيد دائن اتخصم
    credit_added_c: int     # رصيد دائن جديد (لو المرتجع أكبر من الفاتورة)
    due_c: int              # قيمة الفاتورة الجديدة المستحقة
    previous_debt_c: int    # الدين السابق على المحل
    total_due_c: int        # الإجمالي المستحق = due + previous_debt
    paid_c: int             # الكاش المدفوع الآن
    paid_to_invoice_c: int
    paid_to_old_c: int
    unpaid_invoice_c: int   # المتبقي من الفاتورة الجديدة
    carry_over_c: int       # المتبقي المرحّل كدين جديد = total_due - paid
    cogs_c: int
    gift_cost_c: int
    replace_cost_c: int
    profit_c: int
    pay_method: str

    def as_dict(self):
        return asdict(self)


def compute_invoice(lines: Iterable[Line], *, customer_credit_c: int = 0, previous_debt_c: int = 0,
                    paid_c: int | None = None, pay_method: str = "cash") -> InvoiceResult:
    if pay_method not in ("cash", "credit"):
        raise InvoiceError("طريقة الدفع غير صحيحة")
    if customer_credit_c < 0 or previous_debt_c < 0:
        raise InvoiceError("رصيد/دين العميل لا يكون سالباً")
    gross = ret_ded = ret_rep = gift_val = cogs = gift_cost = rep_cost = 0
    n = 0
    for ln in lines:
        if ln.kind not in KINDS:
            raise InvoiceError(f"نوع سطر غير معروف: {ln.kind}")
        if not isinstance(ln.qty, int) or ln.qty <= 0:
            raise InvoiceError("الكمية لازم تكون رقم صحيح أكبر من صفر")
        if ln.price_c < 0 or ln.cost_c < 0:
            raise InvoiceError("السعر/التكلفة لا يكون سالباً")
        n += 1
        v, c = ln.qty * ln.price_c, ln.qty * ln.cost_c
        if ln.kind == "sale":
            gross += v; cogs += c
        elif ln.kind == "gift":
            gift_val += v; gift_cost += c
        elif ln.kind == "return_deduct":
            ret_ded += v
        else:
            ret_rep += v; rep_cost += c
    if n == 0:
        raise InvoiceError("الفاتورة فاضية")
    net = gross - ret_ded
    credit_added = max(-net, 0)
    credit_used = min(customer_credit_c, max(net, 0))
    due = max(net, 0) - credit_used
    total_due = due + previous_debt_c
    if paid_c is None:
        paid_c = total_due if pay_method == "cash" else 0
    if paid_c < 0:
        raise InvoiceError("المدفوع لا يكون سالباً")
    if paid_c > total_due:
        raise InvoiceError("المدفوع أكبر من الإجمالي المستحق")
    to_inv = min(paid_c, due)
    to_old = paid_c - to_inv
    profit = net - cogs - gift_cost - rep_cost
    return InvoiceResult(gross, ret_ded, ret_rep, gift_val, net, credit_used, credit_added, due, previous_debt_c,
                         total_due, paid_c, to_inv, to_old, due - to_inv, total_due - paid_c, cogs, gift_cost,
                         rep_cost, profit, pay_method)


def price_deviation_pct(base_c: int, actual_c: int) -> float:
    if base_c <= 0:
        return 0.0
    return abs(actual_c - base_c) * 100.0 / base_c


def limit_flags(sale_lines: Iterable[tuple[str, int, int]], gift_value_c: int, *, price_limit_pct: float,
                gift_limit_c: int) -> list[str]:
    """sale_lines: (اسم الصنف, السعر الأساسي, سعر البيع الفعلي) → رسائل تجاوز الحدود."""
    out = []
    for name, base, actual in sale_lines:
        d = price_deviation_pct(base, actual)
        if d > price_limit_pct + 1e-9:
            out.append(f"سعر «{name}» انحرف {d:.0f}% (الحد {price_limit_pct:g}%)")
    if gift_value_c > gift_limit_c:
        out.append(f"الهدايا {gift_value_c/100:.2f} ج أكبر من الحد {gift_limit_c/100:.2f} ج")
    return out
