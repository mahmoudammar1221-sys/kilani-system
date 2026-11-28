"""إنشاء الجداول + حماية Postgres + البيانات الأساسية.  الاستخدام:  python -m scripts.init_db [--demo]"""
import sys
from pathlib import Path
from sqlalchemy import select, text
from app.config import settings
from app.db import SessionLocal, engine
from app.models import Account, Base, Category, FixedCost, User, Product, Customer, Region, RegionProduct, Supplier
from app.security import hash_password
from app.util import ean13

ACCOUNTS = [("1000", "الخزينة", "asset"), ("1010", "إنستاباي", "asset"), ("1020", "فودافون كاش", "asset"), ("1100", "عملاء (مدينون)", "asset"),
            ("1200", "عهدة بضاعة المناديب", "asset"), ("1210", "عهدة نقدية المناديب", "asset"), ("1300", "المخزن الرئيسي", "asset"),
            ("2000", "موردون (دائنون)", "liability"), ("2100", "أرصدة دائنة للعملاء", "liability"), ("3000", "رأس المال", "equity"),
            ("4000", "إيراد المبيعات", "revenue"), ("4100", "مرتجعات ومسموحات", "revenue"),
            ("5000", "تكلفة البضاعة المباعة", "expense"), ("5100", "تالف ومرتجعات معدومة", "expense"), ("5200", "هدايا", "expense"), ("5300", "عجز/زيادة عهدة", "expense"),
            ("6100", "إيجار", "expense"), ("6200", "مرتبات", "expense"), ("6300", "كهرباء ومياه", "expense"), ("6400", "نت وتليفونات", "expense"),
            ("6500", "بنزين", "expense"), ("6600", "صيانة عربيات", "expense"), ("6700", "سلف موظفين", "expense"), ("6800", "تغليف", "expense"),
            ("6900", "عمولات", "expense"), ("6990", "مصروفات أخرى", "expense")]
FIXED = {"إيجار": 1_800_000, "مرتبات": 6_400_000, "كهرباء": 320_000, "مياه": 60_000, "نت وتليفونات": 150_000}
CATS = ["عيش بلدي", "فينو", "شامي", "بقالة", "سجاير"]


def main(demo: bool):
    Base.metadata.create_all(engine)
    if engine.dialect.name == "postgresql":
        with engine.begin() as c:
            c.execute(text((Path(__file__).parent / "pg_guards.sql").read_text(encoding="utf-8")))
    with SessionLocal() as db:
        have = {a.code for a in db.scalars(select(Account))}
        for code, name, t in ACCOUNTS:
            if code not in have:
                db.add(Account(code=code, name=name, type=t))
        for i, n in enumerate(CATS):
            if not db.scalar(select(Category.id).where(Category.name == n)):
                db.add(Category(name=n, sort=i))
        for n, v in FIXED.items():
            if not db.get(FixedCost, n):
                db.add(FixedCost(name=n, monthly_c=v))
        if not db.scalar(select(User.id).where(User.username == settings.admin_username)):
            if len(settings.admin_password) < 8:
                sys.exit("ضع ADMIN_PASSWORD (8 حروف على الأقل) في .env")
            db.add(User(username=settings.admin_username, name=settings.org_admin_label, role="admin",
                        pass_hash=hash_password(settings.admin_password)))
        db.commit()
        if demo:
            seed_demo(db)
            db.commit()
    print("تمام: الجداول والبيانات الأساسية جاهزة" + (" + بيانات تجريبية" if demo else ""))


def seed_demo(db):
    cats = {c.name: c.id for c in db.scalars(select(Category))}
    if db.scalar(select(Product.id)):
        return
    P = [("عيش بلدي طبق", "عيش بلدي", "tray", None, 2500, 4000, True), ("فينو سادة", "فينو", "bag", 5, None, 1000, True),
         ("شامي كبير", "شامي", "bag", 6, None, 1500, True), ("سكر كيلو", "بقالة", "piece", None, None, 3200, False), ("كليوباترا", "سجاير", "piece", None, None, 7000, False)]
    for i, (n, c, t, pcs, w, price, per) in enumerate(P, 1):
        db.add(Product(name=n, category_id=cats[c], unit_type=t, pieces=pcs, weight_g=w, price_c=price, cost_c=round(price * .88),
                       barcode=ean13(i), perishable=per, min_stock=20, voice_keys=[n]))
    for username, name, role in [("rep1", "أحمد", "rep"), ("rep2", "محمود", "rep"), ("sales1", "مدير المبيعات", "sales"), ("buy1", "مسؤول المشتريات", "buy"), ("acc1", "المحاسب", "acc"), ("driver1", "سواق تجريبي", "driver")]:
        db.add(User(username=username, name=name, role=role, pass_hash=hash_password("Demo1234")))
    db.flush()
    # كل مندوب ليه منطقته (مندوب واحد لكل منطقة) وأصنافها بأسعار بيع المنطقة
    prods = db.scalars(select(Product)).all()
    for username in ("rep1", "rep2"):
        rep = db.scalar(select(User).where(User.username == username))
        reg = Region(name=f"منطقة {rep.name}", rep_id=rep.id)
        db.add(reg)
        db.flush()
        for pr in prods:
            db.add(RegionProduct(region_id=reg.id, product_id=pr.id, price_c=pr.price_c))
    r1 = db.scalar(select(User.id).where(User.username == "rep1"))
    for n, lat, lng in [("بقالة السلام", 30.0444, 31.2357), ("كافيتيريا الجامعة", 30.0461, 31.2402)]:
        db.add(Customer(name=n, icon="🏪", rep_id=r1, lat=lat, lng=lng, status="active"))
    db.add(Supplier(name="مخبز بدر"))


if __name__ == "__main__":
    main("--demo" in sys.argv)
