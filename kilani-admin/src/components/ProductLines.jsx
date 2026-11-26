import React from 'react'
import { fmt, parseEgp } from '../lib/money.js'
// جدول أصناف بكمية وسعر (للفاتورة الخاصة والمشتريات). lines = {pid: {qty, price}}  السعر بالجنيه كنص
export default function ProductLines({ products, lines, setLines, priceLabel, hint }) {
  const set = (id, k, v) => setLines({ ...lines, [id]: { ...(lines[id] || {}), [k]: v } })
  return (<div className="space-y-2">{products.map((p) => { const l = lines[p.id] || {}; return (
    <div key={p.id} className="bg-card border border-line rounded-xl p-2.5 flex items-center gap-2">
      <div className="flex-1 min-w-0"><div className="font-bold text-sm truncate">{p.name}</div><div className="text-[11px] text-mute">{hint?.(p)}</div></div>
      <input type="number" inputMode="numeric" placeholder="كمية" value={l.qty || ''} onChange={(e) => set(p.id, 'qty', e.target.value)} className="w-20 rounded-lg bg-card2 border border-line px-2 py-2 text-center" />
      <input inputMode="decimal" placeholder={priceLabel} value={l.price ?? ''} onChange={(e) => set(p.id, 'price', e.target.value)} className="w-24 rounded-lg bg-card2 border border-line px-2 py-2 text-center" /></div>) })}</div>)
}
// يحوّل الجدول لسطور API (price → قروش). defaultC(p) = السعر الافتراضي بالقروش
export const toLines = (lines, kind, defaultC, field = 'price_c') => Object.entries(lines).filter(([, l]) => +l.qty > 0).map(([pid, l]) => {
  const c = l.price === '' || l.price == null ? defaultC(pid) : parseEgp(l.price)
  return { product_id: +pid, qty: Math.floor(+l.qty), ...(kind ? { kind } : {}), [field]: c }
})
export { fmt }
