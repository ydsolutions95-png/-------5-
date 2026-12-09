import React, { useMemo, useRef, useState } from 'react';
import { Download, Printer, X } from 'lucide-react';
import { useShortcutAction } from '../utils/shortcuts';
import { PrintableSuppliersReport } from './PrintableVoucher';
import {
  BrokerEmployee,
  ConsignmentInvoice,
  CreditCustomer,
  Currency,
  CustomerGroup,
  FarmerSupplier,
  SupplierGroup,
  Voucher,
} from '../types/accounting';
import {
  calculateBrokerSummary,
  calculateInvoiceTotals,
  formatDateSlash,
  formatNum,
} from '../utils/format';
import { MultiSelectFilter } from './ui/MultiSelectFilter';
import { AutocompleteSelect } from './ui/AutocompleteSelect';
import { ExtendedReportsSection } from './ExtendedReportsSection';
import { SortableTh, sortTableRows, useTableSort } from '../utils/tableSort';
import { FarmerSettlement, JournalEntry, SystemSettings } from '../types/accounting';

interface AgencyReportsProps {
  invoices: ConsignmentInvoice[];
  suppliers: FarmerSupplier[];
  customers: CreditCustomer[];
  brokers: BrokerEmployee[];
  vouchers: Voucher[];
  journalEntries?: JournalEntry[];
  settlements?: FarmerSettlement[];
  currencies?: Currency[];
  supplierGroups?: SupplierGroup[];
  customerGroups?: CustomerGroup[];
  settings?: SystemSettings;
  onOpenInvoice: (id: string) => void;
}

