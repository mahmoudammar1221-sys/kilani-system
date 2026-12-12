// محلل الصوت العربي المصري (منقول من الديمو وتم اختباره). بياخد المنتجات والعملاء كمدخلات.
// product.keys = كلمات بديلة للصنف. بنولّدها من الاسم لو مش موجودة.
export const norm = (s) => String(s).replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
  .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[،,.؟!?]/g, ' ').replace(/\s+/g, ' ').trim()
const NW = {}
;[['واحد',1],['واحده',1],['اتنين',2],['اثنين',2],['تنين',2],['اتنان',2],['تلاته',3],['ثلاثه',3],['تلات',3],['اربعه',4],['اربع',4],['خمسه',5],['خمس',5],['سته',6],['ست',6],['سبعه',7],['سبع',7],['تمانيه',8],['ثمانيه',8],['تمن',8],['تسعه',9],['تسع',9],['عشره',10],['عشر',10],['حداشر',11],['احداشر',11],['اتناشر',12],['اطناشر',12],['تلتاشر',13],['تلاتاشر',13],['اربعتاشر',14],['خمستاشر',15],['ستاشر',16],['سبعتاشر',17],['تمنتاشر',18],['تسعتاشر',19],['عشرين',20],['تلاتين',30],['ثلاثين',30],['اربعين',40],['خمسين',50],['ستين',60],['سبعين',70],['تمانين',80],['ثمانين',80],['تسعين',90],['ميه',100],['مايه',100],['مائه',100],['ميتين',200],['مئتين',200],['تلتميه',300],['تلاتميه',300],['ربعميه',400],['خمسميه',500],['ستميه',600],['سبعميه',700],['تمنميه',800],['تسعميه',900],['دسته',12]]
  .forEach(([k, v]) => (NW[norm(k)] = v))
const THOU = { الف: 1000, الفين: 2000, تلاتلاف: 3000, اربعتلاف: 4000, خمستلاف: 5000 }
const MODE_G = ['هديه','هدايا','بونص','مجانا','ببلاش','اهداء','هديتين'], MODE_R = ['مرتجع','مرتجعات','رجع','رجعلي','رجعوا','رجعنا','مرجع','ارجاع'], MODE_S = ['هات','عايز','عاوز','طلب','طلبوا','اشتري','اشترى','بيع','سلمت','بعت']
const PRICEW = ['بسعر','سعر','السعر','سعره','ب','ل','الي','بقي','بقا','بقى'], UNITW = ['كيس','طبق','علبه','كرتونه','كيلو','رغيف','عدد','قطعه','قطعة','حته'], MONEYW = ['جنيه','جنيها','ج','جنية']
const GEN = ['بقاله','ماركت','سوبر','مطعم','كافيتيريا','كافيه','محل','مدرسه','مصنع','هايبر','العم']

const MODES = new Set([...MODE_G, ...MODE_R, ...MODE_S, 'كاش', 'نقدي', 'اجل', 'دفع'])
export const keysOf = (p) => p.keys || [norm(p.name)]

