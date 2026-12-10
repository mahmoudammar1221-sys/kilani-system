import React, { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.jsx'
import { api } from '../lib/api.js'
import { understand, EXAMPLES } from '../lib/assistant.js'
import { startRecording, playB64, warm, voiceCall, browserSpeak, unlockAudio, stopAudio, yesNo } from '../lib/agent.js'
import Receipt from './Receipt.jsx'

// «سند» — مساعد ذكي بالصوت: المندوب يتكلم أي كلام، والمساعد يفهم وينفّذ ويرد بصوت شاب مصري.
// طلب واحد للسيرفر (صوت→نص→ذكاء→صوت) عشان السرعة. الكتابة (فاتورة/تحصيل) بتستنى «أيوه». لو الذكاء مش متاح بيرجع للوضع البسيط.
export default function Assistant({ onInvoice, onTab }) {
  const app = useApp()
  const [open, setOpen] = useState(false), [phase, setPhase] = useState('idle'), [typed, setTyped] = useState('')
  const [log, setLog] = useState([]), [pend, setPend] = useState(null), [receipt, setReceipt] = useState(null)
  const alive = useRef(false), rec = useRef(null), hist = useRef([]), pending = useRef(null), held = useRef(null)
  const endRef = useRef()
  useEffect(() => { endRef.current?.scrollIntoView() }, [log.length, phase])
  useEffect(() => () => { alive.current = false }, [])

  const setP = (p) => { pending.current = p; setPend(p) }
  const speakOut = async (out) => {
    setLog((l) => [...l, { bot: out.reply, note: out.audio ? '' : (out.tts_err ? 'الصوت مش متاح دلوقتي (' + out.tts_err + ')' : '') }])
    setPhase('speak'); await playB64(out.audio)
    if (!alive.current) return
    setPhase('idle')
  }
  const showReceipt = async (id) => {
    try { const d = await api('/invoices/' + id); setReceipt({ inv: { ...d.invoice, lines: d.lines, totals: d.totals }, customer: d.customer }) } catch { setLog((l) => [...l, { bot: 'معرفتش أفتح الفاتورة.', note: '' }]) }
  }
  const doAction = (a) => {
    if (!a) return
    if (a.type === 'navigate') window.open(`https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lng}&travelmode=driving`, '_blank')
    if (a.type === 'tab') { onTab(a.tab); close() }
    if (a.type === 'invoice') { const c = app.customers.find((x) => x.id === a.customer_id); if (c) { onInvoice(c, null); close() } }
    if (a.type === 'receipt') showReceipt(a.invoice_id)
  }
  const afterOut = async (out) => {
    hist.current = [...hist.current, { role: 'assistant', content: out.reply }].slice(-8)
    if (out.pending) setP(out.pending)
    await speakOut(out)
    doAction(out.action)
    if (alive.current && (out.pending || out.retry || /[؟?]\s*$/.test(out.reply))) listen()
  }
  const confirm = async (yes) => {
    const p = pending.current; setP(null)
    if (!p) return
    if (!yes) return afterOut({ reply: 'تمام، لغيتها.' })
    setPhase('think')
    try { const r = await api('/agent/exec', { method: 'POST', body: { kind: p.kind, payload: p.payload } }); if (r.ok) { app.load(); if (r.invoice_id) showReceipt(r.invoice_id) } await afterOut(r) }
    catch { await afterOut({ reply: 'معلش، النت واقع ومسجّلتش حاجة.' }) }
  }
  const simple = async (text, why) => {   // وضع بسيط: قواعد محلية + صوت المتصفح
    const r = understand(text, { products: app.products, customers: app.customers, stock: app.stock, today: app.today, held: held.current })
    held.current = r.held || null
    setLog((l) => [...l, { bot: r.reply, simple: true, why }]); setPhase('speak'); await browserSpeak(r.reply); setPhase('idle')
    const a = r.action
    if (a?.type === 'navigate') window.open(`https://www.google.com/maps/dir/?api=1&destination=${a.customer.lat},${a.customer.lng}&travelmode=driving`, '_blank')
    if (a?.type === 'tab') { onTab(a.tab); close() }
    if (a?.type === 'invoice') { onInvoice(a.customer, a.parsed); close() }
  }
  const gotText = async (text) => {       // نص مكتوب
    if (!text?.trim()) return
    setLog((l) => [...l, { me: text }])
    if (pending.current) { const yn = yesNo(text); if (yn) return confirm(yn === 'yes'); setP(null) }
    setPhase('think')
    try {
      const out = await api('/agent/talk', { method: 'POST', body: { text, history: hist.current } })
      hist.current = [...hist.current, { role: 'user', content: text }].slice(-8)
      await afterOut(out)
    } catch (e) { if (e.status && e.status !== 503 && e.status !== 0) return afterOut({ reply: 'حصلت مشكلة: ' + e.message }); await simple(text, e.message) }
  }
  const listen = async () => {
    stopAudio(); setPhase('listen')
    try {
      rec.current = await startRecording(async (blob) => {
        if (!alive.current) return
        if (!blob) { setPhase('idle'); return }
        setPhase('think')
        try {
          const r = await voiceCall(blob, hist.current)
          const j = await r.json().catch(() => ({}))
          if (!r.ok) throw Object.assign(new Error(typeof j.detail === 'string' ? j.detail : 'خطأ ' + r.status), { status: r.status })
          if (j.heard) { setLog((l) => [...l, { me: j.heard }]); hist.current = [...hist.current, { role: 'user', content: j.heard }].slice(-8) }
          if (pending.current && j.heard) { const yn = yesNo(j.heard); if (yn) return confirm(yn === 'yes'); setP(null) }   // «أيوه/لأ» بنعالجها محلياً
          await afterOut(j)
        } catch (e) { setPhase('idle'); setLog((l) => [...l, { bot: 'مقدرتش أنفّذ دلوقتي: ' + (e.message || 'خطأ') + '. اكتب في الخانة اللي تحت.', simple: true }]) }
      })
    } catch { setPhase('idle'); setLog((l) => [...l, { bot: 'مش قادر أفتح الميكروفون. اسمح للتطبيق بالميكروفون من إعدادات المتصفح، أو اكتب.', simple: true }]) }
  }
  const openIt = () => { unlockAudio(); warm(); alive.current = true; setOpen(true); setLog([]); hist.current = []; setP(null); held.current = null; setTimeout(listen, 200) }
  const close = () => { alive.current = false; try { rec.current?.stop() } catch {} stopAudio(); setPhase('idle'); setOpen(false) }
  const main = () => { unlockAudio(); if (phase === 'listen') rec.current?.stop(); else if (phase === 'speak') { stopAudio(); setPhase('idle'); listen() } else if (phase === 'idle') listen() }
  const label = { idle: '🎙️ دوس واتكلم', listen: '🔴 سامعك... (دوس لما تخلص)', think: '⏳ بفكّر...', speak: '🔊 بتكلّم... (دوس عشان تقاطعني)' }[phase]

  return (<>
    <button onClick={openIt} aria-label="المساعد الصوتي" className="fixed bottom-24 right-4 w-16 h-16 rounded-full bg-[#8a3fd6] text-white text-3xl shadow-xl z-30 grid place-items-center active:scale-95">🤖</button>
    {open && <div className="fixed inset-0 z-50 bg-bg flex flex-col safe-t">
      <div className="flex items-center justify-between p-3 border-b border-line"><div className="font-extrabold text-xl">🤖 سند — مساعدك</div><button onClick={close} className="text-3xl px-3">×</button></div>
      <div className="flex-1 overflow-auto p-3 space-y-3">
        {!log.length && <div className="text-center text-mute py-6"><p className="text-lg font-bold text-ink mb-3">اتكلم عادي، أي حاجة، وأنا أنفّذ</p>
          <div className="space-y-2">{EXAMPLES.map((e) => <button key={e} onClick={() => gotText(e)} className="block w-full rounded-2xl bg-card border border-line p-3 text-base text-right">🗣️ {e}</button>)}</div></div>}
        {log.map((m, i) => m.me ? <div key={i} className="max-w-[85%] mr-auto rounded-2xl bg-brand text-brand-ink px-4 py-3 text-lg">{m.me}</div>
          : <div key={i} className="max-w-[90%] rounded-2xl bg-card border border-line px-4 py-3 text-lg leading-relaxed">{m.bot}{(m.simple || m.note) && <span className="block text-[11px] text-mute mt-1">{m.simple ? 'وضع بسيط' + (m.why ? ' — السبب: ' + m.why : '') : m.note}</span>}</div>)}
        <div ref={endRef} /></div>
      <div className="p-3 border-t border-line safe-b space-y-2">
        {pend && <div className="grid grid-cols-2 gap-2"><button onClick={() => confirm(true)} className="py-5 rounded-3xl bg-ok text-white text-xl font-extrabold">✅ أيوه، سجّل</button><button onClick={() => confirm(false)} className="py-5 rounded-3xl bg-bad text-white text-xl font-extrabold">❌ لأ</button></div>}
        <button onClick={main} className={`w-full py-6 rounded-3xl text-2xl font-extrabold text-white ${phase === 'listen' ? 'bg-bad animate-pulse' : phase === 'think' ? 'bg-mute' : 'bg-[#8a3fd6]'}`}>{label}</button>
        <form onSubmit={(e) => { e.preventDefault(); const t = typed; setTyped(''); gotText(t) }} className="flex gap-2">
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="أو اكتب هنا" className="flex-1 min-w-0 rounded-2xl bg-card2 border border-line px-4 py-3 text-lg outline-none focus:border-brand" />
          <button className="px-5 rounded-2xl bg-card2 border border-line text-lg font-bold">أرسل</button></form>
        <p className="text-[11px] text-mute text-center">بيحتاج نت. من غير نت بيشتغل بالوضع البسيط (كتابة).</p></div>
      {receipt && <Receipt inv={receipt.inv} customer={receipt.customer} onClose={() => setReceipt(null)} />}
    </div>}
  </>)
}
