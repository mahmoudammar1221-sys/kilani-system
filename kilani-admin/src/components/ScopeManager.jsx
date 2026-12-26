import React, { useState } from 'react'
import { useGet } from '../lib/hooks.js'
import { api } from '../lib/api.js'
import { Card, Seg } from '../ui.jsx'
import { useApp } from '../store.jsx'

export default function ScopeManager() {
  const { say } = useApp(), [kind, setKind] = useState('product')
  const tg = useGet('/scope-tags'), lists = { product: useGet('/products'), supplier: useGet('/suppliers'), customer: useGet('/customers') }
  const flip = async (id, special) => { try { await api('/scope-tags', { method: 'PUT', query: { kind, item_id: id, special } }); tg.reload() } catch (e) { say(e.message, 'bad') } }
  return (<div className="px-3 pb-3"><Card className="p-3"><b className="block mb-2">⭐ تحديد الشغل الخاص (المتعلّم = خاص، والباقي عادي)</b>
    <Seg value={kind} onChange={setKind} options={[['product', 'الأصناف'], ['supplier', 'الموردين'], ['customer', 'العملاء']]} />
    <div className="max-h-72 overflow-auto mt-2">{(lists[kind].data || []).map((x) => <label key={x.id} className="flex justify-between py-2 border-b border-line"><span>{x.name}</span>
      <input type="checkbox" className="w-5 h-5" disabled={!tg.data} checked={!!tg.data?.[kind].includes(x.id)} onChange={(e) => flip(x.id, e.target.checked)} /></label>)}</div></Card></div>)
}
