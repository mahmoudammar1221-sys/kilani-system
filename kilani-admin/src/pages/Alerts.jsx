import React, { useEffect, useState } from 'react'
import { Card, Chip, Seg, Btn } from '../ui.jsx'
import { useApp } from '../store.jsx'

const fmtT = (iso) => { try { return new Date(iso).toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) } catch { return '' } }
const TONE = { high: 'border-bad bg-bad/10', mid: 'border-warn bg-warn/5', info: 'border-line' }

// مراقبة: كل حاجة بيعملها أي موظف بتظهر هنا لحظة بلحظة. الأحمر = مشبوه.
export default function Alerts() {
  const { feed, markSeen } = useApp()
  const [f, setF] = useState('all'), [perm, setPerm] = useState(() => globalThis.Notification?.permission || 'unsupported')
  useEffect(() => { const t = setTimeout(markSeen, 1500); return () => clearTimeout(t) }, [feed.last]) // eslint-disable-line
  const [cleared, setCleared] = useState(() => { try { return +localStorage.getItem('kl_cleared') || 0 } catch { return 0 } })
  const clear = () => { setCleared(feed.last); try { localStorage.setItem('kl_cleared', feed.last) } catch {} }
  const items = feed.items.filter((x) => x.id > cleared).filter((x) => (f === 'all' ? true : f === 'bad' ? x.level !== 'info' : x.level === 'high'))
  const ask = async () => { try { setPerm(await Notification.requestPermission()) } catch {} }
  return (<div className="p-3 pb-24 space-y-3">
    <div className="flex flex-wrap items-center gap-2"><Seg value={f} onChange={setF} options={[['all', 'كل الحركات'], ['bad', 'المشبوه والمهم'], ['high', 'الخطير بس']]} />
      {perm === 'default' && <Btn kind="ghost" className="!py-1.5 !px-3 text-sm" onClick={ask}>🔔 فعّل إشعارات المتصفح</Btn>}</div>
    <Btn kind="ghost" onClick={clear}>🧹 مسح التنبيهات من الشاشة</Btn>
    <p className="text-xs text-mute">بيتحدّث لوحده كل 20 ثانية. الأحمر والأصفر تنبيهات رقابة (تعديل فاتورة، بيع تحت التكلفة، سعر شراء مختلف، عجز كاش، لوكيشن بعيد، مرتجع كبير، وقت غريب...).</p>
    {items.map((x) => (<Card key={x.id} className={`p-3 flex gap-3 items-start border ${TONE[x.level]} ${x.id > feed.seen ? 'ring-2 ring-brand' : ''}`}>
      <div className="text-2xl leading-none">{x.icon}</div>
      <div className="flex-1 min-w-0"><div className="text-sm font-bold">{x.text}</div><div className="text-[11px] text-mute mt-1 flex gap-2 items-center">{fmtT(x.ts)}{x.level === 'high' && <Chip tone="bad">خطير</Chip>}{x.level === 'mid' && <Chip tone="warn">انتبه</Chip>}</div></div></Card>))}
    {!items.length && <p className="text-center text-mute py-10">مفيش حركات لسه. أول ما حد يشتغل هتظهر هنا.</p>}
  </div>)
}
