import React, { useState } from 'react'
import { useGet, monthOf, todayStr } from '../lib/hooks.js'
import { api, download } from '../lib/api.js'
import { egp, parseEgp } from '../lib/money.js'
import { Btn, Card, Chip, Seg, Select, Table, Field, Stat } from '../ui.jsx'
import { useApp } from '../store.jsx'
import { Days } from './Sales.jsx'

const CATS = ['بنزين', 'صيانة عربيات', 'سلف', 'تالف', 'تغليف', 'عمولات', 'إيجار', 'مرتبات', 'كهرباء', 'مياه', 'نت وتليفونات', 'أخرى']

export default function Accounting() {
  const { scope } = useApp(), sp = scope === 'special'
  const [tab, setTab] = useState(sp ? 'special' : 'cash')
  const all = [['cash', 'الخزينة والمصروفات'], ['fixed', 'المصاريف الثابتة'], ['special', 'تكاليف خاصة'], ['tb', 'ميزان المراجعة'], ['jr', 'اليومية'], ['an', 'تنبيهات التلاعب'], ['dd', 'ختم المبيعات'], ['db', 'ختم المشتريات']]
  const opts = all.filter(([k]) => (sp ? ['special', 'an'] : ['cash', 'fixed', 'tb', 'jr', 'an', 'dd', 'db']).includes(k))
  return (<div className="p-3 pb-24"><div className="mb-3 overflow-x-auto"><Seg value={tab} onChange={setTab} options={opts} /></div>
    {tab === 'cash' && <Treasury />}{tab === 'fixed' && <Fixed />}{tab === 'special' && <SpecialCosts />}{tab === 'tb' && <TB />}{tab === 'jr' && <Journal />}{tab === 'an' && <Anomalies />}{tab === 'dd' && <Days division="sales" />}{tab === 'db' && <Days division="buy" />}</div>)
}

