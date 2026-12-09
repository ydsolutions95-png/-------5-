import React, { useMemo, useRef, useState } from 'react';
import { Plus, Pencil, Trash2, Search, X } from 'lucide-react';
import { useShortcutAction } from '../utils/shortcuts';
import { ConsignmentInvoice, MeasureUnit } from '../types/accounting';
import { calculateInvoiceTotals, formatNum } from '../utils/format';

interface UnitsScreenProps {
  units: MeasureUnit[];
  invoices: ConsignmentInvoice[];
  onAddUnit: (u: Omit<MeasureUnit, 'id'>) => void;
  onUpdateUnit: (u: MeasureUnit) => void;
  onDeleteUnit: (id: string) => void;
}

export const UnitsScreen: React.FC<UnitsScreenProps> = ({
  units,
  invoices,
  onAddUnit,
  onUpdateUnit,
  onDeleteUnit,
}) => {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MeasureUnit | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [approxWeightKg, setApproxWeightKg] = useState('20');
  const [notes, setNotes] = useState('');

  const unitStats = useMemo(() => {
    const map = new Map<string, { invoiceCount: number; totalQty: number }>();
    for (const inv of invoices) {
      const t = calculateInvoiceTotals(inv);
      const prev = map.get(inv.unit) ?? { invoiceCount: 0, totalQty: 0 };
      prev.invoiceCount += 1;
      prev.totalQty += t.totalQty;
      map.set(inv.unit, prev);
    }
    return map;
  }, [invoices]);

  const openAdd = () => {
    setEditingId(null);
    setCode(`U${String(units.length + 1).padStart(2, '0')}`);
    setName('');
    setSymbol('');
    setApproxWeightKg('20');
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (u: MeasureUnit) => {
    setEditingId(u.id);
    setCode(u.code);
    setName(u.name);
    setSymbol(u.symbol);
    setApproxWeightKg(String(u.approxWeightKg));
    setNotes(u.notes);
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const payload: Omit<MeasureUnit, 'id'> = {
      code: code.trim() || `U${String(units.length + 1).padStart(2, '0')}`,
      name: name.trim(),
      symbol: symbol.trim() || name.trim().slice(0, 2),
      approxWeightKg: Number(approxWeightKg) || 0,
      notes: notes.trim(),
    };
    if (editingId) {
      onUpdateUnit({ id: editingId, ...payload });
    } else {
      onAddUnit(payload);
    }
    setModalOpen(false);
  };

  const q = search.trim().toLowerCase();
  const filtered = units.filter(
    (u) =>
      !q ||
      u.name.toLowerCase().includes(q) ||
      u.code.toLowerCase().includes(q) ||
      u.notes.toLowerCase().includes(q)
  );

  useShortcutAction({
    new: () => openAdd(),
    search: () => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    },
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
          <h1 className="text-base font-bold text-[var(--erp-brand-text)]">شاشة إدارة الوحدات والتعبئة</h1>
          <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
            تعريف وحدات البيع والقياس (سلة، كيس، صندوق، كرتون...) وأوزانها التقديرية وربطها بفواتير المبيعات
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--erp-text-soft)] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث عن وحدة... (F3)"
              title="التركيز على البحث (F3 أو Ctrl+F)"
              className="border border-[var(--erp-border-strong)] pr-9 pl-3 py-1.5 text-xs bg-[var(--erp-input-bg)] text-[var(--erp-text)] w-52 focus:outline-none focus:border-[var(--erp-brand-border)]"
            />
          </div>

          <button
            type="button"
            onClick={openAdd}
            title="إضافة وحدة جديدة (F2)"
            className="flex items-center gap-1.5 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة وحدة جديدة</span>
            <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
              F2
            </kbd>
          </button>
        </div>
      </div>

      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
        <div className="overflow-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
              <tr>
                <th className="px-3 py-2.5 text-right">الكود</th>
                <th className="px-3 py-2.5 text-right">اسم الوحدة</th>
                <th className="px-3 py-2.5 text-center">الرمز المختصر</th>
                <th className="px-3 py-2.5 text-center">الوزن التقديري (كجم)</th>
                <th className="px-3 py-2.5 text-center">عدد الفواتير</th>
                <th className="px-3 py-2.5 text-center">إجمالي الكميات المسوقة</th>
                <th className="px-3 py-2.5 text-right">الوصف / الملاحظات</th>
                <th className="px-3 py-2.5 text-center w-24">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((u) => {
                const st = unitStats.get(u.name) ?? { invoiceCount: 0, totalQty: 0 };
                return (
                  <tr key={u.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                    <td className="px-3 py-2.5 font-num font-bold text-[var(--erp-brand-text)]">{u.code}</td>
                    <td className="px-3 py-2.5 font-semibold text-[var(--erp-text)]">{u.name}</td>
                    <td className="px-3 py-2.5 text-center text-[var(--erp-text-muted)]">{u.symbol}</td>
                    <td className="px-3 py-2.5 text-center font-num">{formatNum(u.approxWeightKg)} كجم</td>
                    <td className="px-3 py-2.5 text-center font-num">{st.invoiceCount}</td>
                    <td className="px-3 py-2.5 text-center font-num font-bold text-[var(--erp-brand-text)]">
                      {formatNum(st.totalQty)}
                    </td>
                    <td className="px-3 py-2.5 text-[var(--erp-text-soft)]">{u.notes || '—'}</td>
                    <td className="px-3 py-2.5 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(u)}
                          title="تعديل الوحدة"
                          className="p-1 text-blue-700 dark:text-blue-400 hover:opacity-80 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={units.length <= 1}
                          onClick={() => setDeleteTarget(u)}
                          title="حذف الوحدة"
                          className="p-1 text-red-600 dark:text-red-400 hover:opacity-80 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-[var(--erp-text-soft)]">
                    لا توجد وحدات مطابقة
                  </td>
                </tr>
              )}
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
                {editingId ? 'تعديل بيانات الوحدة' : 'إضافة وحدة قياس جديدة'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="opacity-75 hover:opacity-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form ref={formRef} onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">كود الوحدة</label>
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الرمز المختصر</label>
                  <input
                    type="text"
                    value={symbol}
                    onChange={(e) => setSymbol(e.target.value)}
                    placeholder="مثال: سل"
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 focus:outline-none focus:border-[var(--erp-brand-border)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">اسم الوحدة *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="مثال: سلة، كيس، قفص..."
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 text-sm focus:outline-none focus:border-[var(--erp-brand-border)]"
                    autoFocus
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الوزن التقديري (كجم)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={approxWeightKg}
                    onChange={(e) => setApproxWeightKg(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">ملاحظات</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 focus:outline-none focus:border-[var(--erp-brand-border)]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--erp-border)]">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 border border-[var(--erp-border-strong)] text-[var(--erp-text-muted)] cursor-pointer hover:bg-[var(--erp-surface-2)]">
                  إلغاء
                </button>
                <button
                  type="submit"
                  title="حفظ الوحدة (F9 أو Ctrl+S)"
                  className="px-5 py-2 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] font-semibold hover:bg-[var(--erp-brand-hover)] cursor-pointer flex items-center gap-1.5"
                >
                  <span>حفظ الوحدة</span>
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
            <h3 className="text-sm font-bold text-[var(--erp-text)]">تأكيد حذف الوحدة</h3>
            <p className="text-xs text-[var(--erp-text-muted)]">
              هل تريد حذف الوحدة <span className="font-bold text-red-700 dark:text-red-400">{deleteTarget.name}</span>؟
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className="px-4 py-1.5 text-xs border border-[var(--erp-border-strong)] text-[var(--erp-text-muted)] cursor-pointer hover:bg-[var(--erp-surface-2)]">
                تراجع
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteUnit(deleteTarget.id);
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
