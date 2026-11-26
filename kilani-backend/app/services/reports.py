"""لوحة الإدارة والتقارير والتصدير. صافي الربح = ربح الفواتير (إيراد − COGS − هدايا − استبدال) − المصروفات."""
from __future__ import annotations
from calendar import monthrange
from datetime import date, datetime, timedelta
from io import BytesIO
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from ..models import (Collection, Customer, Expense, FixedCost, Invoice, Purchase, Supplier, User, JournalEntry, JournalLine, Account)
from .pure_extras import fixed_for_days, split_debts


def period(mode: str, d: date) -> tuple[date, date]:
    if mode == "day":
        return d, d + timedelta(days=1)
    if mode == "month":
        a = d.replace(day=1)
        return a, (a.replace(year=a.year + 1, month=1) if a.month == 12 else a.replace(month=a.month + 1))
    return date(d.year, 1, 1), date(d.year + 1, 1, 1)


def _s(db, col, *where):
    return int(db.scalar(select(func.coalesce(func.sum(col), 0)).where(*where)) or 0)


def _inv_scope(scope):
    return {"regular": (Invoice.kind == "sales",), "special": (Invoice.kind == "special",)}.get(scope, ())


def dashboard(db: Session, mode: str, d: date, today: date, scope: str = "all") -> dict:
    """scope: all | regular (الشغل العادي) | special (الفواتير الخاصة). التكاليف الثابتة بتتحسب للعادي/الكل بس."""
    a, b = period(mode, d)
    inv = (Invoice.day >= a, Invoice.day < b, *_inv_scope(scope))
    gross, ret_d = _s(db, Invoice.gross_c, *inv), _s(db, Invoice.ret_deduct_c, *inv)
    gp, gifts_cost = _s(db, Invoice.profit_c, *inv), _s(db, Invoice.gift_cost_c, *inv)
    cogs, collected = _s(db, Invoice.cogs_c, *inv), _s(db, Invoice.paid_c, *inv)
    days = max(0, (min(b, today + timedelta(days=1)) - a).days)
    fixed_m = _s(db, FixedCost.monthly_c) if scope != "special" else 0
    fixed = fixed_for_days(fixed_m, days)
    exp_scope = () if scope == "all" else (Expense.scope == scope,)
    var_rows = db.execute(select(Expense.category, func.sum(Expense.amount_c)).where(Expense.kind == "variable", Expense.day >= a, Expense.day < b, *exp_scope).group_by(Expense.category)).all()
    variable = sum(int(v) for _, v in var_rows)
    # الديون: الشهر الحالي غير المحصّل مقابل المرحّل
    m_a, m_b = period("month", today)
    new_in_month = _s(db, Invoice.unpaid_c, Invoice.day >= m_a, Invoice.day < m_b)
    collected_old = _s(db, Invoice.paid_to_old_c, Invoice.day >= m_a, Invoice.day < m_b) + _s(db, Collection.amount_c, Collection.day >= m_a, Collection.day < m_b)
    total_debt = _s(db, Customer.debt_c)
    return {
        "period": {"mode": mode, "from": str(a), "to": str(b)},
        "sales_net_c": gross - ret_d, "gross_c": gross, "collected_c": collected,
        "purchases_c": _s(db, Purchase.total_c, Purchase.day >= a, Purchase.day < b, *({"regular": (Purchase.kind == "regular",), "special": (Purchase.kind == "special",)}.get(scope, ()))),
        "scope": scope,
        "returns_c": ret_d + _s(db, Invoice.ret_replace_c, *inv), "gifts_c": _s(db, Invoice.gift_value_c, *inv),
        "cogs_c": cogs, "gifts_cost_c": gifts_cost, "gross_profit_c": gp,
        "costs": {"fixed_c": fixed, "variable_c": variable, "total_c": fixed + variable, "variable_by_category": {k: int(v) for k, v in var_rows}},
        "net_profit_c": gp - fixed - variable,
        "debts": split_debts(total_debt, new_in_month, collected_old),
        "suppliers_owed_c": _s(db, Supplier.balance_c),
        "invoice_count": int(db.scalar(select(func.count(Invoice.id)).where(*inv)) or 0),
    }


