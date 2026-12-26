import React, { useState } from 'react'
import { useGet } from '../lib/hooks.js'
import { api } from '../lib/api.js'
import { Btn, Card, Chip, Field, Select } from '../ui.jsx'
import { useApp } from '../store.jsx'
import ScopeManager from '../components/ScopeManager.jsx'

const APPS = [['reps', 'مندوب'], ['sales', 'مبيعات'], ['buy', 'مشتريات'], ['acc', 'حسابات'], ['driver', 'سواق']]
const APP_LABEL = Object.fromEntries(APPS)
const REPS_URL = (import.meta.env?.VITE_REPS_URL || 'https://kilani-reps.vercel.app')
const linkFor = (app) => app === 'reps' ? REPS_URL : app === 'driver' ? null : location.origin
const msgFor = (c) => { const l = linkFor(c.app); return l ? `أهلاً ${c.holder_name || ''}\nكود تفعيل تطبيقك: ${c.code}\nافتح الرابط: ${l}\nواضغط «أول مرة؟ فعّل الكود» وادخل الكود واختار كلمة سر.` : `أهلاً ${c.holder_name || ''}\nكود تفعيلك كسواق: ${c.code}\n(تطبيق السواق هيتبعتلك رابطه قريب)` }

function Section({ title, children, defaultOpen = false }) {
  const [o, setO] = useState(defaultOpen)
  return <Card className="overflow-hidden"><button onClick={() => setO(!o)} className="w-full p-4 flex items-center justify-between font-extrabold text-right"><span>{title}</span><span className="text-mute">{o ? '▲' : '▼'}</span></button>{o && <div className="p-4 pt-0">{children}</div>}</Card>
}

function Profile() {
  const { me, say, boot } = useApp()
  const [name, setName] = useState(me.name), [o, setO] = useState(''), [n, setN] = useState('')
  const saveName = async () => { try { await api('/auth/me', { method: 'PATCH', body: { name: name.trim() } }); say('اتغيّر الاسم'); boot() } catch (e) { say(e.message, 'bad') } }
  const savePw = async (e) => { e.preventDefault(); try { await api('/auth/change-password', { method: 'POST', body: { old_password: o, new_password: n } }); say('اتغيّرت كلمة السر'); setO(''); setN('') } catch (er) { say(er.message, 'bad') } }
  return <div>
    <div className="flex gap-2 items-end"><div className="flex-1"><Field label="الاسم" value={name} onChange={(e) => setName(e.target.value)} /></div><Btn kind="ghost" className="mb-3" disabled={name.trim().length < 2 || name === me.name} onClick={saveName}>حفظ</Btn></div>
    <form onSubmit={savePw}><Field label="كلمة السر الحالية" type="password" value={o} onChange={(e) => setO(e.target.value)} required /><Field label="كلمة السر الجديدة (6 على الأقل)" type="password" minLength={6} value={n} onChange={(e) => setN(e.target.value)} required /><Btn className="w-full">تغيير كلمة السر</Btn></form></div>
}

