"""كروت لوحة الإدارة وشاشات تفاصيلها.

قاعدة واحدة: الكارت وتفاصيله بيطلعوا من نفس الحساب (calc)، فمستحيل رقم الكارت يختلف عن رقمه جوه التفاصيل.

صافي الربح = ربح الفواتير − التكاليف
  ربح الفواتير = صافي المبيعات − تكلفة اللي اتباع (بسعر الشراء وقت البيع) − تكلفة الهدايا − تكلفة الاستبدال
  التكاليف     = مصاريف ثابتة (نصيب الفترة) + مصاريف متغيرة (بنزين، صيانة...) + تالف وعجز
المشتريات والتحصيل والأجل والراجع السليم: مش بتدخل في الربح (دي بضاعة/فلوس بتتحرك، مش مصاريف).
"""
from __future__ import annotations
from datetime import date
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from ..models import (Collection, Customer, Expense, FixedCost, Invoice, InvoiceLine, Product, Purchase, Region, RepDayClose,
                      RepReturn, RepReturnLine, Supplier, User)
from ..util import period
from .pure_extras import fixed_for_period, split_debts

KEYS = ("purchases", "sales", "costs", "profit", "collected", "credit", "returns", "returned", "gifts")
TITLES = {"purchases": "المشتريات", "sales": "المبيعات", "costs": "التكاليف", "profit": "الربح", "collected": "التحصيل",
          "credit": "الأجل", "returns": "المرتجع", "returned": "الراجع", "gifts": "الهدايا"}
HELP = {
    "purchases": "اللي اشتريته من الموردين في الفترة (بضاعة داخلة المخزن). مش مصروف، ومش بيتخصم من الربح.",
    "sales": "اللي اتباع في الفترة بعد خصم المرتجع اللي اتخصم من الفواتير.",
    "costs": "كل اللي بيقلّل الربح غير تكلفة البضاعة: مصاريف ثابتة + متغيرة (بنزين وصيانة وغيره) + تالف وعجز.",
    "profit": "اللي فضل لك فعلاً: ربح الفواتير ناقص كل التكاليف.",
    "collected": "الكاش اللي دخل فعلاً في الفترة: من الفواتير ومن تحصيل الديون.",
    "credit": "اللي اتباع بالأجل في فواتير الفترة ولسه ما اتدفعش.",
    "returns": "بضاعة باتت عند المحل ورجّعها: يا اتخصمت من الفاتورة (بسعر البيع) يا اتبدّلت بفريش.",
    "returned": "بضاعة كانت مع المندوب وما اتباعتش ورجعت للمخزن، بسعر الشراء. مش خسارة غير التالف منها.",
    "gifts": "اللي المندوب طلّعه هدايا للمحلات. الرقم بسعر الشراء (اللي خرج من جيبك)، وتقدر تشوفه بسعر البيع كمان.",
}


def egp(c: int) -> str:
    v = c / 100
    return (f"{v:,.0f}" if v == int(v) else f"{v:,.2f}") + " ج"


def _s(db, col, *where) -> int:
    return int(db.scalar(select(func.coalesce(func.sum(col), 0)).where(*where)) or 0)


def _inv_scope(scope):
    return {"regular": (Invoice.kind == "sales",), "special": (Invoice.kind == "special",)}.get(scope, ())


def _pur_scope(scope):
    return {"regular": (Purchase.kind == "regular",), "special": (Purchase.kind == "special",)}.get(scope, ())


