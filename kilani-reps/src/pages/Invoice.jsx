import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../store.jsx'
import { api, ApiError } from '../lib/api.js'
import { enqueue, uuid } from '../lib/queue.js'
import { computeInvoice, priceDevPct, stockLeft } from '../lib/calc.js'
import { egp, fmt, parseEgp } from '../lib/money.js'
import { getFix, haversine, cairoToday, TOLERANCE_M } from '../lib/geo.js'
import { parseVoice, listen } from '../lib/voice.js'
import { rank, suggest, getUsage, bumpUsage } from '../lib/search.js'
import { Store, Chip, Btn, Sheet } from '../ui.jsx'
import Receipt from '../components/Receipt.jsx'

const MODES = [['sale', 'بيع'], ['gift', 'هدية'], ['return', 'مرتجع']]
const KINDS = ['sale', 'gift', 'return_deduct', 'return_replace']
const KIND_T = { gift: 'هدية', return_deduct: 'مرتجع خصم', return_replace: 'استبدال' }
const kindOf = (mode, r) => (mode === 'return' ? r?.rk || 'return_deduct' : mode)
const NEEDS_STOCK = ['sale', 'gift', 'return_replace']
const effPrice = (p, row, mul) => row?.price_c ?? Math.round(p.price_c * mul)

