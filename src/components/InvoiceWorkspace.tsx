import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Trash2,
  Search,
  ChevronRight,
  ChevronLeft,
  ChevronsRight,
  ChevronsLeft,
  ListFilter,
  FilePlus2,
  Pencil,
  Save,
  CheckCircle2,
  RotateCcw,
  Printer,
  Undo2,
  Copy,
  ShieldCheck,
  X,
  ArrowUpLeft,
} from 'lucide-react';
import {
  BrokerEmployee,
  Cashbox,
  CashSaleLine,
  ChartAccount,
  ConsignmentInvoice,
  CreditCustomer,
  CreditSaleLine,
  Currency,
  CustomerGroup,
  FarmerSupplier,
  InvoiceExpenseConfig,
  InvoiceExpenseKey,
  ProduceItem,
  SupplierGroup,
  SystemSettings,
} from '../types/accounting';
import {
  calculateConfiguredExpenseAmount,
  computeLineFeeAmount,
  getEffectiveCashboxes,
  resolveInvoicePaidBySaleType,
} from '../core/accountingEngine';
import { roundMoney } from '../core/decimalMath';
import { DEFAULT_INVOICE_EXPENSE_CONFIGS } from '../data/erpSeeds';
import { calculateInvoiceTotals, formatDateSlash, formatNum } from '../utils/format';
import { tafqeet } from '../utils/tafqeet';
import { AutocompleteSelect, AutocompleteOption } from './ui/AutocompleteSelect';
import {
  BrowseInvoicesModal,
  DeleteConfirmModal,
  PrintModal,
  QuickAddPartyModal,
} from './InvoiceModals';
import {
  InvoicePrintMode,
  PrintableSalesInvoice,
  PrintableSuppliersReport,
  PrintableVoucher,
} from './PrintableVoucher';
import { useShortcutAction } from '../utils/shortcuts';

interface InvoiceWorkspaceProps {
  invoices: ConsignmentInvoice[];
  currentInvoiceId: string;
  suppliers: FarmerSupplier[];
  customers: CreditCustomer[];
  supplierGroups: SupplierGroup[];
  customerGroups: CustomerGroup[];
  items: string[];
  produceItems?: ProduceItem[];
  units: string[];
  centers: string[];
  reps: string[];
  cashboxes: Cashbox[];
  brokers?: BrokerEmployee[];
  chartAccounts?: ChartAccount[];
  currencies: Currency[];
  settings?: SystemSettings;
  isEditing: boolean;
  operatingMode?: 'consignment_only' | 'hybrid_inventory';
  defaultCommissionRate?: number;
  onSetIsEditing: (editing: boolean) => void;
  onSelectInvoice: (id: string) => void;
  onCreateNewInvoice: () => void;
  onCopyInvoice?: (id: string) => void;
  onSaveInvoice: (invoice: ConsignmentInvoice) => void;
  onReviewInvoice?: (id: string) => void;
  onApproveInvoice?: (id: string) => void;
  onTogglePostInvoice: (id: string) => void;
  onReverseInvoice?: (id: string, reason: string) => void;
  onDeleteInvoice: (id: string) => void;
  onAddSupplier: (s: Omit<FarmerSupplier, 'id'>) => FarmerSupplier;
  onAddCustomer: (c: Omit<CreditCustomer, 'id'>) => CreditCustomer;
}

type SaleKind = 'نقد' | 'اجل';

interface UnifiedSaleRow {
  id: string;
  order: number;
  kind: SaleKind;
  item: string;
  accountId: string;   // repName for 'نقد', customerId for 'اجل'
  accountName: string; // repName for 'نقد', customerName for 'اجل'
  qty: number;
  price: number;
  fees: number;
  currencyCode: string;
  exchangeRate: number;
  date: string;
}