function Codes() {
  const { say } = useApp()
  const cd = useGet('/admin/codes')
  const [app, setApp] = useState('reps'), [name, setName] = useState(''), [fresh, setFresh] = useState(null), [busy, setBusy] = useState(false)
  const gen = async (e) => {
    e.preventDefault(); setBusy(true)
    try { const c = await api('/admin/codes', { method: 'POST', body: { app, holder_name: name.trim() } }); setFresh(c); setName(''); cd.reload() } catch (er) { say(er.message, 'bad') }
    setBusy(false)
  }
  const copy = async (c) => { try { await navigator.clipboard.writeText(msgFor(c)); say('اتنسخت الرسالة — ابعتها للموظف') } catch { say('مقدرتش أنسخ', 'bad') } }
  const act = async (path, opts, msg) => { try { await api(path, opts); say(msg); cd.reload() } catch (er) { say(er.message, 'bad') } }
  const state = (c) => c.status === 'stopped' ? ['bad', 'موقوف'] : c.activated_at ? ['ok', 'مفعّل'] : ['warn', 'لسه ما فعّلش']
  return (<div>
    <form onSubmit={gen} className="space-y-1">
      <Select label="الدور" value={app} onChange={(e) => setApp(e.target.value)}>{APPS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      <Field label="اسم الموظف" value={name} onChange={(e) => setName(e.target.value)} placeholder="مثال: محمود السيد" required minLength={2} />
      <Btn className="w-full" disabled={busy}>{busy ? '...' : '🔑 توليد الكود'}</Btn></form>
    {fresh && <Card className="mt-3 p-4 text-center border-brand"><div className="text-xs text-mute">كود {fresh.holder_name} — {APP_LABEL[fresh.app]}</div>
      <div className="text-4xl font-extrabold tracking-[.3em] my-2" dir="ltr">{fresh.code}</div>
      <div className="flex gap-2 justify-center"><Btn kind="ghost" onClick={() => copy(fresh)}>📋 نسخ الرسالة</Btn><a className="rounded-xl px-4 py-3 font-bold bg-ok text-white" target="_blank" rel="noreferrer" href={'https://wa.me/?text=' + encodeURIComponent(msgFor(fresh))}>واتساب</a></div>
      <p className="text-[11px] text-mute mt-2">اديه الكود للموظف. هو بيدخله في تطبيقه ويختار كلمة سره.</p></Card>}
    <h4 className="font-extrabold mt-5 mb-2">كل الأكواد ({cd.data?.length || 0})</h4>
    <div className="space-y-2">{(cd.data || []).map((c) => { const [t, tx] = state(c); return (
      <Card key={c.id} className="p-3"><div className="flex items-center justify-between gap-2"><div><b>{c.holder_name || '—'}</b> <Chip>{APP_LABEL[c.app]}</Chip></div><Chip tone={t}>{tx}</Chip></div>
        <div className="flex items-center justify-between mt-2"><span className="font-bold tracking-widest" dir="ltr">{c.code}</span>
          <div className="flex gap-1 flex-wrap justify-end">
            <Btn kind="ghost" className="!px-2.5 !py-1.5 text-xs" onClick={() => copy(c)}>نسخ</Btn>
            {c.device_id && <Btn kind="ghost" className="!px-2.5 !py-1.5 text-xs" onClick={() => confirm('فك ربط الجهاز؟ الموظف هيفعّل على موبايله الجديد.') && act(`/admin/codes/${c.id}/reset-device`, { method: 'POST' }, 'اتفك ربط الجهاز')}>فك الجهاز</Btn>}
            {c.status === 'stopped' ? <Btn kind="ok" className="!px-2.5 !py-1.5 text-xs" onClick={() => act(`/admin/codes/${c.id}`, { method: 'PATCH', query: { status: 'active' } }, 'اتشغّل')}>تشغيل</Btn>
              : <Btn kind="bad" className="!px-2.5 !py-1.5 text-xs" onClick={() => confirm('إيقاف الكود هيطلّع الموظف من التطبيق فوراً. متأكد؟') && act(`/admin/codes/${c.id}`, { method: 'PATCH', query: { status: 'stopped' } }, 'اتوقف')}>إيقاف</Btn>}
          </div></div></Card>) })}
      {!cd.data?.length && <p className="text-mute text-sm">لسه ما ولّدتش أكواد.</p>}</div></div>)
}

function Audit() {
  const au = useGet('/admin/audit', { limit: 80 }), cd = useGet('/admin/codes')
  const who = Object.fromEntries((cd.data || []).filter((c) => c.user_id).map((c) => [c.user_id, c.holder_name]))
  return <div className="space-y-1 text-sm">{(au.data || []).map((a) => <div key={a.id} className="flex justify-between gap-2 border-b border-line py-1.5"><span>{who[a.user_id] || (a.user_id ? '#' + a.user_id : 'النظام')} — <b>{a.action}</b></span><span className="text-mute text-xs whitespace-nowrap" dir="ltr">{String(a.ts).slice(0, 16).replace('T', ' ')}</span></div>)}{au.err && <p className="text-bad">{au.err}</p>}</div>
}

const ROLE_AR = [['acc', 'المحاسب'], ['sales', 'إدارة المبيعات'], ['buy', 'إدارة المشتريات']]
function ProfitLock() {
  const { say } = useApp()
  const st = useGet('/profit/status')
  const [cur, setCur] = useState(''), [nw, setNw] = useState(''), [roles, setRoles] = useState(null)
  const S = st.data, rs = roles ?? S?.roles ?? []
  const save = async (e) => {
    e.preventDefault()
    try { await api('/profit/settings', { method: 'PUT', body: { new_password: nw || undefined, current_password: cur || undefined, roles: rs } }); say('اتحفظ'); setCur(''); setNw(''); setRoles(null); st.reload() } catch (err) { say(err.message, 'bad') }
  }
  if (!S) return <p className="text-mute text-sm">...</p>
  return (
    <form onSubmit={save}>
      <p className="text-sm text-mute mb-3">كارت «الربح» بيفضل مقفول ومبيظهرش رقمه لحد ما حد يكتب باسورد الربح. الأدمن مسموح له دايمًا. {S.has_password ? '✔ فيه باسورد متحدد.' : '⚠ لسه مفيش باسورد — حدده الأول.'}</p>
      {S.has_password && <Field label="الباسورد الحالي" type="password" autoComplete="off" value={cur} onChange={(e) => setCur(e.target.value)} />}
      <Field label={S.has_password ? 'باسورد جديد (سيبه فاضي لو مش عايز تغيّره)' : 'باسورد الربح (4 على الأقل)'} type="password" autoComplete="off" value={nw} onChange={(e) => setNw(e.target.value)} />
      <div className="text-xs text-mute font-bold mb-1">مين غير الأدمن يقدر يحاول يفتح الربح (لازم يعرف الباسورد برضه)؟</div>
      <div className="flex flex-wrap gap-2 mb-3">{ROLE_AR.map(([k, t]) => { const on = rs.includes(k); return <button type="button" key={k} onClick={() => setRoles(on ? rs.filter((x) => x !== k) : [...rs, k])} className={`px-4 py-2 rounded-full border text-sm font-bold ${on ? 'bg-brand text-brand-ink border-brand' : 'border-line text-mute'}`}>{on ? '✔ ' : ''}{t}</button> })}</div>
      <Btn className="w-full">حفظ</Btn></form>)
}

function StopAll() {
  const { say } = useApp()
  const go = async () => {
    if (prompt('ده هيقفل السيستم على كل الموظفين. اكتب: اقفل الكل') !== 'اقفل الكل') return
    try { const r = await api('/admin/codes-stop-all', { method: 'POST' }); say(`اتوقف ${r.count} كود`) } catch (e) { say(e.message, 'bad') }
  }
  return <div className="px-3 pb-24"><button onClick={go} className="w-full rounded-xl border border-bad text-bad font-bold py-3">⛔ إيقاف كل الأكواد</button></div>
}

function SettingsMain() {
  const { logout } = useApp()
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem('kl_theme') || 'dark' } catch { return 'dark' } })
  const flip = () => { const t = theme === 'dark' ? 'light' : 'dark'; setTheme(t); document.documentElement.dataset.theme = t; try { localStorage.setItem('kl_theme', t) } catch {} }
  return (
    <div className="p-3 pb-24 space-y-3">
      <Section title="🔑 توليد كود تفعيل للموظفين" defaultOpen><Codes /></Section>
      <Section title="🔒 حماية كارت الربح (باسورد وصلاحيات)"><ProfitLock /></Section>
      <Section title="👤 حسابي (الاسم وكلمة السر)"><Profile /></Section>
      <Section title="🌗 المظهر"><Btn kind="ghost" onClick={flip}>{theme === 'dark' ? 'حوّل للفاتح ☀️' : 'حوّل للداكن 🌙'}</Btn></Section>
      <Section title="🕵️ سجل المراقبة (آخر العمليات)"><Audit /></Section>
      <Btn kind="ghost" className="w-full" onClick={logout}>تسجيل خروج</Btn>
    </div>)
}

export default function Settings(props) { return <><SettingsMain {...props} /><ScopeManager /><StopAll /></> }
