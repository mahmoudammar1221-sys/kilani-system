import React, { useEffect, useState } from 'react'
import { useApp, ROLE_LABEL } from './store.jsx'
import Login from './pages/Login.jsx'
import Home from './pages/Home.jsx'
import Products from './pages/Products.jsx'
import Regions from './pages/Regions.jsx'
import Tracking from './pages/Tracking.jsx'
import Settings from './pages/Settings.jsx'
import Sales from './pages/Sales.jsx'
import Purchasing from './pages/Purchasing.jsx'
import Accounting from './pages/Accounting.jsx'
import MapPage from './pages/MapPage.jsx'
import Chat from './pages/Chat.jsx'

// الإدارة العامة: 5 تابات. باقي الأقسام: شاشتها + الخريطة بس (حسب كود الدخول).
const NAV = {
  home: ['الرئيسية', '🏠', Home], products: ['الأصناف', '📦', Products], regions: ['المناطق', '📍', Regions], tracking: ['التتبع', '🗺️', Tracking], settings: ['الإعدادات', '⚙️', Settings],
  sales: ['المبيعات', '🧾', Sales], buy: ['المشتريات والمخزن', '📦', Purchasing], acc: ['الحسابات والخزينة', '💰', Accounting], map: ['الخريطة', '🗺️', MapPage], chat: ['الشات', '💬', Chat],
}
const BY_ROLE = { admin: ['home', 'products', 'regions', 'tracking', 'chat', 'settings'], sales: ['sales', 'map', 'chat'], buy: ['buy', 'map', 'chat'], acc: ['acc', 'map', 'chat'] }

// نفس الكود بيتنشر على أكتر من رابط: VITE_APP = sales | buy | acc بيقفل التطبيق على القسم ده بس
const LOCK = ['sales', 'buy', 'acc'].includes(import.meta.env?.VITE_APP) ? import.meta.env.VITE_APP : null
const WRONG = (role) => LOCK && role !== LOCK && role !== 'admin'

export default function App() {
  const { me, ready, toast, logout } = useApp()
  const tabs = LOCK ? (!me || WRONG(me.role) ? [] : [LOCK, 'map', 'chat']) : (BY_ROLE[me?.role] || [])
  const [tab, setTab] = useState(null)
  useEffect(() => { if (LOCK) document.title = NAV[LOCK][0] + ' — الكيلاني' }, [])
  useEffect(() => { try { const t = localStorage.getItem('kl_theme'); if (t) document.documentElement.dataset.theme = t } catch {} }, [])
  useEffect(() => { if (me) setTab((t) => (tabs.includes(t) ? t : tabs[0])) }, [me]) // eslint-disable-line
  if (!ready) return <div className="p-6 text-mute">...</div>
  const Page = tab && NAV[tab]?.[2]
  const Btn = ({ k, side }) => (
    <button onClick={() => setTab(k)} className={side
      ? `flex items-center gap-3 w-full rounded-xl px-3 py-3 text-right ${tab === k ? 'bg-brand/15 text-brand font-bold' : 'text-mute hover:bg-card2'}`
      : `flex-1 py-2 text-[11px] ${tab === k ? 'text-brand font-bold' : 'text-mute'}`}>
      <span className={side ? 'text-xl' : 'block text-xl'}>{NAV[k][1]}</span>{NAV[k][0]}</button>)
  return (
    <div className="h-full flex flex-col">
      {toast && <div className={`fixed top-3 inset-x-3 z-[60] rounded-xl px-4 py-3 text-center font-bold shadow-xl ${toast.kind === 'bad' ? 'bg-bad text-white' : 'bg-ok text-white'}`}>{toast.msg}</div>}
      {!me ? <Login /> : WRONG(me.role) ? <div className="p-8 text-center"><p className="font-bold mb-3">الرابط ده لقسم «{NAV[LOCK][0]}» بس، وكودك مش بتاعه.</p><button onClick={logout} className="text-brand underline">خروج</button></div> : (<>
        <header className="flex items-center justify-between px-4 py-3 bg-card border-b border-line safe-t">
          <div><div className="font-extrabold">إدارة مؤسسة الكيلاني</div><div className="text-xs text-mute">{me.role === 'admin' && !LOCK ? 'كل الأقسام' : `${ROLE_LABEL[me.role]} — ${me.name}`}</div></div>
          <button onClick={logout} className="text-sm text-mute">خروج</button></header>
        <div className="flex-1 min-h-0 flex">
          <aside className="hidden md:flex flex-col gap-1 w-52 shrink-0 p-3 bg-card border-l border-line">{tabs.map((k) => <Btn key={k} k={k} side />)}</aside>
          <main className="flex-1 min-w-0 overflow-auto"><div className="max-w-5xl mx-auto w-full">{Page && <Page key={tab} go={setTab} />}</div></main>
        </div>
        <nav className="md:hidden bg-card border-t border-line flex safe-b">{tabs.map((k) => <Btn key={k} k={k} />)}</nav></>)}
    </div>)
}
