"""المساعد الذكي للمندوب: صوت→نص (Groq Whisper) ← ذكاء (Groq LLM + أدوات) ← نص→صوت (Edge TTS: شاب مصري).
الأمان: الأدوات بتقرا بس؛ أي كتابة (فاتورة/تحصيل) بتتحضّر وبترجع «pending» ومبتتنفذش إلا بعد ما المندوب يقول أيوه (POST /agent/exec)
وبنفس قواعد وصلاحيات endpoints العادية."""
import asyncio, base64, json, re, difflib, uuid
import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from ..config import settings
from ..db import get_db
from ..models import Customer, Invoice, InvoiceLine, Product, User
from ..schemas import CollectionIn, InvoiceIn
from ..security import current_user, require
from ..services import catalog, invoices as inv_svc, stock, audit, closing
from ..services.invoice_calc import Line, compute_invoice
from ..util import today_cairo, CAIRO
from datetime import datetime
from . import trade

router = APIRouter(prefix="/agent", tags=["agent"])
GROQ = "https://api.groq.com/openai/v1"

_AR = str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ى": "ي", "ة": "ه", "ؤ": "و", "ئ": "ي", "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9"})


def norm(s) -> str:
    s = re.sub(r"[ً-ْـ]", "", str(s or "")).translate(_AR).lower()
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", s)).strip()


def money(c) -> str:
    a = int(round(abs(c or 0))); j, q = divmod(a, 100)
    return f"{j} جنيه" + (f" و{q} قرش" if q else "")


def pick(name, items, key):
    """بحث تقريبي بالاسم: (العنصر | None, [أسماء بديلة لو غامض])."""
    q = norm(name)
    if not q:
        return None, []
    sc = []
    for it in items:
        k = norm(key(it))
        if k == q: s = 1.0
        elif q in k or k in q: s = 0.9 if len(q) >= 3 else 0.5
        else:
            qs, ks = set(q.split()), set(k.split())
            s = max(difflib.SequenceMatcher(None, q, k).ratio(), 0.85 * len(qs & ks) / max(len(qs), 1) if qs & ks else 0)
        sc.append((s, it))
    sc.sort(key=lambda x: -x[0])
    if not sc or sc[0][0] < 0.6:
        return None, []
    top = sc[0][0]
    close = [it for s, it in sc if s >= top - 0.06][:4]
    if len(close) > 1 and top < 1.0:
        return None, [key(i) for i in close]
    return sc[0][1], []


class Ctx:
    """بيانات المندوب بتتحمّل مرة واحدة في الطلب."""
    def __init__(self, db: Session, u: User):
        self.db, self.u = db, u
        reg = catalog.region_of_rep(db, u.id)
        self.prices = catalog.region_prices(db, reg.id) if reg else {}
        self.products = [p for p in db.scalars(select(Product).where(Product.active.is_(True))).all() if p.id in self.prices and p.visible_reps]
        self.customers = db.scalars(select(Customer).where(Customer.status != "rejected", Customer.rep_id.in_(catalog.rep_scope_ids(db, u)))).all()
        self.stock = stock.balances(db, stock.loc_rep(u.id))
        self.pending = None
        self.action = None

    def cust(self, name):
        c, alts = pick(name, self.customers, lambda c: c.name)
        return c, ({"error": "غامض", "options": alts} if alts else {"error": f"مفيش عميل اسمه «{name}» على خطك"})

    def prod(self, name):
        p, alts = pick(name, self.products, lambda p: p.name)
        return p, ({"error": "غامض", "options": alts} if alts else {"error": f"مفيش صنف اسمه «{name}»"})


# ---------------- الأدوات ----------------
def t_customer_info(x: Ctx, a):
    c, e = x.cust(a.get("customer"))
    if not c: return e
    last = x.db.scalar(select(Invoice).where(Invoice.customer_id == c.id, Invoice.rep_id == x.u.id).order_by(Invoice.id.desc()).limit(1))
    return {"name": c.name, "debt": money(c.debt_c), "debt_c": c.debt_c, "credit": money(c.credit_c),
            "last_invoice": (f"{last.day} بإجمالي {money(last.due_c)}" if last else "مفيش فواتير قبل كده")}


