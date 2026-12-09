import React, { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import {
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
  buildCurrenciesReport,
  buildCustomerInvoicesReport,
  buildCustomerSalesDetailedReport,
  buildCustomerSalesSummaryReport,
  buildFeesReport,
  buildSupplierInvoicesDetailedReport,
  buildSupplierInvoicesSummaryReport,
} from '../core/reportAnalytics';
import { formatDateSlash, formatNum } from '../utils/format';
import { AutocompleteSelect } from './ui/AutocompleteSelect';
import { SortableTh, sortTableRows, useTableSort } from '../utils/tableSort';
import { ReportLetterhead } from './PrintableVoucher';

export type ExtendedReportKey =
  | 'currencies'
  | 'fees'
  | 'customerSalesSummary'
  | 'customerSalesDetailed'
  | 'customerInvoices'
  | 'supplierInvoicesSummary'
  | 'supplierInvoicesDetailed';

const REPORT_TABS: Array<{ id: ExtendedReportKey; label: string }> = [
  { id: 'currencies', label: '1. تقرير العملات' },
  { id: 'fees', label: '2. تقرير الرسوم' },
  { id: 'customerSalesSummary', label: '3. مبيعات عميل (ملخص)' },
  { id: 'customerSalesDetailed', label: '4. مبيعات عميل تفصيلي' },
  { id: 'customerInvoices', label: '5. فواتير عميل' },
  { id: 'supplierInvoicesSummary', label: '6. فواتير الموردين (ملخص)' },
  { id: 'supplierInvoicesDetailed', label: '7. فواتير الموردين تفصيلي' },
];

interface ExtendedReportsSectionProps {
  invoices: ConsignmentInvoice[];
  suppliers: FarmerSupplier[];
  customers: CreditCustomer[];
  vouchers: Voucher[];
  journalEntries?: JournalEntry[];
  settlements?: FarmerSettlement[];
  currencies: Currency[];
  settings?: SystemSettings;
  selectedCurrencies: string[];
  onOpenInvoice: (invoiceId: string) => void;
  onActivePrintViewChange?: (active: boolean) => void;
}

export const ExtendedReportsSection: React.FC<ExtendedReportsSectionProps> = ({
  invoices,
  suppliers,
  customers,
  vouchers,
  journalEntries = [],
  settlements = [],
  currencies,
  settings,
  selectedCurrencies,
  onOpenInvoice,
  onActivePrintViewChange,
}) => {
  const [activeReport, setActiveReport] = useState<ExtendedReportKey>('currencies');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('');
  const [printingThisSection, setPrintingThisSection] = useState(false);

  const curSort = useTableSort<'code' | 'name' | 'rate' | 'invoices' | 'vouchers' | 'journals' | 'foreignInv' | 'foreignVou' | 'baseTotal'>('baseTotal', 'desc');
  const feesSort = useTableSort<'date' | 'refNo' | 'customer' | 'supplier' | 'item' | 'qty' | 'fees' | 'total' | 'baseFees'>('date', 'desc');
  const cusSumSort = useTableSort<'code' | 'name' | 'invoices' | 'qty' | 'purchases' | 'fees' | 'total' | 'receipts' | 'balance'>('balance', 'desc');
  const cusDetSort = useTableSort<'date' | 'refNo' | 'customer' | 'supplier' | 'item' | 'qty' | 'price' | 'amount' | 'fees' | 'total'>('date', 'desc');
  const cusInvSort = useTableSort<'date' | 'refNo' | 'customer' | 'supplier' | 'lines' | 'qty' | 'amount' | 'fees' | 'total'>('date', 'desc');
  const supSumSort = useTableSort<'code' | 'name' | 'invoices' | 'qty' | 'gross' | 'comm' | 'exp' | 'net' | 'paid' | 'balance'>('balance', 'desc');
  const supDetSort = useTableSort<'date' | 'refNo' | 'supplier' | 'saleType' | 'cashAmt' | 'creditAmt' | 'fees' | 'gross' | 'comm' | 'exp' | 'net' | 'paid' | 'balance'>('date', 'desc');

  const currencyRows = useMemo(
    () =>
      sortTableRows(
        buildCurrenciesReport({
          currencies,
          invoices,
          vouchers,
          journalEntries,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
        }),
        curSort.sort,
        {
          code: (r) => r.code,
          name: (r) => r.name,
          rate: (r) => r.exchangeRate,
          invoices: (r) => r.invoiceCount,
          vouchers: (r) => r.voucherCount,
          journals: (r) => r.journalCount,
          foreignInv: (r) => r.invoicesGrossForeign,
          foreignVou: (r) => r.vouchersForeign,
          baseTotal: (r) => r.totalBaseEquivalent,
        }
      ),
    [currencies, curSort.sort, fromDate, invoices, journalEntries, toDate, vouchers]
  );

  const feesRows = useMemo(
    () =>
      sortTableRows(
        buildFeesReport({
          invoices,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
          customerId: selectedCustomerId || undefined,
          currencyCodes: selectedCurrencies,
        }),
        feesSort.sort,
        {
          date: (r) => r.date,
          refNo: (r) => r.refNo,
          customer: (r) => r.customerName,
          supplier: (r) => r.supplierName,
          item: (r) => r.item,
          qty: (r) => r.qty,
          fees: (r) => r.fees,
          total: (r) => r.totalWithFees,
          baseFees: (r) => r.baseFees,
        }
      ),
    [feesSort.sort, fromDate, invoices, selectedCurrencies, selectedCustomerId, toDate]
  );

  const customerSummaryRows = useMemo(
    () =>
      sortTableRows(
        buildCustomerSalesSummaryReport({
          customers,
          invoices,
          vouchers,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
          customerId: selectedCustomerId || undefined,
          currencyCodes: selectedCurrencies,
        }),
        cusSumSort.sort,
        {
          code: (r) => r.customerCode,
          name: (r) => r.customerName,
          invoices: (r) => r.invoiceCount,
          qty: (r) => r.qty,
          purchases: (r) => r.purchasesAmount,
          fees: (r) => r.feesAmount,
          total: (r) => r.totalWithFees,
          receipts: (r) => r.receiptsAmount,
          balance: (r) => r.balance,
        }
      ),
    [cusSumSort.sort, customers, fromDate, invoices, selectedCurrencies, selectedCustomerId, toDate, vouchers]
  );

  const customerDetailedRows = useMemo(
    () =>
      sortTableRows(
        buildCustomerSalesDetailedReport({
          invoices,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
          customerId: selectedCustomerId || undefined,
          currencyCodes: selectedCurrencies,
        }),
        cusDetSort.sort,
        {
          date: (r) => r.date,
          refNo: (r) => r.refNo,
          customer: (r) => r.customerName,
          supplier: (r) => r.supplierName,
          item: (r) => r.item,
          qty: (r) => r.qty,
          price: (r) => r.price,
          amount: (r) => r.amount,
          fees: (r) => r.fees,
          total: (r) => r.totalLine,
        }
      ),
    [cusDetSort.sort, fromDate, invoices, selectedCurrencies, selectedCustomerId, toDate]
  );

  const customerInvoicesRows = useMemo(
    () =>
      sortTableRows(
        buildCustomerInvoicesReport({
          invoices,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
          customerId: selectedCustomerId || undefined,
          currencyCodes: selectedCurrencies,
        }),
        cusInvSort.sort,
        {
          date: (r) => r.date,
          refNo: (r) => r.refNo,
          customer: (r) => r.customerName,
          supplier: (r) => r.supplierName,
          lines: (r) => r.lineCount,
          qty: (r) => r.qty,
          amount: (r) => r.amount,
          fees: (r) => r.fees,
          total: (r) => r.total,
        }
      ),
    [cusInvSort.sort, fromDate, invoices, selectedCurrencies, selectedCustomerId, toDate]
  );

  const supplierSummaryRows = useMemo(
    () =>
      sortTableRows(
        buildSupplierInvoicesSummaryReport({
          suppliers,
          invoices,
          vouchers,
          settlements,
          commissionRounding: settings?.commissionRounding,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
          supplierId: selectedSupplierId || undefined,
          currencyCodes: selectedCurrencies,
        }),
        supSumSort.sort,
        {
          code: (r) => r.supplierCode,
          name: (r) => r.supplierName,
          invoices: (r) => r.invoiceCount,
          qty: (r) => r.totalQty,
          gross: (r) => r.grossTotal,
          comm: (r) => r.commission,
          exp: (r) => r.expenses,
          net: (r) => r.netPayable,
          paid: (r) => r.paidOnInvoices + r.voucherPayments,
          balance: (r) => r.remainingBalance,
        }
      ),
    [fromDate, invoices, selectedCurrencies, selectedSupplierId, settings?.commissionRounding, settlements, supSumSort.sort, suppliers, toDate, vouchers]
  );

  const supplierDetailedRows = useMemo(
    () =>
      sortTableRows(
        buildSupplierInvoicesDetailedReport({
          invoices,
          commissionRounding: settings?.commissionRounding,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
          supplierId: selectedSupplierId || undefined,
          currencyCodes: selectedCurrencies,
        }),
        supDetSort.sort,
        {
          date: (r) => r.date,
          refNo: (r) => r.refNo,
          supplier: (r) => r.supplierName,
          saleType: (r) => r.saleType,
          cashAmt: (r) => r.cashAmount,
          creditAmt: (r) => r.creditAmount,
          fees: (r) => r.creditFees,
          gross: (r) => r.grossTotal,
          comm: (r) => r.appliedCommission,
          exp: (r) => r.totalExpenses + r.discounts,
          net: (r) => r.netPayable,
          paid: (r) => r.paid,
          balance: (r) => r.remainingBalance,
        }
      ),
    [fromDate, invoices, selectedCurrencies, selectedSupplierId, settings?.commissionRounding, supDetSort.sort, toDate]
  );

  const triggerPdfPrint = () => {
    setPrintingThisSection(true);
    onActivePrintViewChange?.(true);
    setTimeout(() => {
      window.print();
      setTimeout(() => {
        setPrintingThisSection(false);
        onActivePrintViewChange?.(false);
      }, 300);
    }, 60);
  };

  const exportCsv = () => {
    let headers: string[] = [];
    let body: (string | number)[][] = [];
    if (activeReport === 'currencies') {
      headers = ['الرمز', 'العملة', 'سعر الصرف', 'الفواتير', 'السندات', 'القيود', 'إجمالي الفواتير بالعملة', 'إجمالي السندات بالعملة', 'المعادل بالأساسية'];
      body = currencyRows.map((r) => [r.code, r.name, r.exchangeRate, r.invoiceCount, r.voucherCount, r.journalCount, r.invoicesGrossForeign, r.vouchersForeign, r.totalBaseEquivalent]);
    } else if (activeReport === 'fees') {
      headers = ['التاريخ', 'المرجع', 'المورد', 'العميل', 'الصنف', 'الكمية', 'الرسوم', 'الإجمالي مع الرسوم', 'العملة', 'معادل الرسوم'];
      body = feesRows.map((r) => [r.date, r.refNo, r.supplierName, r.customerName, r.item, r.qty, r.fees, r.totalWithFees, r.currencyCode, r.baseFees]);
    } else if (activeReport === 'customerSalesSummary') {
      headers = ['الكود', 'العميل', 'الفواتير', 'الكمية', 'المشتريات', 'الرسوم', 'الإجمالي', 'المقبوضات', 'الرصيد المتبقي'];
      body = customerSummaryRows.map((r) => [r.customerCode, r.customerName, r.invoiceCount, r.qty, r.purchasesAmount, r.feesAmount, r.totalWithFees, r.receiptsAmount, r.balance]);
    } else if (activeReport === 'customerSalesDetailed') {
      headers = ['التاريخ', 'المرجع', 'المورد', 'العميل', 'الصنف', 'الكمية', 'السعر', 'المبلغ', 'الرسوم', 'الإجمالي', 'العملة'];
      body = customerDetailedRows.map((r) => [r.date, r.refNo, r.supplierName, r.customerName, r.item, r.qty, r.price, r.amount, r.fees, r.totalLine, r.currencyCode]);
    } else if (activeReport === 'customerInvoices') {
      headers = ['التاريخ', 'رقم الفاتورة', 'المورد', 'العميل', 'الأصناف', 'السطور', 'الكمية', 'المبلغ', 'الرسوم', 'الإجمالي', 'العملة'];
      body = customerInvoicesRows.map((r) => [r.date, r.refNo, r.supplierName, r.customerName, r.itemsSummary, r.lineCount, r.qty, r.amount, r.fees, r.total, r.currencyCode]);
    } else if (activeReport === 'supplierInvoicesSummary') {
      headers = ['الكود', 'المورد', 'الفواتير', 'الكمية', 'الإجمالي', 'العمولة', 'المصاريف', 'الصافي', 'المدفوع', 'الرصيد المتبقي'];
      body = supplierSummaryRows.map((r) => [r.supplierCode, r.supplierName, r.invoiceCount, r.totalQty, r.grossTotal, r.commission, r.expenses, r.netPayable, r.paidOnInvoices + r.voucherPayments, r.remainingBalance]);
    } else {
      headers = ['التاريخ', 'المرجع', 'المورد', 'نوع البيع', 'نقدي', 'آجل', 'الرسوم', 'الإجمالي', 'العمولة', 'المصاريف والخصميات', 'الصافي', 'المسلم', 'الباقي', 'الحالة'];
      body = supplierDetailedRows.map((r) => [r.date, r.refNo, r.supplierName, r.saleType, r.cashAmount, r.creditAmount, r.creditFees, r.grossTotal, r.appliedCommission, r.totalExpenses + r.discounts, r.netPayable, r.paid, r.remainingBalance, r.statusLabel]);
    }
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const csv = '\uFEFF' + [headers.map(esc).join(','), ...body.map((r) => r.map(esc).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `report-${activeReport}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeTitle = REPORT_TABS.find((t) => t.id === activeReport)?.label || '';

  const renderTable = (forPrint = false) => {
    const thCls = forPrint
      ? 'border border-slate-400 px-2 py-1.5 bg-slate-200 text-slate-900 font-bold'
      : 'border-b border-[var(--erp-border)] px-3 py-2';
    const tdCls = forPrint ? 'border border-slate-300 px-2 py-1' : 'px-3 py-2';

    if (activeReport === 'currencies') {
      return (
        <table className="w-full text-xs border-collapse">
          <thead className={forPrint ? '' : 'bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)]'}>
            <tr>
              {forPrint ? (
                <>
                  <th className={`${thCls} text-right`}>الرمز</th>
                  <th className={`${thCls} text-right`}>العملة</th>
                  <th className={`${thCls} text-center`}>سعر الصرف</th>
                  <th className={`${thCls} text-center`}>الفواتير</th>
                  <th className={`${thCls} text-center`}>السندات</th>
                  <th className={`${thCls} text-center`}>القيود</th>
                  <th className={`${thCls} text-left`}>مبيعات بالعملة</th>
                  <th className={`${thCls} text-left`}>سندات بالعملة</th>
                  <th className={`${thCls} text-left`}>المعادل الأساسي</th>
                </>
              ) : (
                <>
                  <SortableTh sortKey="code" sort={curSort.sort} onSort={curSort.onSort} className={thCls}>الرمز</SortableTh>
                  <SortableTh sortKey="name" sort={curSort.sort} onSort={curSort.onSort} className={thCls}>العملة</SortableTh>
                  <SortableTh sortKey="rate" sort={curSort.sort} onSort={curSort.onSort} align="center" className={thCls}>سعر الصرف</SortableTh>
                  <SortableTh sortKey="invoices" sort={curSort.sort} onSort={curSort.onSort} align="center" className={thCls}>الفواتير</SortableTh>
                  <SortableTh sortKey="vouchers" sort={curSort.sort} onSort={curSort.onSort} align="center" className={thCls}>السندات</SortableTh>
                  <SortableTh sortKey="journals" sort={curSort.sort} onSort={curSort.onSort} align="center" className={thCls}>القيود</SortableTh>
                  <SortableTh sortKey="foreignInv" sort={curSort.sort} onSort={curSort.onSort} align="left" className={thCls}>مبيعات بالعملة</SortableTh>
                  <SortableTh sortKey="foreignVou" sort={curSort.sort} onSort={curSort.onSort} align="left" className={thCls}>سندات بالعملة</SortableTh>
                  <SortableTh sortKey="baseTotal" sort={curSort.sort} onSort={curSort.onSort} align="left" className={thCls}>المعادل الأساسي</SortableTh>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {currencyRows.map((r) => (
              <tr key={r.code} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                <td className={`${tdCls} font-num font-bold`}>{r.code}</td>
                <td className={`${tdCls} font-semibold`}>{r.name} ({r.symbol})</td>
                <td className={`${tdCls} text-center font-num`}>{formatNum(r.exchangeRate)}</td>
                <td className={`${tdCls} text-center font-num`}>{r.invoiceCount}</td>
                <td className={`${tdCls} text-center font-num`}>{r.voucherCount}</td>
                <td className={`${tdCls} text-center font-num`}>{r.journalCount}</td>
                <td className={`${tdCls} text-left font-num`}>{formatNum(r.invoicesGrossForeign)} {r.symbol}</td>
                <td className={`${tdCls} text-left font-num`}>{formatNum(r.vouchersForeign)} {r.symbol}</td>
                <td className={`${tdCls} text-left font-num font-bold`}>{formatNum(r.totalBaseEquivalent)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }

    if (activeReport === 'fees') {
      const totalFees = feesRows.reduce((s, r) => s + r.baseFees, 0);
      return (
        <table className="w-full text-xs border-collapse">
          <thead className={forPrint ? '' : 'bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)]'}>
            <tr>
              {forPrint ? (
                <>
                  <th className={`${thCls} text-right`}>التاريخ</th>
                  <th className={`${thCls} text-center`}>المرجع</th>
                  <th className={`${thCls} text-right`}>المورد</th>
                  <th className={`${thCls} text-right`}>العميل</th>
                  <th className={`${thCls} text-right`}>الصنف</th>
                  <th className={`${thCls} text-center`}>الكمية</th>
                  <th className={`${thCls} text-left`}>الرسوم</th>
                  <th className={`${thCls} text-left`}>معادل الرسوم</th>
                  <th className={`${thCls} text-left`}>الإجمالي بالرسوم</th>
                </>
              ) : (
                <>
                  <SortableTh sortKey="date" sort={feesSort.sort} onSort={feesSort.onSort} className={thCls}>التاريخ</SortableTh>
                  <SortableTh sortKey="refNo" sort={feesSort.sort} onSort={feesSort.onSort} align="center" className={thCls}>المرجع</SortableTh>
                  <SortableTh sortKey="supplier" sort={feesSort.sort} onSort={feesSort.onSort} className={thCls}>المورد</SortableTh>
                  <SortableTh sortKey="customer" sort={feesSort.sort} onSort={feesSort.onSort} className={thCls}>العميل</SortableTh>
                  <SortableTh sortKey="item" sort={feesSort.sort} onSort={feesSort.onSort} className={thCls}>الصنف</SortableTh>
                  <SortableTh sortKey="qty" sort={feesSort.sort} onSort={feesSort.onSort} align="center" className={thCls}>الكمية</SortableTh>
                  <SortableTh sortKey="fees" sort={feesSort.sort} onSort={feesSort.onSort} align="left" className={thCls}>الرسوم</SortableTh>
                  <SortableTh sortKey="baseFees" sort={feesSort.sort} onSort={feesSort.onSort} align="left" className={thCls}>معادل الرسوم</SortableTh>
                  <SortableTh sortKey="total" sort={feesSort.sort} onSort={feesSort.onSort} align="left" className={thCls}>الإجمالي بالرسوم</SortableTh>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {feesRows.map((r) => (
              <tr
                key={r.id}
                onClick={() => !forPrint && onOpenInvoice(r.invoiceId)}
                className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)] cursor-pointer"
              >
                <td className={`${tdCls} font-num`}>{formatDateSlash(r.date)}</td>
                <td className={`${tdCls} text-center font-num font-bold`}>{r.refNo}</td>
                <td className={tdCls}>{r.supplierName}</td>
                <td className={`${tdCls} font-semibold`}>{r.customerName}</td>
                <td className={tdCls}>{r.item}</td>
                <td className={`${tdCls} text-center font-num`}>{formatNum(r.qty)}</td>
                <td className={`${tdCls} text-left font-num text-emerald-700 dark:text-emerald-400`}>{formatNum(r.fees)} {r.currencyCode}</td>
                <td className={`${tdCls} text-left font-num font-bold`}>{formatNum(r.baseFees)}</td>
                <td className={`${tdCls} text-left font-num`}>{formatNum(r.totalWithFees)}</td>
              </tr>
            ))}
            {feesRows.length === 0 && (
              <tr><td colSpan={9} className="py-8 text-center text-[var(--erp-text-soft)]">لا توجد رسوم مطابقة في الفترة المختارة</td></tr>
            )}
          </tbody>
          <tfoot className="bg-[var(--erp-surface-2)] font-bold border-t border-[var(--erp-border-strong)]">
            <tr>
              <td colSpan={7} className={tdCls}>إجمالي معادل الرسوم ({feesRows.length} سطر)</td>
              <td className={`${tdCls} text-left font-num`}>{formatNum(totalFees)}</td>
              <td className={tdCls} />
            </tr>
          </tfoot>
        </table>
      );
    }

    if (activeReport === 'customerSalesSummary') {
      return (
        <table className="w-full text-xs border-collapse">
          <thead className={forPrint ? '' : 'bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)]'}>
            <tr>
              {forPrint ? (
                <>
                  <th className={`${thCls} text-right`}>الكود</th>
                  <th className={`${thCls} text-right`}>العميل</th>
                  <th className={`${thCls} text-center`}>الفواتير</th>
                  <th className={`${thCls} text-center`}>الكمية</th>
                  <th className={`${thCls} text-left`}>المشتريات</th>
                  <th className={`${thCls} text-left`}>الرسوم</th>
                  <th className={`${thCls} text-left`}>الإجمالي</th>
                  <th className={`${thCls} text-left`}>المقبوض</th>
                  <th className={`${thCls} text-left`}>الرصيد</th>
                </>
              ) : (
                <>
                  <SortableTh sortKey="code" sort={cusSumSort.sort} onSort={cusSumSort.onSort} className={thCls}>الكود</SortableTh>
                  <SortableTh sortKey="name" sort={cusSumSort.sort} onSort={cusSumSort.onSort} className={thCls}>العميل</SortableTh>
                  <SortableTh sortKey="invoices" sort={cusSumSort.sort} onSort={cusSumSort.onSort} align="center" className={thCls}>الفواتير</SortableTh>
                  <SortableTh sortKey="qty" sort={cusSumSort.sort} onSort={cusSumSort.onSort} align="center" className={thCls}>الكمية</SortableTh>
                  <SortableTh sortKey="purchases" sort={cusSumSort.sort} onSort={cusSumSort.onSort} align="left" className={thCls}>المشتريات</SortableTh>
                  <SortableTh sortKey="fees" sort={cusSumSort.sort} onSort={cusSumSort.onSort} align="left" className={thCls}>الرسوم</SortableTh>
                  <SortableTh sortKey="total" sort={cusSumSort.sort} onSort={cusSumSort.onSort} align="left" className={thCls}>الإجمالي</SortableTh>
                  <SortableTh sortKey="receipts" sort={cusSumSort.sort} onSort={cusSumSort.onSort} align="left" className={thCls}>المقبوض</SortableTh>
                  <SortableTh sortKey="balance" sort={cusSumSort.sort} onSort={cusSumSort.onSort} align="left" className={thCls}>الرصيد</SortableTh>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {customerSummaryRows.map((r) => (
              <tr key={r.customerId} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                <td className={`${tdCls} font-num`}>{r.customerCode}</td>
                <td className={`${tdCls} font-semibold`}>{r.customerName}</td>
                <td className={`${tdCls} text-center font-num`}>{r.invoiceCount}</td>
                <td className={`${tdCls} text-center font-num`}>{formatNum(r.qty)}</td>
                <td className={`${tdCls} text-left font-num`}>{formatNum(r.purchasesAmount)}</td>
                <td className={`${tdCls} text-left font-num`}>{formatNum(r.feesAmount)}</td>
                <td className={`${tdCls} text-left font-num font-semibold`}>{formatNum(r.totalWithFees)}</td>
                <td className={`${tdCls} text-left font-num text-emerald-700 dark:text-emerald-400`}>{formatNum(r.receiptsAmount)}</td>
                <td className={`${tdCls} text-left font-num font-bold text-red-700 dark:text-red-400`}>{formatNum(r.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }

    if (activeReport === 'customerSalesDetailed') {
      return (
        <table className="w-full text-xs border-collapse">
          <thead className={forPrint ? '' : 'bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)]'}>
            <tr>
              {forPrint ? (
                <>
                  <th className={`${thCls} text-right`}>التاريخ</th>
                  <th className={`${thCls} text-center`}>المرجع</th>
                  <th className={`${thCls} text-right`}>العميل</th>
                  <th className={`${thCls} text-right`}>المورد</th>
                  <th className={`${thCls} text-right`}>الصنف</th>
                  <th className={`${thCls} text-center`}>الكمية</th>
                  <th className={`${thCls} text-left`}>السعر</th>
                  <th className={`${thCls} text-left`}>المبلغ</th>
                  <th className={`${thCls} text-left`}>الرسوم</th>
                  <th className={`${thCls} text-left`}>الإجمالي</th>
                </>
              ) : (
                <>
                  <SortableTh sortKey="date" sort={cusDetSort.sort} onSort={cusDetSort.onSort} className={thCls}>التاريخ</SortableTh>
                  <SortableTh sortKey="refNo" sort={cusDetSort.sort} onSort={cusDetSort.onSort} align="center" className={thCls}>المرجع</SortableTh>
                  <SortableTh sortKey="customer" sort={cusDetSort.sort} onSort={cusDetSort.onSort} className={thCls}>العميل</SortableTh>
                  <SortableTh sortKey="supplier" sort={cusDetSort.sort} onSort={cusDetSort.onSort} className={thCls}>المورد</SortableTh>
                  <SortableTh sortKey="item" sort={cusDetSort.sort} onSort={cusDetSort.onSort} className={thCls}>الصنف</SortableTh>
                  <SortableTh sortKey="qty" sort={cusDetSort.sort} onSort={cusDetSort.onSort} align="center" className={thCls}>الكمية</SortableTh>
                  <SortableTh sortKey="price" sort={cusDetSort.sort} onSort={cusDetSort.onSort} align="left" className={thCls}>السعر</SortableTh>
                  <SortableTh sortKey="amount" sort={cusDetSort.sort} onSort={cusDetSort.onSort} align="left" className={thCls}>المبلغ</SortableTh>
                  <SortableTh sortKey="fees" sort={cusDetSort.sort} onSort={cusDetSort.onSort} align="left" className={thCls}>الرسوم</SortableTh>
                  <SortableTh sortKey="total" sort={cusDetSort.sort} onSort={cusDetSort.onSort} align="left" className={thCls}>الإجمالي</SortableTh>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {customerDetailedRows.map((r) => (
              <tr
                key={r.id}
                onClick={() => !forPrint && onOpenInvoice(r.invoiceId)}
                className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)] cursor-pointer"
              >
                <td className={`${tdCls} font-num`}>{formatDateSlash(r.date)}</td>
                <td className={`${tdCls} text-center font-num font-bold`}>{r.refNo}</td>
                <td className={`${tdCls} font-semibold`}>{r.customerName}</td>
                <td className={tdCls}>{r.supplierName}</td>
                <td className={tdCls}>{r.item}</td>
                <td className={`${tdCls} text-center font-num`}>{formatNum(r.qty)}</td>
                <td className={`${tdCls} text-left font-num`}>{formatNum(r.price)}</td>
                <td className={`${tdCls} text-left font-num`}>{formatNum(r.amount)}</td>
                <td className={`${tdCls} text-left font-num`}>{formatNum(r.fees)}</td>
                <td className={`${tdCls} text-left font-num font-bold`}>{formatNum(r.totalLine)} {r.currencyCode}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }

    if (activeReport === 'customerInvoices') {
      return (
        <table className="w-full text-xs border-collapse">
          <thead className={forPrint ? '' : 'bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)]'}>
            <tr>
              {forPrint ? (
                <>
                  <th className={`${thCls} text-right`}>التاريخ</th>
                  <th className={`${thCls} text-center`}>رقم الفاتورة</th>
                  <th className={`${thCls} text-right`}>العميل</th>
                  <th className={`${thCls} text-right`}>المورد</th>
                  <th className={`${thCls} text-right`}>الأصناف</th>
                  <th className={`${thCls} text-center`}>السطور</th>
                  <th className={`${thCls} text-center`}>الكمية</th>
                  <th className={`${thCls} text-left`}>المبلغ</th>
                  <th className={`${thCls} text-left`}>الرسوم</th>
                  <th className={`${thCls} text-left`}>الإجمالي</th>
                </>
              ) : (
                <>
                  <SortableTh sortKey="date" sort={cusInvSort.sort} onSort={cusInvSort.onSort} className={thCls}>التاريخ</SortableTh>
                  <SortableTh sortKey="refNo" sort={cusInvSort.sort} onSort={cusInvSort.onSort} align="center" className={thCls}>رقم الفاتورة</SortableTh>
                  <SortableTh sortKey="customer" sort={cusInvSort.sort} onSort={cusInvSort.onSort} className={thCls}>العميل</SortableTh>
                  <SortableTh sortKey="supplier" sort={cusInvSort.sort} onSort={cusInvSort.onSort} className={thCls}>المورد</SortableTh>
                  <th className={thCls}>الأصناف</th>
                  <SortableTh sortKey="lines" sort={cusInvSort.sort} onSort={cusInvSort.onSort} align="center" className={thCls}>السطور</SortableTh>
                  <SortableTh sortKey="qty" sort={cusInvSort.sort} onSort={cusInvSort.onSort} align="center" className={thCls}>الكمية</SortableTh>
                  <SortableTh sortKey="amount" sort={cusInvSort.sort} onSort={cusInvSort.onSort} align="left" className={thCls}>المبلغ</SortableTh>
                  <SortableTh sortKey="fees" sort={cusInvSort.sort} onSort={cusInvSort.onSort} align="left" className={thCls}>الرسوم</SortableTh>
                  <SortableTh sortKey="total" sort={cusInvSort.sort} onSort={cusInvSort.onSort} align="left" className={thCls}>الإجمالي</SortableTh>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {customerInvoicesRows.map((r) => (
              <tr
                key={r.id}
                onClick={() => !forPrint && onOpenInvoice(r.invoiceId)}
                className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)] cursor-pointer"
              >
                <td className={`${tdCls} font-num`}>{formatDateSlash(r.date)}</td>
                <td className={`${tdCls} text-center font-num font-bold`}>{r.refNo}</td>
                <td className={`${tdCls} font-semibold`}>{r.customerName}</td>
                <td className={tdCls}>{r.supplierName}</td>
                <td className={`${tdCls} text-[var(--erp-text-muted)]`}>{r.itemsSummary}</td>
                <td className={`${tdCls} text-center font-num`}>{r.lineCount}</td>
                <td className={`${tdCls} text-center font-num`}>{formatNum(r.qty)}</td>
                <td className={`${tdCls} text-left font-num`}>{formatNum(r.amount)}</td>
                <td className={`${tdCls} text-left font-num`}>{formatNum(r.fees)}</td>
                <td className={`${tdCls} text-left font-num font-bold`}>{formatNum(r.total)} {r.currencyCode}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }

    if (activeReport === 'supplierInvoicesSummary') {
      return (
        <table className="w-full text-xs border-collapse">
          <thead className={forPrint ? '' : 'bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)]'}>
            <tr>
              {forPrint ? (
                <>
                  <th className={`${thCls} text-right`}>الكود</th>
                  <th className={`${thCls} text-right`}>المورد</th>
                  <th className={`${thCls} text-center`}>الفواتير</th>
                  <th className={`${thCls} text-center`}>الكمية</th>
                  <th className={`${thCls} text-left`}>الإجمالي</th>
                  <th className={`${thCls} text-left`}>العمولة</th>
                  <th className={`${thCls} text-left`}>المصاريف</th>
                  <th className={`${thCls} text-left`}>الصافي</th>
                  <th className={`${thCls} text-left`}>المدفوع</th>
                  <th className={`${thCls} text-left`}>الباقي</th>
                </>
              ) : (
                <>
                  <SortableTh sortKey="code" sort={supSumSort.sort} onSort={supSumSort.onSort} className={thCls}>الكود</SortableTh>
                  <SortableTh sortKey="name" sort={supSumSort.sort} onSort={supSumSort.onSort} className={thCls}>المورد</SortableTh>
                  <SortableTh sortKey="invoices" sort={supSumSort.sort} onSort={supSumSort.onSort} align="center" className={thCls}>الفواتير</SortableTh>
                  <SortableTh sortKey="qty" sort={supSumSort.sort} onSort={supSumSort.onSort} align="center" className={thCls}>الكمية</SortableTh>
                  <SortableTh sortKey="gross" sort={supSumSort.sort} onSort={supSumSort.onSort} align="left" className={thCls}>الإجمالي</SortableTh>
                  <SortableTh sortKey="comm" sort={supSumSort.sort} onSort={supSumSort.onSort} align="left" className={thCls}>العمولة</SortableTh>
                  <SortableTh sortKey="exp" sort={supSumSort.sort} onSort={supSumSort.onSort} align="left" className={thCls}>المصاريف</SortableTh>
                  <SortableTh sortKey="net" sort={supSumSort.sort} onSort={supSumSort.onSort} align="left" className={thCls}>الصافي</SortableTh>
                  <SortableTh sortKey="paid" sort={supSumSort.sort} onSort={supSumSort.onSort} align="left" className={thCls}>المدفوع</SortableTh>
                  <SortableTh sortKey="balance" sort={supSumSort.sort} onSort={supSumSort.onSort} align="left" className={thCls}>الباقي</SortableTh>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {supplierSummaryRows.map((r) => (
              <tr key={r.supplierId} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                <td className={`${tdCls} font-num`}>{r.supplierCode}</td>
                <td className={`${tdCls} font-semibold`}>{r.supplierName}</td>
                <td className={`${tdCls} text-center font-num`}>{r.invoiceCount}</td>
                <td className={`${tdCls} text-center font-num`}>{formatNum(r.totalQty)}</td>
                <td className={`${tdCls} text-left font-num`}>{formatNum(r.grossTotal)}</td>
                <td className={`${tdCls} text-left font-num text-emerald-700 dark:text-emerald-400`}>{formatNum(r.commission)}</td>
                <td className={`${tdCls} text-left font-num`}>{formatNum(r.expenses)}</td>
                <td className={`${tdCls} text-left font-num font-semibold`}>{formatNum(r.netPayable)}</td>
                <td className={`${tdCls} text-left font-num`}>{formatNum(r.paidOnInvoices + r.voucherPayments)}</td>
                <td className={`${tdCls} text-left font-num font-bold text-[var(--erp-brand-text)]`}>{formatNum(r.remainingBalance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }

    return (
      <table className="w-full text-xs border-collapse">
        <thead className={forPrint ? '' : 'bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)]'}>
          <tr>
            {forPrint ? (
              <>
                <th className={`${thCls} text-right`}>التاريخ</th>
                <th className={`${thCls} text-center`}>المرجع</th>
                <th className={`${thCls} text-right`}>المورد</th>
                <th className={`${thCls} text-center`}>النوع</th>
                <th className={`${thCls} text-left`}>نقدي</th>
                <th className={`${thCls} text-left`}>آجل</th>
                <th className={`${thCls} text-left`}>الرسوم</th>
                <th className={`${thCls} text-left`}>الإجمالي</th>
                <th className={`${thCls} text-left`}>العمولة</th>
                <th className={`${thCls} text-left`}>المصاريف</th>
                <th className={`${thCls} text-left`}>الصافي</th>
                <th className={`${thCls} text-left`}>المسلم</th>
                <th className={`${thCls} text-left`}>الباقي</th>
              </>
            ) : (
              <>
                <SortableTh sortKey="date" sort={supDetSort.sort} onSort={supDetSort.onSort} className={thCls}>التاريخ</SortableTh>
                <SortableTh sortKey="refNo" sort={supDetSort.sort} onSort={supDetSort.onSort} align="center" className={thCls}>المرجع</SortableTh>
                <SortableTh sortKey="supplier" sort={supDetSort.sort} onSort={supDetSort.onSort} className={thCls}>المورد</SortableTh>
                <SortableTh sortKey="saleType" sort={supDetSort.sort} onSort={supDetSort.onSort} align="center" className={thCls}>النوع</SortableTh>
                <SortableTh sortKey="cashAmt" sort={supDetSort.sort} onSort={supDetSort.onSort} align="left" className={thCls}>نقدي</SortableTh>
                <SortableTh sortKey="creditAmt" sort={supDetSort.sort} onSort={supDetSort.onSort} align="left" className={thCls}>آجل</SortableTh>
                <SortableTh sortKey="fees" sort={supDetSort.sort} onSort={supDetSort.onSort} align="left" className={thCls}>الرسوم</SortableTh>
                <SortableTh sortKey="gross" sort={supDetSort.sort} onSort={supDetSort.onSort} align="left" className={thCls}>الإجمالي</SortableTh>
                <SortableTh sortKey="comm" sort={supDetSort.sort} onSort={supDetSort.onSort} align="left" className={thCls}>العمولة</SortableTh>
                <SortableTh sortKey="exp" sort={supDetSort.sort} onSort={supDetSort.onSort} align="left" className={thCls}>المصاريف</SortableTh>
                <SortableTh sortKey="net" sort={supDetSort.sort} onSort={supDetSort.onSort} align="left" className={thCls}>الصافي</SortableTh>
                <SortableTh sortKey="paid" sort={supDetSort.sort} onSort={supDetSort.onSort} align="left" className={thCls}>المسلم</SortableTh>
                <SortableTh sortKey="balance" sort={supDetSort.sort} onSort={supDetSort.onSort} align="left" className={thCls}>الباقي</SortableTh>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {supplierDetailedRows.map((r) => (
            <tr
              key={r.invoiceId}
              onClick={() => !forPrint && onOpenInvoice(r.invoiceId)}
              className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)] cursor-pointer"
            >
              <td className={`${tdCls} font-num`}>{formatDateSlash(r.date)}</td>
              <td className={`${tdCls} text-center font-num font-bold`}>{r.refNo}</td>
              <td className={`${tdCls} font-semibold`}>{r.supplierName}</td>
              <td className={`${tdCls} text-center`}>{r.saleType}</td>
              <td className={`${tdCls} text-left font-num`}>{formatNum(r.cashAmount)}</td>
              <td className={`${tdCls} text-left font-num`}>{formatNum(r.creditAmount)}</td>
              <td className={`${tdCls} text-left font-num`}>{formatNum(r.creditFees)}</td>
              <td className={`${tdCls} text-left font-num font-semibold`}>{formatNum(r.grossTotal)}</td>
              <td className={`${tdCls} text-left font-num text-emerald-700 dark:text-emerald-400`}>{formatNum(r.appliedCommission)}</td>
              <td className={`${tdCls} text-left font-num`}>{formatNum(r.totalExpenses + r.discounts)}</td>
              <td className={`${tdCls} text-left font-num font-bold`}>{formatNum(r.netPayable)}</td>
              <td className={`${tdCls} text-left font-num`}>{formatNum(r.paid)}</td>
              <td className={`${tdCls} text-left font-num font-bold text-[var(--erp-brand-text)]`}>{formatNum(r.remainingBalance)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  return (
    <div className="space-y-3">
      {printingThisSection && (
        <div className="hidden print-only bg-white text-slate-900 p-4" dir="rtl">
          <ReportLetterhead />
          <div className="text-center mb-3">
            <h2 className="text-base font-bold text-slate-900">{activeTitle}</h2>
            {(fromDate || toDate) && (
              <p className="text-[11px] text-slate-600 font-num">
                الفترة: {fromDate || 'من البداية'} إلى {toDate || 'تاريخه'}
              </p>
            )}
          </div>
          {renderTable(true)}
        </div>
      )}

      <div className="no-print bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
        <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
          <span>التقارير التحليلية المتخصصة (العملات · الرسوم · العملاء · الموردين)</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={triggerPdfPrint}
              className="flex items-center gap-1 bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1 font-semibold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة / PDF</span>
            </button>
            <button
              type="button"
              onClick={exportCsv}
              className="flex items-center gap-1 bg-white/15 hover:bg-white/25 text-white px-3 py-1 font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>تصدير CSV</span>
            </button>
          </div>
        </div>

        {/* Report Selector Sub-tabs */}
        <div className="p-2 bg-[var(--erp-surface-2)] border-b border-[var(--erp-border)] flex flex-wrap gap-1.5 text-xs">
          {REPORT_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveReport(t.id)}
              className={`px-3 py-1.5 font-semibold cursor-pointer transition-colors ${
                activeReport === t.id
                  ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                  : 'bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] text-[var(--erp-text-muted)] hover:text-[var(--erp-text)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Dynamic Report Filters */}
        <div className="px-4 py-2.5 bg-[var(--erp-surface)] border-b border-[var(--erp-border)] flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-1.5">
            <label className="font-semibold">من:</label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1 font-num"
            />
            <label className="font-semibold">إلى:</label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1 font-num"
            />
          </div>

          {(activeReport === 'fees' ||
            activeReport === 'customerSalesSummary' ||
            activeReport === 'customerSalesDetailed' ||
            activeReport === 'customerInvoices') && (
            <div className="w-60">
              <AutocompleteSelect
                size="sm"
                allowClear
                value={selectedCustomerId}
                onChange={setSelectedCustomerId}
                placeholder="كل العملاء..."
                options={customers.map((c) => ({
                  value: c.id,
                  label: `${c.code} — ${c.name}`,
                  keywords: `${c.code} ${c.name}`,
                }))}
              />
            </div>
          )}

          {(activeReport === 'supplierInvoicesSummary' || activeReport === 'supplierInvoicesDetailed') && (
            <div className="w-60">
              <AutocompleteSelect
                size="sm"
                allowClear
                value={selectedSupplierId}
                onChange={setSelectedSupplierId}
                placeholder="كل الموردين..."
                options={suppliers.map((s) => ({
                  value: s.id,
                  label: `${s.code} — ${s.name}`,
                  keywords: `${s.code} ${s.name}`,
                }))}
              />
            </div>
          )}
        </div>

        <div className="overflow-x-auto">{renderTable(false)}</div>
      </div>
    </div>
  );
};
