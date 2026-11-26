import React, { useRef, useState } from 'react'
import { egp } from '../lib/money.js'
import { receiptRows, drawReceipt, receiptBytes, btSend, btSupported, PAPER } from '../lib/escpos.js'
import { waText, waLink, pdfFromJpeg, shareFile } from '../lib/share.js'
import { Btn, Sheet } from '../ui.jsx'
import { useApp } from '../store.jsx'

const KIND = { sale: '', gift: ' (هدية)', return_deduct: ' (مرتجع)', return_replace: ' (استبدال)' }

export default function Receipt({ inv, customer, onClose }) {
  const { me, say } = useApp()
  const [paper, setPaper] = useState(() => { try { return +localStorage.getItem('kl_paper') || 58 } catch { return 58 } })
  const [busy, setBusy] = useState(false)
  const T = inv.totals || {}
  const rowsArg = { rep: me?.name, customer, fmtc: egp }
  const setP = (p) => { setPaper(p); try { localStorage.setItem('kl_paper', p) } catch {} }

  const print = () => {
    let st = document.getElementById('pg'); if (!st) { st = document.createElement('style'); st.id = 'pg'; document.head.appendChild(st) }
    st.textContent = `@page{size:${paper}mm auto;margin:2mm}#print-area{width:${paper - 4}mm!important}`
    window.print()
  }
  const bt = async () => {
    setBusy(true)
    try { await btSend(receiptBytes(receiptRows(inv, rowsArg), paper)); say('اتطبعت') } catch (e) { say(e.message || 'فشلت الطباعة بالبلوتوث', 'bad') }
    setBusy(false)
  }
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
      <div className="flex gap-2 mb-3 items-center text-sm"><span className="text-mute">عرض الورق:</span>
        {[58, 80].map((p) => <button key={p} onClick={() => setP(p)} className={`px-3 py-1 rounded-lg border ${paper === p ? 'bg-brand text-brand-ink border-brand font-bold' : 'border-line'}`}>{p}mm</button>)}</div>
      <div className="grid grid-cols-2 gap-2">
        <Btn onClick={print} disabled={busy}>🖨️ طباعة</Btn>
        <Btn kind="ok" onClick={wa} disabled={busy}>واتساب</Btn>
        <Btn kind="ghost" onClick={pdf} disabled={busy}>📄 مشاركة PDF</Btn>
        {btSupported() ? <Btn kind="ghost" onClick={bt} disabled={busy}>🔵 طابعة بلوتوث</Btn> : <div className="text-xs text-mute self-center">البلوتوث مش مدعوم في المتصفح ده (أندرويد كروم بس)</div>}
      </div>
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
