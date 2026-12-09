import React, { useMemo, useRef, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Search,
  X,
  Download,
  Upload,
  FileSpreadsheet,
  Scale,
} from 'lucide-react';
import { useShortcutAction } from '../utils/shortcuts';
import {
  ConsignmentInvoice,
  MeasureUnit,
  ProduceItem,
  ProductUnitConversion,
} from '../types/accounting';
import { erpApiClient } from '../services/erpApiClient';
import { formatNum } from '../utils/format';
import { AutocompleteSelect } from './ui/AutocompleteSelect';
import {
  downloadItemsTemplate,
  exportItemsToExcel,
  parseProduceItemsFromRows,
  readSpreadsheetRows,
} from '../utils/excelUtils';

interface ItemsScreenProps {
  items: ProduceItem[];
  units: MeasureUnit[];
  invoices: ConsignmentInvoice[];
  operatingMode?: 'consignment_only' | 'hybrid_inventory';
  onAddItem: (item: Omit<ProduceItem, 'id'>) => void;
  onUpdateItem: (item: ProduceItem) => void;
  onDeleteItem: (id: string) => void;
  onBulkImportItems?: (items: ProduceItem[]) => Promise<{ createdCount: number; updatedCount: number } | void> | void;
  onRefreshWorkspace?: () => Promise<void> | void;
}

const CATEGORIES: ProduceItem['category'][] = [
  'خضروات',
  'فواكه',
  'ورقيات',
  'حبوب وبقوليات',
  'مواد تغليف',
  'مستلزمات زراعية',
  'منتجات أخرى',
];

