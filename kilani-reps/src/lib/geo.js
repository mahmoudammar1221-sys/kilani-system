export const geoSupported = () => !!globalThis.navigator?.geolocation
// وضع المطوّر: موقع محاكى (بيتفعّل بس لو VITE_DEV_MODE=true)
export const DEV = import.meta.env?.VITE_DEV_MODE === 'true'
export const getFix = (timeout = 8000) => new Promise((res) => {
  try {
    if (DEV) { const s = JSON.parse(localStorage.getItem('kl_sim') || 'null'); if (s) return res({ lat: s.lat, lng: s.lng, acc_m: 5, sim: true }) }
  } catch {}
  if (!geoSupported()) return res(null)
  navigator.geolocation.getCurrentPosition(
    (p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc_m: Math.round(p.coords.accuracy) }),
    () => res(null), { enableHighAccuracy: true, timeout, maximumAge: 15000 })
})
export const haversine = (a, b, c, d) => {
  const r = Math.PI / 180, p1 = a * r, p2 = c * r, dp = p2 - p1, dl = (d - b) * r
  const x = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2
  return Math.round(2 * 6371000 * Math.asin(Math.sqrt(x)))
}
export const cairoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())
export const TOLERANCE_M = 100
