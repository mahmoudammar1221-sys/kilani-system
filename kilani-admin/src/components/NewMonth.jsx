import React, { useState } from 'react'
import { api } from '../lib/api.js'
import { Btn, Field, Sheet } from '../ui.jsx'
import { useGet } from '../lib/hooks.js'
import { useApp } from '../store.jsx'

// شهر جديد: بنكنس الشقة ونسيب العفش
export default function NewMonth({ open, onClose }) {
  const { say } = useApp()
  const p = useGet('/admin/period', undefined, open)
  const [pw, setPw] = useState(''), [cf, setCf] = useState(''), [force, setForce] = useState(false), [busy, setBusy] = useState(false)
  const bl = p.data?.blockers || []
  const go = async () => {
    setBusy(true)
    try { const r = await api('/admin/new-month', { method: 'POST', body: { password: pw, confirm: cf, force } }); say('اتبدأ شهر جديد ✔'); onClose(); setTimeout(() => location.reload(), 900); return r }
    catch (e) { say(e.message, 'bad') }
    setBusy(false)
  }
  return (<Sheet open={open} onClose={onClose} title="🧹 ابدأ شهر جديد">
    <div className="space-y-3">
      <div className="rounded-2xl bg-card2 p-3 text-sm space-y-1">
        <p className="font-bold">زي ما بتروّق الشقة قبل الضيف الجديد:</p>
        <p>🧽 <b>بيتمسح:</b> الفواتير، المشتريات، التحصيل، المصاريف، تقفيل الأيام، التنبيهات، الشات.</p>
        <p>🛋️ <b>بيفضل:</b> الأصناف والأسعار، الموردين وأصنافهم، المناطق، العملاء <b>وديونهم</b>، الموظفين والأكواد، المصاريف الثابتة، أرصدة الخزينة والمخزن، وسجل المراقبة.</p>
        {p.data?.start && <p className="text-mute">آخر شهر جديد بدأ: {p.data.start}</p>}</div>
      {bl.length > 0 && <div className="rounded-2xl border border-warn bg-warn/10 p-3 text-sm space-y-1"><b>⚠️ خلّص دول الأول:</b>{bl.map((b) => <p key={b}>• {b}</p>)}
        <label className="flex items-center gap-2 pt-1"><input type="checkbox" className="w-5 h-5" checked={force} onChange={(e) => setForce(e.target.checked)} />كمّل برضه</label></div>}
      <p className="text-sm text-bad font-bold">مفيش رجوع بعد التنفيذ. الأفضل تاخد نسخة احتياطية من Neon الأول.</p>
      <Field label="كلمة سر الأدمن" type="password" value={pw} onChange={(e) => setPw(e.target.value)} />
      <Field label="اكتب: شهر جديد" value={cf} onChange={(e) => setCf(e.target.value)} />
      <Btn kind="bad" className="w-full" disabled={busy || !pw || cf.trim() !== 'شهر جديد' || (bl.length > 0 && !force)} onClick={go}>{busy ? '...' : 'ابدأ الشهر الجديد'}</Btn>
    </div></Sheet>)
}
