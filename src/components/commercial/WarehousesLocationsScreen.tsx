import React, { useEffect, useState } from 'react';
import { MapPin, Plus, Warehouse as WarehouseIcon } from 'lucide-react';
import { erpApiClient } from '../../services/erpApiClient';
import type {
  Branch,
  InventoryReservationRecord,
  InventoryWarehouse,
  ProduceItem,
  WarehouseLocation,
} from '../../types/accounting';
import { formatNum } from '../../utils/format';
import { AutocompleteSelect } from '../ui/AutocompleteSelect';

interface WarehousesLocationsScreenProps {
  branches: Branch[];
  items: ProduceItem[];
  canManage: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onRefreshWorkspace?: () => Promise<void> | void;
}

const WAREHOUSE_TYPES: Array<{ value: NonNullable<InventoryWarehouse['warehouseType']>; label: string }> = [
  { value: 'main', label: 'مستودع رئيسي' },
  { value: 'branch', label: 'مستودع فرعي' },
  { value: 'cold', label: 'ثلاجة / تبريد' },
  { value: 'consignment', label: 'مستودع أمانات' },
  { value: 'virtual', label: 'افتراضي / عبور' },
];

const ZONE_TYPES: Array<{ value: WarehouseLocation['zoneType']; label: string }> = [
  { value: 'storage', label: 'تخزين رئيسي' },
  { value: 'receiving', label: 'استلام وفحص' },
  { value: 'sorting', label: 'فرز وتعبئة' },
  { value: 'picking', label: 'تجهيز وصرف' },
  { value: 'returns', label: 'مرتجعات سليمة' },
  { value: 'damaged', label: 'تالف ومستبعد' },
];

