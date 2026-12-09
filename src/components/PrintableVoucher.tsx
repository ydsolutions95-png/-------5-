import React from 'react';
import { ConsignmentInvoice, InvoiceComputedTotals, InvoiceExpenseConfig, InvoiceExpenseKey } from '../types/accounting';
import { calculateInvoiceTotals, formatDateSlash, formatNum } from '../utils/format';
import { tafqeet } from '../utils/tafqeet';

export type InvoicePrintMode = 'invoice-photo' | 'detailed' | 'sheet-all';

function getExpLabel(configs: InvoiceExpenseConfig[] | undefined, key: InvoiceExpenseKey, fallback: string): string {
  return configs?.find((c) => c.key === key)?.name?.trim() || fallback;
}

function formatDateDMY(isoDate?: string): string {
  if (!isoDate) return '';
  const clean = isoDate.trim();
  const parts = clean.split(/[-/]/);
  if (parts.length === 3 && parts[0].length === 4) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return clean.replaceAll('-', '/');
}

export const AgencySealSvg: React.FC<{ className?: string }> = ({ className = 'w-16 h-16' }) => (
  <svg
    viewBox="0 0 120 120"
    className={className}
    aria-label="شعار الوكالة الزراعية"
  >
    <defs>
      <path id="sealBottomArc" d="M 20,62 A 40,40 0 0,0 100,62" />
      <path id="sealTopArc" d="M 22,56 A 38,38 0 0,1 98,56" />
    </defs>
    <circle cx="60" cy="60" r="55" fill="#F6F2E4" stroke="#8C7A3E" strokeWidth="2.5" />
    <circle cx="60" cy="60" r="50" fill="none" stroke="#3F6B35" strokeWidth="1.5" />
    <circle cx="60" cy="60" r="34" fill="#FFFFFF" stroke="#B6A364" strokeWidth="1.2" />

    <circle cx="60" cy="48" r="10" fill="#EAB308" opacity="0.85" />
    <path d="M32 66 Q48 54 62 64 T88 62 L88 76 Q60 86 32 76 Z" fill="#4D7C0F" />
    <path d="M34 70 Q52 60 86 68 L84 79 Q60 87 36 78 Z" fill="#2F5A28" />

    <path
      d="M36 73 C30 62, 32 45, 42 36 M84 73 C90 62, 88 45, 78 36"
      fill="none"
      stroke="#65A30D"
      strokeWidth="2.5"
      strokeLinecap="round"
    />
    <circle cx="35" cy="54" r="2.2" fill="#65A30D" />
    <circle cx="37" cy="45" r="2.2" fill="#65A30D" />
    <circle cx="85" cy="54" r="2.2" fill="#65A30D" />
    <circle cx="83" cy="45" r="2.2" fill="#65A30D" />

    <text fill="#1E3A2F" fontSize="8.5" fontWeight="700" textAnchor="middle">
      <textPath href="#sealTopArc" startOffset="50%">
        ابوبشير الطيري وهيثم ابو راس
      </textPath>
    </text>
    <text fill="#3F6B35" fontSize="8" fontWeight="700" textAnchor="middle">
      <textPath href="#sealBottomArc" startOffset="50%">
        لتسويق المنتجات الزراعية
      </textPath>
    </text>
  </svg>
);

export const ReportLetterhead: React.FC = () => {
  return (
    <div className="mb-3" dir="rtl">
      <div className="bg-[#E8EEF7] border-t border-b border-[#647A99] px-5 py-2.5 flex items-center justify-between gap-4">
        <div className="text-right min-w-[230px]">
          <h1 className="text-[17px] font-extrabold text-slate-900 leading-snug tracking-tight">
            ابوبشير الطيري وهيثم ابو راس
          </h1>
          <p className="text-[12px] font-bold text-slate-800 mt-0.5">
            لتسويق المنتجات الزراعية
          </p>
          <p className="text-[11px] font-num font-bold text-slate-800 mt-1" dir="ltr">
            770707576-774293339
          </p>
        </div>

        <div className="flex items-center justify-center shrink-0">
          <AgencySealSvg className="w-16 h-16" />
        </div>

        <div className="text-left min-w-[230px] self-end">
          <p className="text-[11px] font-num font-bold text-slate-800" dir="ltr">
            770707576-774293339
          </p>
        </div>
      </div>
      <div className="h-[2px] border-b border-[#647A99] mt-[2px]" />
    </div>
  );
};

interface PrintableSalesInvoiceProps {
  invoice: ConsignmentInvoice;
  totals: InvoiceComputedTotals;
  currencySymbol?: string;
  expenseConfigs?: InvoiceExpenseConfig[];
}

/**
 * Exact replica of the single sales invoice printout (فاتورة مبيعات مورد)
 * matching the attached photo layout.
 */
