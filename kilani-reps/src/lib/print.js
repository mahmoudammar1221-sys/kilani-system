// طباعة شاملة: بلوتوث BLE / كابل USB / RawBT (أي طابعة على أندرويد: بلوتوث كلاسيك، USB، واي فاي) / الطباعة العادية للمتصفح.
// لو الطريقة المفضلة فشلت بنرجع تلقائي للطباعة العادية برسالة مصرية واضحة.
import { receiptRows, receiptBytes, btSend, btSupported } from './escpos.js'

export const METHODS = [
  ['auto', '✨ تلقائي'],
  ['bt', '🔵 بلوتوث'],
  ['usb', '🔌 كابل USB'],
  ['rawbt', '📲 RawBT (أي طابعة)'],
  ['system', '🖨️ طباعة عادية'],
]
const get = (k, d) => { try { return localStorage.getItem(k) || d } catch { return d } }
const set = (k, v) => { try { localStorage.setItem(k, v) } catch {} }
export const getMethod = () => get('kl_pmethod', 'auto')
export const setMethod = (m) => set('kl_pmethod', m)
export const getPaper = () => +get('kl_paper', '58') || 58
export const setPaper = (p) => set('kl_paper', String(p))

export const usbSupported = () => !!globalThis.navigator?.usb
const isAndroid = () => /android/i.test(navigator.userAgent || '')

const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s) }

// ---- كابل USB (WebUSB — كروم أندرويد/كمبيوتر) ----
let usbDev = null
async function usbSend(bytes) {
  if (!usbSupported()) throw new Error('المتصفح ده مش بيدعم الطباعة بكابل USB')
  if (!usbDev) {
    const known = await navigator.usb.getDevices()
    usbDev = known.find((d) => d.configurations?.some((c) => c.interfaces.some((i) => i.alternates.some((a) => a.interfaceClass === 7)))) || known[0] || null
    if (!usbDev) usbDev = await navigator.usb.requestDevice({ filters: [] })
  }
  const d = usbDev
  await d.open()
  try {
    if (!d.configuration) await d.selectConfiguration(1)
    let ifc = null, ep = null
    for (const i of d.configuration.interfaces) for (const a of i.alternates) {
      const out = a.endpoints.find((e) => e.direction === 'out' && e.type === 'bulk')
      if (out && (a.interfaceClass === 7 || !ifc)) { ifc = i; ep = out; if (a.interfaceClass === 7) break }
    }
    if (!ifc) throw new Error('الطابعة مش بتقبل بيانات من الكابل')
    await d.claimInterface(ifc.interfaceNumber)
    for (let i = 0; i < bytes.length; i += 4096) await d.transferOut(ep.endpointNumber, bytes.slice(i, i + 4096))
    await d.releaseInterface(ifc.interfaceNumber)
  } finally { try { await d.close() } catch {} }
}

// ---- RawBT (تطبيق أندرويد مجاني: بيطبع على أي طابعة متوصلة بالموبايل) ----
function rawbtSend(bytes) {
  if (!isAndroid()) throw new Error('RawBT بيشتغل على أندرويد بس')
  location.href = 'intent:base64,' + b64(bytes) + '#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;'
}

// ---- الطباعة العادية (أي طابعة بيعرفها الجهاز، أو حفظ PDF) ----
export function systemPrint(paper) {
  let st = document.getElementById('pg'); if (!st) { st = document.createElement('style'); st.id = 'pg'; document.head.appendChild(st) }
  st.textContent = `@page{size:${paper}mm auto;margin:2mm}#print-area{width:${paper - 4}mm!important}`
  window.print()
}

const explain = (m, e) => {
  const t = String(e?.name || '') + ' ' + String(e?.message || '')
  if (/NotFoundError|cancel|No device selected/i.test(t)) return m === 'bt' ? 'ما اخترتش طابعة. شغّل الطابعة والبلوتوث وجرّب تاني.' : 'ما اخترتش طابعة.'
  if (/SecurityError|NotAllowed/i.test(t)) return 'المتصفح منع الوصول للطابعة. دوس على زرار الطباعة بإيدك وسمح بالإذن.'
  if (/GATT|disconnected|NetworkError/i.test(t)) return 'الطابعة فصلت أو بعيدة. قرّبها وشغّلها وجرّب تاني.'
  if (/BLE|كلاسيك/.test(t)) return 'الطابعة دي بلوتوث عادي مش BLE. ثبّت تطبيق RawBT واختار «RawBT».'
  return e?.message || 'الطباعة فشلت'
}

// بيرجّع { ok, via, note }. الطباعة العادية بتفتح شاشة الطباعة، فنعتبرها نجاح.
export async function printInvoice(inv, { rep, customer, fmtc, paper = getPaper(), method = getMethod(), ...more }) {
  const rows = receiptRows(inv, { rep, customer, fmtc, ...more })
  const order = method === 'auto'
    ? [get('kl_plast', ''), ...(btSupported() ? ['bt'] : []), ...(usbSupported() ? ['usb'] : []), ...(isAndroid() ? ['rawbt'] : []), 'system'].filter(Boolean)
    : [method]
  const seen = new Set(); let note = ''
  for (const m of order) {
    if (seen.has(m)) continue; seen.add(m)
    try {
      if (m === 'system') { systemPrint(paper); set('kl_plast', 'system'); return { ok: true, via: 'system', note } }
      const bytes = receiptBytes(rows, paper)
      if (m === 'bt') { if (!btSupported()) throw new Error('البلوتوث مش مدعوم في المتصفح ده (استخدم كروم على أندرويد)'); await btSend(bytes) }
      if (m === 'usb') await usbSend(bytes)
      if (m === 'rawbt') { rawbtSend(bytes); set('kl_plast', 'rawbt'); return { ok: true, via: 'rawbt', note } }
      set('kl_plast', m)
      return { ok: true, via: m, note }
    } catch (e) {
      note = (note ? note + ' · ' : '') + explain(m, e)
      if (method !== 'auto' && m !== 'system') { // طريقة مختارة بإيدك فشلت → نكمّل بالعادية
        try { systemPrint(paper); return { ok: true, via: 'system', note: note + ' — فتحتلك الطباعة العادية.' } } catch {}
      }
    }
  }
  return { ok: false, via: null, note: note || 'مفيش طريقة طباعة اشتغلت' }
}
