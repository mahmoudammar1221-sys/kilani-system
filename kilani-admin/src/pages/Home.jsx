import React, { useState } from 'react'
import { useGet, todayStr } from '../lib/hooks.js'
import { api, profitOpen, setProfitToken } from '../lib/api.js'
import { egp } from '../lib/money.js'
import { Btn, Card, Chip, Field, Seg, Sheet, Table } from '../ui.jsx'
import { useApp } from '../store.jsx'

const ICON = { purchases: '🛒', sales: '🧾', costs: '💸', profit: '📈', collected: '💵', credit: '⏳', returns: '↩️', returned: '🚚', gifts: '🎁' }
const OP = { '+': '＋', '-': '−', '=': '＝', info: 'ⓘ' }

// تفاصيل كارت: الرقم + اتحسب ازاي + اللي ورا الرقم
function Detail({ k, q, onClose }) {
  const [alt, setAlt] = useState(false)
  const r = useGet(`/reports/card/${k}`, q, !!k)
  const D = r.data
  return (
    <Sheet open={!!k} onClose={onClose} title={D?.title || '...'}>
      {r.err && <p className="text-bad">{r.err}</p>}
      {D && <div className="space-y-4 pb-6">
        <div className="text-center">
          <div className="text-3xl font-extrabold">{egp(alt && D.alt_total_c != null ? D.alt_total_c : D.total_c)}</div>
          {D.alt_total_c != null && <button onClick={() => setAlt(!alt)} className="mt-1 text-sm text-brand underline">{alt ? 'اعرضه بسعر الشراء' : `اعرضه ${D.alt_label}`}</button>}
          <div className="text-xs text-mute mt-1">{D.period.from} → {D.period.to}</div>
          <p className="text-sm text-mute mt-2">{D.help}</p></div>
        {D.formula.length > 0 && <div><h4 className="font-extrabold mb-2">اتحسبت ازاي</h4>
          <Card className="divide-y divide-line">{D.formula.map((f, i) => (
            <div key={i} className={`p-3 flex items-start gap-2 ${f.op === '=' ? 'bg-brand/10 font-extrabold' : ''} ${f.op === 'info' ? 'text-mute' : ''}`}>
              <span className="w-6 text-center">{OP[f.op]}</span>
              <div className="flex-1"><div>{f.label}</div>{f.note && <div className="text-[11px] text-mute font-normal">{f.note}</div>}</div>
              <div className="whitespace-nowrap">{egp(f.amount_c)}</div></div>))}</Card></div>}
        {D.sections.map((s, i) => <div key={i}><h4 className="font-extrabold mb-2">{s.title}</h4>
          <Card className="divide-y divide-line">{s.rows.map((x, j) => (
            <div key={j} className="p-3 flex items-center justify-between gap-2"><div><div>{x.label}</div>{x.sub && <div className="text-[11px] text-mute">{x.sub}</div>}</div><b className="whitespace-nowrap">{egp(x.amount_c)}</b></div>))}</Card></div>)}
        {D.notes.length > 0 && <div className="rounded-2xl bg-card2 p-3 text-sm space-y-1">{D.notes.map((n, i) => <p key={i}>💡 {n}</p>)}</div>}
      </div>}
    </Sheet>)
}

function Alerts() {
  const { say } = useApp()
  const ap = useGet('/approvals', {}), an = useGet('/accounting/anomalies', { status: 'open' })
  const decide = async (id, decision) => { try { await api(`/approvals/${id}/decision`, { method: 'POST', body: { decision } }); say('تم'); ap.reload() } catch (e) { say(e.message, 'bad') } }
  const seen = async (id) => { try { await api(`/accounting/anomalies/${id}`, { method: 'PATCH', query: { status: 'explained' } }); an.reload() } catch (e) { say(e.message, 'bad') } }
  const A = ap.data || [], N = an.data || []
  if (!A.length && !N.length) return null
  return (
    <section><h2 className="font-extrabold text-lg mb-2">🔔 تنبيهات واعتمادات ({A.length + N.length})</h2>
      <div className="space-y-2">
        {A.map((a) => <Card key={'a' + a.id} className="p-3 flex items-center justify-between gap-2"><div><Chip tone="brand">{a.kind}</Chip><div className="text-sm mt-1">{a.text}</div></div>
          <div className="flex gap-1 shrink-0"><Btn kind="ok" className="!px-3 !py-2" onClick={() => decide(a.id, 'ok')}>اعتماد</Btn><Btn kind="bad" className="!px-3 !py-2" onClick={() => decide(a.id, 'rejected')}>رفض</Btn></div></Card>)}
        {N.map((a) => <Card key={'n' + a.id} className="p-3 flex items-center justify-between gap-2"><div><Chip tone={a.severity === 'high' ? 'bad' : 'warn'}>{a.severity === 'high' ? 'خطير' : 'انتبه'}</Chip><div className="text-sm mt-1">{a.text}</div></div>
          <Btn kind="ghost" className="!px-3 !py-2 shrink-0" onClick={() => seen(a.id)}>اتراجع</Btn></Card>)}
      </div></section>)
}

