import React, { useEffect, useRef, useState } from 'react'
import { useApp } from '../store.jsx'
import { api, setToken } from '../lib/api.js'
import { getFix, DEV } from '../lib/geo.js'
import { Btn, Card, Chip, Field } from '../ui.jsx'
import { queued } from '../lib/queue.js'
import { cleanDevice } from '../lib/clean.js'

export function Receipts() {
  const { products } = useApp()
  const [d, setD] = useState(null), [open, setOpen] = useState(null)
  const [names, setNames] = useState({})
  useEffect(() => { api('/product-names').then(setNames).catch(() => {}) }, [])
  useEffect(() => { api('/receipts').then(setD).catch(() => setD({})) }, [])
  const name = (id) => products.find((p) => p.id === +id)?.name || (names[id] ? `${names[id]} (ملوش سعر في منطقتك)` : '#' + id)
  if (!d) return <p className="p-4 text-mute">بحمّل...</p>
  const days = Object.keys(d).sort().reverse()
  return <div className="p-3 pb-24 space-y-2">{days.map((day) => (
    <Card key={day} className="p-3"><button className="w-full flex justify-between font-bold" onClick={() => setOpen(open === day ? null : day)}>
      <span>{new Date(day).toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' })}</span><span className="text-mute">{open === day ? '▲' : '▼'}</span></button>
      {open === day && <div className="mt-2 space-y-1 text-sm">{Object.entries(d[day]).map(([pid, q]) => <div key={pid} className="flex justify-between"><span>{name(pid)}</span><b>{q}</b></div>)}</div>}</Card>))}
    {!days.length && <p className="text-center text-mute mt-10">مفيش استلامات لسه.</p>}</div>
}

export function Chat() {
  const { me, say } = useApp()
  const [m, setM] = useState([]), [t, setT] = useState(''), end = useRef()
  const pull = () => api('/chat').then(setM).catch(() => {})
  useEffect(() => { pull(); const i = setInterval(pull, 10000); return () => clearInterval(i) }, [])
  useEffect(() => { end.current?.scrollIntoView() }, [m.length])
  const send = async () => { if (!t.trim()) return; try { await api('/chat', { method: 'POST', body: { body: t.trim(), kind: 'text' } }); setT(''); pull() } catch (e) { say(e.message, 'bad') } }
  return <div className="flex flex-col h-[calc(100dvh-4rem)]"><div className="flex-1 overflow-auto p-3 space-y-2">
    {m.map((x) => <div key={x.id} className={`max-w-[80%] rounded-2xl px-3 py-2 ${x.from_id === me.id ? 'bg-brand text-brand-ink mr-auto' : 'bg-card border border-line'}`}>
      {x.from_id !== me.id && <div className="text-[11px] opacity-70">{x.from}</div>}{x.kind === 'voice' ? `🎤 رسالة صوتية (${x.voice_secs || 0}ث)` : x.body}</div>)}<div ref={end} /></div>
    <div className="p-2 flex gap-2 border-t border-line bg-bg"><input value={t} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="اكتب رسالة" className="flex-1 rounded-xl bg-card2 px-3 py-3 outline-none" /><Btn onClick={send}>إرسال</Btn></div></div>
}

export function Settings() {
  const { me, setMe, say, logout } = useApp()
  const [o, setO] = useState(''), [n, setN] = useState(''), [theme, setTheme] = useState(() => { try { return localStorage.getItem('kl_theme') || 'dark' } catch { return 'dark' } })
  const [dev, setDev] = useState(false), [sim, setSim] = useState('')
  const applyTheme = (v) => { setTheme(v); document.documentElement.dataset.theme = v; try { localStorage.setItem('kl_theme', v) } catch {} }
  const toggle = async () => { try { const r = await api('/tracking/toggle', { method: 'POST', body: { on: !me.tracking_on } }); setMe({ ...me, tracking_on: r.on }); if (r.on) getFix() } catch (e) { say(e.message, 'bad') } }
  const pw = async () => { try { await api('/auth/change-password', { method: 'POST', body: { old_password: o, new_password: n } }); say('اتغيرت'); setO(''); setN('') } catch (e) { say(e.message, 'bad') } }
  const setSimLoc = () => { const [la, ln] = sim.split(',').map(Number); if (isNaN(la) || isNaN(ln)) return say('اكتب lat,lng', 'bad'); try { localStorage.setItem('kl_sim', JSON.stringify({ lat: la, lng: ln })) } catch {} ; say('الموقع المحاكى اتفعّل') }
  return <div className="p-3 pb-24 space-y-3">
    <Card className="p-3"><b>{me.name}</b><div className="text-xs text-mute">حدك: سعر ±{me.price_limit_pct}% — هدايا حتى {me.gift_limit_c / 100} ج</div></Card>
    <Card className="p-3 flex items-center justify-between"><div><b>التتبّع</b><div className="text-xs text-mute">بيتسجّل إنك شغّلته أو قفلته. مع كل فاتورة بنسجّل موقعك تلقائي.</div></div>
      <Btn kind={me.tracking_on ? 'ok' : 'ghost'} onClick={toggle}>{me.tracking_on ? 'شغّال' : 'مقفول'}</Btn></Card>
    <Card className="p-3 flex items-center justify-between"><b>المظهر</b><div className="flex gap-1">{[['dark', 'داكن'], ['light', 'فاتح']].map(([k, t]) => <button key={k} onClick={() => applyTheme(k)} className={`px-3 py-1 rounded-lg border ${theme === k ? 'bg-brand text-brand-ink border-brand' : 'border-line'}`}>{t}</button>)}</div></Card>
    <Card className="p-3"><b className="block mb-2">تغيير كلمة السر</b><Field label="الحالية" type="password" value={o} onChange={(e) => setO(e.target.value)} /><Field label="الجديدة" type="password" value={n} onChange={(e) => setN(e.target.value)} /><Btn disabled={!o || n.length < 6} onClick={pw}>تغيير</Btn></Card>
    <Btn kind="ghost" className="w-full" onClick={() => { if (queued().length) return say(`فيه ${queued().length} فاتورة لسه ماتبعتتش — استنى لحد ما النت يرجع`, 'bad'); if (confirm('تنضيف التطبيق: بيفضل دخولك وبياناتك على السيرفر. تكمل؟')) cleanDevice(["kl_token", "kl_dev", "kl_theme"]) }}>🧹 تنضيف التطبيق (شهر جديد)</Btn>
    <Btn kind="ghost" className="w-full" onClick={logout}>تسجيل خروج</Btn>
    {DEV && <Card className="p-3 border-warn"><button onClick={() => setDev(!dev)} className="font-bold text-warn">🛠 وضع المطوّر (مش بيظهر في الإنتاج)</button>
      {dev && <div className="mt-3"><Field label="محاكاة موقع lat,lng" value={sim} onChange={(e) => setSim(e.target.value)} placeholder="29.9602,31.2569" /><div className="flex gap-2"><Btn kind="ghost" onClick={setSimLoc}>فعّل</Btn><Btn kind="ghost" onClick={() => { try { localStorage.removeItem('kl_sim') } catch {} ; say('اتلغى') }}>إلغاء</Btn></div>
        <p className="text-xs text-mute mt-3">إعادة فتح اليوم: من حساب الأدمن فقط (POST /api/dev/reopen-day/ID) وبـDEV_MODE=true في الباك إند.</p></div>}</Card>}
  </div>
}
