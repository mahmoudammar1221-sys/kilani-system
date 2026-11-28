import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api, hasToken, setToken } from './lib/api.js'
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
  const v = useMemo(() => ({ me, ready, toast, say, boot, logout }), [me, ready, toast, say, boot, logout])
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>
}
