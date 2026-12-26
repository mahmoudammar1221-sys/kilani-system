from datetime import date
from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from ..config import settings
from ..db import get_db
from ..models import (Approval, Category, Collection, Customer, Distribution, DistributionLine, Invoice, InvoiceLine, Product,
                      ProductList, ProductListItem, Region, RegionProduct, Purchase, PurchaseLine, RepReturn, RepReturnLine, Supplier, SupplierProduct, User)
from ..schemas import (CollectionIn, CustomerIn, CustomerOut, DistributionIn, InvoiceIn, InvoiceOut, ListIn, PriceIn, ProductIn,
                       ProductOut, ProductPatch, PurchaseIn, PurchaseOut, RepReturnIn, SupplierIn, SupplierPayIn, SyncBatch)
from ..security import current_user, require
from ..services import accounting_rules as acc, audit, catalog, invoices as inv_svc, ledger, scopes, stock, watch
from ..util import ean13, today_cairo

router = APIRouter()


# ---------- الأصناف ----------
class PricesIn(BaseModel):
    suppliers: dict[int, int | None] = {}
    regions: dict[int, int | None] = {}


@router.get("/products/{pid}/prices", tags=["catalog"])
def product_prices(pid: int, db: Session = Depends(get_db), u: User = Depends(require())):
    sp = dict(db.execute(select(SupplierProduct.supplier_id, SupplierProduct.cost_c).where(SupplierProduct.product_id == pid)).all())
    rp = dict(db.execute(select(RegionProduct.region_id, RegionProduct.price_c).where(RegionProduct.product_id == pid)).all())
    return {"suppliers": [{"id": s.id, "name": s.name, "value_c": sp.get(s.id)} for s in db.scalars(select(Supplier).order_by(Supplier.name))],
            "regions": [{"id": r.id, "name": r.name, "value_c": rp.get(r.id)} for r in db.scalars(select(Region).where(Region.active.is_(True)).order_by(Region.name))]}


@router.put("/products/{pid}/prices", tags=["catalog"])
def set_product_prices(pid: int, d: PricesIn, db: Session = Depends(get_db), u: User = Depends(require())):
    """بيغيّر المرسل بس. القيمة null بتشيل السعر."""
    if not db.get(Product, pid):
        raise HTTPException(404, "الصنف غير موجود")
    for model, owner, key, field, data in ((SupplierProduct, Supplier, "supplier_id", "cost_c", d.suppliers), (RegionProduct, Region, "region_id", "price_c", d.regions)):
        for oid, val in data.items():
            o = db.get(owner, oid)
            if not o or (val is not None and val <= 0):
                raise HTTPException(422, "سعر أو اختيار غير صالح")
            row = db.scalar(select(model).where(model.product_id == pid, getattr(model, key) == oid))
            if val is None:
                if row and model is RegionProduct and any(x and stock.balances(db, stock.loc_rep(x)).get(pid, 0) > 0 for x in (o.rep_id, o.extra_rep_id)):
                    raise HTTPException(409, f"مندوب «{o.name}» معاه من الصنف ده، مينفعش تشيل سعره")
                if row:
                    db.delete(row)
            elif row:
                setattr(row, field, val)
            else:
                db.add(model(product_id=pid, **{key: oid, field: val}))
    audit.log(db, u, "product.prices", "product", pid, suppliers=d.suppliers, regions=d.regions)
    return {"ok": True}


@router.get("/scope-tags", tags=["catalog"])
def scope_tags(db: Session = Depends(get_db), u: User = Depends(current_user)):
    return {k: sorted(scopes.special_ids(db, k)) for k in ("product", "supplier", "customer")}


@router.put("/scope-tags", tags=["catalog"])
def set_scope_tag(kind: str, item_id: int, special: bool, db: Session = Depends(get_db), u: User = Depends(require())):
    model = {"product": Product, "supplier": Supplier, "customer": Customer}.get(kind)
    if not model or not db.get(model, item_id):
        raise HTTPException(422, "طلب غير صالح")
    if kind == "product" and special:
        reps = db.scalars(select(User.id).where(User.role == "rep")).all()
        if any(stock.balances(db, stock.loc_rep(r)).get(item_id, 0) > 0 for r in reps):
            raise HTTPException(409, "الصنف لسه مع مندوب، استلم الراجع الأول")
    row = db.get(scopes.ScopeTag, (kind, item_id))
    if special and not row:
        db.add(scopes.ScopeTag(kind=kind, item_id=item_id))
    elif row and not special:
        db.delete(row)
    audit.log(db, u, "scope.tag", kind, item_id, special=special)
    return {"ok": True}