def calc(db: Session, mode: str, d: date, today: date, scope: str = "all") -> dict:
    """كل أرقام الفترة بالقروش، من مصدر واحد."""
    a, b = period(mode, d)
    inv = (Invoice.day >= a, Invoice.day < b, *_inv_scope(scope))
    r = db.execute(select(
        func.coalesce(func.sum(Invoice.gross_c), 0), func.coalesce(func.sum(Invoice.ret_deduct_c), 0),
        func.coalesce(func.sum(Invoice.ret_replace_c), 0), func.coalesce(func.sum(Invoice.replace_cost_c), 0),
        func.coalesce(func.sum(Invoice.gift_value_c), 0), func.coalesce(func.sum(Invoice.gift_cost_c), 0),
        func.coalesce(func.sum(Invoice.cogs_c), 0), func.coalesce(func.sum(Invoice.profit_c), 0),
        func.coalesce(func.sum(Invoice.paid_c), 0), func.coalesce(func.sum(Invoice.unpaid_c), 0), func.count(Invoice.id),
    ).where(*inv)).one()
    gross, ret_d, ret_r, rep_cost, gift_val, gift_cost, cogs, inv_profit, paid, unpaid, n_inv = (int(x) for x in r)

    pur = (Purchase.day >= a, Purchase.day < b, *_pur_scope(scope))
    pr = db.execute(select(func.coalesce(func.sum(Purchase.total_c), 0), func.coalesce(func.sum(Purchase.paid_c), 0),
                           func.coalesce(func.sum(Purchase.remaining_c), 0), func.count(Purchase.id)).where(*pur)).one()
    purchases, purchases_paid, purchases_left, n_pur = (int(x) for x in pr)

    standalone = 0 if scope == "special" else _s(db, Collection.amount_c, Collection.day >= a, Collection.day < b)

    good = spoiled_ret = 0
    spoilage = shortage = 0
    if scope != "special":     # الراجع والعجز والتالف بتاع المناديب (شغل عادي)
        for cond, v in db.execute(select(RepReturnLine.condition, func.coalesce(func.sum(RepReturnLine.qty * RepReturnLine.cost_c), 0))
                                  .join(RepReturn, RepReturn.id == RepReturnLine.return_id)
                                  .where(RepReturn.day >= a, RepReturn.day < b).group_by(RepReturnLine.condition)).all():
            if cond == "good":
                good = int(v)
            else:
                spoiled_ret = int(v)
        c = db.execute(select(func.coalesce(func.sum(RepDayClose.spoilage_cost_c), 0), func.coalesce(func.sum(RepDayClose.shortage_cost_c), 0))
                       .where(RepDayClose.day >= a, RepDayClose.day < b)).one()
        spoilage, shortage = int(c[0]), int(c[1])
    loss = spoilage + shortage + spoiled_ret

    fixed_items = []
    if scope != "special":
        for fc in db.scalars(select(FixedCost).order_by(FixedCost.name)):
            fixed_items.append({"name": fc.name, "monthly_c": fc.monthly_c, "share_c": fixed_for_period(fc.monthly_c, a, b, today)})
    fixed = sum(x["share_c"] for x in fixed_items)
    exp_scope = () if scope == "all" else (Expense.scope == scope,)
    var_rows = db.execute(select(Expense.category, func.sum(Expense.amount_c)).where(
        Expense.kind == "variable", Expense.day >= a, Expense.day < b, *exp_scope).group_by(Expense.category)).all()
    variable_by_cat = {k: int(v) for k, v in var_rows}
    variable = sum(variable_by_cat.values())

    costs_total = fixed + variable + loss
    m_a, m_b = period("month", today)
    new_in_month = _s(db, Invoice.unpaid_c, Invoice.day >= m_a, Invoice.day < m_b)
    collected_old = _s(db, Invoice.paid_to_old_c, Invoice.day >= m_a, Invoice.day < m_b) + _s(db, Collection.amount_c, Collection.day >= m_a, Collection.day < m_b)
    total_debt = _s(db, Customer.debt_c)
    return {
        "a": a, "b": b, "period": {"mode": mode, "from": str(a), "to": str(b)}, "scope": scope,
        "gross_c": gross, "ret_deduct_c": ret_d, "ret_replace_c": ret_r, "replace_cost_c": rep_cost,
        "gift_value_c": gift_val, "gift_cost_c": gift_cost, "cogs_c": cogs, "invoice_profit_c": inv_profit,
        "sales_net_c": gross - ret_d, "invoice_count": n_inv,
        "purchases_c": purchases, "purchases_paid_c": purchases_paid, "purchases_left_c": purchases_left, "purchases_count": n_pur,
        "cash_invoices_c": paid, "cash_collections_c": standalone, "collected_c": paid + standalone,
        "credit_c": unpaid, "debts": split_debts(total_debt, new_in_month, collected_old), "total_debt_c": total_debt,
        "returns_c": ret_d + ret_r, "returned_good_c": good, "returned_spoiled_c": spoiled_ret, "returned_c": good + spoiled_ret,
        "spoilage_c": spoilage, "shortage_c": shortage, "loss_c": loss,
        "fixed_items": fixed_items, "fixed_c": fixed, "variable_c": variable, "variable_by_category": variable_by_cat,
        "costs_c": costs_total, "net_profit_c": inv_profit - costs_total,
        "suppliers_owed_c": _s(db, Supplier.balance_c),
    }


