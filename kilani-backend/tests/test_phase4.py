"""المرحلة 4: المناطق وأسعارها، الظهور، توليد الأكواد، السواق، الراجع، وكروت الإدارة (الكارت = تفاصيله).
الـDB مشتركة بين الاختبارات، فبنقارن بالفروق (قبل/بعد) مش بالأرقام المطلقة."""
import uuid
from datetime import date, datetime, timezone
from app.services.pure_extras import fixed_for_period
from app.services.reconciliation import RecRow
from .conftest import login

PW = "Pass1234"


def _admin(client):
    return login(client, "admin", "Admin12345")


def _staff(client, admin, app, name):
    r = client.post("/api/admin/codes", headers=admin, json={"app": app, "holder_name": name})
    assert r.status_code == 200, r.text
    code = r.json()["code"]
    t = client.post("/api/auth/activate", json={"code": code, "password": PW, "device_id": "dev-" + name})
    assert t.status_code == 200, t.text
    return {"Authorization": "Bearer " + t.json()["access_token"]}, t.json()["user_id"], r.json()["id"]


def _prods(client, headers):
    return {p["name"]: p for p in client.get("/api/products", headers=headers).json()}


def _month(client, hdr, scope="all"):
    return client.get(f"/api/reports/dashboard?mode=month&scope={scope}", headers=hdr).json()


def _card(d, key):
    return next(c for c in d["cards"] if c["key"] == key)


def _rep_with_region(client, admin, name, price_sugar=None):
    """مندوب جديد + منطقة باسمه فيها كل الأصناف (وسعر سكر مختلف لو اتحدد) + عميل معتمد."""
    hdr, rep_id, _ = _staff(client, admin, "reps", name)
    reg = client.post("/api/regions", headers=admin, json={"name": "منطقة " + name, "rep_id": rep_id})
    assert reg.status_code == 200, reg.text
    rid = reg.json()["id"]
    assert client.post(f"/api/regions/{rid}/products/fill", headers=admin).json()["added"] >= 5
    sugar = _prods(client, admin)["سكر كيلو"]
    if price_sugar:
        assert client.put(f"/api/regions/{rid}/products/{sugar['id']}", headers=admin, json={"price_c": price_sugar}).status_code == 200
    c = client.post("/api/customers", headers=hdr, json={"name": "محل " + name, "lat": 30.05, "lng": 31.24}).json()
    appr = [a for a in client.get("/api/approvals?division=sales", headers=admin).json() if a["ref_type"] == "customer" and a["ref_id"] == c["id"]][0]
    assert client.post(f"/api/approvals/{appr['id']}/decision", headers=admin, json={"decision": "ok"}).status_code == 200
    return hdr, rep_id, rid, c


def _stock_rep(client, admin, rep_id, qty=100):
    buy = login(client, "buy1")
    sugar = _prods(client, admin)["سكر كيلو"]
    assert client.post("/api/purchases", headers=buy, json={"supplier_id": 1, "paid_c": 0, "lines": [{"product_id": sugar["id"], "qty": qty * 2, "cost_c": 2816}]}).status_code == 200
    assert client.post("/api/distributions", headers=buy, json={"rep_id": rep_id, "lines": [{"product_id": sugar["id"], "qty": qty}]}).status_code == 200
    return buy, sugar