export const PrintableSalesInvoice: React.FC<PrintableSalesInvoiceProps> = ({
  invoice,
  totals,
  currencySymbol = 'ر.ي',
  expenseConfigs,
}) => {
  const afterCommission = totals.grossTotal - totals.appliedCommission;
  const alaykum = totals.totalExpenses + (Number(invoice.discounts) || 0);
  const showCurrencyBadge = invoice.currencyCode && invoice.currencyCode !== 'YER';

  return (
    <div
      className="bg-white text-slate-900 p-5 w-full max-w-[920px] mx-auto text-[12px] print-portrait-page"
      dir="rtl"
    >
      {/* Top Rounded Blue-Bordered Header */}
      <div className="border-[1.5px] border-[#5C8AD6] rounded-xl px-6 py-4 mb-3 flex items-center justify-between gap-4 bg-[#FAFBFD]">
        <div className="text-right min-w-[240px]">
          <h1 className="text-[19px] font-extrabold text-slate-900 leading-snug">
            ابوبشير الطيري وهيثم ابو راس
          </h1>
          <p className="text-[13px] font-bold text-slate-800 mt-1 pr-6">
            لتسويق المنتجات الزراعية
          </p>
        </div>

        <div className="flex items-center justify-center shrink-0">
          <AgencySealSvg className="w-16 h-16" />
        </div>

        <div className="min-w-[220px]" />
      </div>

      {/* Metadata Row 1: Type + Invoice Number + Date */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <div className="flex items-center gap-2 flex-1 min-w-[260px]">
          <span className="font-bold text-slate-800 whitespace-nowrap">النوع :</span>
          <div className="flex-1 border border-slate-500 rounded-md px-4 py-1 bg-white flex items-center justify-between font-bold text-slate-900">
            <span>فاتورة مبيعات مورد</span>
            <span>{invoice.saleType}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 min-w-[190px]">
          <span className="font-bold text-slate-800 whitespace-nowrap">رقم الفاتورة</span>
          <div className="flex-1 border border-slate-500 rounded-md px-4 py-1 bg-white text-center font-num font-bold text-slate-900">
            {invoice.refNo}
          </div>
        </div>

        <div className="flex items-center gap-2 min-w-[185px]">
          <span className="font-bold text-slate-800 whitespace-nowrap">التاريخ :</span>
          <div className="flex-1 border border-slate-500 rounded-md px-4 py-1 bg-white text-center font-num font-bold text-slate-900">
            {formatDateSlash(invoice.date)}
          </div>
        </div>
      </div>

      {/* Metadata Row 2: Supplier */}
      <div className="border border-slate-500 rounded-md px-4 py-1.5 mb-2.5 bg-white flex items-center gap-4">
        <span className="font-bold text-slate-800 whitespace-nowrap">المورد :</span>
        <span className="font-bold text-slate-900 text-[13px]">
          {invoice.supplierName || '—'}
        </span>
      </div>

      {/* 6-Column Breakdown Table matching photo column order (Left-to-Right: رقم | الوصف | الوحدة | الكمية | السعر | الإجمالي) */}
      <div className="mb-2.5" dir="ltr">
        {/* Column Header Pill Bar */}
        <div className="border border-slate-500 rounded-md bg-[#ECEFF3] grid grid-cols-12 text-[12px] font-bold text-slate-900 mb-1 overflow-hidden">
          <div className="col-span-1 border-r border-slate-500 py-1 text-center">رقم</div>
          <div className="col-span-5 border-r border-slate-500 py-1 text-center">الوصف</div>
          <div className="col-span-1 border-r border-slate-500 py-1 text-center">الوحدة</div>
          <div className="col-span-1 border-r border-slate-500 py-1 text-center">الكمية</div>
          <div className="col-span-2 border-r border-slate-500 py-1 text-center">السعر</div>
          <div className="col-span-2 py-1 text-center">الإجمالي</div>
        </div>

        {/* Table Body Rounded Container */}
        <div className="border border-slate-500 rounded-md bg-white overflow-hidden">
          {totals.breakdown.length > 0 ? (
            totals.breakdown.map((row, idx) => (
              <div
                key={`${row.item}-${row.price}-${idx}`}
                className="grid grid-cols-12 text-[12px] text-slate-900 border-b last:border-b-0 border-slate-200"
              >
                <div className="col-span-1 border-r border-slate-300 py-1 text-center font-num">
                  {idx + 1}
                </div>
                <div className="col-span-5 border-r border-slate-300 py-1 px-4 text-center font-medium">
                  {row.item}
                </div>
                <div className="col-span-1 border-r border-slate-300 py-1 text-center">
                  {invoice.unit}
                </div>
                <div className="col-span-1 border-r border-slate-300 py-1 text-center font-num font-semibold">
                  {formatNum(row.qty)}
                </div>
                <div className="col-span-2 border-r border-slate-300 py-1 px-3 text-center font-num font-semibold">
                  {formatNum(row.price)}
                </div>
                <div className="col-span-2 py-1 px-3 text-center font-num font-bold">
                  {formatNum(row.amount)}
                </div>
              </div>
            ))
          ) : (
            <div className="py-5 text-center text-slate-400 text-xs">
              لا توجد مبيعات مسجلة في هذه الفاتورة
            </div>
          )}
        </div>
      </div>

      {/* Bottom Summary Area (Right: Totals stack + Qty box | Center: Big Blue Balance | Left: Expenses stack) */}
      <div className="grid grid-cols-12 gap-3 items-start" dir="ltr">
        {/* Left side in visual layout: 6 Expense Rows */}
        <div className="col-span-4 space-y-1.5">
          {[
            { label: getExpLabel(expenseConfigs, 'bags', 'اكياس'), value: invoice.expenses.bags },
            { label: getExpLabel(expenseConfigs, 'gate', 'بوابة'), value: invoice.expenses.gate },
            { label: getExpLabel(expenseConfigs, 'labor', 'عمال'), value: invoice.expenses.labor },
            { label: getExpLabel(expenseConfigs, 'cashAdvance', 'نقد'), value: invoice.expenses.cashAdvance },
            { label: getExpLabel(expenseConfigs, 'guard', 'حراسة'), value: invoice.expenses.guard },
            { label: 'إجمالي', value: totals.totalExpenses },
          ].map((exp) => (
            <div key={exp.label} className="grid grid-cols-12 gap-1.5 items-center">
              <div className="col-span-5 border border-slate-500 rounded-md bg-[#F2F4F7] py-1 text-center font-bold text-slate-800 text-[11px]">
                {exp.label}
              </div>
              <div className="col-span-7 border border-slate-500 rounded-md bg-white py-1 px-2 text-center font-num font-semibold text-slate-900">
                {formatNum(exp.value)}
              </div>
            </div>
          ))}
        </div>

        {/* Center: Big Underlined Blue Balance */}
        <div className="col-span-3 flex flex-col items-center justify-center pt-10">
          <div className="text-[22px] font-num font-extrabold text-[#1E40AF] underline decoration-2 underline-offset-4">
            {formatNum(totals.remainingBalance)}
          </div>
          {showCurrencyBadge && (
            <span className="text-[11px] font-bold text-slate-600 mt-1">
              {currencySymbol}
            </span>
          )}
        </div>

        {/* Right side in visual layout: Qty total box + Financial Totals Stack + Bottom Remaining */}
        <div className="col-span-5 space-y-1.5">
          {/* Top 5 rows with Qty Box aligned on the left of المجموع */}
          <div className="space-y-1.5">
            <div className="grid grid-cols-12 gap-1.5 items-center">
              <div className="col-span-3 border border-slate-500 rounded-md bg-white py-1 text-center font-num font-bold text-slate-900">
                {formatNum(totals.totalQty)}
              </div>
              <div className="col-span-4 border border-slate-500 rounded-md bg-[#F2F4F7] py-1 text-center font-bold text-slate-800 text-[11px]">
                المجموع
              </div>
              <div className="col-span-5 border border-slate-500 rounded-md bg-white py-1 px-2 text-center font-num font-bold text-slate-900 underline underline-offset-2">
                {formatNum(totals.grossTotal)}
              </div>
            </div>

            {[
              { label: 'عمولة', value: totals.appliedCommission, underline: false },
              { label: 'الباقي', value: afterCommission, underline: false },
              { label: 'عليكم', value: alaykum, underline: false },
              { label: 'مسلم', value: invoice.paid, underline: false },
            ].map((item) => (
              <div key={item.label} className="grid grid-cols-12 gap-1.5 items-center">
                <div className="col-span-3" />
                <div className="col-span-4 border border-slate-500 rounded-md bg-[#F2F4F7] py-1 text-center font-bold text-slate-800 text-[11px]">
                  {item.label}
                </div>
                <div className="col-span-5 border border-slate-500 rounded-md bg-white py-1 px-2 text-center font-num font-bold text-slate-900">
                  {formatNum(item.value)}
                </div>
              </div>
            ))}
          </div>

          {/* Bottom Final Remaining Bar */}
          <div className="border border-slate-500 rounded-md bg-[#F8FAFC] grid grid-cols-12 items-center overflow-hidden">
            <div className="col-span-3 py-1 px-2 text-center text-[10px] text-slate-500 truncate">
              {invoice.driver ? `السائق: ${invoice.driver}` : ''}
            </div>
            <div className="col-span-4 border-x border-slate-400 bg-[#F2F4F7] py-1 text-center font-bold text-slate-800 text-[11px]">
              الباقي
            </div>
            <div className="col-span-5 bg-white py-1 px-2 text-center font-num font-extrabold text-slate-900 underline underline-offset-2">
              {formatNum(totals.remainingBalance)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface PrintableSuppliersReportProps {
  invoices: ConsignmentInvoice[];
  fromDate?: string;
  toDate?: string;
  title?: string;
}

export const PrintableSuppliersReport: React.FC<PrintableSuppliersReportProps> = ({
  invoices,
  fromDate,
  toDate,
  title = 'فواتير الموردين',
}) => {
  const sortedDates = invoices
    .map((i) => i.date)
    .filter(Boolean)
    .sort();

  const periodStart = fromDate || sortedDates[0] || '';
  const periodEnd = toDate || sortedDates[sortedDates.length - 1] || periodStart;

  const rows = invoices.map((inv) => {
    const t = calculateInvoiceTotals(inv);
    const alaykum = t.totalExpenses + (Number(inv.discounts) || 0);
    return {
      inv,
      cashAmount: t.cashAmount,
      creditAmount: t.creditAmount,
      grossTotal: t.grossTotal,
      commission: t.appliedCommission,
      bags: Number(inv.expenses.bags) || 0,
      gate: Number(inv.expenses.gate) || 0,
      labor: Number(inv.expenses.labor) || 0,
      guard: Number(inv.expenses.guard) || 0,
      alaykum,
      paid: Number(inv.paid) || 0,
      remaining: t.remainingBalance,
    };
  });

  const totals = rows.reduce(
    (acc, r) => ({
      cashAmount: acc.cashAmount + r.cashAmount,
      creditAmount: acc.creditAmount + r.creditAmount,
      grossTotal: acc.grossTotal + r.grossTotal,
      commission: acc.commission + r.commission,
      bags: acc.bags + r.bags,
      gate: acc.gate + r.gate,
      labor: acc.labor + r.labor,
      guard: acc.guard + r.guard,
      alaykum: acc.alaykum + r.alaykum,
      paid: acc.paid + r.paid,
      remaining: acc.remaining + r.remaining,
    }),
    {
      cashAmount: 0,
      creditAmount: 0,
      grossTotal: 0,
      commission: 0,
      bags: 0,
      gate: 0,
      labor: 0,
      guard: 0,
      alaykum: 0,
      paid: 0,
      remaining: 0,
    }
  );

  return (
    <div
      className="bg-white text-slate-900 p-4 w-full max-w-[1200px] mx-auto text-[11px] print-landscape-page"
      dir="rtl"
    >
      <ReportLetterhead />

      <div className="flex flex-col items-center justify-center mb-3">
        <div className="border border-slate-600 rounded px-20 py-1 bg-white">
          <h2 className="text-[14px] font-bold text-slate-900 tracking-wide">{title}</h2>
        </div>
        {(periodStart || periodEnd) && (
          <div className="mt-1.5 text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
            <span>للفترة :</span>
            <span className="font-num" dir="ltr">
              {formatDateDMY(periodStart)} - {formatDateDMY(periodEnd)}
            </span>
          </div>
        )}
      </div>

      <table className="w-full border-collapse border border-slate-500 text-[10px]">
        <thead>
          <tr className="bg-[#DDE4EE] text-slate-900 font-bold">
            <th className="border border-slate-500 px-1 py-1.5 text-center whitespace-nowrap">رقم المستند</th>
            <th className="border border-slate-500 px-1.5 py-1.5 text-center whitespace-nowrap">المورد</th>
            <th className="border border-slate-500 px-1 py-1.5 text-center whitespace-nowrap">نقد</th>
            <th className="border border-slate-500 px-1 py-1.5 text-center whitespace-nowrap">اجل</th>
            <th className="border border-slate-500 px-1 py-1.5 text-center whitespace-nowrap">الإجمالي</th>
            <th className="border border-slate-500 px-1 py-1.5 text-center whitespace-nowrap">عمولة</th>
            <th className="border border-slate-500 px-1 py-1.5 text-center whitespace-nowrap">اكياس</th>
            <th className="border border-slate-500 px-1 py-1.5 text-center whitespace-nowrap">بوابة</th>
            <th className="border border-slate-500 px-1 py-1.5 text-center whitespace-nowrap">عمال</th>
            <th className="border border-slate-500 px-1 py-1.5 text-center whitespace-nowrap">حراسة</th>
            <th className="border border-slate-500 px-1 py-1.5 text-center whitespace-nowrap">عليكم</th>
            <th className="border border-slate-500 px-1 py-1.5 text-center whitespace-nowrap">المدفوع</th>
            <th className="border border-slate-500 px-1 py-1.5 text-center whitespace-nowrap">الباقي</th>
            <th className="border border-slate-500 px-1.5 py-1.5 text-center whitespace-nowrap">المندوب</th>
            <th className="border border-slate-500 px-1 py-1.5 text-center whitespace-nowrap">التاريخ</th>
            <th className="border border-slate-500 px-1.5 py-1.5 text-center whitespace-nowrap">الصنف</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, idx) => (
            <tr
              key={r.inv.id}
              className={idx % 2 === 0 ? 'bg-white' : 'bg-[#F3F6FA]'}
            >
              <td className="border border-slate-400 px-1 py-1 text-center font-num font-semibold text-slate-900">
                {r.inv.refNo}
              </td>
              <td className="border border-slate-400 px-1.5 py-1 text-right font-medium text-slate-900 whitespace-nowrap">
                {r.inv.supplierName || '—'}
              </td>
              <td className="border border-slate-400 px-1 py-1 text-left font-num">
                {formatNum(r.cashAmount)}
              </td>
              <td className="border border-slate-400 px-1 py-1 text-left font-num">
                {formatNum(r.creditAmount)}
              </td>
              <td className="border border-slate-400 px-1 py-1 text-left font-num font-semibold">
                {formatNum(r.grossTotal)}
              </td>
              <td className="border border-slate-400 px-1 py-1 text-left font-num">
                {formatNum(r.commission)}
              </td>
              <td className="border border-slate-400 px-1 py-1 text-left font-num">
                {formatNum(r.bags)}
              </td>
              <td className="border border-slate-400 px-1 py-1 text-left font-num">
                {formatNum(r.gate)}
              </td>
              <td className="border border-slate-400 px-1 py-1 text-left font-num">
                {formatNum(r.labor)}
              </td>
              <td className="border border-slate-400 px-1 py-1 text-left font-num">
                {formatNum(r.guard)}
              </td>
              <td className="border border-slate-400 px-1 py-1 text-left font-num">
                {formatNum(r.alaykum)}
              </td>
              <td className="border border-slate-400 px-1 py-1 text-left font-num">
                {formatNum(r.paid)}
              </td>
              <td className="border border-slate-400 px-1 py-1 text-left font-num font-bold">
                {formatNum(r.remaining)}
              </td>
              <td className="border border-slate-400 px-1.5 py-1 text-right whitespace-nowrap">
                {r.inv.repName || '—'}
              </td>
              <td className="border border-slate-400 px-1 py-1 text-center font-num whitespace-nowrap">
                {formatDateSlash(r.inv.date)}
              </td>
              <td className="border border-slate-400 px-1.5 py-1 text-center whitespace-nowrap">
                {r.inv.defaultItem || '—'}
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={16} className="border border-slate-400 py-6 text-center text-slate-500">
                لا توجد فواتير مطابقة للفترة المحددة
              </td>
            </tr>
          )}
        </tbody>
        {rows.length > 0 && (
          <tfoot>
            <tr className="bg-[#DDE4EE] font-bold text-slate-900">
              <td colSpan={2} className="border border-slate-500 px-2 py-1.5 text-center">
                الإجمالي ({rows.length})
              </td>
              <td className="border border-slate-500 px-1 py-1.5 text-left font-num">
                {formatNum(totals.cashAmount)}
              </td>
              <td className="border border-slate-500 px-1 py-1.5 text-left font-num">
                {formatNum(totals.creditAmount)}
              </td>
              <td className="border border-slate-500 px-1 py-1.5 text-left font-num">
                {formatNum(totals.grossTotal)}
              </td>
              <td className="border border-slate-500 px-1 py-1.5 text-left font-num">
                {formatNum(totals.commission)}
              </td>
              <td className="border border-slate-500 px-1 py-1.5 text-left font-num">
                {formatNum(totals.bags)}
              </td>
              <td className="border border-slate-500 px-1 py-1.5 text-left font-num">
                {formatNum(totals.gate)}
              </td>
              <td className="border border-slate-500 px-1 py-1.5 text-left font-num">
                {formatNum(totals.labor)}
              </td>
              <td className="border border-slate-500 px-1 py-1.5 text-left font-num">
                {formatNum(totals.guard)}
              </td>
              <td className="border border-slate-500 px-1 py-1.5 text-left font-num">
                {formatNum(totals.alaykum)}
              </td>
              <td className="border border-slate-500 px-1 py-1.5 text-left font-num">
                {formatNum(totals.paid)}
              </td>
              <td className="border border-slate-500 px-1 py-1.5 text-left font-num">
                {formatNum(totals.remaining)}
              </td>
              <td colSpan={3} className="border border-slate-500 px-2 py-1.5 text-center text-[10px]">
                فقط: {tafqeet(totals.remaining)}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
};

interface PrintableVoucherProps {
  invoice: ConsignmentInvoice;
  totals: InvoiceComputedTotals;
  cashboxName: string;
  currencyName?: string;
  currencySymbol?: string;
  expenseConfigs?: InvoiceExpenseConfig[];
}

export const PrintableVoucher: React.FC<PrintableVoucherProps> = ({
  invoice,
  totals,
  cashboxName,
  currencyName = 'ريال يمني',
  currencySymbol = 'ر.ي',
  expenseConfigs,
}) => {
  const rate = invoice.exchangeRate ?? 1;
  const invCurCode = invoice.currencyCode || 'YER';
  const unifiedRows = [
    ...invoice.cashSales
      .filter((r) => r.qty > 0 || r.price > 0)
      .map((r, i) => ({
        id: r.id,
        order: r.order ?? i,
        saleKind: 'نقد' as const,
        accountName: r.repName,
        item: r.item,
        qty: r.qty,
        price: r.price,
        fees: 0,
        currencyCode: r.currencyCode || invCurCode,
        exchangeRate: r.exchangeRate ?? rate,
        date: r.date,
      })),
    ...invoice.creditSales
      .filter((r) => r.qty > 0 || r.price > 0)
      .map((r, i) => ({
        id: r.id,
        order: r.order ?? 10000 + i,
        saleKind: 'اجل' as const,
        accountName: r.customerName,
        item: r.item,
        qty: r.qty,
        price: r.price,
        fees: r.fees,
        currencyCode: r.currencyCode || invCurCode,
        exchangeRate: r.exchangeRate ?? rate,
        date: r.date,
      })),
  ].sort((a, b) => a.order - b.order);

  return (
    <div
      className="bg-white text-slate-900 p-5 w-full max-w-[1160px] mx-auto text-xs leading-relaxed print-portrait-page"
      dir="rtl"
    >
      <ReportLetterhead />

      <div className="flex flex-col items-center justify-center mb-3">
        <div className="border border-slate-600 rounded px-14 py-1 bg-white">
          <h2 className="text-[14px] font-bold text-slate-900">
            تفصيل مبيعات فاتورة مورد رقم {invoice.refNo}
          </h2>
        </div>
        <div className="mt-1 text-[11px] font-semibold text-slate-700">
          {invoice.center} · العملة: {currencyName} ({currencySymbol})
          {rate !== 1 ? ` · سعر الصرف: ${formatNum(rate)}` : ''}
          {' · '}القيد: <span className="font-num">{invoice.entryNo}</span>
          {' · '}التاريخ: <span className="font-num">{formatDateSlash(invoice.date)}</span>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-3 border border-slate-400 bg-[#F8FAFC] p-2.5 mb-3">
        <div>
          <span className="text-slate-500 block">المورد (المزارع)</span>
          <span className="font-bold text-sm text-[#0F294A]">{invoice.supplierName || '—'}</span>
        </div>
        <div>
          <span className="text-slate-500 block">رقم الحساب / المرجع</span>
          <span className="font-num font-semibold">{invoice.accountNo || '—'} · {invoice.externalRef || '—'}</span>
        </div>
        <div>
          <span className="text-slate-500 block">المندوب / الصنف</span>
          <span className="font-semibold">{invoice.repName || '—'} · {invoice.defaultItem} ({invoice.unit})</span>
        </div>
        <div>
          <span className="text-slate-500 block">الحالة / الصندوق</span>
          <span className="font-semibold">
            {invoice.isPosted ? 'مرحلة' : invoice.isPending ? 'معلقة' : 'مسودة'} · {cashboxName}
          </span>
        </div>
      </div>

      <div className="mb-3">
        <h3 className="font-bold text-[#0F294A] border-b border-slate-400 pb-1 mb-1.5">
          تفاصيل المبيعات (نقد وآجل) — إجمالي {formatNum(totals.totalQty)} {invoice.unit}
        </h3>
        <table className="w-full border-collapse border border-slate-500 text-[11px]">
          <thead>
            <tr className="bg-[#DDE4EE] text-slate-900">
              <th className="border border-slate-500 px-1.5 py-1 text-center">م</th>
              <th className="border border-slate-500 px-1.5 py-1 text-right">الصنف</th>
              <th className="border border-slate-500 px-1.5 py-1 text-center">العدد</th>
              <th className="border border-slate-500 px-1.5 py-1 text-center">السعر</th>
              <th className="border border-slate-500 px-1.5 py-1 text-left">المبلغ ({currencySymbol})</th>
              <th className="border border-slate-500 px-1.5 py-1 text-center">النوع</th>
              <th className="border border-slate-500 px-1.5 py-1 text-right">الحساب (الدلال / العميل)</th>
              <th className="border border-slate-500 px-1.5 py-1 text-center">الرسوم</th>
              <th className="border border-slate-500 px-1.5 py-1 text-center">التاريخ</th>
            </tr>
          </thead>
          <tbody>
            {unifiedRows.map((row, idx) => {
              const convertedAmt = ((row.qty * row.price) * row.exchangeRate) / (rate || 1);
              const isDiffCur = row.currencyCode !== invCurCode || row.exchangeRate !== rate;
              return (
                <tr key={row.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-[#F3F6FA]'}>
                  <td className="border border-slate-400 px-1.5 py-1 text-center font-num">{idx + 1}</td>
                  <td className="border border-slate-400 px-1.5 py-1">{row.item}</td>
                  <td className="border border-slate-400 px-1.5 py-1 text-center font-num">{formatNum(row.qty)}</td>
                  <td className="border border-slate-400 px-1.5 py-1 text-center font-num">
                    {formatNum(row.price)}
                    {isDiffCur && (
                      <span className="block text-[9px] text-slate-500">{row.currencyCode}</span>
                    )}
                  </td>
                  <td className="border border-slate-400 px-1.5 py-1 text-left font-num font-semibold">
                    {formatNum(convertedAmt)}
                    {isDiffCur && (
                      <span className="block text-[9px] text-slate-500 font-normal">
                        ({formatNum(row.qty * row.price)} {row.currencyCode})
                      </span>
                    )}
                  </td>
                  <td className="border border-slate-400 px-1.5 py-1 text-center font-semibold">
                    {row.saleKind}
                  </td>
                  <td className="border border-slate-400 px-1.5 py-1">{row.accountName}</td>
                  <td className="border border-slate-400 px-1.5 py-1 text-center font-num">{formatNum(row.fees)}</td>
                  <td className="border border-slate-400 px-1.5 py-1 text-center font-num">
                    {formatDateSlash(row.date)}
                  </td>
                </tr>
              );
            })}
            {unifiedRows.length === 0 && (
              <tr>
                <td colSpan={9} className="border border-slate-400 py-3 text-center text-slate-400">
                  لا توجد مبيعات مسجلة
                </td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="bg-slate-50 font-semibold">
              <td colSpan={2} className="border border-slate-400 px-1.5 py-1">
                إجمالي النقد
              </td>
              <td className="border border-slate-400 px-1.5 py-1 text-center font-num">{formatNum(totals.cashQty)}</td>
              <td className="border border-slate-400 px-1.5 py-1"></td>
              <td className="border border-slate-400 px-1.5 py-1 text-left font-num">{formatNum(totals.cashAmount)}</td>
              <td colSpan={2} className="border border-slate-400 px-1.5 py-1 text-[10px]">
                {tafqeet(totals.cashAmount, currencyName)}
              </td>
              <td className="border border-slate-400 px-1.5 py-1 text-center font-num">0</td>
              <td className="border border-slate-400 px-1.5 py-1"></td>
            </tr>
            <tr className="bg-slate-50 font-semibold">
              <td colSpan={2} className="border border-slate-400 px-1.5 py-1">
                إجمالي الآجل
              </td>
              <td className="border border-slate-400 px-1.5 py-1 text-center font-num">{formatNum(totals.creditQty)}</td>
              <td className="border border-slate-400 px-1.5 py-1"></td>
              <td className="border border-slate-400 px-1.5 py-1 text-left font-num">{formatNum(totals.creditAmount)}</td>
              <td colSpan={2} className="border border-slate-400 px-1.5 py-1 text-[10px]">
                {tafqeet(totals.creditAmount, currencyName)}
              </td>
              <td className="border border-slate-400 px-1.5 py-1 text-center font-num">{formatNum(totals.creditFees)}</td>
              <td className="border border-slate-400 px-1.5 py-1"></td>
            </tr>
            <tr className="bg-[#DDE4EE] font-bold text-slate-900">
              <td colSpan={2} className="border border-slate-500 px-1.5 py-1">
                الإجمالي الكلي
              </td>
              <td className="border border-slate-500 px-1.5 py-1 text-center font-num">{formatNum(totals.totalQty)}</td>
              <td className="border border-slate-500 px-1.5 py-1"></td>
              <td className="border border-slate-500 px-1.5 py-1 text-left font-num">{formatNum(totals.grossTotal)}</td>
              <td colSpan={2} className="border border-slate-500 px-1.5 py-1 text-[10px]">
                {tafqeet(totals.grossTotal, currencyName)}
              </td>
              <td className="border border-slate-500 px-1.5 py-1 text-center font-num">{formatNum(totals.creditFees)}</td>
              <td className="border border-slate-500 px-1.5 py-1"></td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="grid grid-cols-2 gap-4 border-t border-slate-400 pt-3">
        <div>
          <h3 className="font-bold text-[#0F294A] mb-1.5">ملخص الأصناف والأسعار</h3>
          <table className="w-full border-collapse border border-slate-400 text-[11px]">
            <thead>
              <tr className="bg-[#DDE4EE]">
                <th className="border border-slate-400 px-2 py-1 text-center">م</th>
                <th className="border border-slate-400 px-2 py-1">الصنف</th>
                <th className="border border-slate-400 px-2 py-1 text-center">العدد</th>
                <th className="border border-slate-400 px-2 py-1 text-center">السعر</th>
                <th className="border border-slate-400 px-2 py-1 text-left">المبلغ</th>
              </tr>
            </thead>
            <tbody>
              {totals.breakdown.map((b, i) => (
                <tr key={`${b.item}-${b.price}`}>
                  <td className="border border-slate-400 px-2 py-1 text-center font-num">{i + 1}</td>
                  <td className="border border-slate-400 px-2 py-1">{b.item}</td>
                  <td className="border border-slate-400 px-2 py-1 text-center font-num">{formatNum(b.qty)}</td>
                  <td className="border border-slate-400 px-2 py-1 text-center font-num">{formatNum(b.price)}</td>
                  <td className="border border-slate-400 px-2 py-1 text-left font-num">{formatNum(b.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="border border-slate-400 p-3 bg-[#F8FAFC] space-y-1.5 font-num">
          <div className="flex justify-between">
            <span>إجمالي المبيعات ({formatNum(totals.totalQty)} {invoice.unit}):</span>
            <span className="font-bold">{formatNum(totals.grossTotal)} {currencySymbol}</span>
          </div>
          <div className="flex justify-between text-slate-700">
            <span>عمولة الوكالة ({invoice.commissionRate}%):</span>
            <span>- {formatNum(totals.appliedCommission)} {currencySymbol}</span>
          </div>
          <div className="flex justify-between text-slate-700">
            <span>
              مصاريف ({getExpLabel(expenseConfigs, 'bags', 'أكياس')} {formatNum(invoice.expenses.bags)} · {getExpLabel(expenseConfigs, 'labor', 'عمال')} {formatNum(invoice.expenses.labor)} · {getExpLabel(expenseConfigs, 'gate', 'بوابة')} {formatNum(invoice.expenses.gate)} · {getExpLabel(expenseConfigs, 'cashAdvance', 'نقد')} {formatNum(invoice.expenses.cashAdvance)} · {getExpLabel(expenseConfigs, 'guard', 'حراسة')} {formatNum(invoice.expenses.guard)}):
            </span>
            <span>- {formatNum(totals.totalExpenses)} {currencySymbol}</span>
          </div>
          <div className="flex justify-between text-slate-700">
            <span>الخصميات:</span>
            <span>- {formatNum(invoice.discounts)} {currencySymbol}</span>
          </div>
          <div className="flex justify-between border-t border-slate-300 pt-1.5 font-bold text-sm text-[#0F294A]">
            <span>الصافي المستحق للمورد:</span>
            <span>{formatNum(totals.netPayable)} {currencySymbol}</span>
          </div>
          <div className="flex justify-between text-slate-700">
            <span>المسلم (المدفوع):</span>
            <span>{formatNum(invoice.paid)} {currencySymbol}</span>
          </div>
          <div className="flex justify-between border-t border-slate-300 pt-1 font-bold text-sm">
            <span>الباقي للمورد:</span>
            <span>{formatNum(totals.remainingBalance)} {currencySymbol}</span>
          </div>
          {rate !== 1 && (
            <div className="flex justify-between text-[11px] text-slate-600 pt-0.5">
              <span>المعادل بالعملة الافتراضية (ريال يمني):</span>
              <span className="font-bold">{formatNum(totals.remainingBalance * rate)} ر.ي</span>
            </div>
          )}
          <p className="text-[11px] text-slate-600 pt-1 font-sans">
            فقط: {tafqeet(totals.remainingBalance, currencyName)} لا غير
          </p>
        </div>
      </div>

      <div className="flex justify-between items-center mt-6 pt-3 border-t border-slate-400 text-slate-700">
        <div>السائق: {invoice.driver || '....................'}</div>
        <div>توقيع المحاسب: ....................</div>
        <div>توقيع المورد: ....................</div>
      </div>
    </div>
  );
};

export {
  PrintableCashVoucher,
  type PrintableCashVoucherLine,
  type PrintableCashVoucherProps,
} from './PrintableCashVoucher';


