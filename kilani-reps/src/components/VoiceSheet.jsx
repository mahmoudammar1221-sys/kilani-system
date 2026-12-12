import React, { useRef, useState } from 'react'
import { listen } from '../lib/voice.js'
import { Btn, Sheet } from '../ui.jsx'

// إدخال صوتي بسيط (من غير روبوت): سجّل بصوتك أو اكتب الجملة، راجعها، وبعدين «طبّق».
export default function VoiceSheet({ open, onClose, onText, hint = 'قول مثلاً: «عيش بلدي خمسين وشامي 15 بسعر 14 وهدية اتنين فينو كاش»' }) {
  const [t, setT] = useState(''), [on, setOn] = useState(false), rec = useRef(null)
  const start = () => { setOn(true); rec.current = listen((x) => { setT(x); setOn(false) }, () => setOn(false)); if (!rec.current) setOn(false) }
  const supported = !!(globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition)
  return (
    <Sheet open={open} onClose={() => { try { rec.current?.stop() } catch {} onClose() }} title="إدخال بالصوت أو بالكتابة">
      <p className="text-sm text-mute mb-2">{hint}</p>
      <textarea value={t} onChange={(e) => setT(e.target.value)} rows={3} className="w-full rounded-xl bg-card2 border border-line p-3 outline-none focus:border-brand" placeholder="الكلام هيظهر هنا، تقدر تصلّحه أو تكتب بإيدك" />
      <div className="flex gap-2 mt-3">
        {supported ? <Btn kind="ghost" className="flex-1" onClick={start}>{on ? '🔴 بسمعك...' : '🎙️ سجّل'}</Btn> : <div className="flex-1 text-xs text-mute self-center">المتصفح ده مفيهوش تعرّف صوت — اكتب، أو استخدم ميكروفون كيبورد الموبايل</div>}
        <Btn className="flex-1" disabled={!t.trim()} onClick={() => { onText(t); setT('') }}>طبّق</Btn>
      </div>
    </Sheet>)
}