# ------------------------------------------------------------------ الأكواد والموظفين
def test_generate_codes_creates_staff_and_stop_works(client):
    admin = _admin(client)
    r = client.post("/api/admin/codes", headers=admin, json={"app": "driver", "holder_name": "سواق أبو علي"})
    assert r.status_code == 200 and r.json()["user_id"] and len(r.json()["code"]) == 6
    assert client.post("/api/admin/codes", headers=admin, json={"app": "driver"}).status_code == 422      # لازم اسم
    uid, cid, code = r.json()["user_id"], r.json()["id"], r.json()["code"]

    st = {s["user_id"]: s for s in client.get("/api/tracking/staff", headers=admin).json()}
    assert st[uid]["state"] == "not_activated" and st[uid]["role"] == "driver"      # الكود اتولّد بس لسه ما فعّلش

    t = client.post("/api/auth/activate", json={"code": code, "password": PW, "device_id": "d1"})
    assert t.status_code == 200 and t.json()["role"] == "driver" and t.json()["role_label"] == "سواق"
    hdr = {"Authorization": "Bearer " + t.json()["access_token"]}
    assert client.post("/api/auth/activate", json={"code": code, "password": PW, "device_id": "other"}).status_code == 403   # جهاز تاني
    assert client.post(f"/api/admin/codes/{cid}/reset-device", headers=admin).json()["device_id"] is None
    assert client.post("/api/auth/activate", json={"code": code, "password": PW, "device_id": "other"}).status_code == 200

    # الموظف الجديد مالوش صلاحية على أي حاجة مش بتاعته
    assert client.get("/api/customers", headers=hdr).json() == [] and client.get("/api/products", headers=hdr).json() == []
    assert client.get("/api/stock/main", headers=hdr).status_code == 403
    assert client.get("/api/reports/dashboard", headers=hdr).status_code == 403
    assert client.post("/api/admin/codes", headers=hdr, json={"app": "reps", "holder_name": "x y"}).status_code == 403

    # إيقاف الكود بيوقف الموظف فوراً، وتشغيله بيرجّعه
    assert client.patch(f"/api/admin/codes/{cid}?status=stopped", headers=admin).status_code == 200
    assert client.get("/api/auth/me", headers=hdr).status_code == 401
    assert client.patch(f"/api/admin/codes/{cid}?status=active", headers=admin).status_code == 200
    assert client.get("/api/auth/me", headers=hdr).status_code == 200


def test_admin_can_rename(client):
    admin = _admin(client)
    assert client.patch("/api/auth/me", headers=admin, json={"name": "إدارة الكيلاني الجديدة"}).json()["name"] == "إدارة الكيلاني الجديدة"
    assert client.patch("/api/auth/me", headers=login(client, "rep1"), json={"name": "حد تاني"}).status_code == 403
    client.patch("/api/auth/me", headers=admin, json={"name": "إدارة مؤسسة الكيلاني"})


