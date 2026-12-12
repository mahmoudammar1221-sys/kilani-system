import React, { useState } from 'react'
import { useGet, todayStr } from '../lib/hooks.js'
import { api, download } from '../lib/api.js'
import { egp, parseEgp, fmt } from '../lib/money.js'
import { Btn, Card, Chip, Seg, Select, Table, Field, Sheet, Step } from '../ui.jsx'
import { useApp } from '../store.jsx'
import ProductLines, { toLines, bumpUse } from '../components/ProductLines.jsx'
import DocReceipt from '../components/DocReceipt.jsx'
import { Days } from './Sales.jsx'

export default function Purchasing() {
  const { scope } = useApp(), sp = scope === 'special'
  const [tab, setTab] = useState(sp ? 'buy' : 'stock')
  const opts = sp ? [['buy', 'فاتورة شراء خاصة'], ['sup', 'الموردين']] : [['stock', 'المخزن الرئيسي'], ['buy', 'فاتورة شراء'], ['sup', 'الموردين'], ['dist', 'توزيع المناديب'], ['prod', 'الأصناف والأسعار'], ['days', 'تقفيل الأيام']]
  return (<div className="p-3 pb-24"><div className="mb-3 overflow-x-auto"><Seg value={tab} onChange={setTab} options={opts} /></div>
    {tab === 'stock' && <MainStock />}{tab === 'buy' && <Buy />}{tab === 'sup' && <Suppliers />}{tab === 'dist' && <Distribute />}{tab === 'prod' && <Products />}{tab === 'days' && <Days division="buy" />}</div>)
}

function MainStock() {
  const s = useGet('/stock/main')
  return (<div className="space-y-3">
    {!!s.data?.shortages.length && <Card className="p-3 border-bad"><b className="text-bad">⚠️ نقص في المخزن ({s.data.shortages.length})</b><div className="flex flex-wrap gap-1 mt-2">{s.data.shortages.map((x) => <Chip key={x.product_id} tone="bad">{x.name}: {x.qty} (الحد {x.min})</Chip>)}</div></Card>}
    <p className="text-xs text-mute">بيزيد بالمشتريات وبينقص باستلامات المناديب والفواتير الخاصة والهدايا والتالف.</p>
    <Table head={['الصنف', 'الرصيد', 'الحد الأدنى', 'الحالة']} rows={(s.data?.items || []).map((i) => [i.name, <b>{i.qty}</b>, i.min, i.qty <= i.min ? <Chip tone="bad">نقص</Chip> : <Chip tone="ok">كافي</Chip>])} /></div>)
}

