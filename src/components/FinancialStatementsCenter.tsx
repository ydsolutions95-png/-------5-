import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Printer,
  Scale,
  TrendingUp,
} from 'lucide-react';
import {
  BrokerEmployee,
  Cashbox,
  CashboxTransfer,
  ChartAccount,
  ConsignmentInvoice,
  CreditCustomer,
  Currency,
  FarmerSettlement,
  FarmerSupplier,
  JournalEntry,
  SystemSettings,
  Voucher,
} from '../types/accounting';
import {
  calculateCashboxBalances,
  calculateCustomerBalance,
  calculateSupplierBalance,
  computeFinancialStatements,
  formatDateSlash,
  formatNum,
} from '../utils/format';
import { AutocompleteSelect } from './ui/AutocompleteSelect';
import { MultiSelectFilter } from './ui/MultiSelectFilter';
import { SortableTh, sortTableRows, useTableSort } from '../utils/tableSort';

interface FinancialStatementsCenterProps {
  accounts: ChartAccount[];
  invoices: ConsignmentInvoice[];
  vouchers: Voucher[];
  suppliers: FarmerSupplier[];
  customers: CreditCustomer[];
  brokers: BrokerEmployee[];
  cashboxes: Cashbox[];
  journalEntries: JournalEntry[];
  transfers: CashboxTransfer[];
  settlements: FarmerSettlement[];
  currencies?: Currency[];
  settings?: SystemSettings;
  agencyName: string;
}

type StatementTab = 'trial' | 'gl' | 'income' | 'balance' | 'cashflow_aging';

