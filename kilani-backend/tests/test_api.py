"""اختبارات تكامل الـAPI (SQLite محلياً). التشغيل: pytest -q"""
import uuid
from .conftest import login


def test_full_flow(client):
    admin = login(client, "admin", "Admin12345")
    buy, rep, acc, sales = login(client, "buy1"), login(client, "rep1"), login(client, "acc1"), login(client, "sales1")
    prods = {p["name"]: p for p in client.get("/api/products", headers=rep).json()}
    sugar, bread = prods["سكر كيلو"], prods["عيش بلدي طبق"]
    cust = client.get("/api/customers", headers=rep).json()[0]
    rep_id = client.get("/api/auth/me", headers=rep).json()["id"]
    sup = client.get("/api/suppliers", headers=buy)
    sid = 1

    # RBAC
    assert client.get("/api/stock/main", headers=rep).status_code == 403
    assert client.get("/api/products").status_code == 401

    # مشتريات: المدفوع/المتبقي للمورد + زيادة المخزن الرئيسي
    r = client.post("/api/purchases", headers=buy, json={"supplier_id": sid, "paid_c": 100000,
        "lines": [{"product_id": sugar["id"], "qty": 200, "cost_c": 2816}, {"product_id": bread["id"], "qty": 300, "cost_c": 3520}]})
    assert r.status_code == 200, r.text
    assert r.json()["paid_c"] + r.json()["remaining_c"] == r.json()["total_c"]
    main = client.get("/api/stock/main", headers=buy).json()
    assert {i["name"]: i["qty"] for i in main["items"]}["سكر كيلو"] == 200

    # توزيع المناديب: ممنوع أكتر من رصيد المخزن، وبعدها بيظهر في الاستلامات
    assert client.post("/api/distributions", headers=buy, json={"rep_id": rep_id, "lines": [{"product_id": sugar["id"], "qty": 999}]}).status_code == 409
    assert client.post("/api/distributions", headers=buy, json={"rep_id": rep_id, "lines": [{"product_id": sugar["id"], "qty": 50}, {"product_id": bread["id"], "qty": 100}]}).status_code == 200
    assert client.get("/api/stock/me", headers=rep).json()[str(sugar["id"])] == 50
    assert list(client.get("/api/receipts", headers=rep).json().values())[0][str(sugar["id"])] == 50

    # فاتورة آجل: لا تبيع أكتر من رصيد العربية
    base = {"customer_id": cust["id"], "pay_method": "credit", "lat": cust["lat"], "lng": cust["lng"]}
    assert client.post("/api/invoices", headers=rep, json={**base, "lines": [{"product_id": sugar["id"], "qty": 51}]}).status_code == 409
    assert client.post("/api/invoices", headers=rep, json={**base, "lines": [{"product_id": sugar["id"], "qty": 40}, {"product_id": sugar["id"], "kind": "gift", "qty": 11}]}).status_code == 409
    u1 = str(uuid.uuid4())
    r = client.post("/api/invoices", headers=rep, json={**base, "client_uuid": u1, "lines": [{"product_id": sugar["id"], "qty": 10}]})
    assert r.status_code == 200, r.text
    i1 = r.json()
    assert (i1["due_c"], i1["paid_c"], i1["carry_over_c"], i1["loc_ok"]) == (32000, 0, 32000, True)
    # نفس client_uuid = مفيش تكرار
    assert client.post("/api/invoices", headers=rep, json={**base, "client_uuid": u1, "lines": [{"product_id": sugar["id"], "qty": 10}]}).json()["id"] == i1["id"]

    # الأرقام التلاتة: فاتورة جديدة + دين سابق = المستحق، والمتبقي بيترحّل
    base["pay_method"] = "cash"
    r = client.post("/api/invoices", headers=rep, json={**base, "paid_c": 40000, "lines": [{"product_id": sugar["id"], "qty": 10}]})
    i2 = r.json()
    assert (i2["due_c"], i2["previous_debt_c"], i2["paid_c"], i2["carry_over_c"]) == (32000, 32000, 40000, 24000)
    assert client.get("/api/customers", headers=rep).json()[0]["debt_c"] == 24000

    # تعديل سعر بعد التسجيل (نفس اليوم) + تجاوز حد السعر بيروح لاعتماد الإدارة
    r = client.put(f"/api/invoices/{i2['id']}", headers=rep, json={**base, "paid_c": 40000, "lines": [{"product_id": sugar["id"], "qty": 10, "price_c": 3800}]})
    assert r.status_code == 200 and r.json()["edited"] is True
    pend = client.get("/api/approvals?division=sales", headers=sales).json()
    over = [a for a in pend if a["kind"] == "تجاوز حد"]
    assert over and client.post(f"/api/approvals/{over[0]['id']}/decision", headers=admin, json={"decision": "ok"}).status_code == 200
    assert client.post(f"/api/approvals/{over[0]['id']}/decision", headers=sales, json={"decision": "ok"}).status_code == 403

    # لوكيشن مختلف
    r = client.post("/api/invoices", headers=rep, json={**base, "lat": cust["lat"] + 0.01, "lng": cust["lng"], "paid_c": 0, "lines": [{"product_id": sugar["id"], "qty": 1}]})
    assert r.json()["loc_ok"] is False and r.json()["dist_m"] > 100

    # دفتر الأستاذ متزن
    tb = client.get("/api/accounting/trial-balance", headers=acc).json()
    assert tb["balanced"] is True

    # قفل اليوم لازم تأكيد، وبعده مفيش فواتير
    pv = client.get("/api/rep/close/preview", headers=rep).json()
    assert pv["cash_expected_c"] == 40000
    assert client.post("/api/rep/close", headers=rep, json={"actual": {}}).status_code == 422
    r = client.post("/api/rep/close", headers=rep, json={"actual": {str(sugar["id"]): 20}, "confirm": True})
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "red"       # المتوقع 28 والفعلي 20 → عجز
    assert client.post("/api/invoices", headers=rep, json={**base, "lines": [{"product_id": sugar["id"], "qty": 1}]}).status_code == 409
    assert client.put(f"/api/invoices/{i2['id']}", headers=rep, json={**base, "lines": [{"product_id": sugar["id"], "qty": 1}]}).status_code == 409

    # الخزينة: عجز في الكاش بيتسجّل ويتعلّم شذوذ
    h = client.post("/api/handovers", headers=acc, json={"rep_id": rep_id, "received_c": 35000}).json()
    assert h["diff_c"] == 5000 and client.get("/api/treasury/summary", headers=acc).status_code == 200
    client.post("/api/accounting/anomalies/run", headers=acc)
    rules = {a["rule"] for a in client.get("/api/accounting/anomalies", headers=acc).json()}
    assert {"cash_difference", "stock_mismatch"} <= rules
    assert client.get("/api/accounting/trial-balance", headers=acc).json()["balanced"] is True

    # لوحة الإدارة + التصدير
    d = client.get("/api/reports/dashboard?mode=month", headers=acc).json()
    assert d["invoice_count"] >= 3 and "carried_c" in d["debts"] and "fixed_c" in d["costs"]
    x = client.get("/api/reports/export/sales?month=" + d["period"]["from"][:7], headers=acc)
    assert x.status_code == 200 and x.content[:2] == b"PK"

    # وضع المطوّر
    assert client.post(f"/api/dev/reopen-day/{rep_id}", headers=admin).status_code == 200


def test_tracking_states(client):
    rep = login(client, "rep2")
    sales = login(client, "sales1")
    st = {s["name"]: s for s in client.get("/api/tracking/staff", headers=sales).json()}
    assert st["محمود"]["state"] == "off_manual"
    client.post("/api/tracking/toggle", headers=rep, json={"on": True})
    client.post("/api/tracking/ping", headers=rep, json={"lat": 30.04, "lng": 31.23})
    st = {s["name"]: s for s in client.get("/api/tracking/staff", headers=sales).json()}
    assert st["محمود"]["state"] == "live"