export const InvoiceWorkspace: React.FC<InvoiceWorkspaceProps> = ({
  invoices,
  currentInvoiceId,
  suppliers,
  customers,
  supplierGroups,
  customerGroups,
  items,
  produceItems,
  units,
  centers,
  reps,
  cashboxes,
  brokers = [],
  chartAccounts = [],
  currencies,
  settings,
  isEditing,
  operatingMode = 'consignment_only',
  onSetIsEditing,
  onSelectInvoice,
  onCreateNewInvoice,
  onCopyInvoice,
  onSaveInvoice,
  onReviewInvoice,
  onApproveInvoice,
  onTogglePostInvoice,
  onReverseInvoice,
  onDeleteInvoice,
  onAddSupplier,
  onAddCustomer,
}) => {
  const showFeesCol = settings?.useFeesInSalesInvoice ?? true;
  const showDateCol = settings?.showDateColumnInSalesGrid ?? true;
  const defaultFeeAmount = settings?.defaultFeeAmount ?? 100;
  const feeCalculationMode = settings?.feeCalculationMode ?? 'per_line';

  const effectiveExpenseConfigs = useMemo<InvoiceExpenseConfig[]>(() => {
    const configured = settings?.invoiceExpenseConfigs ?? [];
    return DEFAULT_INVOICE_EXPENSE_CONFIGS.map((def) => {
      const match = configured.find((c) => c.key === def.key);
      return match ? { ...def, ...match } : def;
    });
  }, [settings?.invoiceExpenseConfigs]);

  const effectiveCashboxes = useMemo(
    () =>
      getEffectiveCashboxes(
        cashboxes,
        brokers,
        settings?.showCollectorsInCashboxList,
        chartAccounts
      ),
    [cashboxes, brokers, settings?.showCollectorsInCashboxList, chartAccounts]
  );

  const applyConfiguredExpenses = useCallback(
    (inv: ConsignmentInvoice): ConsignmentInvoice => {
      const hasAuto = effectiveExpenseConfigs.some((c) => c.calcMode !== 'manual');
      if (!hasAuto) return inv;
      const computed = calculateInvoiceTotals(inv, settings?.commissionRounding);
      const nextExpenses = { ...inv.expenses };
      let changed = false;
      for (const cfg of effectiveExpenseConfigs) {
        if (cfg.calcMode !== 'manual') {
          const val = calculateConfiguredExpenseAmount(
            cfg,
            computed.grossTotal,
            computed.totalQty,
            inv.expenses[cfg.key]
          );
          if (nextExpenses[cfg.key] !== val) {
            nextExpenses[cfg.key] = val;
            changed = true;
          }
        }
      }
      return changed ? { ...inv, expenses: nextExpenses } : inv;
    },
    [effectiveExpenseConfigs, settings?.commissionRounding]
  );

  const effectiveCustomers = useMemo<CreditCustomer[]>(() => {
    const supplierMap = new Map(suppliers.map((s) => [s.id, s]));
    const activeCusts = customers.filter((c) => {
      if (c.isDeleted) return false;
      if (c.linkedSupplierId) {
        const linkedSup = supplierMap.get(c.linkedSupplierId);
        if (linkedSup && (!linkedSup.isCustomer || linkedSup.isDeleted)) return false;
      }
      return true;
    });

    const extraSupplierCustomers: CreditCustomer[] = suppliers
      .filter(
        (s) =>
          s.isCustomer &&
          !s.isDeleted &&
          !activeCusts.some((c) => c.linkedSupplierId === s.id || c.id === `cus-sup-${s.id}`)
      )
      .map((s) => ({
        id: `cus-sup-${s.id}`,
        code: s.code,
        name: s.name,
        phone: s.phone,
        openingBalance: 0,
        subjectToFees: Boolean(s.subjectToFees),
        feeAmount: s.feeAmount ?? null,
        linkedSupplierId: s.id,
        companyId: s.companyId,
        branchId: s.branchId,
      }));

    return [...activeCusts, ...extraSupplierCustomers];
  }, [customers, suppliers]);

  const isItemSubjectToFees = useCallback(
    (itemName: string): boolean => {
      if (!produceItems || produceItems.length === 0) return true;
      const found = produceItems.find((p) => !p.isDeleted && p.name === itemName);
      return found ? Boolean(found.subjectToFees) : false;
    },
    [produceItems]
  );

  const getEffectiveLineFee = useCallback(
    (rowKind: SaleKind, itemName: string, customerId: string, qty: number): number => {
      const cus = effectiveCustomers.find((c) => c.id === customerId);
      return computeLineFeeAmount({
        useFeesInSalesInvoice: showFeesCol,
        rowKind,
        qty,
        itemSubjectToFees: isItemSubjectToFees(itemName),
        customerSubjectToFees: Boolean(cus?.subjectToFees),
        customerFeeAmount: cus?.feeAmount ?? null,
        defaultFeeAmount,
        feeCalculationMode,
      });
    },
    [defaultFeeAmount, effectiveCustomers, feeCalculationMode, isItemSubjectToFees, showFeesCol]
  );

  const currentIndex = invoices.findIndex((i) => i.id === currentInvoiceId);
  const activeInvoice = invoices[currentIndex] ?? invoices[0];

  const ensureTrailingBlankRow = useCallback(
    (inv: ConsignmentInvoice, preferredKind?: SaleKind): ConsignmentInvoice => {
      if (inv.isPosted || inv.lifecycleStatus === 'reversed') return inv;

      const combined = [
        ...inv.cashSales.map((r, i) => ({
          id: r.id,
          order: r.order ?? i,
          kind: 'نقد' as SaleKind,
          isBlank: (Number(r.qty) || 0) === 0 && (Number(r.price) || 0) === 0,
        })),
        ...inv.creditSales.map((r, i) => ({
          id: r.id,
          order: r.order ?? 10000 + i,
          kind: 'اجل' as SaleKind,
          isBlank: (Number(r.qty) || 0) === 0 && (Number(r.price) || 0) === 0,
        })),
      ].sort((a, b) => a.order - b.order);

      if (preferredKind) {
        const hasBlankOfKind = combined.some((r) => r.isBlank && r.kind === preferredKind);
        if (hasBlankOfKind) return inv;
      } else {
        const last = combined[combined.length - 1];
        if (last && last.isBlank) return inv;
      }

      const nextOrder = combined.reduce((m, r) => Math.max(m, r.order), -1) + 1;
      const lastKind = combined[combined.length - 1]?.kind;
      // #27: Header `saleType` NEVER dictates or falls back into grid row `kind`.
      const kindToCreate: SaleKind = preferredKind ?? lastKind ?? 'نقد';
      const defaultIt = inv.defaultItem || items[0] || 'بطاط';

      const invCurCode = inv.currencyCode || currencies.find((c) => c.isDefault)?.code || 'YER';
      const invCurRate =
        inv.exchangeRate ??
        currencies.find((c) => c.code === invCurCode)?.exchangeRate ??
        1;

      if (kindToCreate === 'اجل' && effectiveCustomers.length > 0) {
        const defaultCus = effectiveCustomers[0];
        const blankCredit: CreditSaleLine = {
          id: `cr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          item: defaultIt,
          customerId: defaultCus.id,
          customerName: defaultCus.name,
          qty: 0,
          price: 0,
          fees: 0,
          currencyCode: invCurCode,
          exchangeRate: invCurRate,
          date: inv.date,
          order: nextOrder,
        };
        return {
          ...inv,
          creditSales: [...inv.creditSales, blankCredit],
        };
      }

      const blankCash: CashSaleLine = {
        id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        item: defaultIt,
        repName: inv.repName || reps[0] || '',
        qty: 0,
        price: 0,
        currencyCode: invCurCode,
        exchangeRate: invCurRate,
        date: inv.date,
        order: nextOrder,
      };
      return {
        ...inv,
        cashSales: [...inv.cashSales, blankCash],
      };
    },
    [currencies, effectiveCustomers, items, reps]
  );

  const [draft, setDraftState] = useState<ConsignmentInvoice>(() =>
    ensureTrailingBlankRow(activeInvoice)
  );
  const [quickJump, setQuickJump] = useState(String(activeInvoice?.refNo ?? ''));
  const [directPrint, setDirectPrint] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [gridFilter, setGridFilter] = useState<'الكل' | SaleKind>('الكل');
  const [supplierGroupFilter, setSupplierGroupFilter] = useState<string>('all');
  const [customerGroupFilter, setCustomerGroupFilter] = useState<string>('all');

  // Modals & Print Settings
  const [browseOpen, setBrowseOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [printMode, setPrintMode] = useState<InvoicePrintMode>('invoice-photo');
  const [printFromDate, setPrintFromDate] = useState('');
  const [printToDate, setPrintToDate] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [reverseOpen, setReverseOpen] = useState(false);
  const [reverseReason, setReverseReason] = useState('');
  const [quickAddMode, setQuickAddMode] = useState<'supplier' | 'customer' | null>(null);

  // Advanced search bar state
  const [searchRefNo, setSearchRefNo] = useState('');
  const [searchSupplier, setSearchSupplier] = useState('');
  const [searchDate, setSearchDate] = useState('');

  const quickJumpRef = useRef<HTMLInputElement>(null);
  const advancedSearchRef = useRef<HTMLInputElement>(null);
  const pendingFocusQtyRowIdRef = useRef<string | null>(null);
  const rowQtyInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const rowPriceInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const applySaleTypeSettlementRule = useCallback(
    (inv: ConsignmentInvoice): ConsignmentInvoice => {
      if (inv.saleType === 'نقد') {
        const cashPaid = resolveInvoicePaidBySaleType(inv, settings?.commissionRounding);
        if (Math.abs((inv.paid ?? 0) - cashPaid) > 0.005) {
          return { ...inv, paid: cashPaid };
        }
      }
      return inv;
    },
    [settings?.commissionRounding]
  );

  const setDraft = useCallback(
    (updater: React.SetStateAction<ConsignmentInvoice>) => {
      setDraftState((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        const withExpenses = applyConfiguredExpenses(next);
        const withSettlement = applySaleTypeSettlementRule(withExpenses);
        return ensureTrailingBlankRow(withSettlement);
      });
      if (!isEditing) {
        onSetIsEditing(true);
      }
    },
    [applyConfiguredExpenses, applySaleTypeSettlementRule, ensureTrailingBlankRow, isEditing, onSetIsEditing]
  );

  useEffect(() => {
    if (activeInvoice) {
      setDraftState(ensureTrailingBlankRow(activeInvoice));
      setQuickJump(String(activeInvoice.refNo));
      pendingFocusQtyRowIdRef.current = null;
    }
  }, [activeInvoice, ensureTrailingBlankRow]);

  useEffect(() => {
    const targetId = pendingFocusQtyRowIdRef.current;
    if (targetId && rowQtyInputRefs.current[targetId]) {
      rowQtyInputRefs.current[targetId]?.focus();
      pendingFocusQtyRowIdRef.current = null;
    }
  });

  useEffect(() => {
    if (!statusNotice) return;
    const t = setTimeout(() => setStatusNotice(null), 3200);
    return () => clearTimeout(t);
  }, [statusNotice]);

  const workingInvoice =
    activeInvoice.isPosted || activeInvoice.lifecycleStatus === 'reversed' ? activeInvoice : draft;
  const totals = useMemo(
    () => calculateInvoiceTotals(workingInvoice, settings?.commissionRounding),
    [settings?.commissionRounding, workingInvoice]
  );

  const defaultCurrency = currencies.find((c) => c.isDefault) ?? currencies[0];
  const activeCurrency =
    currencies.find((c) => c.code === (workingInvoice.currencyCode || defaultCurrency?.code)) ??
    defaultCurrency;
  const activeExchangeRate = workingInvoice.exchangeRate ?? activeCurrency?.exchangeRate ?? 1;

  const cashboxName =
    effectiveCashboxes.find((c) => c.id === workingInvoice.cashboxId)?.name ?? 'الصندوق';

  // Build unified ordered rows from cashSales + creditSales
  const unifiedRows = useMemo<UnifiedSaleRow[]>(() => {
    const invCurCode = workingInvoice.currencyCode || defaultCurrency?.code || 'YER';
    const invCurRate = workingInvoice.exchangeRate ?? activeCurrency?.exchangeRate ?? 1;

    const cashMapped: UnifiedSaleRow[] = workingInvoice.cashSales.map((r, i) => ({
      id: r.id,
      order: r.order ?? i,
      kind: 'نقد',
      item: r.item,
      accountId: r.repName,
      accountName: r.repName,
      qty: r.qty,
      price: r.price,
      fees: 0,
      currencyCode: r.currencyCode || invCurCode,
      exchangeRate: r.exchangeRate ?? invCurRate,
      date: r.date,
    }));

    const creditMapped: UnifiedSaleRow[] = workingInvoice.creditSales.map((r, i) => ({
      id: r.id,
      order: r.order ?? 10000 + i,
      kind: 'اجل',
      item: r.item,
      accountId: r.customerId,
      accountName: r.customerName,
      qty: r.qty,
      price: r.price,
      fees: r.fees,
      currencyCode: r.currencyCode || invCurCode,
      exchangeRate: r.exchangeRate ?? invCurRate,
      date: r.date,
    }));

    return [...cashMapped, ...creditMapped].sort((a, b) => a.order - b.order);
  }, [
    workingInvoice.cashSales,
    workingInvoice.creditSales,
    workingInvoice.currencyCode,
    workingInvoice.exchangeRate,
    defaultCurrency?.code,
    activeCurrency?.exchangeRate,
  ]);

  const visibleRows = useMemo(() => {
    if (gridFilter === 'الكل') return unifiedRows;
    return unifiedRows.filter((r) => r.kind === gridFilter);
  }, [unifiedRows, gridFilter]);

  const hasAdvancedSearch = Boolean(
    searchRefNo.trim() || searchSupplier.trim() || searchDate.trim()
  );

  const advancedSearchResults = useMemo(() => {
    if (!hasAdvancedSearch) return [];
    const refQ = searchRefNo.trim().toLowerCase();
    const supQ = searchSupplier.trim().toLowerCase();
    const dateQ = searchDate.trim();

    return invoices
      .filter((inv) => {
        if (refQ) {
          const matchesRef =
            String(inv.refNo).toLowerCase().includes(refQ) ||
            String(inv.entryNo).toLowerCase().includes(refQ);
          if (!matchesRef) return false;
        }
        if (supQ) {
          const matchesSup =
            inv.supplierName.toLowerCase().includes(supQ) ||
            inv.accountNo.toLowerCase().includes(supQ);
          if (!matchesSup) return false;
        }
        if (dateQ && inv.date !== dateQ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.refNo - a.refNo);
  }, [hasAdvancedSearch, invoices, searchRefNo, searchSupplier, searchDate]);

  const handleSelectFromSearch = (inv: ConsignmentInvoice) => {
    onSetIsEditing(false);
    onSelectInvoice(inv.id);
    showToast(`تم فتح الفاتورة رقم ${inv.refNo} — ${inv.supplierName}`);
  };

  const handleClearAdvancedSearch = () => {
    setSearchRefNo('');
    setSearchSupplier('');
    setSearchDate('');
  };

  const handleAdvancedSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (advancedSearchResults.length > 0) {
      handleSelectFromSearch(advancedSearchResults[0]);
    } else if (hasAdvancedSearch) {
      showToast('لا توجد فواتير مطابقة لمعايير البحث');
    }
  };

  const showToast = (msg: string) => setStatusNotice(msg);

  const handleJumpByRef = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const num = Number(quickJump.trim());
    if (!num) {
      setBrowseOpen(true);
      return;
    }
    const matches = invoices.filter((inv) => inv.refNo === num || inv.entryNo === num);
    if (matches.length === 1) {
      onSetIsEditing(false);
      onSelectInvoice(matches[0].id);
      showToast(`تم الانتقال إلى الفاتورة رقم ${matches[0].refNo}`);
    } else if (matches.length > 1) {
      setSearchRefNo(String(num));
      showToast(`توجد ${matches.length} فواتير برقم ${num} — اختر الفاتورة من جدول البحث`);
    } else {
      showToast(`لم يتم العثور على فاتورة برقم ${num}`);
    }
  };

  const filteredSuppliers = useMemo(() => {
    if (supplierGroupFilter === 'all') return suppliers;
    return suppliers.filter((s) => s.groupId === supplierGroupFilter || s.id === workingInvoice.supplierId);
  }, [suppliers, supplierGroupFilter, workingInvoice.supplierId]);

  const filteredCustomers = useMemo(() => {
    if (customerGroupFilter === 'all') return effectiveCustomers;
    return effectiveCustomers.filter((c) => c.groupId === customerGroupFilter);
  }, [effectiveCustomers, customerGroupFilter]);

  const activeSupplierGroup = useMemo(() => {
    const sup = suppliers.find((s) => s.id === workingInvoice.supplierId);
    return supplierGroups.find((g) => g.id === sup?.groupId);
  }, [suppliers, supplierGroups, workingInvoice.supplierId]);

  const handleSupplierChange = (supplierId: string) => {
    const sup = suppliers.find((s) => s.id === supplierId);
    if (!sup) return;
    const supGrp = supplierGroups.find((g) => g.id === sup.groupId);
    const hasSupplierRate = sup.commissionRate !== null && sup.commissionRate !== undefined;
    const nextCommissionRate = hasSupplierRate
      ? Number(sup.commissionRate)
      : supGrp
      ? supGrp.defaultCommissionRate
      : undefined;
    setDraft((prev) => ({
      ...prev,
      supplierId: sup.id,
      supplierName: sup.name,
      accountNo: sup.code,
      externalRef: sup.externalRef,
      commissionRate: nextCommissionRate ?? prev.commissionRate,
      manualCommission: hasSupplierRate || supGrp ? null : prev.manualCommission,
    }));
  };

  const handleDefaultItemChange = (item: string) => {
    setDraft((prev) => ({
      ...prev,
      defaultItem: item,
      cashSales: prev.lockItem
        ? prev.cashSales.map((r) => (r.qty === 0 && r.price === 0 ? { ...r, item } : r))
        : prev.cashSales,
      creditSales: prev.lockItem
        ? prev.creditSales.map((r) => (r.qty === 0 && r.price === 0 ? { ...r, item } : r))
        : prev.creditSales,
    }));
  };

  const handleAddBlankRowAndFocus = (preferredKind?: SaleKind) => {
    if (!canModify) return;
    setDraftState((prev) => {
      const updated = ensureTrailingBlankRow(prev, preferredKind);
      const all = [
        ...updated.cashSales.map((r, i) => ({
          id: r.id,
          order: r.order ?? i,
          kind: 'نقد' as SaleKind,
          isBlank: r.qty === 0 && r.price === 0,
        })),
        ...updated.creditSales.map((r, i) => ({
          id: r.id,
          order: r.order ?? 10000 + i,
          kind: 'اجل' as SaleKind,
          isBlank: r.qty === 0 && r.price === 0,
        })),
      ].sort((a, b) => a.order - b.order);
      const target =
        all.find((r) => r.isBlank && (!preferredKind || r.kind === preferredKind)) ??
        all[all.length - 1];
      if (target) {
        pendingFocusQtyRowIdRef.current = target.id;
      }
      return updated;
    });
  };

  const handleSwitchRowKind = (row: UnifiedSaleRow, targetKind: SaleKind) => {
    if (row.kind === targetKind) return;
    if (targetKind === 'اجل') {
      const cus = filteredCustomers[0] ?? effectiveCustomers[0];
      if (!cus) return;
      const computedFee =
        row.qty > 0 || row.price > 0
          ? getEffectiveLineFee('اجل', row.item, cus.id, row.qty)
          : 0;
      const newCredit: CreditSaleLine = {
        id: row.id,
        item: row.item,
        customerId: cus.id,
        customerName: cus.name,
        qty: row.qty,
        price: row.price,
        fees: computedFee,
        currencyCode: row.currencyCode,
        exchangeRate: row.exchangeRate,
        date: row.date,
        order: row.order,
      };
      setDraft((prev) => ({
        ...prev,
        cashSales: prev.cashSales.filter((r) => r.id !== row.id),
        creditSales: [...prev.creditSales, newCredit],
      }));
    } else {
      const rep = draft.repName || reps[0] || '';
      const newCash: CashSaleLine = {
        id: row.id,
        item: row.item,
        repName: rep,
        qty: row.qty,
        price: row.price,
        currencyCode: row.currencyCode,
        exchangeRate: row.exchangeRate,
        date: row.date,
        order: row.order,
      };
      setDraft((prev) => ({
        ...prev,
        creditSales: prev.creditSales.filter((r) => r.id !== row.id),
        cashSales: [...prev.cashSales, newCash],
      }));
    }
  };

  const handleUpdateUnifiedRow = (
    row: UnifiedSaleRow,
    patch: Partial<{
      item: string;
      accountId: string;
      qty: number;
      price: number;
      fees: number;
      currencyCode: string;
      exchangeRate: number;
      date: string;
    }>
  ) => {
    if (row.kind === 'نقد') {
      setDraft((prev) => ({
        ...prev,
        cashSales: prev.cashSales.map((r) =>
          r.id === row.id
            ? {
                ...r,
                item: patch.item ?? r.item,
                repName: patch.accountId ?? r.repName,
                qty: patch.qty ?? r.qty,
                price: patch.price ?? r.price,
                currencyCode: patch.currencyCode ?? r.currencyCode,
                exchangeRate: patch.exchangeRate ?? r.exchangeRate,
                date: patch.date ?? r.date,
              }
            : r
        ),
      }));
    } else {
      let nextCustomerId = row.accountId;
      let nextCustomerName = row.accountName;
      if (patch.accountId) {
        const cus = effectiveCustomers.find((c) => c.id === patch.accountId);
        if (cus) {
          nextCustomerId = cus.id;
          nextCustomerName = cus.name;
        }
      }
      setDraft((prev) => ({
        ...prev,
        creditSales: prev.creditSales.map((r) => {
          if (r.id !== row.id) return r;
          const nextItem = patch.item ?? r.item;
          const nextQty = patch.qty ?? r.qty;
          const nextPrice = patch.price ?? r.price;
          const nextCusObj = effectiveCustomers.find((c) => c.id === nextCustomerId);
          const feesEligible =
            showFeesCol && isItemSubjectToFees(nextItem) && Boolean(nextCusObj?.subjectToFees);

          let nextFees = r.fees;
          if (!feesEligible) {
            nextFees = 0;
          } else if (patch.fees !== undefined) {
            nextFees = Math.max(0, Number(patch.fees) || 0);
          } else if (patch.accountId !== undefined || patch.item !== undefined || patch.qty !== undefined) {
            if (nextQty === 0 && nextPrice === 0 && patch.accountId === undefined) {
              nextFees = 0;
            } else if (
              nextQty > 0 ||
              patch.accountId !== undefined ||
              (patch.item !== undefined && (r.qty > 0 || r.price > 0 || r.fees > 0))
            ) {
              nextFees = getEffectiveLineFee('اجل', nextItem, nextCustomerId, nextQty);
            }
          }

          return {
            ...r,
            item: nextItem,
            customerId: nextCustomerId,
            customerName: nextCustomerName,
            qty: nextQty,
            price: nextPrice,
            fees: nextFees,
            currencyCode: patch.currencyCode ?? r.currencyCode,
            exchangeRate: patch.exchangeRate ?? r.exchangeRate,
            date: patch.date ?? r.date,
          };
        }),
      }));
    }
  };

  const handleRemoveUnifiedRow = (row: UnifiedSaleRow) => {
    if (row.kind === 'نقد') {
      setDraft((prev) => ({
        ...prev,
        cashSales: prev.cashSales.filter((r) => r.id !== row.id),
      }));
    } else {
      setDraft((prev) => ({
        ...prev,
        creditSales: prev.creditSales.filter((r) => r.id !== row.id),
      }));
    }
  };

  const sanitizeDraft = (inv: ConsignmentInvoice): ConsignmentInvoice => ({
    ...inv,
    cashSales: inv.cashSales.filter((r) => r.qty > 0 || r.price > 0),
    creditSales: inv.creditSales.filter((r) => r.qty > 0 || r.price > 0),
  });

  const validateRefNoAllowed = (inv: ConsignmentInvoice): boolean => {
    const conflict = invoices.find(
      (other) =>
        !other.isDeleted &&
        other.id !== inv.id &&
        other.refNo === inv.refNo &&
        other.supplierId !== inv.supplierId
    );
    if (conflict) {
      showToast(
        `رقم المرجع ${inv.refNo} مستخدم مسبقاً للمورد "${conflict.supplierName}" — يُسمح بتكرار رقم الفاتورة لنفس المورد فقط`
      );
      return false;
    }
    return true;
  };

  const handleSave = () => {
    const cleaned = applySaleTypeSettlementRule(applyConfiguredExpenses(sanitizeDraft(draft)));
    if (!validateRefNoAllowed(cleaned)) return;
    setDraftState(ensureTrailingBlankRow(cleaned));
    onSaveInvoice(cleaned);
    onSetIsEditing(false);
    showToast(`تم حفظ الفاتورة رقم ${cleaned.refNo} بنجاح`);
    if (directPrint) {
      setPrintOpen(true);
    }
  };

  const handleCancelEdit = () => {
    setDraftState(ensureTrailingBlankRow(activeInvoice));
    onSetIsEditing(false);
    showToast('تم التراجع عن التعديلات غير المحفوظة');
  };

  const handleStartEdit = () => {
    if (activeInvoice.isPosted) {
      showToast('الفاتورة مرحلة — يرجى الضغط على "إلغاء ترحيل" أولاً للتعديل');
      return;
    }
    handleAddBlankRowAndFocus();
    showToast('التحرير المباشر متاح مباشرة في سطور الشبكة');
  };

  const canModify = !workingInvoice.isPosted && workingInvoice.lifecycleStatus !== 'reversed';
  const printableInvoice = useMemo(
    () => sanitizeDraft(workingInvoice),
    [workingInvoice]
  );
  const printableTotals = useMemo(
    () => calculateInvoiceTotals(printableInvoice, settings?.commissionRounding),
    [printableInvoice, settings?.commissionRounding]
  );

  const handleTogglePostClick = () => {
    if (workingInvoice.lifecycleStatus === 'reversed') {
      showToast('هذه الفاتورة معكوسة بقيد عكسي — يمكنك نسخها لإنشاء فاتورة جديدة');
      return;
    }
    if (isEditing) {
      const cleaned = applySaleTypeSettlementRule(applyConfiguredExpenses(sanitizeDraft(draft)));
      if (!validateRefNoAllowed(cleaned)) return;
      setDraftState(cleaned);
      onSaveInvoice(cleaned);
      onSetIsEditing(false);
    }
    onTogglePostInvoice(workingInvoice.id);
  };

  useShortcutAction({
    new: () => {
      onCreateNewInvoice();
      showToast('تم إنشاء فاتورة مبيعات مورد جديدة');
    },
    search: () => {
      advancedSearchRef.current?.focus();
      advancedSearchRef.current?.select();
    },
    post: handleTogglePostClick,
    focusGrid: handleStartEdit,
    browse: () => setBrowseOpen(true),
    print: () => {
      if (printOpen) {
        window.print();
      } else {
        setPrintOpen(true);
      }
    },
    save: () => {
      if (isEditing && canModify) {
        handleSave();
      } else if (!canModify) {
        showToast('الفاتورة مرحلة — قم بإلغاء الترحيل أولاً');
      } else {
        showToast('لا توجد تعديلات غير محفوظة');
      }
    },
    undo: () => {
      if (isEditing) handleCancelEdit();
    },
    delete: () => {
      if (invoices.length > 1 && !workingInvoice.isPosted) {
        setDeleteOpen(true);
      } else if (workingInvoice.isPosted) {
        showToast('لا يمكن حذف فاتورة مرحلة');
      }
    },
    first: () => {
      if (currentIndex > 0) {
        onSetIsEditing(false);
        onSelectInvoice(invoices[0].id);
      }
    },
    prev: () => {
      if (currentIndex > 0) {
        onSetIsEditing(false);
        onSelectInvoice(invoices[currentIndex - 1].id);
      }
    },
    next: () => {
      if (currentIndex < invoices.length - 1) {
        onSetIsEditing(false);
        onSelectInvoice(invoices[currentIndex + 1].id);
      }
    },
    last: () => {
      if (currentIndex < invoices.length - 1) {
        onSetIsEditing(false);
        onSelectInvoice(invoices[invoices.length - 1].id);
      }
    },
    quickCustomer: () => setQuickAddMode('customer'),
    quickSupplier: () => setQuickAddMode('supplier'),
    switchSubTabNext: () => {
      const order: ('الكل' | SaleKind)[] = ['الكل', 'نقد', 'اجل'];
      setGridFilter((prev) => order[(order.indexOf(prev) + 1) % order.length]);
    },
    switchSubTabPrev: () => {
      const order: ('الكل' | SaleKind)[] = ['الكل', 'نقد', 'اجل'];
      setGridFilter((prev) => order[(order.indexOf(prev) + order.length - 1) % order.length]);
    },
    closeModal: () => {
      if (quickAddMode) {
        setQuickAddMode(null);
      } else if (deleteOpen) {
        setDeleteOpen(false);
      } else if (printOpen) {
        setPrintOpen(false);
      } else if (browseOpen) {
        setBrowseOpen(false);
      } else if (hasAdvancedSearch) {
        handleClearAdvancedSearch();
      }
    },
  });

  return (
    <div className="max-w-[1600px] mx-auto px-3 lg:px-5 py-3">
      {/* Print-only output */}
      <div className="hidden print-only">
        {printMode === 'invoice-photo' ? (
          <PrintableSalesInvoice
            invoice={printableInvoice}
            totals={printableTotals}
            currencySymbol={activeCurrency?.symbol}
            expenseConfigs={effectiveExpenseConfigs}
          />
        ) : printMode === 'sheet-all' ? (
          <PrintableSuppliersReport
            invoices={invoices.filter((inv) => {
              if (printFromDate && inv.date < printFromDate) return false;
              if (printToDate && inv.date > printToDate) return false;
              return true;
            })}
            fromDate={printFromDate || undefined}
            toDate={printToDate || undefined}
            title="فواتير الموردين"
          />
        ) : (
          <PrintableVoucher
            invoice={printableInvoice}
            totals={printableTotals}
            cashboxName={cashboxName}
            currencyName={activeCurrency?.name}
            currencySymbol={activeCurrency?.symbol}
            expenseConfigs={effectiveExpenseConfigs}
          />
        )}
      </div>

      {/* Interactive Desktop Screen */}
      <div className="no-print bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] shadow-sm overflow-hidden">
        {/* Classic Brand Title Header — Read-only Reference No & Entry No (#9) */}
        <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] dark:bg-[var(--erp-header-bg)] dark:text-[var(--erp-text)] px-4 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--erp-brand-border)] dark:border-[var(--erp-header-border)]">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-sm font-bold tracking-wide">فاتورة مبيعات مورد</h1>
            <span className="opacity-50 text-xs">·</span>
            <div
              className="flex items-center gap-1.5 bg-black/15 dark:bg-[var(--erp-surface-2)] px-2.5 py-0.5 border border-white/20 dark:border-[var(--erp-border-strong)] text-xs select-all"
              title="رقم المرجع (للقراءة فقط)"
            >
              <span className="opacity-85 font-semibold">رقم المرجع:</span>
              <span className="font-num font-extrabold">{workingInvoice.refNo}</span>
            </div>
            <div
              className="flex items-center gap-1.5 bg-black/15 dark:bg-[var(--erp-surface-2)] px-2.5 py-0.5 border border-white/20 dark:border-[var(--erp-border-strong)] text-xs select-all"
              title="رقم القيد (للقراءة فقط)"
            >
              <span className="opacity-85 font-semibold">رقم القيد:</span>
              <span className="font-num font-extrabold">{workingInvoice.entryNo}</span>
            </div>
            <span className="opacity-50 text-xs">·</span>
            <span
              className={`text-xs font-semibold ${
                workingInvoice.lifecycleStatus === 'reversed'
                  ? 'text-red-300'
                  : workingInvoice.isPosted
                  ? 'text-emerald-300'
                  : workingInvoice.lifecycleStatus === 'approved'
                  ? 'text-sky-200'
                  : workingInvoice.lifecycleStatus === 'review'
                  ? 'text-indigo-200'
                  : workingInvoice.isPending
                  ? 'text-amber-300'
                  : 'opacity-85'
              }`}
            >
              {workingInvoice.lifecycleStatus === 'reversed'
                ? 'معكوسة بقيد عكسي'
                : workingInvoice.isPosted
                ? 'مرحلة في الحسابات'
                : workingInvoice.lifecycleStatus === 'approved'
                ? 'معتمدة (جاهزة للترحيل)'
                : workingInvoice.lifecycleStatus === 'review'
                ? 'قيد المراجعة'
                : workingInvoice.isPending
                ? 'معلقة'
                : 'مسودة'}
            </span>
            {canModify && (
              <>
                <span className="opacity-50 text-xs">·</span>
                <span className="text-xs font-semibold text-emerald-300">
                  {isEditing ? 'تعديلات غير محفوظة' : 'التحرير المباشر متاح'}
                </span>
              </>
            )}
          </div>

          {statusNotice && (
            <div className="text-xs bg-white/15 px-3 py-0.5 text-emerald-200 font-medium">
              {statusNotice}
            </div>
          )}
        </div>

        {/* Advanced Search Bar for Quick Access to Old Invoices */}
        <div className="bg-[var(--erp-surface-2)] border-b border-[var(--erp-border-strong)] px-3 py-2">
          <form
            onSubmit={handleAdvancedSearchSubmit}
            className="flex flex-wrap items-center gap-2 text-xs"
          >
            <div className="flex items-center gap-1.5 text-[var(--erp-brand-text)] font-bold whitespace-nowrap pl-1">
              <Search className="w-3.5 h-3.5" />
              <span>بحث متقدم:</span>
            </div>

            <div className="flex items-center gap-1.5 min-w-[165px] flex-1 sm:flex-initial">
              <label className="text-[var(--erp-text-muted)] font-semibold whitespace-nowrap">رقم الفاتورة</label>
              <input
                ref={advancedSearchRef}
                type="text"
                value={searchRefNo}
                onChange={(e) => setSearchRefNo(e.target.value)}
                placeholder="مثال: 22785"
                className="w-28 border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1 font-num text-[var(--erp-text)] focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
            </div>

            <div className="flex items-center gap-1.5 min-w-[210px] flex-1">
              <label className="text-[var(--erp-text-muted)] font-semibold whitespace-nowrap">اسم المورد</label>
              <input
                type="text"
                list="invoice-search-suppliers-list"
                value={searchSupplier}
                onChange={(e) => setSearchSupplier(e.target.value)}
                placeholder="اكتب أو اختر اسم المورد..."
                className="w-full min-w-[160px] border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2.5 py-1 text-[var(--erp-text)] focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
              <datalist id="invoice-search-suppliers-list">
                {suppliers.map((s) => (
                  <option key={s.id} value={s.name} />
                ))}
              </datalist>
            </div>

            <div className="flex items-center gap-1.5">
              <label className="text-[var(--erp-text-muted)] font-semibold whitespace-nowrap">تاريخ الفاتورة</label>
              <input
                type="date"
                value={searchDate}
                onChange={(e) => setSearchDate(e.target.value)}
                className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1 font-num text-[var(--erp-text)] focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
            </div>

            <div className="flex items-center gap-1.5 mr-auto">
              {hasAdvancedSearch && (
                <>
                  <span className="text-[11px] font-semibold text-[var(--erp-brand-text)] font-num px-2">
                    النتائج: {advancedSearchResults.length}
                  </span>
                  <button
                    type="submit"
                    disabled={advancedSearchResults.length === 0}
                    className="px-2.5 py-1 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] disabled:opacity-45 text-[var(--erp-brand-fg)] font-semibold cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    فتح أول نتيجة
                  </button>
                  <button
                    type="button"
                    onClick={handleClearAdvancedSearch}
                    className="flex items-center gap-1 px-2 py-1 border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] text-[var(--erp-text)] cursor-pointer whitespace-nowrap"
                  >
                    <X className="w-3 h-3" />
                    مسح
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setBrowseOpen(true)}
                className="flex items-center gap-1 px-2.5 py-1 border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] text-[var(--erp-brand-text)] font-semibold cursor-pointer whitespace-nowrap"
              >
                <ListFilter className="w-3.5 h-3.5" />
                كل الفواتير ({invoices.length})
              </button>
            </div>
          </form>

          {hasAdvancedSearch && (
            <div className="mt-2 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] max-h-48 overflow-auto">
              {advancedSearchResults.length > 0 ? (
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)] sticky top-0">
                    <tr>
                      <th className="border-b border-[var(--erp-border)] px-3 py-1.5 text-right">رقم الفاتورة</th>
                      <th className="border-b border-[var(--erp-border)] px-3 py-1.5 text-right">التاريخ</th>
                      <th className="border-b border-[var(--erp-border)] px-3 py-1.5 text-right">المورد</th>
                      <th className="border-b border-[var(--erp-border)] px-3 py-1.5 text-right">الصنف</th>
                      <th className="border-b border-[var(--erp-border)] px-3 py-1.5 text-center">العدد</th>
                      <th className="border-b border-[var(--erp-border)] px-3 py-1.5 text-left">الإجمالي</th>
                      <th className="border-b border-[var(--erp-border)] px-3 py-1.5 text-left">الصافي</th>
                      <th className="border-b border-[var(--erp-border)] px-3 py-1.5 text-center">الحالة</th>
                      <th className="border-b border-[var(--erp-border)] px-3 py-1.5 text-center">فتح</th>
                    </tr>
                  </thead>
                  <tbody>
                    {advancedSearchResults.map((inv) => {
                      const invTotals = calculateInvoiceTotals(inv);
                      const isCurrent = inv.id === workingInvoice.id;
                      return (
                        <tr
                          key={inv.id}
                          onClick={() => handleSelectFromSearch(inv)}
                          className={`border-b border-[var(--erp-border)] cursor-pointer transition-colors ${
                            isCurrent ? 'bg-[var(--erp-brand-soft)] font-semibold' : 'hover:bg-[var(--erp-row-hover)]'
                          }`}
                        >
                          <td className="px-3 py-1.5 font-num font-bold text-[var(--erp-brand-text)]">{inv.refNo}</td>
                          <td className="px-3 py-1.5 font-num text-[var(--erp-text-muted)]">{formatDateSlash(inv.date)}</td>
                          <td className="px-3 py-1.5 text-[var(--erp-text)]">{inv.supplierName}</td>
                          <td className="px-3 py-1.5 text-[var(--erp-text-muted)]">{inv.defaultItem}</td>
                          <td className="px-3 py-1.5 text-center font-num text-red-700 dark:text-red-400">
                            {formatNum(invTotals.totalQty)}
                          </td>
                          <td className="px-3 py-1.5 text-left font-num">{formatNum(invTotals.grossTotal)}</td>
                          <td className="px-3 py-1.5 text-left font-num font-bold text-[var(--erp-brand-text)]">
                            {formatNum(invTotals.netPayable)}
                          </td>
                          <td className="px-3 py-1.5 text-center">
                            {inv.isPosted ? (
                              <span className="text-emerald-700 dark:text-emerald-400 font-medium">مرحلة</span>
                            ) : inv.isPending ? (
                              <span className="text-red-600 dark:text-red-400 font-medium">معلقة</span>
                            ) : (
                              <span className="text-[var(--erp-text-soft)]">مسودة</span>
                            )}
                          </td>
                          <td className="px-3 py-1.5 text-center">
                            <span className="inline-flex items-center gap-0.5 text-blue-700 dark:text-sky-400 font-semibold">
                              فتح
                              <ArrowUpLeft className="w-3 h-3" />
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <div className="py-4 text-center text-xs text-[var(--erp-text-soft)]">
                  لا توجد فواتير مطابقة لرقم الفاتورة أو اسم المورد أو التاريخ المحدد.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Main 3-Zone Workspace */}
        <div className="flex flex-col xl:flex-row items-stretch bg-[var(--erp-bg)]">
          {/* ZONE 1: Far-Right Vertical Action Toolbar */}
          <aside
            className="xl:w-[104px] shrink-0 bg-[var(--erp-surface-3)] border-b xl:border-b-0 xl:border-l border-[var(--erp-border-strong)] p-2 flex xl:flex-col flex-wrap gap-1.5 justify-start"
            aria-label="أدوات الفاتورة"
          >
            <button
              type="button"
              onClick={() => advancedSearchRef.current?.focus()}
              title="بحث متقدم (F3 أو Ctrl+F)"
              className="flex items-center justify-between gap-1 px-2 py-1.5 text-xs font-medium bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] border border-[var(--erp-border-strong)] text-[var(--erp-text)] cursor-pointer whitespace-nowrap"
            >
              <span className="flex items-center gap-1">
                <Search className="w-3.5 h-3.5 text-[var(--erp-brand-text)]" />
                بحث
              </span>
              <kbd dir="ltr" className="text-[10px] font-num text-[var(--erp-text-soft)]">F3</kbd>
            </button>
            <button
              type="button"
              disabled={currentIndex <= 0}
              onClick={() => {
                onSetIsEditing(false);
                onSelectInvoice(invoices[0].id);
              }}
              title="الفاتورة الأولى (Alt+Home)"
              className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] disabled:opacity-45 border border-[var(--erp-border-strong)] text-[var(--erp-text)] cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              <ChevronsRight className="w-3.5 h-3.5" />
              الأول
            </button>
            <button
              type="button"
              disabled={currentIndex <= 0}
              onClick={() => {
                onSetIsEditing(false);
                onSelectInvoice(invoices[currentIndex - 1].id);
              }}
              title="الفاتورة السابقة (Alt+→)"
              className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] disabled:opacity-45 border border-[var(--erp-border-strong)] text-[var(--erp-text)] cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              <ChevronRight className="w-3.5 h-3.5" />
              السابق
            </button>
            <button
              type="button"
              disabled={currentIndex >= invoices.length - 1}
              onClick={() => {
                onSetIsEditing(false);
                onSelectInvoice(invoices[currentIndex + 1].id);
              }}
              title="الفاتورة التالية (Alt+←)"
              className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] disabled:opacity-45 border border-[var(--erp-border-strong)] text-[var(--erp-text)] cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              التالي
            </button>
            <button
              type="button"
              disabled={currentIndex >= invoices.length - 1}
              onClick={() => {
                onSetIsEditing(false);
                onSelectInvoice(invoices[invoices.length - 1].id);
              }}
              title="الفاتورة الأخيرة (Alt+End)"
              className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] disabled:opacity-45 border border-[var(--erp-border-strong)] text-[var(--erp-text)] cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              <ChevronsLeft className="w-3.5 h-3.5" />
              الأخير
            </button>

            <div className="hidden xl:block border-t border-[var(--erp-border-strong)] my-0.5" />

            <button
              type="button"
              onClick={() => setBrowseOpen(true)}
              title="تصفح كل الفواتير (F7)"
              className="flex items-center justify-between gap-1 px-2 py-1.5 text-xs font-semibold bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] border border-[var(--erp-border-strong)] text-[var(--erp-brand-text)] cursor-pointer whitespace-nowrap"
            >
              <span className="flex items-center gap-1">
                <ListFilter className="w-3.5 h-3.5" />
                تصفح
              </span>
              <kbd dir="ltr" className="text-[10px] font-num text-[var(--erp-text-soft)]">F7</kbd>
            </button>

            <form onSubmit={handleJumpByRef} className="w-24 xl:w-full">
              <input
                ref={quickJumpRef}
                type="text"
                value={quickJump}
                onChange={(e) => setQuickJump(e.target.value)}
                title="أدخل رقم المرجع واضغط Enter للانتقال"
                className="w-full bg-[var(--erp-input-bg)] border border-[var(--erp-border-strong)] px-1.5 py-1 text-xs text-center font-num font-bold text-[var(--erp-brand-text)] focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
            </form>

            <div className="hidden xl:block border-t border-[var(--erp-border-strong)] my-0.5" />

            <button
              type="button"
              onClick={() => {
                onCreateNewInvoice();
                showToast('تم إنشاء فاتورة مبيعات مورد جديدة');
              }}
              title="إنشاء فاتورة جديدة (F2 أو Alt+N)"
              className="flex items-center justify-between gap-1 px-2 py-1.5 text-xs font-medium bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] border border-[var(--erp-border-strong)] text-[var(--erp-text)] cursor-pointer whitespace-nowrap"
            >
              <span className="flex items-center gap-1">
                <FilePlus2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                جديد
              </span>
              <kbd dir="ltr" className="text-[10px] font-num text-[var(--erp-text-soft)]">F2</kbd>
            </button>

            <button
              type="button"
              onClick={handleStartEdit}
              title="تحرير والتركيز على الشبكة (F6)"
              className="flex items-center justify-between gap-1 px-2 py-1.5 text-xs font-medium bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] border border-[var(--erp-border-strong)] text-[var(--erp-text)] cursor-pointer whitespace-nowrap"
            >
              <span className="flex items-center gap-1">
                <Pencil className="w-3.5 h-3.5 text-[var(--erp-brand-text)]" />
                تحرير
              </span>
              <kbd dir="ltr" className="text-[10px] font-num text-[var(--erp-text-soft)]">F6</kbd>
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={!isEditing}
              title="حفظ الفاتورة (F9 أو Ctrl+S)"
              className={`flex items-center justify-between gap-1 px-2 py-1.5 text-xs font-semibold border cursor-pointer disabled:cursor-not-allowed whitespace-nowrap ${
                isEditing
                  ? 'bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] border-[var(--erp-brand)]'
                  : 'bg-[var(--erp-surface)] text-[var(--erp-text-soft)] border-[var(--erp-border)] opacity-60'
              }`}
            >
              <span className="flex items-center gap-1">
                <Save className="w-3.5 h-3.5" />
                حفظ
              </span>
              <kbd dir="ltr" className={`text-[10px] font-num ${isEditing ? 'opacity-80' : 'text-[var(--erp-text-soft)]'}`}>
                F9
              </kbd>
            </button>

            <button
              type="button"
              onClick={handleTogglePostClick}
              disabled={workingInvoice.lifecycleStatus === 'reversed'}
              title="ترحيل / إلغاء ترحيل الفاتورة (F4 أو Ctrl+Enter)"
              className={`flex items-center justify-between gap-1 px-2 py-1.5 text-xs font-medium border cursor-pointer disabled:opacity-45 whitespace-nowrap ${
                workingInvoice.isPosted
                  ? 'bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border-emerald-400 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
              }`}
            >
              {workingInvoice.isPosted ? (
                <span className="flex items-center gap-1">
                  <RotateCcw className="w-3.5 h-3.5" />
                  فك ترحيل
                </span>
              ) : (
                <span className="flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  ترحيل
                </span>
              )}
              <kbd dir="ltr" className="text-[10px] font-num opacity-70">F4</kbd>
            </button>

            {onReviewInvoice && !workingInvoice.isPosted && (workingInvoice.lifecycleStatus ?? 'draft') === 'draft' && (
              <button
                type="button"
                onClick={() => onReviewInvoice(workingInvoice.id)}
                title="إرسال الفاتورة للمراجعة قبل الاعتماد"
                className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-400 dark:border-indigo-700 text-indigo-900 dark:text-indigo-200 cursor-pointer whitespace-nowrap"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                مراجعة
              </button>
            )}

            {onApproveInvoice && !workingInvoice.isPosted && workingInvoice.lifecycleStatus !== 'approved' && workingInvoice.lifecycleStatus !== 'reversed' && (
              <button
                type="button"
                onClick={() => onApproveInvoice(workingInvoice.id)}
                title="اعتماد الفاتورة قبل الترحيل (Maker-Checker)"
                className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium bg-blue-50 dark:bg-sky-950/40 hover:bg-blue-100 dark:hover:bg-sky-900/50 border border-blue-400 dark:border-sky-700 text-blue-900 dark:text-sky-200 cursor-pointer whitespace-nowrap"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                اعتماد
              </button>
            )}

            {onReverseInvoice && workingInvoice.isPosted && workingInvoice.lifecycleStatus !== 'reversed' && (
              <button
                type="button"
                onClick={() => setReverseOpen(true)}
                title="عكس ترحيل الفاتورة بقيد عكسي"
                className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-900/50 border border-red-400 dark:border-red-700 text-red-900 dark:text-red-200 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                قيد عكسي
              </button>
            )}

            {onCopyInvoice && (
              <button
                type="button"
                onClick={() => onCopyInvoice(workingInvoice.id)}
                title="نسخ الفاتورة إلى مسودة جديدة"
                className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] border border-[var(--erp-border-strong)] text-[var(--erp-text)] cursor-pointer whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5 text-[var(--erp-brand-text)]" />
                نسخ
              </button>
            )}

            <button
              type="button"
              onClick={() => setDeleteOpen(true)}
              disabled={invoices.length <= 1 || workingInvoice.isPosted}
              title="حذف الفاتورة (Shift+Delete أو Alt+Delete)"
              className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium bg-[var(--erp-surface)] hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-700 dark:hover:text-red-300 disabled:opacity-45 border border-[var(--erp-border-strong)] text-[var(--erp-text)] cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
              حذف
            </button>

            <button
              type="button"
              onClick={() => setPrintOpen(true)}
              title="طباعة الفاتورة (F8 أو Ctrl+P)"
              className="flex items-center justify-between gap-1 px-2 py-1.5 text-xs font-medium bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] border border-[var(--erp-border-strong)] text-[var(--erp-text)] cursor-pointer whitespace-nowrap"
            >
              <span className="flex items-center gap-1">
                <Printer className="w-3.5 h-3.5 text-[var(--erp-brand-text)]" />
                طباعة
              </span>
              <kbd dir="ltr" className="text-[10px] font-num text-[var(--erp-text-soft)]">F8</kbd>
            </button>

            <button
              type="button"
              onClick={handleCancelEdit}
              disabled={!isEditing}
              title="تراجع عن التعديلات (Alt+Z)"
              className="flex items-center justify-between gap-1 px-2 py-1.5 text-xs font-medium bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] disabled:opacity-45 border border-[var(--erp-border-strong)] text-[var(--erp-text)] cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              <span className="flex items-center gap-1">
                <Undo2 className="w-3.5 h-3.5" />
                تراجع
              </span>
              <kbd dir="ltr" className="text-[10px] font-num text-[var(--erp-text-soft)]">Alt+Z</kbd>
            </button>

            <label className="flex items-center justify-center gap-1.5 pt-1 text-[11px] font-medium text-[var(--erp-text-muted)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={directPrint}
                onChange={(e) => setDirectPrint(e.target.checked)}
                className="accent-[var(--erp-brand)]"
              />
              طباعة مباشرة
            </label>
          </aside>

          {/* ZONE 2: Right-Center Invoice Master & Settlement Summary */}
          <section className="xl:w-[445px] shrink-0 bg-[var(--erp-surface-2)] border-b xl:border-b-0 xl:border-l border-[var(--erp-border-strong)] p-2.5 flex flex-col gap-2.5">
            {/* Metadata Box (Ref/Entry moved read-only to Title Bar per #9) */}
            <div className="bg-[var(--erp-surface)] border border-[var(--erp-brand-border)]/45 p-2.5 space-y-2 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div className="flex items-center gap-1.5">
                  <label className="w-12 shrink-0 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-center py-1 font-semibold">
                    التاريخ
                  </label>
                  <input
                    type="date"
                    readOnly={!canModify}
                    value={workingInvoice.date}
                    onChange={(e) => setDraft((p) => ({ ...p, date: e.target.value }))}
                    className="w-full border border-[var(--erp-border-strong)] px-1.5 py-1 text-center font-num text-[var(--erp-text)] bg-[var(--erp-input-bg)] focus:outline-none focus:border-[var(--erp-brand-border)]"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <label className="w-12 shrink-0 font-semibold text-[var(--erp-text-muted)] text-center">المركز</label>
                  <AutocompleteSelect
                    size="xs"
                    disabled={!canModify}
                    value={workingInvoice.center}
                    onChange={(val) => setDraft((p) => ({ ...p, center: val }))}
                    options={centers.map((c) => ({ value: c, label: c }))}
                    searchPlaceholder="ابحث عن المركز..."
                    minDropdownWidth={180}
                  />
                </div>
              </div>

              <div className="grid grid-cols-12 gap-1.5 items-center">
                <div className="col-span-5 flex items-center gap-1.5">
                  <label className="w-12 shrink-0 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-center py-1 font-semibold">
                    النوع
                  </label>
                  <AutocompleteSelect
                    size="xs"
                    disabled={!canModify}
                    value={workingInvoice.saleType}
                    onChange={(val) => {
                      const nextSaleType = val as 'اجل' | 'نقد' | 'مختلط';
                      setDraft((p) => ({
                        ...p,
                        saleType: nextSaleType,
                        // Reset paid to 0 when switching from نقد -> اجل/مختلط so unpaid balance carries to supplier
                        paid: nextSaleType === 'نقد' ? p.paid : p.saleType === 'نقد' ? 0 : p.paid,
                      }));
                    }}
                    options={[
                      { value: 'اجل', label: 'اجل' },
                      { value: 'نقد', label: 'نقد' },
                      { value: 'مختلط', label: 'مختلط' },
                    ]}
                    minDropdownWidth={130}
                  />
                </div>
                <div className="col-span-4 flex items-center gap-1">
                  <span className="bg-[var(--erp-surface-3)] text-[var(--erp-text)] px-1.5 py-1 font-semibold shrink-0">الرقم</span>
                  <input
                    type="text"
                    readOnly={!canModify}
                    value={workingInvoice.accountNo}
                    onChange={(e) => setDraft((p) => ({ ...p, accountNo: e.target.value }))}
                    className="w-full border border-[var(--erp-border-strong)] px-1.5 py-1 text-center font-num bg-[var(--erp-surface-2)] text-[var(--erp-text)]"
                  />
                </div>
                <div className="col-span-3 text-left font-num text-[11px] text-[var(--erp-text-soft)] truncate" title={workingInvoice.externalRef}>
                  {workingInvoice.externalRef}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <label className="w-12 shrink-0 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-center py-1 font-semibold">
                  م.مورد
                </label>
                <div className="flex-1 min-w-0">
                  <AutocompleteSelect
                    size="xs"
                    disabled={!canModify}
                    value={supplierGroupFilter}
                    onChange={(nextGrp) => {
                      setSupplierGroupFilter(nextGrp);
                      if (nextGrp !== 'all') {
                        const firstInGroup = suppliers.find((s) => s.groupId === nextGrp);
                        if (firstInGroup) handleSupplierChange(firstInGroup.id);
                      }
                    }}
                    title="تصفية الموردين حسب مجموعة الموردين"
                    options={[
                      { value: 'all', label: 'كل مجموعات الموردين' },
                      ...supplierGroups
                        .filter((g) => g.isActive || g.id === activeSupplierGroup?.id)
                        .map((g) => ({
                          value: g.id,
                          label: `${g.name} (عمولة ${g.defaultCommissionRate}%)`,
                          keywords: g.code,
                        })),
                    ]}
                    searchPlaceholder="ابحث عن مجموعة..."
                  />
                </div>
                {activeSupplierGroup && (
                  <span className="text-[11px] text-[var(--erp-text-soft)] whitespace-nowrap">
                    {activeSupplierGroup.code}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <label className="w-12 shrink-0 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-center py-1 font-semibold">
                  المورد
                </label>
                <div className="flex-1 min-w-0">
                  <AutocompleteSelect
                    size="xs"
                    disabled={!canModify}
                    value={workingInvoice.supplierId}
                    onChange={handleSupplierChange}
                    options={filteredSuppliers.map((s) => ({
                      value: s.id,
                      label: s.name,
                      sublabel:
                        s.commissionRate !== null && s.commissionRate !== undefined
                          ? `كود ${s.code} · عمولة ${s.commissionRate}%`
                          : `كود ${s.code}`,
                      keywords: `${s.code} ${s.externalRef} ${s.phone}`,
                    }))}
                    searchPlaceholder="ابحث باسم المورد أو رقمه..."
                    buttonClassName="font-semibold"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setQuickAddMode('supplier')}
                  title="إضافة مورد جديد سريع (Alt+M)"
                  className="px-2 py-1 bg-[var(--erp-surface-3)] hover:bg-[var(--erp-brand-soft)] border border-[var(--erp-border-strong)] text-[var(--erp-brand-text)] font-bold cursor-pointer"
                >
                  +
                </button>
              </div>

              <div className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-8 flex items-center gap-1.5">
                  <label className="w-12 shrink-0 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-center py-1 font-semibold">
                    المندوب
                  </label>
                  <div className="flex-1 min-w-0">
                    <AutocompleteSelect
                      size="xs"
                      disabled={!canModify}
                      value={workingInvoice.repName}
                      onChange={(val) => setDraft((p) => ({ ...p, repName: val }))}
                      options={reps.map((r) => ({ value: r, label: r }))}
                      searchPlaceholder="ابحث عن المندوب/الدلال..."
                    />
                  </div>
                </div>
                <label className="col-span-4 flex items-center justify-end gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    disabled={!canModify}
                    checked={workingInvoice.isPending}
                    onChange={(e) => setDraft((p) => ({ ...p, isPending: e.target.checked }))}
                    className="accent-red-600"
                  />
                  <span className={`font-semibold ${workingInvoice.isPending ? 'text-red-600 dark:text-red-400' : 'text-[var(--erp-text-muted)]'}`}>
                    معلقة
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-8 flex items-center gap-1.5">
                  <label className="w-12 shrink-0 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-center py-1 font-semibold">
                    الصنف
                  </label>
                  <div className="flex-1 min-w-0">
                    <AutocompleteSelect
                      size="xs"
                      disabled={!canModify}
                      value={workingInvoice.defaultItem}
                      onChange={handleDefaultItemChange}
                      options={items.map((item) => ({ value: item, label: item }))}
                      searchPlaceholder="ابحث عن الصنف..."
                    />
                  </div>
                </div>
                <label className="col-span-4 flex items-center justify-end gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    disabled={!canModify}
                    checked={workingInvoice.lockItem}
                    onChange={(e) => setDraft((p) => ({ ...p, lockItem: e.target.checked }))}
                    className="accent-[var(--erp-brand)]"
                  />
                  <span className="text-[var(--erp-text-muted)] font-medium whitespace-nowrap">تثبيت الصنف</span>
                </label>
              </div>

              <div className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-5 flex items-center gap-1.5">
                  <label className="w-12 shrink-0 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-center py-1 font-semibold">
                    الوحدة
                  </label>
                  <div className="flex-1 min-w-0">
                    <AutocompleteSelect
                      size="xs"
                      disabled={!canModify}
                      value={workingInvoice.unit}
                      onChange={(val) => setDraft((p) => ({ ...p, unit: val }))}
                      options={units.map((u) => ({ value: u, label: u }))}
                      minDropdownWidth={140}
                    />
                  </div>
                </div>
                <div className="col-span-7 flex items-center justify-end gap-1.5">
                  <span className="text-[var(--erp-text-muted)] font-semibold whitespace-nowrap">نسبة العمولة%</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    readOnly={!canModify}
                    value={workingInvoice.commissionRate}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        commissionRate: Number(e.target.value) || 0,
                        manualCommission: null,
                      }))
                    }
                    className="w-12 border border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-1 py-1 text-center font-num font-bold text-amber-950 dark:text-amber-200 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!canModify}
                    onClick={() =>
                      setDraft((p) => ({
                        ...p,
                        applyCommission: !p.applyCommission,
                        manualCommission: null,
                      }))
                    }
                    title={
                      workingInvoice.applyCommission
                        ? 'العمولة مطبقة على الصافي — انقر لإلغائها'
                        : 'انقر لاعتماد العمولة المحسوبة في الصافي'
                    }
                    className={`px-1.5 py-1 font-num font-bold border transition-colors ${
                      workingInvoice.applyCommission
                        ? 'bg-blue-600 text-white border-blue-700'
                        : 'bg-blue-50 dark:bg-sky-950/40 text-blue-700 dark:text-sky-300 border-blue-200 dark:border-sky-800 hover:bg-blue-100 dark:hover:bg-sky-900/50'
                    } ${canModify ? 'cursor-pointer' : 'cursor-default'}`}
                  >
                    {formatNum(totals.suggestedCommission)}
                  </button>
                </div>
              </div>

              {/* Row 7: العملة وسعر الصرف */}
              <div className="grid grid-cols-12 gap-2 items-center pt-0.5">
                <div className="col-span-7 flex items-center gap-1.5">
                  <label className="w-12 shrink-0 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-center py-1 font-semibold">
                    العملة
                  </label>
                  <div className="flex-1 min-w-0">
                    <AutocompleteSelect
                      size="xs"
                      disabled={!canModify}
                      value={activeCurrency?.code ?? 'YER'}
                      onChange={(val) => {
                        const chosen = currencies.find((c) => c.code === val);
                        if (chosen) {
                          setDraft((p) => {
                            const prevCode = p.currencyCode || defaultCurrency?.code || 'YER';
                            return {
                              ...p,
                              currencyCode: chosen.code,
                              exchangeRate: chosen.exchangeRate,
                              cashSales: p.cashSales.map((r) =>
                                !r.currencyCode || r.currencyCode === prevCode || (r.qty === 0 && r.price === 0)
                                  ? { ...r, currencyCode: chosen.code, exchangeRate: chosen.exchangeRate }
                                  : r
                              ),
                              creditSales: p.creditSales.map((r) =>
                                !r.currencyCode || r.currencyCode === prevCode || (r.qty === 0 && r.price === 0)
                                  ? { ...r, currencyCode: chosen.code, exchangeRate: chosen.exchangeRate }
                                  : r
                              ),
                            };
                          });
                        }
                      }}
                      options={currencies
                        .filter((c) => c.isActive || c.code === activeCurrency?.code)
                        .map((c) => ({
                          value: c.code,
                          label: `${c.name} (${c.symbol})`,
                          keywords: c.code,
                        }))}
                      buttonClassName="font-semibold"
                    />
                  </div>
                </div>
                <div className="col-span-5 flex items-center gap-1.5">
                  <span className="text-[var(--erp-text-muted)] font-semibold whitespace-nowrap">سعر الصرف</span>
                  <input
                    type="number"
                    min={0.0001}
                    step="any"
                    readOnly={!canModify || activeCurrency?.isDefault}
                    value={activeExchangeRate}
                    onChange={(e) => {
                      const nextRate = Math.max(0.0001, Number(e.target.value) || 1);
                      setDraft((p) => {
                        const curCode = p.currencyCode || defaultCurrency?.code || 'YER';
                        return {
                          ...p,
                          exchangeRate: nextRate,
                          cashSales: p.cashSales.map((r) =>
                            (!r.currencyCode || r.currencyCode === curCode)
                              ? { ...r, exchangeRate: nextRate }
                              : r
                          ),
                          creditSales: p.creditSales.map((r) =>
                            (!r.currencyCode || r.currencyCode === curCode)
                              ? { ...r, exchangeRate: nextRate }
                              : r
                          ),
                        };
                      });
                    }}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-1.5 py-1 text-center font-num font-bold text-[var(--erp-brand-text)] read-only:bg-[var(--erp-surface-2)]"
                  />
                </div>
              </div>

              {operatingMode === 'hybrid_inventory' && (
                <div className="flex items-center gap-1.5 pt-0.5 border-t border-[var(--erp-border)]">
                  <label className="w-16 shrink-0 bg-emerald-800 text-white text-center py-1 font-semibold">
                    المخزون
                  </label>
                  <div className="flex-1 min-w-0">
                    <AutocompleteSelect
                      size="xs"
                      disabled={!canModify}
                      value={workingInvoice.inventoryMode ?? 'consignment'}
                      onChange={(val) =>
                        setDraft((p) => ({
                          ...p,
                          inventoryMode: val as 'consignment' | 'owned',
                        }))
                      }
                      options={[
                        { value: 'consignment', label: 'أمانات مزارعين (تسويق بالعمولة)' },
                        { value: 'owned', label: 'مبيعات مخزون مملوك (أصل وكالة)' },
                      ]}
                      buttonClassName="font-semibold"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Financial Settlement Grid */}
            <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-2 space-y-2 text-xs">
              <div className="grid grid-cols-3 gap-1.5">
                <div className="border border-[var(--erp-border-strong)]">
                  <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-center py-1 font-semibold">الإجمالي</div>
                  <div className="py-1.5 text-center font-num font-bold text-[var(--erp-text)] bg-[var(--erp-surface-2)]">
                    {formatNum(totals.grossTotal)}
                  </div>
                </div>
                <div className="border border-[var(--erp-border-strong)]">
                  <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-center py-1 font-semibold">عمولة</div>
                  <input
                    type="number"
                    min={0}
                    readOnly={!canModify}
                    value={totals.appliedCommission}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        applyCommission: true,
                        manualCommission: Number(e.target.value) || 0,
                      }))
                    }
                    className="w-full py-1.5 text-center font-num font-bold text-[var(--erp-text)] bg-[var(--erp-input-bg)] focus:outline-none focus:bg-[var(--erp-brand-soft)]"
                  />
                </div>
                <div className="border border-[var(--erp-border-strong)]">
                  <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-center py-1 font-semibold">الصافي</div>
                  <div className="py-1.5 text-center font-num font-bold text-[var(--erp-brand-text)] bg-[var(--erp-surface-2)]">
                    {formatNum(totals.netPayable)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-5 gap-1">
                {effectiveExpenseConfigs.map((cfg) => {
                  const isAuto = cfg.calcMode !== 'manual';
                  const modeHint =
                    cfg.calcMode === 'percent_of_invoice'
                      ? `${cfg.name} — محسوب تلقائياً (${cfg.value}% من الفاتورة)`
                      : cfg.calcMode === 'per_unit'
                      ? `${cfg.name} — محسوب تلقائياً (${cfg.value} لكل وحدة)`
                      : cfg.calcMode === 'tiered'
                      ? `${cfg.name} — محسوب تلقائياً حسب الشرائح`
                      : `${cfg.name} — إدخال يدوي`;
                  return (
                    <div key={cfg.key} className="border border-[var(--erp-border-strong)]" title={modeHint}>
                      <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-center py-0.5 px-0.5 text-[11px] font-semibold truncate">
                        {cfg.name || cfg.defaultLabel}
                      </div>
                      <input
                        type="number"
                        min={0}
                        readOnly={!canModify || isAuto}
                        value={workingInvoice.expenses[cfg.key as InvoiceExpenseKey]}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            expenses: {
                              ...p.expenses,
                              [cfg.key]: Number(e.target.value) || 0,
                            },
                          }))
                        }
                        className={`w-full py-1 text-center font-num font-semibold text-[var(--erp-text)] focus:outline-none ${
                          isAuto
                            ? 'bg-[var(--erp-surface-2)] text-[var(--erp-brand-text)]'
                            : 'bg-[var(--erp-input-bg)] focus:bg-[var(--erp-brand-soft)]'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <div
                  className="border border-[var(--erp-border-strong)]"
                  title="إجمالي الخصميات (العمولة + اكياس + عامل + بوابة + نقد + حراسة) — غير قابل للتحرير"
                >
                  <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-center py-1 font-semibold">الخصميات</div>
                  <div className="py-1.5 text-center font-num font-bold text-[var(--erp-text)] bg-[var(--erp-surface-2)]">
                    {formatNum(totals.appliedCommission + totals.totalExpenses)}
                  </div>
                </div>
                <div
                  className="border border-[var(--erp-border-strong)]"
                  title={
                    workingInvoice.saleType === 'نقد'
                      ? 'فاتورة مورد نقدية — يتم احتساب المسلم تلقائياً بكامل الصافي ليكون الباقي صفر'
                      : 'مسلم للمورد — المتبقي غير المدفوع يُرحل إلى حساب المورد'
                  }
                >
                  <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-center py-1 font-semibold">
                    {workingInvoice.saleType === 'نقد' ? 'مسلم (نقدي كامل)' : 'مسلم'}
                  </div>
                  <input
                    type="number"
                    min={0}
                    readOnly={!canModify || workingInvoice.saleType === 'نقد'}
                    value={workingInvoice.paid}
                    onChange={(e) => setDraft((p) => ({ ...p, paid: Number(e.target.value) || 0 }))}
                    className={`w-full py-1.5 text-center font-num font-bold text-[var(--erp-text)] focus:outline-none ${
                      workingInvoice.saleType === 'نقد'
                        ? 'bg-[var(--erp-surface-2)] text-emerald-700 dark:text-emerald-400 cursor-not-allowed'
                        : 'bg-[var(--erp-input-bg)] focus:bg-[var(--erp-brand-soft)]'
                    }`}
                  />
                </div>
                <div className="border border-[var(--erp-border-strong)]">
                  <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-center py-1 font-semibold">الباقي</div>
                  <div className="py-1.5 text-center font-num font-bold text-[var(--erp-brand-text)] bg-[var(--erp-surface-2)]">
                    {formatNum(totals.remainingBalance)}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 pt-1">
                <div className="flex items-center gap-1.5">
                  <label className="w-16 shrink-0 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-center py-1 font-semibold">
                    السائق
                  </label>
                  <input
                    type="text"
                    readOnly={!canModify}
                    value={workingInvoice.driver}
                    onChange={(e) => setDraft((p) => ({ ...p, driver: e.target.value }))}
                    placeholder="اسم السائق أو رقم اللوحة"
                    className="flex-1 border border-[var(--erp-border-strong)] px-2 py-1 bg-[var(--erp-input-bg)] text-[var(--erp-text)] focus:outline-none focus:border-[var(--erp-brand-border)] read-only:bg-[var(--erp-surface-2)]"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <label className="w-16 shrink-0 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-center py-1 font-semibold">
                    ملاحظات
                  </label>
                  <input
                    type="text"
                    readOnly={!canModify}
                    value={workingInvoice.notes}
                    onChange={(e) => setDraft((p) => ({ ...p, notes: e.target.value }))}
                    placeholder="ملاحظات الشحنة أو التسوية"
                    className="flex-1 border border-[var(--erp-border-strong)] px-2 py-1 bg-[var(--erp-input-bg)] text-[var(--erp-text)] focus:outline-none focus:border-[var(--erp-brand-border)] read-only:bg-[var(--erp-surface-2)]"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <label className="w-16 shrink-0 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] text-center py-1 font-semibold">
                    الصندوق
                  </label>
                  <div className="flex-1 min-w-0">
                    <AutocompleteSelect
                      size="xs"
                      disabled={!canModify}
                      value={workingInvoice.cashboxId}
                      onChange={(val) => setDraft((p) => ({ ...p, cashboxId: val }))}
                      options={effectiveCashboxes.map((cb) => ({
                        value: cb.id,
                        label: cb.name,
                        sublabel: cb.id.startsWith('collector:') ? 'متحصل / دلال' : `عملة ${cb.currencyCode}`,
                      }))}
                      searchPlaceholder="ابحث عن الصندوق أو المتحصل..."
                    />
                  </div>
                  <div
                    className="w-16 border border-red-400 dark:border-red-700 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 py-1 text-center font-num font-bold"
                    title="إجمالي العدد الكلي (نقدي + آجل)"
                  >
                    {formatNum(totals.totalQty)}
                  </div>
                </div>
                {!activeCurrency?.isDefault && activeExchangeRate !== 1 && (
                  <div className="flex items-center justify-between bg-[var(--erp-brand-soft)] border border-[var(--erp-brand-border)] px-2.5 py-1 text-[11px] text-[var(--erp-brand-text)]">
                    <span>المعادل بالعملة الافتراضية ({defaultCurrency?.name}):</span>
                    <span className="font-num font-bold">
                      {formatNum(totals.netPayable * activeExchangeRate)} {defaultCurrency?.symbol}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Price Breakdown Summary Table */}
            <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] flex-1 flex flex-col">
              <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-2.5 py-1 text-[11px] font-semibold flex justify-between">
                <span>تجميع المبيعات حسب الصنف والسعر</span>
                <span className="font-num">{formatNum(totals.totalQty)} {workingInvoice.unit}</span>
              </div>
              <div className="overflow-auto flex-1 max-h-[210px]">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)] sticky top-0">
                    <tr>
                      <th className="border-b border-l border-[var(--erp-border-strong)] px-2 py-1 text-center w-8">م</th>
                      <th className="border-b border-l border-[var(--erp-border-strong)] px-2 py-1 text-right">الصنف</th>
                      <th className="border-b border-l border-[var(--erp-border-strong)] px-2 py-1 text-center">العدد</th>
                      <th className="border-b border-l border-[var(--erp-border-strong)] px-2 py-1 text-center">السعر</th>
                      <th className="border-b border-[var(--erp-border-strong)] px-2 py-1 text-left">المبلغ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {totals.breakdown.map((row, idx) => (
                      <tr key={`${row.item}-${row.price}`} className="hover:bg-[var(--erp-row-hover)]">
                        <td className="border-b border-l border-[var(--erp-border)] px-2 py-1 text-center font-num text-[var(--erp-text-soft)]">
                          {idx + 1}
                        </td>
                        <td className="border-b border-l border-[var(--erp-border)] px-2 py-1 font-medium">{row.item}</td>
                        <td className="border-b border-l border-[var(--erp-border)] px-2 py-1 text-center font-num font-semibold">
                          {formatNum(row.qty)}
                        </td>
                        <td className="border-b border-l border-[var(--erp-border)] px-2 py-1 text-center font-num text-red-700 dark:text-red-400">
                          {formatNum(row.price)}
                        </td>
                        <td className="border-b border-[var(--erp-border)] px-2 py-1 text-left font-num font-semibold">
                          {formatNum(row.amount)}
                        </td>
                      </tr>
                    ))}
                    {totals.breakdown.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-5 text-center text-[var(--erp-text-soft)]">
                          لا توجد مبيعات مسجلة بعد
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* ZONE 3: Left Main UNIFIED Sales Grid (نقد + أجل في شبكة واحدة) */}
          <section className="flex-1 min-w-0 p-2.5 flex flex-col">
            <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] flex flex-col flex-1">
              {/* Unified Grid Header & Controls */}
              <div className="px-3 py-2 bg-[var(--erp-surface-3)] border-b border-[var(--erp-border-strong)] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-xs font-bold text-amber-700 dark:text-amber-400">
                    حركة المبيعات الموحدة (نقد / آجل)
                  </h2>
                  {canModify && (
                    <button
                      type="button"
                      onClick={() =>
                        handleAddBlankRowAndFocus(
                          gridFilter === 'الكل' ? undefined : gridFilter
                        )
                      }
                      title="إضافة سطر جديد والانتقال إليه"
                      className="px-2 py-0.5 text-xs bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] font-semibold cursor-pointer flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" />
                      سطر جديد
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setQuickAddMode('customer')}
                    title="إضافة عميل آجل جديد"
                    className="px-2 py-0.5 text-xs bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] border border-[var(--erp-border-strong)] text-[var(--erp-brand-text)] font-bold cursor-pointer"
                  >
                    + عميل
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {canModify && (
                    <div className="w-48">
                      <AutocompleteSelect
                        size="xs"
                        value={customerGroupFilter}
                        onChange={setCustomerGroupFilter}
                        title="تصفية العملاء حسب مجموعة العملاء"
                        options={[
                          { value: 'all', label: 'مجموعة العملاء: الكل' },
                          ...customerGroups
                            .filter((g) => g.isActive)
                            .map((g) => ({ value: g.id, label: g.name, keywords: g.code })),
                        ]}
                        searchPlaceholder="تصفية المجموعة..."
                      />
                    </div>
                  )}
                  <div className="flex items-center gap-1 p-0.5 bg-[var(--erp-surface-2)] border border-[var(--erp-border-strong)] text-[11px]">
                    {(['الكل', 'نقد', 'اجل'] as const).map((f) => {
                      const nonBlankAll = unifiedRows.filter((r) => r.qty > 0 || r.price > 0).length;
                      const nonBlankCash = workingInvoice.cashSales.filter(
                        (r) => r.qty > 0 || r.price > 0
                      ).length;
                      const nonBlankCredit = workingInvoice.creditSales.filter(
                        (r) => r.qty > 0 || r.price > 0
                      ).length;
                      return (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setGridFilter(f)}
                          className={`px-2.5 py-0.5 font-semibold transition-colors cursor-pointer ${
                            gridFilter === f
                              ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                              : 'text-[var(--erp-text-muted)] hover:bg-[var(--erp-surface)]'
                          }`}
                        >
                          {f === 'الكل'
                            ? `الكل (${nonBlankAll})`
                            : f === 'نقد'
                            ? `نقد (${nonBlankCash})`
                            : `أجل (${nonBlankCredit})`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Unified Sales Table — Direct Live Editing & Auto Row Append */}
              <div className="overflow-auto flex-1 max-h-[560px]">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] sticky top-0 z-10">
                    <tr>
                      <th className="border-l border-white/15 px-2 py-2 text-center w-9">م</th>
                      <th className="border-l border-white/15 px-2 py-2 text-center w-24">الصنف</th>
                      <th className="border-l border-white/15 px-2 py-2 text-center w-16">العدد</th>
                      <th className="border-l border-white/15 px-2 py-2 text-center w-20">السعر</th>
                      <th className="border-l border-white/15 px-2 py-2 text-center w-24">المبلغ</th>
                      <th className="border-l border-white/15 px-2 py-2 text-center w-18">النوع</th>
                      <th
                        className={`px-2 py-2 text-center ${
                          showFeesCol || showDateCol || canModify ? 'border-l border-white/15' : ''
                        }`}
                      >
                        الحساب (الدلال / العميل)
                      </th>
                      {showFeesCol && (
                        <th
                          className={`px-2 py-2 text-center w-18 ${
                            showDateCol || canModify ? 'border-l border-white/15' : ''
                          }`}
                        >
                          الرسوم
                        </th>
                      )}
                      {showDateCol && (
                        <th className={`px-2 py-2 text-center w-28 ${canModify ? 'border-l border-white/15' : ''}`}>
                          التاريخ
                        </th>
                      )}
                      {canModify && <th className="w-9 px-1"></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((row, idx) => {
                      const isBlankRow = row.qty === 0 && row.price === 0;
                      const nextRow = visibleRows[idx + 1];
                      const rowRawAmount = row.qty * row.price;
                      const customerOptions =
                        customerGroupFilter === 'all'
                          ? effectiveCustomers
                          : effectiveCustomers.filter(
                              (c) => c.groupId === customerGroupFilter || c.id === row.accountId
                            );
                      const rowCustomerObj = effectiveCustomers.find((c) => c.id === row.accountId);
                      const rowItemEligible = isItemSubjectToFees(row.item);
                      const rowCustomerEligible = Boolean(rowCustomerObj?.subjectToFees);
                      const rowFeesEligible =
                        showFeesCol &&
                        row.kind === 'اجل' &&
                        rowItemEligible &&
                        rowCustomerEligible;
                      const allowEditFees = settings?.allowEditFeesInInvoice ?? true;
                      const canEditRowFees = canModify && rowFeesEligible && allowEditFees;

                      return (
                        <tr
                          key={row.id}
                          className={`transition-colors ${
                            isBlankRow && canModify
                              ? 'bg-emerald-50/60 dark:bg-emerald-950/30 hover:bg-emerald-50 dark:hover:bg-emerald-950/45'
                              : 'odd:bg-[var(--erp-surface)] even:bg-[var(--erp-surface-2)] hover:bg-[var(--erp-brand-soft)]'
                          }`}
                        >
                          <td
                            className="border-b border-l border-[var(--erp-border)] px-2 py-1 text-center font-num text-[var(--erp-text-soft)]"
                            title={isBlankRow && canModify ? 'سطر إدخال جديد جاهز' : undefined}
                          >
                            {isBlankRow && canModify ? (
                              <span className="text-emerald-700 dark:text-emerald-400 font-bold">+</span>
                            ) : (
                              idx + 1
                            )}
                          </td>
                          <td className="border-b border-l border-[var(--erp-border)] px-1.5 py-1 text-center font-medium">
                            {canModify ? (
                              <AutocompleteSelect
                                size="xs"
                                value={row.item}
                                onChange={(val) =>
                                  handleUpdateUnifiedRow(row, { item: val })
                                }
                                options={items.map((it) => ({ value: it, label: it }))}
                                searchPlaceholder="ابحث عن الصنف..."
                                minDropdownWidth={160}
                              />
                            ) : (
                              row.item
                            )}
                          </td>
                          <td className="border-b border-l border-[var(--erp-border)] px-1 py-1 text-center font-num font-semibold">
                            {canModify ? (
                              <input
                                ref={(el) => {
                                  rowQtyInputRefs.current[row.id] = el;
                                }}
                                type="number"
                                min={0}
                                placeholder="العدد"
                                value={row.qty === 0 ? '' : row.qty}
                                onChange={(e) => {
                                  const nextQty = Number(e.target.value) || 0;
                                  handleUpdateUnifiedRow(row, { qty: nextQty });
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    rowPriceInputRefs.current[row.id]?.focus();
                                  }
                                }}
                                title="أدخل العدد — يتم إضافة سطر جديد تلقائياً، واضغط Enter للانتقال للسعر"
                                className="w-full text-center border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] py-0.5 focus:outline-none focus:border-[var(--erp-brand-border)]"
                              />
                            ) : (
                              formatNum(row.qty)
                            )}
                          </td>
                          <td className="border-b border-l border-[var(--erp-border)] px-1 py-1 text-center font-num font-bold text-red-600 dark:text-red-400">
                            {canModify ? (
                              <input
                                ref={(el) => {
                                  rowPriceInputRefs.current[row.id] = el;
                                }}
                                type="number"
                                min={0}
                                placeholder="السعر"
                                value={row.price === 0 ? '' : row.price}
                                onChange={(e) =>
                                  handleUpdateUnifiedRow(row, {
                                    price: Number(e.target.value) || 0,
                                  })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && nextRow) {
                                    e.preventDefault();
                                    rowQtyInputRefs.current[nextRow.id]?.focus();
                                  }
                                }}
                                title="أدخل السعر واضغط Enter للانتقال للسطر الجديد التالي"
                                className="w-full text-center border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] py-0.5 text-red-600 dark:text-red-400 font-bold focus:outline-none focus:border-[var(--erp-brand-border)]"
                              />
                            ) : (
                              formatNum(row.price)
                            )}
                          </td>
                          <td className="border-b border-l border-[var(--erp-border)] px-2 py-1 text-center font-num font-semibold text-[var(--erp-text)]">
                            {formatNum(rowRawAmount)}
                          </td>
                          {/* TYPE COLUMN RIGHT BEFORE ACCOUNT COLUMN */}
                          <td className="border-b border-l border-[var(--erp-border)] px-1 py-1 text-center">
                            {canModify ? (
                              <AutocompleteSelect
                                size="xs"
                                value={row.kind}
                                onChange={(val) =>
                                  handleSwitchRowKind(row, val as SaleKind)
                                }
                                options={[
                                  { value: 'نقد', label: 'نقد' },
                                  { value: 'اجل', label: 'اجل' },
                                ]}
                                buttonClassName={`font-semibold ${
                                  row.kind === 'نقد'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-[var(--erp-brand-text)]'
                                }`}
                                minDropdownWidth={110}
                              />
                            ) : (
                              <span
                                className={`font-semibold ${
                                  row.kind === 'نقد'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-[var(--erp-brand-text)]'
                                }`}
                              >
                                {row.kind === 'نقد' ? 'نقد' : 'أجل'}
                              </span>
                            )}
                          </td>
                          {/* ACCOUNT COLUMN: Shows Brokers when نقد, Customers (+ مورد عميل) when اجل */}
                          <td
                            className={`border-b border-[var(--erp-border)] px-1.5 py-1 text-center font-medium ${
                              showFeesCol || showDateCol || canModify ? 'border-l' : ''
                            }`}
                          >
                            {canModify ? (
                              <AutocompleteSelect
                                size="xs"
                                value={row.accountId}
                                onChange={(val) =>
                                  handleUpdateUnifiedRow(row, { accountId: val })
                                }
                                options={
                                  row.kind === 'نقد'
                                    ? reps.map((rep): AutocompleteOption => ({
                                        value: rep,
                                        label: rep,
                                      }))
                                    : customerOptions.map((cus): AutocompleteOption => ({
                                        value: cus.id,
                                        label: `${cus.name}${cus.linkedSupplierId ? ' (مورد عميل)' : ''}`,
                                        sublabel: cus.code ? `كود ${cus.code}` : undefined,
                                        keywords: `${cus.code} ${cus.phone ?? ''}`,
                                      }))
                                }
                                searchPlaceholder={
                                  row.kind === 'نقد' ? 'ابحث عن الدلال...' : 'ابحث عن العميل...'
                                }
                                minDropdownWidth={210}
                              />
                            ) : (
                              <span>{row.accountName}</span>
                            )}
                          </td>
                          {showFeesCol && (
                            <td
                              className={`border-b border-[var(--erp-border)] px-1 py-1 text-center font-num ${
                                showDateCol || canModify ? 'border-l' : ''
                              }`}
                            >
                              {row.kind === 'نقد' ? (
                                <span className="text-[var(--erp-text-soft)]">0</span>
                              ) : canModify ? (
                                <input
                                  type="number"
                                  min={0}
                                  disabled={!canEditRowFees}
                                  value={rowFeesEligible ? (row.fees === 0 ? '' : row.fees) : 0}
                                  placeholder="0"
                                  title={
                                    canEditRowFees
                                      ? 'مبلغ الرسوم المحتسب على العميل (قابل للتعديل)'
                                      : rowFeesEligible && !allowEditFees
                                      ? 'الرسوم محسوبة تلقائياً — تعديل الرسوم اليدوي معطل في إعدادات النظام'
                                      : 'الرسوم معطلة — يلزم أن يكون كل من الصنف والعميل خاضعاً للرسوم'
                                  }
                                  onChange={(e) =>
                                    handleUpdateUnifiedRow(row, {
                                      fees: Number(e.target.value) || 0,
                                    })
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && nextRow) {
                                      e.preventDefault();
                                      rowQtyInputRefs.current[nextRow.id]?.focus();
                                    }
                                  }}
                                  className={`w-full text-center border border-[var(--erp-border-strong)] py-0.5 focus:outline-none ${
                                    canEditRowFees
                                      ? 'bg-[var(--erp-input-bg)] text-[var(--erp-text)] focus:border-[var(--erp-brand-border)]'
                                      : 'bg-[var(--erp-surface-2)] text-[var(--erp-text-soft)] cursor-not-allowed opacity-80'
                                  }`}
                                />
                              ) : (
                                formatNum(row.fees)
                              )}
                            </td>
                          )}
                          {showDateCol && (
                            <td
                              className={`border-b border-[var(--erp-border)] px-1 py-1 text-center font-num ${
                                canModify ? 'border-l' : ''
                              }`}
                            >
                              {canModify ? (
                                <input
                                  type="date"
                                  value={row.date}
                                  onChange={(e) =>
                                    handleUpdateUnifiedRow(row, { date: e.target.value })
                                  }
                                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-1 py-0.5 text-center font-num text-[11px] focus:outline-none focus:border-[var(--erp-brand-border)]"
                                />
                              ) : (
                                formatDateSlash(row.date)
                              )}
                            </td>
                          )}
                          {canModify && (
                            <td className="border-b border-[var(--erp-border)] text-center">
                              {!isBlankRow && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveUnifiedRow(row)}
                                  className="text-red-500 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 p-1 cursor-pointer"
                                  title="حذف السطر"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                    {visibleRows.length === 0 && (
                      <tr>
                        <td
                          colSpan={7 + (showFeesCol ? 1 : 0) + (showDateCol ? 1 : 0) + (canModify ? 1 : 0)}
                          className="py-10 text-center text-[var(--erp-text-soft)]"
                        >
                          {canModify
                            ? 'اضغط "+ سطر جديد" لإضافة بند من هذا النوع'
                            : 'لا توجد مبيعات مسجلة'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Unified Totals Breakdown: Cash + Credit + Grand Total with Tafqeet */}
              <div className="bg-[var(--erp-surface-3)] border-t border-[var(--erp-border-strong)] p-2.5 space-y-2 text-xs">
                {/* Cash Row */}
                <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-emerald-800 dark:text-emerald-400 font-bold min-w-[78px]">إجمالي النقد:</span>
                    <span className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] px-3 py-1 font-num font-bold min-w-[88px] text-center">
                      {formatNum(totals.cashAmount)}
                    </span>
                    <span className="bg-[var(--erp-surface)] border border-red-400 dark:border-red-700 text-red-600 dark:text-red-400 px-3 py-1 font-num font-bold min-w-[54px] text-center">
                      {formatNum(totals.cashQty)}
                    </span>
                  </div>
                  <div className="bg-[#0B1726] text-emerald-400 border border-emerald-900/40 px-4 py-1 font-semibold text-center lg:min-w-[290px]">
                    {tafqeet(totals.cashAmount, activeCurrency?.name)}
                  </div>
                </div>

                {/* Credit Row */}
                <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[var(--erp-brand-text)] font-bold min-w-[78px]">إجمالي الآجل:</span>
                    <span className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] px-3 py-1 font-num font-bold min-w-[88px] text-center">
                      {formatNum(totals.creditAmount)}
                    </span>
                    <span className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] px-2.5 py-1 font-num font-semibold min-w-[54px] text-center" title="رسوم الآجل">
                      {formatNum(totals.creditFees)}
                    </span>
                    <span className="bg-[var(--erp-surface)] border border-red-400 dark:border-red-700 text-red-600 dark:text-red-400 px-3 py-1 font-num font-bold min-w-[54px] text-center">
                      {formatNum(totals.creditQty)}
                    </span>
                  </div>
                  <div className="bg-[#0B1726] text-emerald-400 border border-emerald-900/40 px-4 py-1 font-semibold text-center lg:min-w-[290px]">
                    {tafqeet(totals.creditAmount, activeCurrency?.name)}
                  </div>
                </div>

                {/* Grand Total Row */}
                <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2 pt-1 border-t border-[var(--erp-border-strong)]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-amber-700 dark:text-amber-400 font-bold min-w-[78px]">الإجمالي الكلي:</span>
                    <span className="bg-[var(--erp-surface)] border border-[var(--erp-brand-border)] text-[var(--erp-brand-text)] px-3 py-1 font-num font-bold min-w-[88px] text-center">
                      {formatNum(totals.grossTotal)} {activeCurrency?.symbol}
                    </span>
                    <span className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] px-2.5 py-1 font-num font-semibold min-w-[54px] text-center" title="إجمالي الرسوم">
                      {formatNum(totals.creditFees)}
                    </span>
                    <span className="bg-red-50 dark:bg-red-950/40 border border-red-500 dark:border-red-700 text-red-700 dark:text-red-300 px-3 py-1 font-num font-bold min-w-[54px] text-center">
                      {formatNum(totals.totalQty)}
                    </span>
                  </div>
                  <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-1 font-semibold text-center lg:min-w-[290px]">
                    {tafqeet(totals.grossTotal, activeCurrency?.name)}
                  </div>
                </div>

                {/* Live Accounting Posting Impact Strip (#8 & #16) */}
                <div className="grid grid-cols-2 xl:grid-cols-5 gap-2 pt-2 border-t border-[var(--erp-border-strong)] text-[11px]">
                  <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] px-2.5 py-1.5">
                    <span className="text-[var(--erp-text-soft)] block">على الدلال ({workingInvoice.repName || '—'})</span>
                    <span className="font-num font-bold text-red-700 dark:text-red-400">
                      مبيعات نقدية: {formatNum(totals.cashAmount)}
                    </span>
                  </div>
                  <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] px-2.5 py-1.5">
                    <span className="text-[var(--erp-text-soft)] block">
                      لصالح الدلال ({settings?.postInvoiceWithdrawalsAsTotal ? 'إجمالي مسحوبات' : 'مسحوبات مفصلة'} + رسوم)
                    </span>
                    <span className="font-num font-bold text-emerald-700 dark:text-emerald-400">
                      {formatNum(
                        workingInvoice.discounts +
                          totals.totalExpenses +
                          totals.creditFees
                      )}
                    </span>
                  </div>
                  <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] px-2.5 py-1.5">
                    <span className="text-[var(--erp-text-soft)] block">المسلم من ({cashboxName})</span>
                    <span className="font-num font-bold text-amber-700 dark:text-amber-300">
                      {formatNum(workingInvoice.paid)}
                    </span>
                  </div>
                  <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] px-2.5 py-1.5">
                    <span className="text-[var(--erp-text-soft)] block">على العملاء (آجل + رسوم)</span>
                    <span className="font-num font-bold text-[var(--erp-brand-text)]">
                      {formatNum(totals.creditAmount + totals.creditFees)}
                    </span>
                  </div>
                  <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] px-2.5 py-1.5">
                    <span className="text-[var(--erp-text-soft)] block">لصالح المورد ({workingInvoice.supplierName || '—'})</span>
                    <span className="font-num font-bold text-[var(--erp-brand-text)]">
                      الصافي {formatNum(totals.netPayable)} · الباقي {formatNum(totals.remainingBalance)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* Modals */}
      <BrowseInvoicesModal
        isOpen={browseOpen}
        invoices={invoices}
        currentInvoiceId={workingInvoice.id}
        onSelect={(id) => {
          onSetIsEditing(false);
          onSelectInvoice(id);
        }}
        onClose={() => setBrowseOpen(false)}
      />

      <QuickAddPartyModal
        mode={quickAddMode}
        supplierGroups={supplierGroups}
        customerGroups={customerGroups}
        onClose={() => setQuickAddMode(null)}
        onAddSupplier={(s) => {
          const created = onAddSupplier(s);
          if (canModify) {
            const supGrp = supplierGroups.find((g) => g.id === created.groupId);
            const hasRate = created.commissionRate !== null && created.commissionRate !== undefined;
            setDraft((p) => ({
              ...p,
              supplierId: created.id,
              supplierName: created.name,
              accountNo: created.code,
              externalRef: created.externalRef,
              commissionRate: hasRate
                ? Number(created.commissionRate)
                : supGrp
                ? supGrp.defaultCommissionRate
                : p.commissionRate,
              manualCommission: hasRate || supGrp ? null : p.manualCommission,
            }));
          }
          showToast(`تمت إضافة المورد: ${created.name}`);
        }}
        onAddCustomer={(c) => {
          const created = onAddCustomer(c);
          if (canModify) {
            setDraft((p) => {
              const updatedCredit = p.creditSales.map((row) =>
                row.qty === 0 && row.price === 0
                  ? { ...row, customerId: created.id, customerName: created.name }
                  : row
              );
              return { ...p, creditSales: updatedCredit };
            });
          }
          showToast(`تمت إضافة العميل: ${created.name}`);
        }}
      />

      <PrintModal
        isOpen={printOpen}
        invoice={printableInvoice}
        invoices={invoices}
        totals={printableTotals}
        cashboxName={cashboxName}
        currencyName={activeCurrency?.name}
        currencySymbol={activeCurrency?.symbol}
        printMode={printMode}
        onChangePrintMode={setPrintMode}
        fromDate={printFromDate}
        toDate={printToDate}
        onChangeFromDate={setPrintFromDate}
        onChangeToDate={setPrintToDate}
        expenseConfigs={effectiveExpenseConfigs}
        onClose={() => setPrintOpen(false)}
      />

      <DeleteConfirmModal
        isOpen={deleteOpen}
        refNo={workingInvoice.refNo}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={() => {
          setDeleteOpen(false);
          onDeleteInvoice(workingInvoice.id);
          showToast(`تم نقل الفاتورة رقم ${workingInvoice.refNo} إلى سلة المحذوفات`);
        }}
      />

      {reverseOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" dir="rtl">
          <div className="w-full max-w-md bg-[var(--erp-surface)] text-[var(--erp-text)] border border-[var(--erp-border-strong)] shadow-xl p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-red-700 dark:text-red-400">
              عكس ترحيل الفاتورة رقم #{workingInvoice.refNo}
            </h3>
            <p className="text-[var(--erp-text-muted)] leading-relaxed">
              سيتم توليد قيد محاسبي عكسي تلقائي وإلغاء أثر الفاتورة من الأرصدة مع الاحتفاظ بسجل المراجعة. يرجى إدخال سبب العكس:
            </p>
            <textarea
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              rows={3}
              placeholder="سبب عكس الفاتورة..."
              className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] p-2"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setReverseOpen(false);
                  setReverseReason('');
                }}
                className="px-4 py-1.5 border border-[var(--erp-border-strong)] hover:bg-[var(--erp-row-hover)] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={!reverseReason.trim()}
                onClick={() => {
                  if (onReverseInvoice && reverseReason.trim()) {
                    onReverseInvoice(workingInvoice.id, reverseReason.trim());
                  }
                  setReverseOpen(false);
                  setReverseReason('');
                }}
                className="px-4 py-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-45 text-white font-semibold cursor-pointer"
              >
                تأكيد العكس وإصدار القيد العكسي
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
