import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FilePlus2,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  BrokerEmployee,
  Cashbox,
  CashboxSession,
  CashboxTransfer,
  ChartAccount,
  ConsignmentInvoice,
  CreditCustomer,
  Currency,
  CustomerGroup,
  FarmerSettlement,
  FarmerSupplier,
  JournalEntry,
  SupplierGroup,
  Voucher,
} from '../types/accounting';
import { calculateCashboxBalances, formatDateSlash, formatNum } from '../utils/format';
import { getEffectiveCashboxes } from '../core/accountingEngine';
import { tafqeet } from '../utils/tafqeet';
import { useShortcutAction } from '../utils/shortcuts';
import { PrintableCashVoucher, PrintableCashVoucherProps } from './PrintableCashVoucher';
import { CashboxOperationsPanel } from './CashboxOperationsPanel';
import { AutocompleteSelect } from './ui/AutocompleteSelect';
import { AutocompleteInput } from './ui/AutocompleteInput';

interface VouchersAndCashboxProps {
  vouchers: Voucher[];
  invoices: ConsignmentInvoice[];
  suppliers: FarmerSupplier[];
  customers: CreditCustomer[];
  brokers: BrokerEmployee[];
  supplierGroups: SupplierGroup[];
  customerGroups: CustomerGroup[];
  cashboxes: Cashbox[];
  currencies: Currency[];
  sessions?: CashboxSession[];
  transfers?: CashboxTransfer[];
  settlements?: FarmerSettlement[];
  journalEntries?: JournalEntry[];
  chartAccounts?: ChartAccount[];
  showCollectorsInCashboxList?: boolean;
  enforceCashboxBalance?: boolean;
  canOverrideNegativeCashbox?: boolean;
  onOpenCashboxSession?: (cashboxId: string, date: string, notes: string) => void;
  onCloseCashboxSession?: (sessionId: string, countedBalance: number, notes: string) => void;
  onCreateCashboxTransfer?: (payload: {
    fromCashboxId: string;
    toCashboxId: string;
    amount: number;
    currencyCode: string;
    exchangeRate: number;
    date: string;
    notes: string;
  }) => { ok: boolean; message?: string };
  preselectedDraft?: {
    type: 'receipt' | 'payment';
    partyId: string;
    partyKind?: 'customer' | 'supplier' | 'broker';
  } | null;
  onSaveVoucherBatch: (
    lines: Omit<Voucher, 'id' | 'voucherNo' | 'batchId'>[],
    existingBatchKey?: string
  ) => number;
  onDeleteVoucherBatch: (batchKey: string) => void;
  onDeleteVoucher: (id: string) => void;
}

type VoucherPartyKind = 'customer' | 'supplier' | 'broker';

interface DraftVoucherRow {
  id: string;
  partyKind: VoucherPartyKind;
  partyId: string;
  amount: string;
  currencyCode: string;
  exchangeRate: string;
  refInvoiceNo: string;
  notes: string;
}

interface GroupedVoucherBatch {
  batchKey: string;
  voucherNo: number;
  type: 'receipt' | 'payment';
  date: string;
  cashboxId: string;
  lines: Voucher[];
  totalBase: number;
}

function partyKindLabel(kind?: VoucherPartyKind): string {
  if (kind === 'supplier') return 'مورد / مزارع';
  if (kind === 'broker') return 'دلال / موظف';
  return 'عميل (آجل)';
}