def t_product_info(x: Ctx, a):
    p, e = x.prod(a.get("product"))
    if not p: return e
    price = x.prices[p.id]
    if a.get("customer"):
        c, _ = x.cust(a["customer"])
        if c: price = round(price * float(c.price_mul))
    return {"name": p.name, "price": money(price), "in_car": int(x.stock.get(p.id, 0))}


def t_stock_report(x: Ctx, a):
    out = [p.name for p in x.products if x.stock.get(p.id, 0) <= 0]
    low = [f"{p.name} ({x.stock.get(p.id)})" for p in x.products if 0 < x.stock.get(p.id, 0) <= max(p.min_stock or 0, 3)]
    tot = sum(max(v, 0) for v in x.stock.values())
    return {"total_pieces": tot, "finished": out[:15], "almost_finished": low[:10]}


def t_today_summary(x: Ctx, a):
    day = today_cairo()
    rows = x.db.scalars(select(Invoice).where(Invoice.rep_id == x.u.id, Invoice.day == day, Invoice.kind == "sales")).all()
    pv = closing.preview(x.db, x.u.id, day)
    return {"invoices": len(rows), "sold": money(sum(i.due_c for i in rows)), "cash_in_pocket": money(pv["cash_expected_c"]), "day_closed": pv["already_closed"]}


def t_top_debtors(x: Ctx, a):
    top = sorted([c for c in x.customers if c.debt_c > 0], key=lambda c: -c.debt_c)[: int(a.get("limit") or 5)]
    return {"debtors": [{"name": c.name, "debt": money(c.debt_c)} for c in top], "count_with_debt": len([c for c in x.customers if c.debt_c > 0])}


def t_last_invoices(x: Ctx, a):
    c, e = x.cust(a.get("customer"))
    if not c: return e
    rows = x.db.scalars(select(Invoice).where(Invoice.customer_id == c.id, Invoice.rep_id == x.u.id).order_by(Invoice.id.desc()).limit(int(a.get("limit") or 3))).all()
    return {"customer": c.name, "invoices": [{"date": str(i.day), "total": money(i.due_c), "paid": money(i.paid_c)} for i in rows]}


def t_prepare_invoice(x: Ctx, a):
    c, e = x.cust(a.get("customer"))
    if not c: return e
    kinds = {"sale", "gift", "return_deduct", "return_replace"}
    lines, desc, errs = [], [], []
    for l in a.get("lines") or []:
        p, pe = x.prod(l.get("product"))
        if not p: errs.append(pe); continue
        k = l.get("kind") if l.get("kind") in kinds else "sale"
        try: q = int(l.get("qty"))
        except Exception: errs.append({"error": f"كمية غير واضحة لـ{p.name}"}); continue
        if q <= 0: errs.append({"error": f"كمية غير صحيحة لـ{p.name}"}); continue
        price = round(x.prices[p.id] * float(c.price_mul))
        lines.append((p, k, q, price))
        desc.append({"product": p.name, "qty": q, "kind": k, "price": money(price)})
    if errs: return errs[0]
    if not lines: return {"error": "مفيش أصناف في الفاتورة"}
    need = {}
    for p, k, q, _ in lines:
        if k in ("sale", "gift", "return_replace"): need[p.id] = need.get(p.id, 0) + q
    short = [f"{p.name} (معاك {int(x.stock.get(p.id, 0))})" for p in x.products if need.get(p.id, 0) > x.stock.get(p.id, 0)]
    if short: return {"error": "الرصيد في العربية مش كفاية: " + "، ".join(short)}
    paid = a.get("paid", "all")
    pm = "cash"
    paid_c = None
    if paid == "none": pm, paid_c = "credit", None
    elif paid not in ("all", None, ""):
        try: paid_c = int(round(float(paid) * 100))
        except Exception: paid_c = None
    try:
        r = compute_invoice([Line(k, q, pr, p.cost_c or 0) for p, k, q, pr in lines], customer_credit_c=c.credit_c, previous_debt_c=c.debt_c, paid_c=paid_c, pay_method=pm)
    except ValueError as ex:
        return {"error": str(ex)}
    body = {"customer_id": c.id, "kind": "sales", "pay_method": pm, "paid_c": r.paid_c, "client_uuid": uuid.uuid4().hex[:32],
            "lines": [{"product_id": p.id, "kind": k, "qty": q} for p, k, q, _ in lines]}
    x.pending = {"kind": "invoice", "payload": body, "customer": c.name}
    return {"ok": True, "needs_confirmation": True, "customer": c.name, "lines": desc, "new_invoice_total": money(r.due_c), "previous_debt": money(r.previous_debt_c),
            "grand_total": money(r.total_due_c), "will_pay_now": money(r.paid_c), "remaining_debt_after": money(r.carry_over_c)}


