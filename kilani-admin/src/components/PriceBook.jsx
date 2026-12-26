import React, { useState } from 'react'
import { useGet } from '../lib/hooks.js'
import { api } from '../lib/api.js'
import { parseEgp, fmt } from '../lib/money.js'
import { Btn, Field } from '../ui.jsx'
import { useApp } from '../store.jsx'

export default function PriceBook({ pid }) {
  const { say } = useApp(), d = useGet(`/products/${pid}/prices`), [edit, setEdit] = useState({ suppliers: {}, regions: {} })
  const save = async () => {
    const body = { suppliers: {}, regions: {} }
    for (const g of ['suppliers', 'regions']) for (const [id, v] of Object.entries(edit[g])) {
      const c = v.trim() === '' ? null : parseEgp(v)
      if (v.trim() !== '' && !(c > 0)) return say('فيه سعر مكتوب غلط', 'bad')
      body[g][id] = c
    }
    try { await api(`/products/${pid}/prices`, { method: 'PUT', body }); say('اتحفظت الأسعار'); setEdit({ suppliers: {}, regions: {} }); d.reload() } catch (e) { say(e.message, 'bad') }
  }
  return (<div className="pb-6 border-t border-line pt-3">{d.err && <p className="text-bad">{d.err}</p>}
    {[['suppliers', 'سعر الشراء من كل مورد'], ['regions', 'سعر البيع في كل منطقة']].map(([g, title]) => <div key={g} className="mb-3"><b>{title}</b>
      {(d.data?.[g] || []).map((x) => <Field key={x.id} label={x.name} inputMode="decimal" value={edit[g][x.id] ?? (x.value_c == null ? '' : String(fmt(x.value_c)).replace(/,/g, ''))} onChange={(e) => setEdit({ ...edit, [g]: { ...edit[g], [x.id]: e.target.value } })} />)}</div>)}
    <Btn className="w-full" onClick={save}>حفظ أسعار الموردين والمناطق</Btn></div>)
}