# ------------------------------------------------------------------ المناطق والأسعار والظهور
def test_region_prices_one_rep_per_region_and_visibility(client):
    admin = _admin(client)
    hdr, rep_id, rid, cust = _rep_with_region(client, admin, "الدلتا", price_sugar=4000)
    sugar = _prods(client, admin)["سكر كيلو"]
    default_price = sugar["price_c"]
    assert default_price == 3200 and sugar["cost_c"] is not None

    # المندوب بيشوف سعر منطقته، وسعر الشراء مخفي عنه وعن المبيعات
    mine = _prods(client, hdr)["سكر كيلو"]
    assert mine["price_c"] == 4000 and mine["cost_c"] is None
    assert _prods(client, login(client, "sales1"))["سكر كيلو"]["cost_c"] is None
    assert _prods(client, login(client, "buy1"))["سكر كيلو"]["cost_c"] == sugar["cost_c"]
    # مندوب منطقة تانية بيشوف السعر العام بتاعه
    assert _prods(client, login(client, "rep1"))["سكر كيلو"]["price_c"] == default_price

    # البيع بسعر المنطقة (4000) مش السعر العام
    _stock_rep(client, admin, rep_id)
    r = client.post("/api/invoices", headers=hdr, json={"customer_id": cust["id"], "pay_method": "credit", "lat": 30.05, "lng": 31.24,
                                                        "lines": [{"product_id": sugar["id"], "qty": 10}]})
    assert r.status_code == 200, r.text
    assert r.json()["due_c"] == 40000 and r.json()["profit_c"] == 40000 - 10 * sugar["cost_c"]

    # صنف مش في قايمة المنطقة = مينفعش يتباع فيها
    bread = _prods(client, admin)["عيش بلدي طبق"]
    assert client.delete(f"/api/regions/{rid}/products/{bread['id']}", headers=admin).status_code == 200
    assert bread["name"] not in _prods(client, hdr)
    r = client.post("/api/invoices", headers=hdr, json={"customer_id": cust["id"], "pay_method": "credit", "lines": [{"product_id": bread["id"], "qty": 1}]})
    assert r.status_code == 422 and "منطقتك" in r.json()["detail"]

    # مندوب واحد لكل منطقة + منطقة واحدة لكل مندوب
    assert client.post("/api/regions", headers=admin, json={"name": "تانية", "rep_id": rep_id}).status_code == 409
    new_hdr, new_id, _ = _staff(client, admin, "reps", "بديل الدلتا")
    out = client.patch(f"/api/regions/{rid}", headers=admin, json={"rep_id": new_id}).json()
    assert out["customers_moved"] >= 1        # عملاء المنطقة راحوا للمندوب الجديد
    assert [c["name"] for c in client.get("/api/customers", headers=new_hdr).json()] == ["محل الدلتا"]
    assert client.get("/api/customers", headers=hdr).json() == []

    # بعد ما اتشال من المنطقة: مفيش أصناف ولا بيع
    assert client.get("/api/products", headers=hdr).json() == []

    # الظهور: صنف مخفي عن المبيعات بس
    cl = _prods(client, admin)["كليوباترا"]
    assert client.patch(f"/api/products/{cl['id']}", headers=admin, json={"visible_sales": False}).status_code == 200
    assert "كليوباترا" not in _prods(client, login(client, "sales1")) and "كليوباترا" in _prods(client, login(client, "rep1"))
    assert client.patch(f"/api/products/{cl['id']}", headers=login(client, "buy1"), json={"visible_sales": True}).status_code == 403
    client.patch(f"/api/products/{cl['id']}", headers=admin, json={"visible_sales": True})

    # تفاصيل المنطقة بتنبّه لو سعر البيع أقل من الشراء
    det = client.get(f"/api/regions/{rid}", headers=admin).json()
    s = next(p for p in det["products"] if p["name"] == "سكر كيلو")
    assert s["price_c"] == 4000 and s["margin_c"] == 4000 - sugar["cost_c"] and s["below_cost"] is False
    assert client.put(f"/api/regions/{rid}/products/{sugar['id']}", headers=admin, json={"price_c": 100}).json()["below_cost"] is True
    # الفاتورة القديمة سعرها اتثبّت ومتأثرتش بتغيير سعر المنطقة بعد كده
    assert [i["due_c"] for i in client.get("/api/invoices", headers=hdr).json()] == [40000]


