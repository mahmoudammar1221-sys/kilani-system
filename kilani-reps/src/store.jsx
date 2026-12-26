import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api, hasToken, setToken, ApiError } from './lib/api.js'
import { queued, flush } from './lib/queue.js'
import { getFix } from './lib/geo.js'
import { norm } from './lib/voice.js'
import { cairoToday } from './lib/geo.js'

const Ctx = createContext(null)
export const useApp = () => useContext(Ctx)
const cache = (k, v) => { try { v === undefined ? JSON.parse(localStorage.getItem(k) || 'null') : localStorage.setItem(k, JSON.stringify(v)) } catch {} }
const fromCache = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null') } catch { return null } }
const UNIT_WORDS = ['طبق', 'كيس', 'كيلو', 'لتر']

// كلمات الصوت لكل صنف: الاسم كامل + الاسم من غير كلمة الوحدة + أول كلمة لو مش مكررة
function withKeys(list) {
  const first = {}
  list.forEach((p) => { const f = norm(p.name).split(' ')[0]; first[f] = (first[f] || 0) + 1 })
  return list.map((p) => {
    const n = norm(p.name), w = n.split(' '), ks = new Set([n])
    const noUnit = w.filter((x) => !UNIT_WORDS.includes(x)).join(' ')
    if (noUnit && noUnit !== n && list.filter((o) => norm(o.name).split(' ').filter((x) => !UNIT_WORDS.includes(x)).join(' ') === noUnit).length === 1) ks.add(noUnit)
    if (first[w[0]] === 1) ks.add(w[0])
    return { ...p, keys: [...ks] }
  })
}

export function StoreProvider({ children }) {
  const [me, setMe] = useState(fromCache('kl_me'))
  const [products, setProducts] = useState(withKeys(fromCache('kl_products') || []))
  const [lists, setLists] = useState(fromCache('kl_lists') || [])
  const [customers, setCustomers] = useState(fromCache('kl_customers') || [])
  const [stock, setStock] = useState(fromCache('kl_stock') || {})
  const [today, setToday] = useState(fromCache('kl_today') || { sold_c: 0, cash_c: 0, count: 0, invoices: [] })
  const [pending, setPending] = useState(queued().length)
  const [online, setOnline] = useState(navigator.onLine)
  const [toast, setToast] = useState(null)
  const tt = useRef()
  const say = useCallback((msg, kind = 'ok') => { setToast({ msg, kind }); clearTimeout(tt.current); tt.current = setTimeout(() => setToast(null), 3200) }, [])

  const load = useCallback(async () => {
    if (!hasToken()) return
    try {
      // كل طلب لوحده: لو واحد فشل الباقي يظهر عادي
      const paths = ['/auth/me', '/products', '/lists', '/customers', '/stock/me']
      const res = await Promise.allSettled(paths.map((x) => api(x)))
      const sets = [setMe, (p) => setProducts(withKeys(p)), setLists, setCustomers, setStock]
      const keys = ['kl_me', 'kl_products', 'kl_lists', 'kl_customers', 'kl_stock']
      res.forEach((r, i) => { if (r.status === 'fulfilled') { sets[i](r.value); cache(keys[i], r.value) } })
      const bad = res.findIndex((r) => r.status === 'rejected')
      if (bad >= 0) say(`مشكلة في ${paths[bad]}: ${res[bad].reason?.message}`, 'bad')
      setOnline(!res.every((r) => r.reason?.status === 0))
      try { // ملخص النهارده: اللي باعه + الفلوس اللي المفروض في جيبه + فواتيره
        const [inv, pv] = await Promise.all([api('/invoices', { query: { day: cairoToday() } }), api('/rep/close/preview').catch(() => null)])
        const mine = inv.filter((i) => i.kind === 'sales')
        const t = { invoices: mine, count: mine.length, sold_c: mine.reduce((a, i) => a + i.due_c, 0), cash_c: pv?.cash_expected_c ?? mine.reduce((a, i) => a + i.paid_c, 0), closed: !!pv?.already_closed }
        setToday(t); cache('kl_today', t)
      } catch {}
    } catch (e) { if (e instanceof ApiError && e.status === 0) setOnline(false) }
  }, [say])

  const sync = useCallback(async () => {
    if (!queued().length) return
    const r = await flush().catch(() => null)
    if (!r) return
    setPending(queued().length)
    if (r.ok?.length) { say(`اتزامنت ${r.ok.length} فاتورة`); load() }
    r.failed?.forEach((f) => say(`فاتورة مرفوضة: ${f.detail}`, 'bad'))
  }, [load, say])

  useEffect(() => { load().then(sync) }, [load, sync])
  useEffect(() => {
    const on = () => { setOnline(true); sync(); load() }, off = () => setOnline(false), q = () => setPending(queued().length)
    window.addEventListener('online', on); window.addEventListener('offline', off); window.addEventListener('kl-queue', q)
    const lo = () => { setMe(null) }; window.addEventListener('kl-logout', lo)
    const iv = setInterval(sync, 45000)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); window.removeEventListener('kl-queue', q); window.removeEventListener('kl-logout', lo); clearInterval(iv) }
  }, [sync, load])

  // التتبع: بينبض كل دقيقة طول ما التطبيق مفتوح والتتبع شغّال (السيرفر بيتجاهل لو مقفول)
  useEffect(() => {
    if (!me?.tracking_on) return
    const ping = async () => { const f = await getFix(); if (f) api('/tracking/ping', { method: 'POST', body: { lat: f.lat, lng: f.lng, acc_m: f.acc_m } }).catch(() => {}) }
    ping(); const iv = setInterval(ping, 60000); return () => clearInterval(iv)
  }, [me?.tracking_on])

  const logout = useCallback(() => { setToken(null); setMe(null); ['kl_me', 'kl_products', 'kl_lists', 'kl_customers', 'kl_stock', 'kl_today'].forEach((k) => { try { localStorage.removeItem(k) } catch {} }) }, [])
  const onLogin = useCallback(async () => { await load() }, [load])
  const v = useMemo(() => ({ me, setMe, products, lists, customers, setCustomers, stock, today, pending, online, toast, say, load, sync, logout, onLogin, setPending }),
    [me, products, lists, customers, stock, today, pending, online, toast, say, load, sync, logout, onLogin])
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>
}