def cards(c: dict) -> list[dict]:
    """الكروت التسعة بالترتيب اللي الإدارة طلبته."""
    def S(label, v, kind="money"):
        return {"label": label, "value": v, "kind": kind}
    rows = {
        "purchases": (c["purchases_c"], [S("عدد الفواتير", c["purchases_count"], "count"), S("مدفوع للموردين", c["purchases_paid_c"]), S("متبقي للموردين", c["purchases_left_c"])]),
        "sales": (c["sales_net_c"], [S("عدد الفواتير", c["invoice_count"], "count"), S("إجمالي قبل المرتجع", c["gross_c"]), S("مرتجع اتخصم", c["ret_deduct_c"])]),
        "costs": (c["costs_c"], [S("ثابتة", c["fixed_c"]), S("متغيرة", c["variable_c"]), S("تالف وعجز", c["loss_c"])]),
        "profit": (c["net_profit_c"], [S("ربح الفواتير", c["invoice_profit_c"]), S("التكاليف", c["costs_c"])]),
        "collected": (c["collected_c"], [S("من الفواتير", c["cash_invoices_c"]), S("تحصيل ديون", c["cash_collections_c"])]),
        "credit": (c["credit_c"], [S("إجمالي الديون على المحلات دلوقتي", c["total_debt_c"])]),
        "returns": (c["returns_c"], [S("اتخصم من الفاتورة", c["ret_deduct_c"]), S("اتبدّل بفريش", c["ret_replace_c"])]),
        "returned": (c["returned_c"], [S("رجع المخزن سليم", c["returned_good_c"]), S("تالف", c["returned_spoiled_c"])]),
        "gifts": (c["gift_cost_c"], [S("بسعر البيع", c["gift_value_c"])]),
    }
    out = []
    for k in KEYS:
        v, sub = rows[k]
        item = {"key": k, "title": TITLES[k], "value_c": v, "help": HELP[k], "sub": sub}
        if k == "gifts":
            item.update(value_label="بسعر الشراء", alt_value_c=c["gift_value_c"], alt_label="بسعر البيع")
        out.append(item)
    return out


def dashboard(db: Session, mode: str, d: date, today: date, scope: str = "all") -> dict:
    c = calc(db, mode, d, today, scope)
    return {
        "period": c["period"], "scope": scope, "cards": cards(c),
        # مفاتيح قديمة (لتطبيق الإدارة الحالي لحد ما يتبدّل)
        "sales_net_c": c["sales_net_c"], "gross_c": c["gross_c"], "collected_c": c["collected_c"], "purchases_c": c["purchases_c"],
        "returns_c": c["returns_c"], "gifts_c": c["gift_value_c"], "cogs_c": c["cogs_c"], "gifts_cost_c": c["gift_cost_c"],
        "gross_profit_c": c["invoice_profit_c"], "replace_cost_c": c["replace_cost_c"],
        "costs": {"fixed_c": c["fixed_c"], "variable_c": c["variable_c"], "loss_c": c["loss_c"], "total_c": c["costs_c"],
                  "variable_by_category": c["variable_by_category"]},
        "net_profit_c": c["net_profit_c"], "debts": c["debts"], "suppliers_owed_c": c["suppliers_owed_c"],
        "returned_c": c["returned_c"], "credit_c": c["credit_c"], "invoice_count": c["invoice_count"],
    }