@router.get("/categories", tags=["catalog"])
def categories(db: Session = Depends(get_db), u: User = Depends(current_user)):
    return [{"id": c.id, "name": c.name} for c in db.scalars(select(Category).order_by(Category.sort, Category.id))]


@router.post("/categories", tags=["catalog"])
def add_category(name: str, db: Session = Depends(get_db), u: User = Depends(require())):
    if db.scalar(select(Category.id).where(Category.name == name)):
        raise HTTPException(409, "القسم موجود")
    c = Category(name=name)
    db.add(c)
    db.flush()
    return {"id": c.id, "name": c.name}


@router.patch("/categories/{cid}", tags=["catalog"])
def rename_category(cid: int, name: str, db: Session = Depends(get_db), u: User = Depends(require())):
    c, name = db.get(Category, cid), name.strip()
    if not c or not name:
        raise HTTPException(422, "طلب غير صالح")
    if db.scalar(select(Category.id).where(Category.name == name, Category.id != cid)):
        raise HTTPException(409, "القسم موجود")
    c.name = name
    return {"id": c.id, "name": c.name}


@router.delete("/categories/{cid}", tags=["catalog"])
def delete_category(cid: int, db: Session = Depends(get_db), u: User = Depends(require())):
    c = db.get(Category, cid)
    if not c:
        raise HTTPException(404, "غير موجود")
    if db.scalar(select(Product.id).where(Product.category_id == cid).limit(1)):
        raise HTTPException(409, "القسم فيه أصناف (حتى الموقوفة). انقلها لقسم تاني الأول")
    db.delete(c)
    audit.log(db, u, "category.delete", "category", cid, name=c.name)
    return {"ok": True}


@router.get("/products", response_model=list[ProductOut], tags=["catalog"])
def products(include_inactive: bool = False, db: Session = Depends(get_db), u: User = Depends(current_user)):
    """قايمة الأصناف الواحدة: كل تطبيق بيشوف اللي الإدارة سمحتله بيه.
    المندوب بيشوف أصناف منطقته بأسعار بيعها، وسعر الشراء مخفي عن المندوب والمبيعات. السواق مالوش أصناف."""
    if u.role == "driver":
        return []
    q = select(Product).order_by(Product.category_id, Product.id)
    if not (include_inactive and u.role == "admin"):
        q = q.where(Product.active.is_(True))
    rows = [p for p in db.scalars(q).all() if catalog.visible_to(u.role, p)]
    prices = None
    if u.role == "rep":
        reg = catalog.region_of_rep(db, u.id)
        prices = catalog.region_prices(db, reg.id) if reg else {}
        hidden = scopes.special_ids(db, "product")
        rows = [p for p in rows if p.id in prices and p.id not in hidden]
    out = []
    for p in rows:
        o = ProductOut.model_validate(p)
        if prices is not None:
            o.price_c = prices[p.id]
        if not catalog.can_see_cost(u.role):
            o.cost_c = None
        out.append(o)
    return out


@router.post("/products", response_model=ProductOut, tags=["catalog"])
def add_product(d: ProductIn, db: Session = Depends(get_db), u: User = Depends(require())):
    cost = d.cost_c if d.cost_c is not None else round(d.price_c * 0.88)
    nxt = (db.scalar(select(func.coalesce(func.max(Product.id), 0))) or 0) + 1
    p = Product(name=d.name, category_id=d.category_id, unit_type=d.unit_type, pieces=d.pieces, weight_g=d.weight_g,
                price_c=d.price_c, cost_c=cost, barcode=ean13(nxt), perishable=d.perishable, min_stock=d.min_stock,
                voice_keys=d.voice_keys or [d.name], visible_sales=d.visible_sales, visible_buy=d.visible_buy, visible_reps=d.visible_reps)
    db.add(p)
    try:
        db.flush()
    except Exception:
        raise HTTPException(422, "بيانات الصنف غير صالحة (كيس لازم عدد قطع، طبق لازم وزن)")
    audit.log(db, u, "product.create", "product", p.id, barcode=p.barcode)
    return p


