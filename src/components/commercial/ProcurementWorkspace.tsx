import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  FilePlus2,
  PackageCheck,
  Plus,
  Receipt,
  RotateCcw,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { erpApiClient } from '../../services/erpApiClient';
import type {
  Cashbox,
  Currency,
  FarmerSupplier,
  GoodsReceiptRecord,
  InventoryWarehouse,
  ProduceItem,
  ProductUnitConversion,
  PurchaseInvoiceRecord,
  PurchaseOrderRecord,
  PurchaseRequestRecord,
  PurchaseReturnRecord,
  WarehouseLocation,
} from '../../types/accounting';
import { formatNum } from '../../utils/format';
import { AutocompleteSelect } from '../ui/AutocompleteSelect';

interface ProcurementWorkspaceProps {
  suppliers: FarmerSupplier[];
  items: ProduceItem[];
  cashboxes: Cashbox[];
  currencies: Currency[];
  canCreate: boolean;
  canApprove: boolean;
  canPost: boolean;
  canReturn: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onRefreshWorkspace?: () => Promise<void> | void;
}

type ProcurementSubTab = 'requests' | 'orders' | 'receipts' | 'invoices' | 'returns';

const STATUS_LABELS: Record<string, string> = {
  draft: 'مسودة',
  submitted: 'مقدم للاعتماد',
  approved: 'معتمد',
  rejected: 'مرفوض',
  partial_received: 'استلام جزئي',
  received: 'مستلم بالكامل',
  posted: 'مرحل',
  cancelled: 'ملغى',
};

