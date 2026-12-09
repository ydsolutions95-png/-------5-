import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Plus,
  Receipt,
  RotateCcw,
  ShoppingCart,
  Trash2,
  Truck,
} from 'lucide-react';
import { erpApiClient } from '../../services/erpApiClient';
import type {
  Cashbox,
  CommercialSalesInvoiceRecord,
  Currency,
  CreditCustomer,
  InventoryWarehouse,
  ProduceItem,
  ProductUnitConversion,
  SalesDeliveryRecord,
  SalesOrderRecord,
  SalesQuotationRecord,
  SalesReturnRecord,
  WarehouseLocation,
} from '../../types/accounting';
import { formatNum } from '../../utils/format';
import { AutocompleteSelect } from '../ui/AutocompleteSelect';

interface CommercialSalesWorkspaceProps {
  customers: CreditCustomer[];
  items: ProduceItem[];
  cashboxes: Cashbox[];
  currencies: Currency[];
  canCreate: boolean;
  canPost: boolean;
  canApproveDiscount: boolean;
  canViewProfit: boolean;
  canReturn: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onRefreshWorkspace?: () => Promise<void> | void;
}

type SalesSubTab = 'quotations' | 'orders' | 'deliveries' | 'invoices' | 'returns';

const STATUS_LABELS: Record<string, string> = {
  draft: 'مسودة',
  approved: 'معتمد',
  confirmed: 'مؤكد ومحجوز',
  partial_delivered: 'تسليم جزئي',
  delivered: 'تم التسليم',
  invoiced: 'مفوتر',
  posted: 'مرحل',
  cancelled: 'ملغى',
};

