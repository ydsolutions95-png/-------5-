import React, { useState } from 'react';
import { X, Search, Printer } from 'lucide-react';
import {
  ConsignmentInvoice,
  CreditCustomer,
  CustomerGroup,
  FarmerSupplier,
  InvoiceComputedTotals,
  InvoiceExpenseConfig,
  SupplierGroup,
} from '../types/accounting';
import { calculateInvoiceTotals, formatDateSlash, formatNum } from '../utils/format';
import {
  InvoicePrintMode,
  PrintableSalesInvoice,
  PrintableSuppliersReport,
  PrintableVoucher,
} from './PrintableVoucher';
import { AutocompleteSelect } from './ui/AutocompleteSelect';
import {
  isValidInternationalPhone,
  normalizeInternationalPhone,
} from '../core/validationSchemas';

interface BrowseInvoicesModalProps {
  isOpen: boolean;
  invoices: ConsignmentInvoice[];
  currentInvoiceId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}

export const BrowseInvoicesModal: React.FC<BrowseInvoicesModalProps> = ({
  isOpen,
  invoices,
  currentInvoiceId,
  onSelect,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'posted' | 'pending'>('all');

  if (!isOpen) return null;

  const filtered = invoices.filter((inv) => {
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'posted' && inv.isPosted) ||
      (statusFilter === 'pending' && inv.isPending && !inv.isPosted);
    if (!matchesStatus) return false;
    if (dateFilter && inv.date !== dateFilter) return false;
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    return (
      String(inv.refNo).includes(q) ||
      String(inv.entryNo).includes(q) ||
      inv.supplierName.toLowerCase().includes(q) ||
      inv.defaultItem.toLowerCase().includes(q) ||
      inv.repName.toLowerCase().includes(q) ||
      inv.date.includes(q)
    );
  });

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" dir="rtl">
      <div className="bg-[var(--erp-surface)] text-[var(--erp-text)] border border-[var(--erp-border-strong)] w-full max-w-4xl max-h-[85vh] flex flex-col shadow-xl">
        <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-3 flex items-center justify-between">
          <h2 className="text-sm font-bold">تصفح فواتير مبيعات الموردين ({invoices.length})</h2>
          <button
            type="button"
            onClick={onClose}
            title="إغلاق (Esc)"
            className="opacity-80 hover:opacity-100 p-1 cursor-pointer flex items-center gap-1 text-xs"
            aria-label="إغلاق"
          >
            <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
              Esc
            </kbd>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 border-b border-[var(--erp-border)] bg-[var(--erp-surface-2)] flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-[var(--erp-text-soft)] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="بحث برقم المرجع، اسم المورد، الصنف، أو المندوب..."
              className="w-full bg-[var(--erp-input-bg)] border border-[var(--erp-border-strong)] text-[var(--erp-text)] pr-9 pl-3 py-1.5 text-sm focus:outline-none focus:border-[var(--erp-brand-border)]"
              autoFocus
            />
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <label className="font-semibold text-[var(--erp-text-muted)] whitespace-nowrap">التاريخ:</label>
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="bg-[var(--erp-input-bg)] border border-[var(--erp-border-strong)] text-[var(--erp-text)] px-2 py-1.5 text-xs font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
            />
            {dateFilter && (
              <button
                type="button"
                onClick={() => setDateFilter('')}
                className="text-[var(--erp-text-muted)] hover:text-[var(--erp-text)] px-1.5 py-1 border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] cursor-pointer"
                title="مسح التاريخ"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1 bg-[var(--erp-surface-3)] p-0.5 rounded">
            {[
              { id: 'all', label: 'الكل' },
              { id: 'posted', label: 'المرحلة' },
              { id: 'pending', label: 'المعلقة' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id as 'all' | 'posted' | 'pending')}
                className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-[var(--erp-surface)] text-[var(--erp-brand-text)] shadow-sm font-bold'
                    : 'text-[var(--erp-text-muted)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-auto flex-1">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)] sticky top-0">
              <tr>
                <th className="border-b border-[var(--erp-border)] px-3 py-2 text-right">المرجع</th>
                <th className="border-b border-[var(--erp-border)] px-3 py-2 text-right">التاريخ</th>
                <th className="border-b border-[var(--erp-border)] px-3 py-2 text-right">المورد (المزارع)</th>
                <th className="border-b border-[var(--erp-border)] px-3 py-2 text-right">الصنف</th>
                <th className="border-b border-[var(--erp-border)] px-3 py-2 text-center">العدد</th>
                <th className="border-b border-[var(--erp-border)] px-3 py-2 text-left">الإجمالي</th>
                <th className="border-b border-[var(--erp-border)] px-3 py-2 text-left">الصافي</th>
                <th className="border-b border-[var(--erp-border)] px-3 py-2 text-center">الحالة</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((inv) => {
                const t = calculateInvoiceTotals(inv);
                const selected = inv.id === currentInvoiceId;
                return (
                  <tr
                    key={inv.id}
                    onClick={() => {
                      onSelect(inv.id);
                      onClose();
                    }}
                    className={`cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[var(--erp-brand-soft)] font-semibold'
                        : 'hover:bg-[var(--erp-row-hover)]'
                    }`}
                  >
                    <td className="border-b border-[var(--erp-border)] px-3 py-2.5 font-num text-[var(--erp-brand-text)] font-bold">
                      {inv.refNo}
                    </td>
                    <td className="border-b border-[var(--erp-border)] px-3 py-2.5 font-num">{formatDateSlash(inv.date)}</td>
                    <td className="border-b border-[var(--erp-border)] px-3 py-2.5">{inv.supplierName}</td>
                    <td className="border-b border-[var(--erp-border)] px-3 py-2.5">{inv.defaultItem}</td>
                    <td className="border-b border-[var(--erp-border)] px-3 py-2.5 text-center font-num text-red-700 dark:text-red-400 font-semibold">
                      {formatNum(t.totalQty)}
                    </td>
                    <td className="border-b border-[var(--erp-border)] px-3 py-2.5 text-left font-num">{formatNum(t.grossTotal)}</td>
                    <td className="border-b border-[var(--erp-border)] px-3 py-2.5 text-left font-num font-bold text-[var(--erp-brand-text)]">
                      {formatNum(t.netPayable)}
                    </td>
                    <td className="border-b border-[var(--erp-border)] px-3 py-2.5 text-center">
                      {inv.isPosted ? (
                        <span className="text-emerald-700 dark:text-emerald-400 font-medium">مرحلة</span>
                      ) : inv.isPending ? (
                        <span className="text-red-600 dark:text-red-400 font-medium">معلقة</span>
                      ) : (
                        <span className="text-[var(--erp-text-muted)]">مسودة</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-[var(--erp-text-soft)]">
                    لا توجد فواتير مطابقة للبحث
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

interface QuickAddPartyModalProps {
  mode: 'supplier' | 'customer' | null;
  supplierGroups: SupplierGroup[];
  customerGroups: CustomerGroup[];
  onClose: () => void;
  onAddSupplier: (s: Omit<FarmerSupplier, 'id'>) => void;
  onAddCustomer: (c: Omit<CreditCustomer, 'id'>) => void;
}

export const QuickAddPartyModal: React.FC<QuickAddPartyModalProps> = ({
  mode,
  supplierGroups,
  customerGroups,
  onClose,
  onAddSupplier,
  onAddCustomer,
}) => {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [phone, setPhone] = useState('');
  const [region, setRegion] = useState('');
  const [groupId, setGroupId] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [isCustomer, setIsCustomer] = useState(false);
  const [subjectToFees, setSubjectToFees] = useState(false);
  const [feeAmount, setFeeAmount] = useState('');
  const [commissionRate, setCommissionRate] = useState('');
  const [enableSms, setEnableSms] = useState(false);
  const [enableWhatsApp, setEnableWhatsApp] = useState(false);
  const [phoneError, setPhoneError] = useState('');

  if (!mode) return null;

  const activeGroups = mode === 'supplier'
    ? supplierGroups.filter((g) => g.isActive)
    : customerGroups.filter((g) => g.isActive);

  const selectedGroupId = groupId || activeGroups[0]?.id || '';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const cleanedPhone = normalizeInternationalPhone(phone);
    if ((enableSms || enableWhatsApp) && !isValidInternationalPhone(cleanedPhone)) {
      setPhoneError('عند تفعيل SMS أو واتساب يجب إدخال رقم هاتف دولي صحيح يبدأ بـ + (مثال: +967771234567)');
      return;
    }
    setPhoneError('');
    const parsedFeeAmount =
      feeAmount.trim() !== '' && Number.isFinite(Number(feeAmount))
        ? Math.max(0, Number(feeAmount))
        : null;
    const parsedComm =
      commissionRate.trim() !== '' && Number.isFinite(Number(commissionRate))
        ? Math.min(100, Math.max(0, Number(commissionRate)))
        : null;
    if (mode === 'supplier') {
      const chosenSupGroup = supplierGroups.find((g) => g.id === selectedGroupId);
      onAddSupplier({
        name: name.trim(),
        code: code.trim() || String(Math.floor(122700 + Math.random() * 800)),
        externalRef: String(Math.floor(185904000 + Math.random() * 9000)),
        phone: cleanedPhone || phone.trim(),
        region: region.trim() || chosenSupGroup?.regionHint || 'الوكالة',
        groupId: selectedGroupId || undefined,
        openingBalance: Number(openingBalance) || 0,
        isCustomer,
        subjectToFees: isCustomer ? subjectToFees : false,
        feeAmount: isCustomer ? parsedFeeAmount : null,
        commissionRate: parsedComm,
        enableSms,
        enableWhatsApp,
      });
    } else {
      onAddCustomer({
        name: name.trim(),
        code: code.trim() || String(Math.floor(2010 + Math.random() * 800)),
        phone: cleanedPhone || phone.trim(),
        groupId: selectedGroupId || undefined,
        openingBalance: Number(openingBalance) || 0,
        subjectToFees,
        feeAmount: parsedFeeAmount,
        enableSms,
        enableWhatsApp,
      });
    }
    setName('');
    setCode('');
    setPhone('');
    setRegion('');
    setGroupId('');
    setOpeningBalance('0');
    setIsCustomer(false);
    setSubjectToFees(false);
    setFeeAmount('');
    setCommissionRate('');
    setEnableSms(false);
    setEnableWhatsApp(false);
    setPhoneError('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" dir="rtl">
      <div className="bg-[var(--erp-surface)] text-[var(--erp-text)] border border-[var(--erp-border-strong)] w-full max-w-md shadow-xl">
        <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-3 flex items-center justify-between">
          <h2 className="text-sm font-bold">
            {mode === 'supplier' ? 'إضافة مورد (مزارع) جديد' : 'إضافة عميل آجل جديد'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            title="إغلاق (Esc)"
            className="opacity-80 hover:opacity-100 cursor-pointer flex items-center gap-1 text-xs"
          >
            <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
              Esc
            </kbd>
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
          <div>
            <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">
              {mode === 'supplier' ? 'اسم المورد / المزارع *' : 'اسم العميل / التاجر *'}
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 text-sm focus:outline-none focus:border-[var(--erp-brand-border)]"
              placeholder={mode === 'supplier' ? 'مثال: عبدالله محمد الآنسي' : 'مثال: يحيى صالح الجبري'}
              autoFocus
            />
          </div>
          <div>
            <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">
              {mode === 'supplier' ? 'مجموعة الموردين' : 'مجموعة العملاء'}
            </label>
            <AutocompleteSelect
              size="sm"
              allowClear
              value={selectedGroupId}
              onChange={(nextId) => {
                setGroupId(nextId);
                if (mode === 'supplier') {
                  const chosen = supplierGroups.find((g) => g.id === nextId);
                  if (chosen && !region.trim()) setRegion(chosen.regionHint);
                }
              }}
              placeholder="بدون مجموعة"
              options={activeGroups.map((g) => ({ value: g.id, label: g.name, keywords: g.code }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">رقم الحساب</label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 text-sm font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                placeholder="تلقائي إن ترك فارغاً"
              />
            </div>
            <div>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">
                رقم الهاتف الدولي {(enableSms || enableWhatsApp) ? '*' : ''}
              </label>
              <input
                type="text"
                dir="ltr"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (phoneError) setPhoneError('');
                }}
                className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 text-sm font-num text-left focus:outline-none focus:border-[var(--erp-brand-border)]"
                placeholder="+967771234567"
              />
            </div>
          </div>
          {phoneError && (
            <div className="text-[11px] font-semibold text-red-600 dark:text-red-400">
              {phoneError}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            {mode === 'supplier' && (
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">المنطقة / المصدر</label>
                <input
                  type="text"
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 text-sm focus:outline-none focus:border-[var(--erp-brand-border)]"
                  placeholder="ذمار / عمران / إب"
                />
              </div>
            )}
            <div className={mode === 'customer' ? 'col-span-2' : ''}>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الرصيد الافتتاحي</label>
              <input
                type="number"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 text-sm font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
            </div>
          </div>

          {mode === 'supplier' && (
            <div className="grid grid-cols-1 gap-2">
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">نسبة العمولة الخاصة بالمورد (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={commissionRate}
                  onChange={(e) => setCommissionRate(e.target.value)}
                  placeholder="افتراضي المجموعة / النظام"
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-1.5 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                />
              </div>
              <div className="border border-[var(--erp-border)] bg-[var(--erp-surface-2)] p-2.5 space-y-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isCustomer}
                    onChange={(e) => setIsCustomer(e.target.checked)}
                    className="accent-[var(--erp-brand)]"
                  />
                  <span className="font-semibold text-[var(--erp-text)]">مورد عميل</span>
                  <span className="text-[11px] text-[var(--erp-text-soft)]">
                    (يظهر ضمن قائمة العملاء في سطور الشبكة)
                  </span>
                </label>
                {isCustomer && (
                  <div className="grid grid-cols-2 gap-3 pt-1 border-t border-[var(--erp-border)]">
                    <label className="flex items-center gap-2 cursor-pointer self-center">
                      <input
                        type="checkbox"
                        checked={subjectToFees}
                        onChange={(e) => setSubjectToFees(e.target.checked)}
                        className="accent-[var(--erp-brand)]"
                      />
                      <span className="font-semibold text-[var(--erp-text)]">خاضع للرسوم</span>
                    </label>
                    <div>
                      <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">مبلغ الرسوم</label>
                      <input
                        type="number"
                        min={0}
                        step="1"
                        value={feeAmount}
                        onChange={(e) => setFeeAmount(e.target.value)}
                        placeholder="افتراضي النظام"
                        className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {mode === 'customer' && (
            <div className="grid grid-cols-2 gap-3 border border-[var(--erp-border)] bg-[var(--erp-surface-2)] p-2.5">
              <label className="flex items-center gap-2 cursor-pointer self-center">
                <input
                  type="checkbox"
                  checked={subjectToFees}
                  onChange={(e) => setSubjectToFees(e.target.checked)}
                  className="accent-[var(--erp-brand)]"
                />
                <span className="font-semibold text-[var(--erp-text)]">خاضع للرسوم</span>
              </label>
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">مبلغ الرسوم</label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={feeAmount}
                  onChange={(e) => setFeeAmount(e.target.value)}
                  placeholder="افتراضي النظام"
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 border border-[var(--erp-border)] bg-[var(--erp-surface-2)] p-2.5">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={enableSms}
                onChange={(e) => setEnableSms(e.target.checked)}
                className="accent-[var(--erp-brand)]"
              />
              <span className="font-semibold text-[var(--erp-text)]">تفعيل رسائل SMS</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={enableWhatsApp}
                onChange={(e) => setEnableWhatsApp(e.target.checked)}
                className="accent-[var(--erp-brand)]"
              />
              <span className="font-semibold text-[var(--erp-text)]">تفعيل واتساب</span>
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--erp-border)]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-[var(--erp-border-strong)] text-[var(--erp-text)] hover:bg-[var(--erp-row-hover)] cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] font-semibold hover:bg-[var(--erp-brand-hover)] cursor-pointer"
            >
              حفظ وإضافة
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface PrintModalProps {
  isOpen: boolean;
  invoice: ConsignmentInvoice;
  invoices: ConsignmentInvoice[];
  totals: InvoiceComputedTotals;
  cashboxName: string;
  currencyName?: string;
  currencySymbol?: string;
  printMode: InvoicePrintMode;
  onChangePrintMode: (mode: InvoicePrintMode) => void;
  fromDate: string;
  toDate: string;
  onChangeFromDate: (d: string) => void;
  onChangeToDate: (d: string) => void;
  expenseConfigs?: InvoiceExpenseConfig[];
  onClose: () => void;
}

export const PrintModal: React.FC<PrintModalProps> = ({
  isOpen,
  invoice,
  invoices,
  totals,
  cashboxName,
  currencyName = 'ريال يمني',
  currencySymbol = 'ر.ي',
  printMode,
  onChangePrintMode,
  fromDate,
  toDate,
  onChangeFromDate,
  onChangeToDate,
  expenseConfigs,
  onClose,
}) => {
  if (!isOpen) return null;

  const filteredSheetInvoices = invoices.filter((inv) => {
    if (fromDate && inv.date < fromDate) return false;
    if (toDate && inv.date > toDate) return false;
    return true;
  });

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4 no-print" dir="rtl">
      <div
        className={`bg-[var(--erp-surface)] text-[var(--erp-text)] border border-[var(--erp-border-strong)] w-full ${
          printMode === 'sheet-all' ? 'max-w-6xl' : 'max-w-5xl'
        } max-h-[92vh] flex flex-col shadow-2xl`}
      >
        <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-bold">
            {printMode === 'invoice-photo'
              ? `معاينة الطباعة — فاتورة مبيعات مورد رقم ${invoice.refNo}`
              : printMode === 'sheet-all'
              ? 'معاينة الطباعة — تقرير فواتير الموردين'
              : `معاينة الطباعة — تفصيل مبيعات فاتورة رقم ${invoice.refNo}`}
          </span>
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
              onClick={onClose}
              title="إغلاق (Esc)"
              className="opacity-80 hover:opacity-100 p-1 cursor-pointer flex items-center gap-1 text-xs"
            >
              <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
                Esc
              </kbd>
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode & Period Toolbar */}
        <div className="bg-[var(--erp-surface-2)] border-b border-[var(--erp-border-strong)] px-4 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onChangePrintMode('invoice-photo')}
              className={`px-3 py-1.5 border font-semibold cursor-pointer whitespace-nowrap ${
                printMode === 'invoice-photo'
                  ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] border-[var(--erp-brand)]'
                  : 'bg-[var(--erp-surface)] text-[var(--erp-text)] border-[var(--erp-border-strong)] hover:bg-[var(--erp-row-hover)]'
              }`}
            >
              فاتورة البيع (نموذج الطباعة)
            </button>
            <button
              type="button"
              onClick={() => onChangePrintMode('detailed')}
              className={`px-3 py-1.5 border font-semibold cursor-pointer whitespace-nowrap ${
                printMode === 'detailed'
                  ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] border-[var(--erp-brand)]'
                  : 'bg-[var(--erp-surface)] text-[var(--erp-text)] border-[var(--erp-border-strong)] hover:bg-[var(--erp-row-hover)]'
              }`}
            >
              تفصيل المبيعات (نقد وآجل)
            </button>
            <button
              type="button"
              onClick={() => onChangePrintMode('sheet-all')}
              className={`px-3 py-1.5 border font-semibold cursor-pointer whitespace-nowrap ${
                printMode === 'sheet-all'
                  ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] border-[var(--erp-brand)]'
                  : 'bg-[var(--erp-surface)] text-[var(--erp-text)] border-[var(--erp-border-strong)] hover:bg-[var(--erp-row-hover)]'
              }`}
            >
              تقرير فواتير الموردين
            </button>
          </div>

          {printMode === 'sheet-all' && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-[var(--erp-text-muted)] font-semibold">من:</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => onChangeFromDate(e.target.value)}
                className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2 py-1 font-num text-xs focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
              <label className="text-[var(--erp-text-muted)] font-semibold">إلى:</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => onChangeToDate(e.target.value)}
                className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2 py-1 font-num text-xs focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
              {(fromDate || toDate) && (
                <button
                  type="button"
                  onClick={() => {
                    onChangeFromDate('');
                    onChangeToDate('');
                  }}
                  className="px-2 py-1 border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] text-[var(--erp-text-muted)] hover:bg-[var(--erp-row-hover)] cursor-pointer"
                >
                  كل التواريخ
                </button>
              )}
            </div>
          )}
        </div>

        {/* Crisp white A4 paper surface regardless of dark mode */}
        <div className="overflow-auto flex-1 bg-slate-200 dark:bg-slate-950/75 p-4">
          <div
            style={{ colorScheme: 'light' }}
            className={`shadow-sm border border-slate-300 bg-white text-slate-900 mx-auto ${
              printMode === 'sheet-all' ? 'min-w-[980px]' : 'max-w-[940px]'
            }`}
          >
            {printMode === 'invoice-photo' ? (
              <PrintableSalesInvoice
                invoice={invoice}
                totals={totals}
                currencySymbol={currencySymbol}
                expenseConfigs={expenseConfigs}
              />
            ) : printMode === 'sheet-all' ? (
              <PrintableSuppliersReport
                invoices={filteredSheetInvoices}
                fromDate={fromDate || undefined}
                toDate={toDate || undefined}
                title="فواتير الموردين"
              />
            ) : (
              <PrintableVoucher
                invoice={invoice}
                totals={totals}
                cashboxName={cashboxName}
                currencyName={currencyName}
                currencySymbol={currencySymbol}
                expenseConfigs={expenseConfigs}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

interface DeleteConfirmModalProps {
  isOpen: boolean;
  refNo: number;
  onConfirm: () => void;
  onCancel: () => void;
}

export const DeleteConfirmModal: React.FC<DeleteConfirmModalProps> = ({
  isOpen,
  refNo,
  onConfirm,
  onCancel,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" dir="rtl">
      <div className="bg-[var(--erp-surface)] text-[var(--erp-text)] border border-[var(--erp-border-strong)] w-full max-w-sm shadow-xl p-5 space-y-4">
        <h3 className="text-sm font-bold text-[var(--erp-text)]">تأكيد حذف الفاتورة</h3>
        <p className="text-xs text-[var(--erp-text-muted)] leading-relaxed">
          هل أنت متأكد من حذف فاتورة مبيعات المورد رقم <span className="font-num font-bold text-red-700 dark:text-red-400">{refNo}</span>؟ لا يمكن التراجع عن هذه العملية بعد الحذف.
        </p>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-1.5 text-xs border border-[var(--erp-border-strong)] text-[var(--erp-text)] hover:bg-[var(--erp-row-hover)] cursor-pointer"
          >
            تراجع
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="px-4 py-1.5 text-xs bg-red-600 text-white font-semibold hover:bg-red-700 cursor-pointer"
          >
            نعم، حذف الفاتورة
          </button>
        </div>
      </div>
    </div>
  );
};
