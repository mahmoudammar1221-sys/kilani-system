import React, { useMemo, useState } from 'react'
import { useGet } from '../lib/hooks.js'
import { api } from '../lib/api.js'
import { egp, fmt, parseEgp } from '../lib/money.js'
import { Btn, Card, Chip, Field, Seg, Sheet, Table } from '../ui.jsx'
import { useApp } from '../store.jsx'

// الموردين: الإدارة بس. كل مورد له أصنافه وسعر الشراء منه. موظف المشتريات بيشوف أصناف المورد اللي اختاره بس.
export default function Suppliers() {
  const { say } = useApp()
  const sup = useGet('/suppliers'), cmp = useGet('/suppliers-compare')
  const [view, setView] = useState('list'), [name, setName] = useState(''), [ed, setEd] = useState(null)
  const add = async () => { try { await api('/suppliers', { method: 'POST', body: { name } }); setName(''); sup.reload(); say('اتضاف المورد') } catch (e) { say(e.message, 'bad') } }
  return (<div className="p-3 pb-24 space-y-3">
    <Seg value={view} onChange={setView} options={[['list', 'الموردين'], ['cmp', 'مقارنة الأسعار']]} />
    {view === 'list' && <>
      <Card className="p-3"><div className="flex gap-2 items-end"><div className="flex-1"><Field label="مورد جديد" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <Btn className="mb-3" disabled={name.trim().length < 2} onClick={add}>إضافة</Btn></div></Card>
      <div className="space-y-2">{(sup.data || []).map((s) => (
        <Card key={s.id} className="p-3 flex items-center justify-between gap-2 cursor-pointer" onClick={() => setEd(s)}>
          <div><div className="font-bold">🏭 {s.name}</div><div className="text-xs text-mute mt-1">{s.products ? `${s.products} صنف` : 'لسه مفيش أصناف'} — له {egp(s.balance_c)}</div></div>
          <span className="text-brand text-sm">أصناف وأسعار ‹</span></Card>))}
        {sup.data && !sup.data.length && <p className="text-center text-mute py-6">مفيش موردين لسه. اكتب اسم أول مورد وادوس إضافة.</p>}</div></>}
    {view === 'cmp' && <Compare data={cmp.data || []} />}
    {ed && <Editor sup={ed} onClose={(changed) => { setEd(null); if (changed) { sup.reload(); cmp.reload() } }} />}
  </div>)
}

function Compare({ data }) {
  const multi = data.filter((x) => x.suppliers.length > 1)
  return (<div className="space-y-2">
    <Card className="p-3 text-sm text-mute">الصنف الواحد ممكن يتورّد من أكتر من مورد بأسعار مختلفة. هنا بتشوف أرخص مورد لكل صنف. من غير ما تكرّر الصنف ولا تلخبط المخزن: الصنف واحد، وكل مورد له سعره.</Card>
    {multi.length === 0 && <p className="text-center text-mute py-6">مفيش صنف عند أكتر من مورد لسه.</p>}
    {multi.map((x) => (<Card key={x.product_id} className="p-3"><div className="font-bold mb-2">{x.name}</div>
      <div className="space-y-1">{x.suppliers.map((s) => (<div key={s.supplier_id} className="flex justify-between text-sm"><span>{s.name} {s.supplier_id === x.cheapest_id && <Chip tone="ok">الأرخص</Chip>}</span><b>{egp(s.cost_c)}</b></div>))}</div></Card>))}
  </div>)
}

function Editor({ sup, onClose }) {
  const { say } = useApp()
  const prods = useGet('/products', { include_inactive: false }), cur = useGet(`/suppliers/${sup.id}/products`)
  const [vals, setVals] = useState(null), [q, setQ] = useState(''), [busy, setBusy] = useState(false), [nm, setNm] = useState(sup.name)
  const init = useMemo(() => (cur.data ? Object.fromEntries(cur.data.map((x) => [x.product_id, fmt(x.cost_c)])) : null), [cur.data])
  const v = vals ?? init ?? {}
  const rows = (prods.data || []).filter((p) => !q || p.name.includes(q))
  const on = (id) => Object.prototype.hasOwnProperty.call(v, id)
  const toggle = (p) => { const n = { ...v }; if (on(p.id)) delete n[p.id]; else n[p.id] = fmt(p.cost_c ?? 0); setVals(n) }
  const bad = Object.values(v).some((x) => parseEgp(x) == null)
  const save = async () => {
    setBusy(true)
    try {
      if (nm.trim() !== sup.name) await api(`/suppliers/${sup.id}`, { method: 'PATCH', body: { name: nm.trim() } })
      await api(`/suppliers/${sup.id}/products`, { method: 'PUT', body: { items: Object.entries(v).map(([pid, c]) => ({ product_id: +pid, cost_c: parseEgp(c) })) } })
      say('اتحفظ'); onClose(true)
    } catch (e) { say(e.message, 'bad') }
    setBusy(false)
  }
  return (<Sheet open onClose={() => onClose(false)} title={`🏭 ${sup.name}`}>
    <Field label="اسم المورد" value={nm} onChange={(e) => setNm(e.target.value)} />
    <p className="text-sm text-mute mb-2">علّم على الأصناف اللي بيوردها المورد ده واكتب سعر الشراء منه (جنيه).</p>
    <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="دوّر على صنف" className="w-full mb-2 rounded-xl bg-card2 border border-line px-3 py-2 outline-none" />
    <div className="space-y-1.5">{rows.map((p) => (
      <div key={p.id} className={`flex items-center gap-2 rounded-xl border p-2 ${on(p.id) ? 'border-brand bg-brand/10' : 'border-line'}`}>
        <input type="checkbox" className="w-6 h-6 accent-[var(--brand)]" checked={on(p.id)} onChange={() => toggle(p)} />
        <div className="flex-1 min-w-0 text-sm font-bold truncate">{p.name}</div>
        {on(p.id) && <input inputMode="decimal" value={v[p.id]} onChange={(e) => setVals({ ...v, [p.id]: e.target.value })} className="w-24 rounded-lg bg-card2 border border-line px-2 py-1.5 text-center" />}
      </div>))}</div>
    <div className="sticky bottom-0 bg-card pt-3"><Btn className="w-full" disabled={busy || bad || nm.trim().length < 2} onClick={save}>{busy ? '...' : `حفظ (${Object.keys(v).length} صنف)`}</Btn></div>
  </Sheet>)
}