export const AgencyReports: React.FC<AgencyReportsProps> = ({
  invoices,
  suppliers,
  customers,
  brokers,
  vouchers,
  journalEntries = [],
  settlements = [],
  currencies = [],
  supplierGroups = [],
  customerGroups = [],
  settings,
  onOpenInvoice,
}) => {
  const [printOpen, setPrintOpen] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedCurrencies, setSelectedCurrencies] = useState<string[]>([]);
  const [selectedSupplierGroups, setSelectedSupplierGroups] = useState<string[]>([]);
  const [selectedCustomerGroups, setSelectedCustomerGroups] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<'date_desc' | 'date_asc' | 'gross_desc' | 'supplier' | 'ref_desc'>('date_desc');
  const [extendedPrinting, setExtendedPrinting] = useState(false);
  const itemSort = useTableSort<'item' | 'qty' | 'amount' | 'pct'>(null, 'desc');
  const invTableSort = useTableSort<'refNo' | 'date' | 'supplier' | 'qty' | 'gross' | 'commission' | 'net' | 'remaining' | 'status'>(null, 'desc');
  const fromDateInputRef = useRef<HTMLInputElement>(null);

  const filteredSuppliers = useMemo(() => {
    if (selectedSupplierGroups.length === 0) return suppliers;
    return suppliers.filter((s) => selectedSupplierGroups.includes(s.groupId || ''));
  }, [suppliers, selectedSupplierGroups]);

  const filteredCustomers = useMemo(() => {
    if (selectedCustomerGroups.length === 0) return customers;
    return customers.filter((c) => selectedCustomerGroups.includes(c.groupId || ''));
  }, [customers, selectedCustomerGroups]);

  const filteredInvoices = useMemo(() => {
    const allowedSupIds = new Set(filteredSuppliers.map((s) => s.id));
    const list = invoices.filter((inv) => {
      if (selectedCurrencies.length > 0 && !selectedCurrencies.includes(inv.currencyCode || 'YER')) {
        return false;
      }
      if (selectedSupplierGroups.length > 0 && !allowedSupIds.has(inv.supplierId)) {
        return false;
      }
      return true;
    });
    const copy = [...list];
    copy.sort((a, b) => {
      if (sortBy === 'date_asc') return a.date.localeCompare(b.date) || a.refNo - b.refNo;
      if (sortBy === 'gross_desc') {
        return calculateInvoiceTotals(b).grossTotal - calculateInvoiceTotals(a).grossTotal;
      }
      if (sortBy === 'supplier') return a.supplierName.localeCompare(b.supplierName, 'ar');
      if (sortBy === 'ref_desc') return b.refNo - a.refNo;
      return b.date.localeCompare(a.date) || b.refNo - a.refNo;
    });
    return copy;
  }, [invoices, selectedCurrencies, selectedSupplierGroups, filteredSuppliers, sortBy]);

  const filteredVouchers = useMemo(() => {
    if (selectedCurrencies.length === 0) return vouchers;
    return vouchers.filter((v) => selectedCurrencies.includes(v.currencyCode || 'YER'));
  }, [vouchers, selectedCurrencies]);

  const filteredPrintInvoices = useMemo(() => {
    return filteredInvoices.filter((inv) => {
      if (fromDate && inv.date < fromDate) return false;
      if (toDate && inv.date > toDate) return false;
      return true;
    });
  }, [filteredInvoices, fromDate, toDate]);

  const summary = useMemo(() => {
    let totalCash = 0;
    let totalCredit = 0;
    let totalFees = 0;
    let totalCommission = 0;
    let totalExpenses = 0;
    let totalNet = 0;
    let totalQty = 0;

    const itemMap = new Map<string, { item: string; qty: number; amount: number }>();

    for (const inv of filteredInvoices) {
      if (inv.isDeleted || inv.lifecycleStatus === 'reversed' || inv.lifecycleStatus === 'cancelled') continue;
      const rate = inv.exchangeRate ?? 1;
      const t = calculateInvoiceTotals(inv);
      totalCash += t.cashAmount * rate;
      totalCredit += t.creditAmount * rate;
      totalFees += t.creditFees * rate;
      totalCommission += t.appliedCommission * rate;
      totalExpenses += (t.totalExpenses + inv.discounts) * rate;
      totalNet += t.netPayable * rate;
      totalQty += t.totalQty;

      for (const b of t.breakdown) {
        const prev = itemMap.get(b.item);
        if (prev) {
          prev.qty += b.qty;
          prev.amount += b.amount * rate;
        } else {
          itemMap.set(b.item, { item: b.item, qty: b.qty, amount: b.amount * rate });
        }
      }
    }

    const itemsBreakdown = Array.from(itemMap.values()).sort((a, b) => b.amount - a.amount);

    return {
      totalGross: totalCash + totalCredit,
      totalCash,
      totalCredit,
      totalFees,
      totalCommission,
      totalExpenses,
      totalNet,
      totalQty,
      itemsBreakdown,
    };
  }, [filteredInvoices]);

  const totalCustomerDebt = useMemo(() => {
    return filteredCustomers.reduce((sum, cus) => {
      let purchases = 0;
      for (const inv of filteredInvoices) {
        const rate = inv.exchangeRate ?? 1;
        for (const l of inv.creditSales) {
          if (l.customerId === cus.id) {
            const lineRate = l.exchangeRate ?? rate;
            purchases += (l.qty * l.price + l.fees) * lineRate;
          }
        }
      }
      const receipts = filteredVouchers
        .filter((v) => v.type === 'receipt' && v.partyId === cus.id)
        .reduce((a, v) => a + v.amount * (v.exchangeRate ?? 1), 0);
      const opening = selectedCurrencies.length === 0 || selectedCurrencies.includes('YER') ? cus.openingBalance : 0;
      return sum + (opening + purchases - receipts);
    }, 0);
  }, [filteredCustomers, filteredInvoices, filteredVouchers, selectedCurrencies]);

  const totalSupplierPayable = useMemo(() => {
    return filteredSuppliers.reduce((sum, sup) => {
      let net = 0;
      let paid = 0;
      for (const inv of filteredInvoices.filter((i) => i.supplierId === sup.id)) {
        const rate = inv.exchangeRate ?? 1;
        const t = calculateInvoiceTotals(inv);
        net += t.netPayable * rate;
        paid += inv.paid * rate;
      }
      const vPaid = filteredVouchers
        .filter((v) => v.type === 'payment' && v.partyId === sup.id)
        .reduce((a, v) => a + v.amount * (v.exchangeRate ?? 1), 0);
      const opening = selectedCurrencies.length === 0 || selectedCurrencies.includes('YER') ? sup.openingBalance : 0;
      return sum + (opening + net - paid - vPaid);
    }, 0);
  }, [filteredSuppliers, filteredInvoices, filteredVouchers, selectedCurrencies]);

  const totalBrokerBalance = useMemo(() => {
    return brokers.reduce(
      (sum, b) => sum + calculateBrokerSummary(b, filteredInvoices, filteredVouchers).balance,
      0
    );
  }, [brokers, filteredInvoices, filteredVouchers]);

  const handleExportCSV = () => {
    const headers = [
      'رقم المرجع',
      'التاريخ',
      'المورد',
      'الصنف',
      'العدد',
      'مبيعات نقدا',
      'مبيعات اجل',
      'الاجمالي',
      'العمولة',
      'المصاريف والخصميات',
      'الصافي',
      'المسلم',
      'الباقي',
      'الحالة',
    ];
    const rows = filteredInvoices.map((inv) => {
      const t = calculateInvoiceTotals(inv);
      return [
        inv.refNo,
        inv.date,
        inv.supplierName,
        inv.defaultItem,
        t.totalQty,
        t.cashAmount,
        t.creditAmount,
        t.grossTotal,
        t.appliedCommission,
        t.totalExpenses + inv.discounts,
        t.netPayable,
        inv.paid,
        t.remainingBalance,
        inv.isPosted ? 'مرحلة' : inv.isPending ? 'معلقة' : 'مسودة',
      ].join(',');
    });
    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'agency-consignment-report.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  useShortcutAction({
    print: () => {
      if (printOpen) window.print();
      else setPrintOpen(true);
    },
    exportCsv: () => handleExportCSV(),
    search: () => {
      if (!printOpen) {
        setPrintOpen(true);
        setTimeout(() => fromDateInputRef.current?.focus(), 40);
      } else {
        fromDateInputRef.current?.focus();
      }
    },
    closeModal: () => {
      if (printOpen) setPrintOpen(false);
    },
  });

  const sortedItemsBreakdown = useMemo(() => {
    return sortTableRows(summary.itemsBreakdown, itemSort.sort, {
      item: (r) => r.item,
      qty: (r) => r.qty,
      amount: (r) => r.amount,
      pct: (r) => r.amount,
    });
  }, [itemSort.sort, summary.itemsBreakdown]);

  const sortedAuditInvoices = useMemo(() => {
    return sortTableRows(filteredInvoices, invTableSort.sort, {
      refNo: (r) => r.refNo,
      date: (r) => r.date,
      supplier: (r) => r.supplierName,
      qty: (r) => calculateInvoiceTotals(r, settings?.commissionRounding).totalQty,
      gross: (r) => calculateInvoiceTotals(r, settings?.commissionRounding).grossTotal,
      commission: (r) => calculateInvoiceTotals(r, settings?.commissionRounding).appliedCommission,
      net: (r) => calculateInvoiceTotals(r, settings?.commissionRounding).netPayable,
      remaining: (r) => calculateInvoiceTotals(r, settings?.commissionRounding).remainingBalance,
      status: (r) => (r.isPosted ? 'مرحلة' : r.isPending ? 'معلقة' : 'مسودة'),
    });
  }, [filteredInvoices, invTableSort.sort, settings?.commissionRounding]);

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      {!extendedPrinting && (
        <div className="hidden print-only">
          <PrintableSuppliersReport
            invoices={filteredPrintInvoices}
            fromDate={fromDate || undefined}
            toDate={toDate || undefined}
            title="فواتير الموردين"
          />
        </div>
      )}

      <div className="no-print space-y-4">
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-base font-bold text-[var(--erp-brand-text)]">التقارير المالية والمطابقة</h1>
            <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
              ملخص مبيعات الوكالة، العمولات المحققة، حركة الأصناف، وأرصدة المزارعين والعملاء
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPrintOpen(true)}
              title="معاينة وطباعة كشف فواتير الموردين (F8 أو Ctrl+P)"
              className="flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة كشف فواتير الموردين</span>
              <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
                F8
              </kbd>
            </button>
            <button
              type="button"
              onClick={handleExportCSV}
              title="تصدير ملف CSV (Alt+E)"
              className="flex items-center gap-1.5 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تصدير تقرير الفواتير CSV</span>
              <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
                Alt+E
              </kbd>
            </button>
          </div>
        </div>

        {/* Multi-Select Currency & Group Filtering + Sorting (#23) */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[var(--erp-border)]">
          <MultiSelectFilter
            label="العملة"
            selectedValues={selectedCurrencies}
            onChange={setSelectedCurrencies}
            options={(currencies.length > 0
              ? currencies
              : [{ code: 'YER', name: 'ريال يمني', symbol: 'ر.ي' }]
            ).map((c) => ({ value: c.code, label: `${c.name} (${c.symbol})`, sublabel: c.code }))}
            placeholder="كل العملات"
            className="min-w-[180px]"
          />
          {supplierGroups.length > 0 && (
            <MultiSelectFilter
              label="مجموعات الموردين"
              selectedValues={selectedSupplierGroups}
              onChange={setSelectedSupplierGroups}
              options={supplierGroups.map((g) => ({ value: g.id, label: g.name, sublabel: g.code }))}
              placeholder="كل مجموعات الموردين"
              className="min-w-[200px]"
            />
          )}
          {customerGroups.length > 0 && (
            <MultiSelectFilter
              label="مجموعات العملاء"
              selectedValues={selectedCustomerGroups}
              onChange={setSelectedCustomerGroups}
              options={customerGroups.map((g) => ({ value: g.id, label: g.name, sublabel: g.code }))}
              placeholder="كل مجموعات العملاء"
              className="min-w-[200px]"
            />
          )}
          <div className="w-52">
            <AutocompleteSelect
              size="md"
              value={sortBy}
              onChange={(val) =>
                setSortBy(val as 'date_desc' | 'date_asc' | 'gross_desc' | 'supplier' | 'ref_desc')
              }
              options={[
                { value: 'date_desc', label: 'الترتيب: الأحدث أولاً' },
                { value: 'date_asc', label: 'الترتيب: الأقدم أولاً' },
                { value: 'gross_desc', label: 'الترتيب: الأعلى مبلغاً' },
                { value: 'supplier', label: 'الترتيب: اسم المورد' },
                { value: 'ref_desc', label: 'الترتيب: رقم المرجع' },
              ]}
              searchPlaceholder="اختر الترتيب..."
            />
          </div>
        </div>
      </div>

      {printOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4 no-print" dir="rtl">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] w-full max-w-6xl max-h-[92vh] flex flex-col shadow-2xl">
            <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-3 flex items-center justify-between gap-2">
              <span className="text-sm font-bold">معاينة طباعة — كشف فواتير الموردين</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  title="طباعة الآن (F8 أو Ctrl+P)"
                  className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة الآن</span>
                  <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
                    F8
                  </kbd>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintOpen(false)}
                  title="إغلاق (Esc)"
                  className="text-white/80 hover:text-white p-1 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="bg-[var(--erp-surface-2)] border-b border-[var(--erp-border)] px-4 py-2 flex flex-wrap items-center gap-2 text-xs">
              <label className="text-[var(--erp-text-muted)] font-semibold">من:</label>
              <input
                ref={fromDateInputRef}
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2 py-1 font-num text-xs focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
              <label className="text-[var(--erp-text-muted)] font-semibold">إلى:</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2 py-1 font-num text-xs focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
              {(fromDate || toDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setFromDate('');
                    setToDate('');
                  }}
                  className="px-2 py-1 border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] text-[var(--erp-text-muted)] hover:bg-[var(--erp-row-hover)] cursor-pointer"
                >
                  كل التواريخ
                </button>
              )}
            </div>
            <div className="overflow-auto flex-1 bg-[var(--erp-surface-3)] p-4">
              <div
                className="shadow-sm border border-slate-300 bg-white text-slate-900 min-w-[980px]"
                style={{ colorScheme: 'light' }}
              >
                <PrintableSuppliersReport
                  invoices={filteredPrintInvoices}
                  fromDate={fromDate || undefined}
                  toDate={toDate || undefined}
                  title="فواتير الموردين"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4">
          <span className="text-xs text-[var(--erp-text-soft)] block">إجمالي مبيعات الوكالة</span>
          <span className="text-xl font-num font-bold text-[var(--erp-brand-text)] mt-1 block">
            {formatNum(summary.totalGross)}
          </span>
          <span className="text-[11px] text-[var(--erp-text-soft)] font-num mt-0.5 block">
            نقدا {formatNum(summary.totalCash)} · آجل {formatNum(summary.totalCredit)}
          </span>
        </div>

        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4">
          <span className="text-xs text-[var(--erp-text-soft)] block">إجمالي عمولات الوكالة المعتمدة</span>
          <span className="text-xl font-num font-bold text-emerald-700 dark:text-emerald-400 mt-1 block">
            {formatNum(summary.totalCommission)}
          </span>
          <span className="text-[11px] text-[var(--erp-text-soft)] font-num mt-0.5 block">
            رسوم الآجل (مرحلة للدلالين): {formatNum(summary.totalFees)}
          </span>
        </div>

        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4">
          <span className="text-xs text-[var(--erp-text-soft)] block">إجمالي الكميات المسوقة</span>
          <span className="text-xl font-num font-bold text-[var(--erp-text)] mt-1 block">
            {formatNum(summary.totalQty)}
          </span>
          <span className="text-[11px] text-[var(--erp-text-soft)] mt-0.5 block">
            عبر {invoices.length} فواتير توريد
          </span>
        </div>

        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4">
          <span className="text-xs text-[var(--erp-text-soft)] block">مستحقات المزارعين المتبقية</span>
          <span className="text-xl font-num font-bold text-[var(--erp-brand-text)] mt-1 block">
            {formatNum(totalSupplierPayable)}
          </span>
          <span className="text-[11px] text-[var(--erp-text-soft)] mt-0.5 block">
            لـ {suppliers.length} موردين مسجلين
          </span>
        </div>

        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4">
          <span className="text-xs text-[var(--erp-text-soft)] block">ذمم العملاء (البيع الآجل)</span>
          <span className="text-xl font-num font-bold text-red-700 dark:text-red-400 mt-1 block">
            {formatNum(totalCustomerDebt)}
          </span>
          <span className="text-[11px] text-[var(--erp-text-soft)] mt-0.5 block">
            على {customers.length} عملاء
          </span>
        </div>

        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4">
          <span className="text-xs text-[var(--erp-text-soft)] block">صافي حسابات الدلالين</span>
          <span
            className={`text-xl font-num font-bold mt-1 block ${
              totalBrokerBalance > 0
                ? 'text-red-700 dark:text-red-400'
                : totalBrokerBalance < 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-[var(--erp-brand-text)]'
            }`}
          >
            {formatNum(totalBrokerBalance)}
          </span>
          <span className="text-[11px] text-[var(--erp-text-soft)] mt-0.5 block">
            نقدي عليه − خصم ومسحوب ورسوم له
          </span>
        </div>
      </div>

      {/* 2-Column Tables: Sales by Item + All Invoices Audit */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
          <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-3 py-2 text-xs font-bold">
            ملخص التسويق حسب الصنف
          </div>
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)]">
              <tr>
                <SortableTh sortKey="item" sort={itemSort.sort} onSort={itemSort.onSort} className="border-b border-[var(--erp-border)] px-3 py-2">الصنف</SortableTh>
                <SortableTh sortKey="qty" sort={itemSort.sort} onSort={itemSort.onSort} align="center" className="border-b border-[var(--erp-border)] px-3 py-2">الكمية</SortableTh>
                <SortableTh sortKey="amount" sort={itemSort.sort} onSort={itemSort.onSort} align="left" className="border-b border-[var(--erp-border)] px-3 py-2">إجمالي المبيعات</SortableTh>
                <SortableTh sortKey="pct" sort={itemSort.sort} onSort={itemSort.onSort} align="center" className="border-b border-[var(--erp-border)] px-3 py-2">النسبة</SortableTh>
              </tr>
            </thead>
            <tbody>
              {sortedItemsBreakdown.map((row) => {
                const pct =
                  summary.totalGross > 0
                    ? Math.round((row.amount / summary.totalGross) * 1000) / 10
                    : 0;
                return (
                  <tr key={row.item} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                    <td className="px-3 py-2.5 font-semibold text-[var(--erp-text)]">{row.item}</td>
                    <td className="px-3 py-2.5 text-center font-num">{formatNum(row.qty)}</td>
                    <td className="px-3 py-2.5 text-left font-num font-bold text-[var(--erp-brand-text)]">
                      {formatNum(row.amount)}
                    </td>
                    <td className="px-3 py-2.5 text-center font-num text-[var(--erp-text-muted)]">{pct}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="lg:col-span-8 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
          <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-3 py-2 text-xs font-bold">
            سجل مطابقة فواتير الموردين
          </div>
          <div className="overflow-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)]">
                <tr>
                  <SortableTh sortKey="refNo" sort={invTableSort.sort} onSort={invTableSort.onSort} className="border-b border-[var(--erp-border)] px-3 py-2">المرجع</SortableTh>
                  <SortableTh sortKey="date" sort={invTableSort.sort} onSort={invTableSort.onSort} className="border-b border-[var(--erp-border)] px-3 py-2">التاريخ</SortableTh>
                  <SortableTh sortKey="supplier" sort={invTableSort.sort} onSort={invTableSort.onSort} className="border-b border-[var(--erp-border)] px-3 py-2">المورد</SortableTh>
                  <SortableTh sortKey="qty" sort={invTableSort.sort} onSort={invTableSort.onSort} align="center" className="border-b border-[var(--erp-border)] px-2 py-2">العدد</SortableTh>
                  <SortableTh sortKey="gross" sort={invTableSort.sort} onSort={invTableSort.onSort} align="left" className="border-b border-[var(--erp-border)] px-3 py-2">الإجمالي</SortableTh>
                  <SortableTh sortKey="commission" sort={invTableSort.sort} onSort={invTableSort.onSort} align="left" className="border-b border-[var(--erp-border)] px-3 py-2">العمولة</SortableTh>
                  <SortableTh sortKey="net" sort={invTableSort.sort} onSort={invTableSort.onSort} align="left" className="border-b border-[var(--erp-border)] px-3 py-2">الصافي</SortableTh>
                  <SortableTh sortKey="remaining" sort={invTableSort.sort} onSort={invTableSort.onSort} align="left" className="border-b border-[var(--erp-border)] px-3 py-2">الباقي</SortableTh>
                  <SortableTh sortKey="status" sort={invTableSort.sort} onSort={invTableSort.onSort} align="center" className="border-b border-[var(--erp-border)] px-2 py-2">الحالة</SortableTh>
                </tr>
              </thead>
              <tbody>
                {sortedAuditInvoices.map((inv) => {
                  const t = calculateInvoiceTotals(inv, settings?.commissionRounding);
                  return (
                    <tr
                      key={inv.id}
                      onClick={() => onOpenInvoice(inv.id)}
                      className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-brand-soft)]/50 cursor-pointer"
                    >
                      <td className="px-3 py-2 font-num font-bold text-[var(--erp-brand-text)]">{inv.refNo}</td>
                      <td className="px-3 py-2 font-num">{formatDateSlash(inv.date)}</td>
                      <td className="px-3 py-2 font-medium">{inv.supplierName}</td>
                      <td className="px-2 py-2 text-center font-num text-red-700 dark:text-red-400">{formatNum(t.totalQty)}</td>
                      <td className="px-3 py-2 text-left font-num">{formatNum(t.grossTotal)}</td>
                      <td className="px-3 py-2 text-left font-num text-emerald-700 dark:text-emerald-400">
                        {formatNum(t.appliedCommission)}
                      </td>
                      <td className="px-3 py-2 text-left font-num font-bold">{formatNum(t.netPayable)}</td>
                      <td className="px-3 py-2 text-left font-num font-bold text-[var(--erp-brand-text)]">
                        {formatNum(t.remainingBalance)}
                      </td>
                      <td className="px-2 py-2 text-center">
                        {inv.isPosted ? (
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">مرحلة</span>
                        ) : inv.isPending ? (
                          <span className="text-red-600 dark:text-red-400 font-semibold">معلقة</span>
                        ) : (
                          <span className="text-[var(--erp-text-soft)]">مسودة</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      </div>

      {/* #11: All 7 New Reports Section */}
      <ExtendedReportsSection
        invoices={invoices}
        suppliers={suppliers}
        customers={customers}
        vouchers={vouchers}
        journalEntries={journalEntries}
        settlements={settlements}
        currencies={currencies}
        settings={settings}
        selectedCurrencies={selectedCurrencies}
        onOpenInvoice={onOpenInvoice}
        onActivePrintViewChange={setExtendedPrinting}
      />
    </div>
  );
};
