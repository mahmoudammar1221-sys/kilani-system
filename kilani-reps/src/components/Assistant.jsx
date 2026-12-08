import React, { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.jsx'
import { listen } from '../lib/voice.js'
import { understand, EXAMPLES } from '../lib/assistant.js'
import { speak } from '../lib/icons.js'

// المساعد الصوتي: زرار 🤖 عايم. المندوب يتكلم عادي، والمساعد ينفّذ ويرد بالصوت.
export default function Assistant({ onInvoice, onTab }) {
  const app = useApp()
  const [open, setOpen] = useState(false), [on, setOn] = useState(false), [typed, setTyped] = useState('')
  const [log, setLog] = useState([]), held = useRef(null), rec = useRef(null)
  const supported = !!(globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition)
  const endRef = useRef()
  useEffect(() => { endRef.current?.scrollIntoView() }, [log.length])

  const run = (text) => {
    if (!text?.trim()) return
    const r = understand(text, { products: app.products, customers: app.customers, stock: app.stock, today: app.today, held: held.current })
    held.current = r.held || null
    setLog((l) => [...l, { me: text }, { bot: r.reply }])
    speak(r.reply)
    const a = r.action
    if (a?.type === 'navigate') window.open(`https://www.google.com/maps/dir/?api=1&destination=${a.customer.lat},${a.customer.lng}&travelmode=driving`, '_blank')
    if (a?.type === 'tab') { onTab(a.tab); setOpen(false) }
    if (a?.type === 'invoice') setTimeout(() => { onInvoice(a.customer, a.parsed); setOpen(false) }, 2500)
  }
  const start = () => {
    try { speechSynthesis.cancel() } catch {}
    setOn(true)
    rec.current = listen((x) => { setOn(false); run(x) }, () => setOn(false))
    if (!rec.current) setOn(false)
  }
  const openIt = () => { setOpen(true); setLog([]); held.current = null; if (supported) setTimeout(start, 250) }
  const close = () => { try { rec.current?.stop(); speechSynthesis.cancel() } catch {} setOn(false); setOpen(false) }

  return (<>
    <button onClick={openIt} aria-label="المساعد الصوتي" className="fixed bottom-24 right-4 w-16 h-16 rounded-full bg-[#8a3fd6] text-white text-3xl shadow-xl z-30 grid place-items-center active:scale-95">🤖</button>
    {open && <div className="fixed inset-0 z-50 bg-bg flex flex-col safe-t">
      <div className="flex items-center justify-between p-3 border-b border-line"><div className="font-extrabold text-xl">🤖 مساعدك</div><button onClick={close} className="text-3xl px-3">×</button></div>
      <div className="flex-1 overflow-auto p-3 space-y-3">
        {!log.length && <div className="text-center text-mute py-6"><p className="text-lg font-bold text-ink mb-3">اتكلم عادي وأنا أنفّذ</p>
          <div className="space-y-2">{EXAMPLES.map((e) => <button key={e} onClick={() => run(e)} className="block w-full rounded-2xl bg-card border border-line p-3 text-base text-right">🗣️ {e}</button>)}</div></div>}
        {log.map((m, i) => m.me ? <div key={i} className="max-w-[85%] mr-auto rounded-2xl bg-brand text-brand-ink px-4 py-3 text-lg">{m.me}</div>
          : <div key={i} className="max-w-[90%] rounded-2xl bg-card border border-line px-4 py-3 text-lg leading-relaxed">{m.bot} <button onClick={() => speak(m.bot)} className="text-xl">🔊</button></div>)}
        <div ref={endRef} /></div>
      <div className="p-3 border-t border-line safe-b space-y-2">
        {supported ? <button onClick={on ? () => rec.current?.stop() : start} className={`w-full py-6 rounded-3xl text-2xl font-extrabold text-white ${on ? 'bg-bad animate-pulse' : 'bg-[#8a3fd6]'}`}>{on ? '🔴 بسمعك... (دوس لما تخلص)' : '🎙️ دوس واتكلم'}</button>
          : <p className="text-center text-sm text-mute">المتصفح ده مفيهوش تعرّف على الصوت. اكتب، أو استخدم ميكروفون الكيبورد.</p>}
        <form onSubmit={(e) => { e.preventDefault(); run(typed); setTyped('') }} className="flex gap-2">
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="أو اكتب هنا" className="flex-1 rounded-2xl bg-card2 border border-line px-4 py-3 text-lg outline-none focus:border-brand" />
          <button className="px-5 rounded-2xl bg-card2 border border-line text-lg font-bold">أرسل</button></form>
        <p className="text-[11px] text-mute text-center">التعرّف على الصوت بيحتاج نت. من غير نت اكتب.</p></div>
    </div>}
  </>)
}
