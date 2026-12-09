import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  FilePlus2,
  Printer,
  RotateCcw,
  Save,
  Scale,
  Search,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  AppTab,
  BrokerEmployee,
  Cashbox,
  ChartAccount,
  ConsignmentInvoice,
  CreditCustomer,
  Currency,
  FarmerSupplier,
  JournalEntry,
  JournalEntryLine,
  JournalEntryType,
  Voucher,
} from '../types/accounting';
import { calculateInvoiceTotals, formatDateSlash, formatNum } from '../utils/format';
import { tafqeet } from '../utils/tafqeet';
import { ReportLetterhead } from './PrintableVoucher';
import { useShortcutAction } from '../utils/shortcuts';
import { AutocompleteSelect } from './ui/AutocompleteSelect';

interface JournalEntriesWorkspaceProps {
  mode: 'entry' | 'report';
  journalEntries: JournalEntry[];
  chartAccounts: ChartAccount[];
  suppliers: FarmerSupplier[];
  customers: CreditCustomer[];
  brokers: BrokerEmployee[];
  currencies: Currency[];
  invoices: ConsignmentInvoice[];
  vouchers: Voucher[];
  cashboxes: Cashbox[];
  onSaveJournalEntry: (entry: JournalEntry) => void | Promise<boolean | void>;
  onCreateJournalEntry: (entry: JournalEntry) => boolean | void;
  onReviewJournalEntry?: (id: string) => void;
  onApproveJournalEntry?: (id: string) => void;
  onTogglePostJournalEntry: (id: string) => void;
  onReverseJournalEntry?: (id: string, reason: string) => void;
  onDeleteJournalEntry: (id: string) => void;
  onChangeTab: (tab: AppTab) => void;
  onOpenInvoice: (id: string) => void;
}

const ENTRY_TYPES: JournalEntryType[] = [
  'قيد يومية',
  'قيد تسوية',
  'قيد افتتاحي',
  'قيد إقفال',
  'قيد عكسي',
];

function computeEntryTotals(entry: JournalEntry) {
  const entryRate = Number(entry.exchangeRate) || 1;
  const entryCur = entry.currencyCode || 'YER';
  let totalDebitBase = 0;
  let totalCreditBase = 0;
  let totalDebitRaw = 0;
  let totalCreditRaw = 0;
  const usedCurrencies = new Set<string>();

  for (const line of entry.lines) {
    const d = Number(line.debit) || 0;
    const c = Number(line.credit) || 0;
    const lineCur = line.currencyCode || entryCur;
    const lineRate = Number(line.exchangeRate) || entryRate;
    if (d > 0 || c > 0) {
      usedCurrencies.add(lineCur);
    }
    totalDebitRaw += d;
    totalCreditRaw += c;
    totalDebitBase += d * lineRate;
    totalCreditBase += c * lineRate;
  }
  const diffBase = Math.round((totalDebitBase - totalCreditBase) * 100) / 100;
  const isBalanced = totalDebitBase > 0 && Math.abs(diffBase) < 0.01;
  const hasMixedCurrencies = usedCurrencies.size > 1 || (usedCurrencies.size === 1 && !usedCurrencies.has(entryCur));
  return {
    totalDebitBase,
    totalCreditBase,
    totalDebitRaw,
    totalCreditRaw,
    diffBase,
    diff: diffBase,
    totalDebit: totalDebitBase,
    totalCredit: totalCreditBase,
    isBalanced,
    hasMixedCurrencies,
  };
}

interface UnifiedJournalRecord {
  id: string;
  source: 'manual' | 'invoice' | 'voucher';
  sourceId: string;
  entryNo: string;
  date: string;
  typeLabel: string;
  reference: string;
  description: string;
  currencyCode: string;
  exchangeRate: number;
  isPosted: boolean;
  lines: {
    id: string;
    accountCode: string;
    accountName: string;
    partyName?: string;
    currencyCode: string;
    exchangeRate: number;
    debit: number;
    credit: number;
    description: string;
  }[];
}