// "ابدأ من هنا": بيختفي لما كل الخطوات تخلص
function Setup({ go }) {
  const p = useGet('/products', { include_inactive: true }), rg = useGet('/regions'), cd = useGet('/admin/codes')
  if (!p.data || !rg.data || !cd.data) return null
  const steps = [
    [p.data.length > 0, 'أضف الأصناف (اسم + سعر شراء)', 'products', 'الأصناف'],
    [rg.data.some((r) => r.active && r.rep_id && r.products_count > 0), 'أنشئ منطقة، حدد مندوبها وأسعار بيع أصنافها', 'regions', 'المناطق'],
    [cd.data.length > 0, 'ولّد كود تفعيل لكل موظف', 'settings', 'الإعدادات'],
  ]
  if (steps.every((s) => s[0])) return null
  return (
    <Card className="p-4 border-brand"><h2 className="font-extrabold mb-2">🚀 ابدأ من هنا</h2>
      <div className="space-y-2">{steps.map(([done, t, tab, name], i) => (
        <div key={i} className="flex items-center gap-3"><span className={`w-6 h-6 rounded-full grid place-items-center text-xs font-bold ${done ? 'bg-ok text-white' : 'bg-card2 text-mute'}`}>{done ? '✓' : i + 1}</span>
          <span className={`flex-1 text-sm ${done ? 'line-through text-mute' : ''}`}>{t}</span>
          {!done && <Btn kind="ghost" className="!px-3 !py-1.5 text-sm" onClick={() => go(tab)}>{name}</Btn>}</div>))}</div></Card>)
}

// فتح كارت الربح بالباسورد
function Unlock({ open, onClose, onDone }) {
  const { say } = useApp()
  const [pw, setPw] = useState(''), [busy, setBusy] = useState(false)
  const go = async (e) => {
    e.preventDefault(); setBusy(true)
    try { const r = await api('/profit/unlock', { method: 'POST', body: { password: pw } }); setProfitToken(r.token, r.expires_in); setPw(''); say('اتفتح لمدة 10 دقايق'); onDone() }
    catch (err) { say(err.message, 'bad') } finally { setBusy(false) }
  }
  return (
    <Sheet open={open} onClose={onClose} title="🔒 الربح">
      <form onSubmit={go} className="pb-6">
        <p className="text-sm text-mute mb-3">الرقم ده محمي. اكتب باسورد الربح عشان يظهر.</p>
        <Field label="باسورد الربح" type="password" autoFocus autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} />
        <Btn className="w-full" disabled={!pw || busy}>فتح</Btn></form>
    </Sheet>)
}

// رسم بياني بيتحرك يمين وشمال (بيقف لما تلمسه)
function Strip({ cards }) {
  const max = Math.max(1, ...cards.map((c) => Math.abs(c.value_c || 0)))
  return (<div className="overflow-x-auto rounded-2xl border border-line bg-card p-3">
    <style>{'@keyframes klslide{from{transform:translateX(0)}to{transform:translateX(60px)}}.klstrip{animation:klslide 5s ease-in-out infinite alternate}.klstrip:hover,.klstrip:active{animation-play-state:paused}'}</style>
    <div className="klstrip flex items-end gap-4 w-max px-16">{cards.map((c) => <div key={c.key} className="text-center w-24">
      <div className="text-[11px]">{egp(c.value_c)}</div>
      <div className={`mx-auto w-8 rounded-t-lg ${c.value_c < 0 ? 'bg-bad' : 'bg-brand'}`} style={{ height: 4 + (Math.abs(c.value_c || 0) / max) * 90 }} />
      <div className="text-[11px] text-mute">{c.title}</div></div>)}</div></div>)
}