def t_prepare_collection(x: Ctx, a):
    c, e = x.cust(a.get("customer"))
    if not c: return e
    try: amt = int(round(float(a.get("amount_egp")) * 100))
    except Exception: return {"error": "المبلغ مش واضح"}
    if amt <= 0: return {"error": "المبلغ لازم يكون أكبر من صفر"}
    if amt > c.debt_c: return {"error": f"«{c.name}» عليه {money(c.debt_c)} بس، والمبلغ أكبر من كده"}
    x.pending = {"kind": "collection", "payload": {"customer_id": c.id, "amount_c": amt}, "customer": c.name}
    return {"ok": True, "needs_confirmation": True, "customer": c.name, "amount": money(amt), "debt_after": money(c.debt_c - amt)}


def t_open_screen(x: Ctx, a):
    s = a.get("screen")
    ok = {"customers": "العملاء", "invoices": "فواتيري", "chat": "الشات", "receipts": "الاستلامات", "close": "قفل اليوم", "settings": "الإعدادات"}
    if s not in ok: return {"error": "شاشة غير معروفة", "available": list(ok)}
    x.action = {"type": "tab", "tab": s}
    return {"ok": True, "opened": ok[s]}


def t_navigate(x: Ctx, a):
    c, e = x.cust(a.get("customer"))
    if not c: return e
    if c.lat is None: return {"error": f"«{c.name}» ملوش موقع متسجّل"}
    x.action = {"type": "navigate", "lat": c.lat, "lng": c.lng, "name": c.name}
    return {"ok": True, "opening_map_for": c.name}


def t_open_invoice(x: Ctx, a):
    c, e = x.cust(a.get("customer"))
    if not c: return e
    x.action = {"type": "invoice", "customer_id": c.id}
    return {"ok": True, "opened_invoice_screen_for": c.name}


def t_print_invoice(x: Ctx, a):
    q = select(Invoice).where(Invoice.rep_id == x.u.id).order_by(Invoice.id.desc()).limit(1)
    name = None
    if a.get("customer"):
        c, e = x.cust(a["customer"])
        if not c: return e
        q = select(Invoice).where(Invoice.rep_id == x.u.id, Invoice.customer_id == c.id).order_by(Invoice.id.desc()).limit(1)
        name = c.name
    inv = x.db.scalar(q)
    if not inv: return {"error": "مفيش فاتورة أطبعها"}
    x.action = {"type": "receipt", "invoice_id": inv.id}
    return {"ok": True, "opening_receipt": inv.no, "customer": name or x.db.get(Customer, inv.customer_id).name}


