// مشاركة الفاتورة: واتساب (نص) + PDF من صورة الإيصال (يشتغل على الآيفون عبر Share Sheet)
export const waText = (inv, { fmtc, customer, company = 'شركة الكيلاني للتوريدات' }) => {
  const T = inv.totals || {}, kinds = { sale: '', gift: ' (هدية)', return_deduct: ' (مرتجع)', return_replace: ' (استبدال)' }
  return [`*${company}*`, `فاتورة ${inv.no || ''}`, `العميل: ${customer}`, '',
    ...(inv.lines || []).filter((l) => l.kind !== 'gift').map((l) => `• ${l.name}${kinds[l.kind]} — ${l.qty} × ${fmtc(l.price_c)}`), '',
    `قيمة الفاتورة: ${fmtc(T.new_invoice_c)}`, `دين سابق: ${fmtc(T.previous_debt_c)}`, `*الإجمالي المستحق: ${fmtc(T.total_due_c)}*`,
    `المدفوع: ${fmtc(T.paid_c)}`, `المتبقي: ${fmtc(T.carry_over_c)}`].join('\n')
}
export const waLink = (text, phone) => `https://wa.me/${(phone || '').replace(/\D/g, '')}?text=${encodeURIComponent(text)}`

// PDF بسيط: صفحة واحدة فيها صورة JPEG. بنبنيه بايت بايت من غير مكتبات.
export function pdfFromJpeg(jpeg, wPx, hPx, widthMm = 58) {
  const wPt = (widthMm / 25.4) * 72, hPt = (hPx / wPx) * wPt, enc = new TextEncoder()
  const parts = [], offs = []; let len = 0
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length }
  const obj = (n, body) => { offs[n] = len; push(`${n} 0 obj\n`); push(body); push('\nendobj\n') }
  push('%PDF-1.4\n')
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt.toFixed(2)} ${hPt.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`)
  offs[4] = len; push(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${wPx} /Height ${hPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`); push(jpeg); push('\nendstream\nendobj\n')
  const c = `q ${wPt.toFixed(2)} 0 0 ${hPt.toFixed(2)} 0 0 cm /Im0 Do Q`
  obj(5, `<< /Length ${c.length} >>\nstream\n${c}\nendstream`)
  const xr = len
  push(`xref\n0 6\n0000000000 65535 f \n` + [1, 2, 3, 4, 5].map((n) => String(offs[n]).padStart(10, '0') + ' 00000 n \n').join(''))
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xr}\n%%EOF`)
  const out = new Uint8Array(len); let o = 0; for (const p of parts) { out.set(p, o); o += p.length }
  return out
}

export async function shareFile(file, title) {
  if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title }); return 'shared' }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000)
  return 'downloaded'
}
