import React, { useState } from 'react'
import { useGet } from '../lib/hooks.js'
import { api } from '../lib/api.js'
import { egp, fmt, parseEgp } from '../lib/money.js'
import { Btn, Card, Chip, Field, Select, Sheet } from '../ui.jsx'
import { useApp } from '../store.jsx'

function PriceRow({ p, rid, onDone }) {
  const { say } = useApp()
  const [v, setV] = useState(fmt(p.price_c))
  const save = async () => {
    const c = parseEgp(v); if (c == null) { say('اكتب السعر بالأرقام', 'bad'); setV(fmt(p.price_c)); return }
    if (c === p.price_c) return
    try { const r = await api(`/regions/${rid}/products/${p.product_id}`, { method: 'PUT', body: { price_c: c } }); say(r.below_cost ? 'اتحفظ — تنبيه: السعر أقل من سعر الشراء!' : 'اتحفظ', r.below_cost ? 'bad' : 'ok'); onDone() } catch (e) { say(e.message, 'bad') }
  }
  const rm = async () => { try { await api(`/regions/${rid}/products/${p.product_id}`, { method: 'DELETE' }); onDone() } catch (e) { say(e.message, 'bad') } }
  return (
    <div className="p-3 flex items-center gap-2">
      <div className="flex-1 min-w-0"><div className="font-bold truncate">{p.name} {!p.active && <Chip tone="bad">موقوف</Chip>}</div>
        <div className="text-[11px] text-mute">شراء {egp(p.cost_c)} • الهامش <span className={p.below_cost ? 'text-bad font-bold' : 'text-ok'}>{egp(p.margin_c)}</span></div></div>
      <input value={v} onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} inputMode="decimal" className={`w-24 rounded-xl bg-card2 border px-2 py-2 text-center outline-none focus:border-brand ${p.below_cost ? 'border-bad' : 'border-line'}`} />
      <button onClick={rm} className="text-bad text-xl px-1" aria-label="شيل">×</button></div>)
}

