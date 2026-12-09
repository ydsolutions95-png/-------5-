import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  CheckCircle2,
  Coins,
  Layers,
  PackageCheck,
  Plus,
  RefreshCw,
  ShieldAlert,
  Warehouse as WarehouseIcon,
  X,
} from 'lucide-react';
import {
  Cashbox,
  ConsignmentStockLot,
  ConsignmentStockMovement,
  Currency,
  FarmerAdvance,
  FarmerSupplier,
  OwnedInventoryBalance,
  OwnedInventoryCostLayer,
  OwnedInventoryMovement,
  ProduceItem,
  Warehouse,
} from '../types/accounting';
import { erpApiClient, InventoryStatePayload } from '../services/erpApiClient';
import { formatDateSlash, formatNum } from '../utils/format';
import { AutocompleteSelect } from './ui/AutocompleteSelect';

interface InventoryConsignmentScreenProps {
  authMode: 'cloud' | 'server' | 'offlineDemo';
  suppliers: FarmerSupplier[];
  produceItems: ProduceItem[];
  cashboxes: Cashbox[];
  currencies: Currency[];
  canManageInventory: boolean;
  canApproveOrPostAdvances: boolean;
  onNotify: (text: string, kind?: 'ok' | 'err') => void;
  onRefreshWorkspace: () => Promise<unknown>;
}

type InventorySubTab = 'owned' | 'consignment' | 'advances';

const MOVEMENT_TYPE_LABELS: Record<OwnedInventoryMovement['movementType'], string> = {
  PURCHASE_IN: 'توريد شراء مملوك',
  OWNED_SALE_OUT: 'صرف بيع مملوك',
  SALE_RETURN: 'مرتجع مبيعات مملوك',
  PURCHASE_RETURN: 'مرتجع مشتريات',
  TRANSFER_OUT: 'تحويل صادر لمستودع',
  TRANSFER_IN: 'تحويل وارد من مستودع',
  STOCKTAKE_ADJUSTMENT: 'تسوية جرد مخزني',
  ADJUSTMENT: 'تعديل مخزني',
  DAMAGED: 'تالف ومستبعد',
  INTERNAL_USE: 'استخدام داخلي',
  LOSS: 'عجز / فقد',
  OWNERSHIP_IN: 'تحويل ملكية وارد (شراء أمانة)',
  OWNERSHIP_OUT: 'تحويل ملكية صادر',
};