# ---------------------------------------------------------------- شاشات التفاصيل
def F(label, amount_c, op="+", note=None):
    """سطر في «اتحسبت ازاي»: op = + (يتجمع) / - (يتخصم) / = (الناتج) / info (معلومة بس)."""
    return {"label": label, "amount_c": int(amount_c), "op": op, "note": note}


def R(label, amount_c, sub=None, ref_type=None, ref_id=None):
    return {"label": label, "amount_c": int(amount_c), "sub": sub, "ref_type": ref_type, "ref_id": ref_id}


def _names(db):
    reps = {u.id: u.name for u in db.scalars(select(User).where(User.role == "rep"))}
    regions = {}
    for r in db.scalars(select(Region).where(Region.active.is_(True))):
        for rid in (r.rep_id, r.extra_rep_id):         # الثابت والإضافي بيتسمّوا باسم المنطقة
            if rid is not None:
                regions[rid] = r.name
    return reps, regions


def _rep_label(reps, regions, rid):
    if rid is None:
        return "مبيعات خاصة (إدارة المبيعات)"
    n = reps.get(rid, f"مندوب {rid}")
    return f"{n} — {regions[rid]}" if rid in regions else n


def detail(db: Session, key: str, mode: str, d: date, today: date, scope: str = "all") -> dict:
    c = calc(db, mode, d, today, scope)
    a, b = c["a"], c["b"]
    inv = (Invoice.day >= a, Invoice.day < b, *_inv_scope(scope))
    reps, regions = _names(db)
    value = {x["key"]: x["value_c"] for x in cards(c)}[key]
    formula, sections, notes = [], [], []

    if key == "purchases":
        formula = [F("إجمالي فواتير الشراء", c["purchases_c"], "="),
                   F("اللي اتدفع للموردين", c["purchases_paid_c"], "info"), F("اللي لسه متبقي للموردين", c["purchases_left_c"], "info")]
        pur = (Purchase.day >= a, Purchase.day < b, *_pur_scope(scope))
        sections.append({"title": "حسب المورد", "rows": [
            R(n, t, f"مدفوع {egp(int(p))} • متبقي {egp(int(rm))}") for n, t, p, rm in db.execute(
                select(Supplier.name, func.sum(Purchase.total_c), func.sum(Purchase.paid_c), func.sum(Purchase.remaining_c))
                .join(Supplier, Supplier.id == Purchase.supplier_id).where(*pur).group_by(Supplier.name).order_by(func.sum(Purchase.total_c).desc())).all()]})
        sections.append({"title": "الفواتير", "rows": [
            R(f"{p.no} — {s}", p.total_c, str(p.day), "purchase", p.id) for p, s in db.execute(
                select(Purchase, Supplier.name).join(Supplier, Supplier.id == Purchase.supplier_id).where(*pur).order_by(Purchase.id.desc()).limit(100)).all()]})
        notes.append("المشتريات بضاعة دخلت المخزن، فمش بتتخصم من الربح. بتتحوّل لمصروف لما البضاعة تتباع (جوه تكلفة اللي اتباع).")

    elif key == "sales":
        formula = [F("إجمالي المبيعات", c["gross_c"]), F("مرتجع اتخصم من الفواتير", c["ret_deduct_c"], "-", "المرتجع بالاستبدال مش بيتخصم لأنه بيتبدّل ببضاعة"),
                   F("صافي المبيعات", c["sales_net_c"], "=")]
        sections.append({"title": "حسب المندوب / المنطقة", "rows": [
            R(_rep_label(reps, regions, rid), v, f"{n} فاتورة") for rid, v, n in db.execute(
                select(Invoice.rep_id, func.sum(Invoice.gross_c - Invoice.ret_deduct_c), func.count(Invoice.id)).where(*inv)
                .group_by(Invoice.rep_id).order_by(func.sum(Invoice.gross_c - Invoice.ret_deduct_c).desc())).all()]})
        if mode != "day":
            sections.append({"title": "حسب اليوم", "rows": [
                R(str(dy), v, f"{n} فاتورة") for dy, v, n in db.execute(
                    select(Invoice.day, func.sum(Invoice.gross_c - Invoice.ret_deduct_c), func.count(Invoice.id)).where(*inv).group_by(Invoice.day).order_by(Invoice.day.desc())).all()]})
        sections.append({"title": "آخر الفواتير", "rows": [
            R(f"{i.no} — {cn}", i.gross_c - i.ret_deduct_c, str(i.day), "invoice", i.id) for i, cn in db.execute(
                select(Invoice, Customer.name).join(Customer, Customer.id == Invoice.customer_id).where(*inv).order_by(Invoice.id.desc()).limit(100)).all()]})

    elif key == "costs":
        formula = [F("مصاريف ثابتة (نصيب الفترة)", c["fixed_c"], "+", "المبلغ الشهري × الأيام اللي عدّت ÷ أيام الشهر الفعلي"),
                   F("مصاريف متغيرة (بنزين، صيانة...)", c["variable_c"]), F("تالف وعجز", c["loss_c"]),
                   F("إجمالي التكاليف", c["costs_c"], "=")]
        sections.append({"title": "المصاريف الثابتة", "rows": [R(x["name"], x["share_c"], f"الشهري {egp(x['monthly_c'])}") for x in c["fixed_items"]]})
        sections.append({"title": "المصاريف المتغيرة حسب النوع", "rows": [R(k, v) for k, v in sorted(c["variable_by_category"].items(), key=lambda kv: -kv[1])]})
        exp_scope = () if scope == "all" else (Expense.scope == scope,)
        sections.append({"title": "تكاليف عربيات السواقين", "rows": [
            R(n, v, f"{k} عملية") for n, v, k in db.execute(
                select(User.name, func.sum(Expense.amount_c), func.count(Expense.id)).join(User, User.id == Expense.driver_id)
                .where(Expense.kind == "variable", Expense.driver_id.is_not(None), Expense.day >= a, Expense.day < b, *exp_scope)
                .group_by(User.name).order_by(func.sum(Expense.amount_c).desc())).all()]})
        sections.append({"title": "التالف والعجز", "rows": [x for x in (
            R("عجز بضاعة في قفل اليوم", c["shortage_c"]) if c["shortage_c"] else None,
            R("إعدام متبقي سريع التلف آخر اليوم", c["spoilage_c"]) if c["spoilage_c"] else None,
            R("راجع تالف عند استلامه في المخزن", c["returned_spoiled_c"]) if c["returned_spoiled_c"] else None) if x]})
        if scope != "special":
            notes.append("المصاريف الثابتة بتتحسب لحد النهارده بس، وبتتقسم على عدد أيام الشهر الفعلي.")

    elif key == "profit":
        formula = [F("صافي المبيعات", c["sales_net_c"]), F("تكلفة البضاعة اللي اتباعت (بسعر الشراء وقت البيع)", c["cogs_c"], "-"),
                   F("تكلفة الهدايا (بسعر الشراء)", c["gift_cost_c"], "-"), F("تكلفة الاستبدال (بضاعة فريش اتدّت بدل المرتجع)", c["replace_cost_c"], "-"),
                   F("ربح الفواتير", c["invoice_profit_c"], "="),
                   F("مصاريف ثابتة", c["fixed_c"], "-"), F("مصاريف متغيرة", c["variable_c"], "-"), F("تالف وعجز", c["loss_c"], "-"),
                   F("صافي الربح", c["net_profit_c"], "=")]
        sections.append({"title": "ربح الفواتير حسب المندوب / المنطقة", "rows": [
            R(_rep_label(reps, regions, rid), v, f"{n} فاتورة") for rid, v, n in db.execute(
                select(Invoice.rep_id, func.sum(Invoice.profit_c), func.count(Invoice.id)).where(*inv)
                .group_by(Invoice.rep_id).order_by(func.sum(Invoice.profit_c).desc())).all()]})
        notes += ["المشتريات مش بتتخصم من الربح: البضاعة اللي لسه في المخزن فلوسك فيها، مش خسارة.",
                  "التحصيل والأجل مش بيأثروا في الربح: الربح بيتحسب يوم البيع حتى لو المحل لسه ما دفعش.",
                  "الراجع السليم للمخزن مش خسارة. التالف منه بس هو اللي بيتخصم."]

    elif key == "collected":
        formula = [F("كاش اتحصّل مع الفواتير", c["cash_invoices_c"]), F("تحصيل ديون (من غير فاتورة)", c["cash_collections_c"]),
                   F("إجمالي التحصيل", c["collected_c"], "=")]
        byrep = {}
        for rid, v in db.execute(select(Invoice.rep_id, func.sum(Invoice.paid_c)).where(*inv).group_by(Invoice.rep_id)).all():
            byrep[rid] = byrep.get(rid, 0) + int(v or 0)
        if scope != "special":
            for rid, v in db.execute(select(Collection.rep_id, func.sum(Collection.amount_c)).where(Collection.day >= a, Collection.day < b).group_by(Collection.rep_id)).all():
                byrep[rid] = byrep.get(rid, 0) + int(v or 0)
        sections.append({"title": "حسب المندوب", "rows": [R(_rep_label(reps, regions, rid) if rid else "المكتب", v) for rid, v in sorted(byrep.items(), key=lambda kv: -kv[1])]})
        notes.append("ده كاش دخل فعلاً. مش هو الربح.")

    elif key == "credit":
        formula = [F("أجل فواتير الفترة (لسه ما اتدفعش)", c["credit_c"], "=")]
        sections.append({"title": "الصورة الكاملة للديون دلوقتي", "rows": [
            R("إجمالي الديون على كل المحلات", c["total_debt_c"]), R("منها مرحّل من قبل الشهر ده", c["debts"]["carried_c"]),
            R("ومنها ديون الشهر الحالي", c["debts"]["current_month_c"])]})
        sections.append({"title": "أجل الفترة حسب المندوب", "rows": [
            R(_rep_label(reps, regions, rid), v) for rid, v in db.execute(
                select(Invoice.rep_id, func.sum(Invoice.unpaid_c)).where(*inv).group_by(Invoice.rep_id).having(func.sum(Invoice.unpaid_c) > 0)
                .order_by(func.sum(Invoice.unpaid_c).desc())).all()]})
        sections.append({"title": "أكتر المحلات مديونية دلوقتي", "rows": [
            R(n, v, _rep_label(reps, regions, rid), "customer", cid) for cid, n, v, rid in db.execute(
                select(Customer.id, Customer.name, Customer.debt_c, Customer.rep_id).where(Customer.debt_c > 0).order_by(Customer.debt_c.desc()).limit(15)).all()]})

    elif key == "returns":
        formula = [F("مرتجع اتخصم من الفواتير (بسعر البيع)", c["ret_deduct_c"]), F("مرتجع اتبدّل ببضاعة فريش (بسعر البيع)", c["ret_replace_c"]),
                   F("إجمالي المرتجع", c["returns_c"], "="),
                   F("الخسارة الفعلية: الخصم بسعر البيع + الفريش اللي اتدّى بسعر الشراء", c["ret_deduct_c"] + c["replace_cost_c"], "info")]
        lines = (InvoiceLine.kind.in_(("return_deduct", "return_replace")), Invoice.day >= a, Invoice.day < b, *_inv_scope(scope))
        sections.append({"title": "حسب المحل", "rows": [
            R(n, v, f"{k} سطر") for n, v, k in db.execute(
                select(Customer.name, func.sum(InvoiceLine.qty * InvoiceLine.price_c), func.count(InvoiceLine.id))
                .join(Invoice, Invoice.id == InvoiceLine.invoice_id).join(Customer, Customer.id == Invoice.customer_id)
                .where(*lines).group_by(Customer.name).order_by(func.sum(InvoiceLine.qty * InvoiceLine.price_c).desc())).all()]})
        sections.append({"title": "حسب الصنف", "rows": [
            R(f"{n} ({'خصم' if k == 'return_deduct' else 'استبدال'})", v, f"الكمية {int(q)}") for n, k, q, v in db.execute(
                select(Product.name, InvoiceLine.kind, func.sum(InvoiceLine.qty), func.sum(InvoiceLine.qty * InvoiceLine.price_c))
                .join(InvoiceLine, InvoiceLine.product_id == Product.id).join(Invoice, Invoice.id == InvoiceLine.invoice_id)
                .where(*lines).group_by(Product.name, InvoiceLine.kind).order_by(func.sum(InvoiceLine.qty * InvoiceLine.price_c).desc())).all()]})
        notes.append("بنفترض إن البضاعة المرتجعة (اللي باتت عند المحل) بتتعدم ومبتتباعش تاني.")

    elif key == "returned":
        formula = [F("راجع سليم رجع المخزن الرئيسي", c["returned_good_c"]), F("راجع تالف", c["returned_spoiled_c"]),
                   F("إجمالي الراجع (بسعر الشراء)", c["returned_c"], "=")]
        rr = (RepReturn.day >= a, RepReturn.day < b)
        sections.append({"title": "حسب المندوب", "rows": [
            R(_rep_label(reps, regions, rid), v) for rid, v in db.execute(
                select(RepReturn.rep_id, func.sum(RepReturnLine.qty * RepReturnLine.cost_c)).join(RepReturnLine, RepReturnLine.return_id == RepReturn.id)
                .where(*rr).group_by(RepReturn.rep_id).order_by(func.sum(RepReturnLine.qty * RepReturnLine.cost_c).desc())).all()]})
        sections.append({"title": "حسب الصنف", "rows": [
            R(f"{n} ({'سليم' if cond == 'good' else 'تالف'})", v, f"الكمية {int(q)}") for n, cond, q, v in db.execute(
                select(Product.name, RepReturnLine.condition, func.sum(RepReturnLine.qty), func.sum(RepReturnLine.qty * RepReturnLine.cost_c))
                .join(RepReturnLine, RepReturnLine.product_id == Product.id).join(RepReturn, RepReturn.id == RepReturnLine.return_id)
                .where(*rr).group_by(Product.name, RepReturnLine.condition)).all()]})
        notes += ["الراجع غير المرتجع: المرتجع بضاعة باتت عند المحل، والراجع بضاعة كانت مع المندوب وما اتباعتش.",
                  "السليم بيرجع المخزن بسعر الشراء وده مش خسارة. التالف بس هو اللي بيدخل في التكاليف."]

    elif key == "gifts":
        formula = [F("تكلفة الهدايا (بسعر الشراء)", c["gift_cost_c"], "=", "ده اللي بيدخل في حساب الربح"),
                   F("قيمتها بسعر البيع", c["gift_value_c"], "info", "للمراقبة وحد الهدايا للمندوب")]
        gl = (InvoiceLine.kind == "gift", Invoice.day >= a, Invoice.day < b, *_inv_scope(scope))
        sections.append({"title": "حسب الصنف", "rows": [
            R(n, cost, f"الكمية {int(q)} • بسعر البيع {egp(int(val))}") for n, q, val, cost in db.execute(
                select(Product.name, func.sum(InvoiceLine.qty), func.sum(InvoiceLine.qty * InvoiceLine.price_c), func.sum(InvoiceLine.qty * InvoiceLine.cost_c))
                .join(InvoiceLine, InvoiceLine.product_id == Product.id).join(Invoice, Invoice.id == InvoiceLine.invoice_id)
                .where(*gl).group_by(Product.name).order_by(func.sum(InvoiceLine.qty * InvoiceLine.cost_c).desc())).all()]})
        sections.append({"title": "حسب المندوب", "rows": [
            R(_rep_label(reps, regions, rid), cost, f"بسعر البيع {egp(int(val))}") for rid, cost, val in db.execute(
                select(Invoice.rep_id, func.sum(Invoice.gift_cost_c), func.sum(Invoice.gift_value_c)).where(*inv)
                .group_by(Invoice.rep_id).having(func.sum(Invoice.gift_value_c) > 0)).all()]})

    out = {"key": key, "title": TITLES[key], "help": HELP[key], "period": c["period"], "scope": scope, "total_c": value,
           "formula": formula, "sections": [s for s in sections if s["rows"]], "notes": notes}
    if key == "gifts":
        out["alt_total_c"], out["alt_label"] = c["gift_value_c"], "بسعر البيع"
    return out