export const FinancialStatementsCenter: React.FC<FinancialStatementsCenterProps> = ({
  accounts,
  invoices,
  vouchers,
  suppliers,
  customers,
  brokers,
  cashboxes,
  journalEntries,
  transfers,
  settlements,
  currencies = [],
  settings,
  agencyName,
}) => {
  const [subTab, setSubTab] = useState<StatementTab>('trial');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedGlAccountId, setSelectedGlAccountId] = useState<string>(accounts[3]?.id ?? 'coa-110101');
  const [selectedCurrencies, setSelectedCurrencies] = useState<string[]>([]);
  const [selectedAccountGroups, setSelectedAccountGroups] = useState<string[]>([]);
  const [trialSortBy, setTrialSortBy] = useState<'code' | 'name' | 'debit_desc' | 'credit_desc'>('code');
  const trialColSort = useTableSort<'code' | 'name' | 'category' | 'openDr' | 'openCr' | 'perDr' | 'perCr' | 'closeDr' | 'closeCr'>(null, 'asc');
  const glColSort = useTableSort<'date' | 'ref' | 'desc' | 'debit' | 'credit' | 'running'>(null, 'asc');

  const filteredJournalEntries = useMemo(() => {
    if (selectedCurrencies.length === 0) return journalEntries;
    return journalEntries.filter((je) => selectedCurrencies.includes(je.currencyCode || 'YER'));
  }, [journalEntries, selectedCurrencies]);

  const filteredInvoices = useMemo(() => {
    if (selectedCurrencies.length === 0) return invoices;
    return invoices.filter((i) => selectedCurrencies.includes(i.currencyCode || 'YER'));
  }, [invoices, selectedCurrencies]);

  const filteredVouchers = useMemo(() => {
    if (selectedCurrencies.length === 0) return vouchers;
    return vouchers.filter((v) => selectedCurrencies.includes(v.currencyCode || 'YER'));
  }, [vouchers, selectedCurrencies]);

  const bundle = useMemo(
    () =>
      computeFinancialStatements({
        accounts,
        invoices: filteredInvoices,
        vouchers: filteredVouchers,
        suppliers,
        customers,
        brokers,
        cashboxes,
        journalEntries: filteredJournalEntries,
        transfers,
        settlements,
        settings,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      }),
    [
      accounts,
      brokers,
      cashboxes,
      customers,
      fromDate,
      filteredInvoices,
      filteredJournalEntries,
      settlements,
      settings,
      suppliers,
      toDate,
      transfers,
      filteredVouchers,
    ]
  );

  const visibleTrialRows = useMemo(() => {
    let rows = bundle.trialBalance;
    if (selectedAccountGroups.length > 0) {
      const accountMap = new Map(accounts.map((a) => [a.id, a]));
      rows = rows.filter((r) => {
        const acc = accountMap.get(r.accountId);
        return (
          selectedAccountGroups.includes(r.category) ||
          (acc?.parentId ? selectedAccountGroups.includes(acc.parentId) : false)
        );
      });
    }
    const copy = [...rows];
    if (!trialColSort.sort.key) {
      copy.sort((a, b) => {
        if (trialSortBy === 'name') return a.name.localeCompare(b.name, 'ar');
        if (trialSortBy === 'debit_desc') return b.closingDebit - a.closingDebit;
        if (trialSortBy === 'credit_desc') return b.closingCredit - a.closingCredit;
        return a.code.localeCompare(b.code, 'en', { numeric: true });
      });
      return copy;
    }
    return sortTableRows(copy, trialColSort.sort, {
      code: (r) => r.code,
      name: (r) => r.name,
      category: (r) => r.category,
      openDr: (r) => r.openingDebit,
      openCr: (r) => r.openingCredit,
      perDr: (r) => r.periodDebit,
      perCr: (r) => r.periodCredit,
      closeDr: (r) => r.closingDebit,
      closeCr: (r) => r.closingCredit,
    });
  }, [bundle.trialBalance, selectedAccountGroups, accounts, trialSortBy, trialColSort.sort]);

  // General Ledger lines for selected account
  const glLines = useMemo(() => {
    const targetAcc = accounts.find((a) => a.id === selectedGlAccountId);
    if (!targetAcc) return { opening: 0, rows: [] as Array<{ id: string; date: string; ref: string; desc: string; debit: number; credit: number; running: number }> };
    let running = targetAcc.openingBalance;
    const rows: Array<{ id: string; date: string; ref: string; desc: string; debit: number; credit: number; running: number }> = [];

    const matchingEntries = filteredJournalEntries
      .filter((je) => !je.isDeleted && je.isPosted)
      .filter((je) => (!fromDate || je.date >= fromDate) && (!toDate || je.date <= toDate))
      .sort((a, b) => a.date.localeCompare(b.date) || a.entryNo - b.entryNo);

    for (const je of matchingEntries) {
      const jeRate = je.exchangeRate || 1;
      for (const line of je.lines) {
        if (line.accountId !== targetAcc.id && line.accountCode !== targetAcc.code) continue;
        const lineCur = line.currencyCode || je.currencyCode || 'YER';
        if (selectedCurrencies.length > 0 && !selectedCurrencies.includes(lineCur)) continue;
        const lRate = line.exchangeRate ?? jeRate;
        const dr = (line.debit || 0) * lRate;
        const cr = (line.credit || 0) * lRate;
        running += targetAcc.nature === 'مدين' ? dr - cr : cr - dr;
        rows.push({
          id: line.id,
          date: je.date,
          ref: je.reference || `#${je.entryNo}`,
          desc: line.description || je.description,
          debit: dr,
          credit: cr,
          running,
        });
      }
    }
    const sortedRows = sortTableRows(rows, glColSort.sort, {
      date: (r) => r.date,
      ref: (r) => r.ref,
      desc: (r) => r.desc,
      debit: (r) => r.debit,
      credit: (r) => r.credit,
      running: (r) => r.running,
    });
    return { opening: targetAcc.openingBalance, rows: sortedRows };
  }, [accounts, fromDate, filteredJournalEntries, glColSort.sort, selectedGlAccountId, selectedCurrencies, toDate]);

  // Aging analysis
  const agingSummary = useMemo(() => {
    const refDate = toDate || '2026-06-28';
    const supAging = suppliers
      .filter((s) => !s.isDeleted)
      .map((s) => {
        const bal = calculateSupplierBalance(s, filteredInvoices, filteredVouchers, settlements).balance;
        return { name: s.name, code: s.code, balance: bal };
      })
      .filter((x) => Math.abs(x.balance) > 0.01);

    const cusAging = customers
      .filter((c) => !c.isDeleted)
      .map((c) => {
        const bal = calculateCustomerBalance(c, filteredInvoices, filteredVouchers).balance;
        const latestDate =
          filteredInvoices
            .filter((i) => !i.isDeleted && i.creditSales.some((l) => l.customerId === c.id))
            .map((i) => i.date)
            .sort()
            .pop() || refDate;
        const days = Math.max(
          0,
          Math.floor((new Date(refDate).getTime() - new Date(latestDate).getTime()) / 86400000)
        );
        return { name: c.name, code: c.code, balance: bal, days };
      })
      .filter((x) => Math.abs(x.balance) > 0.01);

    const cashboxList = calculateCashboxBalances(
      cashboxes,
      filteredVouchers,
      transfers,
      settlements,
      filteredJournalEntries,
      filteredInvoices
    );
    return { supAging, cusAging, cashboxList };
  }, [cashboxes, customers, filteredInvoices, filteredJournalEntries, settlements, suppliers, toDate, transfers, filteredVouchers]);

  const exportCurrentCsv = () => {
    const rows: (string | number)[][] = [];
    let headers: string[] = [];
    let filename = 'financial_statement.csv';

    if (subTab === 'trial') {
      headers = ['الكود', 'اسم الحساب', 'التصنيف', 'افتتاحي مدين', 'افتتاحي دائن', 'حركة مدين', 'حركة دائن', 'ختامي مدين', 'ختامي دائن'];
      bundle.trialBalance.forEach((r) =>
        rows.push([r.code, r.name, r.category, r.openingDebit, r.openingCredit, r.periodDebit, r.periodCredit, r.closingDebit, r.closingCredit])
      );
      filename = 'trial_balance.csv';
    } else if (subTab === 'income') {
      headers = ['البند', 'الكود', 'اسم الحساب', 'المبلغ'];
      bundle.incomeStatement.revenues.forEach((r) => rows.push(['إيرادات', r.code, r.name, r.netBalance]));
      bundle.incomeStatement.expenses.forEach((r) => rows.push(['مصروفات', r.code, r.name, r.netBalance]));
      rows.push(['صافي الربح / الخسارة', '', '', bundle.incomeStatement.netProfit]);
      filename = 'income_statement.csv';
    } else if (subTab === 'cashflow_aging') {
      headers = ['الفئة', 'البيان', 'المبلغ'];
      rows.push(['التدفقات النقدية', 'مقبوضات العملاء والبيع النقدي', bundle.cashFlowStatement.operatingInflows]);
      rows.push(['التدفقات النقدية', 'مدفوعات الموردين والمصاريف والسندات', -bundle.cashFlowStatement.operatingOutflows]);
      rows.push(['التدفقات النقدية', 'صافي التدفق التشغيلي', bundle.cashFlowStatement.netCashFromOperating]);
      rows.push(['التدفقات النقدية', 'صافي التدفق الاستثماري', bundle.cashFlowStatement.netCashFromInvesting]);
      rows.push(['التدفقات النقدية', 'صافي التدفق التمويلي', bundle.cashFlowStatement.netCashFromFinancing]);
      rows.push(['التدفقات النقدية', 'رصيد النقدية الافتتاحي', bundle.cashFlowStatement.openingCashBalance]);
      rows.push(['التدفقات النقدية', 'صافي التغير في النقدية', bundle.cashFlowStatement.netCashChange]);
      rows.push(['التدفقات النقدية', 'رصيد النقدية الختامي', bundle.cashFlowStatement.endingCashBalance]);
      filename = 'cash_flow_statement.csv';
    } else {
      headers = ['القسم', 'الكود', 'الحساب', 'الرصيد'];
      bundle.balanceSheet.assets.forEach((r) => rows.push(['أصول', r.code, r.name, r.netBalance]));
      bundle.balanceSheet.liabilities.forEach((r) => rows.push(['التزامات', r.code, r.name, r.netBalance]));
      bundle.balanceSheet.equity.forEach((r) => rows.push(['حقوق ملكية', r.code, r.name, r.netBalance]));
      filename = 'balance_sheet.csv';
    }

    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      <div className="no-print bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-base font-bold text-[var(--erp-brand-text)] flex items-center gap-2">
              <Scale className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <span>مركز التقارير والقوائم المالية الختامية</span>
            </h1>
            <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
              ميزان المراجعة، الأستاذ العام، قائمة الدخل، الميزانية العمومية، التدفقات النقدية وأعمار الديون — مربوطة مباشرة بالقيود المرحلة
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-1.5">
              <label className="text-[var(--erp-text-muted)] font-semibold">من:</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2 py-1.5 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
              <label className="text-[var(--erp-text-muted)] font-semibold">إلى:</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2 py-1.5 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
            </div>
            <button
              type="button"
              onClick={exportCurrentCsv}
              className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تصدير CSV / Excel</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-1.5 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-3 py-1.5 font-semibold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة / PDF</span>
            </button>
          </div>
        </div>

        {/* Multi-Select Currency & Account Group Filter + Sorting (#23) */}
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
          <MultiSelectFilter
            label="تصنيف / مجموعة الحسابات"
            selectedValues={selectedAccountGroups}
            onChange={setSelectedAccountGroups}
            options={[
              ...(['أصول', 'التزامات', 'حقوق ملكية', 'إيرادات', 'مصروفات'] as const).map((cat) => ({
                value: cat,
                label: `تصنيف: ${cat}`,
              })),
              ...accounts
                .filter((a) => a.isGroup)
                .map((g) => ({ value: g.id, label: g.name, sublabel: g.code })),
            ]}
            placeholder="كل المجموعات"
            className="min-w-[220px]"
          />
          {subTab === 'trial' && (
            <div className="w-52">
              <AutocompleteSelect
                size="md"
                value={trialSortBy}
                onChange={(val) =>
                  setTrialSortBy(val as 'code' | 'name' | 'debit_desc' | 'credit_desc')
                }
                options={[
                  { value: 'code', label: 'الترتيب: كود الحساب' },
                  { value: 'name', label: 'الترتيب: اسم الحساب' },
                  { value: 'debit_desc', label: 'الترتيب: الأعلى مديناً' },
                  { value: 'credit_desc', label: 'الترتيب: الأعلى دائناً' },
                ]}
                searchPlaceholder="ترتيب الميزان..."
              />
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="no-print flex flex-wrap gap-1 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-1.5 text-xs">
        {(
          [
            ['trial', 'ميزان المراجعة'],
            ['gl', 'الأستاذ العام للحسابات'],
            ['income', 'قائمة الدخل (الأرباح والخسائر)'],
            ['balance', 'الميزانية العمومية'],
            ['cashflow_aging', 'التدفقات النقدية وأعمار الديون'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`px-4 py-2 font-semibold cursor-pointer transition-colors ${
              subTab === id
                ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                : 'text-[var(--erp-text-muted)] hover:bg-[var(--erp-surface-2)] hover:text-[var(--erp-text)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Print Header */}
      <div className="hidden print-only text-center border-b-2 border-[#0F294A] pb-3 mb-4">
        <h2 className="text-lg font-bold text-[#0F294A]">{agencyName}</h2>
        <p className="text-xs text-slate-600">التقرير المالي المعتمد — {fromDate || 'من البداية'} إلى {toDate || 'تاريخه'}</p>
      </div>

      {/* 1. Trial Balance */}
      {subTab === 'trial' && (
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
          <div className="bg-[var(--erp-surface-2)] border-b border-[var(--erp-border-strong)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[var(--erp-brand-text)]">ميزان المراجعة التفصيلي بالأرصدة والحركات</span>
            <span
              className={`flex items-center gap-1.5 px-2.5 py-1 font-bold ${
                bundle.isBalanced
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700/80'
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-700/80'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {bundle.isBalanced
                  ? 'حركات الميزان متوازنة 100% (المدين = الدائن)'
                  : `فرق حركة: ${formatNum(bundle.totalPeriodDebit - bundle.totalPeriodCredit)}`}
              </span>
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
                <tr>
                  <SortableTh sortKey="code" sort={trialColSort.sort} onSort={trialColSort.onSort} className="px-3 py-2">الكود</SortableTh>
                  <SortableTh sortKey="name" sort={trialColSort.sort} onSort={trialColSort.onSort} className="px-3 py-2">اسم الحساب</SortableTh>
                  <SortableTh sortKey="category" sort={trialColSort.sort} onSort={trialColSort.onSort} align="center" className="px-3 py-2">التصنيف</SortableTh>
                  <SortableTh sortKey="openDr" sort={trialColSort.sort} onSort={trialColSort.onSort} align="left" className="px-3 py-2">افتتاحي مدين</SortableTh>
                  <SortableTh sortKey="openCr" sort={trialColSort.sort} onSort={trialColSort.onSort} align="left" className="px-3 py-2">افتتاحي دائن</SortableTh>
                  <SortableTh sortKey="perDr" sort={trialColSort.sort} onSort={trialColSort.onSort} align="left" className="px-3 py-2">حركة مدين</SortableTh>
                  <SortableTh sortKey="perCr" sort={trialColSort.sort} onSort={trialColSort.onSort} align="left" className="px-3 py-2">حركة دائن</SortableTh>
                  <SortableTh sortKey="closeDr" sort={trialColSort.sort} onSort={trialColSort.onSort} align="left" className="px-3 py-2">ختامي مدين</SortableTh>
                  <SortableTh sortKey="closeCr" sort={trialColSort.sort} onSort={trialColSort.onSort} align="left" className="px-3 py-2">ختامي دائن</SortableTh>
                </tr>
              </thead>
              <tbody>
                {visibleTrialRows.map((row) => (
                  <tr key={row.accountId} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                    <td className="px-3 py-2 font-num font-bold text-[var(--erp-brand-text)]">{row.code}</td>
                    <td className="px-3 py-2 font-medium">{row.name}</td>
                    <td className="px-3 py-2 text-center text-[var(--erp-text-soft)]">{row.category}</td>
                    <td className="px-3 py-2 text-left font-num">{formatNum(row.openingDebit)}</td>
                    <td className="px-3 py-2 text-left font-num">{formatNum(row.openingCredit)}</td>
                    <td className="px-3 py-2 text-left font-num text-emerald-700 dark:text-emerald-400">{formatNum(row.periodDebit)}</td>
                    <td className="px-3 py-2 text-left font-num text-red-700 dark:text-red-400">{formatNum(row.periodCredit)}</td>
                    <td className="px-3 py-2 text-left font-num font-bold">{formatNum(row.closingDebit)}</td>
                    <td className="px-3 py-2 text-left font-num font-bold">{formatNum(row.closingCredit)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-[var(--erp-table-head)] font-bold border-t-2 border-[var(--erp-brand-border)]">
                <tr>
                  <td colSpan={3} className="px-3 py-2.5 text-right text-[var(--erp-brand-text)]">الإجمالي العام لميزان المراجعة</td>
                  <td className="px-3 py-2.5 text-left font-num">{formatNum(bundle.totalOpeningDebit)}</td>
                  <td className="px-3 py-2.5 text-left font-num">{formatNum(bundle.totalOpeningCredit)}</td>
                  <td className="px-3 py-2.5 text-left font-num text-emerald-800 dark:text-emerald-400">{formatNum(bundle.totalPeriodDebit)}</td>
                  <td className="px-3 py-2.5 text-left font-num text-red-800 dark:text-red-400">{formatNum(bundle.totalPeriodCredit)}</td>
                  <td className="px-3 py-2.5 text-left font-num text-[var(--erp-brand-text)]">{formatNum(bundle.totalClosingDebit)}</td>
                  <td className="px-3 py-2.5 text-left font-num text-[var(--erp-brand-text)]">{formatNum(bundle.totalClosingCredit)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* 2. General Ledger */}
      {subTab === 'gl' && (
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)]">
          <div className="p-3 bg-[var(--erp-surface-2)] border-b border-[var(--erp-border-strong)] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 min-w-[290px]">
              <label className="font-bold text-[var(--erp-brand-text)] whitespace-nowrap">الحساب:</label>
              <div className="flex-1 min-w-[240px]">
                <AutocompleteSelect
                  size="sm"
                  value={selectedGlAccountId}
                  onChange={setSelectedGlAccountId}
                  options={accounts.map((a) => ({
                    value: a.id,
                    label: `${a.code} — ${a.name}`,
                    sublabel: a.category,
                    keywords: `${a.code} ${a.name}`,
                  }))}
                  searchPlaceholder="ابحث بالكود أو اسم الحساب..."
                  buttonClassName="font-semibold"
                />
              </div>
            </div>
            <div>
              <span>الرصيد الافتتاحي للحساب: </span>
              <strong className="font-num text-[var(--erp-brand-text)]">{formatNum(glLines.opening)} ر.ي</strong>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
                <tr>
                  <SortableTh sortKey="date" sort={glColSort.sort} onSort={glColSort.onSort} align="center" className="px-3 py-2">التاريخ</SortableTh>
                  <SortableTh sortKey="ref" sort={glColSort.sort} onSort={glColSort.onSort} className="px-3 py-2">المرجع</SortableTh>
                  <SortableTh sortKey="desc" sort={glColSort.sort} onSort={glColSort.onSort} className="px-3 py-2">البيان</SortableTh>
                  <SortableTh sortKey="debit" sort={glColSort.sort} onSort={glColSort.onSort} align="left" className="px-3 py-2">مدين</SortableTh>
                  <SortableTh sortKey="credit" sort={glColSort.sort} onSort={glColSort.onSort} align="left" className="px-3 py-2">دائن</SortableTh>
                  <SortableTh sortKey="running" sort={glColSort.sort} onSort={glColSort.onSort} align="left" className="px-3 py-2">الرصيد التراكمي</SortableTh>
                </tr>
              </thead>
              <tbody>
                {glLines.rows.map((r) => (
                  <tr key={r.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                    <td className="px-3 py-2 text-center font-num">{formatDateSlash(r.date)}</td>
                    <td className="px-3 py-2 font-num font-bold text-[var(--erp-brand-text)]">{r.ref}</td>
                    <td className="px-3 py-2">{r.desc}</td>
                    <td className="px-3 py-2 text-left font-num text-emerald-700 dark:text-emerald-400">{r.debit > 0 ? formatNum(r.debit) : '—'}</td>
                    <td className="px-3 py-2 text-left font-num text-red-700 dark:text-red-400">{r.credit > 0 ? formatNum(r.credit) : '—'}</td>
                    <td className="px-3 py-2 text-left font-num font-bold text-[var(--erp-brand-text)]">{formatNum(r.running)}</td>
                  </tr>
                ))}
                {glLines.rows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[var(--erp-text-soft)]">
                      لا توجد قيود يومية مرحلة مسجلة على هذا الحساب في الفترة المختارة
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. Income Statement */}
      {subTab === 'income' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)]">
            <div className="bg-emerald-700 dark:bg-emerald-800 text-white px-4 py-2.5 text-xs font-bold flex items-center justify-between">
              <span>الإيرادات (عمولات الوكالة والرسوم)</span>
              <TrendingUp className="w-4 h-4" />
            </div>
            <table className="w-full text-xs border-collapse">
              <tbody>
                {bundle.incomeStatement.revenues.map((r) => (
                  <tr key={r.accountId} className="border-b border-[var(--erp-border)]">
                    <td className="px-3 py-2 font-num text-[var(--erp-text-soft)]">{r.code}</td>
                    <td className="px-3 py-2 font-medium">{r.name}</td>
                    <td className="px-3 py-2 text-left font-num font-bold text-emerald-700 dark:text-emerald-400">{formatNum(r.netBalance)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-emerald-50 dark:bg-emerald-950/40 font-bold border-t border-emerald-300 dark:border-emerald-700/80">
                <tr>
                  <td colSpan={2} className="px-3 py-2.5">إجمالي الإيرادات</td>
                  <td className="px-3 py-2.5 text-left font-num text-emerald-800 dark:text-emerald-300">{formatNum(bundle.incomeStatement.totalRevenues)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] flex flex-col justify-between">
            <div>
              <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2.5 text-xs font-bold">
                المصروفات العمومية والتشغيلية
              </div>
              <table className="w-full text-xs border-collapse">
                <tbody>
                  {bundle.incomeStatement.expenses.map((r) => (
                    <tr key={r.accountId} className="border-b border-[var(--erp-border)]">
                      <td className="px-3 py-2 font-num text-[var(--erp-text-soft)]">{r.code}</td>
                      <td className="px-3 py-2 font-medium">{r.name}</td>
                      <td className="px-3 py-2 text-left font-num font-bold text-red-700 dark:text-red-400">{formatNum(r.netBalance)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-[var(--erp-table-head)] font-bold border-t border-[var(--erp-border-strong)]">
                  <tr>
                    <td colSpan={2} className="px-3 py-2.5">إجمالي المصروفات</td>
                    <td className="px-3 py-2.5 text-left font-num text-red-800 dark:text-red-400">{formatNum(bundle.incomeStatement.totalExpenses)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="p-4 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] flex items-center justify-between">
              <span className="text-sm font-bold">صافي ربح / خسارة الفترة</span>
              <span className="text-xl font-bold font-num text-emerald-300">
                {formatNum(bundle.incomeStatement.netProfit)} ر.ي
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 4. Balance Sheet */}
      {subTab === 'balance' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)]">
            <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2.5 text-xs font-bold">الأصول (Assets)</div>
            <table className="w-full text-xs border-collapse">
              <tbody>
                {bundle.balanceSheet.assets.map((r) => (
                  <tr key={r.accountId} className="border-b border-[var(--erp-border)]">
                    <td className="px-3 py-2 font-num text-[var(--erp-text-soft)]">{r.code}</td>
                    <td className="px-3 py-2">{r.name}</td>
                    <td className="px-3 py-2 text-left font-num font-bold">{formatNum(r.netBalance)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-[var(--erp-table-head)] font-bold border-t-2 border-[var(--erp-brand-border)]">
                <tr>
                  <td colSpan={2} className="px-3 py-2.5">إجمالي الأصول</td>
                  <td className="px-3 py-2.5 text-left font-num text-[var(--erp-brand-text)]">{formatNum(bundle.balanceSheet.totalAssets)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)]">
            <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2.5 text-xs font-bold">الالتزامات وحقوق الملكية</div>
            <table className="w-full text-xs border-collapse">
              <tbody>
                {bundle.balanceSheet.liabilities.map((r) => (
                  <tr key={r.accountId} className="border-b border-[var(--erp-border)]">
                    <td className="px-3 py-2 font-num text-[var(--erp-text-soft)]">{r.code}</td>
                    <td className="px-3 py-2">{r.name}</td>
                    <td className="px-3 py-2 text-left font-num font-bold">{formatNum(r.netBalance)}</td>
                  </tr>
                ))}
                {bundle.balanceSheet.equity.map((r) => (
                  <tr key={r.accountId} className="border-b border-[var(--erp-border)] bg-[var(--erp-surface-2)]/70">
                    <td className="px-3 py-2 font-num text-[var(--erp-text-soft)]">{r.code}</td>
                    <td className="px-3 py-2">{r.name}</td>
                    <td className="px-3 py-2 text-left font-num font-bold">{formatNum(r.netBalance)}</td>
                  </tr>
                ))}
                <tr className="border-b border-[var(--erp-border)] bg-emerald-50 dark:bg-emerald-950/40">
                  <td className="px-3 py-2 font-num text-emerald-700 dark:text-emerald-400">3999</td>
                  <td className="px-3 py-2 font-bold text-emerald-900 dark:text-emerald-200">صافي ربح الفترة المرحل</td>
                  <td className="px-3 py-2 text-left font-num font-bold text-emerald-800 dark:text-emerald-300">
                    {formatNum(bundle.incomeStatement.netProfit)}
                  </td>
                </tr>
              </tbody>
              <tfoot className="bg-[var(--erp-table-head)] font-bold border-t-2 border-[var(--erp-brand-border)]">
                <tr>
                  <td colSpan={2} className="px-3 py-2.5">إجمالي الالتزامات وحقوق الملكية</td>
                  <td className="px-3 py-2.5 text-left font-num text-[var(--erp-brand-text)]">
                    {formatNum(bundle.balanceSheet.totalLiabilities + bundle.balanceSheet.totalEquityWithProfit)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* 5. Cash Flow Statement & Aging */}
      {subTab === 'cashflow_aging' && (
        <div className="space-y-4">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
            <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2.5 text-xs font-bold flex items-center justify-between">
              <span>قائمة التدفقات النقدية الموحدة (Statement of Cash Flows)</span>
              <span className="font-num text-emerald-300">
                النقدية الختامية: {formatNum(bundle.cashFlowStatement.endingCashBalance)} ر.ي
              </span>
            </div>
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)]">
                <tr>
                  <th className="px-3 py-2 text-right">النشاط / البند النقدي</th>
                  <th className="px-3 py-2 text-left">المبلغ (بالعملة الأساسية)</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-[var(--erp-border)] bg-[var(--erp-surface-2)] font-bold">
                  <td className="px-3 py-2">أولاً: التدفقات النقدية من الأنشطة التشغيلية</td>
                  <td className="px-3 py-2 text-left font-num text-[var(--erp-brand-text)]">
                    {formatNum(bundle.cashFlowStatement.netCashFromOperating)}
                  </td>
                </tr>
                <tr className="border-b border-[var(--erp-border)]">
                  <td className="px-6 py-1.5 text-[var(--erp-text-muted)]">المقبوضات النقدية التشغيلية والتحصيل</td>
                  <td className="px-3 py-1.5 text-left font-num text-emerald-700 dark:text-emerald-400">
                    +{formatNum(bundle.cashFlowStatement.operatingInflows)}
                  </td>
                </tr>
                <tr className="border-b border-[var(--erp-border)]">
                  <td className="px-6 py-1.5 text-[var(--erp-text-muted)]">المدفوعات النقدية للموردين والمصاريف والسندات</td>
                  <td className="px-3 py-1.5 text-left font-num text-red-700 dark:text-red-400">
                    -{formatNum(bundle.cashFlowStatement.operatingOutflows)}
                  </td>
                </tr>
                <tr className="border-b border-[var(--erp-border)] bg-[var(--erp-surface-2)] font-bold">
                  <td className="px-3 py-2">ثانياً: التدفقات النقدية من الأنشطة الاستثمارية</td>
                  <td className="px-3 py-2 text-left font-num">
                    {formatNum(bundle.cashFlowStatement.netCashFromInvesting)}
                  </td>
                </tr>
                <tr className="border-b border-[var(--erp-border)] bg-[var(--erp-surface-2)] font-bold">
                  <td className="px-3 py-2">ثالثاً: التدفقات النقدية من الأنشطة التمويلية</td>
                  <td className="px-3 py-2 text-left font-num">
                    {formatNum(bundle.cashFlowStatement.netCashFromFinancing)}
                  </td>
                </tr>
              </tbody>
              <tfoot className="bg-[var(--erp-table-head)] font-bold border-t-2 border-[var(--erp-brand-border)]">
                <tr>
                  <td className="px-3 py-2">
                    صافي التغير في النقدية ({formatNum(bundle.cashFlowStatement.netCashChange)}) + الرصيد الافتتاحي ({formatNum(bundle.cashFlowStatement.openingCashBalance)})
                  </td>
                  <td className="px-3 py-2 text-left font-num text-[var(--erp-brand-text)]">
                    {formatNum(bundle.cashFlowStatement.endingCashBalance)} ر.ي
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)]">
              <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2.5 text-xs font-bold flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4" />
                <span>ملخص التدفقات النقدية للصناديق</span>
              </div>
              <table className="w-full text-xs border-collapse">
                <thead className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)]">
                  <tr>
                    <th className="px-3 py-2 text-right">الصندوق</th>
                    <th className="px-3 py-2 text-left">الوارد</th>
                    <th className="px-3 py-2 text-left">الصادر</th>
                    <th className="px-3 py-2 text-left">الرصيد</th>
                  </tr>
                </thead>
                <tbody>
                  {cashboxes.map((cb) => {
                    const st = agingSummary.cashboxList.get(cb.id);
                    return (
                      <tr key={cb.id} className="border-b border-[var(--erp-border)]">
                        <td className="px-3 py-2 font-semibold">{cb.name}</td>
                        <td className="px-3 py-2 text-left font-num text-emerald-700 dark:text-emerald-400">{formatNum(st?.totalIn)}</td>
                        <td className="px-3 py-2 text-left font-num text-red-700 dark:text-red-400">{formatNum(st?.totalOut)}</td>
                        <td className="px-3 py-2 text-left font-num font-bold text-[var(--erp-brand-text)]">{formatNum(st?.balance)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)]">
              <div className="bg-blue-800 dark:bg-blue-900 text-white px-4 py-2.5 text-xs font-bold">
                أعمار مستحقات المزارعين (الموردين)
              </div>
              <table className="w-full text-xs border-collapse">
                <tbody>
                  {agingSummary.supAging.map((s) => (
                    <tr key={s.code} className="border-b border-[var(--erp-border)]">
                      <td className="px-3 py-2 font-medium">{s.name}</td>
                      <td className="px-3 py-2 text-left font-num font-bold text-blue-800 dark:text-sky-400">{formatNum(s.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)]">
              <div className="bg-red-800 dark:bg-red-900 text-white px-4 py-2.5 text-xs font-bold">
                أعمار ديون عملاء الآجل
              </div>
              <table className="w-full text-xs border-collapse">
                <tbody>
                  {agingSummary.cusAging.map((c) => (
                    <tr key={c.code} className="border-b border-[var(--erp-border)]">
                      <td className="px-3 py-2 font-medium">{c.name}</td>
                      <td className="px-3 py-2 text-center font-num text-[var(--erp-text-soft)]">{c.days} يوم</td>
                      <td className="px-3 py-2 text-left font-num font-bold text-red-700 dark:text-red-400">{formatNum(c.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
