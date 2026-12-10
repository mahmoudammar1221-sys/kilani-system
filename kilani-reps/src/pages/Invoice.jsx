import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../store.jsx'
import { api, ApiError } from '../lib/api.js'
import { enqueue, uuid } from '../lib/queue.js'
import { computeInvoice, priceDevPct, stockLeft } from '../lib/calc.js'
import { egp, fmt, parseEgp } from '../lib/money.js'
import { getFix, haversine, cairoToday, TOLERANCE_M } from '../lib/geo.js'
import { parseVoice, norm } from '../lib/voice.js'
import { rank, suggest, getUsage, bumpUsage } from '../lib/search.js'
import { Store, Chip, Btn, Sheet } from '../ui.jsx'
import Receipt from '../components/Receipt.jsx'
import Assistant from '../components/Assistant.jsx'
import { iconOf, colorOf, speak, sayMoney } from '../lib/icons.js'

const MODES = [['sale', 'بيع'], ['gift', 'هدية'], ['return', 'مرتجع']]
const KINDS = ['sale', 'gift', 'return_deduct', 'return_replace']
const KIND_T = { gift: 'هدية', return_deduct: 'مرتجع خصم', return_replace: 'استبدال' }
const kindOf = (mode, r) => (mode === 'return' ? r?.rk || 'return_deduct' : mode)
const NEEDS_STOCK = ['sale', 'gift', 'return_replace']
const effPrice = (p, row, mul) => row?.price_c ?? Math.round(p.price_c * mul)

