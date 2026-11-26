"""اختبارات المنطق المحاسبي (من غير قاعدة بيانات). شغّلها: pytest -q tests/test_logic.py"""
import random
from datetime import datetime, timezone, timedelta
import pytest
from app.services.invoice_calc import Line, compute_invoice, InvoiceError, limit_flags
from app.services import accounting_rules as acc
from app.services.reconciliation import RecRow, reconcile
from app.services import anomaly_rules as an


def L(kind, q, p, c=None):
    return Line(kind, q, p, c if c is not None else int(p * 0.88))


def test_three_numbers_and_carry():
    # فاتورة جديدة 1000 + دين سابق 500 = 1500، دفع 1000 كاش → المتبقي المرحّل 500
    r = compute_invoice([L("sale", 10, 10000)], previous_debt_c=50000, paid_c=100000)
    assert (r.due_c, r.previous_debt_c, r.total_due_c) == (100000, 50000, 150000)
    assert r.paid_to_invoice_c == 100000 and r.paid_to_old_c == 0 and r.carry_over_c == 50000


def test_payment_goes_to_invoice_first_then_old_debt():
    r = compute_invoice([L("sale", 1, 100000)], previous_debt_c=50000, paid_c=120000)
    assert r.paid_to_invoice_c == 100000 and r.paid_to_old_c == 20000 and r.carry_over_c == 30000


def test_overpay_rejected():
    with pytest.raises(InvoiceError):
        compute_invoice([L("sale", 1, 1000)], paid_c=2000)


def test_credit_sale_default_paid_zero():
    r = compute_invoice([L("sale", 2, 5000)], pay_method="credit")
    assert r.paid_c == 0 and r.carry_over_c == 10000


def test_return_deduct_shown_and_deducted():
    r = compute_invoice([L("sale", 10, 4000), L("return_deduct", 3, 4000)])
    assert r.ret_deduct_c == 12000 and r.sales_net_c == 28000 and r.due_c == 28000


def test_return_bigger_than_invoice_becomes_credit_then_used():
    r = compute_invoice([L("sale", 1, 1000), L("return_deduct", 5, 1000)])
    assert r.credit_added_c == 4000 and r.due_c == 0
    r2 = compute_invoice([L("sale", 10, 1000)], customer_credit_c=4000)
    assert r2.credit_used_c == 4000 and r2.due_c == 6000


def test_profit_formula_cogs_gifts_returns():
    # بيع 10×100 (تكلفة 88) = إيراد 1000، تكلفة 880 ← ربح 120. هدية 1×100 تكلفتها 88 ← -88. مرتجع خصم 100 ← -100
    r = compute_invoice([L("sale", 10, 10000, 8800), L("gift", 1, 10000, 8800), L("return_deduct", 1, 10000, 8800)])
    assert r.profit_c == (100000 - 10000) - 88000 - 8800


def test_replace_costs_company_not_customer():
    r = compute_invoice([L("sale", 5, 1000, 880), L("return_replace", 2, 1000, 880)])
    assert r.due_c == 5000 and r.replace_cost_c == 1760 and r.profit_c == 5000 - 4400 - 1760


def test_limit_flags():
    f = limit_flags([("عيش", 4000, 4400)], 7000, price_limit_pct=5, gift_limit_c=6000)
    assert len(f) == 2


def test_invoice_entries_always_balanced_fuzz():
    rnd = random.Random(7)
    for _ in range(3000):
        lines = [L(rnd.choice(["sale", "sale", "gift", "return_deduct", "return_replace"]), rnd.randint(1, 50), rnd.randint(100, 20000)) for _ in range(rnd.randint(1, 6))]
        credit, debt = rnd.choice([0, 0, rnd.randint(0, 50000)]), rnd.choice([0, rnd.randint(0, 80000)])
        probe = compute_invoice(lines, customer_credit_c=credit, previous_debt_c=debt, paid_c=0, pay_method="credit")
        paid = rnd.randint(0, probe.total_due_c)
        r = compute_invoice(lines, customer_credit_c=credit, previous_debt_c=debt, paid_c=paid, pay_method="cash")
        e = acc.invoice_entry(r)  # يرمي استثناء لو غير متزن
        assert sum(d for _, d, _ in e) == sum(c for _, _, c in e)
        assert r.carry_over_c == r.total_due_c - paid >= 0


