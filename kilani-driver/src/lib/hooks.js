import { useCallback, useEffect, useState } from 'react'
import { api } from './api.js'
// يجيب بيانات من الـAPI ويعيد التحميل لما الباراميترات تتغيّر (أو بـreload يدوي)
export function useGet(path, query, enabled = true) {
  const [data, setData] = useState(null), [err, setErr] = useState(''), [loading, setLoading] = useState(false)
  const key = JSON.stringify(query || {})
  const reload = useCallback(() => {
    if (!enabled) return
    setLoading(true)
    api(path, { query }).then((d) => { setData(d); setErr('') }).catch((e) => setErr(e.message)).finally(() => setLoading(false))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, key, enabled])
  useEffect(reload, [reload])
  return { data, err, loading, reload }
}
export const monthOf = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit' }).format(d)
export const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())
