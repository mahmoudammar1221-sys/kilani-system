import React, { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.jsx'
import { api } from '../lib/api.js'
import { understand, EXAMPLES } from '../lib/assistant.js'
import { startRecording, playB64, warm, voiceCall, talkCall, execCall, browserSpeak, unlockAudio, stopAudio, yesNo } from '../lib/agent.js'
import Receipt from './Receipt.jsx'
import robot from '../assets/robot.jpg'

const NAME = 'الكيلاني روبوت'
const KIND_T = { sale: '', gift: ' (هدية)', return_deduct: ' (مرتجع)', return_replace: ' (استبدال)' }

// «الكيلاني روبوت»: مساعد صوتي بالمصري. طلب واحد للسيرفر (صوت→نص→ذكاء→صوت)، والرد النصي بيظهر فوراً والصوت بعده.
// الكتابة المؤثرة (اعتماد فاتورة/تحصيل) بتستنى إقرار المندوب «أيوه». في شاشة الفاتورة (draftCtx) بيضيف على الفاتورة المفتوحة مباشرة.
//   draftCtx = { customer, getDraft(), onApply(payload, summary) }   inline = زرار عريض بدل الدايرة العايمة
export default function Assistant({ onInvoice, onTab, draftCtx, inline }) {
  const app = useApp()
  const draft = !!draftCtx
  const [open, setOpen] = useState(false), [phase, setPhase] = useState('idle'), [typed, setTyped] = useState('')
  const [log, setLog] = useState([]), [pend, setPend] = useState(null), [receipt, setReceipt] = useState(null)
  const alive = useRef(false), rec = useRef(null), hist = useRef([]), pending = useRef(null), held = useRef(null), dc = useRef(draftCtx)
  dc.current = draftCtx
  const endRef = useRef()
  useEffect(() => { endRef.current?.scrollIntoView() }, [log.length, phase])
  useEffect(() => () => { alive.current = false; stopAudio() }, [])

  const setP = (p) => { pending.current = p; setPend(p) }
  const ctxOf = () => ({ history: hist.current, pending: !!pending.current, ...(dc.current ? { mode: 'draft', customer_id: dc.current.customer?.id, draft: dc.current.getDraft?.() } : {}) })
  const add = (m) => setLog((l) => [...l, m])
  const showReceipt = async (id, auto) => {
    try { const d = await api('/invoices/' + id); setReceipt({ auto, inv: { ...d.invoice, lines: d.lines, totals: d.totals }, customer: d.customer }) } catch { add({ bot: 'معرفتش أفتح الفاتورة.' }) }
  }
  const doAction = (a) => {
    if (!a) return
    if (a.type === 'navigate') window.open(`https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lng}&travelmode=driving`, '_blank')
    if (a.type === 'tab') { onTab?.(a.tab); close() }
    if (a.type === 'invoice' && onInvoice) { const c = app.customers.find((x) => x.id === a.customer_id); if (c) { onInvoice(c, null); close() } }
    if (a.type === 'receipt') showReceipt(a.invoice_id, true)
  }

  // بيشغّل نداء متدفّق ويرجّع {reply, audio}. النص بيظهر أول ما يوصل.
  const stream = async (call, { heardLog = true } = {}) => {
    setPhase('think')
    const res = { out: null, audio: null }
    await call((ev) => {
      if (ev.t === 'reply') {
        res.out = ev
        if (ev.heard && heardLog) { add({ me: ev.heard }); hist.current = [...hist.current, { role: 'user', content: ev.heard }].slice(-8) }
        if (ev.yn) return
        if (ev.reply) { add({ bot: ev.reply, i: Date.now() }); hist.current = [...hist.current, { role: 'assistant', content: ev.reply }].slice(-8) }
        // مسودة الفاتورة: بتتضاف فوراً على الشاشة
        if (ev.pending?.kind === 'invoice' && dc.current) { dc.current.onApply(ev.pending.payload, ev.pending.summary); setP(null) }
        else if (ev.pending) setP(ev.pending)
        doAction(ev.action)
      } else if (ev.t === 'audio') res.audio = ev
    })
    return res
  }
  const finish = async (res) => {
    const out = res.out || {}
    if (res.audio?.audio) { setPhase('speak'); await playB64(res.audio.audio) }
    else if (out.reply && res.audio?.tts_err) add({ note: 'الصوت مش متاح دلوقتي (' + res.audio.tts_err + ') — الرد مكتوب' })
    if (!alive.current) return
    setPhase('idle')
    if (draft || pending.current || out.retry || /[؟?]\s*$/.test(out.reply || '')) listen()
  }
  const confirm = async (yes) => {
    const p = pending.current; setP(null)
    if (!p) return
    if (!yes) { add({ bot: 'تمام، لغيتها.' }); return finish({ out: { reply: 'تمام، لغيتها.' } }) }
    try {
      const res = await stream((cb) => execCall(p, cb))
      if (res.out?.ok) { app.load(); if (res.out.invoice_id) showReceipt(res.out.invoice_id, p.print !== false) }
      await finish(res)
    } catch { add({ bot: 'معلش، النت واقع ومسجّلتش حاجة.' }); setPhase('idle') }
  }
  const simple = async (text, why) => {   // وضع بسيط: قواعد محلية + صوت المتصفح (لو الذكاء مش متاح)
    const r = understand(text, { products: app.products, customers: app.customers, stock: app.stock, today: app.today, held: held.current })
    held.current = r.held || null
    add({ bot: r.reply, simple: true, why }); setPhase('speak'); await browserSpeak(r.reply); setPhase('idle')
    const a = r.action
    if (a?.type === 'navigate') window.open(`https://www.google.com/maps/dir/?api=1&destination=${a.customer.lat},${a.customer.lng}&travelmode=driving`, '_blank')
    if (a?.type === 'tab') { onTab?.(a.tab); close() }
    if (a?.type === 'invoice' && onInvoice) { onInvoice(a.customer, a.parsed); close() }
  }
  const fail = async (e, text) => {
    if (text && (!e.status || e.status === 503 || e.status === 0)) return simple(text, e.message)
    add({ bot: 'حصلت مشكلة: ' + (e.message || 'خطأ'), simple: true }); setPhase('idle')
  }
  const gotText = async (text) => {
    if (!text?.trim()) return
    add({ me: text })
    if (pending.current) { const yn = yesNo(text); if (yn) return confirm(yn === 'yes'); setP(null) }
    hist.current = [...hist.current, { role: 'user', content: text }].slice(-8)
    try { await finish(await stream((cb) => talkCall(text, ctxOf(), cb), { heardLog: false })) } catch (e) { await fail(e, text) }
  }
  const listen = async () => {
    stopAudio(); setPhase('listen')
    try {
      rec.current = await startRecording(async (blob) => {
        if (!alive.current) return
        if (!blob) { setPhase('idle'); return }
        try {
          const res = await stream((cb) => voiceCall(blob, ctxOf(), cb))
          if (res.out?.yn) return confirm(res.out.yn === 'yes')   // «أيوه/لأ» اتفهمت من السيرفر من غير ذكاء
          await finish(res)
        } catch (e) { await fail(e) }
      })
    } catch { setPhase('idle'); add({ bot: 'مش قادر أفتح الميكروفون. اسمح للتطبيق بالميكروفون من إعدادات المتصفح، أو اكتب.', simple: true }) }
  }
  const openIt = () => { unlockAudio(); warm(); alive.current = true; setOpen(true); setLog([]); hist.current = []; setP(null); held.current = null; setTimeout(listen, 150) }
  const close = () => { alive.current = false; try { rec.current?.stop() } catch {} stopAudio(); setPhase('idle'); setOpen(false) }
  const main = () => { unlockAudio(); if (phase === 'listen') rec.current?.stop(); else if (phase === 'speak') { stopAudio(); setPhase('idle'); listen() } else if (phase === 'idle') listen() }
  const label = { idle: '🎙️ دوس واتكلم', listen: '🔴 سامعك... (دوس لما تخلص)', think: '⏳ بفكّر...', speak: '🔊 بتكلّم... (دوس عشان تقاطعني)' }[phase]
  const ring = { listen: 'ring-4 ring-bad animate-pulse', think: 'ring-4 ring-warn animate-pulse', speak: 'ring-4 ring-ok' }[phase] || 'ring-2 ring-brand/50'
  const S = pend?.summary

  return (<>
    {inline
      ? <button onClick={openIt} className="flex-1 py-2 rounded-2xl bg-brand text-brand-ink text-lg font-extrabold flex items-center justify-center gap-2 active:scale-[.98]"><img src={robot} alt="" className="w-9 h-9 rounded-full object-cover" />كلّم {NAME}</button>
      : <button onClick={openIt} aria-label={NAME} className="fixed bottom-24 right-4 w-16 h-16 rounded-full shadow-xl z-30 overflow-hidden ring-2 ring-brand active:scale-95"><img src={robot} alt={NAME} className="w-full h-full object-cover" /></button>}
    {open && <div className={`fixed z-50 bg-bg flex flex-col ${draft ? 'inset-x-0 bottom-0 h-[52vh] rounded-t-3xl border-t-2 border-brand shadow-[0_-12px_40px_rgba(0,0,0,.5)]' : 'inset-0 safe-t'}`}>
      <div className="flex items-center justify-between p-2.5 border-b border-line">
        <div className="flex items-center gap-2.5"><img src={robot} alt="" className={`w-11 h-11 rounded-full object-cover transition ${ring}`} /><div><div className="font-extrabold text-lg leading-tight">{NAME}</div><div className="text-[11px] text-mute">{draft ? `بضيف على فاتورة ${dc.current.customer?.name || ''} على طول` : 'مساعدك في الشغل'}</div></div></div>
        <button onClick={close} className="text-3xl px-3">×</button></div>
      <div className="flex-1 overflow-auto p-3 space-y-2.5">
        {!log.length && <div className="text-center text-mute py-3"><p className="text-lg font-bold text-ink mb-3">{draft ? 'قول الأصناف والكميات، وأنا أضيفهم على الفاتورة' : 'اتكلم عادي، أي حاجة، وأنا أنفّذ'}</p>
          {!draft && <div className="space-y-2">{EXAMPLES.map((e) => <button key={e} onClick={() => gotText(e)} className="block w-full rounded-2xl bg-card border border-line p-3 text-base text-right">🗣️ {e}</button>)}</div>}
          {draft && <p className="text-sm">مثال: «عيش بلدي خمسين وشامي عشرين» • «شيل الشامي» • «خليها ستين» • «ادفع ٣٠٠» • «اعتبرها آجل»</p>}</div>}
        {log.map((m, i) => m.me ? <div key={i} className="max-w-[85%] mr-auto rounded-2xl bg-brand text-brand-ink px-4 py-2.5 text-lg">{m.me}</div>
          : m.note ? <div key={i} className="text-[11px] text-warn text-center">{m.note}</div>
          : <div key={i} className="max-w-[90%] rounded-2xl bg-card border border-line px-4 py-2.5 text-lg leading-relaxed">{m.bot}{m.simple && <span className="block text-[11px] text-mute mt-1">وضع بسيط{m.why ? ' — السبب: ' + m.why : ''}</span>}</div>)}
        {S?.lines && <div className="rounded-2xl border border-brand/60 bg-brand/10 p-3 text-sm space-y-0.5"><div className="font-bold">{S.customer}</div>{S.lines.map((l, i) => <div key={i} className="flex justify-between"><span>{l.product}{KIND_T[l.kind]}</span><b>{l.qty}</b></div>)}</div>}
        <div ref={endRef} /></div>
      <div className="p-2.5 border-t border-line safe-b space-y-2">
        {pend && <div className="grid grid-cols-2 gap-2"><button onClick={() => confirm(true)} className="py-4 rounded-3xl bg-ok text-white text-xl font-extrabold">{pend.kind === 'invoice' && pend.print ? '✅ اعتمد واطبع' : '✅ أيوه، سجّل'}</button><button onClick={() => confirm(false)} className="py-4 rounded-3xl bg-bad text-white text-xl font-extrabold">❌ لأ</button></div>}
        <button onClick={main} className={`w-full py-4 rounded-3xl text-xl font-extrabold text-white ${phase === 'listen' ? 'bg-bad animate-pulse' : phase === 'think' ? 'bg-mute' : 'bg-[#8a3fd6]'}`}>{label}</button>
        <form onSubmit={(e) => { e.preventDefault(); const t = typed; setTyped(''); gotText(t) }} className="flex gap-2">
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="أو اكتب هنا" className="flex-1 min-w-0 rounded-2xl bg-card2 border border-line px-4 py-2.5 text-lg outline-none focus:border-brand" />
          <button className="px-5 rounded-2xl bg-card2 border border-line text-lg font-bold">أرسل</button></form></div>
      {receipt && <Receipt inv={receipt.inv} customer={receipt.customer} autoPrint={receipt.auto} onClose={() => setReceipt(null)} />}
    </div>}
  </>)
}