@router.patch("/products/{pid}", response_model=ProductOut, tags=["catalog"])
def update_product(pid: int, d: ProductPatch, db: Session = Depends(get_db), u: User = Depends(require())):
    """تعديل صنف (الإدارة بس): الاسم والوحدة وسعر الشراء والظهور. الفواتير القديمة أسعارها وتكلفتها متثبّتة ومبتتغيّرش."""
    p = db.get(Product, pid)
    if not p:
        raise HTTPException(404, "غير موجود")
    changes = d.model_dump(exclude_unset=True)
    for k, v in changes.items():
        if k in ("name", "category_id", "unit_type", "price_c", "cost_c", "perishable", "min_stock", "active", "visible_sales", "visible_buy", "visible_reps") and v is None:
            continue
        setattr(p, k, v)
    try:
        db.flush()
    except Exception:
        raise HTTPException(422, "بيانات الصنف غير صالحة (كيس لازم عدد قطع، طبق لازم وزن)")
    audit.log(db, u, "product.update", "product", pid, **{k: v for k, v in changes.items() if k in ("price_c", "cost_c", "active", "visible_sales", "visible_buy", "visible_reps")})
    return p


@router.patch("/products/{pid}/price", response_model=ProductOut, tags=["catalog"])
def quick_price(pid: int, d: PriceIn, db: Session = Depends(get_db), u: User = Depends(require())):
    """تعديل سريع للسعر العام (الإدارة بس). أسعار المناطق بتتعدّل من شاشة المناطق."""
    p = db.get(Product, pid)
    if not p:
        raise HTTPException(404, "غير موجود")
    old, p.price_c = p.price_c, d.price_c
    audit.log(db, u, "product.price", "product", pid, old=old, new=d.price_c)
    return p


@router.delete("/products/{pid}", tags=["catalog"])
def deactivate_product(pid: int, db: Session = Depends(get_db), u: User = Depends(require())):
    p = db.get(Product, pid)
    if not p:
        raise HTTPException(404, "غير موجود")
    p.active = False
    audit.log(db, u, "product.deactivate", "product", pid)
    return {"ok": True}


@router.get("/lists", tags=["catalog"])
def lists(db: Session = Depends(get_db), u: User = Depends(current_user)):
    out = []
    for l in db.scalars(select(ProductList)).all():
        ids = db.scalars(select(ProductListItem.product_id).where(ProductListItem.list_id == l.id)).all()
        out.append({"id": l.id, "name": l.name, "product_ids": ids})
    return out


@router.post("/lists", tags=["catalog"])
def add_list(d: ListIn, db: Session = Depends(get_db), u: User = Depends(require())):
    l = ProductList(name=d.name)
    db.add(l)
    db.flush()
    for pid in set(d.product_ids):
        db.add(ProductListItem(list_id=l.id, product_id=pid))
    return {"id": l.id}


# ---------- العملاء ----------
@router.get("/customers", response_model=list[CustomerOut], tags=["customers"])
def customers(db: Session = Depends(get_db), u: User = Depends(current_user)):
    if u.role == "driver":
        return []
    q = select(Customer).where(Customer.status != "rejected").order_by(Customer.id)
    if u.role == "rep":
        q = q.where(Customer.rep_id.in_(catalog.rep_scope_ids(db, u)), Customer.id.not_in(scopes.special_ids(db, "customer")))
    return db.scalars(q).all()


