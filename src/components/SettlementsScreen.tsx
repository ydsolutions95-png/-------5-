import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  HandCoins,
  Plus,
  Printer,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  Cashbox,
  ConsignmentInvoice,
  Currency,
  FarmerAdvance,
  FarmerSettlement,
  FarmerSupplier,
  SettlementAllocation,
  SystemSettings,
  Voucher,
} from '../types/accounting';
import {
  calculateInvoiceTotals,
  calculateSupplierBalance,
  formatDateSlash,
  formatNum,
  roundMoney,
} from '../utils/format';
import { tafqeet } from '../utils/tafqeet';
import { AutocompleteSelect } from './ui/AutocompleteSelect';

interface SettlementsScreenProps {
  suppliers: FarmerSupplier[];
  invoices: ConsignmentInvoice[];
  vouchers: Voucher[];
  settlements: FarmerSettlement[];
  farmerAdvances?: FarmerAdvance[];
  cashboxes: Cashbox[];
  currencies: Currency[];
  settings: SystemSettings;
  canReview?: boolean;
  canApprove: boolean;
  canPost: boolean;
  canReverse: boolean;
  canOverrideOverpay: boolean;
  onCreateSettlement: (settlement: Omit<FarmerSettlement, 'id' | 'settlementNo'>) => FarmerSettlement;
  onReviewSettlement?: (id: string) => void;
  onApproveSettlement: (id: string) => void;
  onPostSettlement: (id: string, advanceIdsToOffset?: string[]) => { ok: boolean; message?: string };
  onReverseSettlement: (id: string, reason: string) => void;
  onOpenInvoice: (id: string) => void;
}

