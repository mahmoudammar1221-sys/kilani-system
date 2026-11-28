import React, { useState } from 'react'
import MapPage from './MapPage.jsx'
import { useGet, todayStr } from '../lib/hooks.js'
import { egp } from '../lib/money.js'
import { Card, Chip, Seg } from '../ui.jsx'

// التتبع: الخريطة (كل موظف شايل التطبيق وحالته) + تكاليف عربيات السواقين
export default function Tracking() {
  const [mode, setMode] = useState('month')
  const s = useGet('/drivers/summary', { mode, day: todayStr() })
  const D = s.data
  return (
    <div>
      <MapPage />
      <section className="px-3 pb-24 space-y-2">
        <div className="flex items-center justify-between flex-wrap gap-2"><h2 className="font-extrabold text-lg">🚗 تكاليف عربيات السواقين</h2><Seg value={mode} onChange={setMode} options={[['day', 'يوم'], ['month', 'شهر'], ['year', 'سنة']]} /></div>
        {s.err && <p className="text-bad">{s.err}</p>}
        {D && <p className="text-sm text-mute">الإجمالي: <b className="text-ink">{egp(D.total_c)}</b> — بتدخل في كارت التكاليف والربح تلقائي.</p>}
        {(D?.drivers || []).map((d) => (
          <Card key={d.driver_id} className="p-3"><div className="flex items-center justify-between"><b>{d.name}</b><b>{egp(d.total_c)}</b></div>
            <div className="mt-2 flex flex-wrap gap-1">{Object.entries(d.by_category).map(([k, v]) => <Chip key={k}>{k} {egp(v)}</Chip>)}{!d.count && <span className="text-xs text-mute">مفيش تكاليف في الفترة</span>}</div></Card>))}
        {D && !D.drivers.length && <p className="text-mute text-sm">مفيش سواقين لسه. ولّد كود لسواق من «الإعدادات».</p>}
      </section>
    </div>)
}