export default function Invoice({ customer: cust, onBack, prefill }) {
  const { products, lists, stock, me, say, load, setPending } = useApp()
  const [rows, setRows] = useState({})            // {pid: {sale,gift,return_deduct,return_replace, price_c?}}
  const [mode, setMode] = useState('sale')
  const [list, setList] = useState(null), [q, setQ] = useState('')
  const [payM, setPayM] = useState('cash'), [paidS, setPaidS] = useState('')
  const [existing, setExisting] = useState(null), [loaded, setLoaded] = useState(false)
  const [fix, setFix] = useState(null)
  const [entry, setEntry] = useState('type'), [usage] = useState(() => getUsage(cust.id)), qRef = useRef(null)
  const [retKind, setRetKind] = useState('return_deduct'), [qty, setQtyPad] = useState(null), [pad, setPad] = useState(false), [last, setLast] = useState(null)
  const [voice, setVoice] = useState(false), [busy, setBusy] = useState(false), [done, setDone] = useState(null), [editPx, setEditPx] = useState(null)
  const mul = cust.price_mul ?? 1
  const byId = useMemo(() => Object.fromEntries(products.map((p) => [p.id, p])), [products])

  useEffect(() => { getFix().then(setFix) }, [])
  useEffect(() => { // لو في فاتورة النهارده للمحل ده، نفتحها للتعديل
    let off = false
    ;(async () => {
      try {
        const l = await api('/invoices', { query: { day: cairoToday(), customer_id: cust.id } })
        const last = [...l].sort((a, b) => b.id - a.id)[0]
        if (last && !off) {
          const d = await api('/invoices/' + last.id)
          const r = {}
          d.lines.forEach((x) => { r[x.product_id] ??= {}; r[x.product_id][x.kind] = (r[x.product_id][x.kind] || 0) + x.qty; if (x.kind === 'sale') r[x.product_id].price_c = x.price_c })
          setRows(r); setExisting({ ...last, ...d.invoice, lines: d.lines })
          const tot = d.invoice.due_c + d.invoice.previous_debt_c, pd = d.invoice.paid_c
          setPayM(pd === tot ? 'cash' : pd === 0 ? 'credit' : 'custom'); setPaidS(fmt(pd))
        }
      } catch { /* أوفلاين: فاتورة جديدة */ }
      if (!off) setLoaded(true)
    })()
    return () => { off = true }
  }, [cust.id])

  useEffect(() => { // آخر فاتورة قبل النهارده للمحل (لزرار «زي آخر مرة»)
    let off = false
    api('/invoices', { query: { customer_id: cust.id, limit: 5 } }).then(async (l) => { const o = [...l].filter((x) => x.day !== cairoToday()).sort((a, b) => b.id - a.id)[0]; if (o && !off) { const d = await api('/invoices/' + o.id); if (!off) setLast(d.lines.filter((x) => x.kind === 'sale')) } }).catch(() => {})
    return () => { off = true }
  }, [cust.id])
  const repeatLast = () => { const r = {}; (last || []).forEach((x) => { const a = stock[x.product_id] ?? 0, q = Math.min(x.qty, a); if (q > 0 && byId[x.product_id]) r[x.product_id] = { sale: q } }); setRows(r); say(Object.keys(r).length ? 'اتحطت أصناف آخر مرة — عدّل لو محتاج' : 'مفيش رصيد من أصناف آخر مرة', Object.keys(r).length ? 'ok' : 'bad') }
  // رصيد العربية بعد إضافة كميات الفاتورة القديمة (لأنها بتتخصم عند التعديل)
  const avail = (pid) => (stock[pid] ?? 0) + (existing ? (existing.lines || []).filter((l) => l.product_id === pid && NEEDS_STOCK.includes(l.kind)).reduce((a, l) => a + l.qty, 0) : 0)

  const lines = useMemo(() => {
    const out = []
    for (const [pid, r] of Object.entries(rows)) for (const k of KINDS) if (r[k] > 0) {
      const p = byId[pid]; if (p) out.push({ product_id: +pid, name: p.name, kind: k, qty: r[k], price_c: effPrice(p, r, mul), edited: r.price_c != null })
    }
    return out
  }, [rows, byId, mul])

  const prev = existing ? existing.previous_debt_c : cust.debt_c
  const credit = existing ? (cust.credit_c || 0) + (existing.credit_used_c || 0) - (existing.credit_added_c || 0) : cust.credit_c || 0
  const paidC = paidS === '' ? null : parseEgp(paidS)
  const calc = useMemo(() => computeInvoice(lines, { credit_c: credit, previous_debt_c: prev, paid_c: payM === 'credit' ? 0 : payM === 'custom' ? (paidC ?? 0) : null, pay_method: payM === 'credit' ? 'credit' : 'cash' }), [lines, credit, prev, paidC, payM])

  const setQty = (pid, kind, qty) => {
    qty = Math.max(0, Math.floor(qty) || 0)
    const r = { ...(rows[pid] || {}) }
    if (NEEDS_STOCK.includes(kind)) {
      const other = NEEDS_STOCK.filter((k) => k !== kind).reduce((a, k) => a + (r[k] || 0), 0)
      const max = Math.max(avail(pid) - other, 0)
      if (qty > max) { say(`المتاح في العربية ${max} بس`, 'bad'); qty = max }
    }
    r[kind] = qty
    setRows({ ...rows, [pid]: r })
  }

  const flags = useMemo(() => {
    const f = []
    lines.filter((l) => l.kind === 'sale').forEach((l) => { const base = Math.round(byId[l.product_id].price_c * mul), d = priceDevPct(base, l.price_c); if (d > me.price_limit_pct + 1e-9) f.push(`سعر «${l.name}» انحرف ${d.toFixed(0)}% (حدك ${me.price_limit_pct}%)`) })
    if (calc.gift > me.gift_limit_c) f.push(`الهدايا ${egp(calc.gift)} أكبر من حدك ${egp(me.gift_limit_c)}`)
    return f
  }, [lines, calc.gift, me, byId, mul])

  const dist = fix && cust.lat != null ? haversine(fix.lat, fix.lng, cust.lat, cust.lng) : null
  const pool = products.filter((p) => !list || list.product_ids.includes(p.id))
  const shown = rank(pool, q, usage)
  const hint = q.trim() && !shown.length ? suggest(pool, q, usage) : null
  const quickAdd = () => { // Enter: لو في صنف واحد بس مطابق، زوّده واحد وفضّي البحث
    if (shown.length >= 1 && q.trim()) { const p = shown[0], k = kindOf(mode, rows[p.id]); setQty(p.id, k, ((rows[p.id] || {})[k] || 0) + 1); setQ(''); qRef.current?.focus() }
  }

  const applyVoice = (text, parsed) => {
    if (!parsed && /^(احفظ|احفظها|خلص|خلصها|خلصه|تمام احفظ|سجل|سجلها)$/.test(norm(text))) { setVoice(false); return save() }
    const r = parsed || parseVoice(text, { products, customers: [] })
    const nr = { ...rows }
    const put = (src, kind) => Object.entries(src).forEach(([pid, qty]) => {
      const cur = { ...(nr[pid] || {}) }; let q2 = qty
      if (NEEDS_STOCK.includes(kind)) { const other = NEEDS_STOCK.filter((k) => k !== kind).reduce((a, k) => a + (cur[k] || 0), 0), max = Math.max(avail(+pid) - other, 0); if (q2 > max) { r.flags.push(`«${byId[pid].name}» المتاح ${max} بس`); q2 = max } }
      cur[kind] = q2; nr[pid] = cur
    })
    put(r.items, 'sale'); put(r.gifts, 'gift'); put(r.rets, 'return_deduct')
    Object.entries(r.px).forEach(([pid, c]) => { nr[pid] = { ...(nr[pid] || {}), price_c: c } })
    setRows(nr); if (r.pay) setPayM(r.pay); if (r.paid != null) { setPayM('custom'); setPaidS(fmt(r.paid)) }
    r.flags.forEach((f) => say(f, 'bad')); if (!r.flags.length) say('تمام، راجع الأصناف'); setVoice(false)
  }

  // الروبوت: المسودة الحالية للسيرفر، ورد الروبوت بيتدمج هنا (بيتحفظ أي تعديل يدوي على السعر)
  const linesRef = useRef(lines); linesRef.current = lines
  const payRef = useRef(null)
  const draftCtx = useMemo(() => ({
    customer: cust,
    getDraft: () => linesRef.current.map((l) => ({ product: l.name, qty: l.qty, kind: l.kind })),
    onApply: (payload, summary) => {
      setRows((old) => {
        const nr = {}
        for (const l of payload.lines || []) {
          if (!byId[l.product_id]) continue
          const r = (nr[l.product_id] ??= {}); r[l.kind] = (r[l.kind] || 0) + l.qty
          if (old[l.product_id]?.price_c != null) r.price_c = old[l.product_id].price_c
        }
        return nr
      })
      const pd = summary?.paid
      if (pd === 'none') { setPayM('credit'); setPaidS('0') }
      else if (pd != null && pd !== 'all' && pd !== '') { setPayM('custom'); setPaidS(fmt(payload.paid_c)) }
    },
  }), [cust, byId]) // eslint-disable-line

  const appliedPre = useRef(false)
  useEffect(() => { if (prefill && loaded && !appliedPre.current) { appliedPre.current = true; applyVoice(null, prefill) } }, [loaded]) // eslint-disable-line
  const save = async () => {
    if (!lines.length) return say('الفاتورة فاضية', 'bad')
    if (calc.over) return say('المدفوع أكبر من الإجمالي المستحق', 'bad')
    setBusy(true)
    const fx = (await getFix(5000)) || fix   // GPS لحظة الحفظ
    const body = { client_uuid: existing ? undefined : uuid(), kind: 'sales', customer_id: cust.id, pay_method: calc.paid === 0 && calc.total_due > 0 ? 'credit' : 'cash', paid_c: calc.paid,
      lat: fx?.lat, lng: fx?.lng, acc_m: fx?.acc_m,
      lines: lines.map((l) => ({ product_id: l.product_id, kind: l.kind, qty: l.qty, ...(l.edited ? { price_c: l.price_c } : {}) })) }
    const view = (inv, extra = {}) => ({ ...inv, lines, totals: { new_invoice_c: calc.due, previous_debt_c: calc.previous_debt_c, total_due_c: calc.total_due, paid_c: calc.paid, carry_over_c: calc.carry_over }, ...extra })
    try {
      const inv = await api(existing ? '/invoices/' + existing.id : '/invoices', { method: existing ? 'PUT' : 'POST', body })
      setDone(view(inv, { totals: { new_invoice_c: inv.due_c, previous_debt_c: inv.previous_debt_c, total_due_c: inv.due_c + inv.previous_debt_c, paid_c: inv.paid_c, carry_over_c: inv.carry_over_c } }))
      bumpUsage(lines, cust.id); load()
    } catch (e) {
      if (e instanceof ApiError && e.status === 0 && !existing) { enqueue(body); bumpUsage(lines, cust.id); setPending((n) => n + 1); setDone(view({ offline: true, created_at: new Date().toISOString() })) }
      else say(e.message, 'bad')   // 409 نقص مخزون / يوم مقفول ... الخ برسالة عربي من السيرفر
    }
    setBusy(false)
  }

  const locChip = dist == null ? <Chip>📍 مفيش موقع</Chip> : dist <= TOLERANCE_M ? <Chip tone="ok">📍 مظبوط</Chip> : <Chip tone="bad">📍 لوكيشن مختلف ({dist} م)</Chip>
  const k = kindOf(mode, { rk: retKind })
  const tap = (p) => { if (mode !== 'return' && avail(p.id) <= 0) return say('خلصان من العربية', 'bad'); setQty(p.id, k, ((rows[p.id] || {})[k] || 0) + 1); setQ('') }
  const items = lines.filter((l) => l.kind === 'sale').length
  const MODE_STYLE = { sale: 'bg-ok text-white', gift: 'bg-[#8a3fd6] text-white', return: 'bg-bad text-white' }
  const MODE_ICON = { sale: '🛒', gift: '🎁', return: '↩️' }

  return (
    <div className="min-h-full flex flex-col pb-56">
      <div className="sticky top-0 z-10 bg-bg border-b border-line p-2 safe-t">
        <div className="flex items-center gap-2"><button onClick={onBack} className="text-3xl px-2">→</button><Store c={cust} size={40} />
          <div className="min-w-0 flex-1"><div className="font-extrabold text-lg truncate">{cust.name}</div><div className="flex gap-1 flex-wrap">{locChip}{existing && <Chip tone="brand">تعديل {existing.no}</Chip>}</div></div></div>
        <div className="grid grid-cols-3 gap-2 mt-2">{MODES.map(([m, t]) => <button key={m} onClick={() => setMode(m)} className={`py-3 rounded-2xl text-xl font-extrabold border-2 transition ${mode === m ? MODE_STYLE[m] + ' border-transparent scale-[1.02]' : 'border-line text-mute'}`}><span className="block text-2xl">{MODE_ICON[m]}</span>{t}</button>)}</div>
        {mode === 'return' && <div className="grid grid-cols-2 gap-2 mt-2">{[['return_deduct', 'اخصم من الفاتورة'], ['return_replace', 'بدّل بصنف جديد']].map(([x, t]) => <button key={x} onClick={() => setRetKind(x)} className={`py-3 rounded-2xl text-base font-bold border-2 ${retKind === x ? 'bg-bad/15 border-bad text-bad' : 'border-line text-mute'}`}>{t}</button>)}</div>}
        <div className="flex gap-2 mt-2">
          <Assistant inline draftCtx={draftCtx} />
          {last && !existing && <button onClick={repeatLast} className="px-3 py-2 rounded-2xl bg-card2 border border-brand text-brand text-base font-extrabold">🔁 زي آخر مرة</button>}</div>
        <input ref={qRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && quickAdd()} placeholder="🔍 ابحث عن صنف (بيطلع الأكتر طلباً الأول)" className="mt-2 w-full rounded-2xl bg-card2 border border-line focus:border-brand px-4 py-2.5 text-lg outline-none" />
        {lists.length > 0 && <div className="flex gap-2 mt-2 overflow-x-auto"><button onClick={() => setList(null)} className={`px-4 py-2 rounded-full text-base border ${!list ? 'border-brand text-brand font-bold' : 'border-line text-mute'}`}>الكل</button>
          {lists.map((l) => <button key={l.id} onClick={() => setList(l)} className={`px-4 py-2 rounded-full text-base whitespace-nowrap border ${list?.id === l.id ? 'border-brand text-brand font-bold' : 'border-line text-mute'}`}>{l.name}</button>)}</div>}
      </div>

      <div className="p-2">
        {!loaded && <p className="text-mute text-sm p-2">بدوّر على فاتورة النهارده...</p>}
        {hint && <button onClick={() => setQ(hint.name)} className="w-full mb-2 rounded-2xl border border-warn bg-warn/10 p-4 text-lg text-right">هل تقصد <b>«{hint.name}»</b>؟ <span className="text-brand underline">اضغط</span></button>}
        {q.trim() && !shown.length && !hint && <p className="text-center text-mute py-6">مفيش صنف بالاسم ده.</p>}
        <div className="grid grid-cols-2 gap-2">{shown.map((p) => {
          const r = rows[p.id] || {}, a = avail(p.id), n = r[k] || 0, out = mode !== 'return' && a <= 0, px = effPrice(p, r, mul)
          const others = KINDS.filter((x) => x !== k && r[x] > 0)
          const dev = r.price_c != null && priceDevPct(Math.round(p.price_c * mul), r.price_c) > me.price_limit_pct
          return (
            <div key={p.id} className={`relative rounded-3xl border-2 overflow-hidden select-none ${n > 0 ? 'border-brand bg-brand/10' : 'border-line bg-card'} ${out ? 'opacity-40' : ''}`}>
              <button onClick={() => tap(p)} className="w-full text-center px-2 pt-3 pb-2 active:scale-[.97] transition">
                <div className="mx-auto grid place-items-center rounded-2xl text-5xl" style={{ width: 76, height: 76, background: colorOf(p.id) + '33' }}>{iconOf(p.name)}</div>
                <div className="font-extrabold text-lg leading-tight mt-2 min-h-[2.6rem]">{p.name}</div>
                <div className="text-base font-bold text-brand">{egp(px)}</div>
                <div className={`text-sm ${out ? 'text-bad font-bold' : 'text-mute'}`}>{out ? 'خلصان' : `متاح ${a}`}</div>
              </button>
              {others.length > 0 && <div className="px-2 pb-1 flex gap-1 flex-wrap justify-center">{others.map((x) => <Chip key={x} tone="brand">{x === 'sale' ? 'بيع' : KIND_T[x]} {r[x]}</Chip>)}</div>}
              {n > 0 && <button onClick={() => setQtyPad({ pid: p.id, k })} className="absolute top-2 left-2 min-w-9 h-9 px-2 rounded-full bg-brand text-brand-ink text-xl font-extrabold grid place-items-center shadow">{n}</button>}
              {n > 0 && <div className="grid grid-cols-2 border-t border-line"><button onClick={() => setQty(p.id, k, n - 1)} className="py-3 bg-card2 text-bad text-3xl font-extrabold">−</button><button onClick={() => tap(p)} className="py-3 bg-card2 text-ok text-3xl font-extrabold border-r border-line">+</button></div>}
              <button onClick={() => setEditPx(p.id)} className={`absolute top-2 right-2 text-xs rounded-lg px-1.5 py-0.5 border bg-card ${dev ? 'border-warn text-warn' : 'border-line text-mute'}`}>✎</button>
            </div>)
        })}</div>
      </div>

      <div className="fixed bottom-0 inset-x-0 bg-card border-t border-line p-2 safe-b z-20 shadow-[0_-8px_24px_rgba(0,0,0,.35)]">
        {flags.map((f, i) => <div key={i} className="text-warn text-xs mb-1">⚠️ {f} — هتروح للمراجعة</div>)}
        <div className="flex items-center justify-between gap-2 mb-2">
          <div><div className="text-sm text-mute">{items} صنف{prev ? ` — عليه دين ${egp(prev)}` : ''}</div><div className="text-3xl font-extrabold text-brand">{egp(calc.total_due)}</div></div>
          <button onClick={() => speak(`الإجمالي المستحق ${sayMoney(calc.total_due)}`)} className="w-16 h-16 rounded-2xl bg-card2 border border-line text-3xl" aria-label="اسمع المبلغ">🔊</button></div>
        <div className="grid grid-cols-3 gap-2 mb-2">{[['cash', '💵 دفع كله'], ['credit', '📒 آجل'], ['custom', '✍️ دفع جزء']].map(([m, t]) => <button key={m} onClick={() => { setPayM(m); setPaidS(m === 'credit' ? '0' : ''); if (m === 'custom') setPad(true) }} className={`py-3 rounded-2xl text-base font-extrabold border-2 ${payM === m ? 'bg-brand text-brand-ink border-brand' : 'border-line text-mute'}`}>{t}</button>)}</div>
        {payM === 'custom' && <button onClick={() => setPad(true)} className="w-full mb-2 rounded-2xl bg-card2 border border-brand py-2 text-lg font-bold">دفع {paidS || 0} ج — فاضل {egp(calc.carry_over)} <span className="text-brand">(غيّر)</span></button>}
        {calc.over && <div className="text-bad text-sm mb-1">المدفوع أكبر من المستحق!</div>}
        <button disabled={busy || !lines.length || calc.over} onClick={save} className="w-full py-5 rounded-2xl bg-ok text-white text-2xl font-extrabold disabled:opacity-40 active:scale-[.98]">{busy ? '...' : existing ? '✅ حفظ التعديل' : '✅ خلّص الفاتورة'}</button>
      </div>

      <Sheet open={editPx != null} onClose={() => setEditPx(null)} title="سعر الصنف">
        {editPx != null && <PriceEdit p={byId[editPx]} base={Math.round(byId[editPx].price_c * mul)} cur={rows[editPx]?.price_c} limit={me.price_limit_pct}
          onSet={(c) => { setRows((rs) => ({ ...rs, [editPx]: { ...(rs[editPx] || {}), price_c: c } })); setEditPx(null) }} />}
      </Sheet>
      <Sheet open={pad} onClose={() => setPad(false)} title="كام استلمت؟"><Keypad value={paidS} onChange={setPaidS} max={calc.total_due} onOk={() => setPad(false)} /></Sheet>
      <Sheet open={qty != null} onClose={() => setQtyPad(null)} title={qty ? byId[qty.pid]?.name : ''}>{qty && <QtyPad start={(rows[qty.pid] || {})[qty.k] || 0} onSet={(n) => { setQty(qty.pid, qty.k, n); setQtyPad(null) }} />}</Sheet>
      {done && <Receipt inv={done} customer={cust.name} onClose={() => { setDone(null); onBack() }} />}
    </div>
  )
}

