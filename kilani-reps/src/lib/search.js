// بحث الأصناف أثناء الكتابة: بيرتّب بالأقرب ثم الأكثر استخدام، ولو الكلمة غلط بيقترح «هل تقصد؟»
import { norm } from './voice.js'

const strip = (s) => norm(s).replace(/^ال/, '')
const words = (s) => norm(s).split(' ').filter(Boolean)

export function lev(a, b) {
  const m = a.length, n = b.length
  if (!m) return n; if (!n) return m
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[n]
}

const score = (p, toks) => {
  const name = norm(p.name), ws = words(p.name).map(strip)
  let s = 0
  for (const t of toks) {
    if (ws.some((w) => w.startsWith(t))) s += name.startsWith(t) ? 3 : 2
    else if (name.includes(t)) s += 1
    else return 0
  }
  return s
}

// usage: {productId: count}. من غير كتابة: الأكثر استخدام الأول.
export function rank(products, q, usage = {}) {
  const u = (p) => usage[p.id] || 0
  const toks = words(q).map(strip)
  if (!toks.length) return [...products].sort((a, b) => u(b) - u(a) || a.name.localeCompare(b.name, 'ar'))
  return products.map((p) => [p, score(p, toks)]).filter(([, s]) => s > 0)
    .sort((a, b) => b[1] - a[1] || u(b[0]) - u(a[0]) || a[0].name.localeCompare(b[0].name, 'ar')).map(([p]) => p)
}

// «هل تقصد؟»: لو مفيش نتيجة، أقرب صنف بإملاء قريب (غلطة أو اتنين)
export function suggest(products, q, usage = {}) {
  const toks = words(q).map(strip).filter((t) => t.length >= 2)
  if (!toks.length) return null
  let best = null
  for (const p of products) {
    const ws = words(p.name).map(strip)
    let tot = 0, ok = true
    for (const t of toks) {
      const d = Math.min(...ws.map((w) => Math.min(lev(t, w), lev(t, w.slice(0, t.length)))))
      if (d > Math.max(1, Math.floor(t.length / 3))) { ok = false; break }
      tot += d
    }
    if (ok) { const k = tot * 1000 - (usage[p.id] || 0); if (!best || k < best.k) best = { p, k } }
  }
  return best?.p || null
}

// عدّاد الاستخدام على الموبايل: عام + لكل عميل (اللي بيطلبه العميل ده بيطلع الأول، وبعده الأكتر طلباً عموماً)
const KEY = 'kl_usage', CKEY = (c) => 'kl_usage_c_' + c
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || '{}') } catch { return {} } }
export const getUsage = (cid) => {
  const g = read(KEY); if (!cid) return g
  const c = read(CKEY(cid)), out = { ...g }
  for (const [pid, n] of Object.entries(c)) out[pid] = (out[pid] || 0) + n * 20
  return out
}
export const bumpUsage = (lines, cid) => {
  try {
    const sale = lines.filter((l) => l.kind === 'sale')
    const bump = (k) => { const u = read(k); sale.forEach((l) => { u[l.product_id] = (u[l.product_id] || 0) + 1 }); localStorage.setItem(k, JSON.stringify(u)) }
    bump(KEY); if (cid) bump(CKEY(cid))
  } catch {}
}