# ------------------------------------------------------------------ الراجع
def test_rep_return_vs_close_and_cards(client):
    admin = _admin(client)
    hdr, rep_id, rid, cust = _rep_with_region(client, admin, "الصعيد")
    buy, sugar = _stock_rep(client, admin, rep_id, qty=50)
    before = _month(client, admin)
    main_before = {i["product_id"]: i["qty"] for i in client.get("/api/stock/main", headers=buy).json()["items"]}[sugar["id"]]

    assert client.post("/api/invoices", headers=hdr, json={"customer_id": cust["id"], "pay_method": "cash", "lat": 30.05, "lng": 31.24,
                                                           "lines": [{"product_id": sugar["id"], "qty": 10}]}).status_code == 200
    # الراجع: 5 سليمين + 2 تالفين
    r = client.post("/api/rep-returns", headers=buy, json={"rep_id": rep_id, "lines": [
        {"product_id": sugar["id"], "qty": 5, "condition": "good"}, {"product_id": sugar["id"], "qty": 2, "condition": "spoiled"}]})
    assert r.status_code == 200, r.text
    cost = sugar["cost_c"]
    assert (r.json()["good_cost_c"], r.json()["spoiled_cost_c"]) == (5 * cost, 2 * cost)
    assert client.post("/api/rep-returns", headers=buy, json={"rep_id": rep_id, "lines": [{"product_id": sugar["id"], "qty": 999}]}).status_code == 409
    assert client.post("/api/rep-returns", headers=hdr, json={"rep_id": rep_id, "lines": [{"product_id": sugar["id"], "qty": 1}]}).status_code == 403   # المخزن بس

    main_after = {i["product_id"]: i["qty"] for i in client.get("/api/stock/main", headers=buy).json()["items"]}[sugar["id"]]
    assert main_after == main_before + 5                              # السليم بس رجع المخزن الرئيسي
    assert client.get("/api/stock/me", headers=hdr).json()[str(sugar["id"])] == 50 - 10 - 7

    # قفل اليوم: الراجع مش بيتحسب عجز (المتوقع = 50 − 10 − 7 = 33)
    pv = client.get("/api/rep/close/preview", headers=hdr).json()
    assert pv["rows"][0]["expected"] == 33
    res = client.post("/api/rep/close", headers=hdr, json={"actual": {str(sugar["id"]): 33}, "confirm": True}).json()
    assert res["status"] == "green" and res["shortage_cost_c"] == 0

    # الكارت: الراجع بسعر الشراء، والتالف بس هو اللي بيدخل في التكاليف
    after = _month(client, admin)
    assert _card(after, "returned")["value_c"] - _card(before, "returned")["value_c"] == 7 * cost
    sub = {s["label"]: s["value"] for s in _card(after, "returned")["sub"]}
    assert sub["تالف"] - {s["label"]: s["value"] for s in _card(before, "returned")["sub"]}["تالف"] == 2 * cost
    assert after["costs"]["loss_c"] - before["costs"]["loss_c"] == 2 * cost
    assert client.get("/api/accounting/trial-balance", headers=login(client, "acc1")).json()["balanced"] is True
    assert len(client.get(f"/api/rep-returns?rep_id={rep_id}", headers=buy).json()) == 1


def test_close_shortage_and_spoilage_reach_net_profit(client):
    """العجز والتالف في قفل اليوم لازم يتخصموا من صافي الربح (كانوا بيتسجّلوا في الدفاتر بس)."""
    admin = _admin(client)
    hdr, rep_id, rid, cust = _rep_with_region(client, admin, "الشرقية")
    buy, sugar = _stock_rep(client, admin, rep_id, qty=30)
    before = _month(client, admin)
    res = client.post("/api/rep/close", headers=hdr, json={"actual": {str(sugar["id"]): 25}, "confirm": True}).json()   # عجز 5
    assert res["shortage_cost_c"] == 5 * sugar["cost_c"]
    after = _month(client, admin)
    assert after["costs"]["loss_c"] - before["costs"]["loss_c"] == 5 * sugar["cost_c"]
    assert after["net_profit_c"] - before["net_profit_c"] == -5 * sugar["cost_c"]


