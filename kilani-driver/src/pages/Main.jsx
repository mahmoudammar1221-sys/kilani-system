import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useGet, monthOf } from '../lib/hooks.js'
import { api } from '../lib/api.js'
import { egp, parseEgp } from '../lib/money.js'
import { Btn, Card, Chip, Field } from '../ui.jsx'
import { useApp } from '../store.jsx'

// التتبع: شغّال طول ما التطبيق مفتوح (حدود المتصفح). السواق هو اللي بيشغّله ويقفله.
function Tracking() {
  const { me, say, boot } = useApp()
  const [on, setOn] = useState(!!me.tracking_on), [last, setLast] = useState(null), [err, setErr] = useState('')
  const watch = useRef(null), sentAt = useRef(0)
  const stop = useCallback(() => { if (watch.current != null) navigator.geolocation.clearWatch(watch.current); watch.current = null }, [])
  const start = useCallback(() => {
    if (!navigator.geolocation) { setErr('الموبايل ده مش بيدعم تحديد المكان'); return }
    stop()
    watch.current = navigator.geolocation.watchPosition(async (p) => {
      setErr('')
      if (Date.now() - sentAt.current < 45000) return
      sentAt.current = Date.now()
      try { await api('/tracking/ping', { method: 'POST', body: { lat: p.coords.latitude, lng: p.coords.longitude, acc_m: Math.round(p.coords.accuracy) } }); setLast(new Date()) } catch {}
    }, (e) => setErr(e.code === 1 ? 'اسمح للتطبيق بالوصول للموقع من إعدادات المتصفح' : 'مش قادر أحدد مكانك دلوقتي'), { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 })
  }, [stop])
  useEffect(() => { if (on) start(); return stop }, []) // eslint-disable-line
  const flip = async () => {
    const n = !on
    try { await api('/tracking/toggle', { method: 'POST', body: { on: n } }); setOn(n); n ? start() : stop(); say(n ? 'التتبع شغّال' : 'التتبع اتقفل'); boot() } catch (e) { say(e.message, 'bad') }
  }
  return (
    <Card className="p-4"><div className="flex items-center justify-between gap-3">
      <div><div className="font-extrabold">📍 تتبع مكاني</div>
        <div className="text-xs text-mute mt-0.5">{on ? (last ? `آخر إرسال ${last.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}` : 'بيحدّد مكانك...') : 'مقفول — الإدارة مش شايفة مكانك'}</div></div>
      <button onClick={flip} aria-label="تتبع" className={`w-16 h-9 rounded-full p-1 transition ${on ? 'bg-ok' : 'bg-card2 border border-line'}`}><span className={`block w-7 h-7 rounded-full bg-white transition-all ${on ? 'mr-7' : 'mr-0'}`} /></button></div>
      {on && <p className="text-[11px] text-mute mt-2">التتبع بيشتغل والتطبيق مفتوح بس. سيب التطبيق مفتوح وإنت سايق.</p>}
      {err && <p className="text-sm text-bad mt-2">{err}</p>}</Card>)
}

const KINDS = [
  ['بنزين', '⛽', ['رقم العداد', 'نوع البنزينة']],
  ['تغيير زيت', '🛢️', ['رقم العداد', 'نوع الزيت', 'التغيير الجاي عند عداد']],
  ['صيانة', '🔧', ['رقم العداد', 'تفاصيل الصيانة', 'مكان الصيانة']],
  ['إصلاح', '🛠️', ['العطل', 'مكان الإصلاح']],
  ['غسيل عربية', '🚿', ['المغسلة']],
  ['رخصة وتأمين', '📄', ['النوع (رخصة / تأمين)', 'تاريخ الانتهاء']],
]
// بنختار تصنيف السيرفر المطابق، ولو مفيش بنستخدم «أخرى» واسم النوع محفوظ في الملاحظة
const serverCat = (name, list) => list.find((c) => c.includes(name.split(' ')[0])) || list.find((c) => c.includes('أخرى')) || name