export const InventoryConsignmentScreen: React.FC<InventoryConsignmentScreenProps> = ({
  authMode,
  suppliers,
  produceItems,
  cashboxes,
  currencies,
  canManageInventory,
  canApproveOrPostAdvances,
  onNotify,
  onRefreshWorkspace,
}) => {
  const [subTab, setSubTab] = useState<InventorySubTab>('owned');
  const [loading, setLoading] = useState(false);
  const [state, setState] = useState<InventoryStatePayload | null>(null);
  const [advances, setAdvances] = useState<FarmerAdvance[]>([]);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const defaultCur = useMemo(
    () => currencies.find((c) => c.isDefault)?.code ?? currencies[0]?.code ?? 'YER',
    [currencies]
  );

  const loadData = useCallback(async () => {
    if (authMode === 'offlineDemo') return;
    setLoading(true);
    try {
      const [invRes, advRes] = await Promise.all([
        erpApiClient.getInventoryState(),
        erpApiClient.listFarmerAdvances(),
      ]);
      setState(invRes);
      setAdvances(advRes.advances);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تحميل بيانات المخزون والأمانات';
      setNotice({ kind: 'err', text: msg });
    } finally {
      setLoading(false);
    }
  }, [authMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const warehouses: Warehouse[] = state?.warehouses ?? [];
  const ownedBalances: OwnedInventoryBalance[] = state?.ownedBalances ?? [];
  const costLayers: OwnedInventoryCostLayer[] = state?.ownedCostLayers ?? [];
  const ownedMovements: OwnedInventoryMovement[] = state?.ownedMovements ?? [];
  const consignmentLots: ConsignmentStockLot[] = state?.consignmentLots ?? [];
  const consignmentMovements: ConsignmentStockMovement[] = state?.consignmentMovements ?? [];

  // Forms — Owned Movement
  const [movWarehouseId, setMovWarehouseId] = useState('');
  const [movItemId, setMovItemId] = useState(produceItems[0]?.id ?? '');
  const [movType, setMovType] = useState<'PURCHASE_IN' | 'OWNED_SALE_OUT' | 'SALE_RETURN' | 'PURCHASE_RETURN' | 'STOCKTAKE_ADJUSTMENT'>('PURCHASE_IN');
  const [movValuation, setMovValuation] = useState<'MWAC' | 'FIFO'>('FIFO');
  const [movQty, setMovQty] = useState('');
  const [movUnitCost, setMovUnitCost] = useState('');
  const [movSupplierId, setMovSupplierId] = useState('');
  const [movDate, setMovDate] = useState('2026-06-28');
  const [movNotes, setMovNotes] = useState('');

  // Forms — Transfer
  const [trFromWh, setTrFromWh] = useState('');
  const [trToWh, setTrToWh] = useState('');
  const [trItemId, setTrItemId] = useState(produceItems[0]?.id ?? '');
  const [trQty, setTrQty] = useState('');
  const [trDate, setTrDate] = useState('2026-06-28');
  const [trNotes, setTrNotes] = useState('');

  // Forms — Consignment Lot
  const [lotFarmerId, setLotFarmerId] = useState(suppliers[0]?.id ?? '');
  const [lotWarehouseId, setLotWarehouseId] = useState('');
  const [lotItemId, setLotItemId] = useState(produceItems[0]?.id ?? '');
  const [lotQty, setLotQty] = useState('');
  const [lotExpectedPrice, setLotExpectedPrice] = useState('');
  const [lotDate, setLotDate] = useState('2026-06-28');
  const [lotNotes, setLotNotes] = useState('');

  // Forms — Consignment Action (Sale / Return / Damage)
  const [conActionKind, setConActionKind] = useState<'SALE' | 'RETURN' | 'DAMAGE'>('SALE');
  const [conLotId, setConLotId] = useState('');
  const [conActionQty, setConActionQty] = useState('');
  const [conSalePrice, setConSalePrice] = useState('');
  const [conActionDate, setConActionDate] = useState('2026-06-28');
  const [conActionReason, setConActionReason] = useState('');

  // Forms — Farmer Advance
  const [advSupplierId, setAdvSupplierId] = useState(suppliers[0]?.id ?? '');
  const [advKind, setAdvKind] = useState<'cash' | 'in_kind'>('cash');
  const [advCashboxId, setAdvCashboxId] = useState(cashboxes[0]?.id ?? '');
  const [advWarehouseId, setAdvWarehouseId] = useState('');
  const [advItemId, setAdvItemId] = useState(produceItems[0]?.id ?? '');
  const [advQty, setAdvQty] = useState('');
  const [advAmount, setAdvAmount] = useState('');
  const [advDate, setAdvDate] = useState('2026-06-28');
  const [advNotes, setAdvNotes] = useState('');

  useEffect(() => {
    if (warehouses.length > 0) {
      if (!movWarehouseId) setMovWarehouseId(warehouses[0].id);
      if (!lotWarehouseId) setLotWarehouseId(warehouses[0].id);
      if (!advWarehouseId) setAdvWarehouseId(warehouses[0].id);
      if (!trFromWh) setTrFromWh(warehouses[0].id);
      if (!trToWh) setTrToWh(warehouses[1]?.id ?? warehouses[0].id);
    }
  }, [advWarehouseId, lotWarehouseId, movWarehouseId, trFromWh, trToWh, warehouses]);

  useEffect(() => {
    if (!conLotId && consignmentLots.length > 0) {
      const openLot = consignmentLots.find((l) => l.remainingQty > 0) ?? consignmentLots[0];
      if (openLot) setConLotId(openLot.id);
    }
  }, [conLotId, consignmentLots]);

  const totalOwnedValue = useMemo(
    () => ownedBalances.reduce((s, b) => s + (b.totalCostValue || 0), 0),
    [ownedBalances]
  );
  const totalOwnedQty = useMemo(
    () => ownedBalances.reduce((s, b) => s + (b.qtyOnHand || 0), 0),
    [ownedBalances]
  );
  const totalConsignmentRemaining = useMemo(
    () => consignmentLots.reduce((s, l) => s + (l.remainingQty || 0), 0),
    [consignmentLots]
  );
  const openAdvancesTotal = useMemo(
    () =>
      advances
        .filter((a) => a.status === 'posted' && !a.settlementId)
        .reduce((s, a) => s + a.amount * (a.exchangeRate || 1), 0),
    [advances]
  );

  const itemName = (id: string) => produceItems.find((i) => i.id === id)?.name ?? id;
  const whName = (id: string) => warehouses.find((w) => w.id === id)?.name ?? id;
  const supplierName = (id: string) => suppliers.find((s) => s.id === id)?.name ?? id;

  const handleRecordOwnedMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(movQty);
    const unitCost = Number(movUnitCost);
    if (!movWarehouseId || !movItemId || !(qty > 0)) {
      setNotice({ kind: 'err', text: 'يرجى تحديد المستودع والصنف وكمية موجبة.' });
      return;
    }
    try {
      const res = await erpApiClient.recordOwnedMovement({
        warehouseId: movWarehouseId,
        itemId: movItemId,
        movementType: movType,
        qty,
        unitCost: Number.isFinite(unitCost) && unitCost >= 0 ? unitCost : undefined,
        valuationMethod: movValuation,
        supplierId: movSupplierId || undefined,
        date: movDate,
        idempotencyKey: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        notes: movNotes.trim() || undefined,
      });
      setMovQty('');
      setMovUnitCost('');
      setMovNotes('');
      const msg = `تم تسجيل الحركة المخزنية (${MOVEMENT_TYPE_LABELS[movType]} - #${res.movementId.slice(-6)}) بنجاح.`;
      setNotice({ kind: 'ok', text: msg });
      onNotify(msg);
      await Promise.all([loadData(), onRefreshWorkspace()]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'فشل تسجيل الحركة المخزنية';
      setNotice({ kind: 'err', text: msg });
      onNotify(msg, 'err');
    }
  };

  const handleTransferOwned = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(trQty);
    if (!trFromWh || !trToWh || trFromWh === trToWh || !trItemId || !(qty > 0)) {
      setNotice({ kind: 'err', text: 'يرجى اختيار مستودع مصدر ووجهة مختلفين وكمية صحيحة.' });
      return;
    }
    try {
      await erpApiClient.transferOwnedStock({
        fromWarehouseId: trFromWh,
        toWarehouseId: trToWh,
        itemId: trItemId,
        qty,
        date: trDate,
        idempotencyKey: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        notes: trNotes.trim() || undefined,
      });
      setTrQty('');
      setTrNotes('');
      const msg = 'تم تنفيذ التحويل المخزني بين المستودعات مع ترحيل طبقات FIFO بنجاح.';
      setNotice({ kind: 'ok', text: msg });
      onNotify(msg);
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'فشل التحويل المخزني';
      setNotice({ kind: 'err', text: msg });
      onNotify(msg, 'err');
    }
  };

  const handleCreateConsignmentLot = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(lotQty);
    if (!lotFarmerId || !lotWarehouseId || !lotItemId || !(qty > 0)) {
      setNotice({ kind: 'err', text: 'يرجى تحديد المزارع والمستودع والصنف والكمية المستلمة.' });
      return;
    }
    try {
      await erpApiClient.createConsignmentLot({
        supplierId: lotFarmerId,
        warehouseId: lotWarehouseId,
        itemId: lotItemId,
        lotCode: `LOT-${Date.now().toString().slice(-6)}`,
        receivedQty: qty,
        receivedDate: lotDate,
        commissionRate: 5,
      });
      setLotQty('');
      setLotExpectedPrice('');
      setLotNotes('');
      const msg = 'تم استلام شحنة الأمانات المعزولة (Zero Owned Cost) بنجاح.';
      setNotice({ kind: 'ok', text: msg });
      onNotify(msg);
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تسجيل استلام الأمانات';
      setNotice({ kind: 'err', text: msg });
      onNotify(msg, 'err');
    }
  };

  const handleConsignmentAction = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(conActionQty);
    if (!conLotId || !(qty > 0)) {
      setNotice({ kind: 'err', text: 'يرجى تحديد شحنة الأمانة والكمية المطلوبة.' });
      return;
    }
    try {
      if (conActionKind === 'SALE') {
        const salePrice = Number(conSalePrice);
        if (!(salePrice > 0)) {
          setNotice({ kind: 'err', text: 'يرجى تحديد سعر بيع موجب لعملية تصريف الأمانة.' });
          return;
        }
        await erpApiClient.recordConsignmentSale({
          lotId: conLotId,
          qty,
          salePrice,
          idempotencyKey: `cs-sale-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          notes: conActionReason.trim() || undefined,
        });
      } else if (conActionKind === 'RETURN') {
        await erpApiClient.returnConsignmentToFarmer({
          lotId: conLotId,
          qty,
          idempotencyKey: `cs-ret-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          notes: conActionReason.trim() || undefined,
        });
      } else {
        await erpApiClient.recordConsignmentDamage({
          lotId: conLotId,
          qty,
          idempotencyKey: `cs-dmg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          reason: conActionReason.trim() || 'تلف / هدر أمانات مزارع',
        });
      }
      setConActionQty('');
      setConSalePrice('');
      setConActionReason('');
      const msg =
        conActionKind === 'SALE'
          ? 'تم صرف مبيعات الأمانة وتحديث الرصيد المتبقي بقفل فوري.'
          : conActionKind === 'RETURN'
          ? 'تم إرجاع الكمية للمزارع من شحنة الأمانة.'
          : 'تم تسجيل التلف / الهدر في شحنة الأمانة.';
      setNotice({ kind: 'ok', text: msg });
      onNotify(msg);
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'فشلت عملية الأمانات';
      setNotice({ kind: 'err', text: msg });
      onNotify(msg, 'err');
    }
  };

  const handleCreateAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(advAmount);
    if (!advSupplierId || !(amt > 0)) {
      setNotice({ kind: 'err', text: 'يرجى تحديد المزارع ومبلغ السلفة.' });
      return;
    }
    if (advKind === 'cash' && !advCashboxId) {
      setNotice({ kind: 'err', text: 'يرجى تحديد الصندوق للسلفة النقدية.' });
      return;
    }
    if (advKind === 'in_kind' && (!advWarehouseId || !advItemId || !(Number(advQty) > 0))) {
      setNotice({ kind: 'err', text: 'للسلفة العينية يرجى تحديد المستودع والصنف والكمية.' });
      return;
    }
    try {
      const res = await erpApiClient.createFarmerAdvance({
        supplierId: advSupplierId,
        date: advDate,
        advanceKind: advKind,
        amount: amt,
        currencyCode: defaultCur,
        cashboxId: advKind === 'cash' ? advCashboxId : undefined,
        warehouseId: advKind === 'in_kind' ? advWarehouseId : undefined,
        itemId: advKind === 'in_kind' ? advItemId : undefined,
        qty: advKind === 'in_kind' ? Number(advQty) : undefined,
        notes: advNotes.trim() || undefined,
      });
      setAdvAmount('');
      setAdvQty('');
      setAdvNotes('');
      const msg = `تم إنشاء مسودة السلفة رقم #${res.advance.advanceNo} بنجاح.`;
      setNotice({ kind: 'ok', text: msg });
      onNotify(msg);
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر إنشاء السلفة';
      setNotice({ kind: 'err', text: msg });
      onNotify(msg, 'err');
    }
  };

  const handlePostAdvance = async (advanceId: string) => {
    try {
      const res = await erpApiClient.postFarmerAdvance(advanceId);
      const msg = `تم ترحيل السلفة رقم #${res.advance.advanceNo} وتوليد القيد المحاسبي #${res.journalEntry.entryNo}.`;
      setNotice({ kind: 'ok', text: msg });
      onNotify(msg);
      await Promise.all([loadData(), onRefreshWorkspace()]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'فشل ترحيل السلفة';
      setNotice({ kind: 'err', text: msg });
      onNotify(msg, 'err');
    }
  };

  if (authMode === 'offlineDemo') {
    return (
      <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-6" dir="rtl">
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 p-6 text-sm text-amber-900 dark:text-amber-200 flex items-center gap-3">
          <ShieldAlert className="w-6 h-6 shrink-0" />
          <div>
            <strong>إدارة المخزون والأمانات والسلف تتطلب جلسة PostgreSQL نشطة</strong>
            <p className="text-xs mt-1 opacity-90">
              يُرجى تسجيل الدخول عبر الخادم لتفعيل حركات المخزون المملوك (MWAC/FIFO)، وعزل شحنات الأمانات مع أقفال المنع التنافسي، وترحيل سلف المزارعين.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4" dir="rtl">
      {/* Header & KPI Strip */}
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-[var(--erp-brand-text)] flex items-center gap-2">
            <WarehouseIcon className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span>إدارة المخزون المملوك (FIFO/MWAC) وأمانات المزارعين والسلف</span>
          </h1>
          <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
            فصل تام بين أصول المخزون المملوك للوكالة ومخزون الأمانات المعزول، مع أقفال التزامن وسلف المزارعين القابلة للمقاصة
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-[var(--erp-border-strong)] bg-[var(--erp-surface-2)] hover:bg-[var(--erp-row-hover)] text-[var(--erp-text)] cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث الأرصدة</span>
        </button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3.5">
          <div className="text-[var(--erp-text-soft)] font-semibold">إجمالي كمية المخزون المملوك</div>
          <div className="text-lg font-bold font-num text-[var(--erp-brand-text)] mt-1">
            {formatNum(totalOwnedQty)} وحدة
          </div>
          <div className="text-[11px] text-[var(--erp-text-soft)] font-num mt-0.5">
            {costLayers.filter((l) => l.remainingQty > 0).length} طبقة تكلفة FIFO نشطة
          </div>
        </div>
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3.5">
          <div className="text-[var(--erp-text-soft)] font-semibold">قيمة المخزون المملوك (تكلفة)</div>
          <div className="text-lg font-bold font-num text-emerald-700 dark:text-emerald-400 mt-1">
            {formatNum(totalOwnedValue)} {defaultCur}
          </div>
          <div className="text-[11px] text-[var(--erp-text-soft)] mt-0.5">يظهر كأصل في الميزانية العمومية</div>
        </div>
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3.5">
          <div className="text-[var(--erp-text-soft)] font-semibold">رصيد أمانات المزارعين (معزول)</div>
          <div className="text-lg font-bold font-num text-sky-700 dark:text-sky-400 mt-1">
            {formatNum(totalConsignmentRemaining)} وحدة
          </div>
          <div className="text-[11px] text-[var(--erp-text-soft)] font-num mt-0.5">
            {consignmentLots.filter((l) => l.status === 'open').length} شحنات أمانات مفتوحة
          </div>
        </div>
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3.5">
          <div className="text-[var(--erp-text-soft)] font-semibold">سلف مزارعين مفتوحة (غير مقاصة)</div>
          <div className="text-lg font-bold font-num text-amber-700 dark:text-amber-400 mt-1">
            {formatNum(openAdvancesTotal)} {defaultCur}
          </div>
          <div className="text-[11px] text-[var(--erp-text-soft)] mt-0.5">جاهزة للخصم عند ترحيل التسوية</div>
        </div>
      </div>

      {notice && (
        <div
          className={`px-4 py-2.5 text-xs font-semibold flex items-center justify-between border ${
            notice.kind === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-700 text-red-900 dark:text-red-200'
          }`}
        >
          <span className="flex items-center gap-2">
            {notice.kind === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
            {notice.text}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Sub Tabs */}
      <div className="flex flex-wrap gap-1 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-1.5 text-xs">
        {(
          [
            { id: 'owned', label: 'المخزون المملوك (MWAC & FIFO)', icon: Boxes },
            { id: 'consignment', label: 'شحنات الأمانات (عزل المزارعين)', icon: PackageCheck },
            { id: 'advances', label: 'سلف المزارعين (نقدية وعينية)', icon: Coins },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`flex items-center gap-1.5 px-4 py-2 font-semibold cursor-pointer ${
                subTab === t.id
                  ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                  : 'text-[var(--erp-text-muted)] hover:bg-[var(--erp-surface-2)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: OWNED STOCK */}
      {subTab === 'owned' && (
        <div className="space-y-4">
          {canManageInventory && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Record Owned Movement */}
              <form
                onSubmit={(e) => void handleRecordOwnedMovement(e)}
                className="lg:col-span-7 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3 text-xs"
              >
                <div className="font-bold text-[var(--erp-brand-text)] flex items-center gap-2 border-b border-[var(--erp-border)] pb-2">
                  <Plus className="w-4 h-4" />
                  <span>تسجيل حركة مخزون مملوك (شراء / بيع / مرتجع / تسوية جرد)</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">المستودع</label>
                    <AutocompleteSelect
                      size="sm"
                      value={movWarehouseId}
                      onChange={setMovWarehouseId}
                      options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الصنف</label>
                    <AutocompleteSelect
                      size="sm"
                      value={movItemId}
                      onChange={setMovItemId}
                      options={produceItems.filter((i) => !i.isDeleted).map((it) => ({ value: it.id, label: it.name, keywords: it.code }))}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">نوع الحركة</label>
                    <AutocompleteSelect
                      size="sm"
                      value={movType}
                      onChange={(val) =>
                        setMovType(val as 'PURCHASE_IN' | 'OWNED_SALE_OUT' | 'SALE_RETURN' | 'PURCHASE_RETURN' | 'STOCKTAKE_ADJUSTMENT')
                      }
                      options={[
                        { value: 'PURCHASE_IN', label: 'توريد شراء مملوك (+)' },
                        { value: 'OWNED_SALE_OUT', label: 'صرف بيع مملوك (-)' },
                        { value: 'SALE_RETURN', label: 'مرتجع مبيعات (+)' },
                        { value: 'PURCHASE_RETURN', label: 'مرتجع مشتريات (-)' },
                        { value: 'STOCKTAKE_ADJUSTMENT', label: 'تسوية جرد مخزني' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">طريقة التقييم</label>
                    <AutocompleteSelect
                      size="sm"
                      value={movValuation}
                      onChange={(val) => setMovValuation(val as 'MWAC' | 'FIFO')}
                      options={[
                        { value: 'FIFO', label: 'FIFO (الوارد أولاً يصرف أولاً)' },
                        { value: 'MWAC', label: 'MWAC (المتوسط المرجح المتحرك)' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الكمية</label>
                    <input
                      type="number"
                      min={0.001}
                      step="any"
                      value={movQty}
                      onChange={(e) => setMovQty(e.target.value)}
                      required
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">تكلفة الوحدة (للشراء/الجرد)</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={movUnitCost}
                      onChange={(e) => setMovUnitCost(e.target.value)}
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">المورد (اختياري)</label>
                    <AutocompleteSelect
                      size="sm"
                      value={movSupplierId}
                      onChange={setMovSupplierId}
                      options={[
                        { value: '', label: 'بدون مورد محدد' },
                        ...suppliers.filter((s) => !s.isDeleted).map((s) => ({
                          value: s.id,
                          label: s.name,
                          keywords: `${s.code} ${s.name}`,
                        })),
                      ]}
                      placeholder="بدون مورد محدد"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">التاريخ</label>
                    <input
                      type="date"
                      value={movDate}
                      onChange={(e) => setMovDate(e.target.value)}
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">البيان</label>
                    <input
                      type="text"
                      value={movNotes}
                      onChange={(e) => setMovNotes(e.target.value)}
                      placeholder="ملاحظة الحركة..."
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-4 py-1.5 font-semibold cursor-pointer"
                  >
                    تنفيذ الحركة وترحيل القيد
                  </button>
                </div>
              </form>

              {/* Transfer between warehouses */}
              <form
                onSubmit={(e) => void handleTransferOwned(e)}
                className="lg:col-span-5 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3 text-xs"
              >
                <div className="font-bold text-[var(--erp-brand-text)] flex items-center gap-2 border-b border-[var(--erp-border)] pb-2">
                  <ArrowLeftRight className="w-4 h-4" />
                  <span>تحويل مخزون مملوك بين مستودعين (يحافظ على طبقات FIFO)</span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">من مستودع</label>
                    <AutocompleteSelect
                      size="sm"
                      value={trFromWh}
                      onChange={setTrFromWh}
                      options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">إلى مستودع</label>
                    <AutocompleteSelect
                      size="sm"
                      value={trToWh}
                      onChange={setTrToWh}
                      options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الصنف</label>
                    <AutocompleteSelect
                      size="sm"
                      value={trItemId}
                      onChange={setTrItemId}
                      options={produceItems.filter((i) => !i.isDeleted).map((it) => ({ value: it.id, label: it.name, keywords: it.code }))}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الكمية المحولة</label>
                    <input
                      type="number"
                      min={0.001}
                      step="any"
                      value={trQty}
                      onChange={(e) => setTrQty(e.target.value)}
                      required
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">التاريخ</label>
                    <input
                      type="date"
                      value={trDate}
                      onChange={(e) => setTrDate(e.target.value)}
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">ملاحظات</label>
                    <input
                      type="text"
                      value={trNotes}
                      onChange={(e) => setTrNotes(e.target.value)}
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-1.5 font-semibold cursor-pointer"
                  >
                    تنفيذ التحويل المخزني
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Owned Balances & FIFO Cost Layers */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-x-auto">
              <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2 text-xs font-bold">
                أرصدة المخزون المملوك حسب المستودع والصنف ({ownedBalances.length})
              </div>
              <table className="w-full text-xs border-collapse">
                <thead className="bg-[var(--erp-table-head)]">
                  <tr>
                    <th className="px-3 py-2 text-right">المستودع</th>
                    <th className="px-3 py-2 text-right">الصنف</th>
                    <th className="px-3 py-2 text-center">الكمية المتاحة</th>
                    <th className="px-3 py-2 text-left">متوسط التكلفة (MWAC)</th>
                    <th className="px-3 py-2 text-left">القيمة الدفترية</th>
                  </tr>
                </thead>
                <tbody>
                  {ownedBalances.map((b) => (
                    <tr key={b.id} className="border-b border-[var(--erp-border)]">
                      <td className="px-3 py-2">{whName(b.warehouseId)}</td>
                      <td className="px-3 py-2 font-semibold">{itemName(b.itemId)}</td>
                      <td className="px-3 py-2 text-center font-num font-bold text-[var(--erp-brand-text)]">
                        {formatNum(b.qtyOnHand)}
                      </td>
                      <td className="px-3 py-2 text-left font-num">{formatNum(b.avgCost)}</td>
                      <td className="px-3 py-2 text-left font-num font-bold text-emerald-700 dark:text-emerald-400">
                        {formatNum(b.totalCostValue)}
                      </td>
                    </tr>
                  ))}
                  {ownedBalances.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-[var(--erp-text-soft)]">
                        لا توجد أرصدة مخزون مملوك حالياً
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-x-auto">
              <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2 text-xs font-bold flex items-center gap-2">
                <Layers className="w-3.5 h-3.5" />
                <span>طبقات التكلفة (FIFO Cost Layers) ({costLayers.length})</span>
              </div>
              <table className="w-full text-xs border-collapse">
                <thead className="bg-[var(--erp-table-head)]">
                  <tr>
                    <th className="px-3 py-2 text-right">التاريخ</th>
                    <th className="px-3 py-2 text-right">المستودع</th>
                    <th className="px-3 py-2 text-right">الصنف</th>
                    <th className="px-3 py-2 text-center">الأصلية / المتبقية</th>
                    <th className="px-3 py-2 text-left">تكلفة الوحدة</th>
                  </tr>
                </thead>
                <tbody>
                  {costLayers.map((l) => (
                    <tr key={l.id} className="border-b border-[var(--erp-border)]">
                      <td className="px-3 py-2 font-num">{formatDateSlash(l.receivedDate)}</td>
                      <td className="px-3 py-2">{whName(l.warehouseId)}</td>
                      <td className="px-3 py-2 font-semibold">{itemName(l.itemId)}</td>
                      <td className="px-3 py-2 text-center font-num">
                        {formatNum(l.originalQty)} / <strong className="text-emerald-700 dark:text-emerald-400">{formatNum(l.remainingQty)}</strong>
                      </td>
                      <td className="px-3 py-2 text-left font-num font-bold">{formatNum(l.unitCost)}</td>
                    </tr>
                  ))}
                  {costLayers.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-[var(--erp-text-soft)]">
                        لا توجد طبقات تكلفة مسجلة
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Owned Movements History */}
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-x-auto">
            <div className="bg-[var(--erp-surface-2)] border-b border-[var(--erp-border-strong)] px-4 py-2 text-xs font-bold text-[var(--erp-brand-text)]">
              سجل حركات المخزون المملوك ({ownedMovements.length})
            </div>
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-table-head)]">
                <tr>
                  <th className="px-3 py-2 text-right">التاريخ</th>
                  <th className="px-3 py-2 text-right">النوع</th>
                  <th className="px-3 py-2 text-right">المستودع</th>
                  <th className="px-3 py-2 text-right">الصنف</th>
                  <th className="px-3 py-2 text-center">التقييم</th>
                  <th className="px-3 py-2 text-center">الكمية</th>
                  <th className="px-3 py-2 text-left">تكلفة الوحدة / FIFO</th>
                  <th className="px-3 py-2 text-right">ملاحظات</th>
                </tr>
              </thead>
              <tbody>
                {ownedMovements.map((m) => (
                  <tr key={m.id} className="border-b border-[var(--erp-border)]">
                    <td className="px-3 py-2 font-num">{formatDateSlash((m.createdAt ?? '').slice(0, 10))}</td>
                    <td className="px-3 py-2 font-semibold">{MOVEMENT_TYPE_LABELS[m.movementType] ?? m.movementType}</td>
                    <td className="px-3 py-2">{whName(m.warehouseId)}</td>
                    <td className="px-3 py-2">{itemName(m.itemId)}</td>
                    <td className="px-3 py-2 text-center font-num">{m.valuationMethod || 'MWAC'}</td>
                    <td className="px-3 py-2 text-center font-num font-bold">{formatNum(m.qty)}</td>
                    <td className="px-3 py-2 text-left font-num">
                      {formatNum(m.unitCost)}
                      {m.fifoCostTotal != null && ` (FIFO: ${formatNum(m.fifoCostTotal)})`}
                    </td>
                    <td className="px-3 py-2 text-[var(--erp-text-muted)]">{m.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: CONSIGNMENT LOTS */}
      {subTab === 'consignment' && (
        <div className="space-y-4">
          {canManageInventory && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Create Consignment Lot */}
              <form
                onSubmit={(e) => void handleCreateConsignmentLot(e)}
                className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3 text-xs"
              >
                <div className="font-bold text-[var(--erp-brand-text)] border-b border-[var(--erp-border)] pb-2">
                  استلام شحنة أمانة جديدة من المزارع (معزولة بالكامل عن الأصول المملوكة)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">المزارع</label>
                    <AutocompleteSelect
                      size="sm"
                      value={lotFarmerId}
                      onChange={setLotFarmerId}
                      options={suppliers.filter((s) => !s.isDeleted).map((s) => ({
                        value: s.id,
                        label: s.name,
                        keywords: `${s.code} ${s.name}`,
                      }))}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">المستودع</label>
                    <AutocompleteSelect
                      size="sm"
                      value={lotWarehouseId}
                      onChange={setLotWarehouseId}
                      options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الصنف</label>
                    <AutocompleteSelect
                      size="sm"
                      value={lotItemId}
                      onChange={setLotItemId}
                      options={produceItems.filter((i) => !i.isDeleted).map((it) => ({ value: it.id, label: it.name, keywords: it.code }))}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الكمية المستلمة</label>
                    <input
                      type="number"
                      min={0.001}
                      step="any"
                      value={lotQty}
                      onChange={(e) => setLotQty(e.target.value)}
                      required
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">السعر التقديري</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={lotExpectedPrice}
                      onChange={(e) => setLotExpectedPrice(e.target.value)}
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">تاريخ الاستلام</label>
                    <input
                      type="date"
                      value={lotDate}
                      onChange={(e) => setLotDate(e.target.value)}
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num"
                    />
                  </div>
                </div>
                <input
                  type="text"
                  value={lotNotes}
                  onChange={(e) => setLotNotes(e.target.value)}
                  placeholder="ملاحظات الشحنة..."
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-4 py-1.5 font-semibold cursor-pointer"
                  >
                    استلام شحنة أمانة
                  </button>
                </div>
              </form>

              {/* Consignment Sale / Return / Damage */}
              <form
                onSubmit={(e) => void handleConsignmentAction(e)}
                className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3 text-xs"
              >
                <div className="font-bold text-[var(--erp-brand-text)] border-b border-[var(--erp-border)] pb-2">
                  تصريف شحنة الأمانة (بيع / إرجاع للمزارع / تسجيل تلف)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">نوع العملية</label>
                    <AutocompleteSelect
                      size="sm"
                      value={conActionKind}
                      onChange={(val) => setConActionKind(val as 'SALE' | 'RETURN' | 'DAMAGE')}
                      options={[
                        { value: 'SALE', label: 'بيع من الأمانة' },
                        { value: 'RETURN', label: 'إرجاع متبقي للمزارع' },
                        { value: 'DAMAGE', label: 'تسجيل تلف / هدر' },
                      ]}
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">شحنة الأمانة</label>
                    <AutocompleteSelect
                      size="sm"
                      value={conLotId}
                      onChange={setConLotId}
                      options={consignmentLots.map((l) => ({
                        value: l.id,
                        label: `#${l.lotCode} — ${supplierName(l.supplierId)} (${itemName(l.itemId)}) · متبقي: ${formatNum(l.remainingQty)}`,
                        keywords: `${l.lotCode} ${supplierName(l.supplierId)} ${itemName(l.itemId)}`,
                      }))}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الكمية</label>
                    <input
                      type="number"
                      min={0.001}
                      step="any"
                      value={conActionQty}
                      onChange={(e) => setConActionQty(e.target.value)}
                      required
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num"
                    />
                  </div>
                  {conActionKind === 'SALE' && (
                    <div>
                      <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">سعر البيع</label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={conSalePrice}
                        onChange={(e) => setConSalePrice(e.target.value)}
                        className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">التاريخ</label>
                    <input
                      type="date"
                      value={conActionDate}
                      onChange={(e) => setConActionDate(e.target.value)}
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num"
                    />
                  </div>
                </div>
                <input
                  type="text"
                  value={conActionReason}
                  onChange={(e) => setConActionReason(e.target.value)}
                  placeholder={conActionKind === 'DAMAGE' ? 'سبب التلف / محضر الإتلاف...' : 'ملاحظات العملية...'}
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-1.5 font-semibold cursor-pointer"
                  >
                    تنفيذ العملية بقفل الرصيد
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Consignment Lots Table */}
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-x-auto">
            <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2 text-xs font-bold">
              سجل شحنات الأمانات ({consignmentLots.length}) — مستلم = مباع + مرتجع + تالف + متبقي
            </div>
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-table-head)]">
                <tr>
                  <th className="px-3 py-2 text-right">رقم الشحنة</th>
                  <th className="px-3 py-2 text-right">المزارع</th>
                  <th className="px-3 py-2 text-right">المستودع / الصنف</th>
                  <th className="px-3 py-2 text-center">المستلم</th>
                  <th className="px-3 py-2 text-center">المباع</th>
                  <th className="px-3 py-2 text-center">المرتجع</th>
                  <th className="px-3 py-2 text-center">التالف</th>
                  <th className="px-3 py-2 text-center">المتبقي</th>
                  <th className="px-3 py-2 text-center">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {consignmentLots.map((l) => (
                  <tr key={l.id} className="border-b border-[var(--erp-border)]">
                    <td className="px-3 py-2 font-num font-bold text-[var(--erp-brand-text)]">#{l.lotCode}</td>
                    <td className="px-3 py-2 font-semibold">{supplierName(l.supplierId)}</td>
                    <td className="px-3 py-2">{whName(l.warehouseId)} · {itemName(l.itemId)}</td>
                    <td className="px-3 py-2 text-center font-num">{formatNum(l.receivedQty)}</td>
                    <td className="px-3 py-2 text-center font-num text-emerald-700 dark:text-emerald-400">{formatNum(l.soldQty)}</td>
                    <td className="px-3 py-2 text-center font-num">{formatNum(l.returnedQty)}</td>
                    <td className="px-3 py-2 text-center font-num text-red-700 dark:text-red-400">{formatNum(l.damagedQty ?? 0)}</td>
                    <td className="px-3 py-2 text-center font-num font-bold text-[var(--erp-brand-text)]">{formatNum(l.remainingQty)}</td>
                    <td className="px-3 py-2 text-center">
                      <span className="px-2 py-0.5 border text-[11px]">
                        {l.status === 'open' ? 'مفتوحة' : l.status === 'settled' ? 'مصفيّة' : 'مرتجعة'}
                      </span>
                    </td>
                  </tr>
                ))}
                {consignmentLots.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-6 text-center text-[var(--erp-text-soft)]">
                      لا توجد شحنات أمانات مسجلة
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {consignmentMovements.length > 0 && (
            <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-x-auto">
              <div className="bg-[var(--erp-surface-2)] border-b border-[var(--erp-border-strong)] px-4 py-2 text-xs font-bold text-[var(--erp-brand-text)]">
                حركات الأمانات ({consignmentMovements.length})
              </div>
              <table className="w-full text-xs border-collapse">
                <thead className="bg-[var(--erp-table-head)]">
                  <tr>
                    <th className="px-3 py-2 text-right">التاريخ</th>
                    <th className="px-3 py-2 text-right">الحركة</th>
                    <th className="px-3 py-2 text-center">الكمية</th>
                    <th className="px-3 py-2 text-left">السعر / الإجمالي</th>
                    <th className="px-3 py-2 text-right">البيان</th>
                  </tr>
                </thead>
                <tbody>
                  {consignmentMovements.map((m) => (
                    <tr key={m.id} className="border-b border-[var(--erp-border)]">
                      <td className="px-3 py-2 font-num">{formatDateSlash((m.createdAt ?? '').slice(0, 10))}</td>
                      <td className="px-3 py-2 font-semibold">{m.movementType}</td>
                      <td className="px-3 py-2 text-center font-num font-bold">{formatNum(m.qty)}</td>
                      <td className="px-3 py-2 text-left font-num">{formatNum(m.grossAmount || m.salePrice * m.qty)}</td>
                      <td className="px-3 py-2 text-[var(--erp-text-muted)]">{m.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: FARMER ADVANCES */}
      {subTab === 'advances' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => void handleCreateAdvance(e)}
            className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3 text-xs"
          >
            <div className="font-bold text-[var(--erp-brand-text)] border-b border-[var(--erp-border)] pb-2">
              إنشاء سلفة مزارع (نقدية من الصندوق أو عينية من المخزون المملوك)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">المزارع</label>
                <AutocompleteSelect
                  size="sm"
                  value={advSupplierId}
                  onChange={setAdvSupplierId}
                  options={suppliers.filter((s) => !s.isDeleted).map((s) => ({
                    value: s.id,
                    label: s.name,
                    keywords: `${s.code} ${s.name}`,
                  }))}
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">نوع السلفة</label>
                <AutocompleteSelect
                  size="sm"
                  value={advKind}
                  onChange={(val) => setAdvKind(val as 'cash' | 'in_kind')}
                  options={[
                    { value: 'cash', label: 'سلفة نقدية' },
                    { value: 'in_kind', label: 'سلفة عينية (مواد/بذور)' },
                  ]}
                />
              </div>
              {advKind === 'cash' ? (
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الصندوق</label>
                  <AutocompleteSelect
                    size="sm"
                    value={advCashboxId}
                    onChange={setAdvCashboxId}
                    options={cashboxes.map((cb) => ({ value: cb.id, label: cb.name }))}
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">المستودع</label>
                    <AutocompleteSelect
                      size="sm"
                      value={advWarehouseId}
                      onChange={setAdvWarehouseId}
                      options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الصنف العيني</label>
                    <AutocompleteSelect
                      size="sm"
                      value={advItemId}
                      onChange={setAdvItemId}
                      options={produceItems.filter((i) => !i.isDeleted).map((it) => ({ value: it.id, label: it.name, keywords: it.code }))}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الكمية</label>
                    <input
                      type="number"
                      min={0.001}
                      step="any"
                      value={advQty}
                      onChange={(e) => setAdvQty(e.target.value)}
                      required
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num"
                    />
                  </div>
                </>
              )}
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">المبلغ ({defaultCur})</label>
                <input
                  type="number"
                  min={0.01}
                  step="any"
                  value={advAmount}
                  onChange={(e) => setAdvAmount(e.target.value)}
                  required
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num font-bold"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">التاريخ</label>
                <input
                  type="date"
                  value={advDate}
                  onChange={(e) => setAdvDate(e.target.value)}
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">البيان</label>
                <input
                  type="text"
                  value={advNotes}
                  onChange={(e) => setAdvNotes(e.target.value)}
                  placeholder="تفاصيل السلفة..."
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-4 py-1.5 font-semibold cursor-pointer"
              >
                حفظ مسودة السلفة
              </button>
            </div>
          </form>

          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-x-auto">
            <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2 text-xs font-bold">
              سجل سلف المزارعين ({advances.length})
            </div>
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-table-head)]">
                <tr>
                  <th className="px-3 py-2 text-right">رقم السلفة</th>
                  <th className="px-3 py-2 text-right">المزارع</th>
                  <th className="px-3 py-2 text-center">النوع</th>
                  <th className="px-3 py-2 text-center">التاريخ</th>
                  <th className="px-3 py-2 text-left">المبلغ الأساسي</th>
                  <th className="px-3 py-2 text-center">الحالة</th>
                  <th className="px-3 py-2 text-center">إجراء</th>
                </tr>
              </thead>
              <tbody>
                {advances.map((a) => (
                  <tr key={a.id} className="border-b border-[var(--erp-border)]">
                    <td className="px-3 py-2 font-num font-bold text-[var(--erp-brand-text)]">#{a.advanceNo}</td>
                    <td className="px-3 py-2 font-semibold">{a.supplierName}</td>
                    <td className="px-3 py-2 text-center">
                      {a.advanceKind === 'cash' ? 'نقدية' : `عينية (${formatNum(a.qty ?? 0)})`}
                    </td>
                    <td className="px-3 py-2 text-center font-num">{formatDateSlash(a.date)}</td>
                    <td className="px-3 py-2 text-left font-num font-bold">{formatNum(a.amount * (a.exchangeRate || 1))} {defaultCur}</td>
                    <td className="px-3 py-2 text-center">
                      <span className="px-2 py-0.5 border text-[11px]">
                        {a.status === 'posted'
                          ? 'مرحلة (مفتوحة للمقاصة)'
                          : a.status === 'settled'
                          ? 'تمت المقاصة في التسوية'
                          : a.status === 'reversed'
                          ? 'معكوسة'
                          : 'مسودة'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-center">
                      {a.status === 'draft' && canApproveOrPostAdvances && (
                        <button
                          type="button"
                          onClick={() => void handlePostAdvance(a.id)}
                          className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
                        >
                          ترحيل وتوليد قيد
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {advances.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-[var(--erp-text-soft)]">
                      لا توجد سلف مسجلة
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