@router.post("/customers", response_model=CustomerOut, tags=["customers"])
def add_customer(d: CustomerIn, db: Session = Depends(get_db), u: User = Depends(require("rep", "sales"))):
    """المندوب بيضيف عميل باسم المحل واللوكيشن، وبيروح لاعتماد الإدارة."""
    n = db.scalar(select(func.count(Customer.id))) or 0
    c = Customer(name=d.name, icon=d.icon, color=n % 10, rep_id=catalog.rep_scope_ids(db, u)[-1] if u.role == "rep" else None, lat=d.lat, lng=d.lng,
                 status="pending" if u.role == "rep" else "active")
    db.add(c)
    db.flush()
    if u.role == "rep":
        db.add(Approval(division="sales", kind="عميل جديد", ref_type="customer", ref_id=c.id,
                        text=f"«{c.name}» — مندوب {u.name} ({d.lat:.5f}, {d.lng:.5f})", requested_by=u.id))
    audit.log(db, u, "customer.create", "customer", c.id)
    return c


@router.post("/collections", tags=["customers"])
def collect(d: CollectionIn, db: Session = Depends(get_db), u: User = Depends(require("rep", "sales", "acc"))):
    """تحصيل دين من عميل بدون فاتورة جديدة."""
    c = db.scalar(select(Customer).where(Customer.id == d.customer_id).with_for_update())
    if not c or (u.role == "rep" and c.rep_id not in catalog.rep_scope_ids(db, u)):
        raise HTTPException(404, "العميل غير موجود")
    if d.amount_c > c.debt_c:
        raise HTTPException(422, "المبلغ أكبر من دين العميل")
    c.debt_c -= d.amount_c
    col = Collection(customer_id=c.id, rep_id=u.id if u.role == "rep" else None, amount_c=d.amount_c, day=today_cairo())
    db.add(col)
    db.flush()
    ledger.post(db, acc.collection_entry(d.amount_c) if u.role == "rep" else [(acc.CASH, d.amount_c, 0), (acc.AR, 0, d.amount_c)],
                day=today_cairo(), memo=f"تحصيل من {c.name}", source_type="collection", source_id=col.id, user=u)
    audit.log(db, u, "collection", "customer", c.id, amount=d.amount_c)
    return {"debt_c": c.debt_c}


# ---------- الفواتير ----------
@router.post("/invoices", response_model=InvoiceOut, tags=["invoices"])
def create_invoice(d: InvoiceIn, db: Session = Depends(get_db), u: User = Depends(require("rep", "sales"))):
    inv, _ = inv_svc.create_or_edit(db, u, d)
    return inv


@router.put("/invoices/{iid}", response_model=InvoiceOut, tags=["invoices"])
def edit_invoice(iid: int, d: InvoiceIn, db: Session = Depends(get_db), u: User = Depends(require("rep", "sales"))):
    inv, _ = inv_svc.create_or_edit(db, u, d, invoice_id=iid)
    return inv


@router.get("/invoices", response_model=list[InvoiceOut], tags=["invoices"])
def list_invoices(day: date | None = None, rep_id: int | None = None, customer_id: int | None = None, kind: str | None = None, limit: int = Query(200, le=1000),
                  db: Session = Depends(get_db), u: User = Depends(require("sales", "acc", "rep"))):
    q = select(Invoice).order_by(Invoice.id.desc()).limit(limit)
    if u.role == "rep":
        q = q.where(Invoice.rep_id == u.id)
    elif rep_id:
        q = q.where(Invoice.rep_id == rep_id)
    if day:
        q = q.where(Invoice.day == day)
    if customer_id:
        q = q.where(Invoice.customer_id == customer_id)
    if kind in ("sales", "special"):
        q = q.where(Invoice.kind == kind)
    return db.scalars(q).all()


@router.get("/invoices/{iid}", tags=["invoices"])
def get_invoice(iid: int, db: Session = Depends(get_db), u: User = Depends(require("sales", "acc", "rep"))):
    i = db.get(Invoice, iid)
    if not i or (u.role == "rep" and i.rep_id != u.id):
        raise HTTPException(404, "غير موجودة")
    lines = db.execute(select(InvoiceLine, Product.name).join(Product, Product.id == InvoiceLine.product_id).where(InvoiceLine.invoice_id == iid)).all()
    c = db.get(Customer, i.customer_id)
    return {"invoice": InvoiceOut.model_validate(i), "customer": c.name,
            "lines": [{"product_id": l.product_id, "name": n, "kind": l.kind, "qty": l.qty, "price_c": l.price_c} for l, n in lines],
            "totals": {"new_invoice_c": i.due_c, "previous_debt_c": i.previous_debt_c, "total_due_c": i.due_c + i.previous_debt_c,
                       "paid_c": i.paid_c, "carry_over_c": i.carry_over_c}}


