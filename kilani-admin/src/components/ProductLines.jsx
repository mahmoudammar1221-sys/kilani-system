import React, { useMemo, useState } from 'react'
import { fmt, parseEgp } from '../lib/money.js'
import { norm, parseVoice } from '../lib/voice.js'
import VoiceSheet from './VoiceSheet.jsx'

// جدول أصناف بكمية وسعر (فاتورة خاصة / عادية / مشتريات). lines = {pid: {qty, price}}  السعر بالجنيه كنص
// بحث فوري + إدخال صوتي + أزرار +/− + كتابة الكمية مباشرة. المختار فوق، وبعده الأكثر استخداماً.
const KEY = 'kl_adm_usage'
const usage = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} } }
export const bumpUse = (ids) => { try { const u = usage(); ids.forEach((i) => { u[i] = (u[i] || 0) + 1 }); localStorage.setItem(KEY, JSON.stringify(u)) } catch {} }

export default function ProductLines({ products, lines, setLines, priceLabel, hint }) {
  const [q, setQ] = useState(''), [voice, setVoice] = useState(false), [u] = useState(usage)
  const set = (id, k, v) => setLines((cur) => ({ ...cur, [id]: { ...(cur[id] || {}), [k]: v } }))
  const qty = (id) => +(lines[id]?.qty || 0)
  const step = (id, d) => set(id, 'qty', String(Math.max(0, qty(id) + d)))
  const shown = useMemo(() => {
    const t = norm(q).split(' ').filter(Boolean)
    const f = products.filter((p) => t.every((x) => norm(p.name).includes(x)))
    return f.sort((a, b) => (qty(b.id) > 0) - (qty(a.id) > 0) || (u[b.id] || 0) - (u[a.id] || 0) || a.name.localeCompare(b.name, 'ar'))
  }, [products, q, lines]) // eslint-disable-line
  const picked = products.filter((p) => qty(p.id) > 0).length
  const applyVoice = (text) => {
    const r = parseVoice(text, { products })
    setLines((cur) => {
      const n = { ...cur }
      Object.entries(r.items).forEach(([pid, v]) => { n[pid] = { ...(n[pid] || {}), qty: String(v) } })
      Object.entries(r.px).forEach(([pid, c]) => { n[pid] = { ...(n[pid] || {}), price: fmt(c) } })
      return n
    })
    setVoice(false)
  }
  return (<div className="space-y-2">
    <div className="sticky top-0 z-10 bg-bg/95 backdrop-blur py-1 flex gap-2">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 ابحث عن صنف" className="flex-1 min-w-0 rounded-xl bg-card2 border border-line focus:border-brand px-3 py-2.5 outline-none" />
      <button onClick={() => setVoice(true)} className="px-4 rounded-xl bg-brand text-brand-ink font-bold">🎙️ صوت</button></div>
    <div className="text-xs text-mute">{picked ? `اتحدد ${picked} صنف` : 'ابحث، أو اضغط + ، أو اكتب الكمية، أو قول الأصناف بالصوت'}</div>
    {shown.map((p) => { const l = lines[p.id] || {}, on = qty(p.id) > 0; return (
      <div key={p.id} className={`rounded-xl p-2.5 flex items-center gap-2 border ${on ? 'border-brand bg-brand/10' : 'border-line bg-card'}`}>
        <div className="flex-1 min-w-0"><div className="font-bold text-sm truncate">{p.name}</div><div className="text-[11px] text-mute truncate">{hint?.(p)}</div></div>
        <div className="flex items-center rounded-lg border border-line overflow-hidden">
          <button onClick={() => step(p.id, -1)} className="w-9 h-10 bg-card2 text-bad text-xl font-bold">−</button>
          <input type="number" inputMode="numeric" placeholder="0" value={l.qty || ''} onChange={(e) => set(p.id, 'qty', e.target.value)} className="w-14 h-10 bg-card2 text-center font-bold outline-none" />
          <button onClick={() => step(p.id, 1)} className="w-9 h-10 bg-card2 text-ok text-xl font-bold">+</button></div>
        <input inputMode="decimal" placeholder={priceLabel} value={l.price ?? ''} onChange={(e) => set(p.id, 'price', e.target.value)} className="w-20 rounded-lg bg-card2 border border-line px-2 py-2 text-center text-sm" /></div>) })}
    {!shown.length && <p className="text-center text-mute py-4">مفيش صنف بالاسم ده</p>}
    <VoiceSheet open={voice} onClose={() => setVoice(false)} onText={applyVoice} hint="قول مثلاً: «عيش بلدي خمسين وشامي عشرين» أو اكتبها" /></div>)
}
// يحوّل الجدول لسطور API (price → قروش). defaultC(p) = السعر الافتراضي بالقروش
export const toLines = (lines, kind, defaultC, field = 'price_c') => Object.entries(lines).filter(([, l]) => +l.qty > 0).map(([pid, l]) => {
  const c = l.price === '' || l.price == null ? defaultC(pid) : parseEgp(l.price)
  return { product_id: +pid, qty: Math.floor(+l.qty), ...(kind ? { kind } : {}), [field]: c }
})
export { fmt }