def t_repeat_last(x: Ctx, a):
    c, e = x.cust(a.get("customer"))
    if not c: return e
    last = x.db.scalar(select(Invoice).where(Invoice.customer_id == c.id, Invoice.rep_id == x.u.id, Invoice.kind == "sales").order_by(Invoice.id.desc()).limit(1))
    if not last: return {"error": f"مفيش فاتورة قديمة لـ«{c.name}»"}
    rows = x.db.execute(select(InvoiceLine, Product.name).join(Product, Product.id == InvoiceLine.product_id).where(InvoiceLine.invoice_id == last.id, InvoiceLine.kind == "sale")).all()
    if not rows: return {"error": "الفاتورة القديمة مفيهاش أصناف بيع"}
    return t_prepare_invoice(x, {"customer": c.name, "paid": a.get("paid", "all"), "lines": [{"product": n, "qty": l.qty, "kind": "sale"} for l, n in rows]})


def t_sales_by_product(x: Ctx, a):
    rows = x.db.execute(select(Product.name, func.sum(InvoiceLine.qty)).join(InvoiceLine, InvoiceLine.product_id == Product.id).join(Invoice, Invoice.id == InvoiceLine.invoice_id)
                        .where(Invoice.rep_id == x.u.id, Invoice.day == today_cairo(), InvoiceLine.kind == "sale").group_by(Product.name).order_by(func.sum(InvoiceLine.qty).desc()).limit(10)).all()
    return {"sold_today": [{"product": n, "qty": int(q)} for n, q in rows]}


TOOLS = {"customer_info": t_customer_info, "product_info": t_product_info, "stock_report": t_stock_report, "today_summary": t_today_summary,
         "top_debtors": t_top_debtors, "last_invoices": t_last_invoices, "prepare_invoice": t_prepare_invoice, "prepare_collection": t_prepare_collection,
         "print_invoice": t_print_invoice, "repeat_last_invoice": t_repeat_last, "sales_by_product": t_sales_by_product, "open_screen": t_open_screen, "navigate_to_customer": t_navigate, "open_invoice_screen": t_open_invoice}


def _f(name, desc, props=None, req=None):
    params = {"type": "object", "properties": props or {}}
    if req:
        params["required"] = req
    return {"type": "function", "function": {"name": name, "description": desc, "parameters": params}}


S = {"type": "string"}
SCHEMA = [
    _f("customer_info", "دين ورصيد وآخر فاتورة لعميل", {"customer": S}, ["customer"]),
    _f("product_info", "سعر صنف ورصيده في عربية المندوب (اختياري: سعره لعميل معيّن)", {"product": S, "customer": S}, ["product"]),
    _f("stock_report", "اللي خلص واللي قرب يخلص وإجمالي القطع في العربية"),
    _f("today_summary", "ملخص النهارده: عدد الفواتير، المبيعات، الكاش اللي المفروض في جيب المندوب، هل اليوم اتقفل"),
    _f("top_debtors", "أكتر العملاء ديناً", {"limit": {"type": "integer"}}),
    _f("last_invoices", "آخر فواتير عميل", {"customer": S, "limit": {"type": "integer"}}, ["customer"]),
    _f("prepare_invoice", "يجهّز فاتورة (مش بيسجّلها). kind: sale=بيع، gift=هدية، return_deduct=مرتجع يتخصم، return_replace=مرتجع يتبدّل. paid: all=دفع كله كاش، none=آجل، أو رقم بالجنيه",
       {"customer": S, "lines": {"type": "array", "items": {"type": "object", "properties": {"product": S, "qty": {"type": "integer"}, "kind": {"type": "string", "enum": ["sale", "gift", "return_deduct", "return_replace"]}}, "required": ["product", "qty"]}},
        "paid": {"type": "string"}}, ["customer", "lines"]),
    _f("prepare_collection", "يجهّز تحصيل دين من عميل (مش بيسجّله)", {"customer": S, "amount_egp": {"type": "number"}}, ["customer", "amount_egp"]),
    _f("print_invoice", "يفتح شاشة طباعة آخر فاتورة (أو آخر فاتورة لعميل)", {"customer": S}),
    _f("repeat_last_invoice", "يجهّز فاتورة زي آخر فاتورة للعميل (مش بيسجّلها)", {"customer": S, "paid": {"type": "string"}}, ["customer"]),
    _f("sales_by_product", "اللي اتباع النهارده لكل صنف"),
    _f("open_screen", "يفتح شاشة في التطبيق", {"screen": {"type": "string", "enum": ["customers", "invoices", "chat", "receipts", "close", "settings"]}}, ["screen"]),
    _f("navigate_to_customer", "يفتح الخريطة للوصول لمحل", {"customer": S}, ["customer"]),
    _f("open_invoice_screen", "يفتح شاشة فاتورة فاضية لعميل علشان المندوب يكمّلها بإيده", {"customer": S}, ["customer"]),
]