function Buy() {
  const { say, scope } = useApp(), kind = scope === 'special' ? 'special' : 'regular'
  const prods = useGet('/products'), sup = useGet('/suppliers'), list = useGet('/purchases', { day: todayStr(), kind })
  const [sid, setSid] = useState(''), [lines, setLines] = useState({}), [paidS, setPaidS] = useState(''), [busy, setBusy] = useState(false), [doc, setDoc] = useState(null), [payM, setPayM] = useState('none')
  const sp = useGet(`/suppliers/${sid}/products`, undefined, !!sid)
  // المورد اتحدد: بنعرض أصنافه هو بأسعار الشراء منه. لو مفيش أصناف متسجّلة له بنعرض كل الأصناف.
  const mine = sid && !sp.loading && sp.data?.length ? sp.data : null
  const P = mine ? mine.map((x) => ({ id: x.product_id, name: x.name, cost_c: x.cost_c, std: x.std_cost_c })) : (prods.data || []), byId = Object.fromEntries(P.map((p) => [p.id, p]))
  const L = toLines(lines, null, (pid) => byId[pid].cost_c ?? 0, 'cost_c')
  const total = L.reduce((a, l) => a + l.qty * l.cost_c, 0), paid = payM === 'all' ? total : payM === 'none' ? 0 : paidS === '' ? null : parseEgp(paidS)
  const save = async () => {
    setBusy(true)
    try { const p = await api('/purchases', { method: 'POST', body: { kind, supplier_id: +sid, lines: L, paid_c: paid } }); bumpUse(L.map((l) => l.product_id)); setDoc({ title: kind === 'special' ? 'فاتورة شراء خاصة' : 'فاتورة شراء', partyLabel: 'المورد', party: (sup.data || []).find((s) => s.id === +sid)?.name || '', no: p.no, created_at: p.created_at, lines: L.map((l) => ({ name: byId[l.product_id]?.name || '', qty: l.qty, price_c: l.cost_c })), totals: { total_due_c: total, paid_c: paid, carry_over_c: Math.max(total - paid, 0), rest_label: 'المتبقي للمورد' } }); setLines({}); setPaidS(''); setPayM('none'); list.reload(); sup.reload() }
    catch (e) { say(e.message, 'bad') }
    setBusy(false)
  }
  return (<div className="space-y-3 pb-28">
    {kind === 'special' && <Card className="p-3 text-sm text-mute">الشراء الخاص بيدخل المخزن الرئيسي ويظهر في كارت «الشراء الخاص». فوق حد معيّن بيحتاج اعتماد الإدارة العامة.</Card>}
    <Step n="1" title="المورد">
      <Select label="المورد" value={sid} onChange={(e) => { setSid(e.target.value); setLines({}) }}><option value="">اختار مورد</option>{(sup.data || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
      {sid && !sp.loading && !mine && <p className="text-sm text-warn">المورد ده لسه مالوش أصناف متسجّلة. الإدارة بتضيفها من «الأصناف ← الموردين». لحد وقتها بتظهر كل الأصناف.</p>}
      {mine && <p className="text-sm text-mute">بتظهر أصناف المورد ده بس، وسعر الشراء المتسجّل منه. لو غيّرت السعر بيتسجّل تنبيه للإدارة.</p>}</Step>
    <Step n="2" title="الأصناف" right={<Chip tone="brand">{L.length} صنف</Chip>}>
      <ProductLines products={P} lines={lines} setLines={setLines} priceLabel="سعر الشراء" hint={(p) => (mine ? `سعر المورد ${fmt(p.cost_c ?? 0)}` : `التكلفة الحالية ${fmt(p.cost_c ?? 0)}`)} /></Step>
    <Step n="3" title="الدفع للمورد">
      <Seg value={payM} onChange={setPayM} options={[['none', '📒 آجل'], ['all', '💵 دفع كله'], ['part', '✍️ جزء']]} />
      {payM === 'part' && <div className="mt-2"><Field label="المدفوع للمورد (جنيه)" inputMode="decimal" value={paidS} onChange={(e) => setPaidS(e.target.value)} /></div>}
      <div className="flex justify-between text-sm mt-2"><span className="text-mute">المتبقي للمورد</span><b className="text-warn">{egp(Math.max(total - (paid ?? 0), 0))}</b></div></Step>
    <div className="fixed bottom-14 md:bottom-0 inset-x-0 md:right-52 z-20 bg-card border-t border-line p-3 flex items-center gap-3">
      <div className="flex-1"><div className="text-xs text-mute">الإجمالي</div><div className="text-2xl font-extrabold text-brand">{egp(total)}</div></div>
      <Btn kind="ok" className="flex-1 !py-4 text-lg" disabled={busy || !sid || !L.length || paid == null || paid > total} onClick={save}>{busy ? '...' : '✅ حفظ الفاتورة'}</Btn></div>
    {doc && <DocReceipt doc={doc} onClose={() => setDoc(null)} />}
    <h3 className="font-bold">فواتير النهارده</h3>
    <Table head={['الرقم', 'النوع', 'المورد', 'الإجمالي', 'المدفوع', 'المتبقي']} rows={(list.data || []).map((p) => [p.no, p.kind === 'special' ? <Chip tone="brand">خاصة</Chip> : 'عادية', p.supplier, egp(p.total_c), egp(p.paid_c), p.remaining_c ? <span className="text-warn">{egp(p.remaining_c)}</span> : '—'])} /></div>)
}

function Suppliers() {
  const { say, me } = useApp()
  const s = useGet('/suppliers'), [pay, setPay] = useState(null), [amt, setAmt] = useState('')
  const go = async () => { try { await api(`/suppliers/${pay.id}/pay`, { method: 'POST', body: { amount_c: parseEgp(amt) } }); say('اتسدّد'); setPay(null); setAmt(''); s.reload() } catch (e) { say(e.message, 'bad') } }
  return (<div className="space-y-3"><Table head={['المورد', 'المتبقي له', '']} rows={(s.data || []).map((x) => [x.name, <b className={x.balance_c ? 'text-warn' : 'text-ok'}>{egp(x.balance_c)}</b>, x.balance_c > 0 ? <Btn kind="ghost" className="!py-1 !px-3" onClick={() => setPay(x)}>سداد</Btn> : ''])} />
    <Sheet open={!!pay} onClose={() => setPay(null)} title={`سداد ${pay?.name}`}><p className="text-sm text-mute mb-2">المتبقي {egp(pay?.balance_c)}</p><Field label="المبلغ" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} /><Btn className="w-full" disabled={!parseEgp(amt) || parseEgp(amt) > pay?.balance_c} onClick={go}>تأكيد السداد</Btn></Sheet></div>)
}

function Distribute() {
  const { say } = useApp()
  const reps = useGet('/reps'), prods = useGet('/products'), st = useGet('/stock/main')
  const [rep, setRep] = useState(''), [lines, setLines] = useState({})
  const stock = Object.fromEntries((st.data?.items || []).map((i) => [i.product_id, i.qty]))
  const L = Object.entries(lines).filter(([, l]) => +l.qty > 0).map(([pid, l]) => ({ product_id: +pid, qty: Math.floor(+l.qty) }))
  const go = async () => { try { const r = await api('/distributions', { method: 'POST', body: { rep_id: +rep, lines: L } }); say('اتوزّع بتكلفة ' + egp(r.cost_c)); setLines({}); st.reload() } catch (e) { say(e.message, 'bad') } }
  return (<div className="space-y-3"><Select label="المندوب" value={rep} onChange={(e) => setRep(e.target.value)}><option value="">اختار مندوب</option>{(reps.data || []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
    <div className="space-y-2">{(prods.data || []).map((p) => <div key={p.id} className="bg-card border border-line rounded-xl p-2.5 flex items-center gap-2"><div className="flex-1"><div className="font-bold text-sm">{p.name}</div><div className="text-[11px] text-mute">في المخزن: {stock[p.id] ?? 0}</div></div>
      <input type="number" inputMode="numeric" placeholder="كمية" value={lines[p.id]?.qty || ''} onChange={(e) => setLines({ ...lines, [p.id]: { qty: e.target.value } })} className="w-24 rounded-lg bg-card2 border border-line px-2 py-2 text-center" /></div>)}</div>
    <Btn className="w-full" disabled={!rep || !L.length} onClick={go}>تسليم للمندوب</Btn></div>)
}

function Products() {
  const { say } = useApp()
  const p = useGet('/products'), [ed, setEd] = useState(null), [v, setV] = useState('')
  const go = async () => { try { await api(`/products/${ed.id}/price`, { method: 'PATCH', body: { price_c: parseEgp(v) } }); say('اتعدّل السعر'); setEd(null); p.reload() } catch (e) { say(e.message, 'bad') } }
  return (<div className="space-y-3"><Table head={['الصنف', 'التكلفة', 'سعر البيع', '']} rows={(p.data || []).map((x) => [x.name, egp(x.cost_c ?? 0), <b>{egp(x.price_c)}</b>, <Btn kind="ghost" className="!py-1 !px-3" onClick={() => { setEd(x); setV(fmt(x.price_c)) }}>✎ سعر</Btn>])} />
    <Sheet open={!!ed} onClose={() => setEd(null)} title={`سعر ${ed?.name}`}><Field label="السعر الجديد (جنيه)" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} autoFocus /><Btn className="w-full" disabled={parseEgp(v) == null} onClick={go}>حفظ</Btn></Sheet></div>)
}
