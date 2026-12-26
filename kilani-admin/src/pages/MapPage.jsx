import React, { useEffect, useRef, useState } from 'react'
import { useGet, todayStr } from '../lib/hooks.js'
import { Card, Chip } from '../ui.jsx'

// Leaflet من unpkg (مثبّت 1.9.4). لو ما اتحمّلش (مفيش نت) بنعرض القائمة بس.
const loadLeaflet = () => new Promise((res, rej) => {
  if (window.L) return res(window.L)
  const s = document.createElement('script'); s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; s.onload = () => res(window.L); s.onerror = rej; document.head.appendChild(s)
})
const STATE = {
  live: ['#34c38f', 'متصل', 'ok'],
  off_manual: ['#9aa0b0', 'قفل التتبع بنفسه', 'mute'],
  lost: ['#ef5b5b', 'انقطاع الاتصال', 'bad'],
  not_activated: ['#f59e0b', 'لسه ما فعّلش التطبيق', 'warn'],
}
const ROLE = { rep: 'مندوب', sales: 'مبيعات', buy: 'مشتريات', acc: 'حسابات', driver: 'سواق' }

export default function MapPage() {
  const h = useGet('/tracking/heat', { mode: 'day', day: todayStr() })
  const box = useRef(), map = useRef(), grp = useRef(), [leafErr, setLeafErr] = useState(false)

  useEffect(() => {
    let off = false
    loadLeaflet().then((L) => {
      if (off || map.current || !box.current) return
      map.current = L.map(box.current).setView([30.0444, 31.2357], 11)
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map.current)
      grp.current = L.layerGroup().addTo(map.current)
    }).catch(() => setLeafErr(true))
    return () => { off = true; map.current?.remove(); map.current = null }
  }, [])

  useEffect(() => {
    const L = window.L; if (!L || !map.current || !h.data) return
    grp.current.clearLayers(); const pts = []
    h.data.staff.forEach((s) => {
      if (s.lat == null) return
      const [col, txt] = STATE[s.state] || STATE.lost
      L.circleMarker([s.lat, s.lng], { radius: 9, color: '#fff', weight: 2, fillColor: col, fillOpacity: 1 }).addTo(grp.current).bindTooltip(`${s.name} (${ROLE[s.role] || s.role}) — ${s.text || txt}`, { permanent: true }); pts.push([s.lat, s.lng])
    })
    if (pts.length) map.current.fitBounds(pts, { padding: [30, 30], maxZoom: 15 })
  }, [h.data])

  return (<div className="p-3 pb-24 space-y-3">
    <div ref={box} className="h-[55dvh] rounded-2xl border border-line bg-card2 overflow-hidden grid place-items-center text-mute">{leafErr && 'الخريطة محتاجة اتصال بالنت'}</div>
    <div className="flex gap-2 flex-wrap text-xs">{Object.values(STATE).map(([c, t]) => <span key={t} className="inline-flex items-center gap-1"><i className="w-3 h-3 rounded-full inline-block" style={{ background: c }} />{t}</span>)}</div>
    <div className="space-y-2">{(h.data?.staff || []).map((s) => { const [, txt, tone] = STATE[s.state] || STATE.lost
      return <Card key={s.user_id} className="p-3 flex items-center justify-between"><div><b>{s.name}</b> <span className="text-xs text-mute">{ROLE[s.role]}</span></div><Chip tone={tone}>{s.state === 'lost' ? s.text : txt}</Chip></Card> })}</div></div>)
}