function Treasury() {
  const { say } = useApp()
  const tr = useGet('/treasury/summary'), reps = useGet('/reps'), hv = useGet('/handovers'), ex = useGet('/expenses', { month: monthOf(), scope: 'regular' })
  const cu = useGet('/customers'), [card, setCard] = useState(null)
  const sum = (a, k) => (a || []).reduce((t, x) => t + (x[k] || 0), 0)
  const cards = [
    ['cash', 'رصيد الخزينة', tr.data && egp(tr.data.cash_c)],
    ['ex', 'مصروفات الشهر المسجلة', ex.data && egp(sum(ex.data, 'amount_c'))],
    ['debt', 'الآجل على العملاء', cu.data && egp(sum(cu.data, 'debt_c'))],
    ['hv', 'عهدة المناديب', tr.data && egp(tr.data.reps_cash_custody_c)],
  ]
  const [cat, setCat] = useState('بنزين'), [amt, setAmt] = useState(''), [note, setNote] = useState(''), [rep, setRep] = useState(''), [rec, setRec] = useState('')
  const addEx = async () => { try { await api('/expenses', { method: 'POST', body: { kind: 'variable', category: cat, amount_c: parseEgp(amt), note: note || null } }); say('اتسجل'); setAmt(''); setNote(''); tr.reload(); ex.reload() } catch (e) { say(e.message, 'bad') } }
  const addHv = async () => { try { const r = await api('/handovers', { method: 'POST', body: { rep_id: +rep, received_c: parseEgp(rec) } }); say(r.diff_c ? `${r.diff_c > 0 ? 'عجز' : 'زيادة'} ${egp(Math.abs(r.diff_c))}` : 'مطابق ✔', r.diff_c ? 'bad' : 'ok'); setRec(''); tr.reload(); hv.reload() } catch (e) { say(e.message, 'bad') } }
  return (<div className="space-y-4">
    <div className="grid grid-cols-2 gap-2">{cards.map(([k, t, v]) => <button key={k} onClick={() => setCard(card === k ? null : k)} className="text-right"><Stat label={t} value={v ?? '—'} /></button>)}</div>
    {card === 'ex' && <Table head={['اليوم', 'النوع', 'المبلغ']} rows={(ex.data || []).map((e) => [e.day, e.category, egp(e.amount_c)])} />}
    {card === 'debt' && <Table head={['العميل', 'الآجل']} rows={(cu.data || []).filter((c) => c.debt_c > 0).map((c) => [c.name, egp(c.debt_c)])} />}
    {(card === 'hv' || card === 'cash') && <Table head={['المندوب', 'المتوقع', 'المستلم']} rows={(hv.data || []).map((h) => [h.rep, egp(h.expected_c), egp(h.received_c)])} />}
    <Card className="p-3"><b className="block mb-2">استلام كاش مندوب آخر اليوم</b>
      <Select label="المندوب" value={rep} onChange={(e) => setRep(e.target.value)}><option value="">اختار</option>{(reps.data || []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
      <Field label="المبلغ المستلم فعلاً" inputMode="decimal" value={rec} onChange={(e) => setRec(e.target.value)} /><Btn disabled={!rep || parseEgp(rec) == null} onClick={addHv}>تسجيل الاستلام</Btn>
      <div className="mt-3"><Table head={['المندوب', 'المتوقع', 'المستلم', 'الفرق']} rows={(hv.data || []).map((h) => [h.rep, egp(h.expected_c), egp(h.received_c), h.diff_c ? <Chip tone="bad">{h.diff_c > 0 ? 'عجز' : 'زيادة'} {egp(Math.abs(h.diff_c))}</Chip> : <Chip tone="ok">مطابق</Chip>])} /></div></Card>
    <Card className="p-3"><b className="block mb-2">مصروف نثري</b>
      <Select label="النوع" value={cat} onChange={(e) => setCat(e.target.value)}>{CATS.map((c) => <option key={c}>{c}</option>)}</Select>
      <Field label="المبلغ" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} /><Field label="ملاحظة" value={note} onChange={(e) => setNote(e.target.value)} />
      <Btn disabled={!parseEgp(amt)} onClick={addEx}>تسجيل المصروف</Btn></Card>
    <h3 className="font-bold">مصروفات الشهر</h3>
    <Table head={['اليوم', 'النوع', 'المبلغ', 'ملاحظة']} rows={(ex.data || []).map((e) => [e.day, e.category, egp(e.amount_c), e.note || ''])} />
    <Btn kind="ghost" onClick={() => download('/reports/export/accounts', { month: monthOf() }, `accounts-${monthOf()}.xlsx`).catch((e) => say(e.message, 'bad'))}>📥 Excel حسابات الشهر</Btn></div>)
}

function SpecialCosts() {
  const { say } = useApp()
  const m = monthOf(), inv = useGet('/invoices', { kind: 'special' }), ex = useGet('/expenses', { month: m, scope: 'special' })
  const [iid, setIid] = useState(''), [cat, setCat] = useState('تغليف'), [amt, setAmt] = useState(''), [note, setNote] = useState('')
  const add = async () => { try { await api('/expenses', { method: 'POST', body: { kind: 'variable', category: cat, amount_c: parseEgp(amt), note: note || null, scope: 'special', invoice_id: +iid } }); say('اتسجلت تكلفة خاصة'); setAmt(''); setNote(''); ex.reload() } catch (e) { say(e.message, 'bad') } }
  const no = Object.fromEntries((inv.data || []).map((i) => [i.id, i.no]))
  return (<div className="space-y-3"><Card className="p-3 text-sm text-mute">راجع الفاتورة الخاصة وسجّل عليها أي تكاليف (نقل، تغليف، عمولة...). بتتخصم من صافي ربحها الخاص بس، ومش بتدخل في مصروفات الشغل العادي.</Card>
    <Select label="الفاتورة الخاصة" value={iid} onChange={(e) => setIid(e.target.value)}><option value="">اختار</option>{(inv.data || []).map((i) => <option key={i.id} value={i.id}>{i.no} — {i.day} — {egp(i.due_c)}</option>)}</Select>
    <Select label="النوع" value={cat} onChange={(e) => setCat(e.target.value)}>{CATS.map((c) => <option key={c}>{c}</option>)}</Select>
    <Field label="المبلغ" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} /><Field label="ملاحظة" value={note} onChange={(e) => setNote(e.target.value)} />
    <Btn disabled={!iid || !parseEgp(amt)} onClick={add}>تسجيل التكلفة الخاصة</Btn>
    <Table head={['اليوم', 'الفاتورة', 'النوع', 'المبلغ']} rows={(ex.data || []).map((e) => [e.day, no[e.invoice_id] || e.invoice_id, e.category, egp(e.amount_c)])} /></div>)
}

function TB() {
  const t = useGet('/accounting/trial-balance')
  return (<div className="space-y-2">{t.data && <Chip tone={t.data.balanced ? 'ok' : 'bad'}>{t.data.balanced ? 'متزن ✔' : 'غير متزن!'} — مدين {egp(t.data.debit_c)} / دائن {egp(t.data.credit_c)}</Chip>}
    <Table head={['الكود', 'الحساب', 'مدين', 'دائن', 'الرصيد']} rows={(t.data?.rows || []).map((r) => [r.code, r.name, egp(r.debit_c), egp(r.credit_c), <b>{egp(r.balance_c)}</b>])} /></div>)
}

