import React, { useMemo, useState } from 'react'
import { useGet } from '../lib/hooks.js'
import { api } from '../lib/api.js'
import { egp, fmt, parseEgp } from '../lib/money.js'
import { Btn, Card, Chip, Field, Select, Seg, Sheet } from '../ui.jsx'
import { useApp } from '../store.jsx'
import PriceBook from '../components/PriceBook.jsx'
import Suppliers from './Suppliers.jsx'

const UNIT = { piece: 'قطعة', bag: 'كيس', tray: 'طبق / وزن' }
const EMPTY = { name: '', category_id: '', unit_type: 'piece', pieces: '', weight_g: '', cost: '', price: '', perishable: false, min_stock: '0', visible_sales: true, visible_buy: true, visible_reps: true, active: true }
const toForm = (p) => ({ name: p.name, category_id: String(p.category_id), unit_type: p.unit_type, pieces: p.pieces ?? '', weight_g: p.weight_g ?? '', cost: fmt(p.cost_c ?? 0), price: fmt(p.price_c), perishable: p.perishable, min_stock: String(p.min_stock), visible_sales: p.visible_sales, visible_buy: p.visible_buy, visible_reps: p.visible_reps, active: p.active })
const Check = ({ label, ...p }) => <label className="flex items-center gap-2 py-1"><input type="checkbox" className="w-5 h-5 accent-[var(--brand)]" {...p} />{label}</label>

