import test from 'node:test'
import assert from 'node:assert/strict'
import { fmt, egp, parseEgp, toC } from '../src/lib/money.js'
import { computeInvoice, stockLeft, priceDevPct } from '../src/lib/calc.js'
import { parseVoice } from '../src/lib/voice.js'
import { toMono, escposRaster } from '../src/lib/escpos.js'

test('money', () => {
  assert.equal(fmt(1250), '12.50'); assert.equal(fmt(1200), '12'); assert.equal(fmt(5), '0.05'); assert.equal(fmt(-1050), '-10.50')
  assert.equal(egp(123456), '1,234.56 ج'); assert.equal(parseEgp('١٢٫٥'), 1250); assert.equal(parseEgp('abc'), null); assert.equal(toC(0.1 + 0.2), 30)
})
test('invoice: 3 numbers + carry-over', () => {
  const L = [{ kind: 'sale', qty: 10, price_c: 1000 }]
  const r = computeInvoice(L, { previous_debt_c: 5000, paid_c: 8000 })
  assert.equal(r.due, 10000); assert.equal(r.total_due, 15000); assert.equal(r.carry_over, 7000)
  assert.equal(r.paid_to_invoice, 8000); assert.equal(r.paid_to_old, 0)
  const r2 = computeInvoice(L, { previous_debt_c: 5000, paid_c: 12000 })
  assert.equal(r2.paid_to_invoice, 10000); assert.equal(r2.paid_to_old, 2000); assert.equal(r2.carry_over, 3000)
  assert.equal(computeInvoice(L, { paid_c: 99999 }).over, true)
  assert.equal(computeInvoice(L, { pay_method: 'credit' }).carry_over, 10000)
})
test('returns and credit', () => {
  const r = computeInvoice([{ kind: 'sale', qty: 1, price_c: 1000 }, { kind: 'return_deduct', qty: 3, price_c: 1000 }], { credit_c: 0 })
  assert.equal(r.credit_added, 2000); assert.equal(r.due, 0)
  const g = computeInvoice([{ kind: 'sale', qty: 2, price_c: 1000 }], { credit_c: 500 }); assert.equal(g.due, 1500)
})
test('stock guard', () => {
  const L = [{ product_id: 1, kind: 'sale', qty: 6 }, { product_id: 1, kind: 'gift', qty: 2 }, { product_id: 1, kind: 'return_deduct', qty: 5 }]
  assert.equal(stockLeft(10, L, 1), 2); assert.equal(stockLeft(10, L, 1, 0), 8); assert.equal(priceDevPct(1000, 1100), 10)
})
const P = [{ id: 1, name: 'عيش بلدي طبق', keys: ['عيش بلدي طبق', 'طبق عيش', 'عيش بلدي', 'عيش'] }, { id: 5, name: 'شامي كبير', keys: ['شامي كبير', 'شامي'] }, { id: 3, name: 'فينو سادة', keys: ['فينو سادة', 'فينو'] }]
const C = [{ id: 7, name: 'بقالة السلام' }, { id: 8, name: 'مطعم الشرق' }]
test('voice basics', () => {
  const r = parseVoice('بقالة السلام عايز عيش بلدي 20 وشامي 15 بسعر 14 كاش', { products: P, customers: C })
  assert.equal(r.customer_id, 7); assert.equal(r.items[1], 20); assert.equal(r.items[5], 15); assert.equal(r.px[5], 1400); assert.equal(r.pay, 'cash')
})
test('voice gifts/returns/words', () => {
  const r = parseVoice('مطعم الشرق خمسين عيش وهديه اتنين فينو ومرتجع تلاته شامي', { products: P, customers: C })
  assert.equal(r.customer_id, 8); assert.equal(r.items[1], 50); assert.equal(r.gifts[3], 2); assert.equal(r.rets[5], 3)
})
test('voice price with hundreds', () => {
  const r = parseVoice('شامي 10 بسعر 38 ومية وخمسين', { products: P, customers: C })
  assert.equal(r.items[5], 10); assert.ok(r.px[5] > 0)
})
test('escpos raster', () => {
  const w = 16, h = 2, d = new Uint8ClampedArray(w * h * 4).fill(255)
  d[0] = d[1] = d[2] = 0 // أول بكسل أسود
  const { bytes, bpl } = toMono(d, w, h)
  assert.equal(bpl, 2); assert.equal(bytes[0], 0x80)
  const out = escposRaster(bytes, bpl, h)
  assert.deepEqual([...out.slice(0, 2)], [0x1b, 0x40]); assert.deepEqual([...out.slice(2, 10)], [0x1d, 0x76, 0x30, 0, 2, 0, 2, 0])
})
import { pdfFromJpeg, waText, waLink } from '../src/lib/share.js'
test('pdf from jpeg is structurally valid', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), pdf = pdfFromJpeg(jpeg, 100, 200, 58)
  const s = Buffer.from(pdf).toString('latin1')
  assert.ok(s.startsWith('%PDF-1.4') && s.trimEnd().endsWith('%%EOF'))
  const xr = +s.match(/startxref\n(\d+)/)[1]; assert.equal(s.slice(xr, xr + 4), 'xref')
  for (const n of [1, 2, 3, 4, 5]) { const off = +s.match(new RegExp(`xref\\n0 6\\n(?:.*\\n){${n + 1}}`))[0].split("\n")[n + 2].slice(0, 10); assert.ok(s.slice(off).startsWith(`${n} 0 obj`), 'obj ' + n) }
})
test('whatsapp text', () => {
  const t = waText({ no: 'S-1', lines: [{ name: 'شامي', kind: 'sale', qty: 2, price_c: 1500 }], totals: { total_due_c: 3000 } }, { fmtc: (c) => (c / 100) + ' ج', customer: 'س' })
  assert.ok(t.includes('2 × 15 ج')); assert.ok(waLink(t, '+20 100-1').startsWith('https://wa.me/201001?text='))
})
import { receiptRows } from '../src/lib/escpos.js'
test('gifts never appear on customer receipt or whatsapp', () => {
  const inv = { no: 'S-1', lines: [{ name: 'شامي', kind: 'sale', qty: 2, price_c: 1500 }, { name: 'فينو هدية-سري', kind: 'gift', qty: 1, price_c: 1000 }], totals: {} }
  assert.ok(!waText(inv, { fmtc: String, customer: 'x' }).includes('هدية-سري'))
  assert.ok(!JSON.stringify(receiptRows(inv, { fmtc: String })).includes('هدية-سري'))
})
