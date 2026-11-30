import React, { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.jsx'
import { api } from '../lib/api.js'
import { Btn } from '../ui.jsx'

// شات جماعي: كل الموظفين والمناديب والسواقين والإدارة في نفس المحادثة
export default function Chat() {
  const { me, say } = useApp()
  const [m, setM] = useState([]), [t, setT] = useState(''), end = useRef()
  const pull = () => api('/chat').then(setM).catch(() => {})
  useEffect(() => { pull(); const i = setInterval(pull, 8000); return () => clearInterval(i) }, [])
  useEffect(() => { end.current?.scrollIntoView() }, [m.length])
  const send = async () => { if (!t.trim()) return; try { await api('/chat', { method: 'POST', body: { body: t.trim(), kind: 'text' } }); setT(''); pull() } catch (e) { say(e.message, 'bad') } }
  return (
    <div className="flex flex-col h-[calc(100dvh-8.5rem)] md:h-[calc(100dvh-4.5rem)]">
      <div className="flex-1 overflow-auto p-3 space-y-2">
        {!m.length && <p className="text-center text-mute mt-10">مفيش رسايل لسه. ابدأ المحادثة 👋</p>}
        {m.map((x) => <div key={x.id} className={`max-w-[80%] rounded-2xl px-3 py-2 ${x.from_id === me.id ? 'bg-brand text-brand-ink mr-auto' : 'bg-card border border-line'}`}>
          {x.from_id !== me.id && <div className="text-[11px] opacity-70">{x.from}</div>}{x.kind === 'voice' ? `🎤 رسالة صوتية (${x.voice_secs || 0}ث)` : x.body}</div>)}<div ref={end} /></div>
      <div className="p-2 flex gap-2 border-t border-line bg-bg"><input value={t} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="اكتب رسالة للكل" className="flex-1 rounded-xl bg-card2 px-3 py-3 outline-none" /><Btn onClick={send}>إرسال</Btn></div>
    </div>)
}