# ------------------------------------------------------------------ السواق
def test_driver_expenses_flow_into_costs_and_profit(client):
    admin, acc = _admin(client), login(client, "acc1")
    drv, drv_id, _ = _staff(client, admin, "driver", "سواق المنصورة")
    other, other_id, _ = _staff(client, admin, "driver", "سواق طنطا")
    before = _month(client, admin)

    ids = []
    for cat, amt in (("بنزين", 30000), ("تغيير زيت", 25000), ("إصلاحات", 150000)):
        r = client.post("/api/driver/expenses", headers=drv, json={"category": cat, "amount_c": amt})
        assert r.status_code == 200, r.text
        ids.append(r.json()["id"])
    assert client.post("/api/driver/expenses", headers=drv, json={"category": "حاجة غريبة", "amount_c": 100}).json()["category"] == "أخرى"
    assert client.post("/api/driver/expenses", headers=login(client, "rep1"), json={"category": "بنزين", "amount_c": 5}).status_code == 403

    after = _month(client, admin)
    assert after["costs"]["variable_c"] - before["costs"]["variable_c"] == 30000 + 25000 + 150000 + 100
    assert after["net_profit_c"] - before["net_profit_c"] == -(30000 + 25000 + 150000 + 100)
    assert after["costs"]["variable_by_category"]["بنزين"] - before["costs"]["variable_by_category"].get("بنزين", 0) == 30000

    # ملخص لكل سواق حسب النوع، والمبلغ الكبير اتعلّم تنبيه للحسابات
    summ = {d["name"]: d for d in client.get("/api/drivers/summary?mode=month", headers=acc).json()["drivers"]}
    assert summ["سواق المنصورة"]["total_c"] == 205100 and summ["سواق المنصورة"]["by_category"]["تغيير زيت"] == 25000
    assert summ["سواق طنطا"]["total_c"] == 0
    client.post("/api/accounting/anomalies/run", headers=acc)
    assert any(a["rule"] == "driver_expense_high" for a in client.get("/api/accounting/anomalies", headers=acc).json())

    # تفاصيل كارت التكاليف بتبيّن تكلفة كل سواق
    det = client.get("/api/reports/card/costs?mode=month", headers=admin).json()
    drivers = next(s for s in det["sections"] if s["title"] == "تكاليف عربيات السواقين")
    assert any(r["label"] == "سواق المنصورة" and r["amount_c"] == 205100 for r in drivers["rows"])

    # تصحيح غلطة: السواق يمسح تكلفته هو بس (قيد عكسي مش مسح)، والدفاتر فاضلة متزنة
    assert client.delete(f"/api/driver/expenses/{ids[1]}", headers=other).status_code == 404
    assert client.delete(f"/api/driver/expenses/{ids[1]}", headers=drv).status_code == 200
    assert _month(client, admin)["costs"]["variable_c"] - before["costs"]["variable_c"] == 30000 + 150000 + 100
    assert client.get("/api/accounting/trial-balance", headers=acc).json()["balanced"] is True
    mine = client.get("/api/driver/expenses", headers=drv).json()
    assert mine["total_c"] == 180100 and len(mine["items"]) == 3

    # الحسابات تسجّل بدل السواق لو لازم (لازم تحدد السواق)
    assert client.post("/api/driver/expenses", headers=acc, json={"category": "بنزين", "amount_c": 100}).status_code == 422
    assert client.post("/api/driver/expenses", headers=acc, json={"category": "بنزين", "amount_c": 100, "driver_id": drv_id}).status_code == 200