@router.post("/sync/invoices", tags=["invoices"])
def sync_invoices(b: SyncBatch, db: Session = Depends(get_db), u: User = Depends(require("rep"))):
    """مزامنة الأوفلاين: كل فاتورة في savepoint لوحدها، والمكررة (client_uuid) بتتعدّى من غير تكرار."""
    out = []
    for item in b.items:
        sp = db.begin_nested()
        try:
            inv, dup = inv_svc.create_or_edit(db, u, item)
            sp.commit()
            out.append({"client_uuid": item.client_uuid, "status": "duplicate" if dup else "ok", "id": inv.id, "no": inv.no})
        except HTTPException as e:
            sp.rollback()
            out.append({"client_uuid": item.client_uuid, "status": "error", "code": e.status_code, "detail": e.detail})
    return out


# ---------- المخزن والاستلامات والتوزيع ----------
@router.get("/stock/me", tags=["stock"])
def my_stock(db: Session = Depends(get_db), u: User = Depends(require("rep"))):
    """الرصيد المتاح في سيارة المندوب بجانب كل صنف (والبيع ممنوع فوقه)."""
    return {str(k): v for k, v in stock.balances(db, stock.loc_rep(u.id)).items()}


@router.get("/stock/main", tags=["stock"])
def main_stock(db: Session = Depends(get_db), u: User = Depends(require("buy", "sales", "acc"))):
    bal = stock.balances(db, stock.MAIN)
    prods = [p for p in db.scalars(select(Product).where(Product.active.is_(True))).all() if catalog.visible_to(u.role, p)]
    return {"items": [{"product_id": p.id, "name": p.name, "qty": bal.get(p.id, 0), "min": p.min_stock} for p in prods],
            "shortages": stock.low_stock(db)}


@router.post("/distributions", tags=["stock"])
def distribute(d: DistributionIn, db: Session = Depends(get_db), u: User = Depends(require("buy"))):
    """توزيع المناديب: بيتخصم من المخزن الرئيسي ويظهر في «الاستلامات» عند المندوب."""
    rep = db.get(User, d.rep_id)
    if not rep or rep.role != "rep":
        raise HTTPException(422, "مندوب غير صحيح")
    need = {}
    for l in d.lines:
        need[l.product_id] = need.get(l.product_id, 0) + l.qty
    prods = {p.id: p for p in db.scalars(select(Product).where(Product.id.in_(need)))}
    if len(prods) != len(need):
        raise HTTPException(422, "صنف غير موجود")
    scopes.require(db, False, product=list(prods))
    reg = catalog.region_of_rep(db, d.rep_id)
    priced = catalog.region_prices(db, reg.id) if reg else {}
    missing = [p.name for i, p in prods.items() if i not in priced or not p.visible_reps]
    if missing:
        raise HTTPException(422, "حدد سعر المنطقة وإظهار المندوب الأول للأصناف: " + "، ".join(missing))
    stock.lock_rep(db, d.rep_id)
    stock.require_available(db, stock.MAIN, need, {i: p.name for i, p in prods.items()})
    day = today_cairo()
    dist = Distribution(rep_id=d.rep_id, day=day, created_by=u.id)
    db.add(dist)
    db.flush()
    cost = 0
    for pid, q in need.items():
        db.add(DistributionLine(distribution_id=dist.id, product_id=pid, qty=q))
        stock.move(db, pid, stock.MAIN, -q, "distribution", day, "distribution", dist.id)
        stock.move(db, pid, stock.loc_rep(d.rep_id), q, "distribution", day, "distribution", dist.id)
        cost += q * prods[pid].cost_c
    ledger.post(db, acc.distribution_entry(cost), day=day, memo=f"توزيع على {rep.name}", source_type="distribution", source_id=dist.id, user=u)
    audit.log(db, u, "distribution.create", "distribution", dist.id, rep=rep.id, cost=cost)
    return {"id": dist.id, "cost_c": cost}