SYSTEM = """أنت «سند»، شاب مصري ابن بلد وشاطر، بتشتغل مساعد صوتي لمندوب مبيعات في شركة الكيلاني للتوريدات (عيش وحلويات، بقالة، سجاير). المندوب اسمه {name}. النهارده {today} والساعة {hour}.
المندوب بيتكلم بسرعة وعشوائي وساعات مبيعرفش يقرا ولا يكتب، وانت بتكلمه كأنك صاحبه: باللهجة المصرية العامية الدافية، وبتفهم أي كلام منه.
قواعد الرد (هيتقرا بصوت عالي وهو سواق ومستعجل): جملة واحدة قصيرة جداً (٤ لـ١٠ كلمات) وبعدين سؤالك لو لازم. اتكلم بالعامية المصرية البسيطة المنطوقة (مش فصحى) وبكلمات سهلة، بدون أي رموز أو قوايم أو markdown أو إيموجي. قول الفلوس بالجنيه (مثلاً: ٣٥٠ جنيه).
ممنوع تخترع أي سعر أو رصيد أو كمية أو اسم: كل رقم لازم يجي من نتيجة أداة. لو الأداة رجّعت خطأ قوله بالبساطة دي. لو الاسم غامض اسأله «تقصد مين فيهم؟» واذكر الاختيارات.
الفاتورة: استنتج العميل والأصناف والكميات من كلامه وناد prepare_invoice. (هدية/بونص/ببلاش = gift، مرتجع/رجّع = return_deduct، بدّل/استبدال = return_replace، آجل/مدفعش/لسه = paid none، كاش/دفع كله أو من غير ذكر = all، لو ذكر مبلغ ادفع المبلغ). بعد ما ترجع النتيجة اقرا باختصار: العميل والأصناف والإجمالي، واسأل «أسجّلها؟». ماتقولش إنك سجّلت: التسجيل بيحصل بس لما يقول أيوه والنظام هو اللي بينفّذ.
التحصيل: prepare_collection ثم اسأل «أسجّله؟».
طباعة الفاتورة: print_invoice. «زي آخر مرة»: repeat_last_invoice. مفيش عندك أدوات لتعديل أو حذف فواتير أو قفل اليوم: لو طلب حاجة زي كده وجّهه للشاشة المناسبة بـopen_screen. لو سأل حاجة عامة أو بيهزر، رد عليه بسرعة وبخفة دم وارجع للشغل.
لو مش فاهم كلامه اسأله سؤال قصير واحد."""


def _why(r) -> str:
    try:
        m = r.json().get("error", {}).get("message", "")
    except Exception:
        m = r.text
    return f"AI {r.status_code}: {str(m)[:160]}"


def groq_chat(messages, tools=True):
    if not settings.groq_api_key:
        raise HTTPException(503, "المساعد الذكي مش متفعّل (GROQ_API_KEY مش متضاف)")
    last = None
    for model in dict.fromkeys([settings.groq_model, "openai/gpt-oss-120b", "llama-3.1-8b-instant"]):
        body = {"model": model, "messages": messages, "temperature": 0.3, "max_tokens": 600}
        if "gpt-oss" in model:
            body["reasoning_effort"] = "low"
        if tools:
            body.update(tools=SCHEMA, tool_choice="auto")
        try:
            r = httpx.post(f"{GROQ}/chat/completions", headers={"Authorization": f"Bearer {settings.groq_api_key}"}, json=body, timeout=25)
        except httpx.HTTPError:
            raise HTTPException(503, "مفيش اتصال بالذكاء الاصطناعي")
        if r.status_code == 429:
            raise HTTPException(503, "الذكاء الاصطناعي مشغول دلوقتي، جرّب كمان شوية")
        if r.status_code == 200 or r.status_code in (401, 403):
            return r
        last = r
        if r.status_code not in (400, 404):
            break
    return last


