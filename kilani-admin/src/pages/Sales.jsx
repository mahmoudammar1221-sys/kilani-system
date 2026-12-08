import React, { useMemo, useState } from 'react'
import { useGet, monthOf, todayStr } from '../lib/hooks.js'
import { api, download } from '../lib/api.js'
import { egp, parseEgp, fmt } from '../lib/money.js'
import { Btn, Card, Chip, Seg, Select, Table, Field } from '../ui.jsx'
import { useApp } from '../store.jsx'
import ProductLines, { toLines } from '../components/ProductLines.jsx'

export default function Sales() {
  const { scope } = useApp(), sp = scope === 'special'
  const [tab, setTab] = useState('inv')
  const opts = sp ? [['inv', 'الفواتير الخاصة'], ['special', 'فاتورة بيع خاصة'], ['cust', 'العملاء']] : [['inv', 'فواتير المناديب'], ['cust', 'العملاء'], ['days', 'تقفيل الأيام']]
  return (<div className="p-3 pb-24"><div className="mb-3 overflow-x-auto"><Seg value={tab} onChange={setTab} options={opts} /></div>
    {tab === 'inv' && <Invoices />}{tab === 'special' && <SpecialSale />}{tab === 'cust' && <Customers />}{tab === 'days' && <Days division="sales" />}</div>)
}

function Invoices() {
  const { say } = useApp()
  const { scope } = useApp(), kind = scope === 'special' ? 'special' : 'sales'
  const [day, setDay] = useState(todayStr())
  const inv = useGet('/invoices', { day, kind }), reps = useGet('/reps'), cust = useGet('/customers')
  const rn = useMemo(() => Object.fromEntries((reps.data || []).map((r) => [r.id, r.name])), [reps.data])
  const cn = useMemo(() => Object.fromEntries((cust.data || []).map((c) => [c.id, c.name])), [cust.data])
  const rows = (inv.data || []).map((i) => [i.no, i.kind === 'special' ? <Chip tone="brand">خاصة</Chip> : rn[i.rep_id] || '—', cn[i.customer_id] || i.customer_id, egp(i.gross_c), i.ret_deduct_c + i.ret_replace_c ? egp(i.ret_deduct_c + i.ret_replace_c) : '—', i.gift_value_c ? <Chip tone="warn">{egp(i.gift_value_c)}</Chip> : '—', egp(i.paid_c), i.carry_over_c ? <span className="text-bad">{egp(i.carry_over_c)}</span> : '—', i.loc_ok === false ? <Chip tone="bad">لوكيشن مختلف ({i.dist_m} م)</Chip> : i.loc_ok ? <Chip tone="ok">مظبوط</Chip> : '—'])
  return (<div className="space-y-3"><div className="flex flex-wrap gap-2 items-center"><input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="rounded-xl bg-card2 border border-line px-3 py-1.5 text-sm" />
    <Btn kind="ghost" className="!py-1.5" onClick={() => download('/reports/export/sales', { month: day.slice(0, 7) }, `sales-${day.slice(0, 7)}.xlsx`).catch((e) => say(e.message, 'bad'))}>📥 Excel الشهر</Btn></div>
    <Table head={['الرقم', 'المندوب', 'العميل', 'الإجمالي', 'مرتجع', 'هدايا', 'المدفوع', 'المرحّل', 'اللوكيشن']} rows={rows} empty="مفيش فواتير في اليوم ده" /></div>)
}

