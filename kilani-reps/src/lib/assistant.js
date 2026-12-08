// مساعد المندوب الصوتي: بيفهم كلام عشوائي بالمصري (قواعد عربية، من غير إنترنت ولا مفاتيح ولا فلوس) وبيرد.
import { norm, parseVoice } from './voice.js'
import { sayMoney } from './icons.js'

const has = (T, words) => words.some((w) => T.includes(w))
const hasPart = (t, words) => words.some((w) => t.includes(w))
const nm = (c) => c.name

export const EXAMPLES = ['فاتورة لمحل الأمل عيش بلدي خمسين ولبن عشرة', 'فاضل كام عيش بلدي؟', 'المفروض في جيبي كام؟', 'محل الأمل عليه كام؟', 'إيه اللي خلص؟', 'وصلني محل الأمل']

// ctx: { products, customers, stock, today, held }  → { reply, action?, held? }
export function understand(text, ctx) {
  const t = norm(text), T = t.split(' ')
  const { products, customers, stock, today } = ctx
  const pv = parseVoice(text, { products, customers })
  const cust = pv.customer_id ? customers.find((c) => c.id === pv.customer_id) : null
  const pids = [...new Set([...Object.keys(pv.items), ...Object.keys(pv.gifts), ...Object.keys(pv.rets)])].map(Number)
  const prod = pids.length ? products.find((p) => p.id === pids[0]) : null
  const hasItems = Object.keys(pv.items).length + Object.keys(pv.gifts).length + Object.keys(pv.rets).length > 0

  // رد على سؤال «الفاتورة لمين؟»
  if (ctx.held && cust && !hasItems) return invoiceFrom(ctx.held, cust, products)

  // مساعدة
  if (hasPart(t, ['ساعدني', 'تعمل ايه', 'اعمل ايه', 'بتعمل ايه', 'مساعده', 'هلب'])) return { reply: 'اطلب مني فاتورة، زي: «فاتورة لمحل الأمل عيش بلدي خمسين ولبن عشرة». أو اسألني: فاضل كام من صنف، المفروض في جيبي كام، المحل ده عليه كام، إيه اللي خلص، أو قول «وصلني» واسم المحل.' }

  // تنقّل
  if (hasPart(t, ['وصلني', 'روحني', 'ودني', 'طريق', 'اتجاه'])) {
    if (!cust) return { reply: 'وصّلك لأنهي محل؟ قول اسمه.' }
    if (cust.lat == null) return { reply: `«${nm(cust)}» ملوش موقع متسجّل.` }
    return { reply: `تمام، بفتحلك الخريطة لـ«${nm(cust)}».`, action: { type: 'navigate', customer: cust } }
  }
  if (hasPart(t, ['قفل اليوم', 'قفل يومي', 'اقفل اليوم', 'تقفيل', 'اقفل يومي'])) return { reply: 'تمام، فتحتلك شاشة قفل اليوم.', action: { type: 'tab', tab: 'close' } }
  if (hasPart(t, ['فواتيري', 'فواتيرك', 'فواتير النهارده', 'فواتير اليوم']) && !hasItems) return { reply: 'دي فواتيرك.', action: { type: 'tab', tab: 'invoices' } }

  // أسئلة
  if (hasPart(t, ['جيبي', 'جيبى', 'فلوسي', 'معايا كام', 'المفروض معايا', 'الكاش', 'عهدتي', 'محصل كام', 'حصلت كام'])) return { reply: `المفروض في جيبك النهارده ${sayMoney(today.cash_c)}.` }
  if (hasPart(t, ['بعت كام', 'مبيعاتي', 'مبيعات النهارده', 'مبيعات اليوم', 'كام فاتوره', 'عملت كام', 'بعت النهارده'])) return { reply: today.count ? `النهارده عملت ${today.count} فاتورة بإجمالي ${sayMoney(today.sold_c)}.` : 'لسه ما عملتش فواتير النهارده.' }
  if (hasPart(t, ['خلص', 'خالص', 'مخلص', 'نفد', 'نفذ', 'ناقص'])) {
    const out = products.filter((p) => (stock[p.id] ?? 0) <= 0)
    return { reply: out.length ? `الأصناف اللي خلصت من العربية: ${out.slice(0, 6).map((p) => p.name).join('، ')}${out.length > 6 ? ' وغيرهم' : ''}.` : 'مفيش حاجة خلصت، كل الأصناف لسه فيها رصيد.' }
  }
  if (hasPart(t, ['فاضل', 'رصيد', 'عندي كام', 'معايا من', 'متاح', 'كميه'])) {
    if (prod) return { reply: `فاضل ${stock[prod.id] ?? 0} من ${prod.name} في العربية.` }
    const tot = Object.values(stock).reduce((a, n) => a + Math.max(n, 0), 0)
    return { reply: `فاضل في العربية ${tot} قطعة. قولي اسم صنف وأقولك رصيده.` }
  }
  if (hasPart(t, ['اكتر دين', 'اكتر مديون', 'مين عليه', 'الديون', 'مديونيه'])) {
    const top = [...customers].filter((c) => c.debt_c > 0).sort((a, b) => b.debt_c - a.debt_c).slice(0, 3)
    return { reply: top.length ? 'أكتر ديون: ' + top.map((c) => `${nm(c)} ${sayMoney(c.debt_c)}`).join('، ') + '.' : 'مفيش ديون على عملاءك.' }
  }
  if (cust && !hasItems && hasPart(t, ['عليه', 'دين', 'حسابه', 'مديون', 'كام'])) return { reply: cust.debt_c > 0 ? `«${nm(cust)}» عليه ${sayMoney(cust.debt_c)}.` : cust.credit_c > 0 ? `«${nm(cust)}» ملوش دين، وليه رصيد ${sayMoney(cust.credit_c)}.` : `«${nm(cust)}» ملوش دين.` }

  // فاتورة
  if (hasItems) {
    if (!cust) return { reply: 'تمام، الفاتورة دي لأنهي محل؟ قول اسمه.', held: pv }
    return invoiceFrom(pv, cust, products)
  }
  if (cust && hasPart(t, ['افتح', 'فاتوره', 'فاتورة', 'اعمل'])) return { reply: `فتحتلك فاتورة «${nm(cust)}».`, action: { type: 'invoice', customer: cust, parsed: null } }

  return { reply: 'ماقدرتش أفهم. جرب تقول مثلاً: «فاتورة لمحل الأمل عيش بلدي خمسين»، أو «المفروض في جيبي كام؟»، أو اضغط «ساعدني».' }
}