export default function Main() {
  const { say } = useApp()
  const cats = useGet('/driver/categories')
  const [month, setMonth] = useState(monthOf()), [kind, setKind] = useState(null), [vals, setVals] = useState({}), [amt, setAmt] = useState(''), [busy, setBusy] = useState(false)
  const list = useGet('/driver/expenses', { month })
  const save = async (e) => {
    e.preventDefault()
    const c = parseEgp(amt); if (!c || c <= 0) return say('اكتب المبلغ بالأرقام', 'bad')
    setBusy(true)
    const [name, , fields] = kind, cat = serverCat(name, cats.data || [])
    const note = [name, ...fields.filter((f) => vals[f]?.trim()).map((f) => `${f}: ${vals[f].trim()}`)].join(' — ')
    try { await api('/driver/expenses', { method: 'POST', body: { category: cat, amount_c: c, note } }); say(`اتسجّل: ${name} ${egp(c)}`); setAmt(''); setVals({}); setKind(null); list.reload() } catch (er) { say(er.message, 'bad') }
    setBusy(false)
  }
  const del = async (id) => { if (!confirm('تمسح التكلفة دي؟ (في نفس اليوم بس)')) return; try { await api(`/driver/expenses/${id}`, { method: 'DELETE' }); say('اتمسحت'); list.reload() } catch (er) { say(er.message, 'bad') } }
  const D = list.data
  return (
    <div className="p-3 space-y-3 pb-16">
      <Tracking />
      <Card className="p-4"><h2 className="font-extrabold mb-3">➕ سجّل تكلفة العربية</h2>
        <div className="grid grid-cols-3 gap-2 mb-3">{KINDS.map((k) => <button type="button" key={k[0]} onClick={() => { setKind(k); setVals({}); setAmt('') }} className={`rounded-2xl py-3 text-sm font-bold border ${kind?.[0] === k[0] ? 'bg-brand text-brand-ink border-brand' : 'bg-card2 border-line'}`}><span className="block text-2xl">{k[1]}</span>{k[0]}</button>)}</div>
        {kind && <form onSubmit={save}>
          {kind[2].map((f) => <Field key={kind[0] + f} label={f} value={vals[f] || ''} onChange={(e) => setVals({ ...vals, [f]: e.target.value })} required={f === 'رقم العداد'} />)}
          <Field label="المبلغ (جنيه)" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} required />
          <Btn className="w-full" disabled={busy || !cats.data}>{busy ? '...' : 'حفظ'}</Btn></form>}
        <p className="text-[11px] text-mute mt-2">التكلفة بتدخل في حسابات الإدارة فوراً، والمبالغ الكبيرة بتتعلّم تنبيه للإدارة.</p></Card>
      <div className="flex items-center justify-between"><h2 className="font-extrabold">تكاليفي</h2><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="rounded-xl bg-card2 border border-line px-3 py-1.5 text-sm" /></div>
      {list.err && <p className="text-bad">{list.err}</p>}
      {D && <Card className="p-3 flex items-center justify-between"><span className="text-mute">إجمالي الشهر</span><b className="text-xl">{egp(D.total_c)}</b></Card>}
      <div className="space-y-2">{(D?.items || []).map((x) => (
        <Card key={x.id} className="p-3 flex items-center justify-between gap-2"><div><div className="font-bold">{x.category} <Chip>{x.day}</Chip></div>{x.note && <div className="text-xs text-mute">{x.note}</div>}</div>
          <div className="flex items-center gap-2"><b>{egp(x.amount_c)}</b>{x.can_delete && <button onClick={() => del(x.id)} className="text-bad text-xl px-1" aria-label="مسح">🗑</button>}</div></Card>))}
        {D && !D.items.length && <p className="text-center text-mute py-6">مفيش تكاليف الشهر ده.</p>}</div>
    </div>)
}
