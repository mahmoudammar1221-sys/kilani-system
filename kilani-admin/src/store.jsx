import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api, hasToken, setToken } from './lib/api.js'
const SEEN = 'kl_seen_alert'
const Ctx = createContext(null)
export const useApp = () => useContext(Ctx)
export const ROLE_LABEL = { admin: 'إدارة مؤسسة الكيلاني', sales: 'إدارة المبيعات', buy: 'إدارة المشتريات والمخزن', acc: 'الحسابات والخزينة', driver: 'سواق' }
export function Provider({ children }) {
  const [me, setMe] = useState(null), [ready, setReady] = useState(!hasToken()), [toast, setToast] = useState(null), t = useRef()
  const say = useCallback((msg, kind = 'ok') => { setToast({ msg, kind }); clearTimeout(t.current); t.current = setTimeout(() => setToast(null), 3200) }, [])
  const boot = useCallback(async () => { try { setMe(await api('/auth/me')) } catch {} setReady(true) }, [])
  useEffect(() => { if (hasToken()) boot() }, [boot])
  useEffect(() => { const f = () => setMe(null); window.addEventListener('kl-logout', f); return () => window.removeEventListener('kl-logout', f) }, [])
  const logout = useCallback(() => { setToken(null); setMe(null) }, [])
  // الشغل العادي / الشغل الخاص: اختيار واحد بيخفي التاني في كل الشاشات
  const [scope, setScopeS] = useState(() => { try { return localStorage.getItem('kl_scope') || 'regular' } catch { return 'regular' } })
  const setScope = useCallback((s) => { setScopeS(s); try { localStorage.setItem('kl_scope', s) } catch {} }, [])
  // تنبيهات الإدارة: مين عمل إيه (بتتسحب كل 20 ثانية للأدمن بس)
  const [feed, setFeed] = useState({ items: [], last: 0, seen: 0 }), lastRef = useRef(0), first = useRef(true)
  const markSeen = useCallback(() => setFeed((f) => { try { localStorage.setItem(SEEN, String(f.last)) } catch {} return { ...f, seen: f.last } }), [])
  useEffect(() => {
    if (me?.role !== 'admin') return
    let off = false, seen = 0
    try { seen = +localStorage.getItem(SEEN) || 0 } catch {}
    const pull = async () => {
      try {
        const r = await api('/admin/activity', { query: first.current ? { limit: 80 } : { after: lastRef.current, limit: 80 } })
        if (off) return
        const fresh = r.items
        if (!first.current) fresh.filter((x) => x.level === 'high').slice(0, 2).forEach((x) => { say('🚨 ' + x.text, 'bad'); try { if (globalThis.Notification?.permission === 'granted') new Notification('إدارة الكيلاني', { body: x.text }) } catch {} })
        lastRef.current = Math.max(lastRef.current, r.last_id)
        setFeed((f) => ({ items: first.current ? fresh : [...fresh, ...f.items].slice(0, 300), last: Math.max(f.last, r.last_id), seen: first.current ? seen : f.seen }))
        first.current = false
      } catch { /* نحاول تاني */ }
    }
    first.current = true; lastRef.current = 0
    pull(); const t = setInterval(pull, 20000)
    return () => { off = true; clearInterval(t) }
  }, [me?.id, me?.role, say])
  const unread = feed.items.filter((x) => x.id > feed.seen).length
  const v = useMemo(() => ({ me, ready, toast, say, boot, logout, scope, setScope, feed, unread, markSeen }), [me, ready, toast, say, boot, logout, scope, setScope, feed, unread, markSeen])
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>
}