def clean(s: str) -> str:
    s = re.sub(r"[*#_`>\[\]]", "", s or "")
    s = re.sub(r"[\U0001F000-\U0001FFFF☀-➿️]", "", s)
    return re.sub(r"\s+", " ", s).strip()


class AskIn(BaseModel):
    text: str = Field(min_length=1, max_length=600)
    history: list[dict] = []


def think(db: Session, u: User, text: str, history: list) -> dict:
    x = Ctx(db, u)
    now = datetime.now(CAIRO)
    msgs = [{"role": "system", "content": SYSTEM.format(name=u.name, today=str(now.date()), hour=now.strftime("%H:%M"))}]
    for h in (history or [])[-8:]:
        if h.get("role") in ("user", "assistant") and isinstance(h.get("content"), str):
            msgs.append({"role": h["role"], "content": h["content"][:500]})
    msgs.append({"role": "user", "content": text})
    reply = ""
    for _ in range(5):
        r = groq_chat(msgs)
        if r.status_code != 200:
            raise HTTPException(503, _why(r))
        m = r.json()["choices"][0]["message"]
        calls = m.get("tool_calls")
        if not calls:
            reply = clean(m.get("content") or "")
            break
        msgs.append({"role": "assistant", "content": m.get("content") or "", "tool_calls": calls})
        for tc in calls:
            fn = TOOLS.get(tc["function"]["name"])
            try:
                res = fn(x, json.loads(tc["function"].get("arguments") or "{}")) if fn else {"error": "أداة غير موجودة"}
            except HTTPException as e:
                res = {"error": str(e.detail)}
            except Exception:
                res = {"error": "حصل خطأ في الأداة"}
            msgs.append({"role": "tool", "tool_call_id": tc["id"], "content": json.dumps(res, ensure_ascii=False)})
    return {"reply": reply or "معلش، مفهمتش. قولها تاني؟", "pending": x.pending, "action": x.action}


async def tts_b64(text: str):
    """صوت شاب مصري (Edge TTS). بيحاول مرتين. بيرجّع (base64 | None, سبب الفشل)."""
    err = ""
    for _ in range(2):
        try:
            import edge_tts
            async def run():
                buf = bytearray()
                async for ch in edge_tts.Communicate(clean(text), settings.tts_voice, rate="+0%").stream():
                    if ch["type"] == "audio":
                        buf.extend(ch["data"])
                return bytes(buf)
            audio = await asyncio.wait_for(run(), 12)
            if audio:
                return base64.b64encode(audio).decode(), ""
            err = "empty"
        except Exception as e:
            err = f"{type(e).__name__}: {str(e)[:80]}"
    return None, err


@router.get("/warm")
async def warm():
    """بنسخّن السيرفر أول ما المندوب يفتح المساعد (عشان أول رد ميتأخرش)."""
    try:
        import edge_tts  # noqa: F401
    except Exception:
        pass
    return {"ok": True}


@router.post("/talk")
async def talk(d: AskIn, db: Session = Depends(get_db), u: User = Depends(require("rep"))):
    """نص ← ذكاء ← صوت في طلب واحد (أسرع)."""
    out = await run_in_threadpool(think, db, u, d.text, d.history)
    out["audio"], out["tts_err"] = await tts_b64(out["reply"])
    return out