def special_summary(db: Session, mode: str, d: date) -> dict:
    """الفواتير الخاصة: 4 كروت (بيع خاص / شراء خاص / تكاليف خاصة / صافي الربح الخاص) + جدول بكل فاتورة وصافي ربحها."""
    a, b = period(mode, d)
    sp = (Invoice.kind == "special", Invoice.day >= a, Invoice.day < b)
    costs = {int(i): int(c) for i, c in db.execute(select(Expense.invoice_id, func.sum(Expense.amount_c)).where(
        Expense.scope == "special", Expense.invoice_id.is_not(None), Expense.day >= a, Expense.day < b).group_by(Expense.invoice_id))}
    # تكلفة بدون فاتورة معيّنة تتحسب في كارت التكاليف بس
    unlinked = _s(db, Expense.amount_c, Expense.scope == "special", Expense.invoice_id.is_(None), Expense.day >= a, Expense.day < b)
    rows = db.execute(select(Invoice, Customer.name).join(Customer, Customer.id == Invoice.customer_id).where(*sp).order_by(Invoice.day.desc(), Invoice.id.desc())).all()
    items = [{"id": i.id, "no": i.no, "day": str(i.day), "customer": c, "sale_c": i.due_c, "profit_c": i.profit_c,
              "costs_c": costs.get(i.id, 0), "net_profit_c": i.profit_c - costs.get(i.id, 0)} for i, c in rows]
    sale = sum(x["sale_c"] for x in items)
    cost_total = sum(x["costs_c"] for x in items) + unlinked
    gp = sum(x["profit_c"] for x in items)
    return {"period": {"mode": mode, "from": str(a), "to": str(b)},
            "special_sales_c": sale,
            "special_purchases_c": _s(db, Purchase.total_c, Purchase.kind == "special", Purchase.day >= a, Purchase.day < b),
            "special_costs_c": cost_total, "special_net_profit_c": gp - cost_total, "invoices": items}


def gifts_report(db: Session, mode: str, d: date) -> list[dict]:
    """الهدايا (بتظهر للإدارة والمخزن بس، مش في إيصال العميل): كمية وقيمة وتكلفة لكل صنف."""
    from ..models import InvoiceLine, Product
    a, b = period(mode, d)
    rows = db.execute(select(Product.name, func.sum(InvoiceLine.qty), func.sum(InvoiceLine.qty * InvoiceLine.price_c), func.sum(InvoiceLine.qty * InvoiceLine.cost_c))
                      .join(InvoiceLine, InvoiceLine.product_id == Product.id).join(Invoice, Invoice.id == InvoiceLine.invoice_id)
                      .where(InvoiceLine.kind == "gift", Invoice.day >= a, Invoice.day < b).group_by(Product.name)).all()
    return [{"product": n, "qty": int(q), "value_c": int(v), "cost_c": int(c)} for n, q, v, c in rows]


def _xlsx(headers: list[str], rows: list[list], title: str) -> bytes:
    from openpyxl import Workbook
    wb = Workbook()
    ws = wb.active
    ws.title = title[:30]
    ws.sheet_view.rightToLeft = True
    ws.append(headers)
    for r in rows:
        ws.append(r)
    out = BytesIO()
    wb.save(out)
    return out.getvalue()


def export_sales(db: Session, a: date, b: date) -> bytes:
    rows = db.execute(select(Invoice, Customer.name, User.name).join(Customer, Customer.id == Invoice.customer_id)
                      .join(User, User.id == Invoice.rep_id, isouter=True)
                      .where(Invoice.day >= a, Invoice.day < b).order_by(Invoice.created_at)).all()
    return _xlsx(["رقم", "اليوم", "العميل", "المندوب", "الإجمالي", "مرتجع", "هدايا", "المطلوب", "المدفوع", "المتبقي", "الدين السابق", "المرحّل", "الربح", "اللوكيشن"],
                 [[i.no, str(i.day), c, r or "—", i.gross_c / 100, i.ret_deduct_c / 100, i.gift_value_c / 100, i.due_c / 100, i.paid_c / 100,
                   i.unpaid_c / 100, i.previous_debt_c / 100, i.carry_over_c / 100, i.profit_c / 100,
                   "مطابق" if i.loc_ok else "مختلف" if i.loc_ok is False else "—"] for i, c, r in rows], "المبيعات")


def export_purchases(db: Session, a: date, b: date) -> bytes:
    rows = db.execute(select(Purchase, Supplier.name).join(Supplier, Supplier.id == Purchase.supplier_id)
                      .where(Purchase.day >= a, Purchase.day < b).order_by(Purchase.created_at)).all()
    return _xlsx(["رقم", "اليوم", "المورد", "النوع", "الإجمالي", "المدفوع", "المتبقي للمورد"],
                 [[p.no, str(p.day), s, p.kind, p.total_c / 100, p.paid_c / 100, p.remaining_c / 100] for p, s in rows], "المشتريات")


def export_accounts(db: Session, a: date, b: date) -> bytes:
    rows = db.execute(select(JournalEntry.day, JournalEntry.id, JournalEntry.memo, Account.code, Account.name, JournalLine.debit_c, JournalLine.credit_c)
                      .join(JournalLine, JournalLine.entry_id == JournalEntry.id).join(Account, Account.id == JournalLine.account_id)
                      .where(JournalEntry.day >= a, JournalEntry.day < b).order_by(JournalEntry.id, JournalLine.id)).all()
    return _xlsx(["اليوم", "رقم القيد", "البيان", "كود", "الحساب", "مدين", "دائن"],
                 [[str(d), i, m, c, n, db_ / 100, cr / 100] for d, i, m, c, n, db_, cr in rows], "دفتر اليومية")
