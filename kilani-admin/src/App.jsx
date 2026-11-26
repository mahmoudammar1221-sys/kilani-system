import React, { useEffect, useState } from 'react'
import { useApp, ROLE_LABEL } from './store.jsx'
import Login from './pages/Login.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Sales from './pages/Sales.jsx'
import Purchasing from './pages/Purchasing.jsx'
import Accounting from './pages/Accounting.jsx'
import MapPage from './pages/MapPage.jsx'

// الإدارة العامة بتشوف كل الأقسام؛ كل قسم تاني بيشوف شاشته + الخريطة بس (حسب كود الدخول)
const ALL = { dash: ['الإدارة العامة', '🏛️', Dashboard], sales: ['المبيعات', '🧾', Sales], buy: ['المشتريات والمخزن', '📦', Purchasing], acc: ['الحسابات والخزينة', '💰', Accounting], map: ['الخريطة', '🗺️', MapPage] }
const BY_ROLE = { admin: ['dash', 'sales', 'buy', 'acc', 'map'], sales: ['sales', 'map'], buy: ['buy', 'map'], acc: ['acc', 'map'] }

export default function App() {
  const { me, ready, toast, logout } = useApp()
  const tabs = BY_ROLE[me?.role] || []
  const [tab, setTab] = useState(null)
  useEffect(() => { try { const t = localStorage.getItem('kl_theme'); if (t) document.documentElement.dataset.theme = t } catch {} }, [])
  useEffect(() => { if (me) setTab((t) => (tabs.includes(t) ? t : tabs[0])) }, [me]) // eslint-disable-line
  if (!ready) return <div className="p-6 text-mute">...</div>
  const Page = tab && ALL[tab]?.[2]
  return (
    <div className="h-full flex flex-col">
      {toast && <div className={`fixed top-3 inset-x-3 z-[60] rounded-xl px-4 py-3 text-center font-bold shadow-xl ${toast.kind === 'bad' ? 'bg-bad text-white' : 'bg-ok text-white'}`}>{toast.msg}</div>}
      {!me ? <Login /> : (<>
        <header className="flex items-center justify-between px-4 py-3 bg-card border-b border-line safe-t"><div><div className="font-extrabold">إدارة مؤسسة الكيلاني</div><div className="text-xs text-mute">{ROLE_LABEL[me.role]} — {me.name}</div></div><button onClick={logout} className="text-sm text-mute">خروج</button></header>
        <main className="flex-1 overflow-auto max-w-5xl w-full mx-auto">{Page && <Page key={tab} />}</main>
        <nav className="bg-card border-t border-line flex safe-b">{tabs.map((k) => <button key={k} onClick={() => setTab(k)} className={`flex-1 py-2 text-[11px] ${tab === k ? 'text-brand font-bold' : 'text-mute'}`}><div className="text-xl">{ALL[k][1]}</div>{ALL[k][0]}</button>)}</nav></>)}
    </div>)
}