function Detail({ rid, onClose, onChange }) {
  const { say } = useApp()
  const r = useGet(`/regions/${rid}`, null, !!rid), reps = useGet('/reps'), all = useGet('/products')
  const [name, setName] = useState(null), [addPid, setAddPid] = useState(''), [addPrice, setAddPrice] = useState('')
  const D = r.data
  const refresh = () => { r.reload(); onChange() }
  const patch = async (body, msg = 'اتحفظ') => { try { const x = await api(`/regions/${rid}`, { method: 'PATCH', body }); say(x.customers_moved ? `${msg} — ${x.customers_moved} عميل راحوا للمندوب الجديد` : msg); refresh() } catch (e) { say(e.message, 'bad') } }
  const fill = async () => { try { const x = await api(`/regions/${rid}/products/fill`, { method: 'POST' }); say(x.added ? `اتضاف ${x.added} صنف بالسعر العام` : 'كل الأصناف موجودة'); refresh() } catch (e) { say(e.message, 'bad') } }
  const add = async () => {
    const c = parseEgp(addPrice); if (!addPid || c == null) return say('اختار الصنف واكتب سعر بيعه', 'bad')
    try { await api(`/regions/${rid}/products/${addPid}`, { method: 'PUT', body: { price_c: c } }); setAddPid(''); setAddPrice(''); refresh() } catch (e) { say(e.message, 'bad') }
  }
  const stop = async () => { if (!confirm('توقف المنطقة دي؟ المندوب هيتحرر، والفواتير القديمة متتأثرش.')) return; try { await api(`/regions/${rid}`, { method: 'DELETE' }); say('اتوقفت'); onChange(); onClose() } catch (e) { say(e.message, 'bad') } }
  const inReg = new Set((D?.products || []).map((p) => p.product_id))
  return (
    <Sheet open={!!rid} onClose={onClose} title={D ? D.name : '...'}>
      {r.err && <p className="text-bad">{r.err}</p>}
      {D && <div className="pb-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div className="flex gap-2 items-end"><div className="flex-1"><Field label="اسم المنطقة" value={name ?? D.name} onChange={(e) => setName(e.target.value)} /></div>
            <Btn kind="ghost" className="mb-3" disabled={name == null || name === D.name || !name.trim()} onClick={() => patch({ name: name.trim() }).then(() => setName(null))}>حفظ</Btn></div>
          <Select label="المندوب الثابت" value={D.rep_id ?? ''} onChange={(e) => patch({ rep_id: e.target.value ? Number(e.target.value) : null }, 'اتغيّر المندوب')}>
            <option value="">— بدون مندوب —</option>{reps.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></div>
        <p className="text-[11px] text-mute -mt-1 mb-3">مندوب واحد لكل منطقة. لو غيّرته، عملاء المنطقة بيروحوا للمندوب الجديد.</p>
        <div className="flex gap-2 items-end">
          <div className="flex-1"><Select label="مندوب إضافي (بديل / مساعد)" value={D.extra_rep_id ?? ''} onChange={(e) => patch({ extra_rep_id: e.target.value ? Number(e.target.value) : null }, e.target.value ? 'اتحدد المندوب الإضافي' : 'اتشال المندوب الإضافي')}>
            <option value="">— مفيش —</option>{(reps.data || []).filter((x) => x.id !== D.rep_id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></div>
          <button type="button" disabled={!D.extra_rep_id} onClick={() => patch({ extra_on: !D.extra_on }, D.extra_on ? 'اتقفل المندوب الإضافي' : 'اتفتح المندوب الإضافي')} aria-pressed={!!D.extra_on}
            className={`mb-3 min-w-20 rounded-2xl px-4 py-3 font-extrabold border ${D.extra_on ? 'bg-ok text-white border-ok' : 'bg-card2 text-mute border-line'} disabled:opacity-40`}>{D.extra_on ? 'ON' : 'OFF'}</button></div>
        <p className="text-[11px] text-mute -mt-1 mb-3">لما يبقى ON: المندوب الإضافي بيشوف أصناف وأسعار المنطقة وعملاءها ويقدر يفوتر ويحصّل. لما يبقى OFF بيفقد الوصول فورًا.</p>
        <div className="flex items-center justify-between mb-2"><h4 className="font-extrabold">أصناف المنطقة وأسعار بيعها ({D.products.length})</h4><Btn kind="ghost" className="!px-3 !py-1.5 text-sm" onClick={fill}>إضافة كل الأصناف</Btn></div>
        <Card className="divide-y divide-line">{D.products.map((p) => <PriceRow key={p.product_id + '_' + p.price_c} p={p} rid={rid} onDone={refresh} />)}
          {!D.products.length && <p className="p-4 text-center text-mute text-sm">المنطقة فاضية: المندوب مش هيشوف أي صنف. دوس «إضافة كل الأصناف» أو ضيف صنف صنف.</p>}</Card>
        <div className="mt-3 flex gap-2 items-end">
          <div className="flex-1"><Select label="ضيف صنف" value={addPid} onChange={(e) => { setAddPid(e.target.value); const p = all.data?.find((x) => String(x.id) === e.target.value); if (p) setAddPrice(fmt(p.price_c)) }}>
            <option value="">اختار...</option>{(all.data || []).filter((p) => !inReg.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
          <div className="w-24"><Field label="السعر" inputMode="decimal" value={addPrice} onChange={(e) => setAddPrice(e.target.value)} /></div>
          <Btn className="mb-3" onClick={add}>＋</Btn></div>
        <p className="text-[11px] text-mute">غيّر السعر واضغط خارج الخانة يتحفظ. الفواتير اللي اتعملت قبل كده أسعارها متتغيّرش.</p>
        {D.active && <Btn kind="bad" className="w-full mt-4" onClick={stop}>إيقاف المنطقة</Btn>}
      </div>}
    </Sheet>)
}

export default function Regions() {
  const { say } = useApp()
  const rg = useGet('/regions'), reps = useGet('/reps')
  const [open, setOpen] = useState(null), [add, setAdd] = useState(false), [name, setName] = useState(''), [rep, setRep] = useState('')
  const create = async (e) => {
    e.preventDefault()
    try { const x = await api('/regions', { method: 'POST', body: { name: name.trim(), rep_id: rep ? Number(rep) : null } }); say('اتعملت — ضيف أصنافها وأسعارها'); setAdd(false); setName(''); setRep(''); rg.reload(); setOpen(x.id) } catch (err) { say(err.message, 'bad') }
  }
  const list = rg.data || []
  const free = (reps.data || []).filter((r) => !list.some((x) => x.active && x.rep_id === r.id))
  return (
    <div className="p-3 pb-24 space-y-3">
      <div className="flex items-center justify-between"><h2 className="font-extrabold text-lg">المناطق</h2><Btn onClick={() => setAdd(true)}>＋ منطقة</Btn></div>
      <p className="text-xs text-mute">كل منطقة ليها مندوب ثابت وأصناف بأسعار بيع خاصة بيها. المندوب بيشوف أصناف وأسعار منطقته بس.</p>
      {rg.err && <p className="text-bad">{rg.err}</p>}
      <div className="grid sm:grid-cols-2 gap-2">{list.map((r) => (
        <Card key={r.id} className={`p-3 cursor-pointer ${r.active ? '' : 'opacity-50'}`} onClick={() => setOpen(r.id)}>
          <div className="flex items-center justify-between"><div className="font-extrabold">📍 {r.name}</div>{!r.active && <Chip tone="bad">موقوفة</Chip>}</div>
          <div className="mt-1 text-sm">{r.rep_name ? <>🧑‍💼 {r.rep_name}</> : <span className="text-warn">⚠ بدون مندوب</span>}</div>
          {r.extra_rep_name && <div className="mt-1 text-sm text-mute">➕ {r.extra_rep_name} <Chip tone={r.extra_on ? 'ok' : 'bad'}>{r.extra_on ? 'ON' : 'OFF'}</Chip></div>}
          <div className="mt-2 flex gap-2"><Chip>{r.products_count} صنف</Chip><Chip>{r.customers_count} عميل</Chip></div></Card>))}</div>
      {!list.length && !rg.loading && <p className="text-center text-mute py-10">مفيش مناطق. دوس «＋ منطقة».</p>}
      {free.length > 0 && <Card className="p-3 text-sm">مناديب لسه مالهمش منطقة: {free.map((r) => <Chip key={r.id} tone="warn" className="ml-1">{r.name}</Chip>)}</Card>}
      <Sheet open={add} onClose={() => setAdd(false)} title="منطقة جديدة"><form onSubmit={create} className="pb-6">
        <Field label="اسم المنطقة" value={name} onChange={(e) => setName(e.target.value)} required />
        <Select label="المندوب (اختياري دلوقتي)" value={rep} onChange={(e) => setRep(e.target.value)}><option value="">— بدون مندوب —</option>{free.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
        <Btn className="w-full">إنشاء</Btn></form></Sheet>
      {open && <Detail rid={open} onClose={() => setOpen(null)} onChange={rg.reload} />}
    </div>)
}
