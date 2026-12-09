import React from 'react';
import { formatDateSlash, formatNum } from '../utils/format';
import { tafqeet } from '../utils/tafqeet';
import { ReportLetterhead } from './PrintableVoucher';

export interface PrintableCashVoucherLine {
  id: string;
  partyKindLabel: string;
  partyName: string;
  amount: number;
  currencySymbol: string;
  currencyCode: string;
  exchangeRate: number;
  baseAmount: number;
  refInvoiceNo?: number;
  notes: string;
}

export interface PrintableCashVoucherProps {
  voucherNo: number | string;
  type: 'receipt' | 'payment';
  date: string;
  cashboxName: string;
  generalNotes: string;
  defaultCurrencyName: string;
  defaultCurrencySymbol: string;
  lines: PrintableCashVoucherLine[];
}

export const PrintableCashVoucher: React.FC<PrintableCashVoucherProps> = ({
  voucherNo,
  type,
  date,
  cashboxName,
  generalNotes,
  defaultCurrencyName,
  defaultCurrencySymbol,
  lines,
}) => {
  const isMulti = lines.length > 1;
  const totalBase = lines.reduce((sum, l) => sum + l.baseAmount, 0);
  const titleText =
    type === 'receipt'
      ? isMulti
        ? 'سند قبض متعدد (وارد للصندوق)'
        : 'سند قبض نقدي (وارد للصندوق)'
      : isMulti
      ? 'سند صرف متعدد (صادر من الصندوق)'
      : 'سند صرف نقدي (صادر من الصندوق)';

  const currencyTotals = new Map<string, { symbol: string; amount: number }>();
  for (const l of lines) {
    const prev = currencyTotals.get(l.currencyCode) ?? { symbol: l.currencySymbol, amount: 0 };
    prev.amount += l.amount;
    currencyTotals.set(l.currencyCode, prev);
  }

  return (
    <div
      className="bg-white text-slate-900 p-6 w-full max-w-[920px] mx-auto text-[12px] print-portrait-page"
      dir="rtl"
    >
      <ReportLetterhead />

      {/* Title Banner */}
      <div className="text-center mb-4">
        <div className="inline-block border-y-2 border-[#0F294A] px-8 py-1.5 bg-[#F8FAFC]">
          <h2 className="text-base font-extrabold text-[#0F294A]">{titleText}</h2>
        </div>
      </div>

      {/* Metadata Box */}
      <div className="grid grid-cols-4 gap-3 border border-slate-400 bg-slate-50 p-3 mb-4 text-xs">
        <div>
          <span className="text-slate-500 block">رقم السند</span>
          <span className="font-num font-bold text-sm text-[#0F294A]">#{voucherNo}</span>
        </div>
        <div>
          <span className="text-slate-500 block">التاريخ</span>
          <span className="font-num font-bold">{formatDateSlash(date)}</span>
        </div>
        <div>
          <span className="text-slate-500 block">الصندوق</span>
          <span className="font-bold text-slate-900">{cashboxName}</span>
        </div>
        <div>
          <span className="text-slate-500 block">إجمالي المعادل ({defaultCurrencySymbol})</span>
          <span
            className={`font-num font-bold text-sm ${
              type === 'receipt' ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {formatNum(totalBase)} {defaultCurrencySymbol}
          </span>
        </div>
        {generalNotes && (
          <div className="col-span-4 border-t border-slate-300 pt-2">
            <span className="text-slate-500 font-semibold">البيان العام: </span>
            <span className="font-medium text-slate-800">{generalNotes}</span>
          </div>
        )}
      </div>

      {/* Lines Table */}
      <table className="w-full border-collapse border border-slate-400 text-xs mb-4">
        <thead>
          <tr className="bg-[#DDE4EE] text-slate-900">
            <th className="border border-slate-400 px-2 py-2 text-center w-10">م</th>
            <th className="border border-slate-400 px-2 py-2 text-right w-24">الجهة</th>
            <th className="border border-slate-400 px-2 py-2 text-right">اسم الطرف / الحساب</th>
            <th className="border border-slate-400 px-2 py-2 text-center w-20">مرجع فاتورة</th>
            <th className="border border-slate-400 px-2 py-2 text-right">البيان</th>
            <th className="border border-slate-400 px-2 py-2 text-center w-20">العملة</th>
            <th className="border border-slate-400 px-2 py-2 text-center w-20">الصرف</th>
            <th className="border border-slate-400 px-2 py-2 text-left w-28">المبلغ</th>
            <th className="border border-slate-400 px-2 py-2 text-left w-32">
              المعادل ({defaultCurrencySymbol})
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, idx) => (
            <tr key={l.id} className="hover:bg-slate-50">
              <td className="border border-slate-400 px-2 py-2 text-center font-num">{idx + 1}</td>
              <td className="border border-slate-400 px-2 py-2 text-slate-700">{l.partyKindLabel}</td>
              <td className="border border-slate-400 px-2 py-2 font-bold text-slate-900">
                {l.partyName}
              </td>
              <td className="border border-slate-400 px-2 py-2 text-center font-num text-slate-600">
                {l.refInvoiceNo ? `#${l.refInvoiceNo}` : '—'}
              </td>
              <td className="border border-slate-400 px-2 py-2 text-slate-700">{l.notes || '—'}</td>
              <td className="border border-slate-400 px-2 py-2 text-center font-semibold">
                {l.currencySymbol}
              </td>
              <td className="border border-slate-400 px-2 py-2 text-center font-num">
                {formatNum(l.exchangeRate)}
              </td>
              <td className="border border-slate-400 px-2 py-2 text-left font-num font-bold">
                {formatNum(l.amount)}
              </td>
              <td className="border border-slate-400 px-2 py-2 text-left font-num font-bold text-[#0F294A]">
                {formatNum(l.baseAmount)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-[#EEF3F9] font-bold">
            <td colSpan={7} className="border border-slate-400 px-3 py-2 text-right">
              إجمالي السند ({lines.length} {lines.length === 1 ? 'سطر' : 'سطور'})
              {currencyTotals.size > 1 && (
                <span className="font-normal text-slate-600 mr-2 font-num">
                  [
                  {Array.from(currencyTotals.entries())
                    .map(([code, v]) => `${formatNum(v.amount)} ${v.symbol} (${code})`)
                    .join(' + ')}
                  ]
                </span>
              )}
            </td>
            <td className="border border-slate-400 px-2 py-2 text-left font-num">
              {currencyTotals.size === 1
                ? `${formatNum(Array.from(currencyTotals.values())[0].amount)} ${
                    Array.from(currencyTotals.values())[0].symbol
                  }`
                : 'متعدد'}
            </td>
            <td className="border border-slate-400 px-2 py-2 text-left font-num text-sm text-[#0F294A]">
              {formatNum(totalBase)} {defaultCurrencySymbol}
            </td>
          </tr>
        </tfoot>
      </table>

      {/* Tafqeet Box */}
      <div className="border border-slate-400 bg-slate-50 px-3 py-2 mb-8 text-xs">
        <span className="font-bold text-[#0F294A]">المبلغ كتابةً: </span>
        <span className="font-semibold text-slate-800">
          فقط {tafqeet(totalBase, defaultCurrencyName)} لا غير
        </span>
      </div>

      {/* Signatures */}
      <div className="grid grid-cols-3 gap-6 pt-4 border-t border-slate-300 text-center text-xs text-slate-700">
        <div>
          <p className="font-bold mb-6">
            {type === 'receipt' ? 'توقيع المودع / المسلم' : 'توقيع المستلم'}
          </p>
          <p>..............................</p>
        </div>
        <div>
          <p className="font-bold mb-6">أمين الصندوق</p>
          <p>..............................</p>
        </div>
        <div>
          <p className="font-bold mb-6">المحاسب / الاعتماد</p>
          <p>..............................</p>
        </div>
      </div>
    </div>
  );
};
