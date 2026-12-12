// طباعة حرارية: بنرسم الإيصال على canvas (عشان العربي يظهر صح على أي طابعة من غير code page)
// وبنحوّله لصورة أحادية GS v 0 ونبعتها بلوتوث (BLE) أو نطبع بالمتصفح (Print CSS).
export const PAPER = { 58: { dots: 384 }, 80: { dots: 576 } }

// عام: بيخدم فاتورة بيع وفاتورة شراء. title/partyLabel بيتغيّروا، وأي رقم مش متحدد (undefined) بيتشال من الإيصال.
export function receiptRows(inv, { company = 'شركة الكيلاني للتوريدات', rep = '', customer = '', fmtc, title = 'فاتورة', partyLabel = 'العميل', repLabel = 'المندوب' }) {
  const rows = [{ t: company, a: 'c', b: 1, s: 30 }, { t: title + ' ' + (inv.no || '—'), a: 'c', s: 24 }, { t: new Date(inv.created_at || Date.now()).toLocaleString('ar-EG-u-nu-latn'), a: 'c', s: 20 },
    { t: partyLabel + ': ' + customer, s: 24 }, ...(rep ? [{ t: repLabel + ': ' + rep, s: 22 }] : []), { line: 1 }]
  const kinds = { sale: '', gift: ' (هدية)', return_deduct: ' (مرتجع)', return_replace: ' (استبدال)' }
  for (const l of (inv.lines || []).filter((x) => x.kind !== 'gift')) rows.push({ l: l.name + (kinds[l.kind] || ''), r: `${l.qty} × ${fmtc(l.price_c)}`, s: 22 })
  rows.push({ line: 1 })
  const T = inv.totals || {}
  const has = (v) => v != null
  if (has(T.new_invoice_c)) rows.push({ l: 'قيمة الفاتورة', r: fmtc(T.new_invoice_c), s: 24 })
  if (has(T.previous_debt_c)) rows.push({ l: 'دين سابق', r: fmtc(T.previous_debt_c), s: 24 })
  if (has(T.total_due_c)) rows.push({ l: 'الإجمالي المستحق', r: fmtc(T.total_due_c), s: 28, b: 1 })
  if (has(T.paid_c)) rows.push({ l: 'المدفوع', r: fmtc(T.paid_c), s: 24 })
  if (has(T.carry_over_c)) rows.push({ l: T.rest_label || 'المتبقي (دين)', r: fmtc(T.carry_over_c), s: 26, b: 1 })
  rows.push({ line: 1 }, { t: 'شكراً لتعاملكم', a: 'c', s: 22 })
  return rows
}

export function drawReceipt(rows, width) {
  const pad = 8, c = document.createElement('canvas'); c.width = width
  const ctx = c.getContext('2d')
  const H = rows.reduce((a, r) => a + (r.line ? 14 : (r.s || 24) + 12), pad * 2)
  c.height = H; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, H); ctx.fillStyle = '#000'; ctx.direction = 'rtl'; ctx.textBaseline = 'top'
  let y = pad
  for (const r of rows) {
    if (r.line) { ctx.fillRect(pad, y + 6, width - pad * 2, 2); y += 14; continue }
    ctx.font = `${r.b ? 800 : 600} ${r.s || 24}px Cairo, Tahoma, sans-serif`
    if (r.t != null) { ctx.textAlign = r.a === 'c' ? 'center' : 'right'; ctx.fillText(r.t, r.a === 'c' ? width / 2 : width - pad, y) }
    else { ctx.textAlign = 'right'; ctx.fillText(r.l, width - pad, y); ctx.textAlign = 'left'; ctx.fillText(r.r, pad, y) }
    y += (r.s || 24) + 12
  }
  return c
}

// RGBA → بايتات أحادية (1 = أسود) صف صف
export function toMono(data, w, h) {
  const bpl = Math.ceil(w / 8), out = new Uint8Array(bpl * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
    if (data[i + 3] > 128 && lum < 140) out[y * bpl + (x >> 3)] |= 0x80 >> (x & 7)
  }
  return { bytes: out, bpl }
}

export function escposRaster(mono, bpl, h) {
  const head = [0x1b, 0x40]                                    // ESC @ init
  const out = [...head]
  const CH = 200                                              // نبعت الصورة شرائح عشان ذاكرة الطابعات الصغيرة
  for (let y = 0; y < h; y += CH) {
    const hh = Math.min(CH, h - y)
    out.push(0x1d, 0x76, 0x30, 0, bpl & 255, bpl >> 8, hh & 255, hh >> 8)
    for (let i = y * bpl; i < (y + hh) * bpl; i++) out.push(mono[i])
  }
  out.push(0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00)         // تغذية + قطع جزئي (لو مدعوم)
  return new Uint8Array(out)
}

export function receiptBytes(rows, paper = 58) {
  const w = PAPER[paper].dots, c = drawReceipt(rows, w)
  const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height)
  const { bytes, bpl } = toMono(data, c.width, c.height)
  return escposRaster(bytes, bpl, c.height)
}

// ---- Web Bluetooth (أندرويد كروم فقط، طابعات BLE) ----
const SERVICES = [0xffe0, 0xff00, 0x18f0, '49535343-fe7d-4ae5-8fa9-9fafd205e455', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2']
let _ch = null
export const btSupported = () => !!globalThis.navigator?.bluetooth
export async function btConnect() {
  const dev = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVICES })
  const srv = await dev.gatt.connect()
  for (const s of await srv.getPrimaryServices()) for (const ch of await s.getCharacteristics()) {
    if (ch.properties.write || ch.properties.writeWithoutResponse) { _ch = ch; try { localStorage.setItem('kl_printer', dev.name || '') } catch {} ; return dev.name }
  }
  throw new Error('الطابعة دي مش BLE قابلة للكتابة (ممكن تكون بلوتوث كلاسيك — استخدم الطباعة العادية)')
}
export async function btSend(bytes) {
  if (!_ch) await btConnect()
  for (let i = 0; i < bytes.length; i += 100) {
    const part = bytes.slice(i, i + 100)
    if (_ch.properties.writeWithoutResponse) await _ch.writeValueWithoutResponse(part); else await _ch.writeValue(part)
    await new Promise((r) => setTimeout(r, 15))
  }
}
