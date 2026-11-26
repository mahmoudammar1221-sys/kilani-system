// نسخة JS من compute_invoice في الباك إند — للعرض الفوري فقط. الباك إند هو المرجع النهائي.
export function computeInvoice(lines, { credit_c = 0, previous_debt_c = 0, paid_c = null, pay_method = 'cash' } = {}) {
  let gross = 0, retDed = 0, retRep = 0, gift = 0
  for (const l of lines) {
    const v = l.qty * l.price_c
    if (l.kind === 'sale') gross += v
    else if (l.kind === 'gift') gift += v
    else if (l.kind === 'return_deduct') retDed += v
    else if (l.kind === 'return_replace') retRep += v
  }
  const net = gross - retDed
  const credit_added = Math.max(-net, 0)
  const credit_used = Math.min(credit_c, Math.max(net, 0))
  const due = Math.max(net, 0) - credit_used
  const total_due = due + previous_debt_c
  if (paid_c == null) paid_c = pay_method === 'cash' ? total_due : 0
  const over = paid_c > total_due
  const paid = Math.min(Math.max(paid_c, 0), total_due)
  const toInv = Math.min(paid, due)
  return { gross, retDed, retRep, gift, net, credit_used, credit_added, due, previous_debt_c, total_due,
           paid, over, paid_to_invoice: toInv, paid_to_old: paid - toInv, carry_over: total_due - paid }
}
export const priceDevPct = (base, actual) => (base > 0 ? (Math.abs(actual - base) * 100) / base : 0)
// حد الكمية: المتاح في العربية − (بيع + هدايا + استبدال) في نفس الصنف
export function stockLeft(avail, lines, pid, exceptIdx = -1) {
  const used = lines.reduce((a, l, i) => a + (i !== exceptIdx && l.product_id === pid && ['sale', 'gift', 'return_replace'].includes(l.kind) ? l.qty : 0), 0)
  return (avail ?? 0) - used
}