export const JournalEntriesWorkspace: React.FC<JournalEntriesWorkspaceProps> = ({
  mode,
  journalEntries,
  chartAccounts,
  suppliers,
  customers,
  brokers,
  currencies,
  invoices,
  vouchers,
  cashboxes,
  onSaveJournalEntry,
  onCreateJournalEntry,
  onReviewJournalEntry,
  onApproveJournalEntry,
  onTogglePostJournalEntry,
  onReverseJournalEntry,
  onDeleteJournalEntry,
  onChangeTab,
  onOpenInvoice,
}) => {
  const defaultCurrency = currencies.find((c) => c.isDefault) ?? currencies[0];

  const selectableAccounts = useMemo(() => {
    const sorted = [...chartAccounts].sort((a, b) => a.code.localeCompare(b.code));
    const leaves = sorted.filter((a) => !a.isGroup);
    return leaves.length > 0 ? leaves : sorted;
  }, [chartAccounts]);

  const [selectedId, setSelectedId] = useState<string>(
    journalEntries[journalEntries.length - 1]?.id ?? ''
  );

  const activeEntry = useMemo(
    () =>
      journalEntries.find((e) => e.id === selectedId) ??
      journalEntries[journalEntries.length - 1],
    [journalEntries, selectedId]
  );

  const ensureTrailingBlankLine = useCallback(
    (entry: JournalEntry): JournalEntry => {
      if (entry.isPosted) return entry;
      const last = entry.lines[entry.lines.length - 1];
      if (last && (Number(last.debit) || 0) === 0 && (Number(last.credit) || 0) === 0) {
        return entry;
      }
      const fallbackAcc = selectableAccounts[0];
      const blankLine: JournalEntryLine = {
        id: `jel-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        accountId: fallbackAcc?.id ?? '',
        accountCode: fallbackAcc?.code ?? '',
        accountName: fallbackAcc?.name ?? '',
        partyKind: 'none',
        currencyCode: entry.currencyCode || defaultCurrency?.code || 'YER',
        exchangeRate: entry.exchangeRate || 1,
        debit: 0,
        credit: 0,
        description: '',
      };
      return {
        ...entry,
        lines: [...entry.lines, blankLine],
      };
    },
    [defaultCurrency?.code, selectableAccounts]
  );

  const buildBlankEntry = useCallback((): JournalEntry => {
    const maxNo = journalEntries.reduce((m, e) => Math.max(m, e.entryNo), 1000);
    const acc1 = selectableAccounts[0];
    const acc2 = selectableAccounts[1] ?? selectableAccounts[0];
    const defCur = defaultCurrency?.code ?? 'YER';
    return {
      id: `je-${Date.now()}`,
      entryNo: maxNo + 1,
      date: new Date().toISOString().slice(0, 10),
      type: 'قيد يومية',
      currencyCode: defCur,
      exchangeRate: 1,
      reference: '',
      description: '',
      isPosted: false,
      lines: [
        {
          id: `jel-${Date.now()}-1`,
          accountId: acc1?.id ?? '',
          accountCode: acc1?.code ?? '',
          accountName: acc1?.name ?? '',
          partyKind: 'none',
          currencyCode: defCur,
          exchangeRate: 1,
          debit: 0,
          credit: 0,
          description: '',
        },
        {
          id: `jel-${Date.now()}-2`,
          accountId: acc2?.id ?? '',
          accountCode: acc2?.code ?? '',
          accountName: acc2?.name ?? '',
          partyKind: 'none',
          currencyCode: defCur,
          exchangeRate: 1,
          debit: 0,
          credit: 0,
          description: '',
        },
      ],
    };
  }, [defaultCurrency?.code, journalEntries, selectableAccounts]);

  const [draftState, setDraftState] = useState<JournalEntry>(() =>
    activeEntry ? ensureTrailingBlankLine(activeEntry) : buildBlankEntry()
  );
  const [hasChanges, setHasChanges] = useState(false);
  const [jumpNo, setJumpNo] = useState(String(activeEntry?.entryNo ?? ''));
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [reverseModalOpen, setReverseModalOpen] = useState(false);
  const [reverseReason, setReverseReason] = useState('');

  // Report filters
  const [repSearch, setRepSearch] = useState('');
  const [repFromDate, setRepFromDate] = useState('');
  const [repToDate, setRepToDate] = useState('');
  const [repTypeFilter, setRepTypeFilter] = useState<string>('all');
  const [repStatusFilter, setRepStatusFilter] = useState<'all' | 'posted' | 'draft'>('all');
  const [repAccountFilter, setRepAccountFilter] = useState<string>('all');
  const [repIncludeSystem, setRepIncludeSystem] = useState(false);
  const [repDisplayMode, setRepDisplayMode] = useState<'detailed' | 'summary'>('detailed');
  const [repPrintOpen, setRepPrintOpen] = useState(false);

  const debitInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const jumpNoRef = useRef<HTMLInputElement>(null);
  const reportSearchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (activeEntry) {
      setDraftState(ensureTrailingBlankLine(activeEntry));
      setHasChanges(false);
      setJumpNo(String(activeEntry.entryNo));
    }
  }, [activeEntry, ensureTrailingBlankLine]);

  useEffect(() => {
    if (!statusNotice) return;
    const t = setTimeout(() => setStatusNotice(null), 3200);
    return () => clearTimeout(t);
  }, [statusNotice]);

  const workingEntry = activeEntry?.isPosted ? activeEntry : draftState;
  const canModify = !workingEntry.isPosted;

  const setDraft = useCallback(
    (updater: React.SetStateAction<JournalEntry>) => {
      setDraftState((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        return ensureTrailingBlankLine(next);
      });
      setHasChanges(true);
    },
    [ensureTrailingBlankLine]
  );

  const sanitizeEntry = (entry: JournalEntry): JournalEntry => ({
    ...entry,
    lines: entry.lines.filter(
      (l) => (Number(l.debit) || 0) > 0 || (Number(l.credit) || 0) > 0
    ),
  });

  const entryTotals = useMemo(() => computeEntryTotals(workingEntry), [workingEntry]);
  const activeCurrency =
    currencies.find((c) => c.code === workingEntry.currencyCode) ?? defaultCurrency;
  const entryRate = Number(workingEntry.exchangeRate) || 1;

  const currentIdx = journalEntries.findIndex((e) => e.id === workingEntry.id);

  const handleSelectEntryByIndex = (idx: number) => {
    const target = journalEntries[idx];
    if (target) {
      setSelectedId(target.id);
    }
  };

  const handleCreateNew = () => {
    const created = buildBlankEntry();
    const accepted = onCreateJournalEntry(created);
    if (accepted === false) return;
    setSelectedId(created.id);
    setDraftState(created);
    setHasChanges(false);
    setJumpNo(String(created.entryNo));
    setStatusNotice(`تم فتح مسودة قيد جديد رقم ${created.entryNo} — أدخل السطور ثم اضغط حفظ`);
  };

  const handleSave = async () => {
    const cleaned = sanitizeEntry(workingEntry);
    const t = computeEntryTotals(cleaned);
    if (cleaned.lines.length < 2) {
      setStatusNotice('يجب أن يحتوي القيد على سطرين (مدين ودائن) على الأقل');
      return;
    }
    if (!t.isBalanced) {
      setStatusNotice(`القيد غير متوازن — الفرق: ${formatNum(Math.abs(t.diff))}`);
      return;
    }
    const savedOk = await onSaveJournalEntry(cleaned);
    if (savedOk === false) return;
    setDraftState(ensureTrailingBlankLine(cleaned));
    setHasChanges(false);
    setStatusNotice(`تم حفظ القيد رقم ${cleaned.entryNo} بنجاح`);
  };

  const handleTogglePost = async () => {
    if (!workingEntry.isPosted) {
      const cleaned = sanitizeEntry(workingEntry);
      const t = computeEntryTotals(cleaned);
      if (cleaned.lines.length < 2 || !t.isBalanced) {
        setStatusNotice('لا يمكن ترحيل قيد غير متوازن أو فارغ — تأكد من تساوي المدين والدائن');
        return;
      }
      if (hasChanges) {
        const savedOk = await onSaveJournalEntry(cleaned);
        if (savedOk === false) return;
        setHasChanges(false);
      }
    }
    onTogglePostJournalEntry(workingEntry.id);
    setStatusNotice(
      workingEntry.isPosted
        ? `تم إلغاء ترحيل القيد رقم ${workingEntry.entryNo}`
        : `تم ترحيل القيد رقم ${workingEntry.entryNo} للحسابات`
    );
  };

  const handleCancelChanges = () => {
    if (!activeEntry) return;
    setDraftState(ensureTrailingBlankLine(activeEntry));
    setHasChanges(false);
    setStatusNotice('تم التراجع عن التعديلات غير المحفوظة');
  };

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(jumpNo.trim());
    if (!num) return;
    const found = journalEntries.find((je) => je.entryNo === num);
    if (found) {
      setSelectedId(found.id);
    } else {
      setStatusNotice(`لم يتم العثور على قيد رقم ${num}`);
    }
  };

  const handleUpdateLine = (
    lineId: string,
    patch: Partial<JournalEntryLine>
  ) => {
    setDraft((prev) => ({
      ...prev,
      lines: prev.lines.map((l) => (l.id === lineId ? { ...l, ...patch } : l)),
    }));
  };

  const handleRemoveLine = (lineId: string) => {
    setDraft((prev) => ({
      ...prev,
      lines: prev.lines.filter((l) => l.id !== lineId),
    }));
  };

  const handleAutoBalance = () => {
    if (!canModify || Math.abs(entryTotals.diffBase) < 0.01) return;
    setDraft((prev) => {
      const blankIdx = prev.lines.findIndex(
        (l) => (Number(l.debit) || 0) === 0 && (Number(l.credit) || 0) === 0
      );
      const targetIdx = blankIdx >= 0 ? blankIdx : prev.lines.length - 1;
      if (targetIdx < 0) return prev;
      const targetLine = prev.lines[targetIdx];
      const targetRate = Number(targetLine.exchangeRate) || Number(prev.exchangeRate) || 1;
      const diffInTargetCur =
        Math.round((Math.abs(entryTotals.diffBase) / targetRate) * 100) / 100;
      const patched: JournalEntryLine =
        entryTotals.diffBase > 0
          ? {
              ...targetLine,
              debit: 0,
              credit: Math.round((Number(targetLine.credit || 0) + diffInTargetCur) * 100) / 100,
            }
          : {
              ...targetLine,
              credit: 0,
              debit: Math.round((Number(targetLine.debit || 0) + diffInTargetCur) * 100) / 100,
            };
      return {
        ...prev,
        lines: prev.lines.map((l, idx) => (idx === targetIdx ? patched : l)),
      };
    });
    setStatusNotice('تمت موازنة فرق القيد تلقائياً');
  };

  useShortcutAction({
    new: () => {
      if (mode === 'entry') handleCreateNew();
      else {
        onChangeTab('journalEntry');
      }
    },
    search: () => {
      if (mode === 'report') {
        reportSearchRef.current?.focus();
        reportSearchRef.current?.select();
      } else {
        jumpNoRef.current?.focus();
        jumpNoRef.current?.select();
      }
    },
    browse: () => {
      if (mode === 'entry') {
        jumpNoRef.current?.focus();
        jumpNoRef.current?.select();
      }
    },
    post: () => {
      if (mode === 'entry') handleTogglePost();
    },
    focusGrid: () => {
      if (mode !== 'entry' || !canModify) return;
      const blank =
        workingEntry.lines.find(
          (l) => (Number(l.debit) || 0) === 0 && (Number(l.credit) || 0) === 0
        ) ?? workingEntry.lines[workingEntry.lines.length - 1];
      if (blank) debitInputRefs.current[blank.id]?.focus();
    },
    save: () => {
      if (mode === 'entry' && canModify) handleSave();
    },
    balance: () => {
      if (mode === 'entry' && canModify) handleAutoBalance();
    },
    undo: () => {
      if (mode === 'entry' && hasChanges) handleCancelChanges();
    },
    delete: () => {
      if (mode === 'entry' && journalEntries.length > 1 && !workingEntry.isPosted) {
        setDeleteConfirmOpen(true);
      }
    },
    print: () => {
      if (mode === 'entry') {
        if (printPreviewOpen) window.print();
        else setPrintPreviewOpen(true);
      } else {
        if (repPrintOpen) window.print();
        else setRepPrintOpen(true);
      }
    },
    exportCsv: () => {
      if (mode === 'report') handleExportReportCSV();
    },
    first: () => {
      if (mode === 'entry' && currentIdx > 0) handleSelectEntryByIndex(0);
    },
    prev: () => {
      if (mode === 'entry' && currentIdx > 0) handleSelectEntryByIndex(currentIdx - 1);
    },
    next: () => {
      if (mode === 'entry' && currentIdx < journalEntries.length - 1) {
        handleSelectEntryByIndex(currentIdx + 1);
      }
    },
    last: () => {
      if (mode === 'entry' && currentIdx < journalEntries.length - 1) {
        handleSelectEntryByIndex(journalEntries.length - 1);
      }
    },
    switchSubTabNext: () => {
      onChangeTab(mode === 'entry' ? 'journalReport' : 'journalEntry');
    },
    switchSubTabPrev: () => {
      onChangeTab(mode === 'entry' ? 'journalReport' : 'journalEntry');
    },
    closeModal: () => {
      if (deleteConfirmOpen) setDeleteConfirmOpen(false);
      else if (printPreviewOpen) setPrintPreviewOpen(false);
      else if (repPrintOpen) setRepPrintOpen(false);
    },
  });

  // Build Unified Report Records (Manual Journal Entries + Optional Posted Invoices & Vouchers)
  const reportRecords = useMemo<UnifiedJournalRecord[]>(() => {
    const list: UnifiedJournalRecord[] = journalEntries.map((je) => {
      const cleanLines = je.lines.filter(
        (l) => (Number(l.debit) || 0) > 0 || (Number(l.credit) || 0) > 0
      );
      const jeCur = je.currencyCode || 'YER';
      const jeRate = je.exchangeRate || 1;
      return {
        id: je.id,
        source: 'manual',
        sourceId: je.id,
        entryNo: String(je.entryNo),
        date: je.date,
        typeLabel: je.type,
        reference: je.reference || '—',
        description: je.description || '—',
        currencyCode: jeCur,
        exchangeRate: jeRate,
        isPosted: je.isPosted,
        lines: cleanLines.map((l) => ({
          id: l.id,
          accountCode: l.accountCode,
          accountName: l.accountName,
          partyName: l.partyName,
          currencyCode: l.currencyCode || jeCur,
          exchangeRate: Number(l.exchangeRate) || jeRate,
          debit: Number(l.debit) || 0,
          credit: Number(l.credit) || 0,
          description: l.description,
        })),
      };
    });

    if (repIncludeSystem) {
      for (const inv of invoices) {
        if (!inv.isPosted) continue;
        const t = calculateInvoiceTotals(inv);
        if (t.grossTotal <= 0) continue;
        const invCur = inv.currencyCode || 'YER';
        const invRate = inv.exchangeRate || 1;
        const lines: UnifiedJournalRecord['lines'] = [];
        if (t.cashAmount > 0) {
          lines.push({
            id: `${inv.id}-cash`,
            accountCode: '1103',
            accountName: 'سلف وعهد الدلالين والموظفين',
            partyName: inv.repName,
            currencyCode: invCur,
            exchangeRate: invRate,
            debit: t.cashAmount,
            credit: 0,
            description: `مبيعات نقدية على الدلال — فاتورة ${inv.refNo}`,
          });
        }
        if (t.creditAmount + t.creditFees > 0) {
          lines.push({
            id: `${inv.id}-credit`,
            accountCode: '1102',
            accountName: 'ذمم العملاء (البيع الآجل)',
            currencyCode: invCur,
            exchangeRate: invRate,
            debit: t.creditAmount + t.creditFees,
            credit: 0,
            description: `مبيعات آجلة + رسوم على العملاء — فاتورة ${inv.refNo}`,
          });
        }
        const brokerCredits =
          (Number(inv.discounts) || 0) +
          (Number(inv.expenses.cashAdvance) || 0) +
          (Number(inv.paid) || 0);
        if (brokerCredits > 0) {
          lines.push({
            id: `${inv.id}-brk-cr`,
            accountCode: '1103',
            accountName: 'سلف وعهد الدلالين والموظفين',
            partyName: inv.repName,
            currencyCode: invCur,
            exchangeRate: invRate,
            debit: 0,
            credit: brokerCredits,
            description: 'خصميات ومسحوبات ومسلّم لصالح الدلال',
          });
        }
        if (t.creditFees > 0) {
          lines.push({
            id: `${inv.id}-fees-cr`,
            accountCode: '1103',
            accountName: 'سلف وعهد الدلالين والموظفين',
            partyName: inv.repName,
            currencyCode: invCur,
            exchangeRate: invRate,
            debit: 0,
            credit: t.creditFees,
            description: 'رسوم الآجل المرحلة لحساب الدلال',
          });
        }
        if (t.appliedCommission > 0) {
          lines.push({
            id: `${inv.id}-comm`,
            accountCode: '4101',
            accountName: 'إيرادات عمولة التسويق (الوكالة)',
            currencyCode: invCur,
            exchangeRate: invRate,
            debit: 0,
            credit: t.appliedCommission,
            description: `عمولة الوكالة (${inv.commissionRate}%)`,
          });
        }
        const marketExp =
          (Number(inv.expenses.bags) || 0) +
          (Number(inv.expenses.labor) || 0) +
          (Number(inv.expenses.gate) || 0) +
          (Number(inv.expenses.guard) || 0);
        if (marketExp > 0) {
          lines.push({
            id: `${inv.id}-exp`,
            accountCode: '210201',
            accountName: 'مستحقات الحمالة والأكياس والبوابة',
            currencyCode: invCur,
            exchangeRate: invRate,
            debit: 0,
            credit: marketExp,
            description: 'مصاريف الأكياس والعمال والبوابة والحراسة',
          });
        }
        if (t.remainingBalance !== 0) {
          lines.push({
            id: `${inv.id}-sup`,
            accountCode: '2101',
            accountName: 'ذمم الموردين (أمانات المزارعين)',
            partyName: inv.supplierName,
            currencyCode: invCur,
            exchangeRate: invRate,
            debit: t.remainingBalance < 0 ? Math.abs(t.remainingBalance) : 0,
            credit: t.remainingBalance > 0 ? t.remainingBalance : 0,
            description: `صافي مستحق المورد ${inv.supplierName}`,
          });
        }

        list.push({
          id: `sys-${inv.id}`,
          source: 'invoice',
          sourceId: inv.id,
          entryNo: `ف-${inv.entryNo}`,
          date: inv.date,
          typeLabel: 'قيد فاتورة مبيعات',
          reference: String(inv.refNo),
          description: `فاتورة مبيعات مورد: ${inv.supplierName} (${inv.defaultItem})`,
          currencyCode: invCur,
          exchangeRate: invRate,
          isPosted: true,
          lines,
        });
      }

      const voucherBatches = new Map<string, Voucher[]>();
      for (const v of vouchers) {
        const key = v.batchId || v.id;
        const arr = voucherBatches.get(key) ?? [];
        arr.push(v);
        voucherBatches.set(key, arr);
      }

      for (const [batchKey, batchLines] of voucherBatches.entries()) {
        const first = batchLines[0];
        const cb = cashboxes.find((c) => c.id === first.cashboxId);
        const totalBase = batchLines.reduce(
          (sum, v) => sum + v.amount * (v.exchangeRate || 1),
          0
        );
        const uniformCur = batchLines.every(
          (v) => (v.currencyCode || 'YER') === (first.currencyCode || 'YER')
        )
          ? first.currencyCode || 'YER'
          : 'YER';
        const uniformRate =
          uniformCur === (first.currencyCode || 'YER') &&
          batchLines.every((v) => (v.exchangeRate || 1) === (first.exchangeRate || 1))
            ? first.exchangeRate || 1
            : 1;
        const cashboxDisplayAmount =
          uniformRate > 0 ? Math.round((totalBase / uniformRate) * 100) / 100 : totalBase;

        const partyLines: UnifiedJournalRecord['lines'] = batchLines.map((v, idx) => {
          const vCur = v.currencyCode || 'YER';
          const vRate = v.exchangeRate || 1;
          const partyAccCode =
            v.partyKind === 'supplier'
              ? '2101'
              : v.partyKind === 'broker'
              ? '1103'
              : '1102';
          const partyAccName =
            v.partyKind === 'supplier'
              ? 'ذمم الموردين (أمانات المزارعين)'
              : v.partyKind === 'broker'
              ? 'سلف وعهد الدلالين والموظفين'
              : 'ذمم العملاء (البيع الآجل)';

          return {
            id: `${batchKey}-p-${idx}`,
            accountCode: partyAccCode,
            accountName: partyAccName,
            partyName: v.partyName,
            currencyCode: vCur,
            exchangeRate: vRate,
            debit: v.type === 'payment' ? v.amount : 0,
            credit: v.type === 'receipt' ? v.amount : 0,
            description: `${v.type === 'receipt' ? 'سند قبض من' : 'سند صرف إلى'} ${v.partyName}${
              v.notes ? ` — ${v.notes}` : ''
            }`,
          };
        });

        const cbAcc = chartAccounts.find((a) => a.id === cb?.chartAccountId);
        const cashboxLine: UnifiedJournalRecord['lines'][number] = {
          id: `${batchKey}-cb`,
          accountCode: cbAcc?.code ?? '110101',
          accountName: cbAcc?.name ?? cb?.name ?? 'الصندوق الرئيسي للوكالة',
          currencyCode: uniformCur,
          exchangeRate: uniformRate,
          debit: first.type === 'receipt' ? cashboxDisplayAmount : 0,
          credit: first.type === 'payment' ? cashboxDisplayAmount : 0,
          description:
            batchLines.length > 1
              ? `${first.type === 'receipt' ? 'قبض متعدد' : 'صرف متعدد'} (${batchLines.length} أطراف)`
              : first.notes,
        };

        const lines: UnifiedJournalRecord['lines'] =
          first.type === 'receipt' ? [cashboxLine, ...partyLines] : [...partyLines, cashboxLine];

        const partiesSummary =
          batchLines.length > 1
            ? `${batchLines.length} أطراف (${batchLines.map((x) => x.partyName).slice(0, 2).join('، ')}${
                batchLines.length > 2 ? '...' : ''
              })`
            : `${first.partyName} — ${first.notes}`;

        list.push({
          id: `sys-${batchKey}`,
          source: 'voucher',
          sourceId: first.id,
          entryNo: `س-${first.voucherNo}`,
          date: first.date,
          typeLabel: first.type === 'receipt' ? 'قيد سند قبض' : 'قيد سند صرف',
          reference: String(first.voucherNo),
          description: `${
            first.type === 'receipt'
              ? batchLines.length > 1
                ? 'سند قبض متعدد:'
                : 'قبض من'
              : batchLines.length > 1
              ? 'سند صرف متعدد:'
              : 'صرف إلى'
          } ${partiesSummary}`,
          currencyCode: uniformCur,
          exchangeRate: uniformRate,
          isPosted: true,
          lines,
        });
      }
    }

    return list.sort((a, b) => b.date.localeCompare(a.date) || b.entryNo.localeCompare(a.entryNo));
  }, [cashboxes, chartAccounts, invoices, journalEntries, repIncludeSystem, vouchers]);

  const filteredReportRecords = useMemo(() => {
    const q = repSearch.trim().toLowerCase();
    return reportRecords.filter((rec) => {
      if (repFromDate && rec.date < repFromDate) return false;
      if (repToDate && rec.date > repToDate) return false;
      if (repTypeFilter !== 'all' && rec.typeLabel !== repTypeFilter) return false;
      if (repStatusFilter === 'posted' && !rec.isPosted) return false;
      if (repStatusFilter === 'draft' && rec.isPosted) return false;
      if (repAccountFilter !== 'all') {
        const acc = chartAccounts.find((a) => a.id === repAccountFilter);
        if (acc && !rec.lines.some((l) => l.accountCode === acc.code)) return false;
      }
      if (q) {
        const hit =
          rec.entryNo.toLowerCase().includes(q) ||
          rec.reference.toLowerCase().includes(q) ||
          rec.description.toLowerCase().includes(q) ||
          rec.lines.some(
            (l) =>
              l.accountName.toLowerCase().includes(q) ||
              l.accountCode.toLowerCase().includes(q) ||
              (l.partyName ?? '').toLowerCase().includes(q) ||
              l.description.toLowerCase().includes(q)
          );
        if (!hit) return false;
      }
      return true;
    });
  }, [
    chartAccounts,
    repAccountFilter,
    repFromDate,
    repSearch,
    repStatusFilter,
    repToDate,
    repTypeFilter,
    reportRecords,
  ]);

  const reportSummary = useMemo(() => {
    let totalDebitBase = 0;
    let totalCreditBase = 0;
    let postedCount = 0;
    for (const rec of filteredReportRecords) {
      if (rec.isPosted) postedCount += 1;
      for (const l of rec.lines) {
        const lineRate = l.exchangeRate || rec.exchangeRate || 1;
        totalDebitBase += l.debit * lineRate;
        totalCreditBase += l.credit * lineRate;
      }
    }
    return {
      count: filteredReportRecords.length,
      postedCount,
      totalDebitBase,
      totalCreditBase,
    };
  }, [filteredReportRecords]);

  const handleExportReportCSV = () => {
    const headers = [
      'رقم القيد',
      'التاريخ',
      'نوع القيد',
      'المرجع',
      'كود الحساب',
      'اسم الحساب',
      'الطرف',
      'مدين',
      'دائن',
      'عملة السطر',
      'سعر الصرف',
      'مدين (ر.ي)',
      'دائن (ر.ي)',
      'البيان',
      'الحالة',
    ];
    const rows: string[] = [];
    for (const rec of filteredReportRecords) {
      for (const l of rec.lines) {
        const lineRate = l.exchangeRate || rec.exchangeRate || 1;
        const lineCur = l.currencyCode || rec.currencyCode || 'YER';
        rows.push(
          [
            rec.entryNo,
            rec.date,
            rec.typeLabel,
            rec.reference,
            l.accountCode,
            `"${l.accountName}"`,
            `"${l.partyName ?? ''}"`,
            l.debit,
            l.credit,
            lineCur,
            lineRate,
            l.debit * lineRate,
            l.credit * lineRate,
            `"${(l.description || rec.description).replace(/"/g, '""')}"`,
            rec.isPosted ? 'مرحل' : 'مسودة',
          ].join(',')
        );
      }
    }
    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'journal-entries-report.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const renderSingleEntryPrintable = () => {
    const clean = sanitizeEntry(workingEntry);
    const t = computeEntryTotals(clean);
    const curSymbol = activeCurrency?.symbol ?? 'ر.ي';
    const curName = activeCurrency?.name ?? 'ريال يمني';

    return (
      <div className="bg-white text-slate-900 p-5 w-full max-w-[960px] mx-auto text-xs print-portrait-page" dir="rtl">
        <ReportLetterhead />

        <div className="flex flex-col items-center justify-center mb-3">
          <div className="border border-slate-600 rounded px-16 py-1 bg-white">
            <h2 className="text-[14px] font-bold text-slate-900">
              {clean.type} رقم {clean.entryNo}
            </h2>
          </div>
          <div className="mt-1 text-[11px] font-semibold text-slate-700">
            التاريخ: <span className="font-num">{formatDateSlash(clean.date)}</span>
            {' · '}العملة: {curName} ({curSymbol})
            {entryRate !== 1 ? ` · سعر الصرف: ${formatNum(entryRate)}` : ''}
            {clean.reference ? ` · المرجع: ${clean.reference}` : ''}
            {' · '}الحالة: {clean.isPosted ? 'مرحل' : 'مسودة'}
          </div>
        </div>

        <div className="border border-slate-400 bg-[#F8FAFC] px-3 py-2 mb-3 text-xs">
          <span className="font-bold text-[#0F294A] ml-2">البيان العام:</span>
          <span>{clean.description || '—'}</span>
        </div>

        <table className="w-full border-collapse border border-slate-500 text-[11px] mb-3">
          <thead>
            <tr className="bg-[#DDE4EE] text-slate-900">
              <th className="border border-slate-500 px-2 py-1.5 text-center w-9">م</th>
              <th className="border border-slate-500 px-2 py-1.5 text-center w-22">رقم الحساب</th>
              <th className="border border-slate-500 px-2 py-1.5 text-right">اسم الحساب</th>
              <th className="border border-slate-500 px-2 py-1.5 text-right">الطرف</th>
              <th className="border border-slate-500 px-2 py-1.5 text-center w-20">العملة</th>
              <th className="border border-slate-500 px-2 py-1.5 text-left w-24">مدين</th>
              <th className="border border-slate-500 px-2 py-1.5 text-left w-24">دائن</th>
              <th className="border border-slate-500 px-2 py-1.5 text-left w-28">المعادل (ر.ي)</th>
              <th className="border border-slate-500 px-2 py-1.5 text-right">البيان</th>
            </tr>
          </thead>
          <tbody>
            {clean.lines.map((line, idx) => {
              const lCur = line.currencyCode || clean.currencyCode || 'YER';
              const lRate = Number(line.exchangeRate) || entryRate;
              const lSym = currencies.find((c) => c.code === lCur)?.symbol ?? lCur;
              const baseAmt = ((Number(line.debit) || 0) + (Number(line.credit) || 0)) * lRate;
              return (
                <tr key={line.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-[#F3F6FA]'}>
                  <td className="border border-slate-400 px-2 py-1.5 text-center font-num">{idx + 1}</td>
                  <td className="border border-slate-400 px-2 py-1.5 text-center font-num font-semibold">
                    {line.accountCode}
                  </td>
                  <td className="border border-slate-400 px-2 py-1.5 font-medium">{line.accountName}</td>
                  <td className="border border-slate-400 px-2 py-1.5 text-slate-700">
                    {line.partyName || '—'}
                  </td>
                  <td className="border border-slate-400 px-1.5 py-1.5 text-center font-num">
                    {lSym}
                    {lRate !== 1 && <span className="block text-[9px] text-slate-500">×{formatNum(lRate)}</span>}
                  </td>
                  <td className="border border-slate-400 px-2 py-1.5 text-left font-num font-bold text-[#0F294A]">
                    {line.debit > 0 ? formatNum(line.debit) : '—'}
                  </td>
                  <td className="border border-slate-400 px-2 py-1.5 text-left font-num font-bold text-emerald-700">
                    {line.credit > 0 ? formatNum(line.credit) : '—'}
                  </td>
                  <td className="border border-slate-400 px-2 py-1.5 text-left font-num font-semibold text-slate-800">
                    {formatNum(baseAmt)}
                  </td>
                  <td className="border border-slate-400 px-2 py-1.5 text-slate-700">
                    {line.description || '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="bg-[#DDE4EE] font-bold text-slate-900">
              <td colSpan={5} className="border border-slate-500 px-2 py-1.5 text-right">
                الإجمالي بالأساسية · فقط:{' '}
                {tafqeet(t.totalDebitBase, defaultCurrency?.name ?? 'ريال يمني')}
              </td>
              <td className="border border-slate-500 px-2 py-1.5 text-left font-num">
                {formatNum(t.totalDebitBase)} ر.ي
              </td>
              <td className="border border-slate-500 px-2 py-1.5 text-left font-num">
                {formatNum(t.totalCreditBase)} ر.ي
              </td>
              <td colSpan={2} className="border border-slate-500 px-2 py-1.5 text-center text-[10px]">
                {t.isBalanced ? 'قيد متوازن 100%' : `فرق: ${formatNum(Math.abs(t.diffBase))} ر.ي`}
              </td>
            </tr>
          </tfoot>
        </table>

        <div className="flex justify-between items-center mt-8 pt-3 border-t border-slate-400 text-slate-700">
          <div>إعداد المحاسب: ....................</div>
          <div>المراجعة: ....................</div>
          <div>الاعتماد: ....................</div>
        </div>
      </div>
    );
  };

  const renderReportPrintable = () => {
    return (
      <div className="bg-white text-slate-900 p-4 w-full max-w-[1200px] mx-auto text-[11px] print-landscape-page" dir="rtl">
        <ReportLetterhead />

        <div className="flex flex-col items-center justify-center mb-3">
          <div className="border border-slate-600 rounded px-16 py-1 bg-white">
            <h2 className="text-[14px] font-bold text-slate-900">تقرير القيود المحاسبية</h2>
          </div>
          {(repFromDate || repToDate) && (
            <div className="mt-1 text-[11px] font-bold text-slate-700">
              للفترة : <span className="font-num">{repFromDate ? formatDateSlash(repFromDate) : 'البداية'} - {repToDate ? formatDateSlash(repToDate) : 'النهاية'}</span>
            </div>
          )}
        </div>

        <table className="w-full border-collapse border border-slate-500 text-[10px]">
          <thead>
            <tr className="bg-[#DDE4EE] text-slate-900 font-bold">
              <th className="border border-slate-500 px-1.5 py-1.5 text-center">رقم القيد</th>
              <th className="border border-slate-500 px-1.5 py-1.5 text-center">التاريخ</th>
              <th className="border border-slate-500 px-1.5 py-1.5 text-center">النوع</th>
              <th className="border border-slate-500 px-1.5 py-1.5 text-center">كود الحساب</th>
              <th className="border border-slate-500 px-1.5 py-1.5 text-right">الحساب</th>
              <th className="border border-slate-500 px-1.5 py-1.5 text-right">الطرف</th>
              <th className="border border-slate-500 px-1.5 py-1.5 text-left">مدين (ر.ي)</th>
              <th className="border border-slate-500 px-1.5 py-1.5 text-left">دائن (ر.ي)</th>
              <th className="border border-slate-500 px-1.5 py-1.5 text-right">البيان</th>
              <th className="border border-slate-500 px-1.5 py-1.5 text-center">الحالة</th>
            </tr>
          </thead>
          <tbody>
            {filteredReportRecords.map((rec) => {
              return rec.lines.map((l, idx) => {
                const lineRate = l.exchangeRate || rec.exchangeRate || 1;
                const lineCur = l.currencyCode || rec.currencyCode || 'YER';
                return (
                  <tr key={`${rec.id}-${l.id}`} className={idx === 0 ? 'bg-white' : 'bg-[#F8FAFC]'}>
                    <td className="border border-slate-400 px-1.5 py-1 text-center font-num font-bold">
                      {idx === 0 ? rec.entryNo : ''}
                    </td>
                    <td className="border border-slate-400 px-1.5 py-1 text-center font-num">
                      {idx === 0 ? formatDateSlash(rec.date) : ''}
                    </td>
                    <td className="border border-slate-400 px-1.5 py-1 text-center">
                      {idx === 0 ? rec.typeLabel : ''}
                    </td>
                    <td className="border border-slate-400 px-1.5 py-1 text-center font-num">
                      {l.accountCode}
                    </td>
                    <td className="border border-slate-400 px-1.5 py-1 font-medium">{l.accountName}</td>
                    <td className="border border-slate-400 px-1.5 py-1">{l.partyName || '—'}</td>
                    <td className="border border-slate-400 px-1.5 py-1 text-left font-num font-semibold">
                      {l.debit > 0 ? formatNum(l.debit * lineRate) : '—'}
                      {l.debit > 0 && lineCur !== 'YER' && (
                        <span className="block text-[9px] text-slate-500 font-normal">
                          ({formatNum(l.debit)} {lineCur})
                        </span>
                      )}
                    </td>
                    <td className="border border-slate-400 px-1.5 py-1 text-left font-num font-semibold">
                      {l.credit > 0 ? formatNum(l.credit * lineRate) : '—'}
                      {l.credit > 0 && lineCur !== 'YER' && (
                        <span className="block text-[9px] text-slate-500 font-normal">
                          ({formatNum(l.credit)} {lineCur})
                        </span>
                      )}
                    </td>
                    <td className="border border-slate-400 px-1.5 py-1">
                      {l.description || rec.description}
                    </td>
                    <td className="border border-slate-400 px-1.5 py-1 text-center">
                      {idx === 0 ? (rec.isPosted ? 'مرحل' : 'مسودة') : ''}
                    </td>
                  </tr>
                );
              });
            })}
          </tbody>
          <tfoot>
            <tr className="bg-[#DDE4EE] font-bold text-slate-900">
              <td colSpan={6} className="border border-slate-500 px-2 py-1.5 text-center">
                الإجمالي العام ({reportSummary.count} قيد)
              </td>
              <td className="border border-slate-500 px-1.5 py-1.5 text-left font-num">
                {formatNum(reportSummary.totalDebitBase)}
              </td>
              <td className="border border-slate-500 px-1.5 py-1.5 text-left font-num">
                {formatNum(reportSummary.totalCreditBase)}
              </td>
              <td colSpan={2} className="border border-slate-500 px-2 py-1.5 text-center">
                متوازن بالريال اليمني
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    );
  };

  return (
    <div className="max-w-[1600px] mx-auto px-3 lg:px-5 py-3 space-y-3">
      {/* Print-only output */}
      <div className="hidden print-only" style={{ colorScheme: 'light' }}>
        {mode === 'entry' ? renderSingleEntryPrintable() : renderReportPrintable()}
      </div>

      {/* Top Section Switcher Bar */}
      <div className="no-print bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-bold text-[var(--erp-brand-text)]">
            {mode === 'entry' ? 'شاشة إدخال القيود المحاسبية' : 'تقرير القيود المحاسبية'}
          </h1>
          <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
            {mode === 'entry'
              ? 'تسجيل قيود اليومية والتسوية والافتتاحية بنظام القيد المزدوج مع التحرير المباشر وموازنة الحسابات'
              : 'استعراض ومراجعة وتصفية جميع القيود المحاسبية والقيود الآلية للفواتير والسندات وطباعتها'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[var(--erp-surface-2)] border border-[var(--erp-border)] text-xs">
          <button
            type="button"
            onClick={() => onChangeTab('journalEntry')}
            className={`px-4 py-1.5 font-semibold cursor-pointer whitespace-nowrap ${
              mode === 'entry'
                ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                : 'text-[var(--erp-text-muted)] hover:bg-[var(--erp-surface)] hover:text-[var(--erp-text)]'
            }`}
          >
            شاشة إدخال القيود
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('journalReport')}
            className={`px-4 py-1.5 font-semibold cursor-pointer whitespace-nowrap ${
              mode === 'report'
                ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                : 'text-[var(--erp-text-muted)] hover:bg-[var(--erp-surface)] hover:text-[var(--erp-text)]'
            }`}
          >
            تقرير القيود
          </button>
        </div>
      </div>

      {mode === 'entry' ? (
        /* ================= JOURNAL ENTRY SCREEN ================= */
        <div className="no-print bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] shadow-sm overflow-hidden">
          <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3 text-xs">
              <span className="font-bold text-sm">قيد محاسبي</span>
              <span className="opacity-50">·</span>
              <span className="font-num opacity-90">رقم {workingEntry.entryNo}</span>
              <span className="opacity-50">·</span>
              <span
                className={`font-semibold ${
                  workingEntry.isReversed
                    ? 'text-red-300'
                    : workingEntry.isPosted
                    ? 'text-emerald-300'
                    : workingEntry.lifecycleStatus === 'approved'
                    ? 'text-sky-200'
                    : workingEntry.lifecycleStatus === 'review'
                    ? 'text-indigo-200'
                    : 'text-amber-300'
                }`}
              >
                {workingEntry.isReversed
                  ? 'معكوس بقيد عكسي'
                  : workingEntry.isPosted
                  ? 'مرحل في الحسابات'
                  : workingEntry.lifecycleStatus === 'approved'
                  ? 'معتمد (جاهز للترحيل)'
                  : workingEntry.lifecycleStatus === 'review'
                  ? 'قيد المراجعة'
                  : 'مسودة (قابل للتحرير المباشر)'}
              </span>
              {hasChanges && !workingEntry.isPosted && (
                <>
                  <span className="opacity-50">·</span>
                  <span className="text-amber-200 font-semibold">تعديلات غير محفوظة</span>
                </>
              )}
            </div>

            {statusNotice && (
              <div className="text-xs bg-white/15 px-3 py-0.5 text-emerald-200 font-medium">
                {statusNotice}
              </div>
            )}
          </div>

          <div className="flex flex-col xl:flex-row">
            {/* Right Navigation & Action Rail */}
            <aside className="xl:w-32 shrink-0 bg-[var(--erp-surface-3)] border-b xl:border-b-0 xl:border-l border-[var(--erp-border-strong)] p-2 flex xl:flex-col flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => handleSelectEntryByIndex(0)}
                disabled={currentIdx <= 0}
                title="القيد الأول (Alt+Home)"
                className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] disabled:opacity-45 border border-[var(--erp-border-strong)] text-[var(--erp-text)] cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
              >
                <ChevronsRight className="w-3.5 h-3.5" />
                الأول
              </button>
              <button
                type="button"
                onClick={() => handleSelectEntryByIndex(currentIdx - 1)}
                disabled={currentIdx <= 0}
                title="القيد السابق (Alt+→)"
                className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] disabled:opacity-45 border border-[var(--erp-border-strong)] text-[var(--erp-text)] cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
              >
                <ChevronRight className="w-3.5 h-3.5" />
                السابق
              </button>
              <button
                type="button"
                onClick={() => handleSelectEntryByIndex(currentIdx + 1)}
                disabled={currentIdx >= journalEntries.length - 1}
                title="القيد التالي (Alt+←)"
                className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] disabled:opacity-45 border border-[var(--erp-border-strong)] text-[var(--erp-text)] cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
              >
                التالي
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleSelectEntryByIndex(journalEntries.length - 1)}
                disabled={currentIdx >= journalEntries.length - 1}
                title="القيد الأخير (Alt+End)"
                className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] disabled:opacity-45 border border-[var(--erp-border-strong)] text-[var(--erp-text)] cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
              >
                <ChevronsLeft className="w-3.5 h-3.5" />
                الأخير
              </button>

              <form onSubmit={handleJumpSubmit} className="w-24 xl:w-full">
                <input
                  ref={jumpNoRef}
                  type="text"
                  value={jumpNo}
                  onChange={(e) => setJumpNo(e.target.value)}
                  title="أدخل رقم القيد واضغط Enter للانتقال (F3 / F7)"
                  className="w-full bg-[var(--erp-input-bg)] border border-[var(--erp-border-strong)] px-1.5 py-1 text-xs text-center font-num font-bold text-[var(--erp-brand-text)] focus:outline-none focus:border-[var(--erp-brand-border)]"
                />
              </form>

              <div className="hidden xl:block border-t border-[var(--erp-border-strong)] my-0.5" />

              <button
                type="button"
                onClick={handleCreateNew}
                title="إنشاء قيد محاسبي جديد (F2)"
                className="flex items-center justify-between gap-1 px-2 py-1.5 text-xs font-medium bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] border border-[var(--erp-border-strong)] text-[var(--erp-text)] cursor-pointer whitespace-nowrap"
              >
                <span className="flex items-center gap-1">
                  <FilePlus2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  قيد جديد
                </span>
                <kbd dir="ltr" className="text-[10px] font-num text-[var(--erp-text-soft)]">F2</kbd>
              </button>

              <button
                type="button"
                onClick={handleSave}
                disabled={!hasChanges || workingEntry.isPosted}
                title="حفظ القيد (F9 أو Ctrl+S)"
                className={`flex items-center justify-between gap-1 px-2 py-1.5 text-xs font-semibold border cursor-pointer disabled:cursor-not-allowed whitespace-nowrap ${
                  hasChanges && !workingEntry.isPosted
                    ? 'bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] border-[var(--erp-brand)]'
                    : 'bg-[var(--erp-surface)] text-[var(--erp-text-soft)] border-[var(--erp-border-strong)] opacity-60'
                }`}
              >
                <span className="flex items-center gap-1">
                  <Save className="w-3.5 h-3.5" />
                  حفظ
                </span>
                <kbd dir="ltr" className={`text-[10px] font-num ${hasChanges && !workingEntry.isPosted ? 'opacity-80' : 'text-[var(--erp-text-soft)]'}`}>
                  F9
                </kbd>
              </button>

              {!workingEntry.isPosted && !workingEntry.isReversed && (workingEntry.lifecycleStatus ?? 'draft') === 'draft' && onReviewJournalEntry && (
                <button
                  type="button"
                  onClick={() => onReviewJournalEntry(workingEntry.id)}
                  title="إرسال القيد للمراجعة"
                  className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 border border-indigo-400 dark:border-indigo-700 text-indigo-900 dark:text-indigo-200 cursor-pointer whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  مراجعة
                </button>
              )}

              {!workingEntry.isPosted && !workingEntry.isReversed && (workingEntry.lifecycleStatus === 'draft' || workingEntry.lifecycleStatus === 'review') && onApproveJournalEntry && (
                <button
                  type="button"
                  onClick={() => onApproveJournalEntry(workingEntry.id)}
                  title="اعتماد القيد قبل الترحيل (Maker-Checker)"
                  className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium bg-blue-50 dark:bg-sky-950/40 hover:bg-blue-100 border border-blue-400 dark:border-sky-700 text-blue-900 dark:text-sky-200 cursor-pointer whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  اعتماد
                </button>
              )}

              <button
                type="button"
                onClick={handleTogglePost}
                title="ترحيل / إلغاء ترحيل القيد (F4 أو Ctrl+Enter)"
                className={`flex items-center justify-between gap-1 px-2 py-1.5 text-xs font-medium border cursor-pointer whitespace-nowrap ${
                  workingEntry.isPosted
                    ? 'bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-950/60 border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                    : 'bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 border-emerald-400 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                }`}
              >
                {workingEntry.isPosted ? (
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

              {workingEntry.isPosted && !workingEntry.isReversed && onReverseJournalEntry && (
                <button
                  type="button"
                  onClick={() => {
                    setReverseReason('');
                    setReverseModalOpen(true);
                  }}
                  title="عكس القيد بقيد عكسي معتمد"
                  className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/60 border border-red-300 dark:border-red-700 text-red-800 dark:text-red-300 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  قيد عكسي
                </button>
              )}

              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(true)}
                disabled={journalEntries.length <= 1 || workingEntry.isPosted}
                title="حذف القيد (Shift+Delete أو Alt+Delete)"
                className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-medium bg-[var(--erp-surface)] hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-700 dark:hover:text-red-400 disabled:opacity-45 border border-[var(--erp-border-strong)] text-[var(--erp-text)] cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                حذف
              </button>

              <button
                type="button"
                onClick={() => setPrintPreviewOpen(true)}
                title="طباعة القيد (F8 أو Ctrl+P)"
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
                onClick={handleCancelChanges}
                disabled={!hasChanges}
                title="تراجع عن التعديلات (Alt+Z)"
                className="flex items-center justify-between gap-1 px-2 py-1.5 text-xs font-medium bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] disabled:opacity-45 border border-[var(--erp-border-strong)] text-[var(--erp-text)] cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
              >
                <span className="flex items-center gap-1">
                  <Undo2 className="w-3.5 h-3.5" />
                  تراجع
                </span>
                <kbd dir="ltr" className="text-[10px] font-num text-[var(--erp-text-soft)]">Alt+Z</kbd>
              </button>
            </aside>

            {/* Main Entry Workspace */}
            <div className="flex-1 min-w-0 p-3 space-y-3 bg-[var(--erp-surface-2)]">
              {/* Master Header Fields */}
              <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3 grid grid-cols-1 md:grid-cols-12 gap-2.5 text-xs">
                <div className="md:col-span-2">
                  <label className="block text-[var(--erp-text-muted)] font-semibold mb-1">رقم القيد</label>
                  <input
                    type="number"
                    readOnly={!canModify}
                    value={workingEntry.entryNo}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, entryNo: Number(e.target.value) || 0 }))
                    }
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-surface-2)] px-2.5 py-1.5 font-num font-bold text-[var(--erp-brand-text)] focus:outline-none focus:border-[var(--erp-brand-border)]"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-[var(--erp-text-muted)] font-semibold mb-1">التاريخ</label>
                  <input
                    type="date"
                    readOnly={!canModify}
                    value={workingEntry.date}
                    onChange={(e) => setDraft((p) => ({ ...p, date: e.target.value }))}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-[var(--erp-text-muted)] font-semibold mb-1">نوع القيد</label>
                  <AutocompleteSelect
                    size="sm"
                    disabled={!canModify}
                    value={workingEntry.type}
                    onChange={(val) =>
                      setDraft((p) => ({ ...p, type: val as JournalEntryType }))
                    }
                    options={ENTRY_TYPES.map((t) => ({ value: t, label: t }))}
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-[var(--erp-text-muted)] font-semibold mb-1">العملة الافتراضية للقيد</label>
                  <AutocompleteSelect
                    size="sm"
                    disabled={!canModify}
                    value={workingEntry.currencyCode}
                    onChange={(val) => {
                      const nextCur = currencies.find((c) => c.code === val);
                      if (!nextCur) return;
                      setDraft((p) => {
                        const prevCode = p.currencyCode || defaultCurrency?.code || 'YER';
                        return {
                          ...p,
                          currencyCode: nextCur.code,
                          exchangeRate: nextCur.exchangeRate,
                          lines: p.lines.map((l) =>
                            !l.currencyCode ||
                            l.currencyCode === prevCode ||
                            ((Number(l.debit) || 0) === 0 && (Number(l.credit) || 0) === 0)
                              ? {
                                  ...l,
                                  currencyCode: nextCur.code,
                                  exchangeRate: nextCur.exchangeRate,
                                }
                              : l
                          ),
                        };
                      });
                    }}
                    options={currencies
                      .filter((c) => c.isActive || c.code === workingEntry.currencyCode)
                      .map((c) => ({
                        value: c.code,
                        label: `${c.name} (${c.symbol})`,
                        keywords: `${c.code} ${c.name} ${c.symbol}`,
                      }))}
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-[var(--erp-text-muted)] font-semibold mb-1">سعر الصرف الافتراضي</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0.0001}
                    readOnly={!canModify || workingEntry.currencyCode === defaultCurrency?.code}
                    value={workingEntry.exchangeRate}
                    onChange={(e) => {
                      const nextRate = Math.max(0.0001, Number(e.target.value) || 1);
                      setDraft((p) => ({
                        ...p,
                        exchangeRate: nextRate,
                        lines: p.lines.map((l) =>
                          !l.currencyCode || l.currencyCode === p.currencyCode
                            ? { ...l, exchangeRate: nextRate }
                            : l
                        ),
                      }));
                    }}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 font-num text-center read-only:bg-[var(--erp-surface-2)] focus:outline-none focus:border-[var(--erp-brand-border)]"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-[var(--erp-text-muted)] font-semibold mb-1">رقم المرجع / المستند</label>
                  <input
                    type="text"
                    readOnly={!canModify}
                    placeholder="مثال: EXP-201"
                    value={workingEntry.reference}
                    onChange={(e) => setDraft((p) => ({ ...p, reference: e.target.value }))}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                  />
                </div>

                <div className="md:col-span-12">
                  <label className="block text-[var(--erp-text-muted)] font-semibold mb-1">البيان العام للقيد</label>
                  <input
                    type="text"
                    readOnly={!canModify}
                    placeholder="وصف مختصر وشامل للعملية المالية..."
                    value={workingEntry.description}
                    onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-1.5 focus:outline-none focus:border-[var(--erp-brand-border)]"
                  />
                </div>
              </div>

              {/* Direct Double-Entry Lines Grid */}
              <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
                <div className="bg-[var(--erp-surface-2)] border-b border-[var(--erp-border-strong)] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-xs font-bold text-[var(--erp-brand-text)]">
                      تفاصيل سطور القيد (المدين والدائن)
                    </h2>
                    {canModify && !entryTotals.isBalanced && Math.abs(entryTotals.diffBase) > 0 && (
                      <button
                        type="button"
                        onClick={handleAutoBalance}
                        title="موازنة الفرق تلقائياً (F10)"
                        className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-amber-100 dark:bg-amber-950/50 hover:bg-amber-200 dark:hover:bg-amber-900/60 border border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200 cursor-pointer"
                      >
                        <Scale className="w-3 h-3" />
                        موازنة الفرق ({formatNum(Math.abs(entryTotals.diffBase))} ر.ي)
                        <kbd dir="ltr" className="text-[10px] font-num opacity-75 mr-1">F10</kbd>
                      </button>
                    )}
                  </div>
                  <span className="text-[11px] text-[var(--erp-text-soft)]">
                    التحرير مباشر في الشبكة مع اختيار العملة وسعر الصرف لكل سطر — يُضاف سطر جديد تلقائياً
                  </span>
                </div>

                <div className="overflow-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
                      <tr>
                        <th className="border-l border-white/15 px-2 py-2 text-center w-9">م</th>
                        <th className="border-l border-white/15 px-2 py-2 text-right min-w-[210px]">
                          الحساب (من دليل الحسابات)
                        </th>
                        <th className="border-l border-white/15 px-2 py-2 text-right w-44">
                          الطرف / الحساب الفرعي
                        </th>
                        <th className="border-l border-white/15 px-2 py-2 text-center w-24">
                          العملة
                        </th>
                        <th className="border-l border-white/15 px-2 py-2 text-center w-20">
                          س.الصرف
                        </th>
                        <th className="border-l border-white/15 px-2 py-2 text-center w-24">
                          مدين
                        </th>
                        <th className="border-l border-white/15 px-2 py-2 text-center w-24">
                          دائن
                        </th>
                        <th className="border-l border-white/15 px-2 py-2 text-center w-28">
                          المعادل (ر.ي)
                        </th>
                        <th className="border-l border-white/15 px-2 py-2 text-right min-w-[180px]">
                          البيان التفصيلي للسطر
                        </th>
                        {canModify && <th className="w-9 px-1"></th>}
                      </tr>
                    </thead>
                    <tbody>
                      {workingEntry.lines.map((line, idx) => {
                        const isBlank =
                          (Number(line.debit) || 0) === 0 && (Number(line.credit) || 0) === 0;
                        const nextLine = workingEntry.lines[idx + 1];
                        const lineCurCode = line.currencyCode || workingEntry.currencyCode || defaultCurrency?.code || 'YER';
                        const lineCurrency = currencies.find((c) => c.code === lineCurCode) ?? activeCurrency;
                        const lineRate = Number(line.exchangeRate) || entryRate || 1;
                        const lineBaseAmount =
                          ((Number(line.debit) || 0) > 0
                            ? Number(line.debit) || 0
                            : Number(line.credit) || 0) * lineRate;

                        return (
                          <tr
                            key={line.id}
                            className={
                              isBlank && canModify
                                ? 'bg-emerald-50/60 dark:bg-emerald-950/25 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                                : 'odd:bg-[var(--erp-surface)] even:bg-[var(--erp-surface-2)]/70 hover:bg-[var(--erp-brand-soft)]/40'
                            }
                          >
                            <td className="border-b border-l border-[var(--erp-border)] px-2 py-1 text-center font-num text-[var(--erp-text-soft)]">
                              {isBlank && canModify ? (
                                <span className="text-emerald-700 dark:text-emerald-400 font-bold">+</span>
                              ) : (
                                idx + 1
                              )}
                            </td>

                            <td className="border-b border-l border-[var(--erp-border)] px-1.5 py-1">
                              {canModify ? (
                                <AutocompleteSelect
                                  size="xs"
                                  minDropdownWidth={250}
                                  value={line.accountId}
                                  onChange={(val) => {
                                    const acc = chartAccounts.find(
                                      (a) => a.id === val
                                    );
                                    if (!acc) return;
                                    const autoKind: JournalEntryLine['partyKind'] =
                                      acc.linkedEntity === 'suppliers'
                                        ? 'supplier'
                                        : acc.linkedEntity === 'customers'
                                        ? 'customer'
                                        : acc.linkedEntity === 'brokers'
                                        ? 'broker'
                                        : 'none';
                                    handleUpdateLine(line.id, {
                                      accountId: acc.id,
                                      accountCode: acc.code,
                                      accountName: acc.name,
                                      partyKind: autoKind,
                                      partyId: undefined,
                                      partyName: undefined,
                                    });
                                  }}
                                  options={selectableAccounts.map((acc) => ({
                                    value: acc.id,
                                    label: `${acc.code} — ${acc.name}`,
                                    keywords: `${acc.code} ${acc.name}`,
                                  }))}
                                />
                              ) : (
                                <span className="font-medium">
                                  <span className="font-num text-[var(--erp-text-soft)] ml-1.5">
                                    {line.accountCode}
                                  </span>
                                  {line.accountName}
                                </span>
                              )}
                            </td>

                            <td className="border-b border-l border-[var(--erp-border)] px-1.5 py-1">
                              {canModify ? (
                                <div className="flex items-center gap-1">
                                  <div className="w-18 shrink-0">
                                    <AutocompleteSelect
                                      size="xs"
                                      minDropdownWidth={110}
                                      value={line.partyKind ?? 'none'}
                                      onChange={(val) =>
                                        handleUpdateLine(line.id, {
                                          partyKind: val as JournalEntryLine['partyKind'],
                                          partyId: undefined,
                                          partyName: undefined,
                                        })
                                      }
                                      options={[
                                        { value: 'none', label: 'عام' },
                                        { value: 'supplier', label: 'مورد' },
                                        { value: 'customer', label: 'عميل' },
                                        { value: 'broker', label: 'دلال' },
                                      ]}
                                    />
                                  </div>
                                  {(line.partyKind ?? 'none') !== 'none' && (
                                    <div className="flex-1 min-w-0">
                                      <AutocompleteSelect
                                        size="xs"
                                        minDropdownWidth={190}
                                        value={line.partyId ?? ''}
                                        onChange={(pid) => {
                                          let pname = '';
                                          if (line.partyKind === 'supplier') {
                                            pname =
                                              suppliers.find((s) => s.id === pid)?.name ?? '';
                                          } else if (line.partyKind === 'customer') {
                                            pname =
                                              customers.find((c) => c.id === pid)?.name ?? '';
                                          } else if (line.partyKind === 'broker') {
                                            pname = brokers.find((b) => b.id === pid)?.name ?? '';
                                          }
                                          handleUpdateLine(line.id, {
                                            partyId: pid,
                                            partyName: pname,
                                          });
                                        }}
                                        placeholder="اختر الطرف..."
                                        options={[
                                          { value: '', label: 'اختر الطرف...' },
                                          ...(line.partyKind === 'supplier'
                                            ? suppliers.map((s) => ({
                                                value: s.id,
                                                label: s.name,
                                                keywords: `${s.code} ${s.name}`,
                                              }))
                                            : line.partyKind === 'customer'
                                            ? customers.map((c) => ({
                                                value: c.id,
                                                label: c.name,
                                                keywords: `${c.code} ${c.name}`,
                                              }))
                                            : brokers.map((b) => ({
                                                value: b.id,
                                                label: b.name,
                                                keywords: `${b.code} ${b.name}`,
                                              }))),
                                        ]}
                                      />
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span>{line.partyName || '—'}</span>
                              )}
                            </td>

                            <td className="border-b border-l border-[var(--erp-border)] px-1 py-1 text-center">
                              {canModify ? (
                                <AutocompleteSelect
                                  size="xs"
                                  minDropdownWidth={150}
                                  value={lineCurCode}
                                  onChange={(val) => {
                                    const chosen = currencies.find((c) => c.code === val);
                                    if (!chosen) return;
                                    handleUpdateLine(line.id, {
                                      currencyCode: chosen.code,
                                      exchangeRate: chosen.exchangeRate,
                                    });
                                  }}
                                  options={currencies
                                    .filter((c) => c.isActive || c.code === lineCurCode)
                                    .map((c) => ({
                                      value: c.code,
                                      label: c.symbol,
                                      sublabel: `${c.name} (${c.code})`,
                                      keywords: `${c.code} ${c.name} ${c.symbol}`,
                                    }))}
                                />
                              ) : (
                                <span className="font-semibold text-[var(--erp-text-muted)]">
                                  {lineCurrency?.symbol ?? lineCurCode}
                                </span>
                              )}
                            </td>

                            <td className="border-b border-l border-[var(--erp-border)] px-1 py-1 text-center">
                              {canModify ? (
                                <input
                                  type="number"
                                  min={0.0001}
                                  step="any"
                                  readOnly={lineCurrency?.isDefault}
                                  value={lineRate}
                                  onChange={(e) =>
                                    handleUpdateLine(line.id, {
                                      exchangeRate: Math.max(0.0001, Number(e.target.value) || 1),
                                    })
                                  }
                                  className="w-full text-center border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] py-1 font-num text-[11px] font-semibold text-[var(--erp-brand-text)] read-only:bg-[var(--erp-surface-2)] focus:outline-none focus:border-[var(--erp-brand-border)]"
                                />
                              ) : (
                                <span className="font-num text-[var(--erp-text-muted)]">{formatNum(lineRate)}</span>
                              )}
                            </td>

                            <td className="border-b border-l border-[var(--erp-border)] px-1 py-1">
                              {canModify ? (
                                <input
                                  ref={(el) => {
                                    debitInputRefs.current[line.id] = el;
                                  }}
                                  type="number"
                                  min={0}
                                  placeholder="0"
                                  value={line.debit === 0 ? '' : line.debit}
                                  onChange={(e) => {
                                    const val = Number(e.target.value) || 0;
                                    handleUpdateLine(line.id, {
                                      debit: val,
                                      credit: val > 0 ? 0 : line.credit,
                                    });
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && nextLine) {
                                      e.preventDefault();
                                      debitInputRefs.current[nextLine.id]?.focus();
                                    }
                                  }}
                                  className="w-full text-center border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] py-1 font-num font-bold text-[var(--erp-brand-text)] focus:outline-none focus:border-[var(--erp-brand-border)]"
                                />
                              ) : (
                                <div className="text-center font-num font-bold text-[var(--erp-brand-text)]">
                                  {line.debit > 0 ? formatNum(line.debit) : '—'}
                                </div>
                              )}
                            </td>

                            <td className="border-b border-l border-[var(--erp-border)] px-1 py-1">
                              {canModify ? (
                                <input
                                  type="number"
                                  min={0}
                                  placeholder="0"
                                  value={line.credit === 0 ? '' : line.credit}
                                  onChange={(e) => {
                                    const val = Number(e.target.value) || 0;
                                    handleUpdateLine(line.id, {
                                      credit: val,
                                      debit: val > 0 ? 0 : line.debit,
                                    });
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && nextLine) {
                                      e.preventDefault();
                                      debitInputRefs.current[nextLine.id]?.focus();
                                    }
                                  }}
                                  className="w-full text-center border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] py-1 font-num font-bold text-emerald-700 dark:text-emerald-400 focus:outline-none focus:border-[var(--erp-brand-border)]"
                                />
                              ) : (
                                <div className="text-center font-num font-bold text-emerald-700 dark:text-emerald-400">
                                  {line.credit > 0 ? formatNum(line.credit) : '—'}
                                </div>
                              )}
                            </td>

                            <td className="border-b border-l border-[var(--erp-border)] px-2 py-1 text-center font-num font-semibold text-[var(--erp-text)] bg-[var(--erp-surface-2)]/60">
                              {lineBaseAmount > 0 ? (
                                <span>
                                  {formatNum(lineBaseAmount)}{' '}
                                  <span className="text-[10px] text-[var(--erp-text-soft)]">
                                    {(Number(line.debit) || 0) > 0 ? 'م' : 'د'}
                                  </span>
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>

                            <td className="border-b border-l border-[var(--erp-border)] px-1.5 py-1">
                              {canModify ? (
                                <input
                                  type="text"
                                  placeholder="بيان السطر..."
                                  value={line.description}
                                  onChange={(e) =>
                                    handleUpdateLine(line.id, { description: e.target.value })
                                  }
                                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2 py-1 focus:outline-none focus:border-[var(--erp-brand-border)]"
                                />
                              ) : (
                                <span>{line.description || '—'}</span>
                              )}
                            </td>

                            {canModify && (
                              <td className="border-b border-[var(--erp-border)] text-center">
                                {!isBlank && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveLine(line.id)}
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
                    </tbody>
                  </table>
                </div>

                {/* Live Double-Entry Totals & Balance Bar */}
                <div className="bg-[var(--erp-surface-3)] border-t border-[var(--erp-border-strong)] p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-4">
                    <div>
                      <span className="text-[var(--erp-text-muted)] ml-1.5 font-semibold">إجمالي المدين (ر.ي):</span>
                      <span className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] px-3 py-1 font-num font-bold text-[var(--erp-brand-text)]">
                        {formatNum(entryTotals.totalDebitBase)} {defaultCurrency?.symbol ?? 'ر.ي'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--erp-text-muted)] ml-1.5 font-semibold">إجمالي الدائن (ر.ي):</span>
                      <span className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] px-3 py-1 font-num font-bold text-emerald-700 dark:text-emerald-400">
                        {formatNum(entryTotals.totalCreditBase)} {defaultCurrency?.symbol ?? 'ر.ي'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--erp-text-muted)] ml-1.5 font-semibold">حالة التوازن:</span>
                      <span
                        className={`px-3 py-1 border font-num font-bold ${
                          entryTotals.isBalanced
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300'
                            : 'bg-red-50 dark:bg-red-950/40 border-red-400 dark:border-red-700 text-red-700 dark:text-red-300'
                        }`}
                      >
                        {entryTotals.isBalanced
                          ? 'متوازن 100%'
                          : `غير متوازن (الفرق ${formatNum(Math.abs(entryTotals.diffBase))} ر.ي)`}
                      </span>
                    </div>
                    {entryTotals.hasMixedCurrencies && (
                      <div className="text-[11px] font-semibold text-[var(--erp-brand-text)]">
                        قيد متعدد العملات — التوازن بالعملة الافتراضية ({defaultCurrency?.name})
                      </div>
                    )}
                  </div>

                  <div className="bg-slate-900 dark:bg-slate-950 border border-[var(--erp-border-strong)] text-emerald-400 px-4 py-1 font-semibold text-center min-w-[260px]">
                    {entryTotals.hasMixedCurrencies || entryRate === 1
                      ? tafqeet(entryTotals.totalDebitBase, defaultCurrency?.name)
                      : tafqeet(entryTotals.totalDebitRaw, activeCurrency?.name)}
                  </div>
                </div>
              </div>

              {/* Quick Journal Entries List */}
              <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
                <div className="bg-[var(--erp-surface-2)] border-b border-[var(--erp-border-strong)] px-3 py-2 flex items-center justify-between">
                  <h3 className="text-xs font-bold text-[var(--erp-brand-text)]">
                    سجل القيود المدخلة ({journalEntries.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => onChangeTab('journalReport')}
                    className="text-xs font-semibold text-[var(--erp-brand-text)] hover:underline cursor-pointer"
                  >
                    فتح تقرير القيود الكامل ←
                  </button>
                </div>
                <div className="overflow-auto max-h-64">
                  <table className="w-full text-xs border-collapse">
                    <thead className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)]">
                      <tr>
                        <th className="border-b border-[var(--erp-border)] px-3 py-2 text-center">رقم القيد</th>
                        <th className="border-b border-[var(--erp-border)] px-3 py-2 text-center">التاريخ</th>
                        <th className="border-b border-[var(--erp-border)] px-3 py-2 text-center">النوع</th>
                        <th className="border-b border-[var(--erp-border)] px-3 py-2 text-right">البيان</th>
                        <th className="border-b border-[var(--erp-border)] px-3 py-2 text-left">القيمة</th>
                        <th className="border-b border-[var(--erp-border)] px-3 py-2 text-center">الحالة</th>
                      </tr>
                    </thead>
                    <tbody>
                      {journalEntries.map((je) => {
                        const t = computeEntryTotals(je);
                        const isSelected = je.id === workingEntry.id;
                        return (
                          <tr
                            key={je.id}
                            onClick={() => setSelectedId(je.id)}
                            className={`border-b border-[var(--erp-border)] cursor-pointer ${
                              isSelected
                                ? 'bg-[var(--erp-brand-soft)] font-semibold'
                                : 'hover:bg-[var(--erp-row-hover)]'
                            }`}
                          >
                            <td className="px-3 py-2 text-center font-num font-bold text-[var(--erp-brand-text)]">
                              {je.entryNo}
                            </td>
                            <td className="px-3 py-2 text-center font-num">
                              {formatDateSlash(je.date)}
                            </td>
                            <td className="px-3 py-2 text-center">{je.type}</td>
                            <td className="px-3 py-2 text-right">{je.description || '—'}</td>
                            <td className="px-3 py-2 text-left font-num font-bold">
                              {formatNum(t.totalDebitBase)} {defaultCurrency?.symbol ?? 'ر.ي'}
                            </td>
                            <td className="px-3 py-2 text-center">
                              <span
                                className={`font-semibold ${
                                  je.isPosted
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-amber-700 dark:text-amber-400'
                                }`}
                              >
                                {je.isPosted ? 'مرحل' : 'مسودة'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* ================= JOURNAL REPORT SCREEN ================= */
        <div className="no-print space-y-3">
          {/* Filters & Actions Bar */}
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="flex items-center gap-2 bg-[var(--erp-surface-2)] border border-[var(--erp-border-strong)] px-3 py-1.5 cursor-pointer select-none font-semibold text-[var(--erp-text)]">
                  <input
                    type="checkbox"
                    checked={repIncludeSystem}
                    onChange={(e) => setRepIncludeSystem(e.target.checked)}
                    className="accent-[var(--erp-brand)]"
                  />
                  تشمل القيود الآلية للفواتير والسندات المرحّلة
                </label>

                <div className="flex items-center gap-1 p-0.5 bg-[var(--erp-surface-2)] border border-[var(--erp-border-strong)]">
                  <button
                    type="button"
                    onClick={() => setRepDisplayMode('detailed')}
                    className={`px-3 py-1 font-semibold cursor-pointer ${
                      repDisplayMode === 'detailed'
                        ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                        : 'text-[var(--erp-text-muted)] hover:bg-[var(--erp-surface)] hover:text-[var(--erp-text)]'
                    }`}
                  >
                    عرض تفصيلي (المدين والدائن)
                  </button>
                  <button
                    type="button"
                    onClick={() => setRepDisplayMode('summary')}
                    className={`px-3 py-1 font-semibold cursor-pointer ${
                      repDisplayMode === 'summary'
                        ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                        : 'text-[var(--erp-text-muted)] hover:bg-[var(--erp-surface)] hover:text-[var(--erp-text)]'
                    }`}
                  >
                    عرض ملخص القيود
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRepPrintOpen(true)}
                  title="طباعة تقرير القيود (F8 أو Ctrl+P)"
                  className="flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  طباعة تقرير القيود
                  <kbd dir="ltr" className="text-[10px] font-num bg-black/20 px-1">F8</kbd>
                </button>
                <button
                  type="button"
                  onClick={handleExportReportCSV}
                  title="تصدير ملف CSV (Alt+E)"
                  className="flex items-center gap-1.5 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-4 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  تصدير CSV
                  <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1">Alt+E</kbd>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-6 gap-2 text-xs pt-2 border-t border-[var(--erp-border)]">
              <div className="md:col-span-2 relative">
                <Search className="w-3.5 h-3.5 text-[var(--erp-text-soft)] absolute right-2.5 top-1/2 -translate-y-1/2" />
                <input
                  ref={reportSearchRef}
                  type="text"
                  value={repSearch}
                  onChange={(e) => setRepSearch(e.target.value)}
                  placeholder="بحث برقم القيد، المرجع، الحساب، أو البيان... (F3)"
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] pr-8 pl-2 py-1.5 focus:outline-none focus:border-[var(--erp-brand-border)]"
                />
              </div>

              <div>
                <input
                  type="date"
                  value={repFromDate}
                  onChange={(e) => setRepFromDate(e.target.value)}
                  title="من تاريخ"
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2 py-1.5 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                />
              </div>

              <div>
                <input
                  type="date"
                  value={repToDate}
                  onChange={(e) => setRepToDate(e.target.value)}
                  title="إلى تاريخ"
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2 py-1.5 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                />
              </div>

              <div>
                <AutocompleteSelect
                  size="sm"
                  value={repTypeFilter}
                  onChange={setRepTypeFilter}
                  options={[
                    { value: 'all', label: 'كل أنواع القيود' },
                    ...ENTRY_TYPES.map((t) => ({ value: t, label: t })),
                    ...(repIncludeSystem
                      ? [
                          { value: 'قيد فاتورة مبيعات', label: 'قيد فاتورة مبيعات' },
                          { value: 'قيد سند قبض', label: 'قيد سند قبض' },
                          { value: 'قيد سند صرف', label: 'قيد سند صرف' },
                        ]
                      : []),
                  ]}
                />
              </div>

              <div className="flex gap-1.5">
                <div className="flex-1 min-w-0">
                  <AutocompleteSelect
                    size="sm"
                    value={repAccountFilter}
                    onChange={setRepAccountFilter}
                    options={[
                      { value: 'all', label: 'كل الحسابات' },
                      ...selectableAccounts.map((a) => ({
                        value: a.id,
                        label: `${a.code} — ${a.name}`,
                        keywords: `${a.code} ${a.name}`,
                      })),
                    ]}
                  />
                </div>
                <div className="w-24 shrink-0">
                  <AutocompleteSelect
                    size="sm"
                    minDropdownWidth={120}
                    value={repStatusFilter}
                    onChange={(val) =>
                      setRepStatusFilter((val || 'all') as 'all' | 'posted' | 'draft')
                    }
                    options={[
                      { value: 'all', label: 'الكل' },
                      { value: 'posted', label: 'مرحل' },
                      { value: 'draft', label: 'مسودة' },
                    ]}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3.5">
              <span className="text-xs text-[var(--erp-text-soft)] block">عدد القيود المطابقة</span>
              <span className="text-xl font-num font-bold text-[var(--erp-brand-text)] mt-1 block">
                {reportSummary.count}
              </span>
              <span className="text-[11px] text-[var(--erp-text-soft)] font-num">
                مرحّل: {reportSummary.postedCount}
              </span>
            </div>
            <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3.5">
              <span className="text-xs text-[var(--erp-text-soft)] block">إجمالي المدين (ر.ي)</span>
              <span className="text-xl font-num font-bold text-[var(--erp-brand-text)] mt-1 block">
                {formatNum(reportSummary.totalDebitBase)}
              </span>
            </div>
            <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3.5">
              <span className="text-xs text-[var(--erp-text-soft)] block">إجمالي الدائن (ر.ي)</span>
              <span className="text-xl font-num font-bold text-emerald-700 dark:text-emerald-400 mt-1 block">
                {formatNum(reportSummary.totalCreditBase)}
              </span>
            </div>
            <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-3.5">
              <span className="text-xs text-[var(--erp-text-soft)] block">التوازن المحاسبي</span>
              <span
                className={`text-lg font-num font-bold mt-1 block ${
                  Math.abs(reportSummary.totalDebitBase - reportSummary.totalCreditBase) < 0.01
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                {Math.abs(reportSummary.totalDebitBase - reportSummary.totalCreditBase) < 0.01
                  ? 'متوازن 100%'
                  : `فرق ${formatNum(
                      Math.abs(reportSummary.totalDebitBase - reportSummary.totalCreditBase)
                    )}`}
              </span>
            </div>
          </div>

          {/* Report Table */}
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
            {repDisplayMode === 'detailed' ? (
              <div className="overflow-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
                    <tr>
                      <th className="border-l border-white/15 px-2.5 py-2 text-center w-20">
                        رقم القيد
                      </th>
                      <th className="border-l border-white/15 px-2.5 py-2 text-center w-24">
                        التاريخ
                      </th>
                      <th className="border-l border-white/15 px-2.5 py-2 text-center w-28">
                        النوع
                      </th>
                      <th className="border-l border-white/15 px-2.5 py-2 text-center w-20">
                        الكود
                      </th>
                      <th className="border-l border-white/15 px-2.5 py-2 text-right">
                        الحساب
                      </th>
                      <th className="border-l border-white/15 px-2.5 py-2 text-right">
                        الطرف
                      </th>
                      <th className="border-l border-white/15 px-2.5 py-2 text-left w-28">
                        مدين (ر.ي)
                      </th>
                      <th className="border-l border-white/15 px-2.5 py-2 text-left w-28">
                        دائن (ر.ي)
                      </th>
                      <th className="border-l border-white/15 px-2.5 py-2 text-right">
                        البيان
                      </th>
                      <th className="px-2.5 py-2 text-center w-20">الحالة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredReportRecords.map((rec) => {
                      const recDebit = rec.lines.reduce(
                        (s, l) => s + l.debit * (l.exchangeRate || rec.exchangeRate || 1),
                        0
                      );
                      const recCredit = rec.lines.reduce(
                        (s, l) => s + l.credit * (l.exchangeRate || rec.exchangeRate || 1),
                        0
                      );
                      const lineCurSet = new Set(
                        rec.lines.map((l) => l.currencyCode || rec.currencyCode || 'YER')
                      );
                      return (
                        <React.Fragment key={rec.id}>
                          {rec.lines.map((l, idx) => {
                            const lineRate = l.exchangeRate || rec.exchangeRate || 1;
                            const lineCur = l.currencyCode || rec.currencyCode || 'YER';
                            return (
                              <tr
                                key={`${rec.id}-${l.id}`}
                                onClick={() => {
                                  if (rec.source === 'manual') {
                                    setSelectedId(rec.sourceId);
                                    onChangeTab('journalEntry');
                                  } else if (rec.source === 'invoice') {
                                    onOpenInvoice(rec.sourceId);
                                  }
                                }}
                                className={`border-b border-[var(--erp-border)] ${
                                  rec.source !== 'voucher' ? 'cursor-pointer hover:bg-[var(--erp-brand-soft)]/50' : ''
                                } ${idx === 0 ? 'bg-[var(--erp-surface)]' : 'bg-[var(--erp-surface-2)]/70'}`}
                              >
                                <td className="border-l border-[var(--erp-border)] px-2.5 py-1.5 text-center font-num font-bold text-[var(--erp-brand-text)]">
                                  {idx === 0 ? rec.entryNo : ''}
                                </td>
                                <td className="border-l border-[var(--erp-border)] px-2.5 py-1.5 text-center font-num">
                                  {idx === 0 ? formatDateSlash(rec.date) : ''}
                                </td>
                                <td className="border-l border-[var(--erp-border)] px-2.5 py-1.5 text-center">
                                  {idx === 0 ? rec.typeLabel : ''}
                                </td>
                                <td className="border-l border-[var(--erp-border)] px-2.5 py-1.5 text-center font-num text-[var(--erp-text-muted)]">
                                  {l.accountCode}
                                </td>
                                <td className="border-l border-[var(--erp-border)] px-2.5 py-1.5 font-medium">
                                  {l.accountName}
                                </td>
                                <td className="border-l border-[var(--erp-border)] px-2.5 py-1.5 text-[var(--erp-text-muted)]">
                                  {l.partyName || '—'}
                                </td>
                                <td className="border-l border-[var(--erp-border)] px-2.5 py-1.5 text-left font-num font-bold text-[var(--erp-brand-text)]">
                                  {l.debit > 0 ? (
                                    <div>
                                      {formatNum(l.debit * lineRate)}
                                      {lineCur !== 'YER' && (
                                        <span className="block text-[10px] font-normal text-[var(--erp-text-soft)]">
                                          ({formatNum(l.debit)} {lineCur})
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                                <td className="border-l border-[var(--erp-border)] px-2.5 py-1.5 text-left font-num font-bold text-emerald-700 dark:text-emerald-400">
                                  {l.credit > 0 ? (
                                    <div>
                                      {formatNum(l.credit * lineRate)}
                                      {lineCur !== 'YER' && (
                                        <span className="block text-[10px] font-normal text-[var(--erp-text-soft)]">
                                          ({formatNum(l.credit)} {lineCur})
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                                <td className="border-l border-[var(--erp-border)] px-2.5 py-1.5 text-[var(--erp-text-muted)]">
                                  {l.description || rec.description}
                                </td>
                                <td className="px-2.5 py-1.5 text-center">
                                  {idx === 0 && (
                                    <span
                                      className={`font-semibold ${
                                        rec.isPosted
                                          ? 'text-emerald-700 dark:text-emerald-400'
                                          : 'text-amber-700 dark:text-amber-400'
                                      }`}
                                    >
                                      {rec.isPosted ? 'مرحل' : 'مسودة'}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                          <tr className="bg-[var(--erp-table-head)] border-b-2 border-[var(--erp-border-strong)] text-[11px] font-semibold text-[var(--erp-text-muted)]">
                            <td colSpan={6} className="px-3 py-1 text-right">
                              إجمالي القيد {rec.entryNo} ({rec.reference !== '—' ? `مرجع: ${rec.reference}` : rec.description})
                            </td>
                            <td className="px-2.5 py-1 text-left font-num text-[var(--erp-brand-text)]">
                              {formatNum(recDebit)}
                            </td>
                            <td className="px-2.5 py-1 text-left font-num text-emerald-700 dark:text-emerald-400">
                              {formatNum(recCredit)}
                            </td>
                            <td colSpan={2} className="px-2.5 py-1 text-center">
                              {lineCurSet.size > 1
                                ? 'متعدد العملات'
                                : rec.currencyCode !== 'YER'
                                ? `${rec.currencyCode} × ${formatNum(rec.exchangeRate || 1)}`
                                : 'ريال يمني'}
                            </td>
                          </tr>
                        </React.Fragment>
                      );
                    })}
                    {filteredReportRecords.length === 0 && (
                      <tr>
                        <td colSpan={10} className="py-10 text-center text-[var(--erp-text-soft)]">
                          لا توجد قيود مطابقة لمعايير التصفية
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {filteredReportRecords.length > 0 && (
                    <tfoot>
                      <tr className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] font-bold">
                        <td colSpan={6} className="px-3 py-2 text-right">
                          الإجمالي العام لتقرير القيود ({reportSummary.count} قيد)
                        </td>
                        <td className="px-2.5 py-2 text-left font-num">
                          {formatNum(reportSummary.totalDebitBase)}
                        </td>
                        <td className="px-2.5 py-2 text-left font-num">
                          {formatNum(reportSummary.totalCreditBase)}
                        </td>
                        <td colSpan={2} className="px-2.5 py-2 text-center">
                          ر.ي
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            ) : (
              <div className="overflow-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
                    <tr>
                      <th className="border-l border-white/15 px-3 py-2 text-center">رقم القيد</th>
                      <th className="border-l border-white/15 px-3 py-2 text-center">التاريخ</th>
                      <th className="border-l border-white/15 px-3 py-2 text-center">نوع القيد</th>
                      <th className="border-l border-white/15 px-3 py-2 text-center">المرجع</th>
                      <th className="border-l border-white/15 px-3 py-2 text-right">البيان العام</th>
                      <th className="border-l border-white/15 px-3 py-2 text-center">عدد الأسطر</th>
                      <th className="border-l border-white/15 px-3 py-2 text-left">إجمالي المدين (ر.ي)</th>
                      <th className="border-l border-white/15 px-3 py-2 text-left">إجمالي الدائن (ر.ي)</th>
                      <th className="px-3 py-2 text-center">الحالة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredReportRecords.map((rec) => {
                      const recDebit = rec.lines.reduce(
                        (s, l) => s + l.debit * (l.exchangeRate || rec.exchangeRate || 1),
                        0
                      );
                      const recCredit = rec.lines.reduce(
                        (s, l) => s + l.credit * (l.exchangeRate || rec.exchangeRate || 1),
                        0
                      );
                      return (
                        <tr
                          key={rec.id}
                          onClick={() => {
                            if (rec.source === 'manual') {
                              setSelectedId(rec.sourceId);
                              onChangeTab('journalEntry');
                            } else if (rec.source === 'invoice') {
                              onOpenInvoice(rec.sourceId);
                            }
                          }}
                          className={`border-b border-[var(--erp-border)] ${
                            rec.source !== 'voucher' ? 'cursor-pointer hover:bg-[var(--erp-brand-soft)]/50' : ''
                          }`}
                        >
                          <td className="px-3 py-2 text-center font-num font-bold text-[var(--erp-brand-text)]">
                            {rec.entryNo}
                          </td>
                          <td className="px-3 py-2 text-center font-num">
                            {formatDateSlash(rec.date)}
                          </td>
                          <td className="px-3 py-2 text-center">{rec.typeLabel}</td>
                          <td className="px-3 py-2 text-center font-num">{rec.reference}</td>
                          <td className="px-3 py-2 text-right">{rec.description}</td>
                          <td className="px-3 py-2 text-center font-num">{rec.lines.length}</td>
                          <td className="px-3 py-2 text-left font-num font-bold text-[var(--erp-brand-text)]">
                            {formatNum(recDebit)}
                          </td>
                          <td className="px-3 py-2 text-left font-num font-bold text-emerald-700 dark:text-emerald-400">
                            {formatNum(recCredit)}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <span
                              className={`font-semibold ${
                                rec.isPosted
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {rec.isPosted ? 'مرحل' : 'مسودة'}
                            </span>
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
      )}

      {/* Print Modal for Single Entry */}
      {printPreviewOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4 no-print" dir="rtl">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl">
            <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-3 flex items-center justify-between">
              <span className="text-sm font-bold">
                معاينة طباعة — {workingEntry.type} رقم {workingEntry.entryNo}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  طباعة الآن
                </button>
                <button
                  type="button"
                  onClick={() => setPrintPreviewOpen(false)}
                  className="text-white/80 hover:text-white p-1 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="overflow-auto flex-1 bg-[var(--erp-surface-3)] p-4">
              <div
                className="shadow-sm border border-slate-300 bg-white text-slate-900 max-w-[960px] mx-auto"
                style={{ colorScheme: 'light' }}
              >
                {renderSingleEntryPrintable()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Print Modal for Journal Report */}
      {repPrintOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4 no-print" dir="rtl">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] w-full max-w-6xl max-h-[92vh] flex flex-col shadow-2xl">
            <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-3 flex items-center justify-between">
              <span className="text-sm font-bold">معاينة طباعة — تقرير القيود المحاسبية</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  طباعة الآن
                </button>
                <button
                  type="button"
                  onClick={() => setRepPrintOpen(false)}
                  className="text-white/80 hover:text-white p-1 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="overflow-auto flex-1 bg-[var(--erp-surface-3)] p-4">
              <div
                className="shadow-sm border border-slate-300 bg-white text-slate-900 min-w-[980px]"
                style={{ colorScheme: 'light' }}
              >
                {renderReportPrintable()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print" dir="rtl">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] w-full max-w-sm shadow-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-[var(--erp-text)]">تأكيد حذف القيد</h3>
            <p className="text-xs text-[var(--erp-text-muted)] leading-relaxed">
              هل أنت متأكد من حذف القيد المحاسبي رقم{' '}
              <span className="font-num font-bold text-red-700 dark:text-red-400">{workingEntry.entryNo}</span>؟
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(false)}
                className="px-4 py-1.5 text-xs border border-[var(--erp-border-strong)] text-[var(--erp-text)] hover:bg-[var(--erp-row-hover)] cursor-pointer"
              >
                تراجع
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeleteConfirmOpen(false);
                  onDeleteJournalEntry(workingEntry.id);
                  setStatusNotice(`تم حذف القيد رقم ${workingEntry.entryNo}`);
                }}
                className="px-4 py-1.5 text-xs bg-red-600 text-white font-semibold hover:bg-red-700 cursor-pointer"
              >
                نعم، حذف القيد
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reversal Modal */}
      {reverseModalOpen && onReverseJournalEntry && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print" dir="rtl">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] w-full max-w-md shadow-xl p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-red-700 dark:text-red-400">
              عكس القيد المحاسبي رقم {workingEntry.entryNo}
            </h3>
            <p className="text-[var(--erp-text-muted)]">
              سيتم توليد قيد عكسي مرحل يقلب المدين والدائن بالكامل مع حفظ الأصل للتدقيق المحاسبي.
            </p>
            <input
              type="text"
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="اكتب سبب عكس القيد..."
              className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 focus:outline-none focus:border-[var(--erp-brand-border)]"
              autoFocus
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReverseModalOpen(false)}
                className="px-4 py-1.5 border border-[var(--erp-border-strong)] text-[var(--erp-text)] hover:bg-[var(--erp-row-hover)] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={!reverseReason.trim()}
                onClick={() => {
                  onReverseJournalEntry(workingEntry.id, reverseReason.trim());
                  setReverseModalOpen(false);
                  setStatusNotice(`تم عكس القيد رقم ${workingEntry.entryNo} بقيد عكسي.`);
                }}
                className="px-4 py-1.5 bg-red-600 hover:bg-red-700 text-white font-semibold disabled:opacity-40 cursor-pointer"
              >
                تنفيذ القيد العكسي
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
