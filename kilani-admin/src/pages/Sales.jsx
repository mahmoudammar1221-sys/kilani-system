import React, { useMemo, useState } from 'react'
import { useGet, monthOf, todayStr } from '../lib/hooks.js'
import { api, download } from '../lib/api.js'
import { egp, parseEgp, fmt } from '../lib/money.js'
import { Btn, Card, Chip, Seg, Select, Table, Field, Step } from '../ui.jsx'
import { useApp } from '../store.jsx'
import ProductLines, { bumpUse } from '../components/ProductLines.jsx'
import DocReceipt from '../components/DocReceipt.jsx'

export default function Sales() {
  const { scope } = useApp(), sp = scope === 'special'
  const [tab, setTab] = useState(sp ? 'new' : 'inv')
  const opts = sp ? [['new', '➕ فاتورة بيع خاصة'], ['inv', '🧾 الفواتير الخاصة'], ['cust', '👥 العملاء']] : [['inv', '🧾 فواتير المناديب'], ['cust', '👥 العملاء'], ['days', '🔒 تقفيل الأيام']]
  return (<div className="p-3 pb-24"><div className="mb-3 overflow-x-auto"><Seg value={tab} onChange={setTab} options={opts} /></div>
    {tab === 'new' && <SaleForm key={scope} special={sp} />}{tab === 'inv' && <Invoices />}{tab === 'cust' && <Customers />}{tab === 'days' && <Days division="sales" />}</div>)
}

// عرض/طباعة فاتورة موجودة
function usePrintInvoice() {
  const { say } = useApp(), [doc, setDoc] = useState(null)
  const open = async (id, repName) => {
    try { const d = await api('/invoices/' + id); setDoc({ title: d.invoice.kind === 'special' ? 'فاتورة بيع خاصة' : 'فاتورة', partyLabel: 'العميل', party: d.customer, rep: repName || '', no: d.invoice.no, created_at: d.invoice.created_at, lines: d.lines, totals: d.totals }) } catch (e) { say(e.message, 'bad') }
  }
  return [doc, open, () => setDoc(null)]
}

function Invoices() {
  const { say } = useApp()
  const { scope } = useApp(), kind = scope === 'special' ? 'special' : 'sales'
  const [day, setDay] = useState(todayStr()), [doc, openDoc, closeDoc] = usePrintInvoice()
  const inv = useGet('/invoices', { day, kind }), reps = useGet('/reps'), cust = useGet('/customers')
  const rn = useMemo(() => Object.fromEntries((reps.data || []).map((r) => [r.id, r.name])), [reps.data])
  const cn = useMemo(() => Object.fromEntries((cust.data || []).map((c) => [c.id, c.name])), [cust.data])
  const rows = (inv.data || []).map((i) => [i.no, i.kind === 'special' ? <Chip tone="brand">خاصة</Chip> : rn[i.rep_id] || '—', cn[i.customer_id] || i.customer_id, egp(i.gross_c), i.ret_deduct_c + i.ret_replace_c ? egp(i.ret_deduct_c + i.ret_replace_c) : '—', i.gift_value_c ? <Chip tone="warn">{egp(i.gift_value_c)}</Chip> : '—', egp(i.paid_c), i.carry_over_c ? <span className="text-bad">{egp(i.carry_over_c)}</span> : '—', i.loc_ok === false ? <Chip tone="bad">لوكيشن مختلف ({i.dist_m} م)</Chip> : i.loc_ok ? <Chip tone="ok">مظبوط</Chip> : '—', <Btn kind="ghost" className="!py-1 !px-3" onClick={() => openDoc(i.id, rn[i.rep_id])}>🖨️</Btn>, new Date(i.created_at).toLocaleDateString('ar-EG-u-nu-latn')])
  return (<div className="space-y-3"><div className="flex flex-wrap gap-2 items-center"><input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="rounded-xl bg-card2 border border-line px-3 py-1.5 text-sm" />
    <Btn kind="ghost" className="!py-1.5" onClick={() => download('/reports/export/sales', { month: day.slice(0, 7) }, `sales-${day.slice(0, 7)}.xlsx`).catch((e) => say(e.message, 'bad'))}>📥 Excel الشهر</Btn></div>
    <Table head={['الرقم', 'المندوب', 'العميل', 'الإجمالي', 'مرتجع', 'هدايا', 'المدفوع', 'المرحّل', 'اللوكيشن', 'طباعة', 'التاريخ']} rows={rows} empty="مفيش فواتير في اليوم ده" />
    {doc && <DocReceipt doc={doc} onClose={closeDoc} />}</div>)
}