@router.get("/product-names", tags=["catalog"])
def product_names(db: Session = Depends(get_db), u: User = Depends(current_user)):
    return {str(i): n for i, n in db.execute(select(Product.id, Product.name))}


@router.get("/receipts", tags=["stock"])
def receipts(rep_id: int | None = None, day: date | None = None, db: Session = Depends(get_db), u: User = Depends(require("rep", "buy", "sales", "acc"))):
    """الاستلامات بالتاريخ: اضغط يوم تشوف المنتجات اللي اتسلّمت."""
    rid = u.id if u.role == "rep" else rep_id
    q = select(Distribution.day, DistributionLine.product_id, func.sum(DistributionLine.qty)).join(DistributionLine, DistributionLine.distribution_id == Distribution.id)
    if rid:
        q = q.where(Distribution.rep_id == rid)
    if day:
        q = q.where(Distribution.day == day)
    rows = db.execute(q.group_by(Distribution.day, DistributionLine.product_id).order_by(Distribution.day.desc())).all()
    out = {}
    for d_, pid, qty in rows:
        out.setdefault(str(d_), {})[str(pid)] = int(qty)
    return out


# ---------- المشتريات والموردين ----------
@router.post("/suppliers", tags=["purchasing"])
def add_supplier(d: SupplierIn, db: Session = Depends(get_db), u: User = Depends(require())):
    """الموردين بتتحكم فيهم الإدارة العامة بس."""
    name = d.name.strip()
    if len(name) < 2:
        raise HTTPException(422, "اكتب اسم المورد")
    if db.scalar(select(Supplier.id).where(Supplier.name == name)):
        raise HTTPException(409, "المورد ده موجود قبل كده")
    s = Supplier(name=name)
    db.add(s)
    db.flush()
    audit.log(db, u, "supplier.create", "supplier", s.id, name=name)
    return {"id": s.id, "name": s.name}


@router.get("/suppliers", tags=["purchasing"])
def suppliers(db: Session = Depends(get_db), u: User = Depends(require("buy", "acc"))):
    cnt = dict(db.execute(select(SupplierProduct.supplier_id, func.count(SupplierProduct.product_id)).group_by(SupplierProduct.supplier_id)).all())
    return [{"id": s.id, "name": s.name, "balance_c": s.balance_c, "products": int(cnt.get(s.id, 0))} for s in db.scalars(select(Supplier).order_by(Supplier.id))]