export const WarehousesLocationsScreen: React.FC<WarehousesLocationsScreenProps> = ({
  branches,
  items,
  canManage,
  onNotify,
  onRefreshWorkspace,
}) => {
  const [warehouses, setWarehouses] = useState<InventoryWarehouse[]>([]);
  const [locations, setLocations] = useState<WarehouseLocation[]>([]);
  const [locBalances, setLocBalances] = useState<
    Array<{ id: string; warehouseId: string; locationId: string; itemId: string; qtyOnHand: number; reservedQty: number; damagedQty: number }>
  >([]);
  const [reservations, setReservations] = useState<InventoryReservationRecord[]>([]);
  const [selectedWhId, setSelectedWhId] = useState<string>('');
  const [subTab, setSubTab] = useState<'warehouses' | 'locations' | 'reservations'>('warehouses');

  // Warehouse form
  const [whCode, setWhCode] = useState('');
  const [whName, setWhName] = useState('');
  const [whBranchId, setWhBranchId] = useState(branches[0]?.id ?? 'br-main');
  const [whManager, setWhManager] = useState('');
  const [whAddress, setWhAddress] = useState('');
  const [whType, setWhType] = useState<NonNullable<InventoryWarehouse['warehouseType']>>('main');
  const [whAllowNeg, setWhAllowNeg] = useState(false);

  // Location form
  const [locCode, setLocCode] = useState('');
  const [locName, setLocName] = useState('');
  const [locZone, setLocZone] = useState<WarehouseLocation['zoneType']>('storage');

  const loadData = async () => {
    try {
      const [whRes, resRes] = await Promise.all([
        erpApiClient.listWarehousesAndLocations(),
        erpApiClient.listInventoryReservations(),
      ]);
      setWarehouses(whRes.warehouses);
      setLocations(whRes.locations);
      setLocBalances(whRes.locationBalances);
      setReservations(resRes.reservations);
      if (!selectedWhId && whRes.warehouses[0]) {
        setSelectedWhId(whRes.warehouses[0].id);
      }
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر تحميل بيانات المستودعات', 'error');
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleSaveWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!whCode.trim() || !whName.trim()) return;
    try {
      await erpApiClient.upsertWarehouse({
        branchId: whBranchId || branches[0]?.id || 'br-main',
        code: whCode.trim(),
        name: whName.trim(),
        managerName: whManager.trim(),
        address: whAddress.trim(),
        warehouseType: whType,
        allowNegativeStock: whAllowNeg,
        isActive: true,
      });
      setWhCode('');
      setWhName('');
      setWhManager('');
      setWhAddress('');
      onNotify('تم حفظ المستودع وإنشاء مواقع التخزين والتالف الافتراضية بنجاح');
      await loadData();
      if (onRefreshWorkspace) await onRefreshWorkspace();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر حفظ المستودع', 'error');
    }
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWhId || !locCode.trim() || !locName.trim()) return;
    try {
      await erpApiClient.upsertWarehouseLocation({
        warehouseId: selectedWhId,
        code: locCode.trim(),
        name: locName.trim(),
        zoneType: locZone,
        isActive: true,
      });
      setLocCode('');
      setLocName('');
      onNotify('تم حفظ موقع التخزين بنجاح');
      await loadData();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر حفظ موقع التخزين', 'error');
    }
  };

  const itemById = new Map(items.map((i) => [i.id, i]));
  const whById = new Map(warehouses.map((w) => [w.id, w]));
  const filteredLocations = locations.filter((l) => !selectedWhId || l.warehouseId === selectedWhId);

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-[var(--erp-brand-text)]">إدارة المستودعات ومواقع التخزين والحجوزات</h1>
          <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
            تحديد المستودعات ومناطق التخزين والفحص والتالف ومتابعة الكميات المحجوزة لأوامر البيع
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[var(--erp-surface-2)] border border-[var(--erp-border)]">
          <button
            type="button"
            onClick={() => setSubTab('warehouses')}
            className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              subTab === 'warehouses' ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]' : 'text-[var(--erp-text-muted)]'
            }`}
          >
            المستودعات ({warehouses.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('locations')}
            className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              subTab === 'locations' ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]' : 'text-[var(--erp-text-muted)]'
            }`}
          >
            المواقع الداخلية ({locations.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('reservations')}
            className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              subTab === 'reservations' ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]' : 'text-[var(--erp-text-muted)]'
            }`}
          >
            حجوزات أوامر البيع ({reservations.filter((r) => r.status === 'active').length})
          </button>
        </div>
      </div>

      {subTab === 'warehouses' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {canManage && (
            <form
              onSubmit={handleSaveWarehouse}
              className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3 text-xs"
            >
              <div className="flex items-center gap-2 font-bold text-sm text-[var(--erp-brand-text)] border-b border-[var(--erp-border)] pb-2">
                <WarehouseIcon className="w-4 h-4" />
                <span>إضافة مستودع جديد</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الكود *</label>
                  <input
                    required
                    value={whCode}
                    onChange={(e) => setWhCode(e.target.value)}
                    placeholder="WH-02"
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 font-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الفرع *</label>
                  <AutocompleteSelect
                    size="sm"
                    value={whBranchId}
                    onChange={setWhBranchId}
                    options={branches.map((b) => ({ value: b.id, label: b.name, keywords: b.code }))}
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">اسم المستودع *</label>
                <input
                  required
                  value={whName}
                  onChange={(e) => setWhName(e.target.value)}
                  placeholder="مثال: ثلاجة التبريد المركزية"
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">نوع المستودع</label>
                  <select
                    value={whType}
                    onChange={(e) => setWhType(e.target.value as any)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5"
                  >
                    {WAREHOUSE_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">أمين المستودع</label>
                  <input
                    value={whManager}
                    onChange={(e) => setWhManager(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">العنوان / الموقع</label>
                <input
                  value={whAddress}
                  onChange={(e) => setWhAddress(e.target.value)}
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={whAllowNeg} onChange={(e) => setWhAllowNeg(e.target.checked)} />
                <span>السماح بالصرف بالسالب في هذا المستودع (استثنائي)</span>
              </label>
              <button
                type="submit"
                className="w-full flex items-center justify-center gap-1.5 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] py-2 font-semibold cursor-pointer hover:bg-[var(--erp-brand-hover)]"
              >
                <Plus className="w-4 h-4" />
                <span>حفظ المستودع</span>
              </button>
            </form>
          )}

          <div className={`${canManage ? 'lg:col-span-2' : 'lg:col-span-3'} bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-auto`}>
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
                <tr>
                  <th className="p-2.5 text-right">الكود</th>
                  <th className="p-2.5 text-right">اسم المستودع</th>
                  <th className="p-2.5 text-right">النوع</th>
                  <th className="p-2.5 text-right">الأمين</th>
                  <th className="p-2.5 text-center">الصلاحيات التشغيلية</th>
                  <th className="p-2.5 text-center">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {warehouses.map((w) => (
                  <tr key={w.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                    <td className="p-2.5 font-num font-bold text-[var(--erp-brand-text)]">{w.code}</td>
                    <td className="p-2.5 font-semibold">
                      <div>{w.name}</div>
                      {w.address && <div className="text-[11px] text-[var(--erp-text-soft)]">{w.address}</div>}
                    </td>
                    <td className="p-2.5 text-[var(--erp-text-muted)]">
                      {WAREHOUSE_TYPES.find((t) => t.value === w.warehouseType)?.label ?? 'رئيسي'}
                    </td>
                    <td className="p-2.5 text-[var(--erp-text-muted)]">{w.managerName || '—'}</td>
                    <td className="p-2.5 text-center text-[11px] text-[var(--erp-text-soft)]">
                      {w.allowReceipt !== false ? 'استلام' : ''}
                      {w.allowIssue !== false ? ' · صرف' : ''}
                      {w.allowTransfer !== false ? ' · تحويل' : ''}
                    </td>
                    <td className="p-2.5 text-center font-semibold text-emerald-700 dark:text-emerald-400">
                      {w.isActive ? 'نشط' : 'متوقف'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'locations' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {canManage && (
            <form
              onSubmit={handleSaveLocation}
              className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3 text-xs"
            >
              <div className="flex items-center gap-2 font-bold text-sm text-[var(--erp-brand-text)] border-b border-[var(--erp-border)] pb-2">
                <MapPin className="w-4 h-4" />
                <span>إضافة موقع تخزين داخلي (Bin / Zone)</span>
              </div>
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">المستودع *</label>
                <AutocompleteSelect
                  size="sm"
                  value={selectedWhId}
                  onChange={setSelectedWhId}
                  options={warehouses.map((w) => ({ value: w.id, label: w.name, keywords: w.code }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">كود الموقع *</label>
                  <input
                    required
                    value={locCode}
                    onChange={(e) => setLocCode(e.target.value)}
                    placeholder="LOC-A1"
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 font-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">تصنيف المنطقة</label>
                  <select
                    value={locZone}
                    onChange={(e) => setLocZone(e.target.value as WarehouseLocation['zoneType'])}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5"
                  >
                    {ZONE_TYPES.map((z) => (
                      <option key={z.value} value={z.value}>
                        {z.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">اسم الموقع *</label>
                <input
                  required
                  value={locName}
                  onChange={(e) => setLocName(e.target.value)}
                  placeholder="مثال: ممر أ - رف التبريد 1"
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5"
                />
              </div>
              <button
                type="submit"
                className="w-full bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] py-2 font-semibold cursor-pointer"
              >
                حفظ الموقع
              </button>
            </form>
          )}

          <div className={`${canManage ? 'lg:col-span-2' : 'lg:col-span-3'} bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-auto`}>
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
                <tr>
                  <th className="p-2.5 text-right">المستودع</th>
                  <th className="p-2.5 text-right">كود الموقع</th>
                  <th className="p-2.5 text-right">اسم الموقع</th>
                  <th className="p-2.5 text-center">نوع المنطقة</th>
                  <th className="p-2.5 text-left">إجمالي الكمية بالموقع</th>
                </tr>
              </thead>
              <tbody>
                {filteredLocations.map((loc) => {
                  const qtySum = locBalances
                    .filter((b) => b.locationId === loc.id)
                    .reduce((s, b) => s + b.qtyOnHand, 0);
                  return (
                    <tr key={loc.id} className="border-b border-[var(--erp-border)]">
                      <td className="p-2.5 text-[var(--erp-text-muted)]">{whById.get(loc.warehouseId)?.name ?? loc.warehouseId}</td>
                      <td className="p-2.5 font-num font-bold">{loc.code}</td>
                      <td className="p-2.5 font-semibold">{loc.name}</td>
                      <td className="p-2.5 text-center">{ZONE_TYPES.find((z) => z.value === loc.zoneType)?.label ?? loc.zoneType}</td>
                      <td className="p-2.5 text-left font-num font-bold text-[var(--erp-brand-text)]">{formatNum(qtySum)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'reservations' && (
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
              <tr>
                <th className="p-2.5 text-right">المستودع</th>
                <th className="p-2.5 text-right">الصنف (مملوك فقط)</th>
                <th className="p-2.5 text-center">الكمية المحجوزة</th>
                <th className="p-2.5 text-center">المنفذ منها</th>
                <th className="p-2.5 text-center">المتبقي محجوزاً</th>
                <th className="p-2.5 text-center">الحالة</th>
              </tr>
            </thead>
            <tbody>
              {reservations.map((r) => (
                <tr key={r.id} className="border-b border-[var(--erp-border)]">
                  <td className="p-2.5">{whById.get(r.warehouseId)?.name ?? r.warehouseId}</td>
                  <td className="p-2.5 font-semibold">{itemById.get(r.itemId)?.name ?? r.itemId}</td>
                  <td className="p-2.5 text-center font-num">{formatNum(r.qty)}</td>
                  <td className="p-2.5 text-center font-num">{formatNum(r.fulfilledQty)}</td>
                  <td className="p-2.5 text-center font-num font-bold">{formatNum(Math.max(0, r.qty - r.fulfilledQty))}</td>
                  <td className="p-2.5 text-center font-semibold">
                    {r.status === 'active' ? 'محجوز نشط' : r.status === 'fulfilled' ? 'منفذ بالكامل' : 'محرر'}
                  </td>
                </tr>
              ))}
              {reservations.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-[var(--erp-text-soft)]">
                    لا توجد حجوزات مخزون مسجلة حالياً
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