function SpecialSale() {
  const { say } = useApp()
  const prods = useGet('/products'), st = useGet('/stock/main'), cust = useGet('/customers')
  const [cid, setCid] = useState(''), [lines, setLines] = useState({}), [paidS, setPaidS] = useState(''), [done, setDone] = useState(null), [busy, setBusy] = useState(false)
  const stock = useMemo(() => Object.fromEntries((st.data?.items || []).map((i) => [i.product_id, i.qty])), [st.data])
  const P = prods.data || [], byId = Object.fromEntries(P.map((p) => [p.id, p]))
  const L = toLines(lines, 'sale', (pid) => byId[pid].price_c)
  const total = L.reduce((a, l) => a + l.qty * l.price_c, 0), paid = paidS === '' ? total : parseEgp(paidS)
  const save = async () => {
    setBusy(true)
    try {
      const inv = await api('/invoices', { method: 'POST', body: { kind: 'special', customer_id: +cid, lines: L, pay_method: paid === 0 ? 'credit' : 'cash', paid_c: paid } })
      setDone(inv); setLines({}); setPaidS(''); st.reload(); say('اتسجلت فاتورة بيع خاصة ' + inv.no)
    } catch (e) { say(e.message, 'bad') }
    setBusy(false)
  }
  return (<div className="space-y-3">
    <Card className="p-3 text-sm text-mute">فاتورة بيع خاصة: للأوردرات الكبيرة والأصناف خارج المخبوزات. بتخصم من المخزن الرئيسي وبتتسجل كاش على الخزينة، وبتظهر في لوحة الإدارة تحت «الفواتير الخاصة».</Card>
    <Select label="العميل" value={cid} onChange={(e) => setCid(e.target.value)}><option value="">اختار عميل</option>{(cust.data || []).filter((c) => c.status === 'active').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
    <ProductLines products={P} lines={lines} setLines={setLines} priceLabel="سعر البيع" hint={(p) => `متاح بالمخزن: ${stock[p.id] ?? 0} — الأساسي ${fmt(p.price_c)}`} />
    <Card className="p-3 space-y-2"><div className="flex justify-between"><span>الإجمالي</span><b>{egp(total)}</b></div>
      <Field label="المدفوع كاش (سيبه فاضي = كامل)" inputMode="decimal" value={paidS} onChange={(e) => setPaidS(e.target.value)} />
      <div className="flex justify-between text-sm"><span className="text-mute">المتبقي دين على العميل</span><b className="text-bad">{egp(Math.max(total - (paid ?? 0), 0))}</b></div>
      <Btn className="w-full" disabled={busy || !cid || !L.length || paid == null || paid > total} onClick={save}>حفظ الفاتورة الخاصة</Btn></Card>
    {done && <Chip tone="ok">آخر فاتورة: {done.no} — {egp(done.due_c)}</Chip>}</div>)
}

function Customers() {
  const c = useGet('/customers')
  return <Table head={['العميل', 'الحالة', 'دين', 'رصيد']} rows={(c.data || []).map((x) => [x.name, x.status === 'pending' ? <Chip tone="warn">معلّق</Chip> : <Chip tone="ok">نشط</Chip>, x.debt_c ? <span className="text-bad">{egp(x.debt_c)}</span> : '—', x.credit_c ? egp(x.credit_c) : '—'])} />
}

export function Days({ division }) {
  const { me, say } = useApp()
  const [m, setM] = useState(monthOf()), d = useGet(`/closing/${division}/days`, { month: m }), [sel, setSel] = useState(null), [comment, setComment] = useState('')
  const canStamp = me.role === 'acc' || me.role === 'admin'
  const stamp = async () => { try { await api(`/closing/${division}/days/${sel.day}/stamp`, { method: 'POST', body: { comment: comment || null } }); say('اتختم'); setSel(null); d.reload() } catch (e) { say(e.message, 'bad') } }
  return (<div className="space-y-3"><div className="flex gap-2 items-center"><input type="month" value={m} onChange={(e) => setM(e.target.value)} className="rounded-xl bg-card2 border border-line px-3 py-1.5 text-sm" />
    <Btn kind="ghost" className="!py-1.5" onClick={() => download('/reports/export/' + (division === 'sales' ? 'sales' : 'purchases'), { month: m }, `${division}-${m}.xlsx`).catch((e) => say(e.message, 'bad'))}>📥 Excel الشهر</Btn></div>
    <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">{(d.data || []).map((x) => (
      <button key={x.day} onClick={() => setSel(x)} className={`rounded-xl border p-2 text-center ${x.stamped ? 'border-ok' : 'border-line'} ${sel?.day === x.day ? 'bg-brand/15' : 'bg-card'}`}>
        <div className="font-bold">{+x.day.slice(8)}</div><div className="text-[10px] text-mute">{x.count} فاتورة</div>{x.stamped && <div className="text-ok text-xs">✔</div>}{x.loc_bad > 0 && <div className="text-bad text-[10px]">📍{x.loc_bad}</div>}</button>))}</div>
    {sel && <Card className="p-3 space-y-2"><b>{sel.day}</b><div className="text-sm">عدد: {sel.count} — إجمالي: {egp(sel.total_c)}{sel.returns_c != null && <> — مرتجع {egp(sel.returns_c)} — هدايا {egp(sel.gifts_c)}</>}</div>
      {sel.comment && <div className="text-sm text-mute">ملاحظة المحاسب: {sel.comment}</div>}
      {canStamp && !sel.stamped && <><Field label="ملاحظة (اختياري)" value={comment} onChange={(e) => setComment(e.target.value)} /><Btn kind="ok" onClick={stamp}>ختم المراجعة والاستلام</Btn></>}</Card>}</div>)
}
