import React, { useState } from 'react'
import { useGet, monthOf, todayStr } from '../lib/hooks.js'
import { api, download } from '../lib/api.js'
import { egp, parseEgp } from '../lib/money.js'
import { Btn, Card, Chip, Seg, Select, Table, Field, Stat } from '../ui.jsx'
import { useApp } from '../store.jsx'
import { Days } from './Sales.jsx'

const CATS = ['بنزين', 'صيانة عربيات', 'سلف', 'تالف', 'تغليف', 'عمولات', 'إيجار', 'مرتبات', 'كهرباء', 'مياه', 'نت وتليفونات', 'أخرى']

export default function Accounting() {
  const [tab, setTab] = useState('cash')
  return (<div className="p-3 pb-24"><div className="mb-3 overflow-x-auto"><Seg value={tab} onChange={setTab} options={[['cash', 'الخزينة والمصروفات'], ['special', 'تكاليف خاصة'], ['tb', 'ميزان المراجعة'], ['jr', 'اليومية'], ['an', 'تنبيهات التلاعب'], ['dd', 'ختم المبيعات'], ['db', 'ختم المشتريات']]} /></div>
    {tab === 'cash' && <Treasury />}{tab === 'special' && <SpecialCosts />}{tab === 'tb' && <TB />}{tab === 'jr' && <Journal />}{tab === 'an' && <Anomalies />}{tab === 'dd' && <Days division="sales" />}{tab === 'db' && <Days division="buy" />}</div>)
}

function Treasury() {
  const { say } = useApp()
  const tr = useGet('/treasury/summary'), reps = useGet('/reps'), hv = useGet('/handovers'), ex = useGet('/expenses', { month: monthOf(), scope: 'regular' })
  const [cat, setCat] = useState('بنزين'), [amt, setAmt] = useState(''), [note, setNote] = useState(''), [rep, setRep] = useState(''), [rec, setRec] = useState('')
  const addEx = async () => { try { await api('/expenses', { method: 'POST', body: { kind: 'variable', category: cat, amount_c: parseEgp(amt), note: note || null } }); say('اتسجل'); setAmt(''); setNote(''); tr.reload(); ex.reload() } catch (e) { say(e.message, 'bad') } }
  const addHv = async () => { try { const r = await api('/handovers', { method: 'POST', body: { rep_id: +rep, received_c: parseEgp(rec) } }); say(r.diff_c ? `${r.diff_c > 0 ? 'عجز' : 'زيادة'} ${egp(Math.abs(r.diff_c))}` : 'مطابق ✔', r.diff_c ? 'bad' : 'ok'); setRec(''); tr.reload(); hv.reload() } catch (e) { say(e.message, 'bad') } }
  return (<div className="space-y-4">
    <div className="grid grid-cols-2 gap-2"><Stat label="رصيد الخزينة" value={egp(tr.data?.cash_c || 0)} tone="text-ok" /><Stat label="عهدة المناديب (لسه ماتسلّمتش)" value={egp(tr.data?.reps_cash_custody_c || 0)} tone="text-warn" /></div>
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
