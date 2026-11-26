import React, { useEffect, useState } from 'react'
import { useApp } from '../store.jsx'
import { api } from '../lib/api.js'
import { egp } from '../lib/money.js'
import { Btn, Card, Chip, Sheet } from '../ui.jsx'

// نفس قاعدة الباك إند: متوقع<0 أو فرق>0 = زيادة، فرق<0 = عجز
const statusOf = (expected, actual) => { const d = actual - expected; return expected < 0 || d > 0 ? 'excess' : d < 0 ? 'short' : expected === 0 ? 'match' : 'left' }
const ST = { match: ['ok', 'مطابق'], left: ['ok', 'متبقي معاك'], short: ['bad', 'عجز'], excess: ['bad', 'زيادة'] }

export default function Close({ onClosed }) {
  const { products, pending, say, load } = useApp()
  const [pv, setPv] = useState(null), [act, setAct] = useState({}), [ask, setAsk] = useState(false), [busy, setBusy] = useState(false), [res, setRes] = useState(null), [err, setErr] = useState('')
  const name = (id) => products.find((p) => p.id === id)?.name || '#' + id
  useEffect(() => { api('/rep/close/preview').then((d) => { setPv(d); setAct(Object.fromEntries(d.rows.map((r) => [r.product_id, r.expected]))) }).catch((e) => setErr(e.message)) }, [])
  if (err) return <div className="p-4 text-bad">{err}</div>
  if (!pv) return <div className="p-4 text-mute">بحمّل...</div>
  if (pv.already_closed || res) return <div className="p-6 text-center"><div className="text-5xl mb-2">🔒</div><h2 className="font-extrabold text-lg">اليوم اتقفل</h2>
    {res && <p className="text-mute mt-2">سلّم للإدارة: <b className="text-brand">{egp(res.cash_expected_c ?? pv.cash_expected_c)}</b></p>}</div>
  const rows = pv.rows.map((r) => ({ ...r, actual: act[r.product_id] ?? r.expected, st: statusOf(r.expected, act[r.product_id] ?? r.expected) }))
  const bad = rows.some((r) => ['short', 'excess'].includes(r.st))
  const confirm = async () => {
    setBusy(true)
    try { const r = await api('/rep/close', { method: 'POST', body: { actual: Object.fromEntries(rows.map((x) => [x.product_id, x.actual])), confirm: true } }); setRes(r); setAsk(false); load(); onClosed?.() }
    catch (e) { say(e.message, 'bad'); setAsk(false) }
    setBusy(false)
  }
  return (
    <div className="p-3 pb-28">
      <Card className={`p-3 mb-3 text-center ${bad ? 'border-bad' : 'border-ok'}`}><div className="text-3xl">{bad ? '🔴' : '🟢'}</div><div className="font-bold">{bad ? 'في فرق — راجع العدّ' : 'الجرد مطابق'}</div></Card>
      {pending > 0 && <p className="text-warn text-sm mb-2">⚠️ عندك {pending} فاتورة لسه ماتبعتتش (أوفلاين). اتصل بالنت وزامنها قبل القفل.</p>}
      <div className="space-y-2">{rows.map((r) => (
        <Card key={r.product_id} className="p-3">
          <div className="flex justify-between items-center"><b>{name(r.product_id)}</b><Chip tone={ST[r.st][0]}>{ST[r.st][1]}{r.st !== 'match' && r.st !== 'left' ? ` (${r.actual - r.expected > 0 ? '+' : ''}${r.actual - r.expected})` : ''}</Chip></div>
          <div className="flex items-center justify-between mt-2 text-sm"><span className="text-mute">المتوقع في العربية: {r.expected}</span>
            <label className="flex items-center gap-2">الفعلي <input type="number" inputMode="numeric" value={r.actual} onChange={(e) => setAct({ ...act, [r.product_id]: Math.max(0, +e.target.value || 0) })} className="w-20 h-10 text-center rounded-lg bg-card2 border border-line font-bold" /></label></div>
        </Card>))}
        {!rows.length && <p className="text-mute text-center">مفيش حركة النهارده.</p>}</div>
      <div className="fixed bottom-16 inset-x-0 p-3 bg-bg border-t border-line"><Btn className="w-full" onClick={() => setAsk(true)}>قفل اليوم</Btn></div>
      <Sheet open={ask} onClose={() => setAsk(false)} title="تأكيد قفل اليوم">
        <div className="text-center my-3"><div className="text-xs text-mute">الكاش اللي تسلّمه للإدارة</div><div className="text-3xl font-extrabold text-brand">{egp(pv.cash_expected_c)}</div></div>
        {bad && <p className="text-bad text-sm mb-2">في فروق جرد هتتسجّل وتتعلّم للمراجعة.</p>}
        <p className="text-warn text-sm mb-3">⚠️ بعد القفل مفيش رجوع ولا تعديل في الفواتير أو الجرد.</p>
        <div className="flex gap-2"><Btn kind="ghost" className="flex-1" onClick={() => setAsk(false)}>رجوع</Btn><Btn kind="bad" className="flex-1" disabled={busy} onClick={confirm}>{busy ? '...' : 'أكّد وأقفل'}</Btn></div>
      </Sheet>
    </div>)
}
