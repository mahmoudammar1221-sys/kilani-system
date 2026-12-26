import React, { useEffect, useState } from 'react'
import { useApp } from './store.jsx'
import Login from './pages/Login.jsx'
import Customers from './pages/Customers.jsx'
import Invoice from './pages/Invoice.jsx'
import Close from './pages/Close.jsx'
import MyInvoices from './pages/MyInvoices.jsx'
import { Receipts, Chat, Settings } from './pages/Misc.jsx'
import { egp } from './lib/money.js'

const TABS = [['customers', 'العملاء', '🏪'], ['invoices', 'فواتيرك', '🧾'], ['chat', 'الشات', '💬'], ['receipts', 'الاستلامات', '📦'], ['close', 'قفل اليوم', '🔒'], ['settings', 'الإعدادات', '⚙️']]

export default function App() {
  const { me, toast, online, pending, sync, today, stock, products, customers } = useApp()
  const [info, setInfo] = useState(null)
  const carQty = Object.values(stock || {}).reduce((a, n) => a + Math.max(n, 0), 0)
  const [tab, setTab] = useState('customers'), [cust, setCust] = useState(null), [prefill, setPrefill] = useState(null)
  useEffect(() => { try { const t = localStorage.getItem('kl_theme'); if (t) document.documentElement.dataset.theme = t } catch {} }, [])
  return (
    <div className="h-full overflow-auto">
      {!me ? <Login /> : cust ? <Invoice customer={cust} prefill={prefill} onBack={() => { setCust(null); setPrefill(null) }} /> : (
        <>
          {(!online || pending > 0) && <button onClick={sync} className="w-full bg-warn/20 text-warn text-sm py-1.5 safe-t">{!online ? 'أوفلاين — الشغل بيتحفظ على الموبايل' : ''} {pending > 0 ? `· ${pending} فاتورة مستنية مزامنة (اضغط)` : ''}</button>}
          <div className="sticky top-0 z-20 grid grid-cols-2 gap-2 bg-bg px-3 pt-2 pb-2 safe-t">
            <div onClick={() => setInfo(info === 'cash' ? null : 'cash')} className="cursor-pointer rounded-2xl bg-ok/15 border border-ok/40 px-3 py-2"><div className="text-[11px] text-ok">💵 المفروض في جيبك</div><div className="text-xl font-extrabold text-ok">{egp(today.cash_c)}</div></div>
            <div onClick={() => setInfo(info === 'car' ? null : 'car')} className="cursor-pointer rounded-2xl bg-brand/15 border border-brand/40 px-3 py-2"><div className="text-[11px] text-brand">📦 فاضل في العربية</div><div className="text-xl font-extrabold text-brand">{carQty} قطعة</div></div></div>
          {info === 'car' && <div className="mx-3 mb-2 rounded-2xl border border-line bg-card p-3 text-sm">{Object.entries(stock || {}).filter(([, n]) => n > 0).map(([id, n]) => <div key={id} className="flex justify-between py-1"><span>{products.find((p) => p.id === +id)?.name || 'صنف رقم ' + id}</span><b>{n}</b></div>)}{!carQty && 'العربية فاضية'}</div>}
          {info === 'cash' && <div className="mx-3 mb-2 rounded-2xl border border-line bg-card p-3 text-sm">{(today.invoices || []).map((v) => <div key={v.id} className="py-1 border-b border-line"><b>{customers.find((c) => c.id === v.customer_id)?.name || v.no}</b><div>الفاتورة {egp(v.due_c)} — المحصل {egp(v.paid_c)} — الآجل {egp(v.unpaid_c ?? v.carry_over_c)}</div></div>)}{!today.invoices?.length && 'مفيش فواتير النهارده'}</div>}
          {tab === 'customers' && <Customers onOpen={setCust} />}{tab === 'invoices' && <MyInvoices />}
          {tab === 'chat' && <Chat />}{tab === 'receipts' && <Receipts />}{tab === 'close' && <Close />}{tab === 'settings' && <Settings />}
          <nav className="fixed bottom-0 inset-x-0 bg-card border-t border-line grid grid-cols-6 safe-b z-30">
            {TABS.map(([k, t, i]) => <button key={k} onClick={() => setTab(k)} className={`min-w-0 min-h-[64px] py-1.5 text-[11px] leading-tight ${tab === k ? 'text-brand font-bold' : 'text-mute'}`}><div className="text-2xl leading-8 h-8">{i}</div>{t}</button>)}</nav>
        </>)}
      {toast && <div className={`fixed top-3 inset-x-3 z-[60] rounded-xl px-4 py-3 text-center font-bold shadow-xl ${toast.kind === 'bad' ? 'bg-bad text-white' : 'bg-ok text-white'}`}>{toast.msg}</div>}
    </div>)
}