# ------------------------------------------------------------------ الكروت: الكارت = تفاصيله، والكل = العادي + الخاص
def test_cards_tie_out_and_all_equals_regular_plus_special(client):
    admin, sales = _admin(client), login(client, "sales1")
    buy = login(client, "buy1")
    sugar = _prods(client, admin)["سكر كيلو"]
    # فاتورة خاصة من إدارة المبيعات (بتخصم من المخزن الرئيسي)
    assert client.post("/api/purchases", headers=buy, json={"supplier_id": 1, "paid_c": 0, "kind": "special", "lines": [{"product_id": sugar["id"], "qty": 100, "cost_c": 2816}]}).status_code == 200
    c = client.post("/api/customers", headers=sales, json={"name": "عميل خاص", "lat": 30.1, "lng": 31.1}).json()
    r = client.post("/api/invoices", headers=sales, json={"kind": "special", "customer_id": c["id"], "pay_method": "cash", "paid_c": 10000,
                                                          "lines": [{"product_id": sugar["id"], "qty": 5}, {"product_id": sugar["id"], "qty": 1, "kind": "gift"}]})
    assert r.status_code == 200, r.text

    allv, reg, spe = _month(client, admin, "all"), _month(client, admin, "regular"), _month(client, admin, "special")
    for k in ("sales_net_c", "gross_c", "collected_c", "purchases_c", "returns_c", "gifts_cost_c", "gross_profit_c", "credit_c", "returned_c"):
        assert allv[k] == reg[k] + spe[k], k
    assert allv["costs"]["variable_c"] == reg["costs"]["variable_c"] + spe["costs"]["variable_c"]
    assert spe["costs"]["fixed_c"] == 0 and allv["costs"]["fixed_c"] == reg["costs"]["fixed_c"]
    assert spe["gifts_cost_c"] > 0 and spe["sales_net_c"] == 5 * sugar["price_c"]

    # الربح = ربح الفواتير − التكاليف (بالظبط)، والتكاليف = ثابتة + متغيرة + تالف وعجز
    for d in (allv, reg, spe):
        assert d["net_profit_c"] == d["gross_profit_c"] - d["costs"]["total_c"]
        assert d["costs"]["total_c"] == d["costs"]["fixed_c"] + d["costs"]["variable_c"] + d["costs"]["loss_c"]
        assert d["gross_profit_c"] == d["sales_net_c"] - d["cogs_c"] - d["gifts_cost_c"] - d["replace_cost_c"]

    # كل كارت: رقمه = إجمالي شاشة تفاصيله، وآخر سطر «=» في الحساب = الرقم
    assert [c_["key"] for c_ in allv["cards"]] == ["purchases", "sales", "costs", "profit", "collected", "credit", "returns", "returned", "gifts"]
    for scope, d in (("all", allv), ("regular", reg), ("special", spe)):
        for card in d["cards"]:
            det = client.get(f"/api/reports/card/{card['key']}?mode=month&scope={scope}", headers=admin).json()
            assert det["total_c"] == card["value_c"], (scope, card["key"])
            eq = [f for f in det["formula"] if f["op"] == "="]
            assert eq and eq[-1]["amount_c"] == card["value_c"], (scope, card["key"])
            for s in det["sections"]:
                assert all({"label", "amount_c"} <= set(row) for row in s["rows"])
    profit = client.get("/api/reports/card/profit?mode=month", headers=admin).json()
    by = next(s for s in profit["sections"] if s["title"].startswith("ربح الفواتير"))
    assert sum(r_["amount_c"] for r_ in by["rows"]) == allv["gross_profit_c"]           # الأقسام بتجمع على الرقم بالظبط
    costs = client.get("/api/reports/card/costs?mode=month", headers=admin).json()
    fixed = next(s for s in costs["sections"] if s["title"] == "المصاريف الثابتة")
    assert sum(r_["amount_c"] for r_ in fixed["rows"]) == allv["costs"]["fixed_c"]
    assert client.get("/api/reports/card/nope", headers=admin).status_code == 404
    assert client.get("/api/reports/card/profit", headers=login(client, "rep1")).status_code == 403


# ------------------------------------------------------------------ منطق نقي: المصاريف الثابتة بالظبط + الراجع في المطابقة
def test_fixed_costs_exact_per_month_length():
    M = 8_730_000
    t = date(2027, 1, 15)
    assert fixed_for_period(M, date(2026, 12, 1), date(2027, 1, 1), t) == M                 # شهر 31 يوم = القيمة الشهرية (مش 31÷30)
    assert fixed_for_period(M, date(2026, 2, 1), date(2026, 3, 1), t) == M                  # فبراير 28 يوم
    assert fixed_for_period(M, date(2026, 1, 1), date(2027, 1, 1), date(2027, 1, 1)) == 12 * M   # السنة = 12 شهر بالظبط
    today = date(2026, 11, 27)
    assert fixed_for_period(M, date(2026, 11, 1), date(2026, 12, 1), today) == round(M * 27 / 30)       # 27 يوم من 30
    assert fixed_for_period(M, date(2026, 1, 1), date(2027, 1, 1), today) == 10 * M + round(M * 27 / 30)
    assert fixed_for_period(M, date(2026, 12, 1), date(2027, 1, 1), today) == 0               # شهر لسه ما جاش
    assert fixed_for_period(M, date(2026, 12, 15), date(2026, 12, 16), date(2026, 12, 20)) == round(M / 31)   # يوم واحد


def test_returned_is_not_a_shortage_in_reconcile():
    r = RecRow("p", 0, 50, 10, 0, 0, 33, returned=7)
    assert r.expected == 33 and r.diff == 0 and r.status == "left"
    assert RecRow("p", 0, 50, 10, 0, 0, 33).diff == -7          # من غير الراجع نفس الأرقام كانت عجز