function Journal() {
  const j = useGet('/accounting/journal', { limit: 60 })
  return (<div className="space-y-2">{(j.data || []).map((e) => <Card key={e.id} className="p-3"><div className="text-xs text-mute">#{e.id} — {e.day}</div><div className="font-bold text-sm mb-1">{e.memo}</div>
    {e.lines.map((l, i) => <div key={i} className="flex justify-between text-sm"><span>{l.code} {l.name}</span><span>{l.debit_c ? 'م ' + egp(l.debit_c) : 'د ' + egp(l.credit_c)}</span></div>)}</Card>)}</div>)
}

function Anomalies() {
  const { say } = useApp()
  const a = useGet('/accounting/anomalies', {})
  const run = async () => { try { const r = await api('/accounting/anomalies/run', { method: 'POST' }); say(`لقيت ${r.found} (جديد ${r.new})`); a.reload() } catch (e) { say(e.message, 'bad') } }
  const set = async (id, status) => { try { await api(`/accounting/anomalies/${id}`, { method: 'PATCH', query: { status } }); a.reload() } catch (e) { say(e.message, 'bad') } }
  return (<div className="space-y-2"><Btn onClick={run}>🔎 افحص النهارده</Btn>
    {(a.data || []).map((x) => <Card key={x.id} className="p-3 flex items-center justify-between gap-2"><div><Chip tone={x.severity === 'high' ? 'bad' : x.severity === 'mid' ? 'warn' : 'mute'}>{x.rule}</Chip><div className="text-sm mt-1">{x.text}</div></div>
      <div className="flex gap-1 shrink-0"><Btn kind="ghost" className="!py-1 !px-2" onClick={() => set(x.id, 'explained')}>له تفسير</Btn><Btn kind="bad" className="!py-1 !px-2" onClick={() => set(x.id, 'confirmed')}>مؤكد</Btn></div></Card>)}
    {!a.data?.length && <p className="text-mute text-sm">مفيش تنبيهات مفتوحة.</p>}</div>)
}

// المصاريف الثابتة الشهرية: الحسابات بتحدد القيمة، والإدارة بتشوفها في كارت التكاليف (موزّعة على أيام الشهر الفعلية)
function Fixed() {
  const { say } = useApp()
  const f = useGet('/fixed-costs')
  const [name, setName] = useState(''), [amt, setAmt] = useState('')
  const save = async (n, a) => { const c = parseEgp(a); if (c == null || c < 0) return say('اكتب المبلغ بالأرقام', 'bad'); try { await api('/fixed-costs', { method: 'PUT', body: { name: n, monthly_c: c } }); say('اتحفظ'); setName(''); setAmt(''); f.reload() } catch (e) { say(e.message, 'bad') } }
  const del = async (n) => { if (!confirm(`تمسح بند «${n}»؟`)) return; try { await api('/fixed-costs/' + encodeURIComponent(n), { method: 'DELETE' }); f.reload() } catch (e) { say(e.message, 'bad') } }
  return (<div className="space-y-3">
    <Card className="p-3 text-sm text-mute">البنود دي بتتوزّع على أيام الشهر الفعلية وبتدخل في كارت «التكاليف» والربح عند الإدارة. الفلوس الفعلية اللي اتدفعت سجّلها من «الخزينة والمصروفات».</Card>
    <Stat label="إجمالي الثابت الشهري" value={egp(f.data?.total_c || 0)} />
    <div className="space-y-2">{(f.data?.items || []).map((i) => <FixedRow key={i.name + i.monthly_c} i={i} onSave={save} onDel={del} />)}
      {f.data && !f.data.items.length && <p className="text-mute text-sm">مفيش بنود. ضيف أول بند تحت (إيجار، مرتبات، كهرباء...).</p>}</div>
    <Card className="p-3"><b className="block mb-2">بند جديد</b><Field label="الاسم" value={name} onChange={(e) => setName(e.target.value)} placeholder="مثال: إيجار" /><Field label="المبلغ الشهري (جنيه)" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} />
      <Btn className="w-full" disabled={name.trim().length < 2 || !amt} onClick={() => save(name.trim(), amt)}>إضافة</Btn></Card></div>)
}
function FixedRow({ i, onSave, onDel }) {
  const [v, setV] = useState(String(i.monthly_c / 100))
  return <Card className="p-3 flex items-center gap-2"><div className="flex-1 font-bold">{i.name}</div>
    <input value={v} onChange={(e) => setV(e.target.value)} onBlur={() => parseEgp(v) !== i.monthly_c && onSave(i.name, v)} inputMode="decimal" className="w-28 rounded-xl bg-card2 border border-line px-2 py-2 text-center outline-none focus:border-brand" />
    <span className="text-mute text-sm">ج/شهر</span><button onClick={() => onDel(i.name)} className="text-bad text-xl px-1">×</button></Card>
}