@router.post("/purchases", response_model=PurchaseOut, tags=["purchasing"])
def create_purchase(d: PurchaseIn, db: Session = Depends(get_db), u: User = Depends(require("buy"))):
    """فاتورة مشتريات (عادية أو خاصة): المدفوع / المتبقي للمورد، والمخزن الرئيسي بيزيد."""
    if d.client_uuid:
        dup = db.scalar(select(Purchase).where(Purchase.client_uuid == d.client_uuid))
        if dup:
            return dup
    sup = db.scalar(select(Supplier).where(Supplier.id == d.supplier_id).with_for_update())
    if not sup:
        raise HTTPException(404, "المورد غير موجود")
    total = sum(l.qty * l.cost_c for l in d.lines)
    if d.paid_c > total:
        raise HTTPException(422, "المدفوع أكبر من إجمالي الفاتورة")
    found = {p.id: p for p in db.scalars(select(Product).where(Product.id.in_({l.product_id for l in d.lines})))}
    if len(found) != len({l.product_id for l in d.lines}):
        raise HTTPException(422, "صنف غير موجود")
    scopes.require(db, d.kind == "special", supplier=[sup.id], product=list(found))
    for p_ in found.values():
        if u.role == "buy" and not p_.visible_buy:
            raise HTTPException(422, f"الصنف «{p_.name}» مش متاح للمشتريات")
    day = today_cairo()
    no = f"B-{(db.scalar(select(func.coalesce(func.max(Purchase.id), 0))) or 0) + 1000}"
    p = Purchase(client_uuid=d.client_uuid, no=no, kind=d.kind, supplier_id=sup.id, created_by=u.id, day=day,
                 total_c=total, paid_c=d.paid_c, remaining_c=total - d.paid_c)
    db.add(p)
    db.flush()
    for l in d.lines:
        db.add(PurchaseLine(purchase_id=p.id, product_id=l.product_id, qty=l.qty, cost_c=l.cost_c))
        stock.move(db, l.product_id, stock.MAIN, l.qty, "purchase", day, "purchase", p.id)
    sup.balance_c += total - d.paid_c
    je = ledger.post(db, acc.purchase_entry(total, d.paid_c), day=day, memo=f"مشتريات {no} — {sup.name}", source_type="purchase", source_id=p.id, user=u)
    p.journal_entry_id = je.id
    if d.kind == "special" and total > settings.special_purchase_limit_c:
        db.add(Approval(division="buy", kind="فاتورة مشتريات خاصة", ref_type="purchase", ref_id=p.id,
                        text=f"مشتريات خاصة {no} من «{sup.name}» بقيمة {total/100:,.2f} ج فوق الحد", requested_by=u.id))
    audit.log(db, u, "purchase.create", "purchase", p.id, total=total, paid=d.paid_c, no=no, supplier=sup.name)
    # رقابة: سعر الشراء لازم يطابق سعر المورد المتسجّل عند الإدارة
    sp = {r.product_id: r.cost_c for r in db.scalars(select(SupplierProduct).where(SupplierProduct.supplier_id == sup.id))}
    for l in d.lines:
        pr, key = found[l.product_id], f"{p.id}:{l.product_id}"
        if sp and l.product_id not in sp:
            watch.flag(db, u, "buy_not_supplier", "mid", "purchase", key, f"{u.name} اشترى «{pr.name}» من «{sup.name}» وهو مش من أصناف المورد ({no})")
        elif l.product_id in sp and l.cost_c != sp[l.product_id]:
            sev = "high" if l.cost_c > sp[l.product_id] else "mid"
            watch.flag(db, u, "buy_price_dev", sev, "purchase", key, f"{u.name} سجّل «{pr.name}» من «{sup.name}» بسعر {l.cost_c / 100:,.2f} بدل سعر المورد {sp[l.product_id] / 100:,.2f} ({no})")
        elif pr.cost_c and l.cost_c > pr.cost_c * 1.15:
            watch.flag(db, u, "buy_price_jump", "mid", "purchase", key, f"{u.name} اشترى «{pr.name}» بسعر {l.cost_c / 100:,.2f} وهو أغلى من تكلفته المعتادة {pr.cost_c / 100:,.2f} بأكتر من 15% ({no})")
    return p


@router.get("/purchases", tags=["purchasing"])
def list_purchases(day: date | None = None, kind: str | None = None, limit: int = Query(200, le=1000), db: Session = Depends(get_db), u: User = Depends(require("buy", "acc"))):
    q = select(Purchase, Supplier.name).join(Supplier, Supplier.id == Purchase.supplier_id).order_by(Purchase.id.desc()).limit(limit)
    if day:
        q = q.where(Purchase.day == day)
    if kind in ("regular", "special"):
        q = q.where(Purchase.kind == kind)
    return [{"id": p.id, "no": p.no, "kind": p.kind, "supplier": s, "day": str(p.day), "total_c": p.total_c, "paid_c": p.paid_c, "remaining_c": p.remaining_c} for p, s in db.execute(q)]


@router.get("/reps", tags=["admin"])
def reps_list(db: Session = Depends(get_db), u: User = Depends(require("sales", "buy", "acc"))):
    return [{"id": r.id, "name": r.name} for r in db.scalars(select(User).where(User.role == "rep", User.active.is_(True)))]