// تجهيز فاتورة بيع: عادي (على مندوب ومن عربيته) أو خاص (من المخزن الرئيسي) — نفس الشاشة، خطوات واضحة
function SaleForm({ special }) {
  const { say } = useApp()
  const prods = useGet('/products'), st = useGet('/stock/main'), cust = useGet('/customers'), reps = useGet('/reps'), tg = useGet('/scope-tags')
  const mineOk = (k, id) => !!tg.data && tg.data[k].includes(id) === !!special
  const [rid, setRid] = useState(''), [cid, setCid] = useState(''), [lines, setLines] = useState({}), [payM, setPayM] = useState('all'), [paidS, setPaidS] = useState(''), [doc, setDoc] = useState(null), [busy, setBusy] = useState(false)
  const stock = useMemo(() => Object.fromEntries((st.data?.items || []).map((i) => [i.product_id, i.qty])), [st.data])
  const P = (prods.data || []).filter((p) => mineOk('product', p.id)), byId = Object.fromEntries(P.map((p) => [p.id, p]))
  const C = (cust.data || []).filter((c) => c.status === 'active' && mineOk('customer', c.id) && (special || !rid || c.rep_id === +rid))
  const cu = (cust.data || []).find((c) => c.id === +cid), mul = cu?.price_mul ?? 1
  const L = Object.entries(lines).filter(([, l]) => +l.qty > 0).map(([pid, l]) => ({ product_id: +pid, kind: 'sale', qty: Math.floor(+l.qty), ...(l.price !== '' && l.price != null && parseEgp(l.price) != null ? { price_c: parseEgp(l.price) } : {}) }))
  const unit = (l) => l.price_c ?? Math.round((byId[l.product_id]?.price_c || 0) * mul)
  const total = L.reduce((a, l) => a + l.qty * unit(l), 0)
  const paid = payM === 'all' ? total : payM === 'credit' ? 0 : paidS === '' ? null : parseEgp(paidS)
  const ready = cid && L.length && (special || rid) && paid != null && paid <= total
  const save = async () => {
    setBusy(true)
    try {
      const body = { kind: special ? 'special' : 'sales', customer_id: +cid, ...(special ? {} : { rep_id: +rid }), lines: L, pay_method: paid === 0 && total > 0 ? 'credit' : 'cash', paid_c: payM === 'all' && !special ? undefined : paid }
      const inv = await api('/invoices', { method: 'POST', body })
      bumpUse(L.map((l) => l.product_id))
      const d = await api('/invoices/' + inv.id)
      setDoc({ title: special ? 'فاتورة بيع خاصة' : 'فاتورة', partyLabel: 'العميل', party: d.customer, rep: (reps.data || []).find((r) => r.id === +rid)?.name || '', no: d.invoice.no, created_at: d.invoice.created_at, lines: d.lines, totals: d.totals })
      setLines({}); setPaidS(''); setPayM('all'); st.reload(); cust.reload()
    } catch (e) { say(e.message, 'bad') }
    setBusy(false)
  }
  return (<div className="space-y-3 pb-28">
    <Card className="p-3 text-sm text-mute">{special ? 'فاتورة بيع خاصة: للأوردرات الكبيرة والأصناف خارج المخبوزات. بتخصم من المخزن الرئيسي وبتتسجل كاش على الخزينة.' : 'فاتورة بيع عادية: بتتسجل على مندوب وبتخصم من عربيته بنفس أسعاره وقواعده، وبتظهر في فواتير المناديب.'}</Card>
    <Step n="1" title={special ? 'العميل' : 'المندوب والعميل'}>
      {!special && <Select label="المندوب" value={rid} onChange={(e) => { setRid(e.target.value); setCid('') }}><option value="">اختار مندوب</option>{(reps.data || []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>}
      <Select label="العميل" value={cid} onChange={(e) => setCid(e.target.value)}><option value="">اختار عميل</option>{C.map((c) => <option key={c.id} value={c.id}>{c.name}{c.debt_c ? ` — عليه ${egp(c.debt_c)}` : ''}</option>)}</Select></Step>
    <Step n="2" title="الأصناف" right={<Chip tone="brand">{L.length} صنف</Chip>}>
      <ProductLines products={P} lines={lines} setLines={setLines} priceLabel="السعر" hint={(p) => special ? `متاح بالمخزن: ${stock[p.id] ?? 0} — السعر ${fmt(Math.round(p.price_c * mul))}` : `السعر ${fmt(Math.round(p.price_c * mul))} (سيبه فاضي = سعر العميل)`} /></Step>
    <Step n="3" title="الدفع">
      <Seg value={payM} onChange={setPayM} options={[['all', '💵 دفع كله'], ['credit', '📒 آجل'], ['part', '✍️ جزء']]} />
      {payM === 'part' && <div className="mt-2"><Field label="المدفوع كاش (جنيه)" inputMode="decimal" value={paidS} onChange={(e) => setPaidS(e.target.value)} /></div>}
      <div className="flex justify-between text-sm mt-2"><span className="text-mute">المتبقي دين على العميل</span><b className="text-bad">{egp(Math.max(total - (paid ?? 0), 0))}</b></div></Step>
    <div className="fixed bottom-14 md:bottom-0 inset-x-0 md:right-52 z-20 bg-card border-t border-line p-3 flex items-center gap-3">
      <div className="flex-1"><div className="text-xs text-mute">{special ? 'الإجمالي' : 'الإجمالي المتوقع'}</div><div className="text-2xl font-extrabold text-brand">{egp(total)}</div></div>
      <Btn kind="ok" className="flex-1 !py-4 text-lg" disabled={busy || !ready} onClick={save}>{busy ? '...' : '✅ حفظ الفاتورة'}</Btn></div>
    {doc && <DocReceipt doc={doc} onClose={() => setDoc(null)} />}</div>)
}

function Customers() {
  const c = useGet('/customers'), tg = useGet('/scope-tags'), { scope } = useApp()
  const mine = (c.data || []).filter((x) => tg.data && tg.data.customer.includes(x.id) === (scope === 'special'))
  return <Table head={['العميل', 'الحالة', 'دين', 'رصيد']} rows={mine.map((x) => [x.name, x.status === 'pending' ? <Chip tone="warn">معلّق</Chip> : <Chip tone="ok">نشط</Chip>, x.debt_c ? <span className="text-bad">{egp(x.debt_c)}</span> : '—', x.credit_c ? egp(x.credit_c) : '—'])} />
}

export function Days({ division }) {
  const { me, say } = useApp()
  const [m, setM] = useState(monthOf()), d = useGet(`/closing/${division}/days`, { month: m }), [sel, setSel] = useState(null), [comment, setComment] = useState('')
  const canStamp = me.role === 'acc' || me.role === 'admin'
  const stamp = async () => { try { await api(`/closing/${division}/days/${sel.day}/stamp`, { method: 'POST', body: { comment: comment || null } }); say('اتختم'); setSel(null); d.reload() } catch (e) { say(e.message, 'bad') } }
  return (<div className="space-y-3"><div className="flex gap-2 items-center"><input type="month" value={m} onChange={(e) => setM(e.target.value)} className="rounded-xl bg-card2 border border-line px-3 py-1.5 text-sm" />
    <Btn kind="ghost" className="!py-1.5" onClick={() => download('/reports/export/' + (division === 'sales' ? 'sales' : 'purchases'), { month: m }, `${division}-${m}.xlsx`).catch((e) => say(e.message, 'bad'))}>📥 Excel الشهر</Btn></div>
    <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">{(d.data || []).map((x) => { const dt = new Date(x.day.slice(0, 10) + 'T12:00:00'), today = x.day.slice(0, 10) === todayStr(); return (
      <button key={x.day} onClick={() => setSel(x)} className={`rounded-xl border p-2 text-center ${today ? 'bg-yellow-400 text-black border-yellow-500' : `${x.stamped ? 'border-ok' : 'border-line'} ${sel?.day === x.day ? 'bg-brand/15' : 'bg-card'}`}`}>
        <div className="text-[10px]">{dt.toLocaleDateString('ar-EG', { weekday: 'long' })}</div>{dt.getDay() === 5 && <div className="text-[10px] font-bold">إجازة</div>}
        <div className="font-bold">{+x.day.slice(8)}</div><div className="text-[10px] text-mute">{x.count} فاتورة</div>{x.stamped && <div className="text-ok text-xs">✔</div>}{x.loc_bad > 0 && <div className="text-bad text-[10px]">📍{x.loc_bad}</div>}</button>) })}</div>
    {sel && <Card className="p-3 space-y-2"><b>{sel.day}</b><div className="text-sm">عدد: {sel.count} — إجمالي: {egp(sel.total_c)}{sel.returns_c != null && <> — مرتجع {egp(sel.returns_c)} — هدايا {egp(sel.gifts_c)}</>}</div>
      {sel.comment && <div className="text-sm text-mute">ملاحظة المحاسب: {sel.comment}</div>}
      {canStamp && !sel.stamped && <><Field label="ملاحظة (اختياري)" value={comment} onChange={(e) => setComment(e.target.value)} /><Btn kind="ok" onClick={stamp}>ختم المراجعة والاستلام</Btn></>}</Card>}</div>)
}