@router.post("/voice")
async def voice(request: Request, db: Session = Depends(get_db), u: User = Depends(require("rep"))):
    """صوت ← نص ← ذكاء ← صوت في طلب واحد: أسرع طريقة. الهيستوري بتتبعت في هيدر X-History (JSON)."""
    if not settings.groq_api_key:
        raise HTTPException(503, "المساعد الذكي مش متفعّل (GROQ_API_KEY مش متضاف)")
    data = await request.body()
    if len(data) < 800 or len(data) > 3_500_000:
        raise HTTPException(422, "الصوت قصير أو كبير زيادة")
    ct = (request.headers.get("content-type") or "audio/webm").split(";")[0]
    ext = "mp4" if ("mp4" in ct or "aac" in ct) else "ogg" if "ogg" in ct else "wav" if "wav" in ct else "webm"
    try:
        history = json.loads(base64.b64decode(request.headers.get("x-history", "")).decode()) if request.headers.get("x-history") else []
    except Exception:
        history = []
    x = Ctx(db, u)
    hint = ("فاتورة، تحصيل، مرتجع، هدية. " + "، ".join([p.name for p in x.products][:40] + [c.name for c in x.customers][:40]))[:380]
    try:
        async with httpx.AsyncClient(timeout=20) as cl:
            r = await cl.post(f"{GROQ}/audio/transcriptions", headers={"Authorization": f"Bearer {settings.groq_api_key}"},
                              data={"model": settings.groq_stt_model, "language": "ar", "response_format": "json", "temperature": "0", "prompt": hint},
                              files={"file": (f"a.{ext}", data, ct)})
    except httpx.HTTPError:
        raise HTTPException(503, "مفيش اتصال بخدمة الصوت")
    if r.status_code == 429:
        raise HTTPException(503, "خدمة الصوت مشغولة، جرّب كمان شوية")
    if r.status_code != 200:
        raise HTTPException(503, "خدمة الصوت " + _why(r))
    heard = (r.json().get("text") or "").strip()
    if not heard:
        out = {"reply": "مسمعتكش كويس، قولها تاني.", "pending": None, "action": None, "retry": True}
    else:
        out = await run_in_threadpool(think, db, u, heard, history)
    out["heard"] = heard
    out["audio"], out["tts_err"] = await tts_b64(out["reply"])
    return out


class ExecIn(BaseModel):
    kind: str
    payload: dict


@router.post("/exec")
async def execute(d: ExecIn, db: Session = Depends(get_db), u: User = Depends(require("rep"))):
    """التنفيذ الفعلي بعد تأكيد المندوب. نفس تحققات الـendpoints العادية، وفي savepoint عشان الفشل ميسيبش نص عملية."""
    res = await run_in_threadpool(_exec, db, u, d)
    res["audio"], res["tts_err"] = await tts_b64(res["reply"])
    return res


def _exec(db: Session, u: User, d: ExecIn) -> dict:
    sp = db.begin_nested()
    try:
        if d.kind == "invoice":
            inv, dup = inv_svc.create_or_edit(db, u, InvoiceIn(**d.payload))
            sp.commit()
            audit.log(db, u, "agent.exec", "invoice", inv.id, kind="invoice")
            c = db.get(Customer, inv.customer_id)
            return {"ok": True, "invoice_id": inv.id, "reply": f"تمام، سجّلت فاتورة {c.name}. الإجمالي {money(inv.due_c + inv.previous_debt_c)}، ودفع {money(inv.paid_c)}" + (f"، وفاضل عليه {money(inv.carry_over_c)}." if inv.carry_over_c else ".")}
        if d.kind == "collection":
            res = trade.collect(CollectionIn(**d.payload), db, u)
            sp.commit()
            audit.log(db, u, "agent.exec", "customer", d.payload.get("customer_id"), kind="collection")
            return {"ok": True, "reply": f"تمام، حصّلت المبلغ. فاضل على العميل {money(res['debt_c'])}." if res["debt_c"] else "تمام، حصّلت المبلغ وخلّص ديون العميل."}
    except HTTPException as e:
        sp.rollback()
        return {"ok": False, "reply": f"معلش ماينفعش: {e.detail}"}
    except Exception:
        sp.rollback()
        return {"ok": False, "reply": "معلش حصل خطأ ومتسجّلش حاجة."}
    sp.rollback()
    return {"ok": False, "reply": "عملية غير معروفة."}
