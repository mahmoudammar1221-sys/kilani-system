import React, { useEffect, useRef, useState } from 'react'
import { egp } from '../lib/money.js'
import { receiptRows, drawReceipt, PAPER } from '../lib/escpos.js'
import { printInvoice, METHODS, getMethod, setMethod, getPaper, setPaper } from '../lib/print.js'
import { waText, waLink, pdfFromJpeg, shareFile } from '../lib/share.js'
import { Btn, Sheet } from '../ui.jsx'
import { useApp } from '../store.jsx'

const KIND = { sale: '', gift: ' (هدية)', return_deduct: ' (مرتجع)', return_replace: ' (استبدال)' }

export default function Receipt({ inv, customer, onClose, autoPrint }) {
  const { me, say } = useApp()
  const [paper, setPaperS] = useState(getPaper)
  const [method, setMethodS] = useState(getMethod)
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const T = inv.totals || {}
  const rowsArg = { rep: me?.name, customer, fmtc: egp }
  const setP = (p) => { setPaperS(p); setPaper(p) }
  const setM = (m) => { setMethodS(m); setMethod(m) }

  // الزرار الواحد: بيطبع على أي طابعة، ولو فشل بيرجع للطباعة العادية ويقولك السبب
  const print = async () => {
    setBusy(true); setErr('')
    const r = await printInvoice(inv, { rep: me?.name, customer, fmtc: egp, paper, method })
    if (r.note) setErr(r.note)
    if (r.ok && !r.note) say(r.via === 'system' ? 'فتحت الطباعة' : 'اتطبعت ✔')
    if (!r.ok) say(r.note || 'الطباعة فشلت', 'bad')
    setBusy(false)
  }
  const once = useRef(false)
  useEffect(() => { if (autoPrint && !once.current) { once.current = true; print() } }, []) // eslint-disable-line
  const wa = () => window.open(waLink(waText(inv, { fmtc: egp, customer })), '_blank')
  const pdf = async () => {
    setBusy(true)
    try {
      const c = drawReceipt(receiptRows(inv, rowsArg), PAPER[paper].dots)
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92))
      const bytes = pdfFromJpeg(new Uint8Array(await blob.arrayBuffer()), c.width, c.height, paper)
      await shareFile(new File([bytes], `فاتورة-${inv.no || 'جديدة'}.pdf`, { type: 'application/pdf' }), 'فاتورة')
    } catch (e) { if (e.name !== 'AbortError') say('تعذّرت المشاركة', 'bad') }
    setBusy(false)
  }

  return (
    <Sheet open onClose={onClose} title={inv.offline ? 'اتحفظت أوفلاين ✔' : `فاتورة ${inv.no} اتسجلت ✔`}>
      {inv.offline && <p className="text-warn text-sm mb-2">مفيش نت — الفاتورة محفوظة على الموبايل وهتتبعت أول ما النت يرجع. رقمها الرسمي هيظهر بعد المزامنة.</p>}
      <div className="rounded-xl bg-card2 p-3 text-sm space-y-1 mb-3">
        <div className="font-bold">{customer}</div>
        {(inv.lines || []).filter((l) => l.kind !== 'gift').map((l, i) => <div key={i} className="flex justify-between"><span>{l.name}{KIND[l.kind]}</span><span>{l.qty} × {egp(l.price_c)}</span></div>)}
        <hr className="border-line my-1" />
        <div className="flex justify-between"><span>قيمة الفاتورة</span><b>{egp(T.new_invoice_c)}</b></div>
        <div className="flex justify-between"><span>دين سابق</span><b>{egp(T.previous_debt_c)}</b></div>
        <div className="flex justify-between text-brand"><span>الإجمالي المستحق</span><b>{egp(T.total_due_c)}</b></div>
        <div className="flex justify-between"><span>المدفوع</span><b>{egp(T.paid_c)}</b></div>
        <div className="flex justify-between"><span>المتبقي (دين جديد)</span><b className={T.carry_over_c ? 'text-bad' : 'text-ok'}>{egp(T.carry_over_c)}</b></div>
      </div>
      <div className="flex gap-2 mb-2 items-center text-sm"><span className="text-mute">الورق:</span>
        {[58, 80].map((p) => <button key={p} onClick={() => setP(p)} className={`px-3 py-1 rounded-lg border ${paper === p ? 'bg-brand text-brand-ink border-brand font-bold' : 'border-line'}`}>{p}mm</button>)}</div>
      <div className="flex gap-1.5 mb-3 overflow-x-auto text-sm pb-1">{METHODS.map(([m, t]) => <button key={m} onClick={() => setM(m)} className={`px-3 py-1.5 rounded-full border whitespace-nowrap ${method === m ? 'bg-brand/15 border-brand text-brand font-bold' : 'border-line text-mute'}`}>{t}</button>)}</div>
      <Btn className="w-full !py-4 text-xl" onClick={print} disabled={busy}>{busy ? '...' : '🖨️ اطبع الفاتورة'}</Btn>
      {err && <p className="text-warn text-sm mt-2">⚠️ {err}</p>}
      <div className="grid grid-cols-2 gap-2 mt-2">
        <Btn kind="ok" onClick={wa} disabled={busy}>واتساب</Btn>
        <Btn kind="ghost" onClick={pdf} disabled={busy}>📄 مشاركة PDF</Btn>
      </div>
      <p className="text-[11px] text-mute mt-2">أي طابعة: بلوتوث BLE أو كابل USB. وللطابعات التانية (بلوتوث عادي/واي فاي) ثبّت تطبيق RawBT واختار «RawBT»، أو استخدم «طباعة عادية».</p>
      <Btn kind="ghost" className="w-full mt-3" onClick={onClose}>تم</Btn>

      {/* منطقة الطباعة العادية (Print CSS) */}
      <div id="print-area" dir="rtl" style={{ fontFamily: 'Cairo,Tahoma,sans-serif' }}>
        <div style={{ textAlign: 'center', fontWeight: 800, fontSize: 15 }}>شركة الكيلاني للتوريدات</div>
        <div style={{ textAlign: 'center' }}>فاتورة {inv.no || '—'} — {new Date(inv.created_at || Date.now()).toLocaleString('ar-EG-u-nu-latn')}</div>
        <div>العميل: {customer}</div><div>المندوب: {me?.name}</div><hr />
        {(inv.lines || []).filter((l) => l.kind !== 'gift').map((l, i) => <div key={i} style={{ display: 'flex', justifyContent: 'space-between' }}><span>{l.name}{KIND[l.kind]}</span><span>{l.qty}×{egp(l.price_c)}</span></div>)}<hr />
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>قيمة الفاتورة</span><span>{egp(T.new_invoice_c)}</span></div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>دين سابق</span><span>{egp(T.previous_debt_c)}</span></div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800 }}><span>الإجمالي المستحق</span><span>{egp(T.total_due_c)}</span></div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>المدفوع</span><span>{egp(T.paid_c)}</span></div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800 }}><span>المتبقي</span><span>{egp(T.carry_over_c)}</span></div><hr />
        <div style={{ textAlign: 'center' }}>شكراً لتعاملكم</div>
      </div>
    </Sheet>
  )
}
