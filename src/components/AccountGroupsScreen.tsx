import React, { useMemo, useRef, useState } from 'react';
import { Plus, Pencil, Trash2, Search, X } from 'lucide-react';
import { useShortcutAction } from '../utils/shortcuts';
import {
  AccountCategory,
  AccountGroup,
  AccountNature,
  AppTab,
  ChartAccount,
} from '../types/accounting';
import { formatNum } from '../utils/format';
import { AutocompleteSelect } from './ui/AutocompleteSelect';

interface AccountGroupsScreenProps {
  groups: AccountGroup[];
  chartAccounts: ChartAccount[];
  onAddGroup: (g: Omit<AccountGroup, 'id'>) => void;
  onUpdateGroup: (g: AccountGroup) => void;
  onDeleteGroup: (id: string) => void;
  onSwitchTab: (tab: AppTab) => void;
}

const CATEGORIES: AccountCategory[] = ['أصول', 'التزامات', 'حقوق ملكية', 'إيرادات', 'مصروفات'];

export const AccountGroupsScreen: React.FC<AccountGroupsScreenProps> = ({
  groups,
  chartAccounts,
  onAddGroup,
  onUpdateGroup,
  onDeleteGroup,
  onSwitchTab,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'الكل' | AccountCategory>('الكل');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AccountGroup | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<AccountCategory>('أصول');
  const [nature, setNature] = useState<AccountNature>('مدين');
  const [parentChartAccountId, setParentChartAccountId] = useState('');
  const [notes, setNotes] = useState('');
  const [isActive, setIsActive] = useState(true);

  const groupAccounts = useMemo(
    () => chartAccounts.filter((a) => a.isGroup),
    [chartAccounts]
  );

  const usageCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const acc of chartAccounts) {
      if (acc.groupId) {
        map.set(acc.groupId, (map.get(acc.groupId) ?? 0) + 1);
      }
    }
    return map;
  }, [chartAccounts]);

  const openAdd = () => {
    setEditingId(null);
    setCode(`AG-${String(groups.length + 1).padStart(2, '0')}`);
    setName('');
    setCategory('أصول');
    setNature('مدين');
    setParentChartAccountId(groupAccounts[0]?.id ?? '');
    setNotes('');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (g: AccountGroup) => {
    setEditingId(g.id);
    setCode(g.code);
    setName(g.name);
    setCategory(g.category);
    setNature(g.nature);
    setParentChartAccountId(g.parentChartAccountId ?? '');
    setNotes(g.notes);
    setIsActive(g.isActive);
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const payload: Omit<AccountGroup, 'id'> = {
      code: code.trim() || `AG-${String(groups.length + 1).padStart(2, '0')}`,
      name: name.trim(),
      category,
      nature,
      parentChartAccountId: parentChartAccountId || undefined,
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
    if (categoryFilter !== 'الكل' && g.category !== categoryFilter) return false;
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
    switchSubTabNext: () => onSwitchTab('customerGroups'),
    switchSubTabPrev: () => onSwitchTab('supplierGroups'),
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
          <h1 className="text-base font-bold text-[var(--erp-brand-text)]">شاشة مجموعات الحسابات</h1>
          <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
            تصنيف الحسابات المحاسبية وربطها بمستوى التجميع الأب لتسريع الإدخال في دليل الحسابات
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[var(--erp-surface-2)] border border-[var(--erp-border)]">
            <button
              type="button"
              onClick={() => onSwitchTab('accountGroups')}
              className="px-3 py-1.5 text-xs font-semibold bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] cursor-pointer whitespace-nowrap"
            >
              مجموعات الحسابات
            </button>
            <button
              type="button"
              onClick={() => onSwitchTab('customerGroups')}
              className="px-3 py-1.5 text-xs font-semibold text-[var(--erp-text-muted)] hover:text-[var(--erp-text)] cursor-pointer whitespace-nowrap"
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

          <div className="w-40">
            <AutocompleteSelect
              size="sm"
              value={categoryFilter}
              onChange={(val) => setCategoryFilter((val || 'الكل') as 'الكل' | AccountCategory)}
              options={[
                { value: 'الكل', label: 'كل التصنيفات' },
                ...CATEGORIES.map((c) => ({ value: c, label: c })),
              ]}
              placeholder="كل التصنيفات"
            />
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
            title="إضافة مجموعة حسابات (F2)"
            className="flex items-center gap-1.5 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة مجموعة حسابات</span>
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
                <th className="px-3 py-2.5 text-right">اسم مجموعة الحسابات</th>
                <th className="px-3 py-2.5 text-center">التصنيف</th>
                <th className="px-3 py-2.5 text-center">الطبيعة الافتراضية</th>
                <th className="px-3 py-2.5 text-right">الحساب الأب في الدليل</th>
                <th className="px-3 py-2.5 text-center">الحسابات المرتبطة</th>
                <th className="px-3 py-2.5 text-center">الحالة</th>
                <th className="px-3 py-2.5 text-right">ملاحظات</th>
                <th className="px-3 py-2.5 text-center w-24">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((g) => {
                const parentAcc = chartAccounts.find((a) => a.id === g.parentChartAccountId);
                const count = usageCounts.get(g.id) ?? 0;
                return (
                  <tr key={g.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                    <td className="px-3 py-2.5 font-num font-bold text-[var(--erp-brand-text)]">{g.code}</td>
                    <td className="px-3 py-2.5 font-semibold text-[var(--erp-text)]">{g.name}</td>
                    <td className="px-3 py-2.5 text-center text-[var(--erp-text-muted)]">{g.category}</td>
                    <td
                      className={`px-3 py-2.5 text-center font-semibold ${
                        g.nature === 'مدين' ? 'text-blue-700 dark:text-blue-400' : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {g.nature}
                    </td>
                    <td className="px-3 py-2.5 text-[var(--erp-text-muted)]">
                      {parentAcc ? (
                        <span>
                          <span className="font-num text-[var(--erp-text-soft)]">{parentAcc.code}</span> · {parentAcc.name}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center font-num font-bold text-[var(--erp-brand-text)]">
                      {formatNum(count)}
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
                          disabled={count > 0}
                          onClick={() => setDeleteTarget(g)}
                          title={count > 0 ? 'مرتبطة بحسابات في الدليل' : 'حذف المجموعة'}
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
                    لا توجد مجموعات حسابات مطابقة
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
                {editingId ? 'تعديل مجموعة الحسابات' : 'إضافة مجموعة حسابات جديدة'}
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
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الطبيعة الافتراضية</label>
                  <AutocompleteSelect
                    size="sm"
                    value={nature}
                    onChange={(val) => setNature((val || 'مدين') as AccountNature)}
                    options={[
                      { value: 'مدين', label: 'مدين' },
                      { value: 'دائن', label: 'دائن' },
                    ]}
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
                  placeholder="مثال: مجموعة المصاريف التسويقية"
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 text-sm focus:outline-none focus:border-[var(--erp-brand-border)]"
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">التصنيف</label>
                  <AutocompleteSelect
                    size="sm"
                    value={category}
                    onChange={(val) => {
                      const nextCat = (val || 'أصول') as AccountCategory;
                      setCategory(nextCat);
                      setNature(nextCat === 'أصول' || nextCat === 'مصروفات' ? 'مدين' : 'دائن');
                    }}
                    options={CATEGORIES.map((c) => ({ value: c, label: c }))}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الحساب الأب في الدليل</label>
                  <AutocompleteSelect
                    size="sm"
                    value={parentChartAccountId}
                    onChange={(val) => setParentChartAccountId(val)}
                    options={[
                      { value: '', label: 'بدون ربط تلقائي' },
                      ...groupAccounts.map((acc) => ({
                        value: acc.id,
                        label: `${acc.code} - ${acc.name}`,
                        keywords: `${acc.code} ${acc.name}`,
                      })),
                    ]}
                    placeholder="بدون ربط تلقائي"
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
              هل تريد حذف مجموعة الحسابات <span className="font-bold text-red-700 dark:text-red-400">{deleteTarget.name}</span>؟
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