export default function Home({ go }) {
  const { scope } = useApp()
  const [mode, setMode] = useState('month'), [day, setDay] = useState(todayStr()), [open, setOpen] = useState(null), [alt, setAlt] = useState(false), [ul, setUl] = useState(false)
  const q = { mode, day, scope }
  const d = useGet('/reports/dashboard', q), sp = useGet('/reports/special', { mode, day }, scope !== 'regular')
  const D = d.data
  const reloadAll = () => { d.reload(); sp.reload() }
  const lockAgain = () => { setProfitToken(null); reloadAll() }
  return (
    <div className="p-3 space-y-4 pb-24">
      <div className="sticky top-0 z-10 -mx-3 px-3 py-2 bg-bg/95 backdrop-blur flex flex-wrap gap-2 items-center">
        <Seg value={mode} onChange={setMode} options={[['day', 'يوم'], ['month', 'شهر'], ['year', 'سنة']]} />
        <input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="rounded-xl bg-card2 border border-line px-3 py-1.5 text-sm" />
      </div>
      <Setup go={go} />
      {d.err && <p className="text-bad">{d.err}</p>}
      {D && <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">{D.cards.map((c) => {
        const isGift = c.key === 'gifts', big = isGift && alt ? c.alt_value_c : c.value_c
        const tone = c.key === 'profit' ? (c.value_c >= 0 ? 'text-ok' : 'text-bad') : ''
        if (c.key === 'profit' && c.locked) return (
          <Card key={c.key} className="p-3 text-right cursor-pointer active:scale-[.99] border-brand" onClick={() => setUl(true)}>
            <div className="flex items-center justify-between"><div className="font-bold">{ICON.profit} {c.title}</div><span className="text-mute text-xs">🔒 مقفول</span></div>
            <div className="text-2xl font-extrabold mt-1 text-mute">••••••</div>
            <div className="mt-1 text-[11px] text-mute">اضغط وادخل الباسورد</div></Card>)
        return (
          <Card key={c.key} className={`p-3 text-right cursor-pointer active:scale-[.99] ${c.key === 'profit' ? 'border-brand' : ''}`} onClick={() => setOpen(c.key)}>
            <div className="flex items-center justify-between"><div className="font-bold">{ICON[c.key]} {c.title}</div><span className="text-mute text-xs">تفاصيل ‹</span></div>
            <div className={`text-2xl font-extrabold mt-1 ${tone}`}>{egp(big)}</div>
            {isGift && <button onClick={(e) => { e.stopPropagation(); setAlt(!alt) }} className="text-[11px] text-brand underline">{alt ? c.alt_label : c.value_label} — اضغط للتبديل</button>}
            {c.key === 'profit' && profitOpen() && <button onClick={(e) => { e.stopPropagation(); lockAgain() }} className="text-[11px] text-brand underline">🔒 اقفله دلوقتي</button>}
            <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-mute">{c.sub.map((s) => <span key={s.label}>{s.label}: {s.kind === 'count' ? s.value : egp(s.value)}</span>)}</div>
          </Card>)
      })}</div>}
      {D && <Strip cards={D.cards.filter((c) => !c.locked)} />}
      {D && <p className="text-xs text-mute">💡 المشتريات مش بتتخصم من الربح (بضاعة في المخزن مش مصروف). اضغط أي كارت تشوف اتحسب ازاي.</p>}

      <Alerts />

      {scope !== 'regular' && sp.data && <section><h2 className="font-extrabold text-lg mb-2">الفواتير الخاصة</h2>
        <Table head={['التاريخ', 'الفاتورة', 'العميل', 'البيع', 'ربح الفاتورة', 'تكاليفها', 'صافي ربحها']}
          rows={sp.data.invoices.map((i) => [i.day, i.no, i.customer, egp(i.sale_c), i.profit_c == null ? '🔒' : egp(i.profit_c), egp(i.costs_c), i.net_profit_c == null ? '🔒' : <b className={i.net_profit_c >= 0 ? 'text-ok' : 'text-bad'}>{egp(i.net_profit_c)}</b>])} empty="مفيش فواتير خاصة في الفترة" /></section>}
      <Detail k={open} q={q} onClose={() => setOpen(null)} />
      <Unlock open={ul} onClose={() => setUl(false)} onDone={() => { setUl(false); reloadAll() }} />
    </div>)
}