// لوحة أرقام كبيرة (من غير كيبورد الموبايل)
function Keypad({ value, onChange, max, onOk }) {
  const press = (d) => { const v = String(value || ''); if (d === '⌫') return onChange(v.slice(0, -1)); if (d === '.' && v.includes('.')) return; onChange(v + d) }
  return (<div>
    <div className="text-center text-4xl font-extrabold py-3 rounded-2xl bg-card2 mb-3">{value || '0'} <span className="text-lg text-mute">ج</span></div>
    <div className="grid grid-cols-3 gap-2">{['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'].map((d) => <button key={d} onClick={() => press(d)} className="py-5 rounded-2xl bg-card2 border border-line text-3xl font-bold active:bg-brand/20">{d}</button>)}</div>
    <div className="grid grid-cols-2 gap-2 mt-3"><button onClick={() => onChange(fmt(max))} className="py-4 rounded-2xl border border-brand text-brand text-lg font-bold">الكل</button><button onClick={onOk} className="py-4 rounded-2xl bg-ok text-white text-xl font-extrabold">تمام</button></div></div>)
}

function PriceEdit({ p, base, cur, limit, onSet }) {
  const [s, setS] = useState(fmt(cur ?? base)), c = parseEgp(s), dev = c != null ? priceDevPct(base, c) : 0
  return (<div>
    <div className="text-sm text-mute mb-2">{p.name} — السعر الأساسي {egp(base)} (حدك ±{limit}%)</div>
    <input autoFocus inputMode="decimal" value={s} onChange={(e) => setS(e.target.value)} className="w-full rounded-xl bg-card2 border border-line px-3 py-3 text-xl font-bold outline-none focus:border-brand" />
    {dev > limit && <p className="text-warn text-sm mt-2">⚠️ انحراف {dev.toFixed(0)}% — الفاتورة هتروح للمراجعة</p>}
    <div className="flex gap-2 mt-3"><Btn kind="ghost" className="flex-1" onClick={() => onSet(null)}>السعر الأساسي</Btn><Btn className="flex-1" disabled={c == null} onClick={() => onSet(c)}>تأكيد</Btn></div>
  </div>)
}

// إدخال الكمية بالرقم مباشرة
function QtyPad({ start, onSet }) {
  const [v, setV] = useState('')
  const press = (d) => setV((x) => (d === '⌫' ? x.slice(0, -1) : (x + d).replace(/^0+(?=\d)/, '').slice(0, 5)))
  return (<div>
    <div className="text-center text-5xl font-extrabold py-3 rounded-2xl bg-card2 mb-3">{v || start}</div>
    <div className="grid grid-cols-3 gap-2">{['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '⌫'].map((d) => <button key={d} onClick={() => press(d)} className={`py-4 rounded-2xl bg-card2 border border-line text-3xl font-bold active:bg-brand/20 ${d === '0' ? '' : ''}`}>{d}</button>)}
      <button onClick={() => onSet(+v || 0)} className="py-4 rounded-2xl bg-ok text-white text-xl font-extrabold">تمام</button></div>
    <button onClick={() => onSet(0)} className="w-full mt-2 py-3 rounded-2xl border border-bad text-bad font-bold">شيل الصنف</button></div>)
}