function ProductsTab() {
  const { say } = useApp()
  const pr = useGet('/products', { include_inactive: true }), cats = useGet('/categories'), st = useGet('/stock/main')
  const [q, setQ] = useState(''), [sheet, setSheet] = useState(null), [f, setF] = useState(EMPTY), [newCat, setNewCat] = useState(''), [busy, setBusy] = useState(false)
  const qty = useMemo(() => Object.fromEntries((st.data?.items || []).map((i) => [i.product_id, i.qty])), [st.data])
  const catName = (id) => cats.data?.find((c) => c.id === id)?.name || '—'
  const rows = (pr.data || []).filter((p) => !q || p.name.includes(q))
  const groups = [...new Set(rows.map((p) => p.category_id))]
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const open = (p) => { setNewCat(''); setF(p ? toForm(p) : { ...EMPTY, category_id: String(cats.data?.[0]?.id ?? '') }); setSheet(p ? p.id : 'new') }

  const save = async (e) => {
    e.preventDefault(); setBusy(true)
    try {
      let cid = Number(f.category_id)
      if (f.category_id === 'new') { if (!newCat.trim()) throw new Error('اكتب اسم القسم الجديد'); cid = (await api('/categories', { method: 'POST', query: { name: newCat.trim() } })).id; cats.reload() }
      const cost = parseEgp(f.cost), price = parseEgp(f.price)
      if (cost == null || price == null) throw new Error('اكتب سعر الشراء وسعر البيع بالأرقام')
      if (f.unit_type === 'bag' && !Number(f.pieces)) throw new Error('الكيس لازم تكتب عدد القطع')
      if (f.unit_type === 'tray' && !Number(f.weight_g)) throw new Error('الطبق لازم تكتب الوزن بالجرام')
      const body = { name: f.name.trim(), category_id: cid, unit_type: f.unit_type, pieces: f.unit_type === 'bag' ? Number(f.pieces) : null, weight_g: f.unit_type === 'tray' ? Number(f.weight_g) : null,
        cost_c: cost, price_c: price, perishable: f.perishable, min_stock: Number(f.min_stock) || 0, visible_sales: f.visible_sales, visible_buy: f.visible_buy, visible_reps: f.visible_reps }
      if (sheet === 'new') await api('/products', { method: 'POST', body })
      else await api(`/products/${sheet}`, { method: 'PATCH', body: { ...body, active: f.active } })
      say('تم الحفظ'); setSheet(null); pr.reload(); st.reload()
    } catch (err) { say(err.message, 'bad') }
    setBusy(false)
  }

  return (
    <div className="p-3 pb-24 space-y-3">
      <div className="flex gap-2"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 دوّر على صنف" className="flex-1 rounded-xl bg-card2 border border-line px-3 py-2.5 outline-none focus:border-brand" /><Btn onClick={() => open(null)}>＋ صنف</Btn></div>
      <p className="text-xs text-mute">القايمة دي هي المرجع الوحيد: المبيعات والمشتريات والمناديب بيبنوا فواتيرهم عليها. سعر الشراء واحد للكل، وسعر البيع للمندوب بيتحدد من «المناطق».</p>
      {pr.err && <p className="text-bad">{pr.err}</p>}
      {groups.map((cid) => <section key={cid}><h3 className="font-extrabold mb-1.5 text-brand">{catName(cid)}</h3>
        <div className="space-y-2">{rows.filter((p) => p.category_id === cid).map((p) => {
          const n = qty[p.id] ?? 0, low = n <= p.min_stock
          return (
            <Card key={p.id} className={`p-3 cursor-pointer ${p.active ? '' : 'opacity-50'}`} onClick={() => open(p)}>
              <div className="flex items-start justify-between gap-2">
                <div><div className="font-bold">{p.name} {!p.active && <Chip tone="bad">موقوف</Chip>}</div>
                  <div className="text-xs text-mute mt-0.5">{UNIT[p.unit_type]}{p.pieces ? ` (${p.pieces} قطعة)` : ''}{p.weight_g ? ` (${p.weight_g} جم)` : ''}{p.perishable ? ' • سريع التلف' : ''}</div></div>
                <div className="text-left shrink-0"><div className="text-xs text-mute">شراء</div><b>{egp(p.cost_c ?? 0)}</b></div></div>
              <div className="mt-2 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex gap-1"><Chip tone={p.visible_sales ? 'ok' : 'mute'}>مبيعات</Chip><Chip tone={p.visible_buy ? 'ok' : 'mute'}>مشتريات</Chip><Chip tone={p.visible_reps ? 'ok' : 'mute'}>مناديب</Chip></div>
                <Chip tone={low ? 'bad' : 'ok'}>المخزن: {n}</Chip></div>
            </Card>)})}</div></section>)}
      {!rows.length && !pr.loading && <p className="text-center text-mute py-10">مفيش أصناف. دوس «＋ صنف» وابدأ.</p>}

      <Sheet open={!!sheet} onClose={() => setSheet(null)} title={sheet === 'new' ? 'صنف جديد' : 'تعديل صنف'}>
        <form onSubmit={save} className="pb-6">
          <Field label="اسم الصنف" value={f.name} onChange={set('name')} required />
          <Select label="القسم" value={f.category_id} onChange={set('category_id')} required>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}<option value="new">＋ قسم جديد...</option></Select>
          {f.category_id === 'new' && <Field label="اسم القسم الجديد" value={newCat} onChange={(e) => setNewCat(e.target.value)} />}
          <Select label="الوحدة" value={f.unit_type} onChange={set('unit_type')}>{Object.entries(UNIT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          {f.unit_type === 'bag' && <Field label="عدد القطع في الكيس" type="number" inputMode="numeric" value={f.pieces} onChange={set('pieces')} />}
          {f.unit_type === 'tray' && <Field label="الوزن بالجرام" type="number" inputMode="numeric" value={f.weight_g} onChange={set('weight_g')} />}
          <div className="grid grid-cols-2 gap-2"><Field label="سعر الشراء (ج)" inputMode="decimal" value={f.cost} onChange={set('cost')} required /><Field label="سعر البيع العام (ج)" inputMode="decimal" value={f.price} onChange={set('price')} required /></div>
          <p className="text-[11px] text-mute -mt-1 mb-3">سعر البيع العام للفواتير الخاصة بس. المندوب بيبيع بسعر منطقته.</p>
          <Field label="تنبيه لو المخزن نزل عن (كمية)" type="number" inputMode="numeric" value={f.min_stock} onChange={set('min_stock')} />
          <Check label="سريع التلف (المتبقي منه آخر اليوم بيتعدم)" checked={f.perishable} onChange={set('perishable')} />
          <div className="mt-2 mb-3"><div className="text-xs text-mute font-bold mb-1">يظهر في:</div>
            <Check label="المبيعات" checked={f.visible_sales} onChange={set('visible_sales')} /><Check label="المشتريات" checked={f.visible_buy} onChange={set('visible_buy')} /><Check label="المناديب" checked={f.visible_reps} onChange={set('visible_reps')} /></div>
          {sheet !== 'new' && <Check label="الصنف شغّال (لو وقفته يختفي من كل التطبيقات)" checked={f.active} onChange={set('active')} />}
          <Btn className="w-full mt-3" disabled={busy}>{busy ? '...' : 'حفظ'}</Btn>
          <p className="text-[11px] text-mute mt-2">تعديل الأسعار مبيأثرش على الفواتير القديمة. صنف جديد مش هيظهر للمندوب غير لما تضيفه لمنطقته.</p>
        </form>{sheet && sheet !== 'new' && <PriceBook key={sheet} pid={sheet} />}</Sheet>
    </div>)
}

// الأصناف + الموردين (الموردين وأسعار الشراء منهم بتتحكم فيها الإدارة العامة هنا)
function Cats() {
  const { say } = useApp(), c = useGet('/categories'), [open, setOpen] = useState(false)
  const run = async (id, opts) => { try { await api('/categories/' + id, opts); say('تم، حدّث الصفحة'); c.reload() } catch (e) { say(e.message, 'bad') } }
  return (<div className="px-3 pt-2"><button className="text-brand text-sm underline" onClick={() => setOpen(!open)}>تعديل أو حذف الأقسام</button>
    {open && (c.data || []).map((x) => <div key={x.id} className="flex justify-between py-1"><span>{x.name}</span><span className="flex gap-3">
      <button onClick={() => { const n = prompt('اسم القسم الجديد', x.name); if (n?.trim()) run(x.id, { method: 'PATCH', query: { name: n.trim() } }) }}>✎ تعديل</button>
      <button className="text-bad" onClick={() => confirm(`تحذف قسم «${x.name}»؟`) && run(x.id, { method: 'DELETE' })}>🗑 حذف</button></span></div>)}</div>)
}

export default function Products() {
  const [tab, setTab] = React.useState('items')
  return (<div><div className="px-3 pt-3"><Seg value={tab} onChange={setTab} options={[['items', '📦 الأصناف'], ['sup', '🏭 الموردين وأسعار الشراء']]} /></div><Cats />
    {tab === 'items' ? <ProductsTab /> : <Suppliers />}</div>)
}
