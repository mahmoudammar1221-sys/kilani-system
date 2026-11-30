import React, { useState } from 'react'
import { useApp } from '../store.jsx'
import { api } from '../lib/api.js'
import { egp } from '../lib/money.js'
import { Card, Chip } from '../ui.jsx'

const KIND = { sale: 'بيع', gift: 'هدية', return_deduct: 'مرتجع خصم', return_replace: 'استبدال' }

// فواتيرك: كل اللي طلّعته النهارده، وراجع نفسك: باع بكام، الفلوس اللي في جيبك، والبضاعة اللي معاك
export default function MyInvoices() {
  const { today, customers, products, stock, pending, load } = useApp()
  const [open, setOpen] = useState(null), [det, setDet] = useState({})
  const cname = (id) => customers.find((c) => c.id === id)?.name || '#' + id
  const credit = today.invoices.reduce((a, i) => a + i.unpaid_c, 0)
  const car = products.filter((p) => (stock[p.id] || 0) > 0)
  const toggle = async (i) => {
    setOpen(open === i.id ? null : i.id)
    if (!det[i.id]) try { const d = await api('/invoices/' + i.id); setDet((x) => ({ ...x, [i.id]: d.lines })) } catch {}
  }
  return (
    <div className="p-3 pb-28 space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <Card className="p-3"><div className="text-xs text-mute">باع النهارده بـ</div><div className="text-2xl font-extrabold">{egp(today.sold_c)}</div><div className="text-xs text-mute">{today.count} فاتورة</div></Card>
        <Card className="p-3 border-ok"><div className="text-xs text-ok">💵 المفروض في جيبك (كاش)</div><div className="text-2xl font-extrabold text-ok">{egp(today.cash_c)}</div>{credit > 0 && <div className="text-xs text-bad">آجل على المحلات: {egp(credit)}</div>}</Card></div>
      {pending > 0 && <Card className="p-3 text-warn text-sm">⏳ {pending} فاتورة لسه ما اتبعتتش (أوفلاين) — هتتحسب أول ما النت يرجع.</Card>}
      <Card className="p-3"><div className="font-extrabold mb-2">📦 البضاعة اللي فضلت معاك في العربية</div>
        <div className="flex flex-wrap gap-2">{car.map((p) => <Chip key={p.id} tone="brand" className="!text-sm !px-3 !py-1">{p.name}: {stock[p.id]}</Chip>)}{!car.length && <span className="text-mute text-sm">العربية فاضية</span>}</div></Card>
      <h3 className="font-extrabold">فواتير النهارده</h3>
      <div className="space-y-2">{today.invoices.map((i) => (
        <Card key={i.id} className="p-3"><button className="w-full text-right" onClick={() => toggle(i)}>
          <div className="flex items-center justify-between"><b className="text-lg">{cname(i.customer_id)}</b><b className="text-lg">{egp(i.due_c)}</b></div>
          <div className="flex items-center justify-between text-xs text-mute mt-1"><span>{i.no} • {new Date(i.created_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span>
            <span>{i.paid_c >= i.due_c + i.previous_debt_c ? <Chip tone="ok">مدفوعة</Chip> : i.paid_c === 0 ? <Chip tone="bad">آجل</Chip> : <Chip tone="warn">دفع {egp(i.paid_c)}</Chip>}</span></div></button>
          {open === i.id && <div className="mt-2 pt-2 border-t border-line text-sm space-y-1">{(det[i.id] || []).map((l, k) => <div key={k} className="flex justify-between"><span>{l.name} {l.kind !== 'sale' && <Chip tone="brand">{KIND[l.kind]}</Chip>}</span><span>{l.qty} × {egp(l.price_c)}</span></div>)}{!det[i.id] && <span className="text-mute">بحمّل...</span>}</div>}
        </Card>))}
        {!today.invoices.length && <p className="text-center text-mute py-8">لسه ما طلّعتش فواتير النهارده.</p>}</div>
      <button onClick={load} className="w-full text-center text-sm text-brand underline py-2">تحديث</button>
    </div>)
}
