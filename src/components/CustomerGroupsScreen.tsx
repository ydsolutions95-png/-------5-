import React, { useMemo, useRef, useState } from 'react';
import { Plus, Pencil, Trash2, Search, X } from 'lucide-react';
import { useShortcutAction } from '../utils/shortcuts';
import {
  AppTab,
  ConsignmentInvoice,
  CreditCustomer,
  CustomerGroup,
  Voucher,
} from '../types/accounting';
import { formatNum } from '../utils/format';

interface CustomerGroupsScreenProps {
  groups: CustomerGroup[];
  customers: CreditCustomer[];
  invoices: ConsignmentInvoice[];
  vouchers: Voucher[];
  onAddGroup: (g: Omit<CustomerGroup, 'id'>) => void;
  onUpdateGroup: (g: CustomerGroup) => void;
  onDeleteGroup: (id: string) => void;
  onSwitchTab: (tab: AppTab) => void;
}

export const CustomerGroupsScreen: React.FC<CustomerGroupsScreenProps> = ({
  groups,
  customers,
  invoices,
  vouchers,
  onAddGroup,
  onUpdateGroup,
  onDeleteGroup,
  onSwitchTab,
}) => {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CustomerGroup | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [defaultCreditLimit, setDefaultCreditLimit] = useState('500000');
  const [defaultDiscountRate, setDefaultDiscountRate] = useState('0');
  const [notes, setNotes] = useState('');
  const [isActive, setIsActive] = useState(true);

  const groupStats = useMemo(() => {
    const map = new Map<string, { customerCount: number; totalBalance: number }>();
    for (const cus of customers) {
      if (!cus.groupId) continue;
      let sales = 0;
      for (const inv of invoices) {
        const rate = inv.exchangeRate ?? 1;
        for (const l of inv.creditSales) {
          if (l.customerId === cus.id) {
            const lineRate = l.exchangeRate ?? rate;
            sales += (l.qty * l.price + l.fees) * lineRate;
          }
        }
      }
      const rec = vouchers
        .filter((v) => v.type === 'receipt' && v.partyId === cus.id)
        .reduce((a, v) => a + v.amount * (v.exchangeRate ?? 1), 0);
      const balance = cus.openingBalance + sales - rec;

      const prev = map.get(cus.groupId) ?? { customerCount: 0, totalBalance: 0 };
      prev.customerCount += 1;
      prev.totalBalance += balance;
      map.set(cus.groupId, prev);
    }
    return map;
  }, [customers, invoices, vouchers]);

  const openAdd = () => {
    setEditingId(null);
    setCode(`CG-${String(groups.length + 1).padStart(2, '0')}`);
    setName('');
    setDefaultCreditLimit('500000');
    setDefaultDiscountRate('0');
    setNotes('');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (g: CustomerGroup) => {
    setEditingId(g.id);
    setCode(g.code);
    setName(g.name);
    setDefaultCreditLimit(String(g.defaultCreditLimit));
    setDefaultDiscountRate(String(g.defaultDiscountRate));
    setNotes(g.notes);
    setIsActive(g.isActive);
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const payload: Omit<CustomerGroup, 'id'> = {
      code: code.trim() || `CG-${String(groups.length + 1).padStart(2, '0')}`,
      name: name.trim(),
      defaultCreditLimit: Math.max(0, Number(defaultCreditLimit) || 0),
      defaultDiscountRate: Math.max(0, Number(defaultDiscountRate) || 0),
      notes: notes.trim(),
      isActive,
    };
    if (editingId) {
      onUpdateGroup({ id: editingId, ...payload });
    } else {
      onAddGroup(payload);
    }
    setModalOpen(false);
  };

  const filtered = groups.filter((g) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      g.name.toLowerCase().includes(q) ||
      g.code.toLowerCase().includes(q) ||
      g.notes.toLowerCase().includes(q)
    );
  });

  useShortcutAction({
    new: () => openAdd(),
    search: () => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    },
    switchSubTabNext: () => onSwitchTab('supplierGroups'),
    switchSubTabPrev: () => onSwitchTab('accountGroups'),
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
          <h1 className="text-base font-bold text-[var(--erp-brand-text)]">شاشة مجموعات العملاء</h1>
          <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
            تصنيف تجار الآجل حسب النشاط وسقف الائتمان واستخدام المجموعات في الفواتير والسندات ودليل العملاء
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[var(--erp-surface-2)] border border-[var(--erp-border)]">
            <button
              type="button"
              onClick={() => onSwitchTab('accountGroups')}
              className="px-3 py-1.5 text-xs font-semibold text-[var(--erp-text-muted)] hover:text-[var(--erp-text)] cursor-pointer whitespace-nowrap"
            >
              مجموعات الحسابات
            </button>
            <button
              type="button"
              onClick={() => onSwitchTab('customerGroups')}
              className="px-3 py-1.5 text-xs font-semibold bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] cursor-pointer whitespace-nowrap"
            >
              مجموعات العملاء
            </button>
            <button
              type="button"
              onClick={() => onSwitchTab('supplierGroups')}
              className="px-3 py-1.5 text-xs font-semibold text-[var(--erp-text-muted)] hover:text-[var(--erp-text)] cursor-pointer whitespace-nowrap"
            >
              مجموعات الموردين
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[var(--erp-text-soft)] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث باسم أو كود المجموعة... (F3)"
              title="التركيز على البحث (F3 أو Ctrl+F)"
              className="border border-[var(--erp-border-strong)] pr-9 pl-3 py-1.5 text-xs bg-[var(--erp-input-bg)] text-[var(--erp-text)] w-52 focus:outline-none focus:border-[var(--erp-brand-border)]"
            />
          </div>

          <button
            type="button"
            onClick={openAdd}
            title="إضافة مجموعة عملاء (F2)"
            className="flex items-center gap-1.5 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة مجموعة عملاء</span>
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
                <th className="px-3 py-2.5 text-right">اسم مجموعة العملاء</th>
                <th className="px-3 py-2.5 text-left">الحد الائتماني الافتراضي (ر.ي)</th>
                <th className="px-3 py-2.5 text-center">نسبة الخصم %</th>
                <th className="px-3 py-2.5 text-center">عدد العملاء</th>
                <th className="px-3 py-2.5 text-left">إجمالي مديونية المجموعة (ر.ي)</th>
                <th className="px-3 py-2.5 text-center">الحالة</th>
                <th className="px-3 py-2.5 text-right">ملاحظات</th>
                <th className="px-3 py-2.5 text-center w-24">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((g) => {
                const st = groupStats.get(g.id) ?? { customerCount: 0, totalBalance: 0 };
                return (
                  <tr key={g.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                    <td className="px-3 py-2.5 font-num font-bold text-[var(--erp-brand-text)]">{g.code}</td>
                    <td className="px-3 py-2.5 font-semibold text-[var(--erp-text)]">{g.name}</td>
                    <td className="px-3 py-2.5 text-left font-num font-semibold text-[var(--erp-text)]">
                      {formatNum(g.defaultCreditLimit)}
                    </td>
                    <td className="px-3 py-2.5 text-center font-num">{g.defaultDiscountRate}%</td>
                    <td className="px-3 py-2.5 text-center font-num font-bold text-[var(--erp-brand-text)]">
                      {formatNum(st.customerCount)}
                    </td>
                    <td className="px-3 py-2.5 text-left font-num font-bold text-red-700 dark:text-red-400">
                      {formatNum(st.totalBalance)}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => onUpdateGroup({ ...g, isActive: !g.isActive })}
                        className={`font-semibold cursor-pointer ${
                          g.isActive ? 'text-emerald-700 dark:text-emerald-400' : 'text-[var(--erp-text-soft)]'
                        }`}
                      >
                        {g.isActive ? 'نشطة' : 'متوقفة'}
                      </button>
                    </td>
                    <td className="px-3 py-2.5 text-[var(--erp-text-soft)]">{g.notes || '—'}</td>
                    <td className="px-3 py-2.5 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(g)}
                          title="تعديل"
                          className="p-1 text-blue-700 dark:text-blue-400 hover:opacity-80 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={st.customerCount > 0}
                          onClick={() => setDeleteTarget(g)}
                          title={st.customerCount > 0 ? 'مرتبطة بعملاء مسجلين' : 'حذف المجموعة'}
                          className="p-1 text-red-600 dark:text-red-400 hover:opacity-80 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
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
                  <td colSpan={9} className="py-10 text-center text-[var(--erp-text-soft)]">
                    لا توجد مجموعات عملاء مطابقة
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] w-full max-w-md shadow-xl text-[var(--erp-text)]">
            <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-3 flex items-center justify-between">
              <h2 className="text-sm font-bold">
                {editingId ? 'تعديل مجموعة العملاء' : 'إضافة مجموعة عملاء جديدة'}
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
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">كود المجموعة</label>
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">نسبة الخصم %</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={defaultDiscountRate}
                    onChange={(e) => setDefaultDiscountRate(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">اسم المجموعة *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثال: تجار التصدير والمحافظات"
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 text-sm focus:outline-none focus:border-[var(--erp-brand-border)]"
                  autoFocus
                />
              </div>

              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الحد الائتماني الافتراضي (ريال يمني)</label>
                <input
                  type="number"
                  min={0}
                  value={defaultCreditLimit}
                  onChange={(e) => setDefaultCreditLimit(e.target.value)}
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                />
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

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="accent-[var(--erp-brand)]"
                />
                <span className="font-medium text-[var(--erp-text-muted)]">تفعيل المجموعة في شاشات الإدخال</span>
              </label>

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
                  title="حفظ المجموعة (F9 أو Ctrl+S)"
                  className="px-5 py-2 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] font-semibold hover:bg-[var(--erp-brand-hover)] cursor-pointer flex items-center gap-1.5"
                >
                  <span>حفظ المجموعة</span>
                  <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
                    F9
                  </kbd>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] w-full max-w-sm shadow-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-[var(--erp-text)]">تأكيد حذف المجموعة</h3>
            <p className="text-xs text-[var(--erp-text-muted)]">
              هل تريد حذف مجموعة العملاء <span className="font-bold text-red-700 dark:text-red-400">{deleteTarget.name}</span>؟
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
                  onDeleteGroup(deleteTarget.id);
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
