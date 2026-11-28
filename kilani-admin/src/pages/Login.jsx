import React, { useState } from 'react'
import { api, setToken, deviceId, ping, serverUrl } from '../lib/api.js'
import { useApp } from '../store.jsx'
import { Btn, Field } from '../ui.jsx'

export default function Login() {
  const { boot, say } = useApp()
  const [id, setId] = useState(''), [pw, setPw] = useState(''), [first, setFirst] = useState(false), [busy, setBusy] = useState(false), [diag, setDiag] = useState('')
  const go = async (e) => {
    e.preventDefault(); setBusy(true)
    try {
      const body = first ? { code: id.trim(), password: pw, device_id: deviceId() } : { ...(/^\d{6}$/.test(id.trim()) ? { code: id.trim() } : { username: id.trim() }), password: pw, device_id: deviceId() }
      const r = await api(first ? '/auth/activate' : '/auth/login', { method: 'POST', body })
      if (r.role === 'rep' || r.role === 'driver') { say(r.role === 'rep' ? 'حسابات المناديب بتدخل من تطبيق المناديب' : 'حسابات السواقين بتدخل من تطبيق السواق', 'bad'); setBusy(false); return }
      setToken(r.access_token); await boot()
    } catch (err) { say(err.message, 'bad') }
    setBusy(false)
  }
  return (<div className="min-h-full grid place-items-center p-6"><form onSubmit={go} className="w-full max-w-sm">
    <div className="text-center mb-8"><div className="text-5xl mb-2">🏛️</div><h1 className="text-2xl font-extrabold">إدارة مؤسسة الكيلاني</h1><p className="text-mute text-sm">الدخول بالكود أو اسم المستخدم</p></div>
    <Field label={first ? 'كود التفعيل (6 أرقام)' : 'الكود أو اسم المستخدم'} value={id} onChange={(e) => setId(e.target.value)} required />
    <Field label={first ? 'اختار كلمة سر' : 'كلمة السر'} type="password" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={first ? 6 : 1} />
    <Btn className="w-full" disabled={busy}>{busy ? '...' : first ? 'تفعيل ودخول' : 'دخول'}</Btn>
    <button type="button" onClick={() => setFirst(!first)} className="w-full text-center text-sm text-brand mt-4">{first ? 'عندي حساب' : 'أول مرة؟ فعّل الكود'}</button><div className="mt-6 text-center"><button type="button" onClick={async () => setDiag(await ping())} className="text-xs text-mute underline">🔧 فحص الاتصال</button>
          <div className="text-[11px] text-mute mt-1 break-all" dir="ltr">{serverUrl()}</div>{diag && <p className="text-sm mt-2">{diag}</p>}</div>
      </form></div>)
}