export const ItemsScreen: React.FC<ItemsScreenProps> = ({
  items,
  units,
  invoices,
  operatingMode = 'consignment_only',
  onAddItem,
  onUpdateItem,
  onDeleteItem,
  onBulkImportItems,
  onRefreshWorkspace,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'الكل' | ProduceItem['category']>('الكل');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProduceItem | null>(null);
  const [excelNotice, setExcelNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [barcode, setBarcode] = useState('');
  const [category, setCategory] = useState<ProduceItem['category']>('خضروات');
  const [defaultUnit, setDefaultUnit] = useState(units[0]?.name ?? 'سلة');
  const [defaultPrice, setDefaultPrice] = useState('0');
  const [minStockQty, setMinStockQty] = useState('0');
  const [reorderPoint, setReorderPoint] = useState('0');
  const [maxStockQty, setMaxStockQty] = useState('0');
  const [valuationPolicy, setValuationPolicy] = useState<'FIFO' | 'MWAC'>('FIFO');
  const [trackBatches, setTrackBatches] = useState(false);
  const [trackExpiry, setTrackExpiry] = useState(false);
  const [sellByWeight, setSellByWeight] = useState(false);
  const [allowFractional, setAllowFractional] = useState(true);
  const [ownedStockQty, setOwnedStockQty] = useState('0');
  const [ownedAvgCost, setOwnedAvgCost] = useState('0');
  const [notes, setNotes] = useState('');
  const [subjectToFees, setSubjectToFees] = useState(false);
  const [isActive, setIsActive] = useState(true);

  // Unit conversions modal state
  const [convModalItem, setConvModalItem] = useState<ProduceItem | null>(null);
  const [conversions, setConversions] = useState<ProductUnitConversion[]>([]);
  const [convUnitName, setConvUnitName] = useState(units[0]?.name ?? 'كرتون');
  const [convFactor, setConvFactor] = useState('1');
  const [convPurchasePrice, setConvPurchasePrice] = useState('');
  const [convSalePrice, setConvSalePrice] = useState('');
  const [convBarcode, setConvBarcode] = useState('');
  const [convSaving, setConvSaving] = useState(false);

  const itemStats = useMemo(() => {
    const map = new Map<string, { qty: number; amount: number }>();
    for (const inv of invoices) {
      for (const r of inv.cashSales) {
        const prev = map.get(r.item) ?? { qty: 0, amount: 0 };
        prev.qty += r.qty;
        prev.amount += r.qty * r.price;
        map.set(r.item, prev);
      }
      for (const r of inv.creditSales) {
        const prev = map.get(r.item) ?? { qty: 0, amount: 0 };
        prev.qty += r.qty;
        prev.amount += r.qty * r.price;
        map.set(r.item, prev);
      }
    }
    return map;
  }, [invoices]);

  const openAdd = () => {
    setEditingId(null);
    setCode(String(101 + items.length));
    setName('');
    setNameEn('');
    setBarcode('');
    setCategory('خضروات');
    setDefaultUnit(units[0]?.name ?? 'سلة');
    setDefaultPrice('0');
    setMinStockQty('0');
    setReorderPoint('0');
    setMaxStockQty('0');
    setValuationPolicy('FIFO');
    setTrackBatches(false);
    setTrackExpiry(false);
    setSellByWeight(false);
    setAllowFractional(true);
    setOwnedStockQty('0');
    setOwnedAvgCost('0');
    setNotes('');
    setSubjectToFees(false);
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (it: ProduceItem) => {
    setEditingId(it.id);
    setCode(it.code);
    setName(it.name);
    setNameEn(it.nameEn ?? '');
    setBarcode(it.barcode ?? '');
    setCategory(it.category);
    setDefaultUnit(it.defaultUnit);
    setDefaultPrice(String(it.defaultPrice));
    setMinStockQty(String(it.minStockQty ?? 0));
    setReorderPoint(String(it.reorderPoint ?? 0));
    setMaxStockQty(String(it.maxStockQty ?? 0));
    setValuationPolicy(it.valuationPolicy ?? 'FIFO');
    setTrackBatches(Boolean(it.trackBatches));
    setTrackExpiry(Boolean(it.trackExpiry));
    setSellByWeight(Boolean(it.sellByWeight));
    setAllowFractional(it.allowFractional !== false);
    setOwnedStockQty(String(it.ownedStockQty ?? 0));
    setOwnedAvgCost(String(it.ownedAvgCost ?? 0));
    setNotes(it.notes);
    setSubjectToFees(Boolean(it.subjectToFees));
    setIsActive(it.isActive);
    setModalOpen(true);
  };

  const openConversionsModal = async (it: ProduceItem) => {
    setConvModalItem(it);
    setConversions(it.unitConversions ?? []);
    try {
      const res = await erpApiClient.listProductConversions(it.id);
      setConversions(res.conversions);
    } catch {
      // fallback to snapshot conversions
    }
  };

  const handleSaveConversion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convModalItem || !convUnitName.trim()) return;
    setConvSaving(true);
    try {
      const res = await erpApiClient.upsertProductConversion({
        itemId: convModalItem.id,
        unitName: convUnitName.trim(),
        conversionFactor: Number(convFactor) || 1,
        barcode: convBarcode.trim(),
        defaultPurchasePrice: convPurchasePrice ? Number(convPurchasePrice) : null,
        defaultSalePrice: convSalePrice ? Number(convSalePrice) : null,
        isActive: true,
      });
      setConversions((prev) => {
        const filtered = prev.filter((c) => c.unitName !== res.conversion.unitName);
        return [...filtered, res.conversion];
      });
      setConvPurchasePrice('');
      setConvSalePrice('');
      setConvBarcode('');
      if (onRefreshWorkspace) await onRefreshWorkspace();
    } catch (err) {
      setExcelNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'تعذر حفظ معامل التحويل',
      });
    } finally {
      setConvSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const payload: Omit<ProduceItem, 'id'> = {
      code: code.trim() || String(101 + items.length),
      name: name.trim(),
      nameEn: nameEn.trim(),
      barcode: barcode.trim(),
      category,
      defaultUnit,
      defaultPrice: Number(defaultPrice) || 0,
      minStockQty: Number(minStockQty) || 0,
      reorderPoint: Number(reorderPoint) || 0,
      maxStockQty: Number(maxStockQty) || 0,
      valuationPolicy,
      trackBatches,
      trackExpiry,
      sellByWeight,
      allowFractional,
      subjectToFees,
      ownedStockQty: Number(ownedStockQty) || 0,
      ownedAvgCost: Number(ownedAvgCost) || 0,
      notes: notes.trim(),
      isActive,
    };
    if (editingId) {
      onUpdateItem({ id: editingId, ...payload });
    } else {
      onAddItem(payload);
    }
    setModalOpen(false);
  };

  const filtered = items.filter((it) => {
    if (categoryFilter !== 'الكل' && it.category !== categoryFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      it.name.toLowerCase().includes(q) ||
      it.code.toLowerCase().includes(q) ||
      (it.barcode ?? '').toLowerCase().includes(q) ||
      it.notes.toLowerCase().includes(q)
    );
  });

  const cycleCategory = (dir: 1 | -1) => {
    const order = ['الكل', ...CATEGORIES] as const;
    const idx = order.indexOf(categoryFilter);
    setCategoryFilter(order[(idx + dir + order.length) % order.length]);
  };

  useShortcutAction({
    new: () => openAdd(),
    search: () => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    },
    switchSubTabNext: () => cycleCategory(1),
    switchSubTabPrev: () => cycleCategory(-1),
    save: () => {
      if (modalOpen) formRef.current?.requestSubmit();
    },
    closeModal: () => {
      if (convModalItem) setConvModalItem(null);
      else if (deleteTarget) setDeleteTarget(null);
      else if (modalOpen) setModalOpen(false);
    },
  });

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-[var(--erp-brand-text)]">شاشة إدارة الأصناف والمنتجات التجارية</h1>
          <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
            تعريف الأصناف الزراعية والتجارية ومستلزماتها وتحديد الوحدات التحويلية وسياسات التقييم وحدود الطلب
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--erp-surface-2)] border border-[var(--erp-border)]">
            {(['الكل', ...CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  categoryFilter === cat
                    ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                    : 'text-[var(--erp-text-muted)] hover:text-[var(--erp-text)]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[var(--erp-text-soft)] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث بالاسم أو الكود أو الباركود..."
              className="border border-[var(--erp-border-strong)] pr-9 pl-3 py-1.5 text-xs bg-[var(--erp-input-bg)] text-[var(--erp-text)] w-52 focus:outline-none focus:border-[var(--erp-brand-border)]"
            />
          </div>

          <input
            ref={excelInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              try {
                const rows = await readSpreadsheetRows(file);
                const { items: parsed, errors } = parseProduceItemsFromRows(rows, items);
                if (errors.length > 0 && parsed.length === 0) {
                  setExcelNotice({ kind: 'err', text: errors.slice(0, 3).join(' | ') });
                  return;
                }
                if (onBulkImportItems) {
                  const res = await onBulkImportItems(parsed);
                  setExcelNotice({
                    kind: errors.length ? 'err' : 'ok',
                    text: `تم استيراد ${parsed.length} صنف (${res ? `إضافة ${res.createdCount}، تحديث ${res.updatedCount}` : 'تم الحفظ'})${
                      errors.length ? ` · تم تخطي ${errors.length} صف: ${errors[0]}` : ''
                    }`,
                  });
                } else {
                  parsed.forEach((p) => {
                    if (items.some((x) => x.id === p.id)) onUpdateItem(p);
                    else onAddItem(p);
                  });
                  setExcelNotice({ kind: 'ok', text: `تم استيراد ${parsed.length} صنف بنجاح.` });
                }
              } catch (err) {
                setExcelNotice({
                  kind: 'err',
                  text: err instanceof Error ? err.message : 'تعذر قراءة ملف الإكسل',
                });
              }
            }}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => exportItemsToExcel(filtered)}
            className="flex items-center gap-1.5 border border-[var(--erp-border-strong)] bg-[var(--erp-surface-2)] hover:bg-[var(--erp-row-hover)] text-[var(--erp-text)] px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>تصدير إكسل</span>
          </button>

          <button
            type="button"
            onClick={() => excelInputRef.current?.click()}
            className="flex items-center gap-1.5 border border-[var(--erp-border-strong)] bg-[var(--erp-surface-2)] hover:bg-[var(--erp-row-hover)] text-[var(--erp-brand-text)] px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>استيراد إكسل</span>
          </button>

          <button
            type="button"
            onClick={() => downloadItemsTemplate()}
            className="flex items-center gap-1.5 border border-[var(--erp-border-strong)] bg-[var(--erp-surface-2)] hover:bg-[var(--erp-row-hover)] text-[var(--erp-text-soft)] px-2.5 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap"
            title="تنزيل قالب إكسل للأصناف"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>قالب</span>
          </button>

          <button
            type="button"
            onClick={openAdd}
            title="إضافة صنف جديد (F2)"
            className="flex items-center gap-1.5 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة صنف جديد</span>
            <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
              F2
            </kbd>
          </button>
        </div>
      </div>

      {excelNotice && (
        <div
          className={`border px-4 py-2.5 text-xs font-semibold flex items-center justify-between ${
            excelNotice.kind === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-700 text-red-900 dark:text-red-200'
          }`}
        >
          <span>{excelNotice.text}</span>
          <button type="button" onClick={() => setExcelNotice(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
        <div className="overflow-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
              <tr>
                <th className="px-3 py-2.5 text-right">الكود</th>
                <th className="px-3 py-2.5 text-right">اسم الصنف</th>
                <th className="px-3 py-2.5 text-right">التصنيف</th>
                <th className="px-3 py-2.5 text-center">الوحدة الأساسية</th>
                <th className="px-3 py-2.5 text-center">السياسة</th>
                <th className="px-3 py-2.5 text-center">السعر الاسترشادي</th>
                <th className="px-3 py-2.5 text-center">حد الطلب</th>
                <th className="px-3 py-2.5 text-center">الرصيد المملوك</th>
                <th className="px-3 py-2.5 text-left">متوسط التكلفة</th>
                <th className="px-3 py-2.5 text-left">مبيعات الأمانات</th>
                <th className="px-3 py-2.5 text-center">الحالة</th>
                <th className="px-3 py-2.5 text-center w-28">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((it) => {
                const st = itemStats.get(it.name) ?? { qty: 0, amount: 0 };
                return (
                  <tr key={it.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                    <td className="px-3 py-2.5 font-num font-bold text-[var(--erp-brand-text)]">
                      <div>{it.code}</div>
                      {it.barcode && <div className="text-[10px] text-[var(--erp-text-soft)]">{it.barcode}</div>}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-[var(--erp-text)]">
                      <div>{it.name}</div>
                      {(it.unitConversions?.length ?? 0) > 0 && (
                        <div className="text-[10px] text-[var(--erp-text-soft)]">
                          {(it.unitConversions ?? []).map((u) => `${u.unitName}×${u.conversionFactor}`).join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-[var(--erp-text-muted)]">{it.category}</td>
                    <td className="px-3 py-2.5 text-center font-medium text-[var(--erp-text)]">{it.defaultUnit}</td>
                    <td className="px-3 py-2.5 text-center font-num text-[var(--erp-text-muted)]">
                      {it.valuationPolicy ?? 'FIFO'}
                    </td>
                    <td className="px-3 py-2.5 text-center font-num text-red-700 dark:text-red-400 font-semibold">
                      {formatNum(it.defaultPrice)}
                    </td>
                    <td className="px-3 py-2.5 text-center font-num text-[var(--erp-text-muted)]">
                      {formatNum(it.reorderPoint ?? 0)}
                    </td>
                    <td className="px-3 py-2.5 text-center font-num font-bold text-emerald-700 dark:text-emerald-400">
                      {formatNum(it.ownedStockQty ?? 0)}
                    </td>
                    <td className="px-3 py-2.5 text-left font-num text-[var(--erp-text-muted)]">
                      {formatNum(it.ownedAvgCost ?? 0)}
                    </td>
                    <td className="px-3 py-2.5 text-left font-num font-bold text-[var(--erp-brand-text)]">
                      {formatNum(st.amount)}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => onUpdateItem({ ...it, isActive: !it.isActive })}
                        className={`text-xs font-semibold cursor-pointer ${
                          it.isActive ? 'text-emerald-700 dark:text-emerald-400' : 'text-[var(--erp-text-soft)]'
                        }`}
                      >
                        {it.isActive ? 'نشط' : 'متوقف'}
                      </button>
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => openConversionsModal(it)}
                          title="وحدات القياس ومعاملات التحويل"
                          className="p-1 text-emerald-700 dark:text-emerald-400 hover:opacity-80 cursor-pointer"
                        >
                          <Scale className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(it)}
                          title="تعديل الصنف"
                          className="p-1 text-blue-700 dark:text-blue-400 hover:opacity-80 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(it)}
                          title="حذف الصنف"
                          className="p-1 text-red-600 dark:text-red-400 hover:opacity-80 cursor-pointer"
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
                  <td colSpan={12} className="py-10 text-center text-[var(--erp-text-soft)]">
                    لا توجد أصناف مطابقة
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
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] w-full max-w-xl shadow-xl text-[var(--erp-text)] max-h-[90vh] overflow-y-auto">
            <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-3 flex items-center justify-between">
              <h2 className="text-sm font-bold">
                {editingId ? 'تعديل بيانات الصنف' : 'إضافة صنف جديد'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="opacity-75 hover:opacity-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form ref={formRef} onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">كود الصنف</label>
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الباركود</label>
                  <input
                    type="text"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    placeholder="EAN / SKU"
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">التصنيف</label>
                  <AutocompleteSelect
                    size="sm"
                    value={category}
                    onChange={(v) => setCategory(v as ProduceItem['category'])}
                    options={CATEGORIES.map((c) => ({ value: c, label: c }))}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">اسم الصنف بالعربي *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="مثال: بطاط، طماط، مانجو، صناديق كرتون..."
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 text-sm"
                    autoFocus
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الاسم بالإنجليزي (اختياري)</label>
                  <input
                    type="text"
                    value={nameEn}
                    onChange={(e) => setNameEn(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الوحدة الأساسية</label>
                  <AutocompleteSelect
                    size="sm"
                    value={defaultUnit}
                    onChange={setDefaultUnit}
                    options={units.map((u) => ({ value: u.name, label: u.name, keywords: u.code }))}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">السعر الاسترشادي</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={defaultPrice}
                    onChange={(e) => setDefaultPrice(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">سياسة تقييم المخزون</label>
                  <select
                    value={valuationPolicy}
                    onChange={(e) => setValuationPolicy(e.target.value as 'FIFO' | 'MWAC')}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-2"
                  >
                    <option value="FIFO">الوارد أولاً صادر أولاً (FIFO)</option>
                    <option value="MWAC">المتوسط المرجح المتحرك (MWAC)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الحد الأدنى للمخزون</label>
                  <input
                    type="number"
                    min={0}
                    value={minStockQty}
                    onChange={(e) => setMinStockQty(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-1.5 font-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">نقطة إعادة الطلب</label>
                  <input
                    type="number"
                    min={0}
                    value={reorderPoint}
                    onChange={(e) => setReorderPoint(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-1.5 font-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الحد الأعلى</label>
                  <input
                    type="number"
                    min={0}
                    value={maxStockQty}
                    onChange={(e) => setMaxStockQty(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-1.5 font-num"
                  />
                </div>
              </div>

              {operatingMode === 'hybrid_inventory' && (
                <div className="grid grid-cols-2 gap-3 bg-emerald-50/50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 p-2.5">
                  <div>
                    <label className="block font-semibold text-emerald-900 dark:text-emerald-200 mb-1">رصيد المخزون المملوك</label>
                    <input
                      type="number"
                      min={0}
                      value={ownedStockQty}
                      onChange={(e) => setOwnedStockQty(e.target.value)}
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 font-num"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-emerald-900 dark:text-emerald-200 mb-1">متوسط التكلفة المرجح</label>
                    <input
                      type="number"
                      min={0}
                      value={ownedAvgCost}
                      onChange={(e) => setOwnedAvgCost(e.target.value)}
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 font-num"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={trackBatches} onChange={(e) => setTrackBatches(e.target.checked)} />
                  <span>تتبع الدفعات / التشغيلات (Batch)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={trackExpiry} onChange={(e) => setTrackExpiry(e.target.checked)} />
                  <span>تتبع تواريخ الصلاحية (Expiry)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={sellByWeight} onChange={(e) => setSellByWeight(e.target.checked)} />
                  <span>يباع بالوزن</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={allowFractional} onChange={(e) => setAllowFractional(e.target.checked)} />
                  <span>السماح بالكسور العشرية</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={subjectToFees} onChange={(e) => setSubjectToFees(e.target.checked)} />
                  <span className="font-semibold">خاضع للرسوم (الأمانات)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
                  <span>صنف نشط في الشاشات</span>
                </label>
              </div>

              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">ملاحظات</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--erp-border)]">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 border border-[var(--erp-border-strong)] text-[var(--erp-text-muted)] cursor-pointer hover:bg-[var(--erp-surface-2)]">
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] font-semibold hover:bg-[var(--erp-brand-hover)] cursor-pointer"
                >
                  حفظ الصنف
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Unit Conversions Modal */}
      {convModalItem && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] w-full max-w-lg shadow-xl text-[var(--erp-text)]">
            <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-3 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold">وحدات التحويل للصنف: {convModalItem.name}</h2>
                <p className="text-[11px] opacity-80">الوحدة الأساسية: {convModalItem.defaultUnit} (معامل = 1)</p>
              </div>
              <button type="button" onClick={() => setConvModalItem(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-4 text-xs">
              <table className="w-full border-collapse border border-[var(--erp-border)]">
                <thead className="bg-[var(--erp-surface-2)]">
                  <tr>
                    <th className="p-2 text-right border-b border-[var(--erp-border)]">الوحدة</th>
                    <th className="p-2 text-center border-b border-[var(--erp-border)]">معامل التحويل</th>
                    <th className="p-2 text-center border-b border-[var(--erp-border)]">سعر الشراء</th>
                    <th className="p-2 text-center border-b border-[var(--erp-border)]">سعر البيع</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="p-2 font-bold border-b border-[var(--erp-border)]">{convModalItem.defaultUnit} (أساسية)</td>
                    <td className="p-2 text-center font-num border-b border-[var(--erp-border)]">1</td>
                    <td className="p-2 text-center font-num border-b border-[var(--erp-border)]">-</td>
                    <td className="p-2 text-center font-num border-b border-[var(--erp-border)]">{formatNum(convModalItem.defaultPrice)}</td>
                  </tr>
                  {conversions.map((c) => (
                    <tr key={c.id}>
                      <td className="p-2 font-semibold border-b border-[var(--erp-border)]">{c.unitName}</td>
                      <td className="p-2 text-center font-num font-bold text-[var(--erp-brand-text)] border-b border-[var(--erp-border)]">
                        {c.conversionFactor}
                      </td>
                      <td className="p-2 text-center font-num border-b border-[var(--erp-border)]">
                        {c.defaultPurchasePrice !== null && c.defaultPurchasePrice !== undefined ? formatNum(c.defaultPurchasePrice) : '-'}
                      </td>
                      <td className="p-2 text-center font-num border-b border-[var(--erp-border)]">
                        {c.defaultSalePrice !== null && c.defaultSalePrice !== undefined ? formatNum(c.defaultSalePrice) : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <form onSubmit={handleSaveConversion} className="grid grid-cols-2 gap-3 pt-2 border-t border-[var(--erp-border)]">
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">اسم الوحدة الفرعية/الكبيرة</label>
                  <input
                    type="text"
                    required
                    value={convUnitName}
                    onChange={(e) => setConvUnitName(e.target.value)}
                    placeholder="مثال: طن، صندوق، ربطة"
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">
                    كم تساوي من ({convModalItem.defaultUnit})؟
                  </label>
                  <input
                    type="number"
                    required
                    min="0.0001"
                    step="0.0001"
                    value={convFactor}
                    onChange={(e) => setConvFactor(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 font-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">سعر شراء افتراضي (اختياري)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={convPurchasePrice}
                    onChange={(e) => setConvPurchasePrice(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 font-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">سعر بيع افتراضي (اختياري)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={convSalePrice}
                    onChange={(e) => setConvSalePrice(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 font-num"
                  />
                </div>
                <div className="col-span-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConvModalItem(null)}
                    className="px-4 py-1.5 border border-[var(--erp-border-strong)] cursor-pointer"
                  >
                    إغلاق
                  </button>
                  <button
                    type="submit"
                    disabled={convSaving}
                    className="px-4 py-1.5 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {convSaving ? 'جاري الحفظ...' : 'إضافة / تحديث وحدة التحويل'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Delete Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] w-full max-w-sm shadow-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-[var(--erp-text)]">تأكيد حذف الصنف</h3>
            <p className="text-xs text-[var(--erp-text-muted)]">
              هل تريد حذف الصنف <span className="font-bold text-red-700 dark:text-red-400">{deleteTarget.name}</span>؟
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className="px-4 py-1.5 text-xs border border-[var(--erp-border-strong)] text-[var(--erp-text-muted)] cursor-pointer hover:bg-[var(--erp-surface-2)]">
                تراجع
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteItem(deleteTarget.id);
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