export default function Invoice({ customer: cust, onBack }) {
  const { products, lists, stock, me, say, load, setPending } = useApp()
  const [rows, setRows] = useState({})            // {pid: {sale,gift,return_deduct,return_replace, price_c?}}
  const [mode, setMode] = useState('sale')
  const [list, setList] = useState(null), [q, setQ] = useState('')
  const [payM, setPayM] = useState('cash'), [paidS, setPaidS] = useState('')
  const [existing, setExisting] = useState(null), [loaded, setLoaded] = useState(false)
  const [fix, setFix] = useState(null)
  const [entry, setEntry] = useState('type'), [usage] = useState(getUsage), qRef = useRef(null)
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

  const applyVoice = (text) => {
    const r = parseVoice(text, { products, customers: [] })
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
      bumpUsage(lines); load()
    } catch (e) {
      if (e instanceof ApiError && e.status === 0 && !existing) { enqueue(body); bumpUsage(lines); setPending((n) => n + 1); setDone(view({ offline: true, created_at: new Date().toISOString() })) }
      else say(e.message, 'bad')   // 409 نقص مخزون / يوم مقفول ... الخ برسالة عربي من السيرفر
    }
    setBusy(false)
  }

  const locChip = dist == null ? <Chip>📍 مفيش موقع</Chip> : dist <= TOLERANCE_M ? <Chip tone="ok">📍 اللوكيشن مظبوط ({dist} م)</Chip> : <Chip tone="bad">📍 لوكيشن مختلف ({dist} م)</Chip>

  return (
    <div className="min-h-full flex flex-col pb-72">
      <div className="sticky top-0 z-10 bg-bg border-b border-line p-3 safe-t">
        <div className="flex items-center gap-2"><button onClick={onBack} className="text-2xl px-1">→</button><Store c={cust} size={38} />
          <div className="min-w-0 flex-1"><div className="font-extrabold truncate">{cust.name}</div><div className="flex gap-1 flex-wrap">{locChip}{existing && <Chip tone="brand">تعديل {existing.no}</Chip>}</div></div>
          </div>
        <div className="grid grid-cols-2 gap-2 mt-2">{[['type', '✍️ كتابة'], ['voice', '🎙️ صوت']].map(([k, t]) => <button key={k} onClick={() => { setEntry(k); if (k === 'voice') setVoice(true) }} className={`py-3 rounded-2xl text-lg font-bold border ${entry === k ? 'bg-brand text-brand-ink border-brand' : 'border-line text-mute'}`}>{t}</button>)}</div>
        {entry === 'type' && <input ref={qRef} autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && quickAdd()} placeholder="اكتب اسم الصنف... (Enter يضيف أول صنف)" className="mt-2 w-full rounded-2xl bg-card2 border border-brand px-4 py-4 text-lg outline-none" />}
        {entry === 'voice' && <button onClick={() => setVoice(true)} className="mt-2 w-full rounded-2xl bg-brand text-brand-ink py-5 text-xl font-extrabold">🎙️ اضغط وقول الفاتورة</button>}
        <div className="flex gap-1 mt-2 overflow-x-auto">{MODES.map(([k, t]) => <button key={k} onClick={() => setMode(k)} className={`px-5 py-3 rounded-full text-base whitespace-nowrap border ${mode === k ? 'bg-brand text-brand-ink border-brand font-bold' : 'border-line text-mute'}`}>{t}</button>)}</div>
        <div className="flex gap-1 mt-2 overflow-x-auto">
          <button onClick={() => setList(null)} className={`px-3 py-1 rounded-full text-xs border ${!list ? 'border-brand text-brand' : 'border-line text-mute'}`}>كل الأصناف</button>
          {lists.map((l) => <button key={l.id} onClick={() => setList(l)} className={`px-3 py-1 rounded-full text-xs whitespace-nowrap border ${list?.id === l.id ? 'border-brand text-brand' : 'border-line text-mute'}`}>{l.name}</button>)}
          </div>
      </div>

      <div className="p-3 space-y-2">
        {!loaded && <p className="text-mute text-sm">بدوّر على فاتورة النهارده...</p>}
        {hint && <button onClick={() => setQ(hint.name)} className="w-full rounded-2xl border border-warn bg-warn/10 p-4 text-lg text-right">هل تقصد <b>«{hint.name}»</b>؟ <span className="text-brand underline">اضغط للتأكيد</span></button>}
        {q.trim() && !shown.length && !hint && <p className="text-center text-mute py-6">مفيش صنف بالاسم ده في منطقتك.</p>}
        {shown.map((p) => {
          const r = rows[p.id] || {}, a = avail(p.id), left = stockLeft(a, lines, p.id), px = effPrice(p, r, mul)
          const dev = r.price_c != null && priceDevPct(Math.round(p.price_c * mul), r.price_c) > me.price_limit_pct
          return (
            <div key={p.id} className="bg-card border border-line rounded-2xl p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0"><div className="font-bold text-lg">{p.name}</div>
                  <div className="flex gap-1 mt-1 flex-wrap"><Chip tone={a <= 0 ? 'bad' : left < 5 ? 'warn' : 'ok'}>في العربية: {a}</Chip>
                    {KINDS.filter((k) => r[k] > 0 && k !== 'sale').map((k) => <Chip key={k} tone="brand">{KIND_T[k]} {r[k]}</Chip>)}</div></div>
                <button onClick={() => setEditPx(p.id)} className={`text-sm rounded-lg px-2 py-1 border ${dev ? 'border-warn text-warn' : 'border-line'}`}>{egp(px)} ✎</button>
              </div>
              {mode === 'return' && <div className="flex rounded-xl overflow-hidden border border-line text-xs mt-2">{[['return_deduct', 'خصم من الفاتورة'], ['return_replace', 'استبدال بصنف جديد']].map(([k, t]) => <button key={k} onClick={() => setRows({ ...rows, [p.id]: { ...r, rk: k } })} className={`flex-1 py-2 ${kindOf(mode, r) === k ? 'bg-brand text-brand-ink font-bold' : ''}`}>{t}</button>)}</div>}
              <div className="flex items-center justify-center gap-3 mt-2">
                <button onClick={() => setQty(p.id, kindOf(mode, r), (r[kindOf(mode, r)] || 0) - 1)} className="w-16 h-16 rounded-2xl bg-card2 text-4xl">−</button>
                <input type="number" inputMode="numeric" value={r[kindOf(mode, r)] || ''} placeholder="0" onChange={(e) => setQty(p.id, kindOf(mode, r), +e.target.value)} className="w-24 h-16 rounded-2xl bg-card2 text-center text-3xl font-bold outline-none focus:ring-2 ring-brand" />
                <button onClick={() => setQty(p.id, kindOf(mode, r), (r[kindOf(mode, r)] || 0) + 1)} className="w-16 h-16 rounded-2xl bg-brand text-brand-ink text-4xl">+</button>
              </div>
            </div>)
        })}
      </div>

      <div className="fixed bottom-0 inset-x-0 bg-card border-t border-line p-3 safe-b z-20 shadow-[0_-8px_24px_rgba(0,0,0,.35)]">
        {flags.map((f, i) => <div key={i} className="text-warn text-xs mb-1">⚠️ {f} — هتروح للمراجعة</div>)}
        {calc.credit_added > 0 && <div className="text-ok text-xs mb-1">المرتجع أكبر من الفاتورة: {egp(calc.credit_added)} رصيد للمحل</div>}
        <div className="grid grid-cols-3 gap-2 text-center mb-2">
          <div className="bg-card2 rounded-xl p-2"><div className="text-[11px] text-mute">الفاتورة الجديدة</div><div className="font-extrabold">{egp(calc.due)}</div></div>
          <div className="bg-card2 rounded-xl p-2"><div className="text-[11px] text-mute">+ دين سابق</div><div className={`font-extrabold ${prev ? 'text-bad' : ''}`}>{egp(prev)}</div></div>
          <div className="bg-brand/15 rounded-xl p-2"><div className="text-[11px] text-brand">= الإجمالي المستحق</div><div className="font-extrabold text-brand">{egp(calc.total_due)}</div></div>
        </div>
        <div className="flex gap-2 items-center mb-2">
          <div className="flex rounded-xl overflow-hidden border border-line text-sm shrink-0">{[['cash', 'كاش'], ['credit', 'آجل'], ['custom', 'مخصص']].map(([k, t]) => <button key={k} onClick={() => { setPayM(k); setPaidS(k === 'custom' ? '' : k === 'credit' ? '0' : '') }} className={`px-3 py-2 ${payM === k ? 'bg-brand text-brand-ink font-bold' : ''}`}>{t}</button>)}</div>
          {payM === 'custom' ? <input autoFocus inputMode="decimal" value={paidS} onChange={(e) => setPaidS(e.target.value)} placeholder="المبلغ المدفوع كاش" className="flex-1 min-w-0 rounded-xl bg-card2 border border-brand px-3 py-2 outline-none" />
            : <div className="flex-1 text-sm text-mute text-center">{payM === 'cash' ? `هتستلم ${egp(calc.total_due)}` : 'مفيش دفع — الكل دين'}</div>}
        </div>
        <div className="flex items-center justify-between text-sm mb-2"><span className="text-mute">المتبقي هيترحّل كدين جديد:</span><b className={calc.over ? 'text-bad' : calc.carry_over ? 'text-bad' : 'text-ok'}>{calc.over ? 'المدفوع أكبر من المستحق!' : egp(calc.carry_over)}</b></div>
        <Btn className="w-full" disabled={busy || !lines.length || calc.over} onClick={save}>{busy ? '...' : existing ? 'حفظ التعديل' : 'حفظ الفاتورة'}</Btn>
      </div>

      <Sheet open={editPx != null} onClose={() => setEditPx(null)} title="سعر الصنف">
        {editPx != null && <PriceEdit p={byId[editPx]} base={Math.round(byId[editPx].price_c * mul)} cur={rows[editPx]?.price_c} limit={me.price_limit_pct}
          onSet={(c) => { setRows((rs) => ({ ...rs, [editPx]: { ...(rs[editPx] || {}), price_c: c } })); setEditPx(null) }} />}
      </Sheet>
      <VoiceSheet open={voice} onClose={() => setVoice(false)} onText={applyVoice} />
      {done && <Receipt inv={done} customer={cust.name} onClose={() => { setDone(null); onBack() }} />}
    </div>
  )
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

