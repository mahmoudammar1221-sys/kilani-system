// طابور الأوفلاين: الفاتورة بتتحفظ محلياً بـ client_uuid وتتبعت لما النت يرجع. الباك إند بيتخطى المكرر.
import { api, ApiError } from './api.js'
const K = 'kl_queue'
const read = () => { try { return JSON.parse(localStorage.getItem(K) || '[]') } catch { return [] } }
const write = (q) => { try { localStorage.setItem(K, JSON.stringify(q)) } catch {} ; globalThis.dispatchEvent?.(new Event('kl-queue')) }
export const queued = () => read()
export const uuid = () => crypto.randomUUID()
export const enqueue = (inv) => { const q = read().filter((x) => x.client_uuid !== inv.client_uuid); q.push(inv); write(q) }
let busy = false
// يرجّع { ok: [...], failed: [{client_uuid, detail}] }
export async function flush() {
  if (busy) return { ok: [], failed: [] }
  const q = read(); if (!q.length) return { ok: [], failed: [] }
  busy = true
  try {
    const out = await api('/sync/invoices', { method: 'POST', body: { items: q } })
    const done = new Set(out.filter((o) => o.status !== 'error').map((o) => o.client_uuid))
    // أخطاء نهائية (4xx) بتتشال من الطابور وتتعرض للمندوب؛ مفيش إعادة محاولة لأنها هتفشل تاني
    const failed = out.filter((o) => o.status === 'error')
    write(q.filter((x) => !done.has(x.client_uuid) && !failed.some((f) => f.client_uuid === x.client_uuid)))
    return { ok: out.filter((o) => o.status !== 'error'), failed }
  } catch (e) {
    if (e instanceof ApiError && e.status === 0) return { ok: [], failed: [], offline: true }
    throw e
  } finally { busy = false }
}
