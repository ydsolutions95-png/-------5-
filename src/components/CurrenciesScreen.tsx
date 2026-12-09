import React, { useMemo, useRef, useState } from 'react';
import { Plus, Pencil, Trash2, X, Check } from 'lucide-react';
import { useShortcutAction } from '../utils/shortcuts';
import { ConsignmentInvoice, Currency, Voucher } from '../types/accounting';
import { formatNum } from '../utils/format';

interface CurrenciesScreenProps {
  currencies: Currency[];
  invoices: ConsignmentInvoice[];
  vouchers: Voucher[];
  onAddCurrency: (c: Omit<Currency, 'id'>) => void;
  onUpdateCurrency: (c: Currency) => void;
  onDeleteCurrency: (id: string) => void;
  onSetDefaultCurrency: (id: string) => void;
}

export const CurrenciesScreen: React.FC<CurrenciesScreenProps> = ({
  currencies,
  invoices,
  vouchers,
  onAddCurrency,
  onUpdateCurrency,
  onDeleteCurrency,
  onSetDefaultCurrency,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Currency | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [fractionName, setFractionName] = useState('فلس');
  const [exchangeRate, setExchangeRate] = useState('1');
  const [isActive, setIsActive] = useState(true);

  const defaultCurrency = currencies.find((c) => c.isDefault) ?? currencies[0];

  const usageStats = useMemo(() => {
    const map = new Map<string, { invoiceCount: number; voucherCount: number }>();
    for (const inv of invoices) {
      const codeKey = inv.currencyCode || defaultCurrency?.code || 'YER';
      const prev = map.get(codeKey) ?? { invoiceCount: 0, voucherCount: 0 };
      prev.invoiceCount += 1;
      map.set(codeKey, prev);
    }
    for (const v of vouchers) {
      const codeKey = v.currencyCode || defaultCurrency?.code || 'YER';
      const prev = map.get(codeKey) ?? { invoiceCount: 0, voucherCount: 0 };
      prev.voucherCount += 1;
      map.set(codeKey, prev);
    }
    return map;
  }, [invoices, vouchers, defaultCurrency]);

  const openAdd = () => {
    setEditingId(null);
    setCode('');
    setName('');
    setSymbol('');
    setFractionName('فلس');
    setExchangeRate('100');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (c: Currency) => {
    setEditingId(c.id);
    setCode(c.code);
    setName(c.name);
    setSymbol(c.symbol);
    setFractionName(c.fractionName);
    setExchangeRate(String(c.exchangeRate));
    setIsActive(c.isActive);
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !code.trim()) return;
    const existing = editingId ? currencies.find((x) => x.id === editingId) : null;
    const rate = existing?.isDefault ? 1 : Math.max(0.0001, Number(exchangeRate) || 1);
    const payload: Omit<Currency, 'id'> = {
      code: code.trim().toUpperCase(),
      name: name.trim(),
      symbol: symbol.trim() || code.trim().toUpperCase(),
      fractionName: fractionName.trim() || 'فلس',
      exchangeRate: rate,
      isDefault: existing?.isDefault ?? false,
      isActive: existing?.isDefault ? true : isActive,
    };
    if (editingId) {
      onUpdateCurrency({ id: editingId, ...payload });
    } else {
      onAddCurrency(payload);
    }
    setModalOpen(false);
  };

  useShortcutAction({
    new: () => openAdd(),
    save: () => {
      if (modalOpen) formRef.current?.requestSubmit();
    },
    closeModal: () => {
      if (deleteTarget) setDeleteTarget(null);
      else if (modalOpen) setModalOpen(false);
    },
  });

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-[var(--erp-brand-text)]">شاشة العملات وأسعار الصرف</h1>
          <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
            العملة الافتراضية للنظام:{' '}
            <span className="font-bold text-[var(--erp-brand-text)]">
              {defaultCurrency?.name} ({defaultCurrency?.code} · {defaultCurrency?.symbol})
            </span>{' '}
            — تُقوّم كافة التقارير والأرصدة التراكمية مقابلها تلقائياً
          </p>
        </div>

        <button
          type="button"
          onClick={openAdd}
          title="إضافة عملة جديدة (F2)"
          className="flex items-center gap-1.5 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة عملة جديدة</span>
          <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
            F2
          </kbd>
        </button>
      </div>

      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
        <div className="overflow-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
              <tr>
                <th className="px-3 py-2.5 text-right">الرمز الدولي</th>
                <th className="px-3 py-2.5 text-right">اسم العملة</th>
                <th className="px-3 py-2.5 text-center">الاختصار</th>
                <th className="px-3 py-2.5 text-center">الفكة / الجزء</th>
                <th className="px-3 py-2.5 text-center">
                  سعر الصرف (مقابل {defaultCurrency?.name})
                </th>
                <th className="px-3 py-2.5 text-center">العملة الافتراضية</th>
                <th className="px-3 py-2.5 text-center">عدد الفواتير</th>
                <th className="px-3 py-2.5 text-center">عدد السندات</th>
                <th className="px-3 py-2.5 text-center">الحالة</th>
                <th className="px-3 py-2.5 text-center w-24">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {currencies.map((c) => {
                const st = usageStats.get(c.code) ?? { invoiceCount: 0, voucherCount: 0 };
                return (
                  <tr key={c.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                    <td className="px-3 py-2.5 font-num font-bold text-[var(--erp-brand-text)]">{c.code}</td>
                    <td className="px-3 py-2.5 font-semibold text-[var(--erp-text)]">{c.name}</td>
                    <td className="px-3 py-2.5 text-center font-semibold text-[var(--erp-text)]">{c.symbol}</td>
                    <td className="px-3 py-2.5 text-center text-[var(--erp-text-muted)]">{c.fractionName}</td>
                    <td className="px-3 py-2.5 text-center font-num font-bold text-[var(--erp-brand-text)]">
                      {c.isDefault ? (
                        <span className="text-emerald-700 dark:text-emerald-400">1 (أساس)</span>
                      ) : (
                        <input
                          type="number"
                          min={0.01}
                          step="any"
                          value={c.exchangeRate}
                          onChange={(e) =>
                            onUpdateCurrency({
                              ...c,
                              exchangeRate: Math.max(0.0001, Number(e.target.value) || 1),
                            })
                          }
                          className="w-24 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2 py-1 text-center font-num font-bold"
                        />
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      {c.isDefault ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold">
                          <Check className="w-3.5 h-3.5" />
                          العملة الافتراضية
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSetDefaultCurrency(c.id)}
                          className="text-blue-700 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                        >
                          تعيين كافتراضية
                        </button>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center font-num">{formatNum(st.invoiceCount)}</td>
                    <td className="px-3 py-2.5 text-center font-num">{formatNum(st.voucherCount)}</td>
                    <td className="px-3 py-2.5 text-center">
                      <button
                        type="button"
                        disabled={c.isDefault}
                        onClick={() => onUpdateCurrency({ ...c, isActive: !c.isActive })}
                        className={`font-semibold cursor-pointer disabled:cursor-default ${
                          c.isActive ? 'text-emerald-700 dark:text-emerald-400' : 'text-[var(--erp-text-soft)]'
                        }`}
                      >
                        {c.isActive ? 'نشطة' : 'متوقفة'}
                      </button>
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          title="تعديل"
                          className="p-1 text-blue-700 dark:text-blue-400 hover:opacity-80 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={c.isDefault || st.invoiceCount > 0 || st.voucherCount > 0}
                          onClick={() => setDeleteTarget(c)}
                          title={
                            c.isDefault
                              ? 'لا يمكن حذف العملة الافتراضية'
                              : st.invoiceCount > 0 || st.voucherCount > 0
                              ? 'مرتبطة بفواتير أو سندات'
                              : 'حذف العملة'
                          }
                          className="p-1 text-red-600 dark:text-red-400 hover:opacity-80 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] w-full max-w-md shadow-xl text-[var(--erp-text)]">
            <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-3 flex items-center justify-between">
              <h2 className="text-sm font-bold">
                {editingId ? 'تعديل بيانات العملة' : 'إضافة عملة جديدة'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="opacity-75 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form ref={formRef} onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الرمز الدولي *</label>
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="مثال: EUR"
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num uppercase focus:outline-none focus:border-[var(--erp-brand-border)]"
                    autoFocus
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الاختصار</label>
                  <input
                    type="text"
                    value={symbol}
                    onChange={(e) => setSymbol(e.target.value)}
                    placeholder="مثال: يورو"
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 focus:outline-none focus:border-[var(--erp-brand-border)]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">اسم العملة *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثال: يورو أوروبي"
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 text-sm focus:outline-none focus:border-[var(--erp-brand-border)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الفكة / الجزء</label>
                  <input
                    type="text"
                    value={fractionName}
                    onChange={(e) => setFractionName(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 focus:outline-none focus:border-[var(--erp-brand-border)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">
                    سعر الصرف (مقابل {defaultCurrency?.name})
                  </label>
                  <input
                    type="number"
                    min={0.0001}
                    step="any"
                    disabled={Boolean(editingId && currencies.find((x) => x.id === editingId)?.isDefault)}
                    value={exchangeRate}
                    onChange={(e) => setExchangeRate(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num focus:outline-none focus:border-[var(--erp-brand-border)] disabled:bg-[var(--erp-surface-2)]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--erp-border)]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 border border-[var(--erp-border-strong)] text-[var(--erp-text-muted)] cursor-pointer hover:bg-[var(--erp-surface-2)]"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  title="حفظ العملة (F9 أو Ctrl+S)"
                  className="px-5 py-2 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] font-semibold hover:bg-[var(--erp-brand-hover)] cursor-pointer flex items-center gap-1.5"
                >
                  <span>حفظ العملة</span>
                  <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
                    F9
                  </kbd>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] w-full max-w-sm shadow-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-[var(--erp-text)]">تأكيد حذف العملة</h3>
            <p className="text-xs text-[var(--erp-text-muted)]">
              هل تريد حذف العملة <span className="font-bold text-red-700 dark:text-red-400">{deleteTarget.name}</span>؟
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-1.5 text-xs border border-[var(--erp-border-strong)] text-[var(--erp-text-muted)] cursor-pointer hover:bg-[var(--erp-surface-2)]"
              >
                تراجع
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteCurrency(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="px-4 py-1.5 text-xs bg-red-600 text-white font-semibold hover:bg-red-700 cursor-pointer"
              >
                حذف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
