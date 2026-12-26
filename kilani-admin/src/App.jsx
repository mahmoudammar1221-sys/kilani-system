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
import Alerts from './pages/Alerts.jsx'
import Staff from './pages/Staff.jsx'
import NewMonth from './components/NewMonth.jsx'

// الإدارة العامة: 5 تابات. باقي الأقسام: شاشتها + الخريطة بس (حسب كود الدخول).
const NAV = {
  home: ['الرئيسية', '🏠', Home], products: ['الأصناف', '📦', Products], regions: ['المناطق', '📍', Regions], tracking: ['التتبع', '🗺️', Tracking], settings: ['الإعدادات', '⚙️', Settings],
  staff: ['أحوال الموظفين', '👥', Staff],
  sales: ['المبيعات', '🧾', Sales], buy: ['المشتريات والمخزن', '📦', Purchasing], acc: ['الحسابات والخزينة', '💰', Accounting], map: ['الخريطة', '🗺️', MapPage], chat: ['الشات', '💬', Chat], alerts: ['التنبيهات', '🔔', Alerts],
}
const BY_ROLE = { admin: ['home', 'staff', 'products', 'regions', 'tracking', 'chat', 'settings'], sales: ['sales', 'chat'], buy: ['buy', 'chat'], acc: ['acc', 'chat'] }

// نفس الكود بيتنشر على أكتر من رابط: VITE_APP = sales | buy | acc بيقفل التطبيق على القسم ده بس
const LOCK = ['sales', 'buy', 'acc'].includes(import.meta.env?.VITE_APP) ? import.meta.env.VITE_APP : null
const SCOPED = ['home', 'sales', 'buy', 'acc']
const WRONG = (role) => LOCK && role !== LOCK && role !== 'admin'

export default function App() {
  const { me, ready, toast, logout, scope, setScope, unread } = useApp(), [nm, setNm] = useState(false)
  const tabs = LOCK ? (!me || WRONG(me.role) ? [] : [LOCK, 'chat']) : (BY_ROLE[me?.role] || [])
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
          <div className="flex items-center gap-1">
            {me.role === 'admin' && <button onClick={() => setTab('alerts')} className="relative px-2 py-1 text-xl" title="التنبيهات">🔔{unread > 0 && <span className="absolute -top-1 -left-1 min-w-5 h-5 px-1 rounded-full bg-bad text-white text-[11px] font-bold grid place-items-center">{unread > 99 ? '99+' : unread}</span>}</button>}
            {me.role === 'admin' && <button onClick={() => setNm(true)} className="px-2 py-1 text-xl" title="شهر جديد">🧹</button>}
            <button onClick={logout} className="text-sm text-mute px-2">خروج</button></div></header>
        {SCOPED.includes(tab) && <div className="px-3 pt-2 flex gap-2">{[['regular', '🧺 الشغل العادي', 'bg-brand text-brand-ink border-brand'], ['special', '⭐ الشغل الخاص', 'bg-[#8a3fd6] text-white border-[#8a3fd6]'], ...(tab === 'home' ? [['all', 'الكل', 'bg-ink text-bg border-ink']] : [])].map(([k, t, on]) => (
          <button key={k} onClick={() => setScope(k)} className={`flex-1 py-2.5 rounded-2xl border font-bold text-sm ${(scope === k || (k === 'regular' && scope === 'all' && tab !== 'home')) ? on : 'border-line text-mute'}`}>{t}</button>))}</div>}
        <div className="flex-1 min-h-0 flex">
          <aside className="hidden md:flex flex-col gap-1 w-52 shrink-0 p-3 bg-card border-l border-line">{tabs.map((k) => <Btn key={k} k={k} side />)}</aside>
          <main className="flex-1 min-w-0 overflow-auto"><div className="max-w-5xl mx-auto w-full">{Page && <Page key={tab + scope} go={setTab} />}</div></main>
        </div>
        <NewMonth open={nm} onClose={() => setNm(false)} />
        <nav className="md:hidden bg-card border-t border-line flex safe-b">{tabs.map((k) => <Btn key={k} k={k} />)}</nav></>)}
    </div>)
}
