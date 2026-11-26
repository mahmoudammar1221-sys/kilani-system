const BASE = (import.meta.env?.VITE_API_URL || '').replace(/\/$/, '')
let token = null
try { token = localStorage.getItem('kl_token') } catch {}
export const setToken = (t) => { token = t; try { t ? localStorage.setItem('kl_token', t) : localStorage.removeItem('kl_token') } catch {} }
export const hasToken = () => !!token
export class ApiError extends Error { constructor(status, msg) { super(msg); this.status = status } }

export async function api(path, { method = 'GET', body, query } = {}) {
  const qs = query ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v != null)) : ''
  let r
  try {
    r = await fetch(`${BASE}/api${path}${qs}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined })
  } catch { throw new ApiError(0, 'مفيش اتصال بالنت') }
  if (r.status === 401) { setToken(null); globalThis.dispatchEvent?.(new Event('kl-logout')) }
  const j = await r.json().catch(() => null)
  if (!r.ok) {
    const d = j?.detail
    throw new ApiError(r.status, typeof d === 'string' ? d : Array.isArray(d) ? d.map((x) => x.msg).join('، ') : 'حصل خطأ (' + r.status + ')')
  }
  return j
}
export const deviceId = () => { try { let d = localStorage.getItem('kl_dev'); if (!d) { d = crypto.randomUUID(); localStorage.setItem('kl_dev', d) } return d } catch { return 'web' } }
