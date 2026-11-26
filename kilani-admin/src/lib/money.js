// كل الفلوس في الداتابيز والـAPI بالقروش (int). العرض بالجنيه والقروش.
export const toC = (egp) => Math.round(Number(egp) * 100)
export const fmt = (c) => {
  const neg = c < 0, a = Math.abs(Math.round(c || 0))
  const j = Math.floor(a / 100).toLocaleString('en-US'), q = a % 100
  return (neg ? '-' : '') + j + (q ? '.' + String(q).padStart(2, '0') : '')
}
export const egp = (c) => fmt(c) + ' ج'
// يقبل "12.5" أو "١٢٫٥" أو "12,5" ويرجع قروش (أو null لو مش رقم)
export const parseEgp = (s) => {
  const t = String(s ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[٫,،]/g, '.').trim()
  if (t === '' || !/^\d*\.?\d*$/.test(t) || t === '.') return null
  return Math.round(parseFloat(t) * 100)
}
