"""بيحوّل سجل المراقبة (audit_log) لجمل عربي مفهومة للإدارة: مين عمل إيه."""


def _e(c) -> str:
    return f"{(c or 0) / 100:,.2f} ج"


def describe(action: str, ref_type, ref_id, d: dict | None, who: str) -> tuple[str, str, str]:
    """(أيقونة، نص، مستوى) — المستوى: high | mid | info"""
    d = d or {}
    a = action
    if a.startswith("alert."):
        return "🚨", d.get("text") or "تنبيه رقابة", "high" if d.get("severity") == "high" else "mid"
    if a in ("invoice.create", "invoice.edit"):
        verb = "عدّل" if a == "invoice.edit" else "سجّل"
        cust = f" لـ«{d['cust']}»" if d.get("cust") else ""
        return "🧾", f"{who} {verb} فاتورة {d.get('no', '')}{cust} بإجمالي {_e(d.get('total'))}", "mid" if a == "invoice.edit" else "info"
    if a == "agent.exec":
        return "🤖", f"{who} اعتمد عملية ({'فاتورة' if d.get('kind') == 'invoice' else 'تحصيل'}) عن طريق الكيلاني روبوت — {d.get('ack', '')}", "info"
    if a == "collection":
        return "💵", f"{who} حصّل {_e(d.get('amount'))} من عميل", "info"
    if a == "customer.create":
        return "🏪", f"{who} أضاف عميل جديد", "info"
    if a == "purchase.create":
        return "🛒", f"{who} سجّل فاتورة شراء بإجمالي {_e(d.get('total'))} (مدفوع {_e(d.get('paid'))})", "info"
    if a == "supplier.pay":
        return "🏭", f"{who} سدّد للمورد {_e(d.get('amount'))}", "info"
    if a == "supplier.products":
        return "🏭", f"{who} عدّل أصناف وأسعار مورد ({d.get('count', 0)} صنف)", "mid"
    if a == "distribution.create":
        return "🚚", f"{who} وزّع بضاعة على مندوب بتكلفة {_e(d.get('cost'))}", "info"
    if a == "rep_return.create":
        sp = d.get("spoiled") or 0
        return "↩️", f"{who} استلم راجع من مندوب (سليم {_e(d.get('good'))}" + (f"، تالف {_e(sp)}" if sp else "") + ")", "high" if sp else "info"
    if a == "handover":
        diff = (d.get("expected") or 0) - (d.get("received") or 0)
        t = f"{who} استلم كاش مندوب {_e(d.get('received'))} من المتوقع {_e(d.get('expected'))}"
        return "💰", t + (f" — فرق {_e(abs(diff))}" if diff else ""), "high" if diff else "info"
    if a == "day.close":
        t = f"{who} قفل اليوم"
        if "sales" in d:
            t += f" — مبيعات {_e(d['sales'])}، تحصيل {_e(d['paid'])}، آجل {_e(d['credit'])}، مرتجع {d['pieces']} قطعة (خصم {_e(d['ret_ded'])}، استبدال {_e(d['ret_rep'])})"
        return "🔒", t, "info"
    if a == "day.stamp":
        return "✅", f"{who} ختم تقفيل يوم {ref_id}", "info"
    if a == "expense.create":
        return "💸", f"{who} سجّل مصروف {d.get('category', '')} {_e(d.get('amount'))}", "info"
    if a == "driver.expense":
        return "⛽", f"{who} سجّل مصروف عربية {d.get('category', '')} {_e(d.get('amount'))}", "info"
    if a == "driver.expense.delete":
        return "🗑️", f"{who} مسح مصروف عربية {_e(d.get('amount'))}", "mid"
    if a == "product.price":
        return "🏷️", f"{who} غيّر سعر صنف من {_e(d.get('old'))} إلى {_e(d.get('new'))}", "mid"
    if a in ("product.create", "product.update", "product.deactivate"):
        return "📦", f"{who} " + {"product.create": "أضاف صنف", "product.update": "عدّل صنف", "product.deactivate": "أوقف صنف"}[a], "info"
    if a.startswith("region."):
        return "📍", f"{who} عدّل في المناطق", "info"
    if a in ("fixed.set", "fixed.delete"):
        return "🏢", f"{who} غيّر مصروف ثابت «{d.get('name', '')}»", "mid"
    if a == "user.create":
        return "👤", f"{who} أضاف موظف جديد", "info"
    if a == "user.limits":
        return "⚙️", f"{who} غيّر حدود موظف", "mid"
    if a == "device.activate":
        return "📱", f"{who or 'موظف'} فعّل جهاز جديد", "mid"
    if a.startswith("code."):
        return "🔑", f"{who} عدّل كود تفعيل ({a.split('.')[1]})", "mid"
    if a == "profit.unlock":
        return "🔓", f"{who} فتح كارت الربح", "mid"
    if a == "profit.unlock_failed":
        return "⛔", f"{who} حاول يفتح كارت الربح بباسورد غلط", "high"
    if a in ("profit.password", "profit.roles"):
        return "🔐", f"{who} غيّر إعدادات حماية الربح", "mid"
    if a == "password.change":
        return "🔐", f"{who} غيّر كلمة السر", "mid"
    if a.startswith("approval."):
        return "📝", f"{who} {'اعتمد' if a.endswith('ok') else 'رفض'} طلب «{d.get('kind', '')}»", "info"
    if a.startswith("anomaly."):
        return "🔎", f"{who} راجع تنبيه رقابة", "info"
    if a == "newmonth.bad_password":
        return "⛔", f"{who} حاول يبدأ شهر جديد بباسورد غلط", "high"
    if a == "system.new_month":
        return "🧹", f"{who} بدأ شهر جديد (اتصفّت الفواتير والحركات وفضلت الأصناف والعملاء والأرصدة)", "high"
    if a == "dev.reopen":
        return "⚠️", f"{who} أعاد فتح يوم مندوب", "high"
    if a == "export":
        return "📥", f"{who} صدّر ملف Excel", "info"
    if a.startswith("tracking."):
        return "📡", f"{who} {'شغّل' if a.endswith('on') else 'قفل'} التتبع", "info"
    return "•", f"{who} — {a}", "info"
