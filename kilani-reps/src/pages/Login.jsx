import React, { useState } from 'react'
import { api, setToken, deviceId, ping, serverUrl } from '../lib/api.js'
import { useApp } from '../store.jsx'
import { Btn, Field } from '../ui.jsx'

export default function Login() {
  const { onLogin, say } = useApp()
  const [id, setId] = useState(''), [pw, setPw] = useState(''), [first, setFirst] = useState(false), [busy, setBusy] = useState(false), [diag, setDiag] = useState('')
  const go = async (e) => {
    e.preventDefault(); setBusy(true)
    try {
      const body = first ? { code: id.trim(), password: pw, device_id: deviceId() }
        : { ...(/^\d{6}$/.test(id.trim()) ? { code: id.trim() } : { username: id.trim() }), password: pw, device_id: deviceId() }
      const r = await api(first ? '/auth/activate' : '/auth/login', { method: 'POST', body })
      if (r.role !== 'rep' && r.role !== 'admin') { say('الحساب ده مش حساب مندوب', 'bad'); setBusy(false); return }
      setToken(r.access_token); await onLogin()
    } catch (err) { say(err.message, 'bad') }
    setBusy(false)
  }
  return (
    <div className="min-h-full grid place-items-center p-6">
      <form onSubmit={go} className="w-full max-w-sm">
        <div className="text-center mb-8"><div className="text-5xl mb-2">🥖</div><h1 className="text-2xl font-extrabold">مناديب الكيلاني</h1><p className="text-mute text-sm">شركة الكيلاني للتوريدات</p></div>
        <Field label={first ? 'كود التفعيل (6 أرقام)' : 'الكود أو اسم المستخدم'} value={id} onChange={(e) => setId(e.target.value)} autoComplete="username" required inputMode={first ? 'numeric' : 'text'} />
        <Field label={first ? 'اختار كلمة سر (6 حروف على الأقل)' : 'كلمة السر'} type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={first ? 'new-password' : 'current-password'} required minLength={first ? 6 : 1} />
        <Btn className="w-full" disabled={busy}>{busy ? '...' : first ? 'تفعيل ودخول' : 'دخول'}</Btn>
        <button type="button" onClick={() => setFirst(!first)} className="w-full text-center text-sm text-brand mt-4">{first ? 'عندي حساب بالفعل' : 'أول مرة؟ فعّل الكود اللي الإدارة إدّتهولك'}</button>
      <div className="mt-6 text-center"><button type="button" onClick={async () => setDiag(await ping())} className="text-xs text-mute underline">🔧 فحص الاتصال</button>
          <div className="text-[11px] text-mute mt-1 break-all" dir="ltr">{serverUrl()}</div>{diag && <p className="text-sm mt-2">{diag}</p>}</div>
      </form>
    </div>
  )
}
