import React from 'react'
export const COLORS = [['#ff8a5c', '#e0452b'], ['#5cc8ff', '#2a6fd6'], ['#8ee08e', '#1f8a52'], ['#d99bff', '#8a3fd6'], ['#ffd75c', '#d99a0a'], ['#ff7fa8', '#d6336c'], ['#5cf0d0', '#12a58b'], ['#b4a7ff', '#5b4bd6'], ['#ffb36b', '#d9601a'], ['#9fd36b', '#4f9a16']]
export const ICONS = ['🏪', '☕', '🍽️', '🛒', '🏫', '🏭', '🥖', '🏥', '🏨', '⛽']
export const Store = ({ c, size = 44 }) => {
  const [a, b] = COLORS[(c.color ?? 0) % COLORS.length]
  return <div className="grid place-items-center rounded-2xl shrink-0 shadow" style={{ width: size, height: size, background: `linear-gradient(135deg,${a},${b})`, fontSize: size * 0.5 }}>{c.icon || '🏪'}</div>
}
export const Btn = ({ kind = 'brand', className = '', ...p }) => {
  const k = { brand: 'bg-brand text-brand-ink', ghost: 'bg-card2 text-ink border border-line', ok: 'bg-ok text-white', bad: 'bg-bad text-white' }[kind]
  return <button {...p} className={`rounded-xl px-4 py-3 font-bold active:scale-[.98] transition disabled:opacity-40 ${k} ${className}`} />
}
export const Card = ({ className = '', ...p }) => <div {...p} className={`bg-card border border-line rounded-2xl ${className}`} />
export const Chip = ({ tone = 'mute', children, className = '' }) => {
  const t = { mute: 'bg-card2 text-mute', ok: 'bg-ok/15 text-ok', bad: 'bg-bad/15 text-bad', warn: 'bg-warn/15 text-warn', brand: 'bg-brand/15 text-brand' }[tone]
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${t} ${className}`}>{children}</span>
}
export const Sheet = ({ open, onClose, title, children }) => !open ? null : (
  <div className="fixed inset-0 z-50 flex items-end bg-black/60" onClick={onClose}>
    <div className="w-full max-h-[90dvh] overflow-auto bg-card rounded-t-3xl p-4 safe-b" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between mb-3"><h3 className="font-extrabold text-lg">{title}</h3><button onClick={onClose} className="text-mute text-2xl leading-none px-2">×</button></div>
      {children}
    </div>
  </div>)
export const Field = ({ label, ...p }) => (
  <label className="block mb-3"><span className="text-xs text-mute font-bold">{label}</span>
    <input {...p} className="mt-1 w-full rounded-xl bg-card2 border border-line px-3 py-3 outline-none focus:border-brand" /></label>)
export const Stat = ({ label, value, tone = '', sub }) => (
  <div className="bg-card border border-line rounded-2xl p-3"><div className="text-xs text-mute">{label}</div>
    <div className={`text-xl font-extrabold mt-1 ${tone}`}>{value}</div>{sub && <div className="text-[11px] text-mute mt-0.5">{sub}</div>}</div>)
export const Seg = ({ value, onChange, options }) => (
  <div className="inline-flex rounded-xl overflow-hidden border border-line text-sm">{options.map(([k, t]) => <button key={k} onClick={() => onChange(k)} className={`px-3 py-1.5 ${value === k ? 'bg-brand text-brand-ink font-bold' : 'text-mute'}`}>{t}</button>)}</div>)
export const Table = ({ head, rows, empty = 'مفيش بيانات' }) => (
  <div className="overflow-x-auto bg-card border border-line rounded-2xl"><table className="w-full text-sm">
    <thead><tr className="text-mute text-xs">{head.map((h, i) => <th key={i} className="text-right font-semibold p-2.5 whitespace-nowrap">{h}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className="p-2.5 whitespace-nowrap">{c}</td>)}</tr>)}
      {!rows.length && <tr><td colSpan={head.length} className="p-4 text-center text-mute">{empty}</td></tr>}</tbody></table></div>)
export const Select = ({ label, children, ...p }) => (
  <label className="block mb-3"><span className="text-xs text-mute font-bold">{label}</span>
    <select {...p} className="mt-1 w-full rounded-xl bg-card2 border border-line px-3 py-3 outline-none focus:border-brand">{children}</select></label>)

// خطوة مرقّمة في شاشة التجهيز (عشان المستخدم يعرف هو فين)
export const Step = ({ n, title, children, right }) => (
  <section className="bg-card border border-line rounded-2xl p-3">
    <div className="flex items-center gap-2 mb-2"><span className="w-7 h-7 rounded-full bg-brand text-brand-ink grid place-items-center font-extrabold text-sm">{n}</span><h3 className="font-extrabold flex-1">{title}</h3>{right}</div>
    {children}</section>)
