import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, ClipboardCheck, Plus } from 'lucide-react';
import { erpApiClient } from '../../services/erpApiClient';
import type {
  ConsignmentStockLot,
  FarmerSupplier,
  InventoryWarehouse,
  OwnershipTransferRecord,
  ProduceItem,
  StockCountRecord,
} from '../../types/accounting';
import { formatNum } from '../../utils/format';
import { AutocompleteSelect } from '../ui/AutocompleteSelect';

interface StockCountsAndOwnershipScreenProps {
  mode: 'stockCounts' | 'ownershipTransfers';
  items: ProduceItem[];
  suppliers: FarmerSupplier[];
  canAdjust: boolean;
  canPost: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onRefreshWorkspace?: () => Promise<void> | void;
}

export const StockCountsAndOwnershipScreen: React.FC<StockCountsAndOwnershipScreenProps> = ({
  mode,
  items,
  suppliers,
  canAdjust,
  canPost,
  onNotify,
  onRefreshWorkspace,
}) => {
  const [warehouses, setWarehouses] = useState<InventoryWarehouse[]>([]);
  const [consignmentLots, setConsignmentLots] = useState<ConsignmentStockLot[]>([]);
  const [counts, setCounts] = useState<StockCountRecord[]>([]);
  const [selectedCount, setSelectedCount] = useState<StockCountRecord | null>(null);
  const [countInputs, setCountInputs] = useState<Record<string, { qty: string; reason: string }>>({});

  // Create Stock Count Form
  const [scDate, setScDate] = useState(new Date().toISOString().slice(0, 10));
  const [scWarehouseId, setScWarehouseId] = useState('');
  const [scScope, setScScope] = useState<'AGENCY_OWNED' | 'FARMER_CONSIGNMENT'>('AGENCY_OWNED');
  const [scMode, setScMode] = useState<'periodic' | 'full' | 'cycle' | 'surprise'>('periodic');
  const [scNotes, setScNotes] = useState('');

  // Ownership Transfers
  const [transfers, setTransfers] = useState<OwnershipTransferRecord[]>([]);
  const [otDate, setOtDate] = useState(new Date().toISOString().slice(0, 10));
  const [otDirection, setOtDirection] = useState<'CONSIGNMENT_TO_OWNED' | 'OWNED_TO_CONSIGNMENT'>('CONSIGNMENT_TO_OWNED');
  const [otWarehouseId, setOtWarehouseId] = useState('');
  const [otSupplierId, setOtSupplierId] = useState(suppliers[0]?.id ?? '');
  const [otLotId, setOtLotId] = useState('');
  const [otItemId, setOtItemId] = useState(items[0]?.id ?? '');
  const [otQty, setOtQty] = useState('1');
  const [otCost, setOtCost] = useState('0');
  const [otNotes, setOtNotes] = useState('');

  const loadAll = async () => {
    try {
      const [whRes, invState, scRes, otRes] = await Promise.all([
        erpApiClient.listWarehousesAndLocations(),
        erpApiClient.getInventoryState(),
        erpApiClient.listStockCounts(),
        erpApiClient.listOwnershipTransfers(),
      ]);
      setWarehouses(whRes.warehouses);
      setConsignmentLots(invState.consignmentLots);
      setCounts(scRes.stockCounts);
      setTransfers(otRes.transfers);
      if (!scWarehouseId && whRes.warehouses[0]) setScWarehouseId(whRes.warehouses[0].id);
      if (!otWarehouseId && whRes.warehouses[0]) setOtWarehouseId(whRes.warehouses[0].id);
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر تحميل بيانات الجرد ونقل الملكية', 'error');
    }
  };

  useEffect(() => {
    void loadAll();
  }, [mode]);

  const handleCreateCount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scWarehouseId) return;
    try {
      const res = await erpApiClient.createStockCount({
        date: scDate,
        warehouseId: scWarehouseId,
        ownershipScope: scScope,
        countMode: scMode,
        notes: scNotes,
      });
      onNotify(`تم إنشاء جلسة الجرد ${res.stockCount.countNo}`);
      setSelectedCount(res.stockCount);
      const init: Record<string, { qty: string; reason: string }> = {};
      for (const l of res.stockCount.lines) {
        init[l.id] = { qty: l.countedQty !== null ? String(l.countedQty) : String(l.bookQty), reason: l.reason };
      }
      setCountInputs(init);
      await loadAll();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر إنشاء جلسة الجرد', 'error');
    }
  };

  const handleSaveCountLines = async () => {
    if (!selectedCount) return;
    try {
      const payload = selectedCount.lines.map((l) => ({
        id: l.id,
        countedQty: Number(countInputs[l.id]?.qty ?? l.bookQty),
        reason: countInputs[l.id]?.reason ?? '',
      }));
      const res = await erpApiClient.updateStockCountLines(selectedCount.id, payload);
      setSelectedCount(res.stockCount);
      onNotify('تم حفظ كميات الجرد الفعلي وحساب الفروقات');
      await loadAll();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر حفظ الجرد الفعلي', 'error');
    }
  };

  const handlePostCount = async (id: string) => {
    try {
      const res = await erpApiClient.postStockCount(id);
      setSelectedCount(res.stockCount);
      onNotify(`تم اعتماد وترحيل جلسة الجرد ${res.stockCount.countNo} وتحديث الأرصدة والقيود`);
      await loadAll();
      if (onRefreshWorkspace) await onRefreshWorkspace();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر ترحيل جلسة الجرد', 'error');
    }
  };

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await erpApiClient.createOwnershipTransfer({
        date: otDate,
        direction: otDirection,
        warehouseId: otWarehouseId,
        supplierId: otSupplierId || undefined,
        lotId: otLotId || undefined,
        notes: otNotes,
        lines: [
          {
            itemId: otItemId,
            qty: Number(otQty) || 1,
            unitCost: Number(otCost) || 0,
            lotId: otLotId || undefined,
          },
        ],
      });
      onNotify(`تم إنشاء مستند نقل الملكية ${res.transfer.transferNo}`);
      await loadAll();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر إنشاء مستند نقل الملكية', 'error');
    }
  };

  const handlePostTransfer = async (id: string) => {
    try {
      const res = await erpApiClient.postOwnershipTransfer(id);
      onNotify(`تم اعتماد وترحيل نقل الملكية ${res.transfer.transferNo} محاسبياً ومخزنياً`);
      await loadAll();
      if (onRefreshWorkspace) await onRefreshWorkspace();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر ترحيل مستند نقل الملكية', 'error');
    }
  };

  const whMap = new Map(warehouses.map((w) => [w.id, w.name]));

  if (mode === 'stockCounts') {
    return (
      <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-base font-bold text-[var(--erp-brand-text)]">الجرد الفعلي وتسويات فروقات المخزون</h1>
            <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
              جلسات جرد مفصولة تماماً: جرد المخزون المملوك للوكالة (يرحل قيد فائض/عجز) مقابل جرد أمانات المزارعين (يعدل اللوتات فقط)
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {canAdjust && (
            <form
              onSubmit={handleCreateCount}
              className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3 text-xs"
            >
              <div className="flex items-center gap-2 font-bold text-sm text-[var(--erp-brand-text)] border-b border-[var(--erp-border)] pb-2">
                <ClipboardCheck className="w-4 h-4" />
                <span>فتح جلسة جرد جديدة</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">التاريخ</label>
                  <input
                    type="date"
                    required
                    value={scDate}
                    onChange={(e) => setScDate(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 font-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">نوع الجرد</label>
                  <select
                    value={scMode}
                    onChange={(e) => setScMode(e.target.value as any)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5"
                  >
                    <option value="periodic">دوري</option>
                    <option value="full">شامل</option>
                    <option value="cycle">جزئي / دورة</option>
                    <option value="surprise">مفاجئ</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">المستودع *</label>
                <AutocompleteSelect
                  size="sm"
                  value={scWarehouseId}
                  onChange={setScWarehouseId}
                  options={warehouses.map((w) => ({ value: w.id, label: w.name, keywords: w.code }))}
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">نطاق الملكية (مفصول إلزامياً)</label>
                <select
                  value={scScope}
                  onChange={(e) => setScScope(e.target.value as any)}
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 font-semibold"
                >
                  <option value="AGENCY_OWNED">المخزون المملوك للوكالة فقط</option>
                  <option value="FARMER_CONSIGNMENT">أمانات المزارعين فقط</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">ملاحظات الجلسة</label>
                <input
                  value={scNotes}
                  onChange={(e) => setScNotes(e.target.value)}
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5"
                />
              </div>
              <button
                type="submit"
                className="w-full bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] py-2 font-semibold cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>توليد كشف الجرد من الأرصدة الدفترية</span>
              </button>
            </form>
          )}

          <div className={`${canAdjust ? 'lg:col-span-2' : 'lg:col-span-3'} space-y-4`}>
            <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
                  <tr>
                    <th className="p-2.5 text-right">رقم الجرد</th>
                    <th className="p-2.5 text-center">التاريخ</th>
                    <th className="p-2.5 text-right">المستودع</th>
                    <th className="p-2.5 text-center">نطاق الملكية</th>
                    <th className="p-2.5 text-center">الحالة</th>
                    <th className="p-2.5 text-center">عرض / تسوية</th>
                  </tr>
                </thead>
                <tbody>
                  {counts.map((c) => (
                    <tr key={c.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                      <td className="p-2.5 font-num font-bold text-[var(--erp-brand-text)]">{c.countNo}</td>
                      <td className="p-2.5 text-center font-num">{c.date}</td>
                      <td className="p-2.5">{whMap.get(c.warehouseId) ?? c.warehouseId}</td>
                      <td className="p-2.5 text-center font-semibold">
                        {c.ownershipScope === 'AGENCY_OWNED' ? 'مخزون مملوك للوكالة' : 'أمانات مزارعين'}
                      </td>
                      <td className="p-2.5 text-center font-semibold">{c.status}</td>
                      <td className="p-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCount(c);
                            const init: Record<string, { qty: string; reason: string }> = {};
                            for (const l of c.lines) {
                              init[l.id] = {
                                qty: l.countedQty !== null ? String(l.countedQty) : String(l.bookQty),
                                reason: l.reason,
                              };
                            }
                            setCountInputs(init);
                          }}
                          className="px-3 py-1 bg-[var(--erp-surface-2)] border border-[var(--erp-border-strong)] font-semibold cursor-pointer"
                        >
                          فتح السطور ({c.lines.length})
                        </button>
                      </td>
                    </tr>
                  ))}
                  {counts.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-[var(--erp-text-soft)]">
                        لا توجد جلسات جرد مسجلة
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {selectedCount && (
              <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--erp-border)] pb-2">
                  <div>
                    <h2 className="text-sm font-bold text-[var(--erp-brand-text)]">
                      تفاصيل الجرد الفعلي — {selectedCount.countNo}
                    </h2>
                    <span className="text-xs text-[var(--erp-text-soft)]">
                      {selectedCount.ownershipScope === 'AGENCY_OWNED' ? 'مملوك للوكالة' : 'أمانات مزارعين'} · الحالة: {selectedCount.status}
                    </span>
                  </div>
                  {selectedCount.status !== 'posted' && (
                    <div className="flex items-center gap-2">
                      {canAdjust && (
                        <button
                          type="button"
                          onClick={handleSaveCountLines}
                          className="px-3 py-1.5 text-xs border border-[var(--erp-border-strong)] bg-[var(--erp-surface-2)] font-semibold cursor-pointer"
                        >
                          حفظ العد واحتساب الفروقات
                        </button>
                      )}
                      {canPost && (
                        <button
                          type="button"
                          onClick={() => handlePostCount(selectedCount.id)}
                          className="px-3 py-1.5 text-xs bg-emerald-700 text-white font-semibold cursor-pointer flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>اعتماد وترحيل التسوية</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <table className="w-full text-xs border-collapse">
                  <thead className="bg-[var(--erp-surface-2)]">
                    <tr>
                      <th className="p-2 text-right">الصنف / اللوت</th>
                      <th className="p-2 text-center">الرصيد الدفتري</th>
                      <th className="p-2 text-center">الكمية الفعلية</th>
                      <th className="p-2 text-center">الفرق (كمية)</th>
                      <th className="p-2 text-center">أثر الفارق المالي</th>
                      <th className="p-2 text-right">السبب</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedCount.lines.map((l) => {
                      const inp = countInputs[l.id] ?? { qty: String(l.countedQty ?? l.bookQty), reason: l.reason };
                      const liveVar = (Number(inp.qty) || 0) - l.bookQty;
                      return (
                        <tr key={l.id} className="border-b border-[var(--erp-border)]">
                          <td className="p-2 font-semibold">{l.itemName}</td>
                          <td className="p-2 text-center font-num">{formatNum(l.bookQty)}</td>
                          <td className="p-2 text-center">
                            {selectedCount.status === 'posted' ? (
                              <span className="font-num font-bold">{formatNum(l.countedQty ?? l.bookQty)}</span>
                            ) : (
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={inp.qty}
                                onChange={(e) =>
                                  setCountInputs((prev) => ({
                                    ...prev,
                                    [l.id]: { ...inp, qty: e.target.value },
                                  }))
                                }
                                className="w-24 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1 text-center font-num"
                              />
                            )}
                          </td>
                          <td
                            className={`p-2 text-center font-num font-bold ${
                              liveVar < 0 ? 'text-red-700' : liveVar > 0 ? 'text-emerald-700' : ''
                            }`}
                          >
                            {liveVar > 0 ? `+${formatNum(liveVar)}` : formatNum(liveVar)}
                          </td>
                          <td className="p-2 text-center font-num">
                            {selectedCount.ownershipScope === 'AGENCY_OWNED'
                              ? formatNum(liveVar * l.unitCost)
                              : 'أمانة (كمي فقط)'}
                          </td>
                          <td className="p-2">
                            {selectedCount.status === 'posted' ? (
                              l.reason || '—'
                            ) : (
                              <input
                                value={inp.reason}
                                onChange={(e) =>
                                  setCountInputs((prev) => ({
                                    ...prev,
                                    [l.id]: { ...inp, reason: e.target.value },
                                  }))
                                }
                                placeholder="سبب الفارق..."
                                className="w-full border border-[var(--erp-border)] bg-[var(--erp-input-bg)] px-2 py-1"
                              />
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // mode === 'ownershipTransfers'
  const openLots = consignmentLots.filter((l) => l.status === 'open' && l.remainingQty > 0);

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4">
        <h1 className="text-base font-bold text-[var(--erp-brand-text)]">مستندات تحويل ونقل الملكية المخزنية</h1>
        <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
          المسار النظامي الوحيد لتحويل بضاعة من أمانة المزارع إلى المخزون المملوك للوكالة (أو العكس) بأثر مالي ومحاسبي موثق
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {canAdjust && (
          <form
            onSubmit={handleCreateTransfer}
            className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3 text-xs"
          >
            <div className="flex items-center gap-2 font-bold text-sm text-[var(--erp-brand-text)] border-b border-[var(--erp-border)] pb-2">
              <ArrowLeftRight className="w-4 h-4" />
              <span>إنشاء مستند نقل ملكية</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">التاريخ</label>
                <input
                  type="date"
                  required
                  value={otDate}
                  onChange={(e) => setOtDate(e.target.value)}
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 font-num"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">اتجاه التحويل</label>
                <select
                  value={otDirection}
                  onChange={(e) => setOtDirection(e.target.value as any)}
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5"
                >
                  <option value="CONSIGNMENT_TO_OWNED">من أمانة المزارع ← مخزون مملوك</option>
                  <option value="OWNED_TO_CONSIGNMENT">من مخزون مملوك ← أمانة</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">المستودع *</label>
              <AutocompleteSelect
                size="sm"
                value={otWarehouseId}
                onChange={setOtWarehouseId}
                options={warehouses.map((w) => ({ value: w.id, label: w.name, keywords: w.code }))}
              />
            </div>
            <div>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">المزارع / المورد *</label>
              <AutocompleteSelect
                size="sm"
                value={otSupplierId}
                onChange={setOtSupplierId}
                options={suppliers.map((s) => ({ value: s.id, label: s.name, keywords: s.code }))}
              />
            </div>
            {otDirection === 'CONSIGNMENT_TO_OWNED' && (
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">لوت الأمانة المصدر *</label>
                <AutocompleteSelect
                  size="sm"
                  value={otLotId}
                  onChange={(v) => {
                    setOtLotId(v);
                    const found = openLots.find((l) => l.id === v);
                    if (found) {
                      setOtItemId(found.itemId);
                      setOtSupplierId(found.supplierId);
                      setOtWarehouseId(found.warehouseId);
                    }
                  }}
                  placeholder="اختر لوت الأمانة..."
                  options={openLots.map((l) => ({
                    value: l.id,
                    label: `${l.lotCode} (متبقي: ${l.remainingQty})`,
                  }))}
                />
              </div>
            )}
            <div>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الصنف *</label>
              <AutocompleteSelect
                size="sm"
                value={otItemId}
                onChange={setOtItemId}
                options={items.map((i) => ({ value: i.id, label: i.name, keywords: i.code }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الكمية المحولة</label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={otQty}
                  onChange={(e) => setOtQty(e.target.value)}
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 font-num"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">سعر التملك / الوحدة</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={otCost}
                  onChange={(e) => setOtCost(e.target.value)}
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 font-num"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">بيان الاتفاق / الملاحظات</label>
              <input
                value={otNotes}
                onChange={(e) => setOtNotes(e.target.value)}
                className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5"
              />
            </div>
            <button
              type="submit"
              className="w-full bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] py-2 font-semibold cursor-pointer"
            >
              إنشاء مستند نقل الملكية (مسودة)
            </button>
          </form>
        )}

        <div className={`${canAdjust ? 'lg:col-span-2' : 'lg:col-span-3'} bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-auto`}>
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
              <tr>
                <th className="p-2.5 text-right">رقم المستند</th>
                <th className="p-2.5 text-center">التاريخ</th>
                <th className="p-2.5 text-right">الاتجاه</th>
                <th className="p-2.5 text-right">المزارع</th>
                <th className="p-2.5 text-left">القيمة الإجمالية</th>
                <th className="p-2.5 text-center">الحالة</th>
                <th className="p-2.5 text-center">ترحيل</th>
              </tr>
            </thead>
            <tbody>
              {transfers.map((t) => (
                <tr key={t.id} className="border-b border-[var(--erp-border)]">
                  <td className="p-2.5 font-num font-bold text-[var(--erp-brand-text)]">{t.transferNo}</td>
                  <td className="p-2.5 text-center font-num">{t.date}</td>
                  <td className="p-2.5">
                    {t.direction === 'CONSIGNMENT_TO_OWNED' ? 'أمانة ← مملوك للوكالة' : 'مملوك ← أمانة'}
                  </td>
                  <td className="p-2.5">{t.supplierName || '—'}</td>
                  <td className="p-2.5 text-left font-num font-bold">{formatNum(t.totalAmount)}</td>
                  <td className="p-2.5 text-center font-semibold">{t.status}</td>
                  <td className="p-2.5 text-center">
                    {t.status !== 'posted' && canPost ? (
                      <button
                        type="button"
                        onClick={() => handlePostTransfer(t.id)}
                        className="px-3 py-1 bg-emerald-700 text-white font-semibold cursor-pointer"
                      >
                        اعتماد وترحيل
                      </button>
                    ) : (
                      <span className="text-[var(--erp-text-soft)]">مرحّل</span>
                    )}
                  </td>
                </tr>
              ))}
              {transfers.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-[var(--erp-text-soft)]">
                    لا توجد مستندات نقل ملكية مسجلة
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