export const SettlementsScreen: React.FC<SettlementsScreenProps> = ({
  suppliers,
  invoices,
  vouchers,
  settlements,
  farmerAdvances = [],
  cashboxes,
  currencies,
  settings,
  canReview = false,
  canApprove,
  canPost,
  canReverse,
  canOverrideOverpay,
  onCreateSettlement,
  onReviewSettlement,
  onApproveSettlement,
  onPostSettlement,
  onReverseSettlement,
  onOpenInvoice,
}) => {
  const [selectedSupplierId, setSelectedSupplierId] = useState(suppliers[0]?.id ?? '');
  const [date, setDate] = useState('2026-06-28');
  const [cashboxId, setCashboxId] = useState(cashboxes[0]?.id ?? 'cb-1');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'transfer' | 'offset'>('cash');
  const [currencyCode, setCurrencyCode] = useState('YER');
  const [paidAmountInput, setPaidAmountInput] = useState('');
  const [allocOverrides, setAllocOverrides] = useState<Record<string, string>>({});
  const [selectedAdvanceIds, setSelectedAdvanceIds] = useState<string[]>([]);
  const [overpayReason, setOverpayReason] = useState('');
  const [notes, setNotes] = useState('');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [reverseTarget, setReverseTarget] = useState<FarmerSettlement | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [printTarget, setPrintTarget] = useState<FarmerSettlement | null>(null);

  const openSupplierAdvances = useMemo(() => {
    return farmerAdvances.filter(
      (a) =>
        a.supplierId === selectedSupplierId &&
        a.status === 'posted' &&
        !a.settlementId &&
        roundMoney(a.amount * (a.exchangeRate || 1) - a.settledAmount, 2) > 0
    );
  }, [farmerAdvances, selectedSupplierId]);

  const selectedAdvancesOffsetTotal = useMemo(() => {
    return roundMoney(
      openSupplierAdvances
        .filter((a) => selectedAdvanceIds.includes(a.id))
        .reduce((sum, a) => sum + Math.max(0, a.amount * (a.exchangeRate || 1) - a.settledAmount), 0),
      2
    );
  }, [openSupplierAdvances, selectedAdvanceIds]);

  const activeCurrency = currencies.find((c) => c.code === currencyCode) ?? currencies[0];
  const exRate = activeCurrency?.exchangeRate ?? 1;

  const supplierSummary = useMemo(() => {
    const sup = suppliers.find((s) => s.id === selectedSupplierId);
    if (!sup) return null;
    return {
      supplier: sup,
      ...calculateSupplierBalance(sup, invoices, vouchers, settlements),
    };
  }, [invoices, selectedSupplierId, settlements, suppliers, vouchers]);

  // Open invoices for selected supplier
  const openSupplierInvoices = useMemo(() => {
    return invoices
      .filter(
        (inv) =>
          !inv.isDeleted &&
          inv.lifecycleStatus !== 'reversed' &&
          inv.lifecycleStatus !== 'cancelled' &&
          inv.supplierId === selectedSupplierId
      )
      .map((inv) => {
        const t = calculateInvoiceTotals(inv, settings.commissionRounding);
        const rate = inv.exchangeRate ?? 1;
        const netBase = roundMoney(t.netPayable * rate, 2);
        const paidOnInv = roundMoney((inv.paid || 0) * rate, 2);
        const settledFromSettlements = settlements
          .filter((s) => !s.isDeleted && s.status === 'posted')
          .reduce(
            (sum, s) =>
              sum +
              s.allocations
                .filter((a) => a.invoiceId === inv.id)
                .reduce((aSum, a) => aSum + a.allocateAmount * (s.exchangeRate || 1), 0),
            0
          );
        const previouslySettled = roundMoney(paidOnInv + settledFromSettlements, 2);
        const remaining = roundMoney(Math.max(0, netBase - previouslySettled), 2);
        const daysAge = Math.max(
          0,
          Math.floor((new Date(date).getTime() - new Date(inv.date).getTime()) / (1000 * 60 * 60 * 24))
        );
        return {
          invoice: inv,
          netBase,
          previouslySettled,
          remaining,
          daysAge,
        };
      })
      .sort((a, b) => a.invoice.date.localeCompare(b.invoice.date));
  }, [date, invoices, selectedSupplierId, settings.commissionRounding, settlements]);

  const totalRemainingAllInvoices = useMemo(
    () => roundMoney(openSupplierInvoices.reduce((s, r) => s + r.remaining, 0), 2),
    [openSupplierInvoices]
  );

  const allocations: SettlementAllocation[] = useMemo(() => {
    return openSupplierInvoices
      .map((row) => {
        const val = Number(allocOverrides[row.invoice.id] ?? 0) || 0;
        return {
          invoiceId: row.invoice.id,
          refNo: row.invoice.refNo,
          date: row.invoice.date,
          invoiceNet: row.netBase,
          previouslySettled: row.previouslySettled,
          remainingBefore: row.remaining,
          allocateAmount: roundMoney(val, 2),
        };
      })
      .filter((a) => a.allocateAmount > 0);
  }, [allocOverrides, openSupplierInvoices]);

  const totalAllocatedBase = useMemo(
    () => roundMoney(allocations.reduce((s, a) => s + a.allocateAmount, 0), 2),
    [allocations]
  );

  const paidNum = Number(paidAmountInput) || roundMoney(totalAllocatedBase / exRate, 2);
  const paidBase = roundMoney(paidNum * exRate, 2);
  const isOverpay = paidBase > (supplierSummary?.balance ?? 0) + 0.5 ||
    allocations.some((a) => a.allocateAmount > a.remainingBefore + 0.5);

  const autoAllocateFifo = () => {
    const budget = (Number(paidAmountInput) || 0) * exRate || totalRemainingAllInvoices;
    let rem = budget;
    const next: Record<string, string> = {};
    for (const row of openSupplierInvoices) {
      if (rem <= 0 || row.remaining <= 0) continue;
      const alloc = Math.min(row.remaining, rem);
      next[row.invoice.id] = String(roundMoney(alloc, 2));
      rem = roundMoney(rem - alloc, 2);
    }
    setAllocOverrides(next);
    if (!paidAmountInput) {
      setPaidAmountInput(String(roundMoney(budget / exRate, 2)));
    }
  };

  const handleSaveDraft = () => {
    if (!supplierSummary) return;
    if (allocations.length === 0) {
      setNotice({ kind: 'err', text: 'يرجى تحديد مبلغ التسوية لفاتورة واحدة على الأقل.' });
      return;
    }
    if (paidNum <= 0) {
      setNotice({ kind: 'err', text: 'يجب أن يكون مبلغ الدفع أكبر من صفر.' });
      return;
    }
    if (isOverpay) {
      if (!canOverrideOverpay) {
        setNotice({
          kind: 'err',
          text: 'تجاوز رصيد المزارع أو قيمة الفاتورة المتبقية مرفوض رقابياً لعدم توفر الصلاحية الاستثنائية.',
        });
        return;
      }
      if (!overpayReason.trim()) {
        setNotice({
          kind: 'err',
          text: 'يجب كتابة سبب مبرر عند استخدام الصلاحية الاستثنائية لتجاوز صافي مستحق المزارع.',
        });
        return;
      }
    }

    const created = onCreateSettlement({
      supplierId: supplierSummary.supplier.id,
      supplierName: supplierSummary.supplier.name,
      date,
      currencyCode,
      exchangeRate: exRate,
      allocations,
      totalAllocated: totalAllocatedBase,
      paidAmount: paidNum,
      cashboxId,
      paymentMethod,
      status: 'draft',
      overpayOverrideReason: isOverpay ? overpayReason.trim() : undefined,
      notes: notes.trim() || `تسوية مستحقات فواتير (${allocations.map((a) => `#${a.refNo}`).join(', ')})`,
    });

    setAllocOverrides({});
    setPaidAmountInput('');
    setOverpayReason('');
    setNotes('');
    setNotice({ kind: 'ok', text: `تم إنشاء مسودة التسوية رقم #${created.settlementNo} بنجاح.` });
  };

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      {printTarget && (
        <div
          className="hidden print-only bg-white p-6 text-slate-900"
          dir="rtl"
          style={{ colorScheme: 'light' }}
        >
          <div className="border-2 border-[#0F294A] p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-300 pb-3">
              <div>
                <h2 className="text-lg font-bold text-[#0F294A]">{settings.agencyName}</h2>
                <p className="text-xs text-slate-600">كشف تسوية مستحقات مزارع / مورد</p>
              </div>
              <div className="text-left text-xs font-num">
                <div>رقم التسوية: <strong>#{printTarget.settlementNo}</strong></div>
                <div>التاريخ: <strong>{formatDateSlash(printTarget.date)}</strong></div>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 text-xs bg-slate-50 p-3 border border-slate-200">
              <div>المزارع: <strong>{printTarget.supplierName}</strong></div>
              <div>طريقة الصرف: <strong>{printTarget.paymentMethod === 'cash' ? 'نقداً من الصندوق' : printTarget.paymentMethod === 'transfer' ? 'حوالة' : 'مقاصة'}</strong></div>
              <div>المبلغ المدفوع: <strong className="font-num">{formatNum(printTarget.paidAmount)} {printTarget.currencyCode}</strong></div>
            </div>
            <table className="w-full text-xs border-collapse border border-slate-300">
              <thead className="bg-slate-100">
                <tr>
                  <th className="border border-slate-300 p-2 text-right">رقم الفاتورة</th>
                  <th className="border border-slate-300 p-2 text-center">التاريخ</th>
                  <th className="border border-slate-300 p-2 text-left">صافي الفاتورة</th>
                  <th className="border border-slate-300 p-2 text-left">مسدد سابقاً</th>
                  <th className="border border-slate-300 p-2 text-left">المسدد بهذه التسوية</th>
                </tr>
              </thead>
              <tbody>
                {printTarget.allocations.map((a) => (
                  <tr key={a.invoiceId}>
                    <td className="border border-slate-300 p-2 font-num">#{a.refNo}</td>
                    <td className="border border-slate-300 p-2 text-center font-num">{formatDateSlash(a.date)}</td>
                    <td className="border border-slate-300 p-2 text-left font-num">{formatNum(a.invoiceNet)}</td>
                    <td className="border border-slate-300 p-2 text-left font-num">{formatNum(a.previouslySettled)}</td>
                    <td className="border border-slate-300 p-2 text-left font-num font-bold">{formatNum(a.allocateAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="text-xs font-semibold text-[#0F294A] bg-slate-50 p-2.5 border border-slate-200">
              فقط: {tafqeet(printTarget.paidAmount, printTarget.currencyCode === 'SAR' ? 'ريال سعودي' : 'ريال يمني')} لا غير.
            </div>
          </div>
        </div>
      )}

      <div className="no-print space-y-4">
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-base font-bold text-[var(--erp-brand-text)] flex items-center gap-2">
              <HandCoins className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <span>وحدة تسويات مستحقات المزارعين (Farmer Settlements)</span>
            </h1>
            <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
              تصفية مستحقات المزارعين عبر ربط فاتورة أو عدة فواتير بتسوية واحدة مع التوزيع بالأقدم ومنع تجاوز الصافي وتوليد السند والقيد تلقائياً
            </p>
          </div>
          {supplierSummary && (
            <div className="flex flex-wrap items-center gap-4 text-xs bg-[var(--erp-surface-2)] border border-[var(--erp-border)] px-4 py-2">
              <div>
                <span className="text-[var(--erp-text-soft)]">صافي المبيعات: </span>
                <strong className="font-num text-[var(--erp-brand-text)]">{formatNum(supplierSummary.totalNetPayable)}</strong>
              </div>
              <div>
                <span className="text-[var(--erp-text-soft)]">إجمالي المسدد: </span>
                <strong className="font-num text-emerald-700 dark:text-emerald-400">
                  {formatNum(supplierSummary.paidAtInvoice + supplierSummary.vouchersPaid)}
                </strong>
              </div>
              <div>
                <span className="text-[var(--erp-text-soft)]">المستحق الحالي للمزارع: </span>
                <strong className="font-num text-base text-blue-800 dark:text-sky-400">{formatNum(supplierSummary.balance)} ر.ي</strong>
              </div>
            </div>
          )}
        </div>

        {notice && (
          <div
            className={`px-4 py-2.5 text-xs font-semibold flex items-center justify-between border ${
              notice.kind === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700/80 text-emerald-900 dark:text-emerald-200'
                : 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-700/80 text-red-900 dark:text-red-200'
            }`}
          >
            <span className="flex items-center gap-2">
              {notice.kind === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              {notice.text}
            </span>
            <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Settlement Builder */}
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)]">
          <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2.5 text-xs font-bold flex items-center justify-between">
            <span>إنشاء تسوية مزارع جديدة</span>
            <button
              type="button"
              onClick={autoAllocateFifo}
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1 text-xs font-semibold cursor-pointer"
            >
              توزيع تلقائي بالأقدم (FIFO)
            </button>
          </div>

          <div className="p-3 bg-[var(--erp-surface-2)] border-b border-[var(--erp-border)] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">المزارع / المورد</label>
              <AutocompleteSelect
                size="sm"
                value={selectedSupplierId}
                onChange={(v) => {
                  setSelectedSupplierId(v);
                  setAllocOverrides({});
                  setSelectedAdvanceIds([]);
                }}
                options={suppliers
                  .filter((s) => !s.isDeleted)
                  .map((s) => ({ value: s.id, label: `${s.name} (${s.code})`, keywords: `${s.code} ${s.name}` }))}
              />
            </div>

            <div>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">تاريخ التسوية</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الصندوق</label>
              <AutocompleteSelect
                size="sm"
                value={cashboxId}
                onChange={setCashboxId}
                options={cashboxes.map((cb) => ({ value: cb.id, label: cb.name }))}
              />
            </div>

            <div>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">طريقة الصرف</label>
              <AutocompleteSelect
                size="sm"
                value={paymentMethod}
                onChange={(v) => setPaymentMethod(v as 'cash' | 'transfer' | 'offset')}
                options={[
                  { value: 'cash', label: 'نقداً من الصندوق (يولد سند صرف)' },
                  { value: 'transfer', label: 'حوالة بنكية/صرافة' },
                  { value: 'offset', label: 'مقاصة محاسبية' },
                ]}
              />
            </div>

            <div>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">العملة</label>
              <AutocompleteSelect
                size="sm"
                value={currencyCode}
                onChange={setCurrencyCode}
                options={currencies
                  .filter((c) => c.isActive)
                  .map((c) => ({ value: c.code, label: `${c.name} (${c.symbol})`, keywords: c.code }))}
              />
            </div>

            <div>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">المبلغ المدفوع ({currencyCode})</label>
              <input
                type="number"
                min={0}
                step="any"
                value={paidAmountInput}
                onChange={(e) => setPaidAmountInput(e.target.value)}
                placeholder={String(roundMoney(totalAllocatedBase / exRate, 2))}
                className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 font-num font-bold text-[var(--erp-brand-text)] focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
            </div>
          </div>

          {/* Open Supplier Invoices Allocation Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)] border-b border-[var(--erp-border-strong)]">
                <tr>
                  <th className="px-3 py-2 text-right">رقم الفاتورة</th>
                  <th className="px-3 py-2 text-center">التاريخ</th>
                  <th className="px-3 py-2 text-center">العمر (يوم)</th>
                  <th className="px-3 py-2 text-left">صافي الفاتورة (ر.ي)</th>
                  <th className="px-3 py-2 text-left">المسدد سابقاً</th>
                  <th className="px-3 py-2 text-left">المتبقي للتسوية</th>
                  <th className="px-3 py-2 text-center w-44">تخصيص بهذه التسوية</th>
                </tr>
              </thead>
              <tbody>
                {openSupplierInvoices.map((row) => (
                  <tr key={row.invoice.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => onOpenInvoice(row.invoice.id)}
                        className="font-num font-bold text-blue-700 dark:text-sky-400 hover:underline cursor-pointer"
                      >
                        #{row.invoice.refNo}
                      </button>
                    </td>
                    <td className="px-3 py-2 text-center font-num">{formatDateSlash(row.invoice.date)}</td>
                    <td className="px-3 py-2 text-center font-num">{row.daysAge} يوم</td>
                    <td className="px-3 py-2 text-left font-num">{formatNum(row.netBase)}</td>
                    <td className="px-3 py-2 text-left font-num text-emerald-700 dark:text-emerald-400">{formatNum(row.previouslySettled)}</td>
                    <td className="px-3 py-2 text-left font-num font-bold text-[var(--erp-brand-text)]">{formatNum(row.remaining)}</td>
                    <td className="px-3 py-1.5">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={allocOverrides[row.invoice.id] ?? ''}
                          onChange={(e) =>
                            setAllocOverrides((prev) => ({
                              ...prev,
                              [row.invoice.id]: e.target.value,
                            }))
                          }
                          placeholder="0"
                          className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2 py-1 font-num font-bold text-left focus:outline-none focus:border-[var(--erp-brand-border)]"
                        />
                        {row.remaining > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setAllocOverrides((prev) => ({
                                ...prev,
                                [row.invoice.id]: String(row.remaining),
                              }))
                            }
                            className="px-2 py-1 bg-[var(--erp-surface-2)] border border-[var(--erp-border-strong)] text-[var(--erp-text)] text-[11px] hover:bg-[var(--erp-surface-3)] cursor-pointer shrink-0"
                          >
                            كامل
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {openSupplierInvoices.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[var(--erp-text-soft)]">
                      لا توجد فواتير مسجلة لهذا المزارع
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {isOverpay && (
            <div className="m-3 p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/80 text-xs space-y-2">
              <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-200">
                <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                <span>تنبيه رقابي: مبلغ التسوية يتجاوز المستحق المتبقي!</span>
              </div>
              {canOverrideOverpay ? (
                <input
                  type="text"
                  value={overpayReason}
                  onChange={(e) => setOverpayReason(e.target.value)}
                  placeholder="أدخل سبب التجاوز الاستثنائي الإلزامي (يُسجل في سجل المراجعة)..."
                  className="w-full border border-amber-400 dark:border-amber-700 bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-1.5 focus:outline-none"
                />
              ) : (
                <p className="text-red-700 dark:text-red-400 font-semibold">
                  لا تملك صلاحية تجاوز المستحق الاستثنائية (override.overpay).
                </p>
              )}
            </div>
          )}

          {openSupplierAdvances.length > 0 && (
            <div className="m-3 p-3 bg-sky-50 dark:bg-sky-950/30 border border-sky-300 dark:border-sky-800 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-sky-900 dark:text-sky-200">
                  سلف المزارع المفتوحة القابلة للمقاصة عند الترحيل ({openSupplierAdvances.length})
                </span>
                <span className="font-num font-bold text-sky-800 dark:text-sky-300">
                  إجمالي السلف المحددة للمقاصة: {formatNum(selectedAdvancesOffsetTotal)} ر.ي
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                {openSupplierAdvances.map((adv) => {
                  const remAdv = roundMoney(adv.amount * (adv.exchangeRate || 1) - adv.settledAmount, 2);
                  const checked = selectedAdvanceIds.includes(adv.id);
                  return (
                    <label
                      key={adv.id}
                      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 border cursor-pointer ${
                        checked
                          ? 'border-sky-500 bg-sky-100/70 dark:bg-sky-900/40'
                          : 'border-[var(--erp-border)] bg-[var(--erp-surface)]'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setSelectedAdvanceIds((prev) =>
                              e.target.checked ? [...prev, adv.id] : prev.filter((x) => x !== adv.id)
                            );
                          }}
                          className="accent-[var(--erp-brand)]"
                        />
                        <span>
                          سلفة #{adv.advanceNo} ({adv.advanceKind === 'cash' ? 'نقدية' : `عينية: ${adv.itemName || ''}`})
                        </span>
                      </span>
                      <span className="font-num font-bold text-[var(--erp-brand-text)]">
                        {formatNum(remAdv)} ر.ي
                      </span>
                    </label>
                  );
                })}
              </div>
              <p className="text-[11px] text-[var(--erp-text-soft)]">
                تُخصم السلف المحددة من القيد الختامي للتسوية عند الترحيل وتُغلق دون خصم مزدوج على المزارع.
              </p>
            </div>
          )}

          <div className="bg-[var(--erp-surface-2)] border-t border-[var(--erp-border-strong)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <span>إجمالي المخصص: </span>
                <strong className="font-num text-[var(--erp-brand-text)]">{formatNum(totalAllocatedBase)} ر.ي</strong>
              </div>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="ملاحظات التسوية..."
                className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-1.5 w-64 focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
            </div>

            <button
              type="button"
              onClick={handleSaveDraft}
              className="flex items-center gap-1.5 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-5 py-2 font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>حفظ مسودة التسوية</span>
            </button>
          </div>
        </div>

        {/* Saved Settlements Archive */}
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
          <div className="bg-[var(--erp-surface-2)] border-b border-[var(--erp-border-strong)] px-4 py-2.5 text-xs font-bold text-[var(--erp-brand-text)]">
            سجل تسويات المزارعين ({settlements.filter((s) => !s.isDeleted).length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)] border-b border-[var(--erp-border)]">
                <tr>
                  <th className="px-3 py-2 text-right">رقم التسوية</th>
                  <th className="px-3 py-2 text-center">التاريخ</th>
                  <th className="px-3 py-2 text-right">المزارع</th>
                  <th className="px-3 py-2 text-right">الفواتير المشمولة</th>
                  <th className="px-3 py-2 text-left">المبلغ المصروف</th>
                  <th className="px-3 py-2 text-center">الحالة</th>
                  <th className="px-3 py-2 text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {settlements
                  .filter((s) => !s.isDeleted)
                  .map((s) => (
                    <tr key={s.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                      <td className="px-3 py-2.5 font-num font-bold text-[var(--erp-brand-text)]">#{s.settlementNo}</td>
                      <td className="px-3 py-2.5 text-center font-num">{formatDateSlash(s.date)}</td>
                      <td className="px-3 py-2.5 font-semibold">{s.supplierName}</td>
                      <td className="px-3 py-2.5 font-num text-[var(--erp-text-muted)]">
                        {s.allocations.map((a) => `#${a.refNo}`).join(', ')}
                      </td>
                      <td className="px-3 py-2.5 text-left font-num font-bold text-emerald-700 dark:text-emerald-400">
                        {formatNum(s.paidAmount)} {s.currencyCode}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 font-semibold ${
                            s.status === 'posted'
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700/80'
                              : s.status === 'approved'
                              ? 'bg-blue-50 dark:bg-sky-950/40 text-blue-800 dark:text-sky-300 border border-blue-200 dark:border-sky-700/80'
                              : s.status === 'review'
                              ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700/80'
                              : s.status === 'reversed'
                              ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-700/80'
                              : 'bg-[var(--erp-surface-2)] text-[var(--erp-text-muted)] border border-[var(--erp-border)]'
                          }`}
                        >
                          {s.status === 'posted'
                            ? 'مرحلة'
                            : s.status === 'approved'
                            ? 'معتمدة'
                            : s.status === 'review'
                            ? 'قيد المراجعة'
                            : s.status === 'reversed'
                            ? 'معكوسة'
                            : 'مسودة'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          {s.status === 'draft' && canReview && onReviewSettlement && (
                            <button
                              type="button"
                              onClick={() => onReviewSettlement(s.id)}
                              className="px-2 py-1 bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                            >
                              مراجعة
                            </button>
                          )}
                          {(s.status === 'draft' || s.status === 'review') && canApprove && (
                            <button
                              type="button"
                              onClick={() => onApproveSettlement(s.id)}
                              className="px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                            >
                              اعتماد
                            </button>
                          )}
                          {(s.status === 'approved' || s.status === 'draft' || s.status === 'review') && canPost && (
                            <button
                              type="button"
                              onClick={() => {
                                const advsForSupplier = farmerAdvances
                                  .filter(
                                    (a) =>
                                      a.supplierId === s.supplierId &&
                                      selectedAdvanceIds.includes(a.id)
                                  )
                                  .map((a) => a.id);
                                const res = onPostSettlement(
                                  s.id,
                                  advsForSupplier.length > 0 ? advsForSupplier : undefined
                                );
                                setNotice({
                                  kind: res.ok ? 'ok' : 'err',
                                  text: res.message || (res.ok ? `تم ترحيل التسوية #${s.settlementNo} وتوليد السند والقيد.` : 'فشل الترحيل'),
                                });
                              }}
                              className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                            >
                              ترحيل وصرف
                            </button>
                          )}
                          {s.status === 'posted' && canReverse && (
                            <button
                              type="button"
                              onClick={() => {
                                setReverseTarget(s);
                                setReverseReason('');
                              }}
                              className="px-2 py-1 bg-red-600 hover:bg-red-700 text-white cursor-pointer flex items-center gap-1"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>عكس</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setPrintTarget(s);
                              setTimeout(() => window.print(), 80);
                            }}
                            className="p-1 border border-[var(--erp-border-strong)] text-[var(--erp-text-muted)] hover:bg-[var(--erp-row-hover)] cursor-pointer"
                            title="طباعة كشف التسوية"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                {settlements.filter((s) => !s.isDeleted).length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[var(--erp-text-soft)]">
                      لا توجد تسويات مسجلة بعد — أنشئ أول تسوية مزارع أعلاه.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {reverseTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] w-full max-w-md shadow-xl p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-red-700 dark:text-red-400">
              عكس التسوية رقم #{reverseTarget.settlementNo} (قيد عكسي)
            </h3>
            <p className="text-[var(--erp-text-muted)]">
              سيتم إنشاء قيد عكسي وإلغاء أثر الصرف على أرصدة المزارع والصندوق مع حفظ سجل المراجعة.
            </p>
            <input
              type="text"
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="سبب العكس الإلزامي..."
              className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 focus:outline-none focus:border-[var(--erp-brand-border)]"
              autoFocus
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReverseTarget(null)}
                className="px-4 py-1.5 border border-[var(--erp-border-strong)] text-[var(--erp-text)] hover:bg-[var(--erp-row-hover)] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={!reverseReason.trim()}
                onClick={() => {
                  onReverseSettlement(reverseTarget.id, reverseReason.trim());
                  setReverseTarget(null);
                  setNotice({ kind: 'ok', text: `تم عكس التسوية #${reverseTarget.settlementNo} بقيد عكسي.` });
                }}
                className="px-4 py-1.5 bg-red-600 hover:bg-red-700 text-white font-semibold disabled:opacity-40 cursor-pointer"
              >
                تأكيد العكس
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
