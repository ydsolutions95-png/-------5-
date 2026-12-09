import React, { useState } from 'react';
import { ArrowLeftRight, Calculator, CheckCircle2, Lock, Unlock } from 'lucide-react';
import {
  Cashbox,
  CashboxSession,
  CashboxTransfer,
  Currency,
} from '../types/accounting';
import { formatDateSlash, formatNum } from '../utils/format';
import { AutocompleteSelect } from './ui/AutocompleteSelect';

interface CashboxOperationsPanelProps {
  cashboxes: Cashbox[];
  currencies: Currency[];
  sessions: CashboxSession[];
  transfers: CashboxTransfer[];
  cashboxBalances: Map<string, { opening: number; totalIn: number; totalOut: number; balance: number }>;
  onOpenSession: (cashboxId: string, date: string, notes: string) => void;
  onCloseSession: (sessionId: string, countedBalance: number, notes: string) => void;
  onCreateTransfer: (payload: {
    fromCashboxId: string;
    toCashboxId: string;
    amount: number;
    currencyCode: string;
    exchangeRate: number;
    date: string;
    notes: string;
  }) => { ok: boolean; message?: string };
}

export const CashboxOperationsPanel: React.FC<CashboxOperationsPanelProps> = ({
  cashboxes,
  currencies,
  sessions,
  transfers,
  cashboxBalances,
  onOpenSession,
  onCloseSession,
  onCreateTransfer,
}) => {
  const [selectedCbId, setSelectedCbId] = useState(cashboxes[0]?.id ?? 'cb-1');
  const [sessionDate, setSessionDate] = useState('2026-06-28');
  const [sessionNotes, setSessionNotes] = useState('');
  const [countedMap, setCountedMap] = useState<Record<string, string>>({});

  // Transfer form
  const [fromCb, setFromCb] = useState(cashboxes[0]?.id ?? 'cb-1');
  const [toCb, setToCb] = useState(cashboxes[1]?.id ?? cashboxes[0]?.id ?? 'cb-2');
  const [trAmount, setTrAmount] = useState('');
  const [trCurrency, setTrCurrency] = useState('YER');
  const [trDate, setTrDate] = useState('2026-06-28');
  const [trNotes, setTrNotes] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const curObj = currencies.find((c) => c.code === trCurrency) ?? currencies[0];

  return (
    <div className="space-y-4">
      {msg && (
        <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2 text-xs font-semibold flex justify-between">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg(null)} className="cursor-pointer">×</button>
        </div>
      )}

      {/* Cashbox Opening / Closing / Physical Count */}
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)]">
        <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2.5 text-xs font-bold flex items-center gap-2">
          <Calculator className="w-4 h-4 text-emerald-300" />
          <span>جلسات فتح وإغلاق الصندوق والجرد النقدي (العجز والزيادة)</span>
        </div>

        <div className="p-3 bg-[var(--erp-surface-2)] border-b border-[var(--erp-border)] flex flex-wrap items-end gap-3 text-xs">
          <div className="min-w-[200px]">
            <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الصندوق</label>
            <AutocompleteSelect
              size="sm"
              value={selectedCbId}
              onChange={setSelectedCbId}
              options={cashboxes.map((cb) => ({ value: cb.id, label: cb.name }))}
            />
          </div>
          <div>
            <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">تاريخ الوردية</label>
            <input
              type="date"
              value={sessionDate}
              onChange={(e) => setSessionDate(e.target.value)}
              className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-1.5 font-num"
            />
          </div>
          <div className="flex-1 min-w-[180px]">
            <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">ملاحظات</label>
            <input
              type="text"
              value={sessionNotes}
              onChange={(e) => setSessionNotes(e.target.value)}
              placeholder="مثال: الوردية المسائية..."
              className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-1.5"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              onOpenSession(selectedCbId, sessionDate, sessionNotes);
              setSessionNotes('');
              setMsg('تم فتح جلسة صندوق جديدة بالرصيد الدفتري الحالي.');
            }}
            className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 font-semibold cursor-pointer"
          >
            <Unlock className="w-3.5 h-3.5" />
            <span>فتح وردية صندوق</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)] border-b border-[var(--erp-border-strong)]">
              <tr>
                <th className="px-3 py-2 text-right">رقم الجلسة</th>
                <th className="px-3 py-2 text-right">الصندوق</th>
                <th className="px-3 py-2 text-center">التاريخ</th>
                <th className="px-3 py-2 text-left">الرصيد الدفتري المتوقع</th>
                <th className="px-3 py-2 text-center w-40">الجرد الفعلي</th>
                <th className="px-3 py-2 text-left">العجز / الزيادة</th>
                <th className="px-3 py-2 text-center">الحالة</th>
                <th className="px-3 py-2 text-center">إجراء</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => {
                const liveBal = cashboxBalances.get(s.cashboxId)?.balance ?? s.expectedBalance;
                const expected = s.status === 'open' ? liveBal : s.expectedBalance;
                const counted = s.status === 'open' ? Number(countedMap[s.id] ?? expected) : (s.countedBalance ?? expected);
                const variance = counted - expected;
                return (
                  <tr key={s.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                    <td className="px-3 py-2 font-num font-bold text-[var(--erp-brand-text)]">#{s.sessionNo}</td>
                    <td className="px-3 py-2 font-semibold text-[var(--erp-text)]">{s.cashboxName}</td>
                    <td className="px-3 py-2 text-center font-num">{formatDateSlash(s.date)}</td>
                    <td className="px-3 py-2 text-left font-num font-bold">{formatNum(expected)} ر.ي</td>
                    <td className="px-3 py-1.5 text-center">
                      {s.status === 'open' ? (
                        <input
                          type="number"
                          value={countedMap[s.id] ?? String(expected)}
                          onChange={(e) => setCountedMap((p) => ({ ...p, [s.id]: e.target.value }))}
                          className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2 py-1 font-num font-bold text-left"
                        />
                      ) : (
                        <span className="font-num font-bold">{formatNum(s.countedBalance)}</span>
                      )}
                    </td>
                    <td
                      className={`px-3 py-2 text-left font-num font-bold ${
                        variance === 0 ? 'text-emerald-700 dark:text-emerald-400' : variance < 0 ? 'text-red-700 dark:text-red-400' : 'text-blue-700 dark:text-blue-400'
                      }`}
                    >
                      {variance === 0 ? 'مطابق (0)' : `${variance > 0 ? '+' : ''}${formatNum(variance)}`}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <span
                        className={`px-2 py-0.5 font-semibold ${
                          s.status === 'open' ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300' : 'bg-[var(--erp-surface-3)] text-[var(--erp-text-muted)]'
                        }`}
                      >
                        {s.status === 'open' ? 'مفتوحة' : 'مغلقة'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-center">
                      {s.status === 'open' ? (
                        <button
                          type="button"
                          onClick={() => {
                            onCloseSession(s.id, counted, s.notes);
                            setMsg(`تم إغلاق الوردية #${s.sessionNo} وترحيل تسوية الفروقات إن وجدت.`);
                          }}
                          className="inline-flex items-center gap-1 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-3 py-1 cursor-pointer"
                        >
                          <Lock className="w-3 h-3" />
                          <span>إغلاق وجرد</span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>معتمد</span>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inter-Cashbox Transfers */}
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)]">
        <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2.5 text-xs font-bold flex items-center gap-2">
          <ArrowLeftRight className="w-4 h-4 text-emerald-300" />
          <span>التحويلات النقدية بين الصناديق (توليد قيد آلي مزدوج)</span>
        </div>

        <div className="p-3 bg-[var(--erp-surface-2)] border-b border-[var(--erp-border)] grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs items-end">
          <div>
            <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">من صندوق</label>
            <AutocompleteSelect
              size="sm"
              value={fromCb}
              onChange={setFromCb}
              options={cashboxes.map((cb) => ({ value: cb.id, label: cb.name }))}
            />
          </div>
          <div>
            <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">إلى صندوق</label>
            <AutocompleteSelect
              size="sm"
              value={toCb}
              onChange={setToCb}
              options={cashboxes.map((cb) => ({ value: cb.id, label: cb.name }))}
            />
          </div>
          <div>
            <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">المبلغ</label>
            <input
              type="number"
              min={0}
              value={trAmount}
              onChange={(e) => setTrAmount(e.target.value)}
              className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 font-num font-bold"
            />
          </div>
          <div>
            <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">العملة</label>
            <AutocompleteSelect
              size="sm"
              value={trCurrency}
              onChange={setTrCurrency}
              options={currencies.filter((c) => c.isActive).map((c) => ({ value: c.code, label: `${c.symbol} (${c.code})` }))}
            />
          </div>
          <div>
            <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">التاريخ</label>
            <input type="date" value={trDate} onChange={(e) => setTrDate(e.target.value)} className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 font-num" />
          </div>
          <button
            type="button"
            onClick={() => {
              const res = onCreateTransfer({
                fromCashboxId: fromCb,
                toCashboxId: toCb,
                amount: Number(trAmount) || 0,
                currencyCode: trCurrency,
                exchangeRate: curObj?.exchangeRate ?? 1,
                date: trDate,
                notes: trNotes.trim() || 'تحويل نقدي بين الصناديق',
              });
              setMsg(res.message ?? (res.ok ? 'تم تنفيذ التحويل وتوليد القيد المحاسبي بنجاح.' : 'تعذر التحويل'));
              if (res.ok) {
                setTrAmount('');
                setTrNotes('');
              }
            }}
            className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 font-semibold cursor-pointer"
          >
            ترحيل التحويل
          </button>
        </div>

        <table className="w-full text-xs border-collapse">
          <thead className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)] border-b border-[var(--erp-border-strong)]">
            <tr>
              <th className="px-3 py-2 text-right">رقم التحويل</th>
              <th className="px-3 py-2 text-center">التاريخ</th>
              <th className="px-3 py-2 text-right">من صندوق</th>
              <th className="px-3 py-2 text-right">إلى صندوق</th>
              <th className="px-3 py-2 text-left">المبلغ بالأساس</th>
              <th className="px-3 py-2 text-right">ملاحظات</th>
            </tr>
          </thead>
          <tbody>
            {transfers.map((t) => (
              <tr key={t.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                <td className="px-3 py-2 font-num font-bold text-[var(--erp-brand-text)]">#{t.transferNo}</td>
                <td className="px-3 py-2 text-center font-num">{formatDateSlash(t.date)}</td>
                <td className="px-3 py-2">{t.fromCashboxName}</td>
                <td className="px-3 py-2">{t.toCashboxName}</td>
                <td className="px-3 py-2 text-left font-num font-bold text-emerald-700 dark:text-emerald-400">{formatNum(t.baseAmount)} ر.ي</td>
                <td className="px-3 py-2 text-[var(--erp-text-muted)]">{t.notes}</td>
              </tr>
            ))}
            {transfers.length === 0 && (
              <tr>
                <td colSpan={6} className="py-6 text-center text-[var(--erp-text-soft)]">لا توجد تحويلات مسجلة بين الصناديق</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