export const VouchersAndCashbox: React.FC<VouchersAndCashboxProps> = ({
  vouchers,
  invoices,
  suppliers,
  customers,
  brokers,
  supplierGroups,
  customerGroups,
  cashboxes,
  currencies,
  sessions = [],
  transfers = [],
  settlements = [],
  journalEntries = [],
  chartAccounts = [],
  showCollectorsInCashboxList = false,
  enforceCashboxBalance = true,
  canOverrideNegativeCashbox = false,
  onOpenCashboxSession,
  onCloseCashboxSession,
  onCreateCashboxTransfer,
  preselectedDraft,
  onSaveVoucherBatch,
  onDeleteVoucherBatch,
}) => {
  const selectableCashboxes = useMemo(
    () => getEffectiveCashboxes(cashboxes, brokers, showCollectorsInCashboxList, chartAccounts),
    [brokers, cashboxes, chartAccounts, showCollectorsInCashboxList]
  );

  const defaultCurrency = currencies.find((c) => c.isDefault) ?? currencies[0];
  const defaultCurCode = defaultCurrency?.code ?? 'YER';
  const defaultCurRate = String(defaultCurrency?.exchangeRate ?? 1);

  const createEmptyRow = useCallback(
    (
      voucherType: 'receipt' | 'payment',
      curCode = defaultCurCode,
      exRate = defaultCurRate,
      overrideKind?: VoucherPartyKind,
      overridePartyId?: string
    ): DraftVoucherRow => {
      const kind: VoucherPartyKind =
        overrideKind ?? (voucherType === 'receipt' ? 'customer' : 'supplier');
      const fallbackPartyId =
        overridePartyId ??
        (kind === 'customer'
          ? customers[0]?.id ?? ''
          : kind === 'supplier'
          ? suppliers[0]?.id ?? ''
          : brokers[0]?.id ?? '');
      return {
        id: `vr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        partyKind: kind,
        partyId: fallbackPartyId,
        amount: '',
        currencyCode: curCode,
        exchangeRate: exRate,
        refInvoiceNo: '',
        notes: '',
      };
    },
    [brokers, customers, defaultCurCode, defaultCurRate, suppliers]
  );

  const [editingBatchKey, setEditingBatchKey] = useState<string | null>(null);
  const [editingVoucherNo, setEditingVoucherNo] = useState<number | null>(null);
  const [type, setType] = useState<'receipt' | 'payment'>(preselectedDraft?.type ?? 'receipt');
  const [date, setDate] = useState('2026-06-28');
  const [cashboxId, setCashboxId] = useState(cashboxes[0]?.id ?? '');
  const [headerCurrencyCode, setHeaderCurrencyCode] = useState(defaultCurCode);
  const [headerExchangeRate, setHeaderExchangeRate] = useState(defaultCurRate);
  const [partyGroupFilter, setPartyGroupFilter] = useState<string>('all');
  const [generalNotes, setGeneralNotes] = useState('');

  const [rows, setRows] = useState<DraftVoucherRow[]>(() => {
    if (preselectedDraft) {
      const kind =
        preselectedDraft.partyKind ??
        (preselectedDraft.type === 'receipt' ? 'customer' : 'supplier');
      return [
        createEmptyRow(
          preselectedDraft.type,
          defaultCurCode,
          defaultCurRate,
          kind,
          preselectedDraft.partyId
        ),
        createEmptyRow(preselectedDraft.type, defaultCurCode, defaultCurRate, kind),
      ];
    }
    return [
      createEmptyRow('receipt', defaultCurCode, defaultCurRate),
      createEmptyRow('receipt', defaultCurCode, defaultCurRate),
    ];
  });

  const [bottomTab, setBottomTab] = useState<'archive' | 'cashbox' | 'operations'>('archive');
  const [archiveSearch, setArchiveSearch] = useState('');
  const [archiveTypeFilter, setArchiveTypeFilter] = useState<'all' | 'receipt' | 'payment'>('all');
  const [selectedCashboxFilter, setSelectedCashboxFilter] = useState(cashboxes[0]?.id ?? '');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<GroupedVoucherBatch | null>(null);
  const [printData, setPrintData] = useState<PrintableCashVoucherProps | null>(null);

  const amountRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const notesRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const archiveSearchRef = useRef<HTMLInputElement>(null);

  const ensureTrailingBlank = useCallback(
    (
      list: DraftVoucherRow[],
      vType: 'receipt' | 'payment',
      curCode: string,
      exRate: string
    ): DraftVoucherRow[] => {
      if (list.length === 0) {
        return [createEmptyRow(vType, curCode, exRate)];
      }
      const last = list[list.length - 1];
      if ((Number(last.amount) || 0) > 0 || last.notes.trim() !== '') {
        return [...list, createEmptyRow(vType, curCode, exRate, last.partyKind)];
      }
      return list;
    },
    [createEmptyRow]
  );

  useEffect(() => {
    if (preselectedDraft) {
      const kind =
        preselectedDraft.partyKind ??
        (preselectedDraft.type === 'receipt' ? 'customer' : 'supplier');
      setEditingBatchKey(null);
      setEditingVoucherNo(null);
      setType(preselectedDraft.type);
      setPartyGroupFilter('all');
      setGeneralNotes('');
      const firstRow = createEmptyRow(
        preselectedDraft.type,
        headerCurrencyCode,
        headerExchangeRate,
        kind,
        preselectedDraft.partyId
      );
      const blankRow = createEmptyRow(
        preselectedDraft.type,
        headerCurrencyCode,
        headerExchangeRate,
        kind
      );
      setRows([firstRow, blankRow]);
      setTimeout(() => {
        amountRefs.current[firstRow.id]?.focus();
      }, 40);
    }
  }, [createEmptyRow, headerCurrencyCode, headerExchangeRate, preselectedDraft]);

  useEffect(() => {
    if (!statusNotice) return;
    const t = setTimeout(() => setStatusNotice(null), 3500);
    return () => clearTimeout(t);
  }, [statusNotice]);

  const nextVoucherNumber = useMemo(
    () => vouchers.reduce((m, x) => Math.max(m, x.voucherNo), 500) + 1,
    [vouchers]
  );

  const headerCurrencyObj =
    currencies.find((c) => c.code === headerCurrencyCode) ?? defaultCurrency;

  const filteredCustomers = useMemo(() => {
    if (partyGroupFilter === 'all' || !partyGroupFilter.startsWith('cg-')) return customers;
    return customers.filter((c) => c.groupId === partyGroupFilter);
  }, [customers, partyGroupFilter]);

  const filteredSuppliers = useMemo(() => {
    if (partyGroupFilter === 'all' || !partyGroupFilter.startsWith('sg-')) return suppliers;
    return suppliers.filter((s) => s.groupId === partyGroupFilter);
  }, [suppliers, partyGroupFilter]);

  const resetToNewVoucher = useCallback(
    (targetType: 'receipt' | 'payment' = type) => {
      setEditingBatchKey(null);
      setEditingVoucherNo(null);
      setType(targetType);
      setGeneralNotes('');
      setPartyGroupFilter('all');
      const r1 = createEmptyRow(targetType, headerCurrencyCode, headerExchangeRate);
      const r2 = createEmptyRow(targetType, headerCurrencyCode, headerExchangeRate);
      setRows([r1, r2]);
      setTimeout(() => {
        amountRefs.current[r1.id]?.focus();
      }, 30);
    },
    [createEmptyRow, headerCurrencyCode, headerExchangeRate, type]
  );

  const handleTypeChange = (nextType: 'receipt' | 'payment') => {
    setType(nextType);
    if (!editingBatchKey) {
      const defaultKind: VoucherPartyKind = nextType === 'receipt' ? 'customer' : 'supplier';
      const defaultPid =
        defaultKind === 'customer' ? customers[0]?.id ?? '' : suppliers[0]?.id ?? '';
      setRows((prev) =>
        prev.map((row) =>
          (Number(row.amount) || 0) === 0 && !row.notes.trim()
            ? { ...row, partyKind: defaultKind, partyId: defaultPid }
            : row
        )
      );
    }
  };

  const handleHeaderCurrencyChange = (nextCode: string) => {
    setHeaderCurrencyCode(nextCode);
    const found = currencies.find((c) => c.code === nextCode);
    const nextRate = String(found?.exchangeRate ?? 1);
    setHeaderExchangeRate(nextRate);
    setRows((prev) =>
      prev.map((row) =>
        (Number(row.amount) || 0) === 0
          ? { ...row, currencyCode: nextCode, exchangeRate: nextRate }
          : row
      )
    );
  };

  const applyHeaderCurrencyToAll = () => {
    setRows((prev) =>
      prev.map((row) => ({
        ...row,
        currencyCode: headerCurrencyCode,
        exchangeRate: headerExchangeRate,
      }))
    );
    setStatusNotice('تم توحيد عملة جميع السطور على عملة السند الرئيسية');
  };

  const updateRow = (rowId: string, patch: Partial<DraftVoucherRow>) => {
    setRows((prev) => {
      const updated = prev.map((r) => {
        if (r.id !== rowId) return r;
        const next = { ...r, ...patch };
        if (patch.partyKind && patch.partyKind !== r.partyKind) {
          next.partyId =
            patch.partyKind === 'customer'
              ? filteredCustomers[0]?.id ?? customers[0]?.id ?? ''
              : patch.partyKind === 'supplier'
              ? filteredSuppliers[0]?.id ?? suppliers[0]?.id ?? ''
              : brokers[0]?.id ?? '';
        }
        if (patch.currencyCode && patch.currencyCode !== r.currencyCode) {
          const found = currencies.find((c) => c.code === patch.currencyCode);
          if (found) next.exchangeRate = String(found.exchangeRate);
        }
        return next;
      });
      return ensureTrailingBlank(updated, type, headerCurrencyCode, headerExchangeRate);
    });
  };

  const deleteRow = (rowId: string) => {
    setRows((prev) => {
      const remaining = prev.filter((r) => r.id !== rowId);
      return ensureTrailingBlank(remaining, type, headerCurrencyCode, headerExchangeRate);
    });
  };

  const addBlankRowAndFocus = () => {
    const newRow = createEmptyRow(type, headerCurrencyCode, headerExchangeRate);
    setRows((prev) => [...prev, newRow]);
    setTimeout(() => {
      amountRefs.current[newRow.id]?.focus();
    }, 30);
  };

  const resolvePartyName = useCallback(
    (kind: VoucherPartyKind, id: string): string => {
      if (kind === 'customer') return customers.find((c) => c.id === id)?.name ?? '';
      if (kind === 'supplier') return suppliers.find((s) => s.id === id)?.name ?? '';
      return brokers.find((b) => b.id === id)?.name ?? '';
    },
    [brokers, customers, suppliers]
  );

  // Valid lines summary
  const validLinesSummary = useMemo(() => {
    const valid = rows.filter((r) => (Number(r.amount) || 0) > 0 && r.partyId);
    let totalBase = 0;
    const perCurrency = new Map<string, { symbol: string; amount: number }>();

    for (const r of valid) {
      const amt = Number(r.amount) || 0;
      const rate = Math.max(0.0001, Number(r.exchangeRate) || 1);
      const curObj = currencies.find((c) => c.code === r.currencyCode) ?? defaultCurrency;
      const sym = curObj?.symbol ?? r.currencyCode;
      totalBase += amt * rate;
      const prev = perCurrency.get(r.currencyCode) ?? { symbol: sym, amount: 0 };
      prev.amount += amt;
      perCurrency.set(r.currencyCode, prev);
    }

    return {
      validRows: valid,
      count: valid.length,
      totalBase,
      perCurrency: Array.from(perCurrency.entries()),
    };
  }, [currencies, defaultCurrency, rows]);

  const cashboxBalancesMap = useMemo(
    () =>
      calculateCashboxBalances(
        selectableCashboxes,
        vouchers,
        transfers,
        settlements,
        journalEntries,
        invoices
      ),
    [invoices, journalEntries, selectableCashboxes, settlements, transfers, vouchers]
  );

  // #1: Historical & template statement suggestions for voucher statement fields
  const statementSuggestions = useMemo(() => {
    const standardTemplates =
      type === 'receipt'
        ? [
            'سداد دفعة من حساب العميل',
            'توريد مبيعات نقدية من الدلال',
            'تحصيل نقدي من حساب عميل آجل',
            'تصفية حساب عميل',
            'استرداد عهدة / سلفة نقدية',
          ]
        : [
            'صرف دفعة تحت الحساب للمورد',
            'تسوية مستحقات فاتورة مبيعات المورد',
            'صرف عهدة نقدية للدلال',
            'مصروفات تشغيلية / نقل وبوابة',
            'سداد مصروفات عمال وتحميل وتنزيل',
          ];
    const historical = vouchers
      .map((v) => (v.notes || '').trim())
      .filter((n) => n.length >= 2);
    return Array.from(new Set([...standardTemplates, ...historical]));
  }, [type, vouchers]);

  const handleSaveBatch = () => {
    if (validLinesSummary.count === 0) {
      setStatusNotice('أدخل مبلغاً وطرفاً في سطر واحد على الأقل قبل الحفظ');
      return;
    }

    if (type === 'payment' && enforceCashboxBalance && !canOverrideNegativeCashbox && !editingBatchKey) {
      const currentBal = cashboxBalancesMap.get(cashboxId)?.balance ?? 0;
      if (validLinesSummary.totalBase > currentBal + 0.01) {
        setStatusNotice(
          `مرفوض رقابياً: رصيد الصندوق المختار (${formatNum(currentBal)}) لا يكفي لصرف (${formatNum(validLinesSummary.totalBase)})`
        );
        return;
      }
    }

    const defaultNote =
      type === 'receipt' ? 'سند قبض نقدي' : 'سند صرف نقدي';

    const payload: Omit<Voucher, 'id' | 'voucherNo' | 'batchId'>[] = [];
    for (const r of validLinesSummary.validRows) {
      const partyName = resolvePartyName(r.partyKind, r.partyId);
      if (!partyName) continue;
      const amt = Number(r.amount) || 0;
      const rate = Math.max(0.0001, Number(r.exchangeRate) || 1);
      const refNum = Number(r.refInvoiceNo);
      const fallbackNote =
        r.partyKind === 'broker'
          ? type === 'receipt'
            ? 'توريد نقدي من الدلال'
            : 'صرف عهدة / تسوية للدلال'
          : defaultNote;

      payload.push({
        type,
        partyKind: r.partyKind,
        date,
        partyId: r.partyId,
        partyName,
        amount: amt,
        currencyCode: r.currencyCode,
        exchangeRate: rate,
        cashboxId,
        notes: r.notes.trim() || generalNotes.trim() || fallbackNote,
        refInvoiceNo: refNum > 0 ? refNum : undefined,
      });
    }

    if (payload.length === 0) return;

    const savedNo = onSaveVoucherBatch(payload, editingBatchKey ?? undefined);
    setStatusNotice(
      editingBatchKey
        ? `تم تحديث ${payload.length > 1 ? 'السند المتعدد' : 'السند'} رقم #${savedNo} (${payload.length} سطور)`
        : `تم حفظ وترحيل ${payload.length > 1 ? 'السند المتعدد' : 'السند'} رقم #${savedNo} (${payload.length} سطور)`
    );
    resetToNewVoucher(type);
  };

  const openPrintPreviewForDraft = () => {
    if (validLinesSummary.count === 0) {
      setStatusNotice('لا توجد سطور معتمدة للطباعة');
      return;
    }
    const cb = selectableCashboxes.find((c) => c.id === cashboxId);
    setPrintData({
      voucherNo: editingVoucherNo ?? nextVoucherNumber,
      type,
      date,
      cashboxName: cb?.name ?? 'الصندوق',
      generalNotes: generalNotes.trim(),
      defaultCurrencyName: defaultCurrency?.name ?? 'ريال يمني',
      defaultCurrencySymbol: defaultCurrency?.symbol ?? 'ر.ي',
      lines: validLinesSummary.validRows.map((r) => {
        const amt = Number(r.amount) || 0;
        const rate = Math.max(0.0001, Number(r.exchangeRate) || 1);
        const curObj = currencies.find((c) => c.code === r.currencyCode) ?? defaultCurrency;
        return {
          id: r.id,
          partyKindLabel: partyKindLabel(r.partyKind),
          partyName: resolvePartyName(r.partyKind, r.partyId),
          amount: amt,
          currencyCode: r.currencyCode,
          currencySymbol: curObj?.symbol ?? r.currencyCode,
          exchangeRate: rate,
          baseAmount: amt * rate,
          refInvoiceNo: Number(r.refInvoiceNo) > 0 ? Number(r.refInvoiceNo) : undefined,
          notes: r.notes.trim() || generalNotes.trim(),
        };
      }),
    });
  };

  // Group saved vouchers into batches for the archive view
  const groupedBatches = useMemo<GroupedVoucherBatch[]>(() => {
    const map = new Map<string, GroupedVoucherBatch>();
    for (const v of vouchers) {
      const key = v.batchId || v.id;
      const baseAmt = v.amount * (v.exchangeRate ?? 1);
      const existing = map.get(key);
      if (existing) {
        existing.lines.push(v);
        existing.totalBase += baseAmt;
      } else {
        map.set(key, {
          batchKey: key,
          voucherNo: v.voucherNo,
          type: v.type,
          date: v.date,
          cashboxId: v.cashboxId,
          lines: [v],
          totalBase: baseAmt,
        });
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => b.date.localeCompare(a.date) || b.voucherNo - a.voucherNo
    );
  }, [vouchers]);

  const filteredBatches = useMemo(() => {
    const q = archiveSearch.trim().toLowerCase();
    return groupedBatches.filter((b) => {
      if (archiveTypeFilter !== 'all' && b.type !== archiveTypeFilter) return false;
      if (!q) return true;
      return (
        String(b.voucherNo).includes(q) ||
        b.date.includes(q) ||
        b.lines.some(
          (l) =>
            l.partyName.toLowerCase().includes(q) ||
            l.notes.toLowerCase().includes(q) ||
            String(l.refInvoiceNo ?? '').includes(q)
        )
      );
    });
  }, [archiveSearch, archiveTypeFilter, groupedBatches]);

  const loadBatchIntoEditor = (batch: GroupedVoucherBatch) => {
    const first = batch.lines[0];
    setEditingBatchKey(batch.batchKey);
    setEditingVoucherNo(batch.voucherNo);
    setType(batch.type);
    setDate(batch.date);
    setCashboxId(batch.cashboxId);
    const firstCur = first?.currencyCode || defaultCurCode;
    const firstRate = String(first?.exchangeRate ?? defaultCurRate);
    setHeaderCurrencyCode(firstCur);
    setHeaderExchangeRate(firstRate);
    setGeneralNotes('');

    const mappedRows: DraftVoucherRow[] = batch.lines.map((v) => ({
      id: v.id,
      partyKind: v.partyKind ?? (v.type === 'receipt' ? 'customer' : 'supplier'),
      partyId: v.partyId,
      amount: String(v.amount),
      currencyCode: v.currencyCode || defaultCurCode,
      exchangeRate: String(v.exchangeRate ?? 1),
      refInvoiceNo: v.refInvoiceNo ? String(v.refInvoiceNo) : '',
      notes: v.notes,
    }));
    setRows(ensureTrailingBlank(mappedRows, batch.type, firstCur, firstRate));
    setStatusNotice(`تم تحميل السند رقم #${batch.voucherNo} للتعديل`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openPrintPreviewForBatch = (batch: GroupedVoucherBatch) => {
    const cb = selectableCashboxes.find((c) => c.id === batch.cashboxId);
    setPrintData({
      voucherNo: batch.voucherNo,
      type: batch.type,
      date: batch.date,
      cashboxName: cb?.name ?? 'الصندوق',
      generalNotes: '',
      defaultCurrencyName: defaultCurrency?.name ?? 'ريال يمني',
      defaultCurrencySymbol: defaultCurrency?.symbol ?? 'ر.ي',
      lines: batch.lines.map((v) => {
        const rate = v.exchangeRate ?? 1;
        const code = v.currencyCode || defaultCurCode;
        const curObj = currencies.find((c) => c.code === code) ?? defaultCurrency;
        return {
          id: v.id,
          partyKindLabel: partyKindLabel(v.partyKind ?? (v.type === 'receipt' ? 'customer' : 'supplier')),
          partyName: v.partyName,
          amount: v.amount,
          currencyCode: code,
          currencySymbol: curObj?.symbol ?? code,
          exchangeRate: rate,
          baseAmount: v.amount * rate,
          refInvoiceNo: v.refInvoiceNo,
          notes: v.notes,
        };
      }),
    });
  };

  // Cashbox ledger converted to system default currency (ريال يمني)
  const cashboxLedger = useMemo(() => {
    const cb = selectableCashboxes.find((c) => c.id === selectedCashboxFilter) ?? selectableCashboxes[0];
    if (!cb) return { rows: [], balance: 0, totalIn: 0, totalOut: 0 };

    type Entry = {
      id: string;
      date: string;
      source: string;
      description: string;
      inAmount: number;
      outAmount: number;
    };

    const entries: Entry[] = [
      {
        id: 'open',
        date: '2026-01-01',
        source: 'رصيد افتتاحي',
        description: `الرصيد الافتتاحي لـ ${cb.name}`,
        inAmount: cb.openingBalance,
        outAmount: 0,
      },
    ];

    for (const v of vouchers.filter((x) => !x.isDeleted && x.cashboxId === cb.id)) {
      const rate = v.exchangeRate ?? 1;
      const curSym =
        currencies.find((c) => c.code === (v.currencyCode || 'YER'))?.symbol ?? 'ر.ي';
      const baseAmount = v.amount * rate;
      const kindTag =
        v.partyKind === 'broker'
          ? ' (دلال)'
          : v.partyKind === 'customer'
          ? ' (عميل)'
          : v.partyKind === 'supplier'
          ? ' (مورد)'
          : '';
      entries.push({
        id: v.id,
        date: v.date,
        source: v.type === 'receipt' ? `سند قبض #${v.voucherNo}` : `سند صرف #${v.voucherNo}`,
        description: `${v.partyName}${kindTag} — ${v.notes}${
          rate !== 1 ? ` (${formatNum(v.amount)} ${curSym})` : ''
        }`,
        inAmount: v.type === 'receipt' ? baseAmount : 0,
        outAmount: v.type === 'payment' ? baseAmount : 0,
      });
    }

    for (const inv of invoices) {
      if (
        inv.isDeleted ||
        inv.lifecycleStatus === 'reversed' ||
        inv.lifecycleStatus === 'cancelled' ||
        inv.cashboxId !== cb.id ||
        !(inv.paid > 0)
      ) {
        continue;
      }
      const rate = inv.exchangeRate ?? 1;
      const baseAmount = inv.paid * rate;
      entries.push({
        id: `inv-paid-${inv.id}`,
        date: inv.date,
        source: `فاتورة #${inv.refNo}`,
        description: `المسلم للمورد ${inv.supplierName}`,
        inAmount: 0,
        outAmount: baseAmount,
      });
    }

    entries.sort((a, b) => a.date.localeCompare(b.date));
    let running = 0;
    let totalIn = 0;
    let totalOut = 0;
    const computedRows = entries.map((e) => {
      running += e.inAmount - e.outAmount;
      totalIn += e.inAmount;
      totalOut += e.outAmount;
      return { ...e, running };
    });

    return { rows: computedRows, balance: running, totalIn, totalOut };
  }, [selectableCashboxes, selectedCashboxFilter, vouchers, invoices, currencies]);

  // Keyboard shortcuts integration
  useShortcutAction({
    new: () => resetToNewVoucher(type),
    search: () => {
      setBottomTab('archive');
      setTimeout(() => {
        archiveSearchRef.current?.focus();
        archiveSearchRef.current?.select();
      }, 40);
    },
    post: () => handleTypeChange(type === 'receipt' ? 'payment' : 'receipt'),
    focusGrid: () => {
      const last = rows[rows.length - 1];
      if (last) amountRefs.current[last.id]?.focus();
    },
    save: () => handleSaveBatch(),
    print: () => {
      if (printData) {
        window.print();
      } else {
        openPrintPreviewForDraft();
      }
    },
    switchSubTabNext: () =>
      setBottomTab((prev) =>
        prev === 'archive' ? 'cashbox' : prev === 'cashbox' ? 'operations' : 'archive'
      ),
    switchSubTabPrev: () =>
      setBottomTab((prev) =>
        prev === 'archive' ? 'operations' : prev === 'operations' ? 'cashbox' : 'archive'
      ),
    closeModal: () => {
      if (deleteTarget) setDeleteTarget(null);
      else if (printData) setPrintData(null);
    },
  });

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      {/* Hidden Print Surface */}
      {printData && (
        <div className="hidden print-only">
          <PrintableCashVoucher {...printData} />
        </div>
      )}

      <div className="no-print space-y-4">
        {/* Status Toast */}
        {statusNotice && (
          <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2 text-xs font-semibold flex items-center justify-between border border-white/15">
            <span>{statusNotice}</span>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              className="opacity-75 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Multi-Line Voucher Workspace Card */}
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)]">
          {/* Top Header & Mode Switch */}
          <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <h1 className="text-sm font-bold flex items-center gap-2">
                  <span>
                    {editingBatchKey
                      ? `تعديل ${type === 'receipt' ? 'سند قبض' : 'سند صرف'} رقم #${editingVoucherNo}`
                      : `إنشاء ${type === 'receipt' ? 'سند قبض' : 'سند صرف'} متعدد جديد`}
                  </span>
                  <span className="font-num text-xs bg-white/15 px-2 py-0.5 font-bold">
                    #{editingVoucherNo ?? nextVoucherNumber}
                  </span>
                </h1>
                <p className="text-[11px] opacity-80 mt-0.5">
                  إدخال مباشر لعدة أطراف (عملاء، موردين، دلالين) في سند واحد مع احتساب تلقائي للعملات والتفقيط والترحيل للصندوق
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="flex items-center gap-1 p-1 bg-black/25 border border-white/15"
                title="تبديل نوع السند (F4)"
              >
                <button
                  type="button"
                  onClick={() => handleTypeChange('receipt')}
                  className={`px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    type === 'receipt'
                      ? 'bg-emerald-600 text-white'
                      : 'text-white/80 hover:text-white'
                  }`}
                >
                  سند قبض متعدد (وارد)
                </button>
                <button
                  type="button"
                  onClick={() => handleTypeChange('payment')}
                  className={`px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    type === 'payment'
                      ? 'bg-red-600 text-white'
                      : 'text-white/80 hover:text-white'
                  }`}
                >
                  سند صرف متعدد (صادر)
                </button>
              </div>

              <button
                type="button"
                onClick={() => resetToNewVoucher(type)}
                title="سند جديد فارغ (F2)"
                className="flex items-center gap-1.5 bg-white/10 hover:bg-white/20 text-white border border-white/20 px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>سند جديد</span>
                <kbd dir="ltr" className="text-[10px] font-num bg-black/25 px-1 py-0.5">
                  F2
                </kbd>
              </button>
            </div>
          </div>

          {/* Document Header Fields */}
          <div className="p-3 bg-[var(--erp-surface-2)] border-b border-[var(--erp-border-strong)] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">التاريخ</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الصندوق / المتحصل</label>
              <AutocompleteSelect
                size="sm"
                value={cashboxId}
                onChange={setCashboxId}
                options={selectableCashboxes.map((cb) => ({
                  value: cb.id,
                  label: cb.name,
                  sublabel: cb.id.startsWith('collector:') ? 'متحصل' : 'صندوق نقدي',
                }))}
              />
            </div>

            <div>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">عملة السند الافتراضية</label>
              <div className="flex gap-1">
                <div className="flex-1 min-w-0">
                  <AutocompleteSelect
                    size="sm"
                    value={headerCurrencyCode}
                    onChange={handleHeaderCurrencyChange}
                    options={currencies
                      .filter((c) => c.isActive)
                      .map((c) => ({ value: c.code, label: `${c.name} (${c.symbol})`, keywords: c.code }))}
                  />
                </div>
                <button
                  type="button"
                  onClick={applyHeaderCurrencyToAll}
                  title="تطبيق هذه العملة وسعر الصرف على جميع السطور"
                  className="px-2 border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] hover:bg-[var(--erp-surface-3)] text-[var(--erp-text-muted)] cursor-pointer shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">سعر الصرف الأساسي</label>
              <input
                type="number"
                min={0.0001}
                step="any"
                readOnly={headerCurrencyObj?.isDefault}
                value={headerExchangeRate}
                onChange={(e) => setHeaderExchangeRate(e.target.value)}
                className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 font-num font-bold read-only:bg-[var(--erp-surface-3)] focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">تصفية بالمجموعة</label>
              <AutocompleteSelect
                size="sm"
                value={partyGroupFilter}
                onChange={setPartyGroupFilter}
                options={[
                  { value: 'all', label: 'جميع المجموعات' },
                  ...customerGroups
                    .filter((g) => g.isActive)
                    .map((g) => ({ value: g.id, label: g.name, sublabel: 'مجموعة عملاء' })),
                  ...supplierGroups
                    .filter((g) => g.isActive)
                    .map((g) => ({ value: g.id, label: g.name, sublabel: 'مجموعة موردين' })),
                ]}
              />
            </div>

            <div>
              <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">البيان العام للسند</label>
              <AutocompleteInput
                size="sm"
                value={generalNotes}
                onChange={setGeneralNotes}
                suggestions={statementSuggestions}
                placeholder="بيان افتراضي للسطور الفارغة..."
                ariaLabel="البيان العام للسند"
              />
            </div>
          </div>

          {/* Multi-Line Editable Grid */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)] border-b border-[var(--erp-border-strong)]">
                <tr>
                  <th className="px-2 py-2 text-center w-10 border-l border-[var(--erp-border)]">م</th>
                  <th className="px-2 py-2 text-right w-32 border-l border-[var(--erp-border)]">جهة الحساب</th>
                  <th className="px-2 py-2 text-right min-w-[200px] border-l border-[var(--erp-border)]">
                    اسم الطرف / الحساب
                  </th>
                  <th className="px-2 py-2 text-center w-32 border-l border-[var(--erp-border)]">المبلغ</th>
                  <th className="px-2 py-2 text-center w-28 border-l border-[var(--erp-border)]">العملة</th>
                  <th className="px-2 py-2 text-center w-24 border-l border-[var(--erp-border)]">الصرف</th>
                  <th className="px-2 py-2 text-left w-32 border-l border-[var(--erp-border)]">
                    المعادل ({defaultCurrency?.symbol})
                  </th>
                  <th className="px-2 py-2 text-center w-28 border-l border-[var(--erp-border)]">مرجع فاتورة</th>
                  <th className="px-2 py-2 text-right min-w-[180px] border-l border-[var(--erp-border)]">
                    البيان / الملاحظات
                  </th>
                  <th className="px-2 py-2 text-center w-12">حذف</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => {
                  const amt = Number(row.amount) || 0;
                  const rate = Math.max(0.0001, Number(row.exchangeRate) || 1);
                  const baseEq = amt * rate;
                  const lineCurObj =
                    currencies.find((c) => c.code === row.currencyCode) ?? defaultCurrency;
                  const isBlankTrailing =
                    idx === rows.length - 1 && amt === 0 && !row.notes.trim();

                  return (
                    <tr
                      key={row.id}
                      className={`border-b border-[var(--erp-border)] transition-colors ${
                        isBlankTrailing ? 'bg-[var(--erp-surface-2)]' : 'hover:bg-[var(--erp-row-hover)]'
                      }`}
                    >
                      <td className="px-2 py-1.5 text-center font-num text-[var(--erp-text-soft)] border-l border-[var(--erp-border)]">
                        {isBlankTrailing ? '+' : idx + 1}
                      </td>

                      <td className="px-1.5 py-1 border-l border-[var(--erp-border)]">
                        <AutocompleteSelect
                          size="xs"
                          value={row.partyKind}
                          onChange={(v) =>
                            updateRow(row.id, {
                              partyKind: v as VoucherPartyKind,
                            })
                          }
                          options={[
                            { value: 'customer', label: 'عميل (آجل)' },
                            { value: 'supplier', label: 'مورد / مزارع' },
                            { value: 'broker', label: 'دلال / موظف' },
                          ]}
                        />
                      </td>

                      <td className="px-1.5 py-1 border-l border-[var(--erp-border)]">
                        <AutocompleteSelect
                          size="xs"
                          value={row.partyId}
                          onChange={(v) => updateRow(row.id, { partyId: v })}
                          options={
                            row.partyKind === 'customer'
                              ? (filteredCustomers.length > 0 ? filteredCustomers : customers).map((c) => ({
                                  value: c.id,
                                  label: `${c.name} (${c.code})`,
                                  keywords: `${c.code} ${c.name}`,
                                }))
                              : row.partyKind === 'supplier'
                              ? (filteredSuppliers.length > 0 ? filteredSuppliers : suppliers).map((s) => ({
                                  value: s.id,
                                  label: `${s.name} (${s.code})`,
                                  keywords: `${s.code} ${s.name}`,
                                }))
                              : brokers.map((b) => ({
                                  value: b.id,
                                  label: `${b.name} (${b.code}) — ${b.role}`,
                                  keywords: `${b.code} ${b.name}`,
                                }))
                          }
                        />
                      </td>

                      <td className="px-1.5 py-1 border-l border-[var(--erp-border)]">
                        <input
                          ref={(el) => {
                            amountRefs.current[row.id] = el;
                          }}
                          type="number"
                          min={0}
                          step="any"
                          value={row.amount}
                          onChange={(e) => updateRow(row.id, { amount: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              notesRefs.current[row.id]?.focus();
                            }
                          }}
                          placeholder="0"
                          className={`w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-1 text-left font-num font-bold focus:outline-none focus:border-[var(--erp-brand-border)] ${
                            type === 'receipt' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                          }`}
                        />
                      </td>

                      <td className="px-1.5 py-1 border-l border-[var(--erp-border)]">
                        <AutocompleteSelect
                          size="xs"
                          value={row.currencyCode}
                          onChange={(v) => updateRow(row.id, { currencyCode: v })}
                          options={currencies
                            .filter((c) => c.isActive || c.code === row.currencyCode)
                            .map((c) => ({ value: c.code, label: `${c.symbol} (${c.code})`, keywords: c.code }))}
                        />
                      </td>

                      <td className="px-1.5 py-1 border-l border-[var(--erp-border)]">
                        <input
                          type="number"
                          min={0.0001}
                          step="any"
                          readOnly={lineCurObj?.isDefault}
                          value={row.exchangeRate}
                          onChange={(e) => updateRow(row.id, { exchangeRate: e.target.value })}
                          className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-1.5 py-1 text-center font-num read-only:bg-[var(--erp-surface-3)] focus:outline-none focus:border-[var(--erp-brand-border)]"
                        />
                      </td>

                      <td className="px-2 py-1.5 text-left font-num font-bold text-[var(--erp-brand-text)] border-l border-[var(--erp-border)]">
                        {baseEq > 0 ? formatNum(baseEq) : '—'}
                      </td>

                      <td className="px-1.5 py-1 border-l border-[var(--erp-border)]">
                        <input
                          type="number"
                          list="voucher-invoice-refs"
                          value={row.refInvoiceNo}
                          onChange={(e) => updateRow(row.id, { refInvoiceNo: e.target.value })}
                          placeholder="اختياري"
                          className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2 py-1 text-center font-num text-xs focus:outline-none focus:border-[var(--erp-brand-border)]"
                        />
                      </td>

                      <td className="px-1.5 py-1 border-l border-[var(--erp-border)]">
                        <AutocompleteInput
                          size="xs"
                          inputRef={(el) => {
                            notesRefs.current[row.id] = el;
                          }}
                          value={row.notes}
                          onChange={(val) => updateRow(row.id, { notes: val })}
                          suggestions={statementSuggestions}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const nextRow = rows[idx + 1];
                              if (nextRow) {
                                amountRefs.current[nextRow.id]?.focus();
                              } else {
                                addBlankRowAndFocus();
                              }
                            }
                          }}
                          placeholder="تفصيل السطر..."
                          ariaLabel={`بيان السطر ${idx + 1}`}
                        />
                      </td>

                      <td className="px-1.5 py-1 text-center">
                        <button
                          type="button"
                          disabled={rows.length <= 1 || isBlankTrailing}
                          onClick={() => deleteRow(row.id)}
                          title="حذف السطر"
                          className="p-1 text-[var(--erp-text-soft)] hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <datalist id="voucher-invoice-refs">
              {invoices.map((inv) => (
                <option key={inv.id} value={inv.refNo}>
                  {inv.supplierName} — {formatDateSlash(inv.date)}
                </option>
              ))}
            </datalist>
          </div>

          {/* Grid Footer: Totals, Tafqeet & Save/Print Actions */}
          <div className="bg-[var(--erp-surface-2)] border-t border-[var(--erp-border-strong)] px-4 py-3 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <button
                  type="button"
                  onClick={addBlankRowAndFocus}
                  title="إضافة سطر جديد والتركيز على الشبكة (F6)"
                  className="flex items-center gap-1 border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] hover:bg-[var(--erp-surface-3)] text-[var(--erp-text)] px-2.5 py-1 font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة سطر</span>
                  <kbd dir="ltr" className="text-[10px] font-num bg-[var(--erp-surface-2)] border border-[var(--erp-border-strong)] px-1">
                    F6
                  </kbd>
                </button>

                <span className="text-[var(--erp-text-muted)]">
                  عدد السطور المعتمدة:{' '}
                  <strong className="font-num text-[var(--erp-brand-text)]">{validLinesSummary.count}</strong>
                </span>

                <span className="text-[var(--erp-text-soft)]">·</span>

                <span className="text-[var(--erp-text-muted)]">
                  إجمالي السند ({defaultCurrency?.symbol}):{' '}
                  <strong
                    className={`font-num text-sm ${
                      type === 'receipt' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {formatNum(validLinesSummary.totalBase)} {defaultCurrency?.symbol}
                  </strong>
                </span>

                {validLinesSummary.perCurrency.length > 1 && (
                  <>
                    <span className="text-[var(--erp-text-soft)]">·</span>
                    <span className="text-[11px] font-num text-[var(--erp-text-muted)]">
                      {validLinesSummary.perCurrency
                        .map(([code, v]) => `${formatNum(v.amount)} ${v.symbol} (${code})`)
                        .join(' + ')}
                    </span>
                  </>
                )}
              </div>

              {validLinesSummary.totalBase > 0 && (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                  فقط {tafqeet(validLinesSummary.totalBase, defaultCurrency?.name)} لا غير
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {editingBatchKey && (
                <button
                  type="button"
                  onClick={() => resetToNewVoucher(type)}
                  className="px-3 py-2 text-xs border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] hover:bg-[var(--erp-surface-3)] text-[var(--erp-text-muted)] font-semibold cursor-pointer whitespace-nowrap"
                >
                  إلغاء التعديل
                </button>
              )}

              <button
                type="button"
                onClick={openPrintPreviewForDraft}
                disabled={validLinesSummary.count === 0}
                title="معاينة وطباعة السند (F8 أو Ctrl+P)"
                className="flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white px-4 py-2 text-xs font-semibold cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>معاينة وطباعة</span>
                <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
                  F8
                </kbd>
              </button>

              <button
                type="button"
                onClick={handleSaveBatch}
                disabled={validLinesSummary.count === 0}
                title="حفظ وترحيل السند للصندوق (F9 أو Ctrl+S)"
                className="flex items-center gap-1.5 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] disabled:opacity-40 text-[var(--erp-brand-fg)] px-5 py-2 text-xs font-semibold cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {editingBatchKey
                    ? 'حفظ تعديلات السند'
                    : validLinesSummary.count > 1
                    ? 'حفظ السند المتعدد وترحيله'
                    : 'حفظ السند وترحيله'}
                </span>
                <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
                  F9
                </kbd>
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Workspace: Vouchers Archive vs Cashbox Ledger */}
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
          <div className="bg-[var(--erp-surface-3)] border-b border-[var(--erp-border-strong)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div
              className="flex items-center gap-1 p-1 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)]"
              title="التبديل بين السجل والصندوق (Alt+PgDn / Alt+PgUp)"
            >
              <button
                type="button"
                onClick={() => setBottomTab('archive')}
                className={`px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  bottomTab === 'archive'
                    ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                    : 'text-[var(--erp-text-muted)] hover:text-[var(--erp-text)]'
                }`}
              >
                سجل السندات المتعددة والمفردة ({groupedBatches.length})
              </button>
              <button
                type="button"
                onClick={() => setBottomTab('cashbox')}
                className={`px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  bottomTab === 'cashbox'
                    ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                    : 'text-[var(--erp-text-muted)] hover:text-[var(--erp-text)]'
                }`}
              >
                حركة الصندوق النقدي
              </button>
              <button
                type="button"
                onClick={() => setBottomTab('operations')}
                className={`px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  bottomTab === 'operations'
                    ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                    : 'text-[var(--erp-text-muted)] hover:text-[var(--erp-text)]'
                }`}
              >
                الورديات والجرد والتحويلات
              </button>
            </div>

            {bottomTab === 'archive' ? (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-0.5 text-xs">
                  {(
                    [
                      { id: 'all', label: 'الكل' },
                      { id: 'receipt', label: 'سندات القبض' },
                      { id: 'payment', label: 'سندات الصرف' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setArchiveTypeFilter(f.id)}
                      className={`px-2.5 py-1 font-semibold cursor-pointer whitespace-nowrap ${
                        archiveTypeFilter === f.id
                          ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                          : 'text-[var(--erp-text-muted)] hover:text-[var(--erp-text)]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--erp-text-soft)] absolute right-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    ref={archiveSearchRef}
                    type="text"
                    value={archiveSearch}
                    onChange={(e) => setArchiveSearch(e.target.value)}
                    placeholder="بحث برقم السند أو الطرف... (F3)"
                    title="التركيز على البحث (F3 أو Ctrl+F)"
                    className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] pr-8 pl-3 py-1.5 text-xs w-56 focus:outline-none focus:border-[var(--erp-brand-border)]"
                  />
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs">
                <label className="font-semibold text-[var(--erp-text-muted)]">الصندوق:</label>
                <div className="w-56">
                  <AutocompleteSelect
                    size="sm"
                    value={selectedCashboxFilter}
                    onChange={setSelectedCashboxFilter}
                    options={selectableCashboxes.map((cb) => ({ value: cb.id, label: cb.name }))}
                  />
                </div>
              </div>
            )}
          </div>

          {bottomTab === 'archive' ? (
            <div className="overflow-auto max-h-[440px]">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] sticky top-0">
                  <tr>
                    <th className="px-3 py-2.5 text-right w-24">رقم السند</th>
                    <th className="px-3 py-2.5 text-right w-28">النوع</th>
                    <th className="px-3 py-2.5 text-right w-28">التاريخ</th>
                    <th className="px-3 py-2.5 text-right w-32">الصندوق</th>
                    <th className="px-3 py-2.5 text-center w-20">السطور</th>
                    <th className="px-3 py-2.5 text-right">الأطراف والبيان</th>
                    <th className="px-3 py-2.5 text-left w-36">
                      الإجمالي ({defaultCurrency?.symbol})
                    </th>
                    <th className="px-3 py-2.5 text-center w-28">إجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBatches.map((batch) => {
                    const cbName =
                      selectableCashboxes.find((c) => c.id === batch.cashboxId)?.name ?? 'الصندوق';
                    const isMulti = batch.lines.length > 1;
                    const isEditingThis = editingBatchKey === batch.batchKey;
                    return (
                      <tr
                        key={batch.batchKey}
                        className={`border-b border-[var(--erp-border)] transition-colors ${
                          isEditingThis ? 'bg-[var(--erp-brand-soft)]' : 'hover:bg-[var(--erp-row-hover)]'
                        }`}
                      >
                        <td className="px-3 py-2.5 font-num font-bold text-[var(--erp-brand-text)]">
                          #{batch.voucherNo}
                        </td>
                        <td className="px-3 py-2.5 font-semibold whitespace-nowrap">
                          <span
                            className={
                              batch.type === 'receipt' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                            }
                          >
                            {batch.type === 'receipt'
                              ? isMulti
                                ? 'قبض متعدد'
                                : 'سند قبض'
                              : isMulti
                              ? 'صرف متعدد'
                              : 'سند صرف'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-num whitespace-nowrap">
                          {formatDateSlash(batch.date)}
                        </td>
                        <td className="px-3 py-2.5 text-[var(--erp-text-muted)]">{cbName}</td>
                        <td className="px-3 py-2.5 text-center font-num font-semibold text-[var(--erp-text-muted)]">
                          {batch.lines.length}
                        </td>
                        <td className="px-3 py-2.5 text-[var(--erp-text)]">
                          {isMulti ? (
                            <div className="space-y-0.5">
                              {batch.lines.map((l) => {
                                const curSym =
                                  currencies.find((c) => c.code === (l.currencyCode || 'YER'))
                                    ?.symbol ?? 'ر.ي';
                                return (
                                  <div key={l.id} className="text-[11px]">
                                    <span className="font-semibold text-[var(--erp-text)]">
                                      {l.partyName}
                                    </span>
                                    <span className="text-[var(--erp-text-soft)]"> · </span>
                                    <span className="font-num font-bold text-[var(--erp-brand-text)]">
                                      {formatNum(l.amount)} {curSym}
                                    </span>
                                    {l.notes && (
                                      <>
                                        <span className="text-[var(--erp-text-soft)]"> · </span>
                                        <span className="text-[var(--erp-text-muted)]">{l.notes}</span>
                                      </>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div>
                              <span className="font-semibold text-[var(--erp-text)]">
                                {batch.lines[0]?.partyName}
                              </span>
                              {batch.lines[0]?.notes && (
                                <span className="text-[var(--erp-text-muted)]"> — {batch.lines[0].notes}</span>
                              )}
                            </div>
                          )}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-left font-num font-bold ${
                            batch.type === 'receipt' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {formatNum(batch.totalBase)}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => loadBatchIntoEditor(batch)}
                              title="تحميل وتعديل السند"
                              className="p-1 text-blue-700 dark:text-blue-400 hover:opacity-80 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openPrintPreviewForBatch(batch)}
                              title="معاينة وطباعة السند"
                              className="p-1 text-emerald-700 dark:text-emerald-400 hover:opacity-80 cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(batch)}
                              title="حذف السند"
                              className="p-1 text-red-600 dark:text-red-400 hover:opacity-80 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredBatches.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-[var(--erp-text-soft)]">
                        لا توجد سندات مطابقة للبحث
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : bottomTab === 'operations' ? (
            <div className="p-4 bg-[var(--erp-bg)]">
              <CashboxOperationsPanel
                cashboxes={cashboxes}
                currencies={currencies}
                sessions={sessions}
                transfers={transfers}
                cashboxBalances={cashboxBalancesMap}
                onOpenSession={(cbId, d, notes) => onOpenCashboxSession?.(cbId, d, notes)}
                onCloseSession={(sid, counted, notes) => onCloseCashboxSession?.(sid, counted, notes)}
                onCreateTransfer={(payload) =>
                  onCreateCashboxTransfer
                    ? onCreateCashboxTransfer(payload)
                    : { ok: false, message: 'ميزة التحويل غير مفعلة' }
                }
              />
            </div>
          ) : (
            <div>
              <div className="grid grid-cols-3 border-b border-[var(--erp-border-strong)] bg-[var(--erp-surface-2)] text-xs">
                <div className="p-3 border-l border-[var(--erp-border)]">
                  <span className="text-[var(--erp-text-soft)] block">إجمالي المقبوضات (الداخل)</span>
                  <span className="text-base font-num font-bold text-emerald-700 dark:text-emerald-400">
                    {formatNum(cashboxLedger.totalIn)} {defaultCurrency?.symbol}
                  </span>
                </div>
                <div className="p-3 border-l border-[var(--erp-border)]">
                  <span className="text-[var(--erp-text-soft)] block">إجمالي المصروفات (الخارج)</span>
                  <span className="text-base font-num font-bold text-red-700 dark:text-red-400">
                    {formatNum(cashboxLedger.totalOut)} {defaultCurrency?.symbol}
                  </span>
                </div>
                <div className="p-3">
                  <span className="text-[var(--erp-text-soft)] block">الرصيد النقدي الفعلي بالصندوق</span>
                  <span className="text-base font-num font-bold text-[var(--erp-brand-text)]">
                    {formatNum(cashboxLedger.balance)} {defaultCurrency?.symbol}
                  </span>
                </div>
              </div>

              <div className="overflow-auto max-h-[400px]">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] sticky top-0">
                    <tr>
                      <th className="px-3 py-2 text-right">التاريخ</th>
                      <th className="px-3 py-2 text-right">المصدر</th>
                      <th className="px-3 py-2 text-right">البيان</th>
                      <th className="px-3 py-2 text-left">وارد (قبض)</th>
                      <th className="px-3 py-2 text-left">صادر (صرف)</th>
                      <th className="px-3 py-2 text-left">الرصيد ({defaultCurrency?.symbol})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cashboxLedger.rows.map((r) => (
                      <tr key={r.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                        <td className="px-3 py-2 font-num whitespace-nowrap">
                          {formatDateSlash(r.date)}
                        </td>
                        <td className="px-3 py-2 font-semibold text-[var(--erp-brand-text)] whitespace-nowrap">
                          {r.source}
                        </td>
                        <td className="px-3 py-2 text-[var(--erp-text-muted)]">{r.description}</td>
                        <td className="px-3 py-2 text-left font-num text-emerald-700 dark:text-emerald-400 font-semibold">
                          {r.inAmount > 0 ? formatNum(r.inAmount) : '—'}
                        </td>
                        <td className="px-3 py-2 text-left font-num text-red-700 dark:text-red-400 font-semibold">
                          {r.outAmount > 0 ? formatNum(r.outAmount) : '—'}
                        </td>
                        <td className="px-3 py-2 text-left font-num font-bold text-[var(--erp-text)]">
                          {formatNum(r.running)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Print Preview Modal */}
      {printData && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4 no-print"
          dir="rtl"
        >
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl">
            <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-3 flex items-center justify-between gap-2">
              <span className="text-sm font-bold">
                معاينة طباعة —{' '}
                {printData.type === 'receipt'
                  ? printData.lines.length > 1
                    ? 'سند قبض متعدد'
                    : 'سند قبض'
                  : printData.lines.length > 1
                  ? 'سند صرف متعدد'
                  : 'سند صرف'}{' '}
                #{printData.voucherNo}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  title="طباعة الآن (F8 أو Ctrl+P)"
                  className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة الآن</span>
                  <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
                    F8
                  </kbd>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintData(null)}
                  title="إغلاق (Esc)"
                  className="opacity-75 hover:opacity-100 p-1 cursor-pointer flex items-center gap-1 text-xs"
                >
                  <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
                    Esc
                  </kbd>
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="overflow-auto flex-1 bg-slate-200 dark:bg-slate-900 p-4">
              <div
                className="shadow-sm border border-slate-300 bg-white text-slate-900 max-w-[940px] mx-auto"
                style={{ colorScheme: 'light' }}
              >
                <PrintableCashVoucher {...printData} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print"
          dir="rtl"
        >
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] w-full max-w-sm shadow-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-[var(--erp-text)]">تأكيد حذف السند</h3>
            <p className="text-xs text-[var(--erp-text-muted)] leading-relaxed">
              هل تريد حذف{' '}
              <span className="font-bold text-red-700 dark:text-red-400">
                {deleteTarget.type === 'receipt' ? 'سند القبض' : 'سند الصرف'} رقم #
                {deleteTarget.voucherNo}
              </span>{' '}
              ({deleteTarget.lines.length} {deleteTarget.lines.length === 1 ? 'سطر' : 'سطور'})؟
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-1.5 text-xs border border-[var(--erp-border-strong)] text-[var(--erp-text-muted)] hover:bg-[var(--erp-surface-2)] cursor-pointer"
              >
                تراجع
              </button>
              <button
                type="button"
                onClick={() => {
                  const deletedNo = deleteTarget.voucherNo;
                  const deletedKey = deleteTarget.batchKey;
                  onDeleteVoucherBatch(deletedKey);
                  if (editingBatchKey === deletedKey) {
                    resetToNewVoucher(type);
                  }
                  setDeleteTarget(null);
                  setStatusNotice(`تم حذف السند رقم #${deletedNo}`);
                }}
                className="px-4 py-1.5 text-xs bg-red-600 text-white font-semibold hover:bg-red-700 cursor-pointer"
              >
                حذف نهائي
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
