import React, { useMemo, useState } from 'react'
import { useApp } from '../store.jsx'
import { api } from '../lib/api.js'
import { getFix } from '../lib/geo.js'
import { egp } from '../lib/money.js'
import { Store, Chip, Btn, Sheet, Field, ICONS } from '../ui.jsx'

export default function Customers({ onOpen }) {
  const { customers, setCustomers, say } = useApp()
  const [q, setQ] = useState(''), [add, setAdd] = useState(false)
  const list = useMemo(() => customers.filter((c) => !q || c.name.includes(q)), [customers, q])
  return (
    <div className="p-3 pb-24">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 دوّر على محل" className="w-full rounded-2xl bg-card2 border border-line px-4 py-4 text-lg mb-3 outline-none focus:border-brand" />
      <div className="grid grid-cols-2 gap-2">
        {list.map((c) => (
          <button key={c.id} onClick={() => onOpen(c)} className="text-right bg-card border border-line rounded-2xl p-3 active:scale-[.98]">
            <div className="flex items-center gap-2"><Store c={c} /><div className="min-w-0"><div className="font-bold truncate">{c.name}</div>
              {c.status === 'pending' && <Chip tone="warn">بانتظار الاعتماد</Chip>}</div></div>
            <div className="mt-2 flex gap-1 flex-wrap">{c.debt_c > 0 && <Chip tone="bad">دين {egp(c.debt_c)}</Chip>}{c.credit_c > 0 && <Chip tone="ok">رصيد {egp(c.credit_c)}</Chip>}</div>
            {c.lat != null && <span role="button" onClick={(e) => { e.stopPropagation(); window.open(`https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}&travelmode=driving`, '_blank') }} className="mt-2 block text-center rounded-xl bg-brand/15 text-brand font-bold py-2.5 text-base">🧭 وصلني</span>}
          </button>))}
      </div>
      {!list.length && <p className="text-center text-mute mt-10">مفيش عملاء. اضغط + وضيف أول محل.</p>}
      <button onClick={() => setAdd(true)} aria-label="إضافة عميل" className="fixed bottom-24 left-4 w-16 h-16 rounded-full bg-brand text-brand-ink text-3xl font-bold shadow-xl safe-b">+</button>
      <AddCustomer open={add} onClose={() => setAdd(false)} onDone={(c) => { setCustomers((x) => [...x, c]); say('اتبعت للإدارة للاعتماد'); setAdd(false) }} />
    </div>
  )
}

function AddCustomer({ open, onClose, onDone }) {
  const { say } = useApp()
  const [name, setName] = useState(''), [icon, setIcon] = useState('🏪'), [fix, setFix] = useState(null), [busy, setBusy] = useState(false)
  const loc = async () => { setBusy(true); const f = await getFix(12000); setFix(f); setBusy(false); if (!f) say('مقدرتش أحدد الموقع — فعّل الـGPS وإذن الموقع', 'bad') }
  const save = async () => {
    if (!fix) return say('لازم تسجل لوكيشن المحل الأول', 'bad')
    setBusy(true)
    try { onDone(await api('/customers', { method: 'POST', body: { name: name.trim(), icon, lat: fix.lat, lng: fix.lng } })); setName(''); setFix(null) } catch (e) { say(e.message, 'bad') }
    setBusy(false)
  }
  return (
    <Sheet open={open} onClose={onClose} title="عميل جديد">
      <Field label="اسم المحل" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="flex gap-2 flex-wrap mb-3">{ICONS.map((i) => <button key={i} onClick={() => setIcon(i)} className={`w-11 h-11 text-2xl rounded-xl border ${icon === i ? 'border-brand bg-brand/15' : 'border-line'}`}>{i}</button>)}</div>
      <Btn kind="ghost" className="w-full mb-3" onClick={loc} disabled={busy}>{fix ? `📍 اتسجل (دقة ±${fix.acc_m} م) — أعد التسجيل` : '📍 سجّل لوكيشن المحل (وانت واقف قدامه)'}</Btn>
      <Btn className="w-full" disabled={busy || name.trim().length < 2 || !fix} onClick={save}>إرسال للاعتماد</Btn>
    </Sheet>
  )
}