export const ProcurementWorkspace: React.FC<ProcurementWorkspaceProps> = ({
  suppliers,
  items,
  cashboxes,
  currencies,
  canCreate,
  canApprove,
  canPost,
  canReturn,
  onNotify,
  onRefreshWorkspace,
}) => {
  const [subTab, setSubTab] = useState<ProcurementSubTab>('requests');
  const [loading, setLoading] = useState(false);

  const [warehouses, setWarehouses] = useState<InventoryWarehouse[]>([]);
  const [locations, setLocations] = useState<WarehouseLocation[]>([]);
  const [conversions, setConversions] = useState<ProductUnitConversion[]>([]);

  const [requests, setRequests] = useState<PurchaseRequestRecord[]>([]);
  const [orders, setOrders] = useState<PurchaseOrderRecord[]>([]);
  const [receipts, setReceipts] = useState<GoodsReceiptRecord[]>([]);
  const [invoices, setInvoices] = useState<PurchaseInvoiceRecord[]>([]);
  const [returns, setReturns] = useState<PurchaseReturnRecord[]>([]);

  const today = new Date().toISOString().slice(0, 10);
  const defaultCurrency = currencies.find((c) => c.isDefault)?.code || currencies[0]?.code || 'YER';

  // --- PR Form State ---
  const [prDate, setPrDate] = useState(today);
  const [prNeededDate, setPrNeededDate] = useState('');
  const [prWarehouseId, setPrWarehouseId] = useState('');
  const [prDepartment, setPrDepartment] = useState('المشتريات التجارية');
  const [prNotes, setPrNotes] = useState('');
  const [prSubmitNow, setPrSubmitNow] = useState(true);
  const [prLines, setPrLines] = useState<
    Array<{ itemId: string; unitName: string; qty: string; estimatedPrice: string; notes: string }>
  >([{ itemId: items[0]?.id ?? '', unitName: items[0]?.defaultUnit ?? 'سلة', qty: '10', estimatedPrice: '0', notes: '' }]);

  // --- PO Form State ---
  const [poDate, setPoDate] = useState(today);
  const [poExpectedDate, setPoExpectedDate] = useState('');
  const [poSupplierId, setPoSupplierId] = useState(suppliers[0]?.id ?? '');
  const [poWarehouseId, setPoWarehouseId] = useState('');
  const [poRequestId, setPoRequestId] = useState('');
  const [poCurrency, setPoCurrency] = useState(defaultCurrency);
  const [poExchangeRate, setPoExchangeRate] = useState('1');
  const [poPaymentTerms, setPoPaymentTerms] = useState('آجل 15 يوم');
  const [poNotes, setPoNotes] = useState('');
  const [poApproveNow, setPoApproveNow] = useState(false);
  const [poLines, setPoLines] = useState<
    Array<{ itemId: string; unitName: string; qty: string; unitPrice: string; discountAmount: string; taxAmount: string }>
  >([{ itemId: items[0]?.id ?? '', unitName: items[0]?.defaultUnit ?? 'سلة', qty: '10', unitPrice: '100', discountAmount: '0', taxAmount: '0' }]);

  // --- GRN Form State ---
  const [grnDate, setGrnDate] = useState(today);
  const [grnSupplierId, setGrnSupplierId] = useState(suppliers[0]?.id ?? '');
  const [grnWarehouseId, setGrnWarehouseId] = useState('');
  const [grnPoId, setGrnPoId] = useState('');
  const [grnDeliveryNo, setGrnDeliveryNo] = useState('');
  const [grnNotes, setGrnNotes] = useState('');
  const [grnPostNow, setGrnPostNow] = useState(true);
  const [grnLines, setGrnLines] = useState<
    Array<{
      purchaseOrderLineId?: string;
      itemId: string;
      locationId: string;
      unitName: string;
      receivedQty: string;
      acceptedQty: string;
      rejectedQty: string;
      unitCost: string;
      batchNo: string;
      expiryDate: string;
    }>
  >([
    {
      itemId: items[0]?.id ?? '',
      locationId: '',
      unitName: items[0]?.defaultUnit ?? 'سلة',
      receivedQty: '10',
      acceptedQty: '10',
      rejectedQty: '0',
      unitCost: '100',
      batchNo: '',
      expiryDate: '',
    },
  ]);

  // --- Purchase Invoice Form State ---
  const [piDate, setPiDate] = useState(today);
  const [piDueDate, setPiDueDate] = useState('');
  const [piVendorInvNo, setPiVendorInvNo] = useState('');
  const [piSupplierId, setPiSupplierId] = useState(suppliers[0]?.id ?? '');
  const [piWarehouseId, setPiWarehouseId] = useState('');
  const [piPoId, setPiPoId] = useState('');
  const [piGrnId, setPiGrnId] = useState('');
  const [piPaymentType, setPiPaymentType] = useState<'cash' | 'credit' | 'mixed'>('credit');
  const [piCashboxId, setPiCashboxId] = useState(cashboxes[0]?.id ?? '');
  const [piPaidAmount, setPiPaidAmount] = useState('0');
  const [piCurrency, setPiCurrency] = useState(defaultCurrency);
  const [piExchangeRate, setPiExchangeRate] = useState('1');
  const [piNotes, setPiNotes] = useState('');
  const [piPostNow, setPiPostNow] = useState(true);
  const [piLines, setPiLines] = useState<
    Array<{
      goodsReceiptLineId?: string;
      itemId: string;
      locationId: string;
      unitName: string;
      qty: string;
      unitPrice: string;
      discountAmount: string;
      taxAmount: string;
      allocatedExpense: string;
      batchNo: string;
      expiryDate: string;
    }>
  >([
    {
      itemId: items[0]?.id ?? '',
      locationId: '',
      unitName: items[0]?.defaultUnit ?? 'سلة',
      qty: '10',
      unitPrice: '100',
      discountAmount: '0',
      taxAmount: '0',
      allocatedExpense: '0',
      batchNo: '',
      expiryDate: '',
    },
  ]);
  const [piExpenses, setPiExpenses] = useState<
    Array<{
      expenseType: string;
      description: string;
      amount: string;
      allocationMethod: 'value' | 'qty' | 'weight' | 'manual';
      capitalizeToInventory: boolean;
      cashboxId: string;
    }>
  >([]);

  // --- Purchase Return Form State ---
  const [retDate, setRetDate] = useState(today);
  const [retSupplierId, setRetSupplierId] = useState(suppliers[0]?.id ?? '');
  const [retWarehouseId, setRetWarehouseId] = useState('');
  const [retInvoiceId, setRetInvoiceId] = useState('');
  const [retMode, setRetMode] = useState<'credit_note' | 'cash_refund'>('credit_note');
  const [retCashboxId, setRetCashboxId] = useState(cashboxes[0]?.id ?? '');
  const [retNotes, setRetNotes] = useState('');
  const [retLines, setRetLines] = useState<
    Array<{ itemId: string; locationId: string; unitName: string; qty: string; unitCost: string; reason: string }>
  >([{ itemId: items[0]?.id ?? '', locationId: '', unitName: items[0]?.defaultUnit ?? 'سلة', qty: '1', unitCost: '100', reason: 'مرتجع جودة / فائض' }]);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [whRes, convRes, reqRes, ordRes, recRes, invRes, retRes] = await Promise.all([
        erpApiClient.listWarehousesAndLocations(),
        erpApiClient.listProductConversions(),
        erpApiClient.listPurchaseRequests(),
        erpApiClient.listPurchaseOrders(),
        erpApiClient.listGoodsReceipts(),
        erpApiClient.listPurchaseInvoices(),
        erpApiClient.listPurchaseReturns(),
      ]);
      setWarehouses(whRes.warehouses);
      setLocations(whRes.locations);
      setConversions(convRes.conversions);
      setRequests(reqRes.purchaseRequests);
      setOrders(ordRes.purchaseOrders);
      setReceipts(recRes.goodsReceipts);
      setInvoices(invRes.purchaseInvoices);
      setReturns(retRes.purchaseReturns);

      const defaultWh = whRes.warehouses[0]?.id ?? '';
      if (defaultWh) {
        if (!prWarehouseId) setPrWarehouseId(defaultWh);
        if (!poWarehouseId) setPoWarehouseId(defaultWh);
        if (!grnWarehouseId) setGrnWarehouseId(defaultWh);
        if (!piWarehouseId) setPiWarehouseId(defaultWh);
        if (!retWarehouseId) setRetWarehouseId(defaultWh);
      }
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر تحميل بيانات المشتريات التجارية', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const getUnitsForItem = (itemId: string) => {
    const item = items.find((i) => i.id === itemId);
    const list: Array<{ value: string; label: string; factor: number; purchasePrice?: number | null }> = [];
    if (item) {
      list.push({ value: item.defaultUnit, label: `${item.defaultUnit} (أساسية ×1)`, factor: 1, purchasePrice: item.defaultPrice });
    }
    for (const c of conversions.filter((cv) => cv.itemId === itemId && cv.isActive)) {
      if (!list.some((x) => x.value === c.unitName)) {
        list.push({
          value: c.unitName,
          label: `${c.unitName} (×${c.conversionFactor})`,
          factor: c.conversionFactor,
          purchasePrice: c.defaultPurchasePrice,
        });
      }
    }
    return list;
  };

  const getLocationsForWh = (whId: string) => locations.filter((l) => l.warehouseId === whId && l.isActive);

  const itemOptions = useMemo(
    () => items.map((i) => ({ value: i.id, label: `${i.code} — ${i.name}`, keywords: `${i.code} ${i.barcode || ''} ${i.name}` })),
    [items]
  );

  const supplierOptions = useMemo(
    () => suppliers.map((s) => ({ value: s.id, label: `${s.code} — ${s.name}`, keywords: `${s.code} ${s.phone}` })),
    [suppliers]
  );

  const warehouseOptions = useMemo(
    () => warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}`, keywords: w.code })),
    [warehouses]
  );

  // --- Workflow Convert Helpers ---
  const convertPrToPo = (req: PurchaseRequestRecord) => {
    setPoRequestId(req.id);
    if (req.warehouseId) setPoWarehouseId(req.warehouseId);
    setPoNotes(`محول من طلب الشراء ${req.requestNo}`);
    setPoLines(
      req.lines.map((l) => ({
        itemId: l.itemId,
        unitName: l.unitName,
        qty: String(l.qty),
        unitPrice: String(l.estimatedPrice || 0),
        discountAmount: '0',
        taxAmount: '0',
      }))
    );
    setSubTab('orders');
    onNotify(`تم تحميل بنود طلب الشراء ${req.requestNo} إلى نموذج أمر الشراء`);
  };

  const convertPoToGrn = (po: PurchaseOrderRecord) => {
    setGrnPoId(po.id);
    setGrnSupplierId(po.supplierId);
    setGrnWarehouseId(po.warehouseId);
    setGrnNotes(`استلام مقابل أمر الشراء ${po.orderNo}`);
    const defaultLoc = getLocationsForWh(po.warehouseId).find((l) => l.zoneType === 'storage')?.id ?? '';
    setGrnLines(
      po.lines
        .filter((l) => l.baseQty > l.receivedBaseQty)
        .map((l) => {
          const remainingQty = Math.max(0, Number(((l.baseQty - l.receivedBaseQty) / (l.conversionFactor || 1)).toFixed(4)));
          return {
            purchaseOrderLineId: l.id,
            itemId: l.itemId,
            locationId: defaultLoc,
            unitName: l.unitName,
            receivedQty: String(remainingQty),
            acceptedQty: String(remainingQty),
            rejectedQty: '0',
            unitCost: String(l.unitPrice),
            batchNo: '',
            expiryDate: '',
          };
        })
    );
    setSubTab('receipts');
    onNotify(`تم تحميل المتبقي من أمر الشراء ${po.orderNo} في إذن الاستلام`);
  };

  const convertGrnToInvoice = (grn: GoodsReceiptRecord) => {
    setPiGrnId(grn.id);
    setPiPoId(grn.purchaseOrderId ?? '');
    setPiSupplierId(grn.supplierId);
    setPiWarehouseId(grn.warehouseId);
    setPiNotes(`فاتورة شراء مقابل إذن الاستلام ${grn.receiptNo}`);
    const linkedPo = orders.find((o) => o.id === grn.purchaseOrderId);
    setPiLines(
      grn.lines
        .filter((l) => l.acceptedBaseQty > l.invoicedBaseQty)
        .map((l) => {
          const remainingQty = Math.max(0, Number(((l.acceptedBaseQty - l.invoicedBaseQty) / (l.conversionFactor || 1)).toFixed(4)));
          const poLine = linkedPo?.lines.find((pl) => pl.id === l.purchaseOrderLineId);
          return {
            goodsReceiptLineId: l.id,
            itemId: l.itemId,
            locationId: l.locationId ?? '',
            unitName: l.unitName,
            qty: String(remainingQty),
            unitPrice: String(poLine?.unitPrice ?? l.unitCost),
            discountAmount: '0',
            taxAmount: '0',
            allocatedExpense: '0',
            batchNo: l.batchNo ?? '',
            expiryDate: l.expiryDate ?? '',
          };
        })
    );
    setSubTab('invoices');
    onNotify(`تم ربط إذن الاستلام ${grn.receiptNo} بفاتورة المشتريات`);
  };

  // --- Submit Handlers ---
  const handleCreatePr = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await erpApiClient.createPurchaseRequest({
        date: prDate,
        neededDate: prNeededDate || undefined,
        warehouseId: prWarehouseId || undefined,
        department: prDepartment,
        notes: prNotes,
        submitImmediately: prSubmitNow,
        lines: prLines.map((l) => ({
          itemId: l.itemId,
          unitName: l.unitName,
          qty: Number(l.qty) || 0,
          estimatedPrice: Number(l.estimatedPrice) || 0,
          notes: l.notes,
        })),
      });
      onNotify('تم إنشاء طلب الشراء بنجاح');
      setPrNotes('');
      await loadAll();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر حفظ طلب الشراء', 'error');
    }
  };

  const handleTransitionPr = async (id: string, status: 'submitted' | 'approved' | 'rejected') => {
    try {
      await erpApiClient.transitionPurchaseRequest(id, status);
      onNotify('تم تحديث حالة طلب الشراء');
      await loadAll();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر تحديث الحالة', 'error');
    }
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await erpApiClient.createPurchaseOrder({
        date: poDate,
        expectedDate: poExpectedDate || undefined,
        supplierId: poSupplierId,
        warehouseId: poWarehouseId,
        requestId: poRequestId || undefined,
        currencyCode: poCurrency,
        exchangeRate: Number(poExchangeRate) || 1,
        paymentTerms: poPaymentTerms,
        notes: poNotes,
        approveImmediately: poApproveNow,
        lines: poLines.map((l) => ({
          itemId: l.itemId,
          unitName: l.unitName,
          qty: Number(l.qty) || 0,
          unitPrice: Number(l.unitPrice) || 0,
          discountAmount: Number(l.discountAmount) || 0,
          taxAmount: Number(l.taxAmount) || 0,
        })),
      });
      onNotify('تم إنشاء أمر الشراء بنجاح');
      setPoRequestId('');
      setPoNotes('');
      await loadAll();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر إنشاء أمر الشراء', 'error');
    }
  };

  const handleApprovePo = async (id: string) => {
    try {
      await erpApiClient.approvePurchaseOrder(id);
      onNotify('تم اعتماد أمر الشراء بنجاح');
      await loadAll();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر اعتماد أمر الشراء', 'error');
    }
  };

  const handleCreateGrn = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await erpApiClient.createGoodsReceipt({
        date: grnDate,
        supplierId: grnSupplierId,
        warehouseId: grnWarehouseId,
        purchaseOrderId: grnPoId || undefined,
        deliveryNoteNo: grnDeliveryNo,
        notes: grnNotes,
        postImmediately: grnPostNow,
        lines: grnLines.map((l) => ({
          purchaseOrderLineId: l.purchaseOrderLineId,
          itemId: l.itemId,
          locationId: l.locationId || undefined,
          unitName: l.unitName,
          receivedQty: Number(l.receivedQty) || 0,
          acceptedQty: Number(l.acceptedQty) || 0,
          rejectedQty: Number(l.rejectedQty) || 0,
          unitCost: Number(l.unitCost) || 0,
          batchNo: l.batchNo || undefined,
          expiryDate: l.expiryDate || undefined,
        })),
      });
      onNotify(grnPostNow ? 'تم تسجيل وترحيل إذن الاستلام وإثبات البضاعة بالمخزن المملوك' : 'تم حفظ إذن الاستلام كمسودة');
      setGrnPoId('');
      setGrnDeliveryNo('');
      setGrnNotes('');
      await loadAll();
      if (onRefreshWorkspace) await onRefreshWorkspace();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر تسجيل إذن الاستلام', 'error');
    }
  };

  const handlePostGrn = async (id: string) => {
    try {
      await erpApiClient.postGoodsReceipt(id);
      onNotify('تم ترحيل إذن الاستلام وتحديث المخزون المملوك ووسيط GRNI');
      await loadAll();
      if (onRefreshWorkspace) await onRefreshWorkspace();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر ترحيل إذن الاستلام', 'error');
    }
  };

  const piLinesTotal = useMemo(
    () =>
      piLines.reduce((sum, l) => {
        const sub = (Number(l.qty) || 0) * (Number(l.unitPrice) || 0);
        return sum + sub - (Number(l.discountAmount) || 0) + (Number(l.taxAmount) || 0);
      }, 0),
    [piLines]
  );

  const piLandedTotal = useMemo(
    () => piExpenses.filter((e) => e.capitalizeToInventory).reduce((s, e) => s + (Number(e.amount) || 0), 0),
    [piExpenses]
  );

  const handleCreatePi = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await erpApiClient.createPurchaseInvoice({
        date: piDate,
        dueDate: piDueDate || undefined,
        vendorInvoiceNo: piVendorInvNo || undefined,
        supplierId: piSupplierId,
        warehouseId: piWarehouseId,
        purchaseOrderId: piPoId || undefined,
        goodsReceiptId: piGrnId || undefined,
        paymentType: piPaymentType,
        cashboxId: piPaymentType !== 'credit' ? piCashboxId || undefined : undefined,
        paidAmount: piPaymentType === 'mixed' ? Number(piPaidAmount) || 0 : undefined,
        currencyCode: piCurrency,
        exchangeRate: Number(piExchangeRate) || 1,
        notes: piNotes,
        postImmediately: piPostNow,
        lines: piLines.map((l) => ({
          goodsReceiptLineId: l.goodsReceiptLineId,
          itemId: l.itemId,
          locationId: l.locationId || undefined,
          unitName: l.unitName,
          qty: Number(l.qty) || 0,
          unitPrice: Number(l.unitPrice) || 0,
          discountAmount: Number(l.discountAmount) || 0,
          taxAmount: Number(l.taxAmount) || 0,
          allocatedExpense: Number(l.allocatedExpense) || 0,
          batchNo: l.batchNo || undefined,
          expiryDate: l.expiryDate || undefined,
        })),
        expenseAllocations: piExpenses.map((ex) => ({
          expenseType: ex.expenseType,
          description: ex.description,
          amount: Number(ex.amount) || 0,
          allocationMethod: ex.allocationMethod,
          capitalizeToInventory: ex.capitalizeToInventory,
          cashboxId: ex.cashboxId || undefined,
        })),
      });
      onNotify(piPostNow ? 'تم حفظ وترحيل فاتورة المشتريات وتكاليف الإنزال بنجاح' : 'تم حفظ مسودة فاتورة المشتريات');
      setPiVendorInvNo('');
      setPiGrnId('');
      setPiPoId('');
      setPiExpenses([]);
      setPiNotes('');
      await loadAll();
      if (onRefreshWorkspace) await onRefreshWorkspace();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر حفظ فاتورة المشتريات', 'error');
    }
  };

  const handlePostPi = async (id: string) => {
    try {
      await erpApiClient.postPurchaseInvoice(id);
      onNotify('تم ترحيل فاتورة المشتريات وترحيل قيودها المحاسبية');
      await loadAll();
      if (onRefreshWorkspace) await onRefreshWorkspace();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر ترحيل فاتورة المشتريات', 'error');
    }
  };

  const handleCreateReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await erpApiClient.createPurchaseReturn({
        date: retDate,
        supplierId: retSupplierId,
        warehouseId: retWarehouseId,
        purchaseInvoiceId: retInvoiceId || undefined,
        settlementMode: retMode,
        cashboxId: retMode === 'cash_refund' ? retCashboxId || undefined : undefined,
        notes: retNotes,
        lines: retLines.map((l) => ({
          itemId: l.itemId,
          locationId: l.locationId || undefined,
          unitName: l.unitName,
          qty: Number(l.qty) || 0,
          unitCost: Number(l.unitCost) || 0,
          reason: l.reason,
        })),
      });
      onNotify('تم تسجيل وترحيل مرتجع المشتريات وخصم المخزون المملوك بنجاح');
      setRetNotes('');
      await loadAll();
      if (onRefreshWorkspace) await onRefreshWorkspace();
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'تعذر تسجيل مرتجع المشتريات', 'error');
    }
  };

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      {/* Header & Cycle Sub-Tabs */}
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-[var(--erp-brand-soft)] text-[var(--erp-brand-text)] border border-[var(--erp-brand-border)] flex items-center justify-center">
            <ShoppingBag className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-[var(--erp-brand-text)]">دورة المشتريات التجارية والمخزون المملوك</h1>
            <p className="text-xs text-[var(--erp-text-soft)]">
              طلبات الشراء ← أوامر الشراء ← استلام وفحص (GRN) ← فواتير المشتريات وتكاليف الإنزال ← مرتجعات المشتريات
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1 border border-[var(--erp-border-strong)] p-1 bg-[var(--erp-surface-2)]">
          {[
            { id: 'requests' as const, label: `طلبات الشراء (${requests.length})`, icon: ClipboardList },
            { id: 'orders' as const, label: `أوامر الشراء (${orders.length})`, icon: FilePlus2 },
            { id: 'receipts' as const, label: `الاستلام والفحص (${receipts.length})`, icon: PackageCheck },
            { id: 'invoices' as const, label: `فواتير الشراء (${invoices.length})`, icon: Receipt },
            { id: 'returns' as const, label: `مرتجعات الشراء (${returns.length})`, icon: RotateCcw },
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

      {/* 1. PURCHASE REQUESTS */}
      {subTab === 'requests' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {canCreate && (
            <form
              onSubmit={handleCreatePr}
              className="xl:col-span-5 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3"
            >
              <h2 className="text-sm font-bold text-[var(--erp-brand-text)] border-b border-[var(--erp-border)] pb-2">
                إنشاء طلب شراء داخلي (PR)
              </h2>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-bold block">التاريخ</span>
                  <input
                    type="date"
                    value={prDate}
                    onChange={(e) => setPrDate(e.target.value)}
                    required
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 font-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold block">تاريخ الاحتياج</span>
                  <input
                    type="date"
                    value={prNeededDate}
                    onChange={(e) => setPrNeededDate(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 font-num"
                  />
                </label>
                <div className="space-y-1">
                  <span className="font-bold block">المستودع الطالب</span>
                  <AutocompleteSelect
                    size="sm"
                    value={prWarehouseId}
                    onChange={setPrWarehouseId}
                    options={warehouseOptions}
                    placeholder="اختر المستودع..."
                  />
                </div>
                <label className="space-y-1">
                  <span className="font-bold block">القسم / الإدارة</span>
                  <input
                    type="text"
                    value={prDepartment}
                    onChange={(e) => setPrDepartment(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5"
                  />
                </label>
              </div>

              <div className="space-y-2 border-t border-[var(--erp-border)] pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">بنود الطلب</span>
                  <button
                    type="button"
                    onClick={() =>
                      setPrLines((prev) => [
                        ...prev,
                        { itemId: items[0]?.id ?? '', unitName: items[0]?.defaultUnit ?? 'سلة', qty: '1', estimatedPrice: '0', notes: '' },
                      ])
                    }
                    className="text-xs font-bold text-[var(--erp-brand-text)] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> إضافة سطر
                  </button>
                </div>
                {prLines.map((line, idx) => {
                  const unitOpts = getUnitsForItem(line.itemId);
                  return (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-[var(--erp-surface-2)] p-2 border border-[var(--erp-border)]">
                      <div className="col-span-5">
                        <AutocompleteSelect
                          size="sm"
                          value={line.itemId}
                          onChange={(val) => {
                            const itm = items.find((i) => i.id === val);
                            setPrLines((p) =>
                              p.map((row, i) =>
                                i === idx
                                  ? { ...row, itemId: val, unitName: itm?.defaultUnit || row.unitName, estimatedPrice: String(itm?.defaultPrice ?? 0) }
                                  : row
                              )
                            );
                          }}
                          options={itemOptions}
                          placeholder="الصنف..."
                        />
                      </div>
                      <select
                        value={line.unitName}
                        onChange={(e) =>
                          setPrLines((p) => p.map((row, i) => (i === idx ? { ...row, unitName: e.target.value } : row)))
                        }
                        className="col-span-3 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 text-xs"
                      >
                        {unitOpts.map((u) => (
                          <option key={u.value} value={u.value}>
                            {u.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        value={line.qty}
                        onChange={(e) => setPrLines((p) => p.map((row, i) => (i === idx ? { ...row, qty: e.target.value } : row)))}
                        placeholder="الكمية"
                        className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 text-xs font-num"
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={line.estimatedPrice}
                        onChange={(e) =>
                          setPrLines((p) => p.map((row, i) => (i === idx ? { ...row, estimatedPrice: e.target.value } : row)))
                        }
                        placeholder="السعر التقديري"
                        className="col-span-1 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5 text-xs font-num"
                      />
                      <button
                        type="button"
                        disabled={prLines.length <= 1}
                        onClick={() => setPrLines((p) => p.filter((_, i) => i !== idx))}
                        className="col-span-1 text-red-600 disabled:opacity-30 flex justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={prSubmitNow} onChange={(e) => setPrSubmitNow(e.target.checked)} />
                <span>إرسال مباشرة للاعتماد الإداري</span>
              </label>
              <input
                type="text"
                value={prNotes}
                onChange={(e) => setPrNotes(e.target.value)}
                placeholder="ملاحظات طلب الشراء..."
                className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="w-full py-2 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-xs font-bold cursor-pointer"
              >
                حفظ طلب الشراء
              </button>
            </form>
          )}

          <div className={`${canCreate ? 'xl:col-span-7' : 'xl:col-span-12'} bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4`}>
            <h2 className="text-sm font-bold text-[var(--erp-brand-text)] mb-3">سجل طلبات الشراء</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[var(--erp-surface-2)] border-y border-[var(--erp-border-strong)] text-right">
                    <th className="p-2">رقم الطلب</th>
                    <th className="p-2">التاريخ</th>
                    <th className="p-2">القسم</th>
                    <th className="p-2">البنود</th>
                    <th className="p-2">التقدير المالي</th>
                    <th className="p-2">الحالة</th>
                    <th className="p-2">الإجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {requests.map((req) => (
                    <tr key={req.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                      <td className="p-2 font-bold font-num">{req.requestNo}</td>
                      <td className="p-2 font-num">{req.date}</td>
                      <td className="p-2">{req.department}</td>
                      <td className="p-2">{req.lines.map((l) => `${l.itemName} (${formatNum(l.qty)} ${l.unitName})`).join('، ')}</td>
                      <td className="p-2 font-num">
                        {formatNum(req.lines.reduce((s, l) => s + l.qty * l.estimatedPrice, 0))}
                      </td>
                      <td className="p-2 font-bold">{STATUS_LABELS[req.status] || req.status}</td>
                      <td className="p-2 space-x-1 space-x-reverse whitespace-nowrap">
                        {req.status === 'draft' && canCreate && (
                          <button
                            type="button"
                            onClick={() => handleTransitionPr(req.id, 'submitted')}
                            className="px-2 py-1 bg-sky-700 text-white text-[11px] font-bold cursor-pointer"
                          >
                            إرسال
                          </button>
                        )}
                        {req.status === 'submitted' && canApprove && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleTransitionPr(req.id, 'approved')}
                              className="px-2 py-1 bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              اعتماد
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTransitionPr(req.id, 'rejected')}
                              className="px-2 py-1 bg-red-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              رفض
                            </button>
                          </>
                        )}
                        {req.status === 'approved' && canCreate && (
                          <button
                            type="button"
                            onClick={() => convertPrToPo(req)}
                            className="px-2 py-1 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-[11px] font-bold cursor-pointer"
                          >
                            تحويل لأمر شراء
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {requests.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-[var(--erp-text-soft)]">
                        {loading ? 'جاري التحميل...' : 'لا توجد طلبات شراء مسجلة'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2. PURCHASE ORDERS */}
      {subTab === 'orders' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {canCreate && (
            <form
              onSubmit={handleCreatePo}
              className="xl:col-span-5 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3"
            >
              <h2 className="text-sm font-bold text-[var(--erp-brand-text)] border-b border-[var(--erp-border)] pb-2">
                إنشاء أمر شراء (PO) {poRequestId ? '— مرتبط بطلب شراء' : ''}
              </h2>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-bold block">التاريخ</span>
                  <input
                    type="date"
                    value={poDate}
                    onChange={(e) => setPoDate(e.target.value)}
                    required
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 font-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold block">تاريخ التوريد المتوقع</span>
                  <input
                    type="date"
                    value={poExpectedDate}
                    onChange={(e) => setPoExpectedDate(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 font-num"
                  />
                </label>
                <div className="space-y-1">
                  <span className="font-bold block">المورد التجاري</span>
                  <AutocompleteSelect size="sm" value={poSupplierId} onChange={setPoSupplierId} options={supplierOptions} />
                </div>
                <div className="space-y-1">
                  <span className="font-bold block">المستودع المستلم</span>
                  <AutocompleteSelect size="sm" value={poWarehouseId} onChange={setPoWarehouseId} options={warehouseOptions} />
                </div>
                <label className="space-y-1">
                  <span className="font-bold block">العملة</span>
                  <select
                    value={poCurrency}
                    onChange={(e) => {
                      const c = currencies.find((x) => x.code === e.target.value);
                      setPoCurrency(e.target.value);
                      if (c) setPoExchangeRate(String(c.exchangeRate));
                    }}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5"
                  >
                    {currencies.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-bold block">شروط الدفع</span>
                  <input
                    type="text"
                    value={poPaymentTerms}
                    onChange={(e) => setPoPaymentTerms(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5"
                  />
                </label>
              </div>

              <div className="space-y-2 border-t border-[var(--erp-border)] pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">أصناف أمر الشراء</span>
                  <button
                    type="button"
                    onClick={() =>
                      setPoLines((p) => [
                        ...p,
                        { itemId: items[0]?.id ?? '', unitName: items[0]?.defaultUnit ?? 'سلة', qty: '1', unitPrice: '100', discountAmount: '0', taxAmount: '0' },
                      ])
                    }
                    className="text-xs font-bold text-[var(--erp-brand-text)] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> إضافة سطر
                  </button>
                </div>
                {poLines.map((line, idx) => {
                  const unitOpts = getUnitsForItem(line.itemId);
                  return (
                    <div key={idx} className="grid grid-cols-12 gap-1.5 items-center bg-[var(--erp-surface-2)] p-2 border border-[var(--erp-border)]">
                      <div className="col-span-4">
                        <AutocompleteSelect
                          size="sm"
                          value={line.itemId}
                          onChange={(val) => {
                            const itm = items.find((i) => i.id === val);
                            setPoLines((p) =>
                              p.map((r, i) =>
                                i === idx
                                  ? { ...r, itemId: val, unitName: itm?.defaultUnit || r.unitName, unitPrice: String(itm?.defaultPrice ?? 0) }
                                  : r
                              )
                            );
                          }}
                          options={itemOptions}
                        />
                      </div>
                      <select
                        value={line.unitName}
                        onChange={(e) => {
                          const u = unitOpts.find((x) => x.value === e.target.value);
                          setPoLines((p) =>
                            p.map((r, i) =>
                              i === idx
                                ? {
                                    ...r,
                                    unitName: e.target.value,
                                    unitPrice: u?.purchasePrice != null ? String(u.purchasePrice) : r.unitPrice,
                                  }
                                : r
                            )
                          );
                        }}
                        className="col-span-3 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5 text-xs"
                      >
                        {unitOpts.map((u) => (
                          <option key={u.value} value={u.value}>
                            {u.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        value={line.qty}
                        onChange={(e) => setPoLines((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))}
                        placeholder="الكمية"
                        className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5 text-xs font-num"
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={line.unitPrice}
                        onChange={(e) => setPoLines((p) => p.map((r, i) => (i === idx ? { ...r, unitPrice: e.target.value } : r)))}
                        placeholder="السعر"
                        className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5 text-xs font-num"
                      />
                      <button
                        type="button"
                        disabled={poLines.length <= 1}
                        onClick={() => setPoLines((p) => p.filter((_, i) => i !== idx))}
                        className="col-span-1 text-red-600 disabled:opacity-30 flex justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {canApprove && (
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={poApproveNow} onChange={(e) => setPoApproveNow(e.target.checked)} />
                  <span>اعتماد أمر الشراء فوراً</span>
                </label>
              )}
              <input
                type="text"
                value={poNotes}
                onChange={(e) => setPoNotes(e.target.value)}
                placeholder="ملاحظات أمر الشراء..."
                className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="w-full py-2 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-xs font-bold cursor-pointer"
              >
                حفظ أمر الشراء
              </button>
            </form>
          )}

          <div className={`${canCreate ? 'xl:col-span-7' : 'xl:col-span-12'} bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4`}>
            <h2 className="text-sm font-bold text-[var(--erp-brand-text)] mb-3">سجل أوامر الشراء</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[var(--erp-surface-2)] border-y border-[var(--erp-border-strong)] text-right">
                    <th className="p-2">رقم الأمر</th>
                    <th className="p-2">التاريخ</th>
                    <th className="p-2">المورد</th>
                    <th className="p-2">الصافي</th>
                    <th className="p-2">الحالة</th>
                    <th className="p-2">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((po) => (
                    <tr key={po.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                      <td className="p-2 font-bold font-num">{po.orderNo}</td>
                      <td className="p-2 font-num">{po.date}</td>
                      <td className="p-2">{po.supplierName}</td>
                      <td className="p-2 font-num font-bold">{formatNum(po.netTotal)}</td>
                      <td className="p-2 font-bold">{STATUS_LABELS[po.status] || po.status}</td>
                      <td className="p-2 space-x-1 space-x-reverse whitespace-nowrap">
                        {po.status === 'draft' && canApprove && (
                          <button
                            type="button"
                            onClick={() => handleApprovePo(po.id)}
                            className="px-2 py-1 bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                          >
                            اعتماد
                          </button>
                        )}
                        {(po.status === 'approved' || po.status === 'partial_received') && canCreate && (
                          <button
                            type="button"
                            onClick={() => convertPoToGrn(po)}
                            className="px-2 py-1 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-[11px] font-bold cursor-pointer"
                          >
                            استلام بضاعة (GRN)
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {orders.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-[var(--erp-text-soft)]">
                        لا توجد أوامر شراء مسجلة
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. GOODS RECEIPTS & QC */}
      {subTab === 'receipts' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {canCreate && (
            <form
              onSubmit={handleCreateGrn}
              className="xl:col-span-6 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3"
            >
              <h2 className="text-sm font-bold text-[var(--erp-brand-text)] border-b border-[var(--erp-border)] pb-2">
                إذن استلام بضاعة وفحص جودة (GRN) {grnPoId ? '— مرتبط بأمر شراء' : ''}
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="font-bold block">تاريخ الاستلام</span>
                  <input
                    type="date"
                    value={grnDate}
                    onChange={(e) => setGrnDate(e.target.value)}
                    required
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num"
                  />
                </label>
                <div className="space-y-1">
                  <span className="font-bold block">المورد</span>
                  <AutocompleteSelect size="sm" value={grnSupplierId} onChange={setGrnSupplierId} options={supplierOptions} />
                </div>
                <div className="space-y-1">
                  <span className="font-bold block">المستودع</span>
                  <AutocompleteSelect size="sm" value={grnWarehouseId} onChange={setGrnWarehouseId} options={warehouseOptions} />
                </div>
                <label className="space-y-1 col-span-2 sm:col-span-3">
                  <span className="font-bold block">رقم إشعار التوصيل / المرجع الخارجي</span>
                  <input
                    type="text"
                    value={grnDeliveryNo}
                    onChange={(e) => setGrnDeliveryNo(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5"
                  />
                </label>
              </div>

              <div className="space-y-2 border-t border-[var(--erp-border)] pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">سطور الاستلام والفحص (الكمية المستلمة = المقبولة + المرفوضة)</span>
                  <button
                    type="button"
                    onClick={() =>
                      setGrnLines((p) => [
                        ...p,
                        {
                          itemId: items[0]?.id ?? '',
                          locationId: '',
                          unitName: items[0]?.defaultUnit ?? 'سلة',
                          receivedQty: '1',
                          acceptedQty: '1',
                          rejectedQty: '0',
                          unitCost: '100',
                          batchNo: '',
                          expiryDate: '',
                        },
                      ])
                    }
                    className="text-xs font-bold text-[var(--erp-brand-text)] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> إضافة صنف
                  </button>
                </div>
                {grnLines.map((line, idx) => {
                  const unitOpts = getUnitsForItem(line.itemId);
                  const locs = getLocationsForWh(grnWarehouseId);
                  return (
                    <div key={idx} className="bg-[var(--erp-surface-2)] p-2 border border-[var(--erp-border)] space-y-2 text-xs">
                      <div className="grid grid-cols-12 gap-1.5 items-center">
                        <div className="col-span-4">
                          <AutocompleteSelect
                            size="sm"
                            value={line.itemId}
                            onChange={(val) => {
                              const itm = items.find((i) => i.id === val);
                              setGrnLines((p) =>
                                p.map((r, i) => (i === idx ? { ...r, itemId: val, unitName: itm?.defaultUnit || r.unitName } : r))
                              );
                            }}
                            options={itemOptions}
                          />
                        </div>
                        <select
                          value={line.locationId}
                          onChange={(e) => setGrnLines((p) => p.map((r, i) => (i === idx ? { ...r, locationId: e.target.value } : r)))}
                          className="col-span-3 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5"
                        >
                          <option value="">موقع التخزين الافتراضي</option>
                          {locs.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.code} — {l.name}
                            </option>
                          ))}
                        </select>
                        <select
                          value={line.unitName}
                          onChange={(e) => setGrnLines((p) => p.map((r, i) => (i === idx ? { ...r, unitName: e.target.value } : r)))}
                          className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5"
                        >
                          {unitOpts.map((u) => (
                            <option key={u.value} value={u.value}>
                              {u.label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          step="0.01"
                          value={line.unitCost}
                          onChange={(e) => setGrnLines((p) => p.map((r, i) => (i === idx ? { ...r, unitCost: e.target.value } : r)))}
                          placeholder="تكلفة الوحدة"
                          className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5 font-num"
                        />
                        <button
                          type="button"
                          disabled={grnLines.length <= 1}
                          onClick={() => setGrnLines((p) => p.filter((_, i) => i !== idx))}
                          className="col-span-1 text-red-600 disabled:opacity-30 flex justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        <input
                          type="number"
                          step="0.01"
                          value={line.receivedQty}
                          onChange={(e) => setGrnLines((p) => p.map((r, i) => (i === idx ? { ...r, receivedQty: e.target.value } : r)))}
                          placeholder="المستلمة"
                          className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1 font-num"
                        />
                        <input
                          type="number"
                          step="0.01"
                          value={line.acceptedQty}
                          onChange={(e) => setGrnLines((p) => p.map((r, i) => (i === idx ? { ...r, acceptedQty: e.target.value } : r)))}
                          placeholder="المقبولة"
                          className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1 font-num"
                        />
                        <input
                          type="number"
                          step="0.01"
                          value={line.rejectedQty}
                          onChange={(e) => setGrnLines((p) => p.map((r, i) => (i === idx ? { ...r, rejectedQty: e.target.value } : r)))}
                          placeholder="المرفوضة"
                          className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1 font-num"
                        />
                        <input
                          type="text"
                          value={line.batchNo}
                          onChange={(e) => setGrnLines((p) => p.map((r, i) => (i === idx ? { ...r, batchNo: e.target.value } : r)))}
                          placeholder="رقم التشغيلة"
                          className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1 font-num"
                        />
                        <input
                          type="date"
                          value={line.expiryDate}
                          onChange={(e) => setGrnLines((p) => p.map((r, i) => (i === idx ? { ...r, expiryDate: e.target.value } : r)))}
                          title="تاريخ الصلاحية"
                          className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1 font-num"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {canPost && (
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={grnPostNow} onChange={(e) => setGrnPostNow(e.target.checked)} />
                  <span>ترحيل فوري إلى المخزون المملوك ووسيط البضاعة المستلمة (GRNI)</span>
                </label>
              )}
              <button
                type="submit"
                className="w-full py-2 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-xs font-bold cursor-pointer"
              >
                حفظ إذن الاستلام
              </button>
            </form>
          )}

          <div className={`${canCreate ? 'xl:col-span-6' : 'xl:col-span-12'} bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4`}>
            <h2 className="text-sm font-bold text-[var(--erp-brand-text)] mb-3">سجل أذون الاستلام (GRN)</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[var(--erp-surface-2)] border-y border-[var(--erp-border-strong)] text-right">
                    <th className="p-2">رقم الإذن</th>
                    <th className="p-2">التاريخ</th>
                    <th className="p-2">المورد</th>
                    <th className="p-2">تكلفة المقبول</th>
                    <th className="p-2">الحالة</th>
                    <th className="p-2">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {receipts.map((grn) => (
                    <tr key={grn.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                      <td className="p-2 font-bold font-num">{grn.receiptNo}</td>
                      <td className="p-2 font-num">{grn.date}</td>
                      <td className="p-2">{grn.supplierName}</td>
                      <td className="p-2 font-num font-bold">{formatNum(grn.totalAcceptedCost)}</td>
                      <td className="p-2 font-bold">{STATUS_LABELS[grn.status] || grn.status}</td>
                      <td className="p-2 space-x-1 space-x-reverse whitespace-nowrap">
                        {grn.status === 'draft' && canPost && (
                          <button
                            type="button"
                            onClick={() => handlePostGrn(grn.id)}
                            className="px-2 py-1 bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                          >
                            ترحيل
                          </button>
                        )}
                        {grn.status === 'posted' && canCreate && (
                          <button
                            type="button"
                            onClick={() => convertGrnToInvoice(grn)}
                            className="px-2 py-1 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-[11px] font-bold cursor-pointer"
                          >
                            فوترة الاستلام
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {receipts.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-[var(--erp-text-soft)]">
                        لا توجد أذون استلام مسجلة
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. PURCHASE INVOICES + LANDED COST ALLOCATIONS */}
      {subTab === 'invoices' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {canCreate && (
            <form
              onSubmit={handleCreatePi}
              className="xl:col-span-6 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3"
            >
              <h2 className="text-sm font-bold text-[var(--erp-brand-text)] border-b border-[var(--erp-border)] pb-2">
                فاتورة مشتريات تجارية + توزيع مصاريف الإنزال {piGrnId ? '— مرتبطة بإذن استلام' : '(شراء مباشر)'}
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="font-bold block">التاريخ</span>
                  <input
                    type="date"
                    value={piDate}
                    onChange={(e) => setPiDate(e.target.value)}
                    required
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold block">رقم فاتورة المورد</span>
                  <input
                    type="text"
                    value={piVendorInvNo}
                    onChange={(e) => setPiVendorInvNo(e.target.value)}
                    placeholder="مرجع المورد (يمنع التكرار)"
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num"
                  />
                </label>
                <div className="space-y-1">
                  <span className="font-bold block">المورد</span>
                  <AutocompleteSelect size="sm" value={piSupplierId} onChange={setPiSupplierId} options={supplierOptions} />
                </div>
                <div className="space-y-1">
                  <span className="font-bold block">المستودع</span>
                  <AutocompleteSelect size="sm" value={piWarehouseId} onChange={setPiWarehouseId} options={warehouseOptions} />
                </div>
                <label className="space-y-1">
                  <span className="font-bold block">طريقة السداد</span>
                  <select
                    value={piPaymentType}
                    onChange={(e) => setPiPaymentType(e.target.value as 'cash' | 'credit' | 'mixed')}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5"
                  >
                    <option value="credit">آجل (ذمم دائنة)</option>
                    <option value="cash">نقدي</option>
                    <option value="mixed">مدفوع جزئياً</option>
                  </select>
                </label>
                {piPaymentType !== 'credit' && (
                  <label className="space-y-1">
                    <span className="font-bold block">الصندوق</span>
                    <select
                      value={piCashboxId}
                      onChange={(e) => setPiCashboxId(e.target.value)}
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5"
                    >
                      {cashboxes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {piPaymentType === 'mixed' && (
                  <label className="space-y-1">
                    <span className="font-bold block">المبلغ المدفوع</span>
                    <input
                      type="number"
                      step="0.01"
                      value={piPaidAmount}
                      onChange={(e) => setPiPaidAmount(e.target.value)}
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num"
                    />
                  </label>
                )}
              </div>

              {/* Invoice Lines */}
              <div className="space-y-2 border-t border-[var(--erp-border)] pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">بنود الفاتورة</span>
                  <button
                    type="button"
                    onClick={() =>
                      setPiLines((p) => [
                        ...p,
                        {
                          itemId: items[0]?.id ?? '',
                          locationId: '',
                          unitName: items[0]?.defaultUnit ?? 'سلة',
                          qty: '1',
                          unitPrice: '100',
                          discountAmount: '0',
                          taxAmount: '0',
                          allocatedExpense: '0',
                          batchNo: '',
                          expiryDate: '',
                        },
                      ])
                    }
                    className="text-xs font-bold text-[var(--erp-brand-text)] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> إضافة سطر
                  </button>
                </div>
                {piLines.map((line, idx) => {
                  const unitOpts = getUnitsForItem(line.itemId);
                  return (
                    <div key={idx} className="grid grid-cols-12 gap-1.5 items-center bg-[var(--erp-surface-2)] p-2 border border-[var(--erp-border)] text-xs">
                      <div className="col-span-4">
                        <AutocompleteSelect
                          size="sm"
                          value={line.itemId}
                          onChange={(val) => {
                            const itm = items.find((i) => i.id === val);
                            setPiLines((p) =>
                              p.map((r, i) =>
                                i === idx ? { ...r, itemId: val, unitName: itm?.defaultUnit || r.unitName, unitPrice: String(itm?.defaultPrice ?? 0) } : r
                              )
                            );
                          }}
                          options={itemOptions}
                        />
                      </div>
                      <select
                        value={line.unitName}
                        onChange={(e) => setPiLines((p) => p.map((r, i) => (i === idx ? { ...r, unitName: e.target.value } : r)))}
                        className="col-span-3 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5"
                      >
                        {unitOpts.map((u) => (
                          <option key={u.value} value={u.value}>
                            {u.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        value={line.qty}
                        onChange={(e) => setPiLines((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))}
                        placeholder="الكمية"
                        className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5 font-num"
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={line.unitPrice}
                        onChange={(e) => setPiLines((p) => p.map((r, i) => (i === idx ? { ...r, unitPrice: e.target.value } : r)))}
                        placeholder="السعر"
                        className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5 font-num"
                      />
                      <button
                        type="button"
                        disabled={piLines.length <= 1}
                        onClick={() => setPiLines((p) => p.filter((_, i) => i !== idx))}
                        className="col-span-1 text-red-600 disabled:opacity-30 flex justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Landed Cost Allocations */}
              <div className="space-y-2 border-t border-[var(--erp-border)] pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">مصاريف الإنزال والشحن والتخليص (تُرسمل على تكلفة المخزون)</span>
                  <button
                    type="button"
                    onClick={() =>
                      setPiExpenses((p) => [
                        ...p,
                        {
                          expenseType: 'شحن ونقل',
                          description: '',
                          amount: '0',
                          allocationMethod: 'value',
                          capitalizeToInventory: true,
                          cashboxId: cashboxes[0]?.id ?? '',
                        },
                      ])
                    }
                    className="text-xs font-bold text-[var(--erp-brand-text)] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> إضافة مصروف إنزال
                  </button>
                </div>
                {piExpenses.map((ex, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-1.5 items-center bg-[var(--erp-surface-2)] p-2 border border-[var(--erp-border)] text-xs">
                    <input
                      type="text"
                      value={ex.expenseType}
                      onChange={(e) => setPiExpenses((p) => p.map((r, i) => (i === idx ? { ...r, expenseType: e.target.value } : r)))}
                      placeholder="البند (شحن/جمارك/تبريد)"
                      className="col-span-3 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1"
                    />
                    <input
                      type="number"
                      step="0.01"
                      value={ex.amount}
                      onChange={(e) => setPiExpenses((p) => p.map((r, i) => (i === idx ? { ...r, amount: e.target.value } : r)))}
                      placeholder="المبلغ"
                      className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1 font-num"
                    />
                    <select
                      value={ex.allocationMethod}
                      onChange={(e) =>
                        setPiExpenses((p) =>
                          p.map((r, i) => (i === idx ? { ...r, allocationMethod: e.target.value as 'value' | 'qty' | 'weight' | 'manual' } : r))
                        )
                      }
                      className="col-span-3 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1"
                    >
                      <option value="value">توزيع حسب القيمة</option>
                      <option value="qty">توزيع حسب الكمية</option>
                      <option value="weight">توزيع حسب الوزن</option>
                      <option value="manual">يدوي على السطور</option>
                    </select>
                    <select
                      value={ex.cashboxId}
                      onChange={(e) => setPiExpenses((p) => p.map((r, i) => (i === idx ? { ...r, cashboxId: e.target.value } : r)))}
                      className="col-span-3 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1"
                    >
                      <option value="">على ذمة المورد</option>
                      {cashboxes.map((c) => (
                        <option key={c.id} value={c.id}>
                          نقداً: {c.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setPiExpenses((p) => p.filter((_, i) => i !== idx))}
                      className="col-span-1 text-red-600 flex justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="bg-[var(--erp-surface-2)] border border-[var(--erp-border)] p-2.5 flex flex-wrap justify-between text-xs font-num">
                <span>
                  قيمة البضاعة: <strong>{formatNum(piLinesTotal)}</strong>
                </span>
                <span>
                  تكاليف الإنزال المرسملة: <strong>{formatNum(piLandedTotal)}</strong>
                </span>
                <span>
                  صافي الفاتورة: <strong className="text-[var(--erp-brand-text)]">{formatNum(piLinesTotal)}</strong>
                </span>
              </div>

              {canPost && (
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={piPostNow} onChange={(e) => setPiPostNow(e.target.checked)} />
                  <span>ترحيل الفاتورة وتحديث تكلفة المخزون والقيد المحاسبي فوراً</span>
                </label>
              )}
              <button
                type="submit"
                className="w-full py-2 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-xs font-bold cursor-pointer"
              >
                حفظ فاتورة المشتريات
              </button>
            </form>
          )}

          <div className={`${canCreate ? 'xl:col-span-6' : 'xl:col-span-12'} bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4`}>
            <h2 className="text-sm font-bold text-[var(--erp-brand-text)] mb-3">سجل فواتير المشتريات التجارية</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[var(--erp-surface-2)] border-y border-[var(--erp-border-strong)] text-right">
                    <th className="p-2">رقم الفاتورة</th>
                    <th className="p-2">مرجع المورد</th>
                    <th className="p-2">التاريخ</th>
                    <th className="p-2">المورد</th>
                    <th className="p-2">تكاليف الإنزال</th>
                    <th className="p-2">الصافي</th>
                    <th className="p-2">الحالة</th>
                    <th className="p-2">إجراء</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                      <td className="p-2 font-bold font-num">{inv.invoiceNo}</td>
                      <td className="p-2 font-num">{inv.vendorInvoiceNo || '—'}</td>
                      <td className="p-2 font-num">{inv.date}</td>
                      <td className="p-2">{inv.supplierName}</td>
                      <td className="p-2 font-num">{formatNum(inv.landedCostTotal)}</td>
                      <td className="p-2 font-num font-bold">{formatNum(inv.netTotal)}</td>
                      <td className="p-2 font-bold">{inv.isPosted ? 'مرحلة' : 'مسودة'}</td>
                      <td className="p-2 whitespace-nowrap">
                        {!inv.isPosted && canPost && (
                          <button
                            type="button"
                            onClick={() => handlePostPi(inv.id)}
                            className="px-2 py-1 bg-emerald-700 text-white text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3 h-3" /> ترحيل
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {invoices.length === 0 && (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-[var(--erp-text-soft)]">
                        لا توجد فواتير مشتريات مسجلة
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 5. PURCHASE RETURNS */}
      {subTab === 'returns' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {canReturn && (
            <form
              onSubmit={handleCreateReturn}
              className="xl:col-span-5 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3"
            >
              <h2 className="text-sm font-bold text-[var(--erp-brand-text)] border-b border-[var(--erp-border)] pb-2">
                مرتجع مشتريات للمورد
              </h2>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="font-bold block">التاريخ</span>
                  <input
                    type="date"
                    value={retDate}
                    onChange={(e) => setRetDate(e.target.value)}
                    required
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5 font-num"
                  />
                </label>
                <div className="space-y-1">
                  <span className="font-bold block">المورد</span>
                  <AutocompleteSelect size="sm" value={retSupplierId} onChange={setRetSupplierId} options={supplierOptions} />
                </div>
                <div className="space-y-1">
                  <span className="font-bold block">المستودع</span>
                  <AutocompleteSelect size="sm" value={retWarehouseId} onChange={setRetWarehouseId} options={warehouseOptions} />
                </div>
                <label className="space-y-1">
                  <span className="font-bold block">تسوية المرتجع</span>
                  <select
                    value={retMode}
                    onChange={(e) => setRetMode(e.target.value as 'credit_note' | 'cash_refund')}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5"
                  >
                    <option value="credit_note">إشعار دائن (تخفيض حساب المورد)</option>
                    <option value="cash_refund">استرداد نقدي للصندوق</option>
                  </select>
                </label>
                {retMode === 'cash_refund' && (
                  <label className="space-y-1 col-span-2">
                    <span className="font-bold block">الصندوق المستلم</span>
                    <select
                      value={retCashboxId}
                      onChange={(e) => setRetCashboxId(e.target.value)}
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1.5"
                    >
                      {cashboxes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              <div className="space-y-2 border-t border-[var(--erp-border)] pt-2">
                {retLines.map((line, idx) => {
                  const unitOpts = getUnitsForItem(line.itemId);
                  return (
                    <div key={idx} className="grid grid-cols-12 gap-1.5 items-center bg-[var(--erp-surface-2)] p-2 border border-[var(--erp-border)] text-xs">
                      <div className="col-span-4">
                        <AutocompleteSelect
                          size="sm"
                          value={line.itemId}
                          onChange={(val) => {
                            const itm = items.find((i) => i.id === val);
                            setRetLines((p) => p.map((r, i) => (i === idx ? { ...r, itemId: val, unitName: itm?.defaultUnit || r.unitName } : r)));
                          }}
                          options={itemOptions}
                        />
                      </div>
                      <select
                        value={line.unitName}
                        onChange={(e) => setRetLines((p) => p.map((r, i) => (i === idx ? { ...r, unitName: e.target.value } : r)))}
                        className="col-span-3 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5"
                      >
                        {unitOpts.map((u) => (
                          <option key={u.value} value={u.value}>
                            {u.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        value={line.qty}
                        onChange={(e) => setRetLines((p) => p.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)))}
                        placeholder="الكمية"
                        className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5 font-num"
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={line.unitCost}
                        onChange={(e) => setRetLines((p) => p.map((r, i) => (i === idx ? { ...r, unitCost: e.target.value } : r)))}
                        placeholder="التكلفة"
                        className="col-span-2 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1.5 font-num"
                      />
                      <button
                        type="button"
                        disabled={retLines.length <= 1}
                        onClick={() => setRetLines((p) => p.filter((_, i) => i !== idx))}
                        className="col-span-1 text-red-600 disabled:opacity-30 flex justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <button
                type="submit"
                className="w-full py-2 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-xs font-bold cursor-pointer"
              >
                تسجيل وترحيل مرتجع المشتريات
              </button>
            </form>
          )}

          <div className={`${canReturn ? 'xl:col-span-7' : 'xl:col-span-12'} bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4`}>
            <h2 className="text-sm font-bold text-[var(--erp-brand-text)] mb-3">سجل مرتجعات المشتريات</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[var(--erp-surface-2)] border-y border-[var(--erp-border-strong)] text-right">
                    <th className="p-2">رقم المرتجع</th>
                    <th className="p-2">التاريخ</th>
                    <th className="p-2">المورد</th>
                    <th className="p-2">التسوية</th>
                    <th className="p-2">الإجمالي</th>
                    <th className="p-2">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {returns.map((r) => (
                    <tr key={r.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                      <td className="p-2 font-bold font-num">{r.returnNo}</td>
                      <td className="p-2 font-num">{r.date}</td>
                      <td className="p-2">{r.supplierName}</td>
                      <td className="p-2">{r.settlementMode === 'cash_refund' ? 'استرداد نقدي' : 'إشعار دائن'}</td>
                      <td className="p-2 font-num font-bold">{formatNum(r.totalAmount)}</td>
                      <td className="p-2 font-bold">{r.isPosted ? 'مرحل' : 'مسودة'}</td>
                    </tr>
                  ))}
                  {returns.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-[var(--erp-text-soft)]">
                        لا توجد مرتجعات مشتريات مسجلة
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
