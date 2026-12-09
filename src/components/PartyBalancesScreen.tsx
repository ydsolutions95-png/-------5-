import React, { useMemo, useRef, useState } from 'react';
import { ArrowUpLeft, Download, Printer, Search, Truck, Users } from 'lucide-react';
import {
  ConsignmentInvoice,
  CreditCustomer,
  Currency,
  CustomerGroup,
  FarmerSettlement,
  FarmerSupplier,
  SupplierGroup,
  SystemSettings,
  Voucher,
} from '../types/accounting';
import { calculateInvoiceTotals, formatDateSlash, formatNum } from '../utils/format';
import { MultiSelectFilter } from './ui/MultiSelectFilter';
import { SortableTh, sortTableRows, useTableSort } from '../utils/tableSort';
import { ReportLetterhead } from './PrintableVoucher';
import { useShortcutAction } from '../utils/shortcuts';

interface PartyBalancesScreenProps {
  mode: 'customers' | 'suppliers';
  customers: CreditCustomer[];
  suppliers: FarmerSupplier[];
  invoices: ConsignmentInvoice[];
  vouchers: Voucher[];
  settlements?: FarmerSettlement[];
  currencies?: Currency[];
  customerGroups?: CustomerGroup[];
  supplierGroups?: SupplierGroup[];
  settings?: SystemSettings;
  onOpenPartyLedger: (
    partyType: 'customers' | 'suppliers',
    partyId: string,
    lastActivityDate?: string
  ) => void;
}

type SortKey = 'code' | 'name' | 'group' | 'activity' | 'debit' | 'credit' | 'balance' | 'lastDate';

interface PartyBalanceRow {
  id: string;
  code: string;
  name: string;
  subtitle: string;
  groupName: string;
  groupId: string;
  openingBalance: number;
  activityCount: number;
  debitTotal: number;
  creditTotal: number;
  balance: number;
  lastActivityDate: string;
}

