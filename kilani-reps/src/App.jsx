import React, { useEffect, useState } from 'react'
import { useApp } from './store.jsx'
import Login from './pages/Login.jsx'
import Customers from './pages/Customers.jsx'
import Invoice from './pages/Invoice.jsx'
import Close from './pages/Close.jsx'
import { Receipts, Chat, Settings } from './pages/Misc.jsx'

const TABS = [['customers', 'العملاء', '🏪'], ['chat', 'الشات', '💬'], ['receipts', 'الاستلامات', '📦'], ['close', 'قفل اليوم', '🔒'], ['settings', 'الإعدادات', '⚙️']]

export default function App() {
  const { me, toast, online, pending, sync } = useApp()
  const [tab, setTab] = useState('customers'), [cust, setCust] = useState(null)
  useEffect(() => { try { const t = localStorage.getItem('kl_theme'); if (t) document.documentElement.dataset.theme = t } catch {} }, [])
  return (
    <div className="h-full overflow-auto">
      {!me ? <Login /> : cust ? <Invoice customer={cust} onBack={() => setCust(null)} /> : (
        <>
          {(!online || pending > 0) && <button onClick={sync} className="w-full bg-warn/20 text-warn text-sm py-1.5 safe-t">{!online ? 'أوفلاين — الشغل بيتحفظ على الموبايل' : ''} {pending > 0 ? `· ${pending} فاتورة مستنية مزامنة (اضغط)` : ''}</button>}
          {tab === 'customers' && <Customers onOpen={setCust} />}
          {tab === 'chat' && <Chat />}{tab === 'receipts' && <Receipts />}{tab === 'close' && <Close />}{tab === 'settings' && <Settings />}
          <nav className="fixed bottom-0 inset-x-0 bg-card border-t border-line grid grid-cols-5 safe-b z-30">
            {TABS.map(([k, t, i]) => <button key={k} onClick={() => setTab(k)} className={`py-2 text-[11px] ${tab === k ? 'text-brand font-bold' : 'text-mute'}`}><div className="text-xl">{i}</div>{t}</button>)}</nav>
        </>)}
      {toast && <div className={`fixed top-3 inset-x-3 z-[60] rounded-xl px-4 py-3 text-center font-bold shadow-xl ${toast.kind === 'bad' ? 'bg-bad text-white' : 'bg-ok text-white'}`}>{toast.msg}</div>}
    </div>)
}