function VoiceSheet({ open, onClose, onText }) {
  const [t, setT] = useState(''), [on, setOn] = useState(false), rec = useRef(null)
  const start = () => { setOn(true); rec.current = listen((x) => { setT(x); setOn(false) }, () => setOn(false)); if (!rec.current) setOn(false) }
  const supported = !!(globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition)
  return (
    <Sheet open={open} onClose={onClose} title="إدخال بالصوت">
      <p className="text-sm text-mute mb-2">قول مثلاً: «عيش بلدي خمسين وشامي 15 بسعر 14 وهدية اتنين فينو كاش»</p>
      <textarea value={t} onChange={(e) => setT(e.target.value)} rows={3} className="w-full rounded-xl bg-card2 border border-line p-3 outline-none focus:border-brand" placeholder="الكلام هيظهر هنا، تقدر تصلّحه" />
      <div className="flex gap-2 mt-3">
        {supported ? <Btn kind="ghost" className="flex-1" onClick={start}>{on ? '🔴 بسمعك...' : '🎙️ سجّل'}</Btn> : <div className="flex-1 text-xs text-mute self-center">المتصفح ده مفيهوش تعرّف صوت — اكتب أو استخدم ميكروفون كيبورد الموبايل</div>}
        <Btn className="flex-1" disabled={!t.trim()} onClick={() => onText(t)}>طبّق</Btn>
      </div>
    </Sheet>)
}
