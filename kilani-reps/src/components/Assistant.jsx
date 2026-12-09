import React, { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.jsx'
import { api, raw } from '../lib/api.js'
import { understand, EXAMPLES } from '../lib/assistant.js'
import { startRecording, speakServer, browserSpeak, unlockAudio, stopAudio, yesNo } from '../lib/agent.js'

// «سند» — مساعد ذكي بالصوت: المندوب يتكلم أي كلام، والمساعد يفهم وينفّذ ويرد بصوت شاب مصري.
// الكتابة (فاتورة/تحصيل) بتستنى «أيوه» من المندوب. لو الذكاء الاصطناعي مش متاح بيرجع للوضع البسيط (قواعد).
export default function Assistant({ onInvoice, onTab }) {
  const app = useApp()
  const [open, setOpen] = useState(false), [phase, setPhase] = useState('idle'), [typed, setTyped] = useState('')
  const [log, setLog] = useState([]), [pend, setPend] = useState(null)
  const alive = useRef(false), rec = useRef(null), hist = useRef([]), pending = useRef(null), held = useRef(null)
  const endRef = useRef()
  useEffect(() => { endRef.current?.scrollIntoView() }, [log.length, phase])
  useEffect(() => () => { alive.current = false }, [])

  const setP = (p) => { pending.current = p; setPend(p) }
  const say = async (text, { listenAfter = false } = {}) => {
    if (!alive.current) return
    setLog((l) => [...l, { bot: text }]); setPhase('speak')
    await speakServer(text)
    if (!alive.current) return
    setPhase('idle')
    if (listenAfter) listen()
  }
  const doAction = (a) => {
    if (!a) return
    if (a.type === 'navigate') window.open(`https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lng}&travelmode=driving`, '_blank')
    if (a.type === 'tab') { onTab(a.tab); close() }
    if (a.type === 'invoice') { const c = app.customers.find((x) => x.id === a.customer_id); if (c) { onInvoice(c, null); close() } }
  }
  const confirm = async (yes) => {
    const p = pending.current; setP(null)
    if (!p) return
    if (!yes) return say('تمام، لغيتها.')
    setPhase('think')
    try { const r = await api('/agent/exec', { method: 'POST', body: { kind: p.kind, payload: p.payload } }); if (r.ok) app.load(); await say(r.reply) }
    catch (e) { await say('معلش، النت واقع ومسجّلتش حاجة.') }
  }
  const handle = async (text) => {
    if (!text?.trim()) return
    setLog((l) => [...l, { me: text }])
    if (pending.current) { const yn = yesNo(text); if (yn) return confirm(yn === 'yes'); setP(null) }
    setPhase('think')
    try {
      const r = await api('/agent/ask', { method: 'POST', body: { text, history: hist.current } })
      hist.current = [...hist.current, { role: 'user', content: text }, { role: 'assistant', content: r.reply }].slice(-8)
      if (r.pending) setP(r.pending)
      await say(r.reply, { listenAfter: !!r.pending || /[؟?]\s*$/.test(r.reply) })
      doAction(r.action)
    } catch (e) {
      if (e.status && e.status !== 503 && e.status !== 0) return say('حصلت مشكلة: ' + e.message)
      // وضع بسيط (من غير ذكاء اصطناعي): قواعد محلية
      const r = understand(text, { products: app.products, customers: app.customers, stock: app.stock, today: app.today, held: held.current })
      held.current = r.held || null
      setLog((l) => [...l, { bot: r.reply, simple: true, why: e.message }]); setPhase('speak'); await browserSpeak(r.reply); setPhase('idle')
      const a = r.action
      if (a?.type === 'navigate') window.open(`https://www.google.com/maps/dir/?api=1&destination=${a.customer.lat},${a.customer.lng}&travelmode=driving`, '_blank')
      if (a?.type === 'tab') { onTab(a.tab); close() }
      if (a?.type === 'invoice') { onInvoice(a.customer, a.parsed); close() }
    }
  }
  const listen = async () => {
    stopAudio(); setPhase('listen')
    try {
      rec.current = await startRecording(async (blob) => {
        if (!alive.current) return
        if (!blob) { setPhase('idle'); return }
        setPhase('think')
        try {
          const r = await raw('/agent/stt', { body: blob, type: blob.type })
          const j = await r.json().catch(() => ({}))
          if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'stt')
          if (!j.text) return say('مسمعتكش كويس، قولها تاني.', { listenAfter: true })
          handle(j.text)
        } catch (e) { setPhase('idle'); setLog((l) => [...l, { bot: 'مقدرتش أسمعك دلوقتي (' + (e.message || 'خطأ') + '). اكتب في الخانة اللي تحت.', simple: true }]) }
      })
    } catch { setPhase('idle'); setLog((l) => [...l, { bot: 'مش قادر أفتح الميكروفون. اسمح للتطبيق بالميكروفون من إعدادات المتصفح، أو اكتب.', simple: true }]) }
  }
  const openIt = () => { unlockAudio(); alive.current = true; setOpen(true); setLog([]); hist.current = []; setP(null); held.current = null; setTimeout(listen, 200) }
  const close = () => { alive.current = false; try { rec.current?.stop() } catch {} stopAudio(); setPhase('idle'); setOpen(false) }
  const main = () => { unlockAudio(); if (phase === 'listen') rec.current?.stop(); else if (phase === 'speak') { stopAudio(); setPhase('idle'); listen() } else if (phase === 'idle') listen() }
  const label = { idle: '🎙️ دوس واتكلم', listen: '🔴 سامعك... (دوس لما تخلص)', think: '⏳ بفكّر...', speak: '🔊 بتكلّم... (دوس عشان تقاطعني)' }[phase]

  return (<>
    <button onClick={openIt} aria-label="المساعد الصوتي" className="fixed bottom-24 right-4 w-16 h-16 rounded-full bg-[#8a3fd6] text-white text-3xl shadow-xl z-30 grid place-items-center active:scale-95">🤖</button>
    {open && <div className="fixed inset-0 z-50 bg-bg flex flex-col safe-t">
      <div className="flex items-center justify-between p-3 border-b border-line"><div className="font-extrabold text-xl">🤖 سند — مساعدك</div><button onClick={close} className="text-3xl px-3">×</button></div>
      <div className="flex-1 overflow-auto p-3 space-y-3">
        {!log.length && <div className="text-center text-mute py-6"><p className="text-lg font-bold text-ink mb-3">اتكلم عادي، أي حاجة، وأنا أنفّذ</p>
          <div className="space-y-2">{EXAMPLES.map((e) => <button key={e} onClick={() => handle(e)} className="block w-full rounded-2xl bg-card border border-line p-3 text-base text-right">🗣️ {e}</button>)}</div></div>}
        {log.map((m, i) => m.me ? <div key={i} className="max-w-[85%] mr-auto rounded-2xl bg-brand text-brand-ink px-4 py-3 text-lg">{m.me}</div>
          : <div key={i} className="max-w-[90%] rounded-2xl bg-card border border-line px-4 py-3 text-lg leading-relaxed">{m.bot}{m.simple && <span className="block text-[11px] text-mute mt-1">وضع بسيط{m.why ? ' — السبب: ' + m.why : ''}</span>}</div>)}
        <div ref={endRef} /></div>
      <div className="p-3 border-t border-line safe-b space-y-2">
        {pend && <div className="grid grid-cols-2 gap-2"><button onClick={() => confirm(true)} className="py-5 rounded-3xl bg-ok text-white text-xl font-extrabold">✅ أيوه، سجّل</button><button onClick={() => confirm(false)} className="py-5 rounded-3xl bg-bad text-white text-xl font-extrabold">❌ لأ</button></div>}
        <button onClick={main} className={`w-full py-6 rounded-3xl text-2xl font-extrabold text-white ${phase === 'listen' ? 'bg-bad animate-pulse' : phase === 'think' ? 'bg-mute' : 'bg-[#8a3fd6]'}`}>{label}</button>
        <form onSubmit={(e) => { e.preventDefault(); const t = typed; setTyped(''); handle(t) }} className="flex gap-2">
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="أو اكتب هنا" className="flex-1 min-w-0 rounded-2xl bg-card2 border border-line px-4 py-3 text-lg outline-none focus:border-brand" />
          <button className="px-5 rounded-2xl bg-card2 border border-line text-lg font-bold">أرسل</button></form>
        <p className="text-[11px] text-mute text-center">بيحتاج نت. من غير نت بيشتغل بالوضع البسيط (كتابة).</p></div>
    </div>}
  </>)
}
