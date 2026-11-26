import React, { useState } from 'react'
import { useGet, todayStr } from '../lib/hooks.js'
import { api } from '../lib/api.js'
import { egp } from '../lib/money.js'
import { Card, Chip, Btn, Seg, Stat, Table } from '../ui.jsx'
import { useApp } from '../store.jsx'

export default function Dashboard() {
  const { say } = useApp()
  const [mode, setMode] = useState('month'), [scope, setScope] = useState('all'), [day, setDay] = useState(todayStr())
  const q = { mode, day, scope }
  const d = useGet('/reports/dashboard', q), sp = useGet('/reports/special', { mode, day }), gf = useGet('/reports/gifts', { mode, day }), ap = useGet('/approvals', {})
  const D = d.data
  const decide = async (id, decision) => { try { await api(`/approvals/${id}/decision`, { method: 'POST', body: { decision } }); say('تم'); ap.reload() } catch (e) { say(e.message, 'bad') } }
  return (
    <div className="p-3 space-y-4 pb-24">
      <div className="flex flex-wrap gap-2 items-center">
        <Seg value={mode} onChange={setMode} options={[['day', 'يوم'], ['month', 'شهر'], ['year', 'سنة']]} />
        <input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="rounded-xl bg-card2 border border-line px-3 py-1.5 text-sm" />
        <Seg value={scope} onChange={setScope} options={[['all', 'الكل'], ['regular', 'الشغل العادي'], ['special', 'الفواتير الخاصة']]} />
      </div>
      {d.err && <p className="text-bad">{d.err}</p>}
      {D && <>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <Stat label="صافي المبيعات" value={egp(D.sales_net_c)} sub={`${D.invoice_count} فاتورة`} />
          <Stat label="المحصّل" value={egp(D.collected_c)} tone="text-ok" />
          <Stat label="المشتريات" value={egp(D.purchases_c)} />
          <Stat label="المرتجعات" value={egp(D.returns_c)} tone="text-warn" />
          <Stat label="الهدايا (بقيمة البيع)" value={egp(D.gifts_c)} sub={`تكلفتها ${egp(D.gifts_cost_c)}`} />
          <Stat label="تكلفة المباع COGS" value={egp(D.cogs_c)} />
          <Stat label="مصروفات ثابتة" value={egp(D.costs.fixed_c)} />
          <Stat label="مصروفات متغيرة" value={egp(D.costs.variable_c)} />
        </div>
        <Card className="p-4 border-brand"><div className="text-sm text-mute">صافي الربح = الإيراد − COGS − مصروفات − هدايا − مرتجع</div>
          <div className={`text-3xl font-extrabold ${D.net_profit_c >= 0 ? 'text-ok' : 'text-bad'}`}>{egp(D.net_profit_c)}</div>
          <div className="text-xs text-mute mt-1">ربح إجمالي {egp(D.gross_profit_c)} − تكاليف {egp(D.costs.total_c)}</div></Card>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <Stat label="ديون الشهر الحالي (لسه ماتحصّلتش)" value={egp(D.debts.current_month_c)} tone="text-warn" />
          <Stat label="ديون مرحّلة من قبل" value={egp(D.debts.carried_c)} tone="text-bad" />
          <Stat label="إجمالي الديون" value={egp(D.debts.total_c)} />
          <Stat label="مستحق للموردين" value={egp(D.suppliers_owed_c)} />
        </div>
        {Object.keys(D.costs.variable_by_category).length > 0 && <Card className="p-3 text-sm"><b>المتغيرة بالنوع: </b>{Object.entries(D.costs.variable_by_category).map(([k, v]) => <Chip key={k} className="ml-1">{k} {egp(v)}</Chip>)}</Card>}
      </>}

      <section><h2 className="font-extrabold text-lg mb-2">الفواتير الخاصة</h2>
        {sp.data && <><div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-2">
          <Stat label="🟢 البيع الخاص" value={egp(sp.data.special_sales_c)} />
          <Stat label="🔵 الشراء الخاص" value={egp(sp.data.special_purchases_c)} />
          <Stat label="🟠 التكاليف الخاصة" value={egp(sp.data.special_costs_c)} />
          <Stat label="صافي الربح الخاص" value={egp(sp.data.special_net_profit_c)} tone={sp.data.special_net_profit_c >= 0 ? 'text-ok' : 'text-bad'} /></div>
          <Table head={['التاريخ', 'الفاتورة', 'العميل', 'البيع', 'ربح الفاتورة', 'تكاليفها', 'صافي ربحها']}
            rows={sp.data.invoices.map((i) => [i.day, i.no, i.customer, egp(i.sale_c), egp(i.profit_c), egp(i.costs_c), <b className={i.net_profit_c >= 0 ? 'text-ok' : 'text-bad'}>{egp(i.net_profit_c)}</b>])} empty="مفيش فواتير خاصة في الفترة" /></>}
      </section>

      <section><h2 className="font-extrabold text-lg mb-2">الهدايا (للإدارة والمخزن فقط)</h2>
        <Table head={['الصنف', 'الكمية', 'بقيمة البيع', 'بالتكلفة']} rows={(gf.data || []).map((g) => [g.product, g.qty, egp(g.value_c), egp(g.cost_c)])} empty="مفيش هدايا" /></section>

      <section><h2 className="font-extrabold text-lg mb-2">اعتمادات معلّقة ({ap.data?.length || 0})</h2>
        <div className="space-y-2">{(ap.data || []).map((a) => <Card key={a.id} className="p-3"><div className="flex items-center justify-between gap-2"><div><Chip tone="brand">{a.kind}</Chip> <span className="text-xs text-mute">{a.division === 'sales' ? 'مبيعات' : 'مشتريات'}</span><div className="text-sm mt-1">{a.text}</div></div>
          <div className="flex gap-1 shrink-0"><Btn kind="ok" className="!px-3 !py-2" onClick={() => decide(a.id, 'ok')}>اعتماد</Btn><Btn kind="bad" className="!px-3 !py-2" onClick={() => decide(a.id, 'rejected')}>رفض</Btn></div></div></Card>)}
          {!ap.data?.length && <p className="text-mute text-sm">مفيش اعتمادات.</p>}</div></section>
    </div>)
}
