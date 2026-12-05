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

export default function Main() {
  const { say } = useApp()
  const cats = useGet('/driver/categories')
  const [month, setMonth] = useState(monthOf()), [cat, setCat] = useState(''), [amt, setAmt] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(false)
  const list = useGet('/driver/expenses', { month })
  useEffect(() => { if (!cat && cats.data?.length) setCat(cats.data[0]) }, [cats.data, cat])
  const save = async (e) => {
    e.preventDefault()
    const c = parseEgp(amt); if (!c || c <= 0) return say('اكتب المبلغ بالأرقام', 'bad')
    setBusy(true)
    try { await api('/driver/expenses', { method: 'POST', body: { category: cat, amount_c: c, note: note.trim() || null } }); say(`اتسجّل: ${cat} ${egp(c)}`); setAmt(''); setNote(''); list.reload() } catch (er) { say(er.message, 'bad') }
    setBusy(false)
  }
  const del = async (id) => { if (!confirm('تمسح التكلفة دي؟ (في نفس اليوم بس)')) return; try { await api(`/driver/expenses/${id}`, { method: 'DELETE' }); say('اتمسحت'); list.reload() } catch (er) { say(er.message, 'bad') } }
  const D = list.data
  return (
    <div className="p-3 space-y-3 pb-16">
      <Tracking />
      <Card className="p-4"><h2 className="font-extrabold mb-3">➕ سجّل تكلفة العربية</h2>
        <form onSubmit={save}>
          <div className="flex flex-wrap gap-2 mb-3">{(cats.data || []).map((c) => <button type="button" key={c} onClick={() => setCat(c)} className={`rounded-full px-4 py-2 text-sm font-bold border ${cat === c ? 'bg-brand text-brand-ink border-brand' : 'bg-card2 border-line text-mute'}`}>{c}</button>)}</div>
          <Field label="المبلغ (جنيه)" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} placeholder="مثال: 350 أو 350.5" required />
          <Field label="ملاحظة (اختياري)" value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثال: بنزين 92 — محطة التعاون" />
          <Btn className="w-full" disabled={busy}>{busy ? '...' : 'تسجيل'}</Btn></form>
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