def test_other_entries_balanced():
    acc.purchase_entry(100000, 40000)
    acc.distribution_entry(88000)
    acc.expense_entry("بنزين", 25000)
    acc.expense_entry("حاجة غريبة", 100)
    acc.spoilage_entry(5000)
    acc.collection_entry(3000)
    assert ("5300", 2000, 0) in acc.handover_entry(98000, 100000)
    assert ("5300", 0, 500) in acc.handover_entry(100500, 100000)


def test_unbalanced_rejected_and_reverse():
    with pytest.raises(acc.UnbalancedEntry):
        acc.check_balanced([("1000", 100, 0), ("4000", 0, 90)])
    with pytest.raises(acc.UnbalancedEntry):
        acc.purchase_entry(1000, 2000)
    e = acc.purchase_entry(1000, 400)
    rv = acc.reverse(e)
    net = {}
    for a, d, c in e + rv:
        net[a] = net.get(a, 0) + d - c
    assert all(v == 0 for v in net.values())


def test_reconcile_statuses():
    rows = [RecRow("p1", 0, 100, 90, 0, 0, 10, perishable=True, cost_c=3500),
            RecRow("p2", 0, 50, 50, 0, 0, 0),
            RecRow("p3", 0, 40, 30, 2, 0, 5, cost_c=1000),
            RecRow("p4", 0, 20, 10, 0, 0, 12, cost_c=1000)]
    r = reconcile(rows)
    st = {x["product_id"]: x["status"] for x in r["rows"]}
    assert st == {"p1": "left", "p2": "match", "p3": "short", "p4": "excess"}
    assert r["overall"] == "red" and r["spoilage_cost_c"] == 10 * 3500 and r["shortage_cost_c"] == 3 * 1000
    assert reconcile(rows[:2])["overall"] == "green"


def _inv(i, rep, cust, due, minute, hour=10, dist=20):
    t = datetime(2026, 11, 23, hour, minute, tzinfo=an.CAIRO).astimezone(timezone.utc)
    return {"id": f"i{i}", "no": f"S-{i}", "rep_id": rep, "customer_id": cust, "due_c": due, "created_at": t, "dist_m": dist}


def test_anomalies():
    inv = [_inv(1, "r1", "c1", 55555, 0), _inv(2, "r1", "c1", 55555, 4), _inv(3, "r1", "c2", 100_00, 0),
           _inv(4, "r1", "c3", 200_00, 5), _inv(5, "r1", "c4", 300_00, 9, hour=23), _inv(6, "r2", "c5", 7777, 0, dist=300)]
    out = an.run_all(inv, [{"id": "h1", "expected_c": 100000, "received_c": 90000}], [{"rep_id": "r2", "sales_c": 1000, "returns_c": 200}])
    rules = {o["rule"] for o in out}
    assert rules == {"duplicate_invoice", "round_amounts", "off_hours", "location_mismatch", "cash_difference", "return_rate"}


def test_haversine():
    assert an.haversine_m(30.0444, 31.2357, 30.0444, 31.2357) == 0
    assert 90 < an.haversine_m(30.0444, 31.2357, 30.0444, 31.2367) < 110


def test_special_invoice_uses_treasury_and_main_stock():
    r = compute_invoice([L("sale", 2, 5000)], paid_c=10000)
    e = acc.invoice_entry(r, cash_account=acc.CASH, stock_account=acc.MAIN_STOCK)
    assert any(a == "1000" and d == 10000 for a, d, c in e) and any(a == "1300" and c > 0 for a, d, c in e)
    acc.shortage_entry(1000)


def test_split_debts_and_tracking():
    from app.services.pure_extras import split_debts, tracking_state
    assert split_debts(1500, 1000, 0) == {"carried_c": 500, "current_month_c": 1000, "total_c": 1500}
    s = split_debts(700, 1000, 800)   # المرحّل أول الشهر 500، اتحصّل 800 → سدّد المرحّل كله و300 من الجديد
    assert s["carried_c"] == 0 and s["current_month_c"] == 700
    now = datetime(2026, 11, 23, 12, 0, tzinfo=timezone.utc)
    assert tracking_state(False, None, now)["state"] == "off_manual"
    assert tracking_state(True, now - timedelta(minutes=25), now) == {"state": "lost", "text": "انقطاع الاتصال منذ 25 دقيقة", "minutes": 25}
    assert tracking_state(True, now - timedelta(minutes=2), now)["state"] == "live"


def test_ean13_checkdigit():
    from app.util import ean13
    c = ean13(5)
    assert len(c) == 13 and c.startswith("6224701")
    s = sum(int(x) * (3 if i % 2 else 1) for i, x in enumerate(c[:12]))
    assert (s + int(c[12])) % 10 == 0