@router.post("/suppliers/{sid}/pay", tags=["purchasing"])
def pay_supplier(sid: int, d: SupplierPayIn, db: Session = Depends(get_db), u: User = Depends(require("buy", "acc"))):
    s = db.scalar(select(Supplier).where(Supplier.id == sid).with_for_update())
    if not s or d.amount_c > s.balance_c:
        raise HTTPException(422, "المبلغ أكبر من المتبقي للمورد")
    s.balance_c -= d.amount_c
    ledger.post(db, acc.supplier_payment_entry(d.amount_c), day=today_cairo(), memo=f"سداد مورد {s.name}", source_type="supplier", source_id=sid, user=u)
    audit.log(db, u, "supplier.pay", "supplier", sid, amount=d.amount_c)
    return {"balance_c": s.balance_c}


# ---------- الراجع: المندوب يسلّم المتبقي للمخزن ----------
@router.post("/rep-returns", tags=["stock"])
def rep_return(d: RepReturnIn, db: Session = Depends(get_db), u: User = Depends(require("buy"))):
    """استلام الراجع (المشتريات/المخزن): البضاعة اللي كانت مع المندوب وما اتباعتش.
    السليم بيرجع المخزن الرئيسي بسعر الشراء (حركة بضاعة، مش خسارة). التالف بيتسجّل خسارة."""
    rep = db.get(User, d.rep_id)
    if not rep or rep.role != "rep":
        raise HTTPException(422, "مندوب غير صحيح")
    need = {}
    for l in d.lines:
        need[l.product_id] = need.get(l.product_id, 0) + l.qty
    prods = {p.id: p for p in db.scalars(select(Product).where(Product.id.in_(need)))}
    if len(prods) != len(need):
        raise HTTPException(422, "صنف غير موجود")
    stock.lock_rep(db, d.rep_id)
    stock.require_available(db, stock.loc_rep(d.rep_id), need, {i: p.name for i, p in prods.items()})
    day = today_cairo()
    rr = RepReturn(rep_id=d.rep_id, day=day, created_by=u.id)
    db.add(rr)
    db.flush()
    good = spoiled = 0
    for l in d.lines:
        p = prods[l.product_id]
        db.add(RepReturnLine(return_id=rr.id, product_id=p.id, qty=l.qty, condition=l.condition, cost_c=p.cost_c))
        if l.condition == "good":
            stock.move(db, p.id, stock.loc_rep(d.rep_id), -l.qty, "rep_return", day, "rep_return", rr.id)
            stock.move(db, p.id, stock.MAIN, l.qty, "rep_return", day, "rep_return", rr.id)
            good += l.qty * p.cost_c
        else:
            stock.move(db, p.id, stock.loc_rep(d.rep_id), -l.qty, "rep_spoil", day, "rep_return", rr.id)
            spoiled += l.qty * p.cost_c
    je = ledger.post(db, acc.rep_return_entry(good, spoiled), day=day, memo=f"راجع من {rep.name}", source_type="rep_return", source_id=rr.id, user=u)
    rr.journal_entry_id = je.id
    audit.log(db, u, "rep_return.create", "rep", d.rep_id, good=good, spoiled=spoiled)
    return {"id": rr.id, "good_cost_c": good, "spoiled_cost_c": spoiled, "total_c": good + spoiled}


@router.get("/rep-returns", tags=["stock"])
def list_rep_returns(day: date | None = None, rep_id: int | None = None, limit: int = Query(100, le=500),
                     db: Session = Depends(get_db), u: User = Depends(require("rep", "buy", "sales", "acc"))):
    q = select(RepReturn, User.name).join(User, User.id == RepReturn.rep_id).order_by(RepReturn.id.desc()).limit(limit)
    if u.role == "rep":
        q = q.where(RepReturn.rep_id == u.id)
    elif rep_id:
        q = q.where(RepReturn.rep_id == rep_id)
    if day:
        q = q.where(RepReturn.day == day)
    out = []
    for r, rep_name in db.execute(q):
        ls = db.execute(select(RepReturnLine, Product.name).join(Product, Product.id == RepReturnLine.product_id).where(RepReturnLine.return_id == r.id)).all()
        out.append({"id": r.id, "day": str(r.day), "rep_id": r.rep_id, "rep": rep_name,
                    "total_c": sum(l.qty * l.cost_c for l, _ in ls),
                    "lines": [{"product_id": l.product_id, "name": n, "qty": l.qty, "condition": l.condition, "cost_c": l.cost_c} for l, n in ls]})
    return out