export function parseVoice(text, { products, customers = [] }) {
  const heads = new Set()
  products.forEach((p) => keysOf(p).forEach((k) => heads.add(norm(k).split(' ')[0])))
  const T = []
  norm(text).split(' ').filter(Boolean).forEach((t) => {
    const r = t.slice(1)
    if (t.length > 2 && t[0] === 'و' && (NW[r] !== undefined || THOU[r] !== undefined || heads.has(r) || MODES.has(r) || heads.has(r.replace(/^ال/, '')))) T.push('و', r)
    else if (t.length > 1 && t[0] === 'ب' && /^\d+$/.test(r)) T.push('ب', r)
    else T.push(t)
  })
  const n = T.length, used = new Array(n).fill(false)
  const numAt = (i) => {
    let tot = 0, cur = 0, j = i, got = false, pv = null, dig = false
    const ok = (p, m) => p === null || (p >= 100 && m < 100) || (p < 10 && m >= 20 && m < 100) || (p >= 20 && p < 100 && m < 10) || (p >= 1000 && m < 1000)
    while (j < T.length && !dig) {
      let k = j, t = T[j]
      if (t === 'و' && got) { k = j + 1; t = T[k] }
      if (t === undefined) break
      if (/^\d+(\.\d+)?$/.test(t)) { if (got) break; cur = parseFloat(t); got = true; dig = true; j = k + 1; continue }
      if (NW[t] !== undefined) { if (got && !ok(pv, NW[t])) break; cur += NW[t]; pv = NW[t]; got = true; j = k + 1; continue }
      if (THOU[t] !== undefined) { if (t === 'الف' && cur > 0 && cur <= 10) { tot += cur * 1000; cur = 0 } else tot += THOU[t]; pv = 1000; got = true; j = k + 1; continue }
      break
    }
    return got ? { val: tot + cur, len: j - i } : null
  }
  const res = { customer_id: null, items: {}, gifts: {}, rets: {}, px: {}, pay: null, paid: null, flags: [], notes: [] }
  let best = null, bs = 0
  customers.forEach((c) => {
    const ks = norm(c.name).split(' ').filter((w) => w.length >= 3 && !GEN.includes(w))
    let s = 0
    ks.forEach((k) => { if (T.includes(k) || T.some((t) => t.length > 3 && t.replace(/^ال/, '') === k.replace(/^ال/, ''))) s++ })
    if (s > bs) { bs = s; best = c }
  })
  if (best) res.customer_id = best.id
  const mode = new Array(n).fill('s'); let m = 's'
  for (let i = 0; i < n; i++) {
    if (MODE_G.includes(T[i])) { m = 'g'; used[i] = true } else if (MODE_R.includes(T[i])) { m = 'r'; used[i] = true } else if (MODE_S.includes(T[i])) { m = 's'; used[i] = true }
    mode[i] = m
  }
  const mentions = []
  for (let i = 0; i < n;) {
    let hit = null
    for (const p of products) for (const k of keysOf(p)) {
      const kt = norm(k).split(' ')
      if (kt.length && kt.every((w, x) => T[i + x] !== undefined && (T[i + x] === w || T[i + x].replace(/^ال/, '') === w))) if (!hit || kt.length > hit.len) hit = { p, len: kt.length }
    }
    if (hit) { mentions.push({ p: hit.p, i, len: hit.len }); i += hit.len } else i++
  }
  mentions.forEach((mn) => {
    const e = mn.i + mn.len; let j = e
    const f = numAt(j)
    if (f && !used[j]) { mn.qf = { s: j, v: f.val, len: f.len }; j += f.len }
    while (j < n && UNITW.includes(T[j])) j++
    const s0 = j
    while (j < n && (PRICEW.includes(T[j]) || T[j] === 'سعر')) j++
    const pw = j > s0, pn = pw ? numAt(j) : null
    if (pn && !used[j]) { mn.price = pn.val; for (let x = s0; x < j + pn.len; x++) used[x] = true; if (MONEYW.includes(T[j + pn.len])) used[j + pn.len] = true }
    mn.corr = T.slice(Math.max(0, mn.i - 3), mn.i).some((t) => ['غير','غيري','صحح','عدل','عدلي','تعديل','تصحيح'].includes(t))
  })
  mentions.forEach((mn) => {
    let q = null
    for (let k = mn.i - 1; k >= Math.max(0, mn.i - 3); k--) {
      if (used[k] && !UNITW.includes(T[k])) continue
      if (UNITW.includes(T[k]) || T[k] === 'و') continue
      let s = k
      while (s > 0 && (NW[T[s - 1]] !== undefined || THOU[T[s - 1]] !== undefined || /^\d+$/.test(T[s - 1]) || (T[s - 1] === 'و' && s > 1 && (NW[T[s - 2]] !== undefined || /^\d+$/.test(T[s - 2]))))) s--
      const nn = numAt(s)
      if (nn && s + nn.len >= k + 1 && !used[s]) { q = nn.val; for (let x = s; x < s + nn.len; x++) used[x] = true; break }
      break
    }
    if (q == null && mn.qf && !used[mn.qf.s]) { q = mn.qf.v; for (let x = mn.qf.s; x < mn.qf.s + mn.qf.len; x++) used[x] = true }
    mn.q = q
  })
  mentions.forEach((mn) => {
    const md = mode[mn.i], id = mn.p.id, q = mn.q
    if (mn.price != null) res.px[id] = Math.round(mn.price * 100) // جنيه → قروش
    if (q == null && mn.price != null && mn.corr) return
    const tgt = md === 'g' ? res.gifts : md === 'r' ? res.rets : res.items
    if (q == null) { tgt[id] = (tgt[id] || 0) + 1; res.flags.push('الكمية مش واضحة في «' + mn.p.name + '» (حطيت 1)') } else tgt[id] = (tgt[id] || 0) + q
  })
  for (let i = 0; i < n; i++) {
    const t = T[i]
    if (['كاش','نقدي','نقدا','نقد'].includes(t)) { res.pay = 'cash'; used[i] = true }
    if (['اجل','اجلا','حساب','ديون','اجله'].includes(t)) { res.pay = 'credit'; used[i] = true }
    if (['دفع','دفعلي','دفعوا','ودفع'].includes(t)) { const nn = numAt(i + 1); if (nn) { res.paid = Math.round(nn.val * 100); for (let x = i; x <= i + nn.len; x++) used[x] = true } }
  }
  for (let i = 0; i < n; i++) if (!used[i]) { const nn = numAt(i); if (nn) { res.flags.push('الرقم ' + nn.val + ' مش مربوط بصنف'); for (let x = i; x < i + nn.len; x++) used[x] = true } }
  if (!mentions.length) res.flags.push('ماسمعتش اسم صنف واضح')
  return res
}

// مدخل صوتي: Web Speech API (أندرويد كروم). على أي متصفح تاني بيرجّع null والواجهة تعرض خانة كتابة.
export function listen(onResult, onEnd) {
  const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition
  if (!SR) return null
  const r = new SR()
  r.lang = 'ar-EG'; r.interimResults = false; r.maxAlternatives = 1
  r.onresult = (e) => onResult(e.results[0][0].transcript)
  r.onerror = () => onEnd?.(); r.onend = () => onEnd?.()
  r.start()
  return r
}
