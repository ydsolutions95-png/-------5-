import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Printer, RefreshCw } from 'lucide-react';
import { erpApiClient } from '../../services/erpApiClient';
import type { ProduceItem } from '../../types/accounting';
import { formatNum } from '../../utils/format';

interface CommercialReportsCenterProps {
  items: ProduceItem[];
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const CommercialReportsCenter: React.FC<CommercialReportsCenterProps> = ({ items, onNotify }) => {
  const [report, setReport] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [subTab, setSubTab] = useState<'valuation' | 'cardex' | 'profit' | 'procurement' | 'reconciliation'>('valuation');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [filterItemId, setFilterItemId] = useState('');

  const loadReport = async () => {
    setLoading(true);
    try {
      const res = await erpApiClient.getCommercialReports({
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        itemId: filterItemId || undefined,
      });
      setReport(res.report);
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر تحميل تقارير المخزون والتجارة', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReport();
  }, []);

  const kpis = report?.kpis;
  const canProfit = Boolean(report?.permissions?.canViewProfit);
  const canVal = Boolean(report?.permissions?.canViewValuation);

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-[var(--erp-brand-text)]">مركز تقارير التجارة والمشتريات والمخزون والمطابقة</h1>
          <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
            تقييم المخزون المملوك (FIFO / MWAC) مفصولاً عن أمانات المزارعين، كارت الصنف، هوامش الربح، ومطابقة المخزون مع الأستاذ العام
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 text-xs font-num"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 text-xs font-num"
          />
          <select
            value={filterItemId}
            onChange={(e) => setFilterItemId(e.target.value)}
            className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 text-xs"
          >
            <option value="">كل الأصناف</option>
            {items.map((it) => (
              <option key={it.id} value={it.id}>
                {it.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void loadReport()}
            className="flex items-center gap-1.5 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-3 py-1.5 text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 border border-[var(--erp-border-strong)] bg-[var(--erp-surface-2)] px-3 py-1.5 text-xs font-semibold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>طباعة</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      {kpis && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3">
            <div className="text-[11px] text-[var(--erp-text-soft)]">قيمة المخزون المملوك</div>
            <div className="text-base font-bold font-num text-[var(--erp-brand-text)] mt-1">
              {canVal && kpis.ownedStockValue !== null ? formatNum(kpis.ownedStockValue) : 'محجوب بالصلاحية'}
            </div>
            <div className="text-[11px] text-[var(--erp-text-muted)] font-num">كمية: {formatNum(kpis.ownedStockQty)}</div>
          </div>

          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3">
            <div className="text-[11px] text-[var(--erp-text-soft)]">بضاعة أمانات المزارعين</div>
            <div className="text-base font-bold font-num text-amber-700 dark:text-amber-400 mt-1">
              {formatNum(kpis.consignmentRemainingQty)}
            </div>
            <div className="text-[11px] text-[var(--erp-text-muted)]">لوتات مفتوحة: {kpis.consignmentOpenLots}</div>
          </div>

          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3">
            <div className="text-[11px] text-[var(--erp-text-soft)]">إجمالي المشتريات التجارية</div>
            <div className="text-base font-bold font-num mt-1">{formatNum(kpis.totalPurchasesNet)}</div>
            <div className="text-[11px] text-[var(--erp-text-muted)] font-num">مصاريف مرسملة: {formatNum(kpis.totalLandedCosts)}</div>
          </div>

          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3">
            <div className="text-[11px] text-[var(--erp-text-soft)]">صافي المبيعات التجارية</div>
            <div className="text-base font-bold font-num text-emerald-700 dark:text-emerald-400 mt-1">
              {formatNum(kpis.netCommercialSales)}
            </div>
            <div className="text-[11px] text-[var(--erp-text-muted)] font-num">مرتجعات: {formatNum(kpis.commercialSalesReturnsTotal)}</div>
          </div>

          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3">
            <div className="text-[11px] text-[var(--erp-text-soft)]">مجمل الربح التجاري</div>
            <div className="text-base font-bold font-num text-[var(--erp-brand-text)] mt-1">
              {canProfit && kpis.totalGrossProfit !== null ? formatNum(kpis.totalGrossProfit) : 'محجوب بالصلاحية'}
            </div>
            <div className="text-[11px] text-[var(--erp-text-muted)] font-num">
              الهامش: {canProfit && kpis.grossMarginPct !== null ? `${kpis.grossMarginPct}%` : '—'}
            </div>
          </div>

          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3">
            <div className="text-[11px] text-[var(--erp-text-soft)]">تنبيهات المخزون</div>
            <div className="text-base font-bold font-num text-red-700 dark:text-red-400 mt-1">
              {kpis.lowStockCount} نواقص · {kpis.expiringBatchesCount} صلاحية
            </div>
            <div className="text-[11px] text-[var(--erp-text-muted)]">تالف مملوك: {formatNum(kpis.ownedDamagedQty)}</div>
          </div>
        </div>
      )}

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--erp-surface-2)] border border-[var(--erp-border)] no-print">
        {(
          [
            ['valuation', 'تقييم المخزون والأمانات'],
            ['cardex', 'كارت الصنف والحركات'],
            ['profit', 'ربحية المبيعات التجارية'],
            ['procurement', 'تقارير المشتريات والطلبات'],
            ['reconciliation', 'مطابقة المخزون والأستاذ العام'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              subTab === id ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]' : 'text-[var(--erp-text-muted)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Sub-tab 1: Valuation & Isolation */}
      {subTab === 'valuation' && report && (
        <div className="space-y-4">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-auto">
            <div className="px-4 py-2.5 border-b border-[var(--erp-border)] font-bold text-xs text-[var(--erp-brand-text)]">
              أولاً: أرصدة وتقييم المخزون المملوك للوكالة (AGENCY_OWNED)
            </div>
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-surface-2)]">
                <tr>
                  <th className="p-2.5 text-right">المستودع</th>
                  <th className="p-2.5 text-right">الصنف</th>
                  <th className="p-2.5 text-center">السياسة</th>
                  <th className="p-2.5 text-center">الرصيد الفعلي</th>
                  <th className="p-2.5 text-center">محجوز</th>
                  <th className="p-2.5 text-center">تالف</th>
                  <th className="p-2.5 text-center">المتاح للبيع</th>
                  <th className="p-2.5 text-left">متوسط التكلفة</th>
                  <th className="p-2.5 text-left">القيمة الدفترية</th>
                  <th className="p-2.5 text-left">قيمة طبقات FIFO</th>
                </tr>
              </thead>
              <tbody>
                {(report.ownedValuationRows ?? []).map((r: any) => (
                  <tr key={r.id} className="border-b border-[var(--erp-border)]">
                    <td className="p-2.5">{r.warehouseName}</td>
                    <td className="p-2.5 font-semibold">{r.itemName}</td>
                    <td className="p-2.5 text-center font-num">{r.valuationPolicy}</td>
                    <td className="p-2.5 text-center font-num font-bold">{formatNum(r.qtyOnHand)}</td>
                    <td className="p-2.5 text-center font-num text-amber-700">{formatNum(r.reservedQty)}</td>
                    <td className="p-2.5 text-center font-num text-red-700">{formatNum(r.damagedQty)}</td>
                    <td className="p-2.5 text-center font-num font-bold text-emerald-700">{formatNum(r.availableQty)}</td>
                    <td className="p-2.5 text-left font-num">{r.avgCost !== null ? formatNum(r.avgCost) : '—'}</td>
                    <td className="p-2.5 text-left font-num font-bold">{r.totalCostValue !== null ? formatNum(r.totalCostValue) : '—'}</td>
                    <td className="p-2.5 text-left font-num">{r.fifoValue !== null ? formatNum(r.fifoValue) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-auto">
            <div className="px-4 py-2.5 border-b border-[var(--erp-border)] font-bold text-xs text-amber-800 dark:text-amber-300">
              ثانياً: مخزون أمانات المزارعين (FARMER_CONSIGNMENT — مفصول محاسبياً ولا يُحسب ضمن أصول الوكالة)
            </div>
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-surface-2)]">
                <tr>
                  <th className="p-2.5 text-right">رقم اللوت</th>
                  <th className="p-2.5 text-right">المزارع</th>
                  <th className="p-2.5 text-right">الصنف</th>
                  <th className="p-2.5 text-center">المستلم</th>
                  <th className="p-2.5 text-center">المباع</th>
                  <th className="p-2.5 text-center">المرتجع / التالف</th>
                  <th className="p-2.5 text-center">المتبقي أمانة</th>
                  <th className="p-2.5 text-left">صافي مستحق المزارع</th>
                </tr>
              </thead>
              <tbody>
                {(report.consignmentSummaryRows ?? []).map((lot: any) => (
                  <tr key={lot.id} className="border-b border-[var(--erp-border)]">
                    <td className="p-2.5 font-num font-bold">{lot.lotCode}</td>
                    <td className="p-2.5">{lot.supplierName}</td>
                    <td className="p-2.5 font-semibold">{lot.itemName}</td>
                    <td className="p-2.5 text-center font-num">{formatNum(lot.receivedQty)}</td>
                    <td className="p-2.5 text-center font-num">{formatNum(lot.soldQty)}</td>
                    <td className="p-2.5 text-center font-num">{formatNum(lot.returnedQty + lot.damagedQty)}</td>
                    <td className="p-2.5 text-center font-num font-bold text-amber-700">{formatNum(lot.remainingQty)}</td>
                    <td className="p-2.5 text-left font-num font-bold">{formatNum(lot.farmerNetPayable)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub-tab 2: Cardex */}
      {subTab === 'cardex' && report && (
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
              <tr>
                <th className="p-2.5 text-right">التاريخ</th>
                <th className="p-2.5 text-right">المستودع</th>
                <th className="p-2.5 text-right">الصنف</th>
                <th className="p-2.5 text-center">نوع الحركة</th>
                <th className="p-2.5 text-center">الكمية (بالأساسية)</th>
                <th className="p-2.5 text-center">الكمية الأصلية</th>
                <th className="p-2.5 text-left">التكلفة</th>
                <th className="p-2.5 text-center">الرصيد بعد</th>
                <th className="p-2.5 text-right">المرجع / البيان</th>
              </tr>
            </thead>
            <tbody>
              {(report.cardex ?? []).map((m: any) => (
                <tr key={m.id} className="border-b border-[var(--erp-border)]">
                  <td className="p-2.5 font-num text-[11px]">{m.createdAt.slice(0, 10)}</td>
                  <td className="p-2.5">{m.warehouseName}</td>
                  <td className="p-2.5 font-semibold">{m.itemName}</td>
                  <td className="p-2.5 text-center font-semibold">
                    {m.direction === 'IN' ? 'وارد' : 'صادر'} · {m.movementType}
                  </td>
                  <td className={`p-2.5 text-center font-num font-bold ${m.direction === 'IN' ? 'text-emerald-700' : 'text-red-700'}`}>
                    {m.direction === 'IN' ? '+' : '-'}
                    {formatNum(m.qty)}
                  </td>
                  <td className="p-2.5 text-center font-num text-[var(--erp-text-muted)]">
                    {formatNum(m.originalQty)} {m.unitName}
                  </td>
                  <td className="p-2.5 text-left font-num">{m.totalCost !== null ? formatNum(m.totalCost) : '—'}</td>
                  <td className="p-2.5 text-center font-num font-bold">{formatNum(m.balanceQtyAfter)}</td>
                  <td className="p-2.5 text-[11px] text-[var(--erp-text-muted)]">
                    {m.referenceNo ? `${m.referenceNo} — ` : ''}
                    {m.notes}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Sub-tab 3: Sales & Profit Margins */}
      {subTab === 'profit' && report && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-auto">
            <div className="px-4 py-2.5 border-b border-[var(--erp-border)] font-bold text-xs text-[var(--erp-brand-text)]">
              ربحية المبيعات التجارية حسب الصنف
            </div>
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-surface-2)]">
                <tr>
                  <th className="p-2 text-right">الصنف</th>
                  <th className="p-2 text-center">الكمية المباعة</th>
                  <th className="p-2 text-left">صافي المبيعات</th>
                  <th className="p-2 text-left">COGS</th>
                  <th className="p-2 text-left">الربح</th>
                  <th className="p-2 text-center">الهامش %</th>
                </tr>
              </thead>
              <tbody>
                {(report.profitByItem ?? []).map((r: any) => (
                  <tr key={r.itemId} className="border-b border-[var(--erp-border)]">
                    <td className="p-2 font-semibold">{r.itemName}</td>
                    <td className="p-2 text-center font-num">{formatNum(r.qtySold)}</td>
                    <td className="p-2 text-left font-num">{formatNum(r.revenue)}</td>
                    <td className="p-2 text-left font-num">{r.cogs !== null ? formatNum(r.cogs) : '—'}</td>
                    <td className="p-2 text-left font-num font-bold text-emerald-700">{r.profit !== null ? formatNum(r.profit) : '—'}</td>
                    <td className="p-2 text-center font-num">{r.marginPct !== null ? `${r.marginPct}%` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-auto">
            <div className="px-4 py-2.5 border-b border-[var(--erp-border)] font-bold text-xs text-[var(--erp-brand-text)]">
              ربحية المبيعات التجارية حسب العميل
            </div>
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-surface-2)]">
                <tr>
                  <th className="p-2 text-right">العميل</th>
                  <th className="p-2 text-center">عدد الفواتير</th>
                  <th className="p-2 text-left">الإيراد</th>
                  <th className="p-2 text-left">التكلفة</th>
                  <th className="p-2 text-left">الربح</th>
                  <th className="p-2 text-center">الهامش %</th>
                </tr>
              </thead>
              <tbody>
                {(report.profitByCustomer ?? []).map((r: any) => (
                  <tr key={r.customerId} className="border-b border-[var(--erp-border)]">
                    <td className="p-2 font-semibold">{r.customerName}</td>
                    <td className="p-2 text-center font-num">{r.invoiceCount}</td>
                    <td className="p-2 text-left font-num">{formatNum(r.revenue)}</td>
                    <td className="p-2 text-left font-num">{r.cogs !== null ? formatNum(r.cogs) : '—'}</td>
                    <td className="p-2 text-left font-num font-bold text-emerald-700">{r.profit !== null ? formatNum(r.profit) : '—'}</td>
                    <td className="p-2 text-center font-num">{r.marginPct !== null ? `${r.marginPct}%` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub-tab 4: Procurement Summary */}
      {subTab === 'procurement' && report && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-auto">
            <div className="px-4 py-2.5 border-b border-[var(--erp-border)] font-bold text-xs text-[var(--erp-brand-text)]">
              المشتريات التجارية حسب المورد
            </div>
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-surface-2)]">
                <tr>
                  <th className="p-2 text-right">المورد</th>
                  <th className="p-2 text-center">عدد الفواتير</th>
                  <th className="p-2 text-left">صافي المشتريات</th>
                  <th className="p-2 text-left">مصاريف الشراء المرسملة</th>
                </tr>
              </thead>
              <tbody>
                {(report.procurementBySupplier ?? []).map((s: any) => (
                  <tr key={s.supplierId} className="border-b border-[var(--erp-border)]">
                    <td className="p-2 font-semibold">{s.supplierName}</td>
                    <td className="p-2 text-center font-num">{s.invoiceCount}</td>
                    <td className="p-2 text-left font-num font-bold">{formatNum(s.netTotal)}</td>
                    <td className="p-2 text-left font-num">{formatNum(s.landedTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-auto">
            <div className="px-4 py-2.5 border-b border-[var(--erp-border)] font-bold text-xs text-[var(--erp-brand-text)]">
              أوامر الشراء المفتوحة / قيد الاستلام
            </div>
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-surface-2)]">
                <tr>
                  <th className="p-2 text-right">رقم الأمر</th>
                  <th className="p-2 text-right">المورد</th>
                  <th className="p-2 text-center">المطلوب</th>
                  <th className="p-2 text-center">المستلم</th>
                  <th className="p-2 text-center">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {(report.openPoSummary ?? []).map((po: any) => (
                  <tr key={po.id} className="border-b border-[var(--erp-border)]">
                    <td className="p-2 font-num font-bold">{po.orderNo}</td>
                    <td className="p-2">{po.supplierName}</td>
                    <td className="p-2 text-center font-num">{formatNum(po.orderedQty)}</td>
                    <td className="p-2 text-center font-num">{formatNum(po.receivedQty)}</td>
                    <td className="p-2 text-center font-semibold">{po.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub-tab 5: Inventory-to-GL Reconciliation & Alerts */}
      {subTab === 'reconciliation' && report && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3 text-xs">
            <h2 className="text-sm font-bold text-[var(--erp-brand-text)]">مطابقة أرصدة المخزون المملوك مع الأستاذ العام (GL Reconciliation)</h2>
            {report.reconciliation ? (
              <div className="space-y-2">
                <div className="flex justify-between py-1.5 border-b border-[var(--erp-border)]">
                  <span>إجمالي تقييم المخزون الفعلي (Subledger Owned Balances)</span>
                  <span className="font-num font-bold">{formatNum(report.reconciliation.ownedBalanceValue)}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[var(--erp-border)]">
                  <span>قيمة طبقات التكلفة النشطة (FIFO Remaining Layers)</span>
                  <span className="font-num font-bold">{formatNum(report.reconciliation.fifoLayersRemainingValue)}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[var(--erp-border)]">
                  <span>رصيد حساب المخزون المملوك (110401)</span>
                  <span className="font-num font-bold">{formatNum(report.reconciliation.glGoodInventoryBalance)}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[var(--erp-border)]">
                  <span>رصيد حساب المخزون التالف (110403)</span>
                  <span className="font-num font-bold">{formatNum(report.reconciliation.glDamagedInventoryBalance)}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[var(--erp-border)]">
                  <span>رصيد بضاعة مستلمة غير مفوترة (GRNI - 110402)</span>
                  <span className="font-num font-bold">{formatNum(report.reconciliation.glGrniBalance)}</span>
                </div>
                <div className="flex justify-between py-2 font-bold text-sm">
                  <span>فارق المطابقة (المخزون - الأستاذ العام)</span>
                  <span
                    className={`font-num flex items-center gap-1.5 ${
                      report.reconciliation.isReconciled ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {report.reconciliation.isReconciled ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                    {formatNum(report.reconciliation.varianceDiff)}
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-[var(--erp-text-soft)]">يتطلب عرض تقييم المخزون والمطابقة المالية صلاحية `inventory.valuation.view`</p>
            )}
          </div>

          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3 text-xs">
            <h2 className="text-sm font-bold text-[var(--erp-brand-text)]">تنبيهات نقص المخزون وصلاحية الدفعات</h2>
            <div className="space-y-2">
              {(report.lowStockAlerts ?? []).map((a: any) => (
                <div key={a.itemId} className="flex justify-between border-b border-[var(--erp-border)] py-1.5">
                  <span className="font-semibold text-red-700">{a.name} ({a.code}) — وصل لنقطة الطلب</span>
                  <span className="font-num">الرصيد: {formatNum(a.currentQty)} / حد الطلب: {formatNum(a.reorderPoint)}</span>
                </div>
              ))}
              {(report.expiringBatches ?? []).map((b: any) => (
                <div key={b.layerId} className="flex justify-between border-b border-[var(--erp-border)] py-1.5">
                  <span className="font-semibold text-amber-700">
                    {b.itemName} (تشغيلة {b.batchNo}) — {b.isExpired ? 'منتهي' : 'قارب الانتهاء'}
                  </span>
                  <span className="font-num">{b.expiryDate} · كمية {formatNum(b.remainingQty)}</span>
                </div>
              ))}
              {(report.lowStockAlerts ?? []).length === 0 && (report.expiringBatches ?? []).length === 0 && (
                <p className="text-[var(--erp-text-soft)]">لا توجد أصناف تحت حد إعادة الطلب أو دفعات قريبة الانتهاء</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