function invoiceFrom(pv, cust, products) {
  const by = Object.fromEntries(products.map((p) => [p.id, p]))
  const mul = cust.price_mul ?? 1
  const parts = (o) => Object.entries(o).map(([id, q]) => `${by[id]?.name || ''} ${q}`)
  let total = 0
  Object.entries(pv.items).forEach(([id, q]) => { const p = by[id]; if (p) total += q * (pv.px[id] ?? Math.round(p.price_c * mul)) })
  Object.entries(pv.rets).forEach(([id, q]) => { const p = by[id]; if (p) total -= q * (pv.px[id] ?? Math.round(p.price_c * mul)) })
  let s = `فاتورة «${cust.name}»: ` + [parts(pv.items).join('، '), pv.gifts && Object.keys(pv.gifts).length ? 'هدية ' + parts(pv.gifts).join('، ') : '', Object.keys(pv.rets).length ? 'مرتجع ' + parts(pv.rets).join('، ') : ''].filter(Boolean).join(' — ')
  s += `. الإجمالي ${sayMoney(Math.max(total, 0))}.`
  if (pv.flags.length) s += ' انتبه: ' + pv.flags.join('، ') + '.'
  s += ' راجعها واضغط «خلّص الفاتورة» أو قول احفظ.'
  return { reply: s, action: { type: 'invoice', customer: cust, parsed: pv } }
}