export const CommercialSalesWorkspace: React.FC<CommercialSalesWorkspaceProps> = ({
  customers,
  items,
  cashboxes,
  currencies,
  canCreate,
  canPost,
  canApproveDiscount,
  canViewProfit,
  canReturn,
  onNotify,
  onRefreshWorkspace,
}) => {
  const [subTab, setSubTab] = useState<SalesSubTab>('invoices');
  const [loading, setLoading] = useState(false);

  const [warehouses, setWarehouses] = useState<InventoryWarehouse[]>([]);
  const [locations, setLocations] = useState<WarehouseLocation[]>([]);
  const [conversions, setConversions] = useState<ProductUnitConversion[]>([]);

  const [quotations, setQuotations] = useState<SalesQuotationRecord[]>([]);
  const [salesOrders, setSalesOrders] = useState<SalesOrderRecord[]>([]);
  const [deliveries, setDeliveries] = useState<SalesDeliveryRecord[]>([]);
  const [invoices, setInvoices] = useState<CommercialSalesInvoiceRecord[]>([]);
  const [returns, setReturns] = useState<SalesReturnRecord[]>([]);

  const today = new Date().toISOString().slice(0, 10);
  const defaultCurrency = currencies.find((c) => c.isDefault)?.code || currencies[0]?.code || 'YER';

  // --- Quotation Form ---
  const [qDate, setQDate] = useState(today);
  const [qValidUntil, setQValidUntil] = useState('');
  const [qCustomerId, setQCustomerId] = useState(customers[0]?.id ?? '');
  const [qWarehouseId, setQWarehouseId] = useState('');
  const [qNotes, setQNotes] = useState('');
  const [qLines, setQLines] = useState<Array<{ itemId: string; unitName: string; qty: string; unitPrice: string; discountAmount: string }>>([
    { itemId: items[0]?.id ?? '', unitName: items[0]?.defaultUnit ?? 'سلة', qty: '5', unitPrice: String(items[0]?.defaultPrice ?? 100), discountAmount: '0' },
  ]);

  // --- Sales Order Form ---
  const [soDate, setSoDate] = useState(today);
  const [soDeliveryDate, setSoDeliveryDate] = useState('');
  const [soCustomerId, setSoCustomerId] = useState(customers[0]?.id ?? '');
  const [soWarehouseId, setSoWarehouseId] = useState('');
  const [soQuotationId, setSoQuotationId] = useState('');
  const [soReserveStock, setSoReserveStock] = useState(true);
  const [soPaymentTerms, setSoPaymentTerms] = useState('نقدي / آجل');
  const [soNotes, setSoNotes] = useState('');
  const [soLines, setSoLines] = useState<Array<{ itemId: string; unitName: string; qty: string; unitPrice: string; discountAmount: string }>>([
    { itemId: items[0]?.id ?? '', unitName: items[0]?.defaultUnit ?? 'سلة', qty: '5', unitPrice: String(items[0]?.defaultPrice ?? 100), discountAmount: '0' },
  ]);

  // --- Delivery Form ---
  const [delDate, setDelDate] = useState(today);
  const [delCustomerId, setDelCustomerId] = useState(customers[0]?.id ?? '');
  const [delWarehouseId, setDelWarehouseId] = useState('');
  const [delSoId, setDelSoId] = useState('');
  const [delDriver, setDelDriver] = useState('');
  const [delNotes, setDelNotes] = useState('');
  const [delLines, setDelLines] = useState<Array<{ salesOrderLineId?: string; itemId: string; locationId: string; unitName: string; qty: string }>>([
    { itemId: items[0]?.id ?? '', locationId: '', unitName: items[0]?.defaultUnit ?? 'سلة', qty: '1' },
  ]);

  // --- Commercial Invoice Form ---
  const [invDate, setInvDate] = useState(today);
  const [invCustomerId, setInvCustomerId] = useState(customers[0]?.id ?? '');
  const [invWarehouseId, setInvWarehouseId] = useState('');
  const [invSoId, setInvSoId] = useState('');
  const [invDeliveryId, setInvDeliveryId] = useState('');
  const [invPaymentType, setInvPaymentType] = useState<'cash' | 'credit' | 'mixed'>('cash');
  const [invCashboxId, setInvCashboxId] = useState(cashboxes[0]?.id ?? '');
  const [invPaidAmount, setInvPaidAmount] = useState('0');
  const [invExpenses, setInvExpenses] = useState('0');
  const [invCurrency, setInvCurrency] = useState(defaultCurrency);
  const [invExchangeRate, setInvExchangeRate] = useState('1');
  const [invNotes, setInvNotes] = useState('');
  const [invPostNow, setInvPostNow] = useState(true);
  const [invLines, setInvLines] = useState<
    Array<{ itemId: string; locationId: string; unitName: string; qty: string; unitPrice: string; discountPercent: string; taxAmount: string }>
  >([
    {
      itemId: items[0]?.id ?? '',
      locationId: '',
      unitName: items[0]?.defaultUnit ?? 'سلة',
      qty: '1',
      unitPrice: String(items[0]?.defaultPrice ?? 100),
      discountPercent: '0',
      taxAmount: '0',
    },
  ]);

  // --- Sales Return Form ---
  const [retDate, setRetDate] = useState(today);
  const [retCustomerId, setRetCustomerId] = useState(customers[0]?.id ?? '');
  const [retWarehouseId, setRetWarehouseId] = useState('');
  const [retInvoiceId, setRetInvoiceId] = useState('');
  const [retMode, setRetMode] = useState<'credit_note' | 'cash_refund'>('credit_note');
  const [retCashboxId, setRetCashboxId] = useState(cashboxes[0]?.id ?? '');
  const [retNotes, setRetNotes] = useState('');
  const [retLines, setRetLines] = useState<
    Array<{ itemId: string; condition: 'good' | 'damaged'; unitName: string; qty: string; unitPrice: string; reason: string }>
  >([{ itemId: items[0]?.id ?? '', condition: 'good', unitName: items[0]?.defaultUnit ?? 'سلة', qty: '1', unitPrice: '100', reason: 'مرتجع عميل' }]);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [whRes, convRes, qRes, soRes, delRes, invRes, retRes] = await Promise.all([
        erpApiClient.listWarehousesAndLocations(),
        erpApiClient.listProductConversions(),
        erpApiClient.listSalesQuotations(),
        erpApiClient.listSalesOrders(),
        erpApiClient.listSalesDeliveries(),
        erpApiClient.listCommercialInvoices(),
        erpApiClient.listSalesReturns(),
      ]);
      setWarehouses(whRes.warehouses);
      setLocations(whRes.locations);
      setConversions(convRes.conversions);
      setQuotations(qRes.quotations);
      setSalesOrders(soRes.salesOrders);
      setDeliveries(delRes.deliveries);
      setInvoices(invRes.commercialInvoices);
      setReturns(retRes.salesReturns);

      const defaultWh = whRes.warehouses[0]?.id ?? '';
      if (defaultWh) {
        if (!qWarehouseId) setQWarehouseId(defaultWh);
        if (!soWarehouseId) setSoWarehouseId(defaultWh);
        if (!delWarehouseId) setDelWarehouseId(defaultWh);
        if (!invWarehouseId) setInvWarehouseId(defaultWh);
        if (!retWarehouseId) setRetWarehouseId(defaultWh);
      }
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر تحميل بيانات المبيعات التجارية', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const getUnitsForItem = (itemId: string) => {
    const item = items.find((i) => i.id === itemId);
    const list: Array<{ value: string; label: string; factor: number; salePrice?: number | null }> = [];
    if (item) {
      list.push({ value: item.defaultUnit, label: `${item.defaultUnit} (أساسية ×1)`, factor: 1, salePrice: item.defaultPrice });
    }
    for (const c of conversions.filter((cv) => cv.itemId === itemId && cv.isActive)) {
      if (!list.some((x) => x.value === c.unitName)) {
        list.push({
          value: c.unitName,
          label: `${c.unitName} (×${c.conversionFactor})`,
          factor: c.conversionFactor,
          salePrice: c.defaultSalePrice,
        });
      }
    }
    return list;
  };

  const itemOptions = useMemo(
    () =>
      items.map((i) => ({
        value: i.id,
        label: `${i.code} — ${i.name} (متاح مملوك: ${formatNum(i.ownedStockQty ?? 0)})`,
        keywords: `${i.code} ${i.barcode || ''} ${i.name}`,
      })),
    [items]
  );

  const customerOptions = useMemo(
    () => customers.map((c) => ({ value: c.id, label: `${c.code} — ${c.name}`, keywords: `${c.code} ${c.phone}` })),
    [customers]
  );

  const warehouseOptions = useMemo(
    () => warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}`, keywords: w.code })),
    [warehouses]
  );

  // --- Workflow Convert Helpers ---
  const convertQuotationToSo = (q: SalesQuotationRecord) => {
    setSoQuotationId(q.id);
    setSoCustomerId(q.customerId);
    setSoWarehouseId(q.warehouseId);
    setSoNotes(`محول من عرض السعر ${q.quotationNo}`);
    setSoLines(
      q.lines.map((l) => ({
        itemId: l.itemId,
        unitName: l.unitName,
        qty: String(l.qty),
        unitPrice: String(l.unitPrice),
        discountAmount: String(l.discountAmount || 0),
      }))
    );
    setSubTab('orders');
    onNotify(`تم تحميل عرض السعر ${q.quotationNo} في أمر البيع`);
  };

  const convertSoToDelivery = (so: SalesOrderRecord) => {
    setDelSoId(so.id);
    setDelCustomerId(so.customerId);
    setDelWarehouseId(so.warehouseId);
    setDelNotes(`تسليم أمر البيع ${so.orderNo}`);
    setDelLines(
      so.lines
        .filter((l) => l.baseQty > l.deliveredBaseQty)
        .map((l) => ({
          salesOrderLineId: l.id,
          itemId: l.itemId,
          locationId: l.locationId ?? '',
          unitName: l.unitName,
          qty: String(Math.max(0, Number(((l.baseQty - l.deliveredBaseQty) / (l.conversionFactor || 1)).toFixed(4)))),
        }))
    );
    setSubTab('deliveries');
    onNotify(`تم تحميل البنود المتبقية من أمر البيع ${so.orderNo} إلى إذن التسليم`);
  };

  const convertSoToInvoice = (so: SalesOrderRecord) => {
    setInvSoId(so.id);
    setInvDeliveryId('');
    setInvCustomerId(so.customerId);
    setInvWarehouseId(so.warehouseId);
    setInvNotes(`فوترة أمر البيع ${so.orderNo}`);
    setInvLines(
      so.lines
        .filter((l) => l.baseQty > l.invoicedBaseQty)
        .map((l) => {
          const remQty = Math.max(0, Number(((l.baseQty - l.invoicedBaseQty) / (l.conversionFactor || 1)).toFixed(4)));
          const discPct = l.qty * l.unitPrice > 0 ? Number(((l.discountAmount / (l.qty * l.unitPrice)) * 100).toFixed(2)) : 0;
          return {
            itemId: l.itemId,
            locationId: l.locationId ?? '',
            unitName: l.unitName,
            qty: String(remQty),
            unitPrice: String(l.unitPrice),
            discountPercent: String(discPct),
            taxAmount: String(l.taxAmount || 0),
          };
        })
    );
    setSubTab('invoices');
    onNotify(`تم تحميل أمر البيع ${so.orderNo} في فاتورة المبيعات التجارية`);
  };

  // --- Submit Handlers ---
  const handleCreateQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await erpApiClient.createSalesQuotation({
        date: qDate,
        validUntil: qValidUntil || undefined,
        customerId: qCustomerId,
        warehouseId: qWarehouseId,
        notes: qNotes,
        lines: qLines.map((l) => ({
          itemId: l.itemId,
          unitName: l.unitName,
          qty: Number(l.qty) || 0,
          unitPrice: Number(l.unitPrice) || 0,
          discountAmount: Number(l.discountAmount) || 0,
        })),
      });
      onNotify('تم إنشاء عرض السعر بنجاح');
      setQNotes('');
      await loadAll();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر إنشاء عرض السعر', 'error');
    }
  };

  const handleApproveQuotation = async (id: string) => {
    try {
      await erpApiClient.approveSalesQuotation(id);
      onNotify('تم اعتماد عرض السعر');
      await loadAll();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر اعتماد عرض السعر', 'error');
    }
  };

  const handleCreateSo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await erpApiClient.createSalesOrder({
        date: soDate,
        deliveryDate: soDeliveryDate || undefined,
        customerId: soCustomerId,
        warehouseId: soWarehouseId,
        quotationId: soQuotationId || undefined,
        reserveStock: soReserveStock,
        paymentTerms: soPaymentTerms,
        notes: soNotes,
        lines: soLines.map((l) => ({
          itemId: l.itemId,
          unitName: l.unitName,
          qty: Number(l.qty) || 0,
          unitPrice: Number(l.unitPrice) || 0,
          discountAmount: Number(l.discountAmount) || 0,
        })),
      });
      onNotify(soReserveStock ? 'تم تأكيد أمر البيع وحجز الكميات من المخزون المملوك' : 'تم حفظ أمر البيع');
      setSoQuotationId('');
      setSoNotes('');
      await loadAll();
      if (onRefreshWorkspace) await onRefreshWorkspace();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر إنشاء أمر البيع', 'error');
    }
  };

  const handleCancelSo = async (id: string) => {
    try {
      await erpApiClient.cancelSalesOrder(id);
      onNotify('تم إلغاء أمر البيع وتحرير الكميات المحجوزة');
      await loadAll();
      if (onRefreshWorkspace) await onRefreshWorkspace();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر إلغاء أمر البيع', 'error');
    }
  };

  const handleCreateDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await erpApiClient.createSalesDelivery({
        date: delDate,
        customerId: delCustomerId,
        warehouseId: delWarehouseId,
        salesOrderId: delSoId || undefined,
        driverName: delDriver,
        notes: delNotes,
        lines: delLines.map((l) => ({
          salesOrderLineId: l.salesOrderLineId,
          itemId: l.itemId,
          locationId: l.locationId || undefined,
          unitName: l.unitName,
          qty: Number(l.qty) || 0,
        })),
      });
      onNotify('تم تسجيل إذن التسليم وصرف المخزون المملوك وإثبات التكلفة');
      setDelSoId('');
      setDelDriver('');
      setDelNotes('');
      await loadAll();
      if (onRefreshWorkspace) await onRefreshWorkspace();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر إنشاء إذن التسليم', 'error');
    }
  };

  const invComputed = useMemo(() => {
    let subtotal = 0;
    let discountTotal = 0;
    let taxTotal = 0;
    for (const l of invLines) {
      const gross = (Number(l.qty) || 0) * (Number(l.unitPrice) || 0);
      const disc = (gross * (Number(l.discountPercent) || 0)) / 100;
      const tax = Number(l.taxAmount) || 0;
      subtotal += gross;
      discountTotal += disc;
      taxTotal += tax;
    }
    const netTotal = subtotal - discountTotal + taxTotal + (Number(invExpenses) || 0);
    return { subtotal, discountTotal, taxTotal, netTotal };
  }, [invLines, invExpenses]);

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await erpApiClient.createCommercialInvoice({
        date: invDate,
        customerId: invCustomerId,
        warehouseId: invWarehouseId,
        salesOrderId: invSoId || undefined,
        salesDeliveryId: invDeliveryId || undefined,
        paymentType: invPaymentType,
        cashboxId: invPaymentType !== 'credit' ? invCashboxId || undefined : undefined,
        paidAmount: invPaymentType === 'mixed' ? Number(invPaidAmount) || 0 : undefined,
        commercialExpenses: Number(invExpenses) || 0,
        currencyCode: invCurrency,
        exchangeRate: Number(invExchangeRate) || 1,
        notes: invNotes,
        postImmediately: invPostNow,
        lines: invLines.map((l) => ({
          itemId: l.itemId,
          locationId: l.locationId || undefined,
          unitName: l.unitName,
          qty: Number(l.qty) || 0,
          unitPrice: Number(l.unitPrice) || 0,
          discountPercent: Number(l.discountPercent) || 0,
          taxAmount: Number(l.taxAmount) || 0,
        })),
      });
      onNotify(invPostNow ? 'تم إصدار وترحيل الفاتورة التجارية واحتساب التكلفة والربح' : 'تم حفظ مسودة الفاتورة التجارية');
      setInvSoId('');
      setInvDeliveryId('');
      setInvExpenses('0');
      setInvNotes('');
      await loadAll();
      if (onRefreshWorkspace) await onRefreshWorkspace();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر إصدار فاتورة المبيعات التجارية', 'error');
    }
  };

  const handlePostInvoice = async (id: string) => {
    try {
      await erpApiClient.postCommercialInvoice(id);
      onNotify('تم ترحيل فاتورة المبيعات التجارية بنجاح');
      await loadAll();
      if (onRefreshWorkspace) await onRefreshWorkspace();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر ترحيل الفاتورة', 'error');
    }
  };

  const handleCreateReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await erpApiClient.createSalesReturn({
        date: retDate,
        customerId: retCustomerId,
        warehouseId: retWarehouseId,
        commercialInvoiceId: retInvoiceId || undefined,
        settlementMode: retMode,
        cashboxId: retMode === 'cash_refund' ? retCashboxId || undefined : undefined,
        notes: retNotes,
        lines: retLines.map((l) => ({
          itemId: l.itemId,
          condition: l.condition,
          unitName: l.unitName,
          qty: Number(l.qty) || 0,
          unitPrice: Number(l.unitPrice) || 0,
          reason: l.reason,
        })),
      });
      onNotify('تم تسجيل مرتجع المبيعات وفصل السليم عن التالف بنجاح');
      setRetNotes('');
      await loadAll();
      if (onRefreshWorkspace) await onRefreshWorkspace();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر تسجيل مرتجع المبيعات', 'error');
    }
  };

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-[var(--erp-brand-soft)] text-[var(--erp-brand-text)] border border-[var(--erp-brand-border)] flex items-center justify-center">
            <ShoppingCart className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-[var(--erp-brand-text)]">المبيعات التجارية ونقطة البيع المستقلة (بضاعة مملوكة)</h1>
            <p className="text-xs text-[var(--erp-text-soft)]">
              عروض الأسعار ← أوامر البيع وحجز الكميات ← إذون التسليم ← الفواتير التجارية (FIFO/MWAC COGS) ← مرتجعات (سليم / تالف)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1 border border-[var(--erp-border-strong)] p-1 bg-[var(--erp-surface-2)]">
          {[
            { id: 'quotations' as const, label: `عروض الأسعار (${quotations.length})`, icon: FileText },
            { id: 'orders' as const, label: `أوامر البيع والحجز (${salesOrders.length})`, icon: ClipboardCheck },
            { id: 'deliveries' as const, label: `التسليم المخزني (${deliveries.length})`, icon: Truck },
            { id: 'invoices' as const, label: `الفواتير التجارية (${invoices.length})`, icon: Receipt },
            { id: 'returns' as const, label: `مرتجعات المبيعات (${returns.length})`, icon: RotateCcw },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                    : 'text-[var(--erp-text-muted)] hover:bg-[var(--erp-row-hover)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 1. QUOTATIONS */}
      {subTab === 'quotations' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {canCreate && (
            <form onSubmit={handleCreateQuotation} className="xl:col-span-5 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3">
              <h2 className="text-sm font-bold text-[var(--erp-brand-text)] border-b border-[var(--erp-border)] pb-2">إنشاء عرض سعر</h2>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="font-bold block">التاريخ</span>
                  <input type="date" value={qDate} onChange={(e) => setQDate(e.target.value)} required className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num" />
                </label>
                <label className="space-y-1">
                  <span className="font-bold block">ساري حتى</span>
                  <input type="date" value={qValidUntil} onChange={(e) => setQValidUntil(e.target.value)} className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num" />
                </label>
                <div className="space-y-1">
                  <span className="font-bold block">العميل</span>
                  <AutocompleteSelect size="sm" value={qCustomerId} onChange={setQCustomerId} options={customerOptions} />
                </div>
                <div className="space-y-1">
                  <span className="font-bold block">المستودع</span>
                  <AutocompleteSelect size="sm" value={qWarehouseId} onChange={setQWarehouseId} options={warehouseOptions} />
                </div>
              </div>
              <div className="space-y-2 border-t border-[var(--erp-border)] pt-2">
                {qLines.map((l, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-1.5 items-center bg-[var(--erp-surface-2)] p-2 border border-[var(--erp-border)] text-xs">
                    <div className="col-span-5">
                      <AutocompleteSelect
                        size="sm"
                        value={l.itemId}
                        onChange={(val) => {
                          const itm = items.find((i) => i.id === val);
                          setQLines((p) => p.map((r, i) => (i === idx ? { ...r, itemId: val, unitName: itm?.defaultUnit || r.unitName, unitPrice: String(itm?.defaultPrice ?? 0) } : r)));
                        }}
                        options={itemOptions}
                      />
                    </div>
                    <select value={l.unitName} onChange={(e) => setQLines((p) => p.map((r, i) => (i === idx ? { ...r, unitName: e.target.value } : r)))} className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1 py-1.5">
                      {getUnitsForItem(l.itemId).map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                    </select>
                    <input type="number" step="0.01" value={l.qty} onChange={(e) => setQLines((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))} className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5 font-num" />
                    <input type="number" step="0.01" value={l.unitPrice} onChange={(e) => setQLines((p) => p.map((r, i) => (i === idx ? { ...r, unitPrice: e.target.value } : r)))} className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5 font-num" />
                    <button type="button" disabled={qLines.length <= 1} onClick={() => setQLines((p) => p.filter((_, i) => i !== idx))} className="col-span-1 text-red-600 disabled:opacity-30 flex justify-center cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
                <button type="button" onClick={() => setQLines((p) => [...p, { itemId: items[0]?.id ?? '', unitName: items[0]?.defaultUnit ?? 'سلة', qty: '1', unitPrice: '100', discountAmount: '0' }])} className="text-xs font-bold text-[var(--erp-brand-text)] flex items-center gap-1 cursor-pointer"><Plus className="w-3.5 h-3.5" /> إضافة بند</button>
              </div>
              <button type="submit" className="w-full py-2 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-xs font-bold cursor-pointer">حفظ عرض السعر</button>
            </form>
          )}

          <div className={`${canCreate ? 'xl:col-span-7' : 'xl:col-span-12'} bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4`}>
            <h2 className="text-sm font-bold text-[var(--erp-brand-text)] mb-3">عروض الأسعار</h2>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[var(--erp-surface-2)] border-y border-[var(--erp-border-strong)] text-right">
                  <th className="p-2">الرقم</th>
                  <th className="p-2">التاريخ</th>
                  <th className="p-2">العميل</th>
                  <th className="p-2">الصافي</th>
                  <th className="p-2">الحالة</th>
                  <th className="p-2">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {quotations.map((q) => (
                  <tr key={q.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                    <td className="p-2 font-bold font-num">{q.quotationNo}</td>
                    <td className="p-2 font-num">{q.date}</td>
                    <td className="p-2">{q.customerName}</td>
                    <td className="p-2 font-num font-bold">{formatNum(q.netTotal)}</td>
                    <td className="p-2 font-bold">{STATUS_LABELS[q.status] || q.status}</td>
                    <td className="p-2 space-x-1 space-x-reverse">
                      {q.status === 'draft' && canCreate && (
                        <button type="button" onClick={() => handleApproveQuotation(q.id)} className="px-2 py-1 bg-emerald-700 text-white text-[11px] font-bold cursor-pointer">اعتماد</button>
                      )}
                      {q.status === 'approved' && canCreate && (
                        <button type="button" onClick={() => convertQuotationToSo(q)} className="px-2 py-1 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-[11px] font-bold cursor-pointer">تحويل لأمر بيع</button>
                      )}
                    </td>
                  </tr>
                ))}
                {quotations.length === 0 && (
                  <tr><td colSpan={6} className="p-6 text-center text-[var(--erp-text-soft)]">لا توجد عروض أسعار</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2. SALES ORDERS + RESERVATIONS */}
      {subTab === 'orders' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {canCreate && (
            <form onSubmit={handleCreateSo} className="xl:col-span-5 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3">
              <h2 className="text-sm font-bold text-[var(--erp-brand-text)] border-b border-[var(--erp-border)] pb-2">
                أمر بيع مع حجز مخزون مملوك (SO)
              </h2>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="font-bold block">التاريخ</span>
                  <input type="date" value={soDate} onChange={(e) => setSoDate(e.target.value)} required className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num" />
                </label>
                <label className="space-y-1">
                  <span className="font-bold block">تاريخ التسليم</span>
                  <input type="date" value={soDeliveryDate} onChange={(e) => setSoDeliveryDate(e.target.value)} className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num" />
                </label>
                <div className="space-y-1">
                  <span className="font-bold block">العميل</span>
                  <AutocompleteSelect size="sm" value={soCustomerId} onChange={setSoCustomerId} options={customerOptions} />
                </div>
                <div className="space-y-1">
                  <span className="font-bold block">المستودع</span>
                  <AutocompleteSelect size="sm" value={soWarehouseId} onChange={setSoWarehouseId} options={warehouseOptions} />
                </div>
              </div>
              <div className="space-y-2 border-t border-[var(--erp-border)] pt-2">
                {soLines.map((l, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-1.5 items-center bg-[var(--erp-surface-2)] p-2 border border-[var(--erp-border)] text-xs">
                    <div className="col-span-5">
                      <AutocompleteSelect
                        size="sm"
                        value={l.itemId}
                        onChange={(val) => {
                          const itm = items.find((i) => i.id === val);
                          setSoLines((p) => p.map((r, i) => (i === idx ? { ...r, itemId: val, unitName: itm?.defaultUnit || r.unitName, unitPrice: String(itm?.defaultPrice ?? 0) } : r)));
                        }}
                        options={itemOptions}
                      />
                    </div>
                    <select value={l.unitName} onChange={(e) => setSoLines((p) => p.map((r, i) => (i === idx ? { ...r, unitName: e.target.value } : r)))} className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1 py-1.5">
                      {getUnitsForItem(l.itemId).map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                    </select>
                    <input type="number" step="0.01" value={l.qty} onChange={(e) => setSoLines((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))} className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5 font-num" />
                    <input type="number" step="0.01" value={l.unitPrice} onChange={(e) => setSoLines((p) => p.map((r, i) => (i === idx ? { ...r, unitPrice: e.target.value } : r)))} className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5 font-num" />
                    <button type="button" disabled={soLines.length <= 1} onClick={() => setSoLines((p) => p.filter((_, i) => i !== idx))} className="col-span-1 text-red-600 disabled:opacity-30 flex justify-center cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
                <button type="button" onClick={() => setSoLines((p) => [...p, { itemId: items[0]?.id ?? '', unitName: items[0]?.defaultUnit ?? 'سلة', qty: '1', unitPrice: '100', discountAmount: '0' }])} className="text-xs font-bold text-[var(--erp-brand-text)] flex items-center gap-1 cursor-pointer"><Plus className="w-3.5 h-3.5" /> إضافة بند</button>
              </div>
              <label className="flex items-center gap-2 text-xs font-bold">
                <input type="checkbox" checked={soReserveStock} onChange={(e) => setSoReserveStock(e.target.checked)} />
                <span>حجز الكمية فوراً في المخزون المملوك (يمنع بيعها لعميل آخر)</span>
              </label>
              <button type="submit" className="w-full py-2 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-xs font-bold cursor-pointer">حفظ أمر البيع</button>
            </form>
          )}

          <div className={`${canCreate ? 'xl:col-span-7' : 'xl:col-span-12'} bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4`}>
            <h2 className="text-sm font-bold text-[var(--erp-brand-text)] mb-3">أوامر البيع التجارية</h2>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[var(--erp-surface-2)] border-y border-[var(--erp-border-strong)] text-right">
                  <th className="p-2">رقم الأمر</th>
                  <th className="p-2">التاريخ</th>
                  <th className="p-2">العميل</th>
                  <th className="p-2">الصافي</th>
                  <th className="p-2">الحالة</th>
                  <th className="p-2">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {salesOrders.map((so) => (
                  <tr key={so.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                    <td className="p-2 font-bold font-num">{so.orderNo}</td>
                    <td className="p-2 font-num">{so.date}</td>
                    <td className="p-2">{so.customerName}</td>
                    <td className="p-2 font-num font-bold">{formatNum(so.netTotal)}</td>
                    <td className="p-2 font-bold">{STATUS_LABELS[so.status] || so.status}</td>
                    <td className="p-2 space-x-1 space-x-reverse whitespace-nowrap">
                      {so.status !== 'cancelled' && so.status !== 'invoiced' && canCreate && (
                        <>
                          <button type="button" onClick={() => convertSoToDelivery(so)} className="px-2 py-1 bg-sky-700 text-white text-[11px] font-bold cursor-pointer">تسليم</button>
                          <button type="button" onClick={() => convertSoToInvoice(so)} className="px-2 py-1 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-[11px] font-bold cursor-pointer">فوترة</button>
                          <button type="button" onClick={() => handleCancelSo(so.id)} className="px-2 py-1 bg-red-700 text-white text-[11px] font-bold cursor-pointer">إلغاء الحجز</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {salesOrders.length === 0 && (
                  <tr><td colSpan={6} className="p-6 text-center text-[var(--erp-text-soft)]">لا توجد أوامر بيع مسجلة</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. SALES DELIVERIES */}
      {subTab === 'deliveries' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {canCreate && (
            <form onSubmit={handleCreateDelivery} className="xl:col-span-5 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3">
              <h2 className="text-sm font-bold text-[var(--erp-brand-text)] border-b border-[var(--erp-border)] pb-2">
                إذن تسليم وصرف مخزني {delSoId ? '— مرتبط بأمر بيع' : ''}
              </h2>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="font-bold block">التاريخ</span>
                  <input type="date" value={delDate} onChange={(e) => setDelDate(e.target.value)} required className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num" />
                </label>
                <div className="space-y-1">
                  <span className="font-bold block">العميل</span>
                  <AutocompleteSelect size="sm" value={delCustomerId} onChange={setDelCustomerId} options={customerOptions} />
                </div>
                <div className="space-y-1">
                  <span className="font-bold block">المستودع</span>
                  <AutocompleteSelect size="sm" value={delWarehouseId} onChange={setDelWarehouseId} options={warehouseOptions} />
                </div>
                <label className="space-y-1">
                  <span className="font-bold block">السائق / المركبة</span>
                  <input type="text" value={delDriver} onChange={(e) => setDelDriver(e.target.value)} className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5" />
                </label>
              </div>
              <div className="space-y-2 border-t border-[var(--erp-border)] pt-2">
                {delLines.map((l, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-1.5 items-center bg-[var(--erp-surface-2)] p-2 border border-[var(--erp-border)] text-xs">
                    <div className="col-span-6">
                      <AutocompleteSelect
                        size="sm"
                        value={l.itemId}
                        onChange={(val) => {
                          const itm = items.find((i) => i.id === val);
                          setDelLines((p) => p.map((r, i) => (i === idx ? { ...r, itemId: val, unitName: itm?.defaultUnit || r.unitName } : r)));
                        }}
                        options={itemOptions}
                      />
                    </div>
                    <select value={l.unitName} onChange={(e) => setDelLines((p) => p.map((r, i) => (i === idx ? { ...r, unitName: e.target.value } : r)))} className="col-span-3 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1 py-1.5">
                      {getUnitsForItem(l.itemId).map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                    </select>
                    <input type="number" step="0.01" value={l.qty} onChange={(e) => setDelLines((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))} className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5 font-num" />
                    <button type="button" disabled={delLines.length <= 1} onClick={() => setDelLines((p) => p.filter((_, i) => i !== idx))} className="col-span-1 text-red-600 disabled:opacity-30 flex justify-center cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
              </div>
              <button type="submit" className="w-full py-2 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-xs font-bold cursor-pointer">تسجيل وترحيل التسليم المخزني</button>
            </form>
          )}

          <div className={`${canCreate ? 'xl:col-span-7' : 'xl:col-span-12'} bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4`}>
            <h2 className="text-sm font-bold text-[var(--erp-brand-text)] mb-3">سجل أذون التسليم المخزني</h2>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[var(--erp-surface-2)] border-y border-[var(--erp-border-strong)] text-right">
                  <th className="p-2">رقم الإذن</th>
                  <th className="p-2">التاريخ</th>
                  <th className="p-2">العميل</th>
                  <th className="p-2">السائق</th>
                  {canViewProfit && <th className="p-2">تكلفة البضاعة (COGS)</th>}
                  <th className="p-2">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {deliveries.map((d) => (
                  <tr key={d.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                    <td className="p-2 font-bold font-num">{d.deliveryNo}</td>
                    <td className="p-2 font-num">{d.date}</td>
                    <td className="p-2">{d.customerName}</td>
                    <td className="p-2">{d.driverName || '—'}</td>
                    {canViewProfit && <td className="p-2 font-num">{formatNum(d.totalCogs)}</td>}
                    <td className="p-2 font-bold">{d.isPosted ? 'مرحل' : 'مسودة'}</td>
                  </tr>
                ))}
                {deliveries.length === 0 && (
                  <tr><td colSpan={6} className="p-6 text-center text-[var(--erp-text-soft)]">لا توجد أذون تسليم مسجلة</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. COMMERCIAL SALES INVOICES */}
      {subTab === 'invoices' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {canCreate && (
            <form onSubmit={handleCreateInvoice} className="xl:col-span-6 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3">
              <h2 className="text-sm font-bold text-[var(--erp-brand-text)] border-b border-[var(--erp-border)] pb-2">
                فاتورة مبيعات تجارية / نقطة بيع سريعة {invSoId ? '— من أمر بيع' : ''}
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="font-bold block">التاريخ</span>
                  <input type="date" value={invDate} onChange={(e) => setInvDate(e.target.value)} required className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num" />
                </label>
                <div className="space-y-1">
                  <span className="font-bold block">العميل</span>
                  <AutocompleteSelect size="sm" value={invCustomerId} onChange={setInvCustomerId} options={customerOptions} />
                </div>
                <div className="space-y-1">
                  <span className="font-bold block">المستودع</span>
                  <AutocompleteSelect size="sm" value={invWarehouseId} onChange={setInvWarehouseId} options={warehouseOptions} />
                </div>
                <label className="space-y-1">
                  <span className="font-bold block">طريقة السداد</span>
                  <select value={invPaymentType} onChange={(e) => setInvPaymentType(e.target.value as 'cash' | 'credit' | 'mixed')} className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5">
                    <option value="cash">نقدي</option>
                    <option value="credit">آجل (ذمم عملاء)</option>
                    <option value="mixed">مدفوع جزئياً</option>
                  </select>
                </label>
                {invPaymentType !== 'credit' && (
                  <label className="space-y-1">
                    <span className="font-bold block">الصندوق</span>
                    <select value={invCashboxId} onChange={(e) => setInvCashboxId(e.target.value)} className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5">
                      {cashboxes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </label>
                )}
                {invPaymentType === 'mixed' && (
                  <label className="space-y-1">
                    <span className="font-bold block">المبلغ المقبوض</span>
                    <input type="number" step="0.01" value={invPaidAmount} onChange={(e) => setInvPaidAmount(e.target.value)} className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num" />
                  </label>
                )}
              </div>

              <div className="space-y-2 border-t border-[var(--erp-border)] pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">
                    الأصناف المباعة {canApproveDiscount ? '(صلاحية خصم غير مقيدة)' : '(سقف الخصم مقيد بدورك)'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setInvLines((p) => [
                        ...p,
                        { itemId: items[0]?.id ?? '', locationId: '', unitName: items[0]?.defaultUnit ?? 'سلة', qty: '1', unitPrice: String(items[0]?.defaultPrice ?? 100), discountPercent: '0', taxAmount: '0' },
                      ])
                    }
                    className="text-xs font-bold text-[var(--erp-brand-text)] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> إضافة صنف
                  </button>
                </div>

                {invLines.map((line, idx) => {
                  const unitOpts = getUnitsForItem(line.itemId);
                  const locs = locations.filter((l) => l.warehouseId === invWarehouseId && l.isActive && l.zoneType !== 'damaged');
                  return (
                    <div key={idx} className="bg-[var(--erp-surface-2)] p-2 border border-[var(--erp-border)] space-y-1.5 text-xs">
                      <div className="grid grid-cols-12 gap-1.5 items-center">
                        <div className="col-span-5">
                          <AutocompleteSelect
                            size="sm"
                            value={line.itemId}
                            onChange={(val) => {
                              const itm = items.find((i) => i.id === val);
                              setInvLines((p) => p.map((r, i) => (i === idx ? { ...r, itemId: val, unitName: itm?.defaultUnit || r.unitName, unitPrice: String(itm?.defaultPrice ?? 0) } : r)));
                            }}
                            options={itemOptions}
                          />
                        </div>
                        <select
                          value={line.unitName}
                          onChange={(e) => {
                            const u = unitOpts.find((x) => x.value === e.target.value);
                            setInvLines((p) => p.map((r, i) => (i === idx ? { ...r, unitName: e.target.value, unitPrice: u?.salePrice != null ? String(u.salePrice) : r.unitPrice } : r)));
                          }}
                          className="col-span-3 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5"
                        >
                          {unitOpts.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                        </select>
                        <select value={line.locationId} onChange={(e) => setInvLines((p) => p.map((r, i) => (i === idx ? { ...r, locationId: e.target.value } : r)))} className="col-span-3 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5">
                          <option value="">الموقع الافتراضي</option>
                          {locs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                        </select>
                        <button type="button" disabled={invLines.length <= 1} onClick={() => setInvLines((p) => p.filter((_, i) => i !== idx))} className="col-span-1 text-red-600 disabled:opacity-30 flex justify-center cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        <input type="number" step="0.01" value={line.qty} onChange={(e) => setInvLines((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))} placeholder="الكمية" className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1 font-num" />
                        <input type="number" step="0.01" value={line.unitPrice} onChange={(e) => setInvLines((p) => p.map((r, i) => (i === idx ? { ...r, unitPrice: e.target.value } : r)))} placeholder="السعر" className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1 font-num" />
                        <input type="number" step="0.01" value={line.discountPercent} onChange={(e) => setInvLines((p) => p.map((r, i) => (i === idx ? { ...r, discountPercent: e.target.value } : r)))} placeholder="خصم %" className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1 font-num" />
                        <input type="number" step="0.01" value={line.taxAmount} onChange={(e) => setInvLines((p) => p.map((r, i) => (i === idx ? { ...r, taxAmount: e.target.value } : r)))} placeholder="ضريبة" className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1 font-num" />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="font-bold block">مصاريف تحميل/توصيل إضافية</span>
                  <input type="number" step="0.01" value={invExpenses} onChange={(e) => setInvExpenses(e.target.value)} className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num" />
                </label>
                <label className="space-y-1">
                  <span className="font-bold block">ملاحظات</span>
                  <input type="text" value={invNotes} onChange={(e) => setInvNotes(e.target.value)} className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5" />
                </label>
              </div>

              <div className="bg-[var(--erp-surface-2)] border border-[var(--erp-border)] p-2.5 flex flex-wrap justify-between text-xs font-num">
                <span>الإجمالي: <strong>{formatNum(invComputed.subtotal)}</strong></span>
                <span>الخصم: <strong>{formatNum(invComputed.discountTotal)}</strong></span>
                <span>الصافي المطلوب: <strong className="text-[var(--erp-brand-text)]">{formatNum(invComputed.netTotal)}</strong></span>
              </div>

              {canPost && (
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={invPostNow} onChange={(e) => setInvPostNow(e.target.checked)} />
                  <span>ترحيل الفاتورة وخصم المخزون المملوك وإثبات COGS فوراً</span>
                </label>
              )}
              <button type="submit" className="w-full py-2 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-xs font-bold cursor-pointer">
                حفظ فاتورة المبيعات التجارية
              </button>
            </form>
          )}

          <div className={`${canCreate ? 'xl:col-span-6' : 'xl:col-span-12'} bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4`}>
            <h2 className="text-sm font-bold text-[var(--erp-brand-text)] mb-3">سجل الفواتير التجارية</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[var(--erp-surface-2)] border-y border-[var(--erp-border-strong)] text-right">
                    <th className="p-2">رقم الفاتورة</th>
                    <th className="p-2">التاريخ</th>
                    <th className="p-2">العميل</th>
                    <th className="p-2">الصافي</th>
                    {canViewProfit && <th className="p-2">التكلفة</th>}
                    {canViewProfit && <th className="p-2">الربح</th>}
                    <th className="p-2">الحالة</th>
                    <th className="p-2">إجراء</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                      <td className="p-2 font-bold font-num">{inv.invoiceNo}</td>
                      <td className="p-2 font-num">{inv.date}</td>
                      <td className="p-2">{inv.customerName}</td>
                      <td className="p-2 font-num font-bold">{formatNum(inv.netTotal)}</td>
                      {canViewProfit && <td className="p-2 font-num">{formatNum(inv.cogsTotal)}</td>}
                      {canViewProfit && (
                        <td className={`p-2 font-num font-bold ${inv.grossProfit >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                          {formatNum(inv.grossProfit)}
                        </td>
                      )}
                      <td className="p-2 font-bold">{inv.isPosted ? 'مرحلة' : 'مسودة'}</td>
                      <td className="p-2 whitespace-nowrap">
                        {!inv.isPosted && canPost && (
                          <button type="button" onClick={() => handlePostInvoice(inv.id)} className="px-2 py-1 bg-emerald-700 text-white text-[11px] font-bold cursor-pointer inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" /> ترحيل
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {invoices.length === 0 && (
                    <tr><td colSpan={8} className="p-6 text-center text-[var(--erp-text-soft)]">{loading ? 'جاري التحميل...' : 'لا توجد فواتير تجارية مسجلة'}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 5. SALES RETURNS (GOOD VS DAMAGED) */}
      {subTab === 'returns' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {canReturn && (
            <form onSubmit={handleCreateReturn} className="xl:col-span-5 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3">
              <h2 className="text-sm font-bold text-[var(--erp-brand-text)] border-b border-[var(--erp-border)] pb-2">
                مرتجع مبيعات تجارية (فصل السليم عن التالف)
              </h2>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="font-bold block">التاريخ</span>
                  <input type="date" value={retDate} onChange={(e) => setRetDate(e.target.value)} required className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num" />
                </label>
                <div className="space-y-1">
                  <span className="font-bold block">العميل</span>
                  <AutocompleteSelect size="sm" value={retCustomerId} onChange={setRetCustomerId} options={customerOptions} />
                </div>
                <div className="space-y-1">
                  <span className="font-bold block">المستودع</span>
                  <AutocompleteSelect size="sm" value={retWarehouseId} onChange={setRetWarehouseId} options={warehouseOptions} />
                </div>
                <label className="space-y-1">
                  <span className="font-bold block">طريقة التسوية</span>
                  <select value={retMode} onChange={(e) => setRetMode(e.target.value as 'credit_note' | 'cash_refund')} className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5">
                    <option value="credit_note">إشعار دائن للعميل</option>
                    <option value="cash_refund">رد نقدي من الصندوق</option>
                  </select>
                </label>
                {retMode === 'cash_refund' && (
                  <label className="space-y-1 col-span-2">
                    <span className="font-bold block">الصندوق</span>
                    <select value={retCashboxId} onChange={(e) => setRetCashboxId(e.target.value)} className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5">
                      {cashboxes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </label>
                )}
              </div>

              <div className="space-y-2 border-t border-[var(--erp-border)] pt-2">
                {retLines.map((l, idx) => (
                  <div key={idx} className="bg-[var(--erp-surface-2)] p-2 border border-[var(--erp-border)] space-y-1.5 text-xs">
                    <div className="grid grid-cols-12 gap-1.5 items-center">
                      <div className="col-span-5">
                        <AutocompleteSelect
                          size="sm"
                          value={l.itemId}
                          onChange={(val) => {
                            const itm = items.find((i) => i.id === val);
                            setRetLines((p) => p.map((r, i) => (i === idx ? { ...r, itemId: val, unitName: itm?.defaultUnit || r.unitName } : r)));
                          }}
                          options={itemOptions}
                        />
                      </div>
                      <select value={l.condition} onChange={(e) => setRetLines((p) => p.map((r, i) => (i === idx ? { ...r, condition: e.target.value as 'good' | 'damaged' } : r)))} className="col-span-3 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5 font-bold">
                        <option value="good">سليم (يعاد للبيع)</option>
                        <option value="damaged">تالف (يحجز بالتوالف)</option>
                      </select>
                      <input type="number" step="0.01" value={l.qty} onChange={(e) => setRetLines((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))} placeholder="الكمية" className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5 font-num" />
                      <input type="number" step="0.01" value={l.unitPrice} onChange={(e) => setRetLines((p) => p.map((r, i) => (i === idx ? { ...r, unitPrice: e.target.value } : r)))} placeholder="السعر" className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5 font-num" />
                    </div>
                  </div>
                ))}
                <button type="button" onClick={() => setRetLines((p) => [...p, { itemId: items[0]?.id ?? '', condition: 'good', unitName: items[0]?.defaultUnit ?? 'سلة', qty: '1', unitPrice: '100', reason: '' }])} className="text-xs font-bold text-[var(--erp-brand-text)] flex items-center gap-1 cursor-pointer"><Plus className="w-3.5 h-3.5" /> إضافة سطر</button>
              </div>
              <button type="submit" className="w-full py-2 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-xs font-bold cursor-pointer">تسجيل وترحيل مرتجع المبيعات</button>
            </form>
          )}

          <div className={`${canReturn ? 'xl:col-span-7' : 'xl:col-span-12'} bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4`}>
            <h2 className="text-sm font-bold text-[var(--erp-brand-text)] mb-3">سجل مرتجعات المبيعات التجارية</h2>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[var(--erp-surface-2)] border-y border-[var(--erp-border-strong)] text-right">
                  <th className="p-2">رقم المرتجع</th>
                  <th className="p-2">التاريخ</th>
                  <th className="p-2">العميل</th>
                  <th className="p-2">البنود والحالة</th>
                  <th className="p-2">الإجمالي</th>
                  {canViewProfit && <th className="p-2">التكلفة المستردة</th>}
                </tr>
              </thead>
              <tbody>
                {returns.map((r) => (
                  <tr key={r.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                    <td className="p-2 font-bold font-num">{r.returnNo}</td>
                    <td className="p-2 font-num">{r.date}</td>
                    <td className="p-2">{r.customerName}</td>
                    <td className="p-2">{r.lines.map((l) => `${l.itemName}: ${formatNum(l.qty)} (${l.condition === 'good' ? 'سليم' : 'تالف'})`).join('، ')}</td>
                    <td className="p-2 font-num font-bold">{formatNum(r.totalAmount)}</td>
                    {canViewProfit && <td className="p-2 font-num">{formatNum(r.totalCogsRestored)}</td>}
                  </tr>
                ))}
                {returns.length === 0 && (
                  <tr><td colSpan={6} className="p-6 text-center text-[var(--erp-text-soft)]">لا توجد مرتجعات مبيعات مسجلة</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
