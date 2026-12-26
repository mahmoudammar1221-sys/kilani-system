import React, { useState } from 'react'
import { useGet, monthOf, todayStr } from '../lib/hooks.js'
import { api } from '../lib/api.js'
import { egp, parseEgp } from '../lib/money.js'
import { Btn, Card, Field, Table } from '../ui.jsx'
import { useApp } from '../store.jsx'

export default function Staff() {
  const { say } = useApp()
  const [month, setMonth] = useState(monthOf()), s = useGet('/hr', { month })
  const [name, setName] = useState(''), [sal, setSal] = useState(''), [open, setOpen] = useState(null), [amt, setAmt] = useState(''), [ded, setDed] = useState(''), [busy, setBusy] = useState(false)
  const run = async (path, opts, ok) => {
    setBusy(true)
    try { await api(path, opts); say(ok); setAmt(''); setDed(''); s.reload() } catch (e) { say(e.message, 'bad') }
    setBusy(false)
  }
  const now = () => new Date().toTimeString().slice(0, 5)
  const day = (e, body, ok) => run(`/hr/employees/${e.id}/today`, { method: 'PUT', body }, ok)
  return (<div className="p-3 pb-24 space-y-3">
    <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="rounded-xl bg-card2 border border-line px-3 py-1.5" />
    {s.err && <p className="text-bad">{s.err}</p>}
    {(s.data || []).map((e) => { const t = e.days.find((d) => d.day === todayStr()), live = month === monthOf() && e.paid_c == null; return (
      <Card key={e.id} className="p-3 space-y-2">
        <button className="w-full flex justify-between font-bold" onClick={() => { setOpen(open === e.id ? null : e.id); setAmt(''); setDed('') }}><span>{e.name}</span><span>{e.paid_c != null ? `اتصرف ${egp(e.paid_c)}` : `الصافي ${egp(e.net_c)}`}</span></button>
        {open === e.id && <>
          <div className="text-sm">المرتب {egp(e.monthly_c)} — خصم {egp(e.deductions_c)} — سلف {egp(e.advances_c)}</div>
          {live && <>
            <div className="text-sm">النهارده: {t ? (t.absent ? 'غايب' : `حضور ${t.check_in || '—'} / انصراف ${t.check_out || '—'}`) : 'لسه'}</div>
            <div className="flex gap-2 flex-wrap"><Btn disabled={busy} onClick={() => day(e, { check_in: now() }, 'اتسجل الحضور')}>حضور</Btn><Btn disabled={busy} onClick={() => day(e, { check_out: now() }, 'اتسجل الانصراف')}>انصراف</Btn><Btn kind="bad" disabled={busy} onClick={() => day(e, { absent: true }, 'اتسجل غياب')}>غياب</Btn></div>
            <Field label="خصم التأخير النهارده (جنيه)" inputMode="decimal" value={ded} onChange={(x) => setDed(x.target.value)} /><Btn kind="ghost" disabled={busy || parseEgp(ded) == null} onClick={() => day(e, { deduction_c: parseEgp(ded) }, 'اتسجل الخصم')}>سجل الخصم</Btn>
            <Field label="سلفة (جنيه)" inputMode="decimal" value={amt} onChange={(x) => setAmt(x.target.value)} /><Btn disabled={busy || !parseEgp(amt)} onClick={() => run(`/hr/employees/${e.id}/advance`, { method: 'POST', body: { amount_c: parseEgp(amt) } }, 'اتسجلت السلفة')}>اصرف السلفة</Btn></>}
          <Table head={['سلف', 'المبلغ', '']} rows={e.advances.map((a) => [a.day, egp(a.amount_c), e.paid_c == null ? <button className="text-bad" onClick={() => confirm('تلغي السلفة؟') && run('/hr/advances/' + a.id, { method: 'DELETE' }, 'اتلغت')}>إلغاء</button> : ''])} />
          <Table head={['اليوم', 'حضور', 'انصراف', 'خصم']} rows={e.days.map((d) => [d.day, d.absent ? 'غايب' : d.check_in || '—', d.check_out || '—', egp(d.deduction_c)])} />
          {e.paid_c == null && <Btn kind="ok" disabled={busy || e.net_c < 0} onClick={() => confirm(`تصرف ${egp(e.net_c)} لـ${e.name} عن ${month}؟ مش هينفع ترجع`) && run(`/hr/employees/${e.id}/pay?month=${month}`, { method: 'POST' }, 'اتصرف المرتب')}>صرف مرتب الشهر</Btn>}</>}
      </Card>) })}
    <Card className="p-3"><b>موظف جديد</b><Field label="الاسم" value={name} onChange={(e) => setName(e.target.value)} /><Field label="المرتب الشهري (جنيه)" inputMode="decimal" value={sal} onChange={(e) => setSal(e.target.value)} />
      <Btn disabled={busy || name.trim().length < 2 || !parseEgp(sal)} onClick={async () => { await run('/hr/employees', { method: 'POST', body: { name, monthly_c: parseEgp(sal) } }, 'اتضاف'); setName(''); setSal('') }}>إضافة</Btn></Card>
  </div>)
}