export const PartyBalancesScreen: React.FC<PartyBalancesScreenProps> = ({
  mode,
  customers,
  suppliers,
  invoices,
  vouchers,
  settlements = [],
  currencies = [],
  customerGroups = [],
  supplierGroups = [],
  settings,
  onOpenPartyLedger,
}) => {
  const [search, setSearch] = useState('');
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [selectedCurrencies, setSelectedCurrencies] = useState<string[]>([]);
  const [hideZeroBalances, setHideZeroBalances] = useState(false);
  const { sort, onSort } = useTableSort<SortKey>('balance', 'desc');
  const searchInputRef = useRef<HTMLInputElement>(null);

  const isCustomers = mode === 'customers';

  const groupNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const g of customerGroups) m.set(g.id, g.name);
    for (const g of supplierGroups) m.set(g.id, g.name);
    return m;
  }, [customerGroups, supplierGroups]);

  const rows = useMemo<PartyBalanceRow[]>(() => {
    if (isCustomers) {
      return customers
        .filter((c) => !c.isDeleted)
        .map((cus) => {
          let purchases = 0;
          let fees = 0;
          let qty = 0;
          let lastDate = '';

          for (const inv of invoices) {
            if (inv.isDeleted || inv.lifecycleStatus === 'reversed' || inv.lifecycleStatus === 'cancelled') continue;
            const invRate = inv.exchangeRate ?? 1;
            for (const line of inv.creditSales) {
              if (line.customerId !== cus.id) continue;
              const cur = line.currencyCode || inv.currencyCode || 'YER';
              if (selectedCurrencies.length > 0 && !selectedCurrencies.includes(cur)) continue;
              const rate = line.exchangeRate ?? invRate;
              purchases += line.qty * line.price * rate;
              fees += line.fees * rate;
              qty += line.qty;
              const lDate = line.date || inv.date;
              if (!lastDate || lDate > lastDate) lastDate = lDate;
            }
          }

          let receipts = 0;
          for (const v of vouchers) {
            if (v.isDeleted || v.status === 'reversed' || v.status === 'cancelled') continue;
            if (v.type !== 'receipt' || v.partyId !== cus.id) continue;
            if (selectedCurrencies.length > 0 && !selectedCurrencies.includes(v.currencyCode || 'YER')) continue;
            receipts += v.amount * (v.exchangeRate ?? 1);
            if (!lastDate || v.date > lastDate) lastDate = v.date;
          }

          const opening =
            selectedCurrencies.length === 0 || selectedCurrencies.includes('YER') ? cus.openingBalance : 0;
          const totalDebit = purchases + fees;
          const balance = opening + totalDebit - receipts;

          return {
            id: cus.id,
            code: cus.code,
            name: cus.name,
            subtitle: cus.phone || 'عميل آجل',
            groupName: (cus.groupId && groupNameMap.get(cus.groupId)) || 'عام',
            groupId: cus.groupId || '',
            openingBalance: opening,
            activityCount: Math.round(qty * 100) / 100,
            debitTotal: totalDebit,
            creditTotal: receipts,
            balance,
            lastActivityDate: lastDate,
          };
        });
    }

    return suppliers
      .filter((s) => !s.isDeleted)
      .map((sup) => {
        let invoiceCount = 0;
        let netPayable = 0;
        let paidOnInvoices = 0;
        let lastDate = '';

        for (const inv of invoices) {
          if (inv.isDeleted || inv.lifecycleStatus === 'reversed' || inv.lifecycleStatus === 'cancelled') continue;
          if (inv.supplierId !== sup.id) continue;
          if (selectedCurrencies.length > 0 && !selectedCurrencies.includes(inv.currencyCode || 'YER')) continue;
          invoiceCount += 1;
          const rate = inv.exchangeRate ?? 1;
          const t = calculateInvoiceTotals(inv, settings?.commissionRounding);
          netPayable += t.netPayable * rate;
          paidOnInvoices += (inv.paid || 0) * rate;
          if (!lastDate || inv.date > lastDate) lastDate = inv.date;
        }

        let voucherPaid = 0;
        for (const v of vouchers) {
          if (v.isDeleted || v.status === 'reversed' || v.status === 'cancelled') continue;
          if (v.type !== 'payment' || v.partyId !== sup.id) continue;
          if (selectedCurrencies.length > 0 && !selectedCurrencies.includes(v.currencyCode || 'YER')) continue;
          voucherPaid += v.amount * (v.exchangeRate ?? 1);
          if (!lastDate || v.date > lastDate) lastDate = v.date;
        }

        for (const st of settlements) {
          if (st.isDeleted || st.status !== 'posted' || st.supplierId !== sup.id) continue;
          if (st.paymentMethod !== 'offset' && st.paidAmount > 0) {
            voucherPaid += st.paidAmount * (st.exchangeRate ?? 1);
          }
          if (!lastDate || st.date > lastDate) lastDate = st.date;
        }

        const opening =
          selectedCurrencies.length === 0 || selectedCurrencies.includes('YER') ? sup.openingBalance : 0;
        const totalPaid = paidOnInvoices + voucherPaid;
        const balance = opening + netPayable - totalPaid;

        return {
          id: sup.id,
          code: sup.code,
          name: sup.name,
          subtitle: sup.region || sup.phone || 'مورد / مزارع',
          groupName: (sup.groupId && groupNameMap.get(sup.groupId)) || 'عام',
          groupId: sup.groupId || '',
          openingBalance: opening,
          activityCount: invoiceCount,
          debitTotal: totalPaid,
          creditTotal: netPayable,
          balance,
          lastActivityDate: lastDate,
        };
      });
  }, [
    customers,
    groupNameMap,
    invoices,
    isCustomers,
    selectedCurrencies,
    settings?.commissionRounding,
    settlements,
    suppliers,
    vouchers,
  ]);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = rows.filter((r) => {
      if (hideZeroBalances && Math.abs(r.balance) < 0.01) return false;
      if (selectedGroups.length > 0 && !selectedGroups.includes(r.groupId)) return false;
      if (q && !r.name.toLowerCase().includes(q) && !r.code.toLowerCase().includes(q) && !r.subtitle.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    return sortTableRows<PartyBalanceRow, SortKey>(filtered, sort, {
      code: (r) => r.code,
      name: (r) => r.name,
      group: (r) => r.groupName,
      activity: (r) => r.activityCount,
      debit: (r) => r.debitTotal,
      credit: (r) => r.creditTotal,
      balance: (r) => r.balance,
      lastDate: (r) => r.lastActivityDate || '',
    });
  }, [hideZeroBalances, rows, search, selectedGroups, sort]);

  const totals = useMemo(() => {
    return filteredAndSorted.reduce(
      (acc, r) => ({
        opening: acc.opening + r.openingBalance,
        debit: acc.debit + r.debitTotal,
        credit: acc.credit + r.creditTotal,
        balance: acc.balance + r.balance,
      }),
      { opening: 0, debit: 0, credit: 0, balance: 0 }
    );
  }, [filteredAndSorted]);

  const handleExportCsv = () => {
    const headers = isCustomers
      ? ['الكود', 'اسم العميل', 'المجموعة', 'الرصيد الافتتاحي', 'إجمالي المسحوبات والرسوم', 'إجمالي المقبوضات', 'الرصيد المتبقي', 'آخر حركة']
      : ['الكود', 'اسم المورد', 'المجموعة', 'الرصيد الافتتاحي', 'صافي الفواتير المستحقة', 'إجمالي المدفوعات', 'الرصيد المستحق', 'آخر حركة'];
    const csvRows = filteredAndSorted.map((r) =>
      [
        r.code,
        r.name,
        r.groupName,
        r.openingBalance,
        isCustomers ? r.debitTotal : r.creditTotal,
        isCustomers ? r.creditTotal : r.debitTotal,
        r.balance,
        r.lastActivityDate || '',
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(',')
    );
    const csv = '\uFEFF' + [headers.join(','), ...csvRows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = isCustomers ? 'customer-balances.csv' : 'supplier-balances.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  useShortcutAction({
    search: () => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    },
    print: () => window.print(),
    exportCsv: handleExportCsv,
  });

  const groupOptions = (isCustomers ? customerGroups : supplierGroups).map((g) => ({
    value: g.id,
    label: g.name,
    sublabel: g.code,
  }));

  const currencyOptions = (
    currencies.length > 0 ? currencies : [{ code: 'YER', name: 'ريال يمني', symbol: 'ر.ي' }]
  ).map((c) => ({ value: c.code, label: `${c.name} (${c.symbol})`, sublabel: c.code }));

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      {/* A4 White Print View (#9) */}
      <div className="hidden print-only bg-white text-slate-900 p-4" dir="rtl">
        <ReportLetterhead />
        <div className="text-center mb-3">
          <h2 className="text-base font-bold text-slate-900">
            {isCustomers ? 'كشف أرصدة العملاء (الآجل)' : 'كشف أرصدة الموردين (المزارعين)'}
          </h2>
          <p className="text-[11px] text-slate-600 font-num">
            عدد الحسابات: {filteredAndSorted.length} · إجمالي الرصيد: {formatNum(totals.balance)}
          </p>
        </div>
        <table className="w-full text-[11px] border-collapse border border-slate-500">
          <thead className="bg-slate-200 text-slate-900 font-bold">
            <tr>
              <th className="border border-slate-400 px-2 py-1.5 text-right">الكود</th>
              <th className="border border-slate-400 px-2 py-1.5 text-right">
                {isCustomers ? 'اسم العميل' : 'اسم المورد'}
              </th>
              <th className="border border-slate-400 px-2 py-1.5 text-right">المجموعة</th>
              <th className="border border-slate-400 px-2 py-1.5 text-left">
                {isCustomers ? 'المسحوبات + الرسوم' : 'صافي المستحقات'}
              </th>
              <th className="border border-slate-400 px-2 py-1.5 text-left">
                {isCustomers ? 'المقبوضات' : 'المدفوعات'}
              </th>
              <th className="border border-slate-400 px-2 py-1.5 text-left">الرصيد الحالي</th>
              <th className="border border-slate-400 px-2 py-1.5 text-center">آخر حركة</th>
            </tr>
          </thead>
          <tbody>
            {filteredAndSorted.map((r) => (
              <tr key={r.id}>
                <td className="border border-slate-300 px-2 py-1 font-num">{r.code}</td>
                <td className="border border-slate-300 px-2 py-1 font-semibold">{r.name}</td>
                <td className="border border-slate-300 px-2 py-1">{r.groupName}</td>
                <td className="border border-slate-300 px-2 py-1 text-left font-num">
                  {formatNum(isCustomers ? r.debitTotal : r.creditTotal)}
                </td>
                <td className="border border-slate-300 px-2 py-1 text-left font-num">
                  {formatNum(isCustomers ? r.creditTotal : r.debitTotal)}
                </td>
                <td className="border border-slate-300 px-2 py-1 text-left font-num font-bold">
                  {formatNum(r.balance)}
                </td>
                <td className="border border-slate-300 px-2 py-1 text-center font-num">
                  {r.lastActivityDate ? formatDateSlash(r.lastActivityDate) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-slate-100 font-bold">
            <tr>
              <td colSpan={3} className="border border-slate-400 px-2 py-1.5 text-right">
                الإجمالي العام
              </td>
              <td className="border border-slate-400 px-2 py-1.5 text-left font-num">
                {formatNum(isCustomers ? totals.debit : totals.credit)}
              </td>
              <td className="border border-slate-400 px-2 py-1.5 text-left font-num">
                {formatNum(isCustomers ? totals.credit : totals.debit)}
              </td>
              <td className="border border-slate-400 px-2 py-1.5 text-left font-num">
                {formatNum(totals.balance)}
              </td>
              <td className="border border-slate-400 px-2 py-1.5" />
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Screen UI */}
      <div className="no-print space-y-4">
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-base font-bold text-[var(--erp-heading-text)] flex items-center gap-2">
                {isCustomers ? (
                  <Users className="w-5 h-5 text-red-600 dark:text-red-400" />
                ) : (
                  <Truck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                )}
                <span>{isCustomers ? 'شاشة أرصدة العملاء (الآجل)' : 'شاشة أرصدة الموردين (المزارعين)'}</span>
              </h1>
              <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
                انقر على أي صف أو زر «فتح الكشف» لفتح كشف الحساب التلقائي لآخر 10 أيام قبل آخر حركة مع رصيد ما قبل الفترة
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white px-3.5 py-2 text-xs font-semibold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة / PDF</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="flex items-center gap-1.5 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-3.5 py-2 text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تصدير CSV</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[var(--erp-border)]">
            <div className="relative">
              <Search className="w-4 h-4 text-[var(--erp-text-soft)] absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isCustomers ? 'بحث باسم العميل أو الكود...' : 'بحث باسم المورد أو المنطقة...'}
                className="h-9 border border-[var(--erp-border-strong)] pr-9 pl-3 text-xs bg-[var(--erp-input-bg)] w-64 focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
            </div>

            <MultiSelectFilter
              label="العملة"
              selectedValues={selectedCurrencies}
              onChange={setSelectedCurrencies}
              options={currencyOptions}
              placeholder="كل العملات"
              className="min-w-[175px]"
            />

            {groupOptions.length > 0 && (
              <MultiSelectFilter
                label="المجموعة"
                selectedValues={selectedGroups}
                onChange={setSelectedGroups}
                options={groupOptions}
                placeholder="كل المجموعات"
                className="min-w-[190px]"
              />
            )}

            <label className="flex items-center gap-2 px-3 py-1.5 border border-[var(--erp-border)] bg-[var(--erp-surface-2)] text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={hideZeroBalances}
                onChange={(e) => setHideZeroBalances(e.target.checked)}
                className="accent-[var(--erp-brand)]"
              />
              <span>إخفاء الأرصدة الصفرية</span>
            </label>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3.5">
            <span className="text-[var(--erp-text-soft)] block">عدد الحسابات المعروضة</span>
            <span className="text-lg font-num font-bold text-[var(--erp-brand-text)] mt-1 block">
              {filteredAndSorted.length}
            </span>
          </div>
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3.5">
            <span className="text-[var(--erp-text-soft)] block">
              {isCustomers ? 'إجمالي المسحوبات والرسوم' : 'إجمالي صافي الفواتير المستحقة'}
            </span>
            <span className="text-lg font-num font-bold text-[var(--erp-text)] mt-1 block">
              {formatNum(isCustomers ? totals.debit : totals.credit)}
            </span>
          </div>
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3.5">
            <span className="text-[var(--erp-text-soft)] block">
              {isCustomers ? 'إجمالي المقبوضات المحصلة' : 'إجمالي المبالغ المدفوعة'}
            </span>
            <span className="text-lg font-num font-bold text-emerald-700 dark:text-emerald-400 mt-1 block">
              {formatNum(isCustomers ? totals.credit : totals.debit)}
            </span>
          </div>
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3.5">
            <span className="text-[var(--erp-text-soft)] block">
              {isCustomers ? 'صافي الذمم المتبقية على العملاء' : 'صافي المستحقات المتبقية للموردين'}
            </span>
            <span
              className={`text-lg font-num font-bold mt-1 block ${
                isCustomers ? 'text-red-700 dark:text-red-400' : 'text-[var(--erp-brand-text)]'
              }`}
            >
              {formatNum(totals.balance)}
            </span>
          </div>
        </div>

        {/* Sortable Table */}
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
              <tr>
                <SortableTh sortKey="code" sort={sort} onSort={onSort} className="px-3 py-2.5">
                  الكود
                </SortableTh>
                <SortableTh sortKey="name" sort={sort} onSort={onSort} className="px-3 py-2.5">
                  {isCustomers ? 'اسم العميل' : 'اسم المورد'}
                </SortableTh>
                <SortableTh sortKey="group" sort={sort} onSort={onSort} className="px-3 py-2.5">
                  المجموعة
                </SortableTh>
                <SortableTh sortKey="activity" sort={sort} onSort={onSort} align="center" className="px-2 py-2.5">
                  {isCustomers ? 'الكمية' : 'الفواتير'}
                </SortableTh>
                <SortableTh
                  sortKey={isCustomers ? 'debit' : 'credit'}
                  sort={sort}
                  onSort={onSort}
                  align="left"
                  className="px-3 py-2.5"
                >
                  {isCustomers ? 'المسحوبات + الرسوم' : 'صافي المستحقات'}
                </SortableTh>
                <SortableTh
                  sortKey={isCustomers ? 'credit' : 'debit'}
                  sort={sort}
                  onSort={onSort}
                  align="left"
                  className="px-3 py-2.5"
                >
                  {isCustomers ? 'المقبوض' : 'المدفوع'}
                </SortableTh>
                <SortableTh sortKey="balance" sort={sort} onSort={onSort} align="left" className="px-3 py-2.5">
                  الرصيد الحالي
                </SortableTh>
                <SortableTh sortKey="lastDate" sort={sort} onSort={onSort} align="center" className="px-3 py-2.5">
                  آخر حركة
                </SortableTh>
                <th className="px-3 py-2.5 text-center">الكشف التفصيلي</th>
              </tr>
            </thead>
            <tbody>
              {filteredAndSorted.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => onOpenPartyLedger(mode, row.id, row.lastActivityDate || undefined)}
                  className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-brand-soft)]/60 cursor-pointer transition-colors"
                >
                  <td className="px-3 py-2.5 font-num font-bold text-[var(--erp-brand-text)]">{row.code}</td>
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-[var(--erp-text)]">{row.name}</div>
                    <div className="text-[11px] text-[var(--erp-text-soft)]">{row.subtitle}</div>
                  </td>
                  <td className="px-3 py-2.5 text-[var(--erp-text-muted)]">{row.groupName}</td>
                  <td className="px-2 py-2.5 text-center font-num">{formatNum(row.activityCount)}</td>
                  <td className="px-3 py-2.5 text-left font-num">
                    {formatNum(isCustomers ? row.debitTotal : row.creditTotal)}
                  </td>
                  <td className="px-3 py-2.5 text-left font-num text-emerald-700 dark:text-emerald-400">
                    {formatNum(isCustomers ? row.creditTotal : row.debitTotal)}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-left font-num font-bold ${
                      isCustomers ? 'text-red-700 dark:text-red-400' : 'text-[var(--erp-brand-text)]'
                    }`}
                  >
                    {formatNum(row.balance)}
                  </td>
                  <td className="px-3 py-2.5 text-center font-num text-[var(--erp-text-muted)]">
                    {row.lastActivityDate ? formatDateSlash(row.lastActivityDate) : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenPartyLedger(mode, row.id, row.lastActivityDate || undefined);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] font-semibold cursor-pointer"
                    >
                      <span>فتح الكشف</span>
                      <ArrowUpLeft className="w-3 h-3" />
                    </button>
                  </td>
                </tr>
              ))}
              {filteredAndSorted.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-[var(--erp-text-soft)]">
                    لا توجد حسابات مطابقة لمعايير البحث والتصفية الحالية
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
