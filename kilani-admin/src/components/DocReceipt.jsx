import React, { useState } from 'react'
import { egp } from '../lib/money.js'
import { printInvoice, METHODS, getMethod, setMethod, getPaper, setPaper } from '../lib/print.js'
import { Btn, Sheet } from '../ui.jsx'
import { useApp } from '../store.jsx'

// إيصال عام (فاتورة بيع / شراء) + زرار طباعة يشتغل على أي طابعة (بلوتوث / USB / RawBT / طباعة عادية)
// doc = { title, partyLabel, party, no, created_at, lines:[{name,qty,price_c,kind?}], totals:{new_invoice_c,previous_debt_c,total_due_c,paid_c,carry_over_c,rest_label?}, rep? }
export default function DocReceipt({ doc, onClose }) {
  const { say } = useApp()
  const [paper, setPaperS] = useState(getPaper), [method, setMethodS] = useState(getMethod), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const T = doc.totals || {}
  const print = async () => {
    setBusy(true); setErr('')
    const r = await printInvoice(doc, { rep: doc.rep, customer: doc.party, fmtc: egp, paper, method, title: doc.title, partyLabel: doc.partyLabel })
    if (r.note) setErr(r.note)
    if (r.ok && !r.note) say(r.via === 'system' ? 'فتحت الطباعة' : 'اتطبعت ✔')
    if (!r.ok) say(r.note || 'الطباعة فشلت', 'bad')
    setBusy(false)
  }
  const rows = [['قيمة الفاتورة', T.new_invoice_c], ['دين سابق', T.previous_debt_c], ['الإجمالي المستحق', T.total_due_c], ['المدفوع', T.paid_c], [T.rest_label || 'المتبقي', T.carry_over_c]].filter(([, v]) => v != null)
  return (
    <Sheet open onClose={onClose} title={`${doc.title} ${doc.no || ''} اتسجلت ✔`}>
      <div className="rounded-xl bg-card2 p-3 text-sm space-y-1 mb-3">
        <div className="font-bold">{doc.partyLabel}: {doc.party}</div>
        {doc.lines.filter((l) => l.kind !== 'gift').map((l, i) => <div key={i} className="flex justify-between"><span>{l.name}</span><span>{l.qty} × {egp(l.price_c)}</span></div>)}
        <hr className="border-line my-1" />
        {rows.map(([t, v]) => <div key={t} className="flex justify-between"><span>{t}</span><b>{egp(v)}</b></div>)}</div>
      <div className="flex gap-2 mb-2 items-center text-sm"><span className="text-mute">الورق:</span>
        {[58, 80].map((p) => <button key={p} onClick={() => { setPaperS(p); setPaper(p) }} className={`px-3 py-1 rounded-lg border ${paper === p ? 'bg-brand text-brand-ink border-brand font-bold' : 'border-line'}`}>{p}mm</button>)}</div>
      <div className="flex gap-1.5 mb-3 overflow-x-auto text-sm pb-1">{METHODS.map(([m, t]) => <button key={m} onClick={() => { setMethodS(m); setMethod(m) }} className={`px-3 py-1.5 rounded-full border whitespace-nowrap ${method === m ? 'bg-brand/15 border-brand text-brand font-bold' : 'border-line text-mute'}`}>{t}</button>)}</div>
      <Btn className="w-full !py-4 text-xl" onClick={print} disabled={busy}>{busy ? '...' : '🖨️ اطبع الفاتورة'}</Btn>
      {err && <p className="text-warn text-sm mt-2">⚠️ {err}</p>}
      <p className="text-[11px] text-mute mt-2">أي طابعة: بلوتوث BLE أو كابل USB. وللطابعات التانية (بلوتوث عادي/واي فاي) ثبّت تطبيق RawBT واختار «RawBT»، أو «طباعة عادية» (A4 أو حرارية من نظام الجهاز).</p>
      <Btn kind="ghost" className="w-full mt-3" onClick={onClose}>تم</Btn>
      <div id="print-area" dir="rtl" style={{ fontFamily: 'Cairo,Tahoma,sans-serif' }}>
        <div style={{ textAlign: 'center', fontWeight: 800, fontSize: 15 }}>شركة الكيلاني للتوريدات</div>
        <div style={{ textAlign: 'center' }}>{doc.title} {doc.no || '—'} — {new Date(doc.created_at || Date.now()).toLocaleString('ar-EG-u-nu-latn')}</div>
        <div>{doc.partyLabel}: {doc.party}</div><hr />
        {doc.lines.filter((l) => l.kind !== 'gift').map((l, i) => <div key={i} style={{ display: 'flex', justifyContent: 'space-between' }}><span>{l.name}</span><span>{l.qty}×{egp(l.price_c)}</span></div>)}<hr />
        {rows.map(([t, v]) => <div key={t} style={{ display: 'flex', justifyContent: 'space-between' }}><span>{t}</span><span>{egp(v)}</span></div>)}<hr />
        <div style={{ textAlign: 'center' }}>شكراً لتعاملكم</div></div>
    </Sheet>)
}
