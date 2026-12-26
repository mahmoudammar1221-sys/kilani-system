const BASE = (import.meta.env?.VITE_API_URL || '').replace(/\/$/, '')
let token = null
try { token = localStorage.getItem('kl_admin_token') } catch {}
export const setToken = (t) => { token = t; try { t ? localStorage.setItem('kl_admin_token', t) : localStorage.removeItem('kl_admin_token') } catch {} }
export const hasToken = () => !!token
// توكن الربح (10 دقايق، في الذاكرة بس — مش بيتخزّن)
let ptok = null, pexp = 0
export const setProfitToken = (t, ttl = 600) => { ptok = t; pexp = t ? Date.now() + ttl * 1000 : 0 }
export const profitOpen = () => !!ptok && Date.now() < pexp
const ph = () => (profitOpen() ? { 'X-Profit-Token': ptok } : {})
export class ApiError extends Error { constructor(status, msg) { super(msg); this.status = status } }

// حماية من الضغط المزدوج: نفس العملية وهي لسه شغالة مابتتبعتش تاني
const inflight = new Map()
export function api(path, opts = {}) {
  if (!opts.method || opts.method === 'GET') return send(path, opts)
  const key = opts.method + path + JSON.stringify([opts.body, opts.query])
  if (!inflight.has(key)) inflight.set(key, send(path, opts).finally(() => inflight.delete(key)))
  return inflight.get(key)
}

async function send(path, { method = 'GET', body, query } = {}) {
  const qs = query ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v != null)) : ''
  let r
  try {
    r = await fetch(`${BASE}/api${path}${qs}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...ph() }, body: body ? JSON.stringify(body) : undefined })
  } catch { throw new ApiError(0, 'مفيش اتصال بالسيرفر — اضغط «فحص الاتصال» في شاشة الدخول') }
  if (r.status === 401) { setToken(null); globalThis.dispatchEvent?.(new Event('kl-logout')) }
  const j = await r.json().catch(() => null)
  if (!r.ok) {
    const d = j?.detail
    throw new ApiError(r.status, typeof d === 'string' ? d : Array.isArray(d) ? d.map((x) => x.msg).join('، ') : 'حصل خطأ (' + r.status + ')')
  }
  return j
}
export const deviceId = () => { try { let d = localStorage.getItem('kl_admin_dev'); if (!d) { d = crypto.randomUUID(); localStorage.setItem('kl_admin_dev', d) } return d } catch { return 'web' } }

// تحميل ملف (Excel) مع التوكن
export async function download(path, query, filename) {
  const qs = query ? '?' + new URLSearchParams(query) : ''
  const r = await fetch(`${BASE}/api${path}${qs}`, { headers: { Authorization: 'Bearer ' + token, ...ph() } })
  if (!r.ok) { const j = await r.json().catch(() => null); throw new ApiError(r.status, typeof j?.detail === 'string' ? j.detail : 'فشل التصدير') }
  const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}

export const serverUrl = () => BASE || '(نفس الدومين — VITE_API_URL مش مضبوط!)'
// فحص الاتصال: بيفرّق بين «السيرفر مش واصل / CORS / مش متهيّأ» ويرجّع رسالة عربي واضحة
export async function ping() {
  if (!BASE) return 'VITE_API_URL فاضي في إعدادات Vercel — ضيفه (رابط الباك إند) وأعد النشر.'
  let r
  try { r = await fetch(BASE + '/health') } catch { return `المتصفح مش قادر يوصل لـ ${BASE}: الرابط غلط، أو السيرفر واقع، أو CORS مش بيسمح بالنطاق ده (راجع CORS_ORIGIN_REGEX / CORS_ORIGINS).` }
  const t = await r.text().catch(() => '')
  if (r.ok && t.includes('"ok"')) return '✔ السيرفر شغّال. لو الدخول لسه بيفشل: الجداول مش متعملة (شغّل init_db على Neon) أو بيانات الدخول غلط.'
  return `السيرفر رد بحالة ${r.status} على /health — الباك إند مش منشور صح على Vercel (لازم vercel.json و api/index.py).`
}
