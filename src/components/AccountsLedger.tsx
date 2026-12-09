import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpLeft, Calendar, FileText, Printer, RotateCcw, Search } from 'lucide-react';
import { useShortcutAction } from '../utils/shortcuts';
import {
  BrokerEmployee,
  ChartAccount,
  ConsignmentInvoice,
  CreditCustomer,
  Currency,
  CustomerGroup,
  FarmerSupplier,
  JournalEntry,
  SupplierGroup,
  SystemSettings,
  Voucher,
} from '../types/accounting';
import {
  calculateBrokerSummary,
  calculateInvoiceTotals,
  formatDateSlash,
  formatNum,
} from '../utils/format';
import { sliceLedgerMovementsByDate } from '../core/reportAnalytics';
import { MultiSelectFilter } from './ui/MultiSelectFilter';
import { AutocompleteSelect } from './ui/AutocompleteSelect';
import { SortableTh, sortTableRows, useTableSort } from '../utils/tableSort';
import { ReportLetterhead } from './PrintableVoucher';

type LedgerTabType = 'suppliers' | 'customers' | 'brokers' | 'general';

interface AccountsLedgerProps {
  invoices: ConsignmentInvoice[];
  suppliers: FarmerSupplier[];
  customers: CreditCustomer[];
  brokers: BrokerEmployee[];
  vouchers: Voucher[];
  chartAccounts?: ChartAccount[];
  journalEntries?: JournalEntry[];
  currencies?: Currency[];
  supplierGroups?: SupplierGroup[];
  customerGroups?: CustomerGroup[];
  settings?: SystemSettings;
  initialLedgerTarget?: {
    type: LedgerTabType;
    partyId?: string;
    fromDate?: string;
    toDate?: string;
  } | null;
  onOpenInvoice: (invoiceId: string) => void;
  onQuickVoucher: (
    type: 'receipt' | 'payment',
    partyId: string,
    partyKind: 'customer' | 'supplier' | 'broker'
  ) => void;
}

interface LedgerMovement {
  date: string;
  docRef: string;
  accountName?: string;
  invoiceId?: string;
  description: string;
  currencyCode?: string;
  debit: number;
  credit: number;
}

type LeftSortKey = 'code' | 'name' | 'col3' | 'col4' | 'col5' | 'balance';
type StmtSortKey = 'date' | 'docRef' | 'description' | 'debit' | 'credit' | 'running';

export const AccountsLedger: React.FC<AccountsLedgerProps> = ({
  invoices,
  suppliers,
  customers,
  brokers,
  vouchers,
  chartAccounts = [],
  journalEntries = [],
  currencies = [],
  supplierGroups = [],
  customerGroups = [],
  settings,
  initialLedgerTarget,
  onOpenInvoice,
  onQuickVoucher,
}) => {
  const [ledgerType, setLedgerType] = useState<LedgerTabType>(
    initialLedgerTarget?.type ?? 'suppliers'
  );
  const [search, setSearch] = useState('');
  const [selectedCurrencies, setSelectedCurrencies] = useState<string[]>([]);
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [fromDate, setFromDate] = useState<string>(initialLedgerTarget?.fromDate ?? '');
  const [toDate, setToDate] = useState<string>(initialLedgerTarget?.toDate ?? '');
  const [sortBy, setSortBy] = useState<'default' | 'name' | 'code' | 'balance_desc' | 'balance_asc'>('default');
  const [selectedPartyId, setSelectedPartyId] = useState<string>(
    initialLedgerTarget?.partyId ?? suppliers[0]?.id ?? ''
  );

  const leftSort = useTableSort<LeftSortKey>(null, 'asc');
  const stmtSort = useTableSort<StmtSortKey>(null, 'asc');
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialLedgerTarget) {
      setLedgerType(initialLedgerTarget.type);
      setSelectedAccountIds([]);
      if (initialLedgerTarget.partyId) {
        setSelectedPartyId(initialLedgerTarget.partyId);
      }
      setFromDate(initialLedgerTarget.fromDate ?? '');
      setToDate(initialLedgerTarget.toDate ?? '');
    }
  }, [initialLedgerTarget]);

  const handleSwitchTab = (next: LedgerTabType) => {
    setLedgerType(next);
    setSelectedGroups([]);
    setSelectedAccountIds([]);
  };

  const currencyFilteredInvoices = useMemo(() => {
    if (selectedCurrencies.length === 0) return invoices;
    return invoices.filter((i) => selectedCurrencies.includes(i.currencyCode || 'YER'));
  }, [invoices, selectedCurrencies]);

  const currencyFilteredVouchers = useMemo(() => {
    if (selectedCurrencies.length === 0) return vouchers;
    return vouchers.filter((v) => selectedCurrencies.includes(v.currencyCode || 'YER'));
  }, [vouchers, selectedCurrencies]);

  const currencyFilteredJournalEntries = useMemo(() => {
    if (selectedCurrencies.length === 0) return journalEntries;
    return journalEntries.filter((j) => selectedCurrencies.includes(j.currencyCode || 'YER'));
  }, [journalEntries, selectedCurrencies]);

  const supplierSummaries = useMemo(() => {
    return suppliers.map((sup) => {
      const supInvoices = currencyFilteredInvoices.filter((i) => i.supplierId === sup.id);
      let gross = 0;
      let commission = 0;
      let expenses = 0;
      let net = 0;
      let paidOnInv = 0;
      for (const inv of supInvoices) {
        if (inv.isDeleted || inv.lifecycleStatus === 'reversed' || inv.lifecycleStatus === 'cancelled') continue;
        const rate = inv.exchangeRate ?? 1;
        const t = calculateInvoiceTotals(inv, settings?.commissionRounding);
        gross += t.grossTotal * rate;
        commission += t.appliedCommission * rate;
        expenses += (t.totalExpenses + inv.discounts) * rate;
        net += t.netPayable * rate;
        paidOnInv += inv.paid * rate;
      }
      const voucherPaid = currencyFilteredVouchers
        .filter((v) => !v.isDeleted && v.status !== 'reversed' && v.status !== 'cancelled' && v.type === 'payment' && v.partyId === sup.id)
        .reduce((acc, v) => acc + v.amount * (v.exchangeRate ?? 1), 0);

      const opening = selectedCurrencies.length === 0 || selectedCurrencies.includes('YER') ? sup.openingBalance : 0;
      const balance = opening + net - paidOnInv - voucherPaid;
      return {
        ...sup,
        invoiceCount: supInvoices.filter((i) => !i.isDeleted && i.lifecycleStatus !== 'reversed' && i.lifecycleStatus !== 'cancelled').length,
        gross,
        commission,
        expenses,
        net,
        totalPaid: paidOnInv + voucherPaid,
        balance,
      };
    });
  }, [suppliers, currencyFilteredInvoices, currencyFilteredVouchers, selectedCurrencies, settings?.commissionRounding]);

  const customerSummaries = useMemo(() => {
    return customers.map((cus) => {
      let purchases = 0;
      let fees = 0;
      let qty = 0;
      for (const inv of invoices) {
        if (inv.isDeleted || inv.lifecycleStatus === 'reversed' || inv.lifecycleStatus === 'cancelled') continue;
        const rate = inv.exchangeRate ?? 1;
        for (const line of inv.creditSales) {
          if (line.customerId === cus.id) {
            const lineCur = line.currencyCode || inv.currencyCode || 'YER';
            if (selectedCurrencies.length > 0 && !selectedCurrencies.includes(lineCur)) continue;
            const lineRate = line.exchangeRate ?? rate;
            purchases += line.qty * line.price * lineRate;
            fees += line.fees * lineRate;
            qty += line.qty;
          }
        }
      }
      const receipts = currencyFilteredVouchers
        .filter((v) => !v.isDeleted && v.status !== 'reversed' && v.status !== 'cancelled' && v.type === 'receipt' && v.partyId === cus.id)
        .reduce((acc, v) => acc + v.amount * (v.exchangeRate ?? 1), 0);

      const opening = selectedCurrencies.length === 0 || selectedCurrencies.includes('YER') ? cus.openingBalance : 0;
      const balance = opening + purchases + fees - receipts;
      return {
        ...cus,
        qty,
        purchases,
        fees,
        receipts,
        balance,
      };
    });
  }, [customers, invoices, currencyFilteredVouchers, selectedCurrencies]);

  const brokerSummaries = useMemo(() => {
    return brokers.map((b) => {
      const summary = calculateBrokerSummary(b, currencyFilteredInvoices, currencyFilteredVouchers);
      return {
        ...b,
        ...summary,
      };
    });
  }, [brokers, currencyFilteredInvoices, currencyFilteredVouchers]);

  const generalAccountSummaries = useMemo(() => {
    const leafAccounts = chartAccounts.filter((a) => !a.isGroup);
    return leafAccounts.map((acc) => {
      let periodDebit = 0;
      let periodCredit = 0;
      for (const je of currencyFilteredJournalEntries) {
        if (je.isDeleted || !je.isPosted) continue;
        const jeRate = je.exchangeRate || 1;
        for (const line of je.lines) {
          if (line.accountId !== acc.id && line.accountCode !== acc.code) continue;
          const lineCur = line.currencyCode || je.currencyCode || 'YER';
          if (selectedCurrencies.length > 0 && !selectedCurrencies.includes(lineCur)) continue;
          const lRate = line.exchangeRate ?? jeRate;
          periodDebit += (line.debit || 0) * lRate;
          periodCredit += (line.credit || 0) * lRate;
        }
      }
      const opening =
        selectedCurrencies.length === 0 || selectedCurrencies.includes(acc.currencyCode || 'YER')
          ? acc.openingBalance || 0
          : 0;
      const balance =
        acc.nature === 'مدين'
          ? opening + periodDebit - periodCredit
          : opening + periodCredit - periodDebit;
      return {
        ...acc,
        groupId: acc.category,
        periodDebit,
        periodCredit,
        balance,
      };
    });
  }, [chartAccounts, currencyFilteredJournalEntries, selectedCurrencies]);

  const activeList = useMemo(() => {
    const q = search.trim().toLowerCase();
    const applyPresetSort = <T extends { name: string; code: string; balance: number }>(list: T[]): T[] => {
      if (leftSort.sort.key) return list;
      if (sortBy === 'default') return list;
      const copy = [...list];
      copy.sort((a, b) => {
        if (sortBy === 'name') return a.name.localeCompare(b.name, 'ar');
        if (sortBy === 'code') return a.code.localeCompare(b.code, 'en', { numeric: true });
        if (sortBy === 'balance_desc') return b.balance - a.balance;
        if (sortBy === 'balance_asc') return a.balance - b.balance;
        return 0;
      });
      return copy;
    };

    const selectedSet = selectedAccountIds.length > 0 ? new Set(selectedAccountIds) : null;

    if (ledgerType === 'suppliers') {
      const filtered = supplierSummaries.filter((s) => {
        if (selectedSet && !selectedSet.has(s.id)) return false;
        if (selectedGroups.length > 0 && !selectedGroups.includes(s.groupId || '')) return false;
        return !q || s.name.toLowerCase().includes(q) || s.code.includes(q) || s.region.toLowerCase().includes(q);
      });
      const base = applyPresetSort(filtered);
      return sortTableRows(base, leftSort.sort, {
        code: (r) => r.code,
        name: (r) => r.name,
        col3: (r) => r.invoiceCount,
        col4: (r) => r.net,
        col5: (r) => r.totalPaid,
        balance: (r) => r.balance,
      });
    }
    if (ledgerType === 'customers') {
      const filtered = customerSummaries.filter((c) => {
        if (selectedSet && !selectedSet.has(c.id)) return false;
        if (selectedGroups.length > 0 && !selectedGroups.includes(c.groupId || '')) return false;
        return !q || c.name.toLowerCase().includes(q) || c.code.includes(q);
      });
      const base = applyPresetSort(filtered);
      return sortTableRows(base, leftSort.sort, {
        code: (r) => r.code,
        name: (r) => r.name,
        col3: (r) => r.qty,
        col4: (r) => r.purchases + r.fees,
        col5: (r) => r.receipts,
        balance: (r) => r.balance,
      });
    }
    if (ledgerType === 'general') {
      const filtered = generalAccountSummaries.filter((a) => {
        if (selectedSet && !selectedSet.has(a.id)) return false;
        if (selectedCurrencies.length > 0 && a.currencyCode && !selectedCurrencies.includes(a.currencyCode) && a.periodDebit === 0 && a.periodCredit === 0) {
          return false;
        }
        if (selectedGroups.length > 0 && !selectedGroups.includes(a.category) && !selectedGroups.includes(a.parentId || '')) {
          return false;
        }
        return !q || a.name.toLowerCase().includes(q) || a.code.toLowerCase().includes(q) || a.category.toLowerCase().includes(q);
      });
      const base = applyPresetSort(filtered);
      return sortTableRows(base, leftSort.sort, {
        code: (r) => r.code,
        name: (r) => r.name,
        col3: (r) => r.category,
        col4: (r) => r.periodDebit,
        col5: (r) => r.periodCredit,
        balance: (r) => r.balance,
      });
    }
    const filtered = brokerSummaries.filter(
      (b) =>
        (!selectedSet || selectedSet.has(b.id)) &&
        (!q || b.name.toLowerCase().includes(q) || b.code.includes(q) || b.role.toLowerCase().includes(q))
    );
    const base = applyPresetSort(filtered);
    return sortTableRows(base, leftSort.sort, {
      code: (r) => r.code,
      name: (r) => r.name,
      col3: (r) => r.cashSalesDebit,
      col4: (r) => r.discountsCredit + r.withdrawalsCredit,
      col5: (r) => r.feesCredit,
      balance: (r) => r.balance,
    });
  }, [
    ledgerType,
    search,
    sortBy,
    leftSort.sort,
    selectedGroups,
    selectedAccountIds,
    selectedCurrencies,
    supplierSummaries,
    customerSummaries,
    brokerSummaries,
    generalAccountSummaries,
  ]);

  const currentPartyId =
    selectedAccountIds.length === 1
      ? selectedAccountIds[0]
      : activeList.some((p) => p.id === selectedPartyId)
      ? selectedPartyId
      : activeList[0]?.id ?? '';

  const buildPartyMovements = (
    type: LedgerTabType,
    partyId: string
  ): {
    name: string;
    code: string;
    balanceMode: 'debit_minus_credit' | 'credit_minus_debit';
    moves: LedgerMovement[];
  } => {
    if (type === 'general') {
      const acc = chartAccounts.find((a) => a.id === partyId);
      if (!acc) return { name: '', code: '', balanceMode: 'debit_minus_credit', moves: [] };

      const moves: LedgerMovement[] = [];
      if (acc.openingBalance !== 0 && (selectedCurrencies.length === 0 || selectedCurrencies.includes(acc.currencyCode || 'YER'))) {
        moves.push({
          date: '2026-01-01',
          docRef: 'افتتاحي',
          accountName: acc.name,
          description: `رصيد افتتاحي — ${acc.name}`,
          currencyCode: acc.currencyCode || 'YER',
          debit: acc.nature === 'مدين' && acc.openingBalance > 0 ? acc.openingBalance : acc.nature === 'دائن' && acc.openingBalance < 0 ? Math.abs(acc.openingBalance) : 0,
          credit: acc.nature === 'دائن' && acc.openingBalance > 0 ? acc.openingBalance : acc.nature === 'مدين' && acc.openingBalance < 0 ? Math.abs(acc.openingBalance) : 0,
        });
      }

      const sortedEntries = currencyFilteredJournalEntries
        .filter((je) => !je.isDeleted && je.isPosted)
        .sort((a, b) => a.date.localeCompare(b.date) || a.entryNo - b.entryNo);

      for (const je of sortedEntries) {
        const jeRate = je.exchangeRate || 1;
        for (const line of je.lines) {
          if (line.accountId !== acc.id && line.accountCode !== acc.code) continue;
          const lineCur = line.currencyCode || je.currencyCode || 'YER';
          if (selectedCurrencies.length > 0 && !selectedCurrencies.includes(lineCur)) continue;
          const lRate = line.exchangeRate ?? jeRate;
          moves.push({
            date: je.date,
            docRef: je.reference || `قيد ${je.entryNo}`,
            accountName: acc.name,
            invoiceId: je.sourceType === 'invoice' ? je.sourceId : undefined,
            description: `${line.description || je.description}${line.partyName ? ` (${line.partyName})` : ''}`,
            currencyCode: lineCur,
            debit: (line.debit || 0) * lRate,
            credit: (line.credit || 0) * lRate,
          });
        }
      }
      return {
        name: acc.name,
        code: acc.code,
        balanceMode: acc.nature === 'مدين' ? 'debit_minus_credit' : 'credit_minus_debit',
        moves,
      };
    }

    if (type === 'suppliers') {
      const sup = suppliers.find((s) => s.id === partyId);
      if (!sup) return { name: '', code: '', balanceMode: 'credit_minus_debit', moves: [] };

      const moves: LedgerMovement[] = [];
      if (sup.openingBalance !== 0 && (selectedCurrencies.length === 0 || selectedCurrencies.includes('YER'))) {
        moves.push({
          date: '2026-01-01',
          docRef: 'افتتاحي',
          accountName: sup.name,
          description: 'رصيد افتتاحي مرحل للمزارع',
          debit: 0,
          credit: sup.openingBalance,
        });
      }

      for (const inv of currencyFilteredInvoices.filter((i) => i.supplierId === sup.id && !i.isDeleted && i.lifecycleStatus !== 'reversed' && i.lifecycleStatus !== 'cancelled')) {
        const rate = inv.exchangeRate ?? 1;
        const curCode = inv.currencyCode && inv.currencyCode !== 'YER' ? ` (${inv.currencyCode} × ${rate})` : '';
        const t = calculateInvoiceTotals(inv, settings?.commissionRounding);
        moves.push({
          date: inv.date,
          docRef: `فاتورة ${inv.refNo}`,
          accountName: sup.name,
          invoiceId: inv.id,
          description: `صافي مبيعات ${inv.defaultItem} (${formatNum(t.totalQty)} ${inv.unit}) — عمولة ${formatNum(t.appliedCommission)} ومصاريف ${formatNum(t.totalExpenses + inv.discounts)}${curCode}`,
          debit: 0,
          credit: t.netPayable * rate,
        });
        if (inv.paid > 0) {
          moves.push({
            date: inv.date,
            docRef: `تسليم ${inv.refNo}`,
            accountName: sup.name,
            invoiceId: inv.id,
            description: `مبلغ مسلم للمورد ضمن فاتورة رقم ${inv.refNo}${curCode}`,
            debit: inv.paid * rate,
            credit: 0,
          });
        }
      }

      for (const v of currencyFilteredVouchers.filter((x) => !x.isDeleted && x.status !== 'reversed' && x.status !== 'cancelled' && x.type === 'payment' && x.partyId === sup.id)) {
        const rate = v.exchangeRate ?? 1;
        moves.push({
          date: v.date,
          docRef: `سند صرف ${v.voucherNo}`,
          accountName: sup.name,
          description: v.notes || 'دفعة نقدية مصروفة للمورد',
          debit: v.amount * rate,
          credit: 0,
        });
      }
      moves.sort((a, b) => a.date.localeCompare(b.date));
      return { name: sup.name, code: sup.code, balanceMode: 'credit_minus_debit', moves };
    }

    if (type === 'customers') {
      const cus = customers.find((c) => c.id === partyId);
      if (!cus) return { name: '', code: '', balanceMode: 'debit_minus_credit', moves: [] };

      const moves: LedgerMovement[] = [];
      if (cus.openingBalance !== 0 && (selectedCurrencies.length === 0 || selectedCurrencies.includes('YER'))) {
        moves.push({
          date: '2026-01-01',
          docRef: 'افتتاحي',
          accountName: cus.name,
          description: 'رصيد افتتاحي مستحق على العميل',
          debit: cus.openingBalance,
          credit: 0,
        });
      }

      for (const inv of invoices) {
        if (inv.isDeleted || inv.lifecycleStatus === 'reversed' || inv.lifecycleStatus === 'cancelled') continue;
        const invRate = inv.exchangeRate ?? 1;
        const lines = inv.creditSales.filter((l) => l.customerId === cus.id);
        for (const line of lines) {
          const lineRate = line.exchangeRate ?? invRate;
          const lineCur = line.currencyCode || inv.currencyCode || 'YER';
          if (selectedCurrencies.length > 0 && !selectedCurrencies.includes(lineCur)) continue;
          const curCode = lineCur !== 'YER' ? ` (${lineCur})` : '';
          const totalLine = (line.qty * line.price + line.fees) * lineRate;
          moves.push({
            date: line.date || inv.date,
            docRef: `فاتورة ${inv.refNo}`,
            accountName: cus.name,
            invoiceId: inv.id,
            description: `شراء آجل: ${line.item} (${formatNum(line.qty)} × ${formatNum(line.price)}) — رسوم ${formatNum(line.fees)} محملة على العميل${curCode}`,
            debit: totalLine,
            credit: 0,
          });
        }
      }

      for (const v of currencyFilteredVouchers.filter((x) => !x.isDeleted && x.status !== 'reversed' && x.status !== 'cancelled' && x.type === 'receipt' && x.partyId === cus.id)) {
        const rate = v.exchangeRate ?? 1;
        moves.push({
          date: v.date,
          docRef: `سند قبض ${v.voucherNo}`,
          accountName: cus.name,
          description: v.notes || 'تحصيل نقدي من العميل',
          debit: 0,
          credit: v.amount * rate,
        });
      }
      moves.sort((a, b) => a.date.localeCompare(b.date));
      return { name: cus.name, code: cus.code, balanceMode: 'debit_minus_credit', moves };
    }

    const broker = brokers.find((b) => b.id === partyId);
    if (!broker) return { name: '', code: '', balanceMode: 'debit_minus_credit', moves: [] };

    const moves: LedgerMovement[] = [];
    if (broker.openingBalance !== 0) {
      moves.push({
        date: '2026-01-01',
        docRef: 'افتتاحي',
        accountName: broker.name,
        description: 'رصيد عهدة / سلفة افتتاحي للدلال',
        debit: broker.openingBalance > 0 ? broker.openingBalance : 0,
        credit: broker.openingBalance < 0 ? Math.abs(broker.openingBalance) : 0,
      });
    }

    for (const inv of invoices) {
      if (inv.isDeleted || inv.lifecycleStatus === 'reversed' || inv.lifecycleStatus === 'cancelled') continue;
      const rate = inv.exchangeRate ?? 1;
      const curCode = inv.currencyCode && inv.currencyCode !== 'YER' ? ` (${inv.currencyCode})` : '';

      for (const line of inv.cashSales) {
        if (line.repName === broker.name) {
          const lineRate = line.exchangeRate ?? rate;
          const lineCur = line.currencyCode || inv.currencyCode || 'YER';
          const lineCurCode = lineCur !== 'YER' ? ` (${lineCur})` : '';
          const lineAmt = line.qty * line.price * lineRate;
          if (lineAmt > 0) {
            moves.push({
              date: line.date || inv.date,
              docRef: `فاتورة ${inv.refNo}`,
              accountName: broker.name,
              invoiceId: inv.id,
              description: `مبيعات نقدية على الدلال: ${line.item} (${formatNum(line.qty)} × ${formatNum(line.price)})${lineCurCode}`,
              debit: lineAmt,
              credit: 0,
            });
          }
        }
      }

      const invBrokerName = inv.repName || inv.cashSales[0]?.repName || '';
      if (invBrokerName === broker.name) {
        const t = calculateInvoiceTotals(inv, settings?.commissionRounding);
        if (inv.discounts > 0) {
          moves.push({
            date: inv.date,
            docRef: `خصم ${inv.refNo}`,
            accountName: broker.name,
            invoiceId: inv.id,
            description: `ترحيل خصميات فاتورة ${inv.refNo} لصالح الدلال${curCode}`,
            debit: 0,
            credit: inv.discounts * rate,
          });
        }
        const withdrawalsSum =
          (inv.expenses.bags || 0) +
          (inv.expenses.labor || 0) +
          (inv.expenses.gate || 0) +
          (inv.expenses.cashAdvance || 0) +
          (inv.expenses.guard || 0);
        if (withdrawalsSum > 0) {
          if (settings?.postInvoiceWithdrawalsAsTotal) {
            moves.push({
              date: inv.date,
              docRef: `مسحوب ${inv.refNo}`,
              accountName: broker.name,
              invoiceId: inv.id,
              description: `ترحيل إجمالي مسحوبات فاتورة ${inv.refNo} لصالح الدلال${curCode}`,
              debit: 0,
              credit: withdrawalsSum * rate,
            });
          } else {
            const labels: Array<[keyof typeof inv.expenses, string]> = [
              ['bags', 'أكياس'],
              ['labor', 'عمال'],
              ['gate', 'بوابة'],
              ['cashAdvance', 'نقد'],
              ['guard', 'حراسة'],
            ];
            for (const [k, defLabel] of labels) {
              const val = inv.expenses[k] || 0;
              if (val <= 0) continue;
              const customName = settings?.invoiceExpenseConfigs?.find((c) => c.key === k)?.name || defLabel;
              moves.push({
                date: inv.date,
                docRef: `مسحوب ${inv.refNo}`,
                accountName: broker.name,
                invoiceId: inv.id,
                description: `${customName} — مسحوبات فاتورة ${inv.refNo} لصالح الدلال${curCode}`,
                debit: 0,
                credit: val * rate,
              });
            }
          }
        }
        if (inv.paid > 0 && inv.cashboxId === `collector:${broker.id}`) {
          moves.push({
            date: inv.date,
            docRef: `مسلم ${inv.refNo}`,
            accountName: broker.name,
            invoiceId: inv.id,
            description: `مسلم للمورد عبر المتحصل ضمن فاتورة ${inv.refNo}${curCode}`,
            debit: 0,
            credit: inv.paid * rate,
          });
        }
        if (t.creditFees > 0) {
          moves.push({
            date: inv.date,
            docRef: `رسوم ${inv.refNo}`,
            accountName: broker.name,
            invoiceId: inv.id,
            description: `ترحيل رسوم الآجل المحملة على العملاء — فاتورة ${inv.refNo}${curCode}`,
            debit: 0,
            credit: t.creditFees * rate,
          });
        }
      }
    }

    for (const v of currencyFilteredVouchers.filter((x) => !x.isDeleted && x.status !== 'reversed' && x.status !== 'cancelled' && x.partyId === broker.id)) {
      const rate = v.exchangeRate ?? 1;
      if (v.type === 'receipt') {
        moves.push({
          date: v.date,
          docRef: `سند قبض ${v.voucherNo}`,
          accountName: broker.name,
          description: v.notes || 'توريد نقدي من الدلال للصندوق',
          debit: 0,
          credit: v.amount * rate,
        });
      } else {
        moves.push({
          date: v.date,
          docRef: `سند صرف ${v.voucherNo}`,
          accountName: broker.name,
          description: v.notes || 'صرف / عهدة نقدية للدلال',
          debit: v.amount * rate,
          credit: 0,
        });
      }
    }
    moves.sort((a, b) => a.date.localeCompare(b.date));
    return { name: broker.name, code: broker.code, balanceMode: 'debit_minus_credit', moves };
  };

  const selectedStatement = useMemo(() => {
    const isMultiMode = selectedAccountIds.length > 1;
    if (isMultiMode) {
      const combinedMoves: LedgerMovement[] = [];
      const names: string[] = [];
      const codes: string[] = [];
      let balanceMode: 'debit_minus_credit' | 'credit_minus_debit' =
        ledgerType === 'suppliers' ? 'credit_minus_debit' : 'debit_minus_credit';
      for (const pid of selectedAccountIds) {
        const res = buildPartyMovements(ledgerType, pid);
        if (res.name) names.push(res.name);
        if (res.code) codes.push(res.code);
        balanceMode = res.balanceMode;
        combinedMoves.push(...res.moves);
      }
      combinedMoves.sort((a, b) => a.date.localeCompare(b.date));
      const sliced = sliceLedgerMovementsByDate(
        combinedMoves,
        balanceMode,
        fromDate || undefined,
        toDate || undefined
      );
      return {
        isMulti: true,
        name: `كشف مجمع (${names.length} حسابات): ${names.slice(0, 3).join('، ')}${names.length > 3 ? '...' : ''}`,
        code: codes.join(' / '),
        ...sliced,
      };
    }

    if (!currentPartyId) {
      return {
        isMulti: false,
        name: '',
        code: '',
        broughtForwardBalance: 0,
        priorCount: 0,
        rows: [] as (LedgerMovement & { running: number })[],
        periodDebit: 0,
        periodCredit: 0,
        finalBalance: 0,
      };
    }

    const single = buildPartyMovements(ledgerType, currentPartyId);
    const sliced = sliceLedgerMovementsByDate(
      single.moves,
      single.balanceMode,
      fromDate || undefined,
      toDate || undefined
    );
    return {
      isMulti: false,
      name: single.name,
      code: single.code,
      ...sliced,
    };
  }, [
    currentPartyId,
    selectedAccountIds,
    ledgerType,
    fromDate,
    toDate,
    suppliers,
    customers,
    brokers,
    chartAccounts,
    currencyFilteredInvoices,
    currencyFilteredVouchers,
    currencyFilteredJournalEntries,
    invoices,
    selectedCurrencies,
    settings,
  ]);

  const displayedStatementRows = useMemo(() => {
    return sortTableRows(selectedStatement.rows, stmtSort.sort, {
      date: (r) => r.date,
      docRef: (r) => r.docRef,
      description: (r) => r.description,
      debit: (r) => r.debit,
      credit: (r) => r.credit,
      running: (r) => r.running,
    });
  }, [selectedStatement.rows, stmtSort.sort]);

  const cycleLedgerType = (dir: 1 | -1) => {
    const order: LedgerTabType[] = ['suppliers', 'customers', 'brokers', 'general'];
    const idx = order.indexOf(ledgerType);
    handleSwitchTab(order[(idx + dir + order.length) % order.length]);
  };

  useShortcutAction({
    search: () => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    },
    print: () => window.print(),
    switchSubTabNext: () => cycleLedgerType(1),
    switchSubTabPrev: () => cycleLedgerType(-1),
    first: () => {
      if (activeList.length > 0) setSelectedPartyId(activeList[0].id);
    },
    last: () => {
      if (activeList.length > 0) setSelectedPartyId(activeList[activeList.length - 1].id);
    },
    prev: () => {
      if (activeList.length === 0) return;
      const idx = activeList.findIndex((p) => p.id === currentPartyId);
      if (idx > 0) setSelectedPartyId(activeList[idx - 1].id);
    },
    next: () => {
      if (activeList.length === 0) return;
      const idx = activeList.findIndex((p) => p.id === currentPartyId);
      if (idx >= 0 && idx < activeList.length - 1) setSelectedPartyId(activeList[idx + 1].id);
    },
    new: () => {
      if (!currentPartyId || ledgerType === 'general') return;
      if (ledgerType === 'suppliers') onQuickVoucher('payment', currentPartyId, 'supplier');
      else if (ledgerType === 'customers') onQuickVoucher('receipt', currentPartyId, 'customer');
      else onQuickVoucher('receipt', currentPartyId, 'broker');
    },
  });

  const groupFilterOptions = useMemo(() => {
    if (ledgerType === 'suppliers') {
      return supplierGroups.map((g) => ({ value: g.id, label: g.name, sublabel: g.code }));
    }
    if (ledgerType === 'customers') {
      return customerGroups.map((g) => ({ value: g.id, label: g.name, sublabel: g.code }));
    }
    if (ledgerType === 'general') {
      const categories = ['أصول', 'التزامات', 'حقوق ملكية', 'إيرادات', 'مصروفات'];
      const parents = chartAccounts.filter((a) => a.isGroup).map((a) => ({
        value: a.id,
        label: a.name,
        sublabel: a.code,
      }));
      return [
        ...categories.map((c) => ({ value: c, label: `تصنيف: ${c}` })),
        ...parents,
      ];
    }
    return [];
  }, [ledgerType, supplierGroups, customerGroups, chartAccounts]);

  const multiAccountOptions = useMemo(() => {
    if (ledgerType === 'suppliers') {
      return suppliers.map((s) => ({ value: s.id, label: s.name, sublabel: s.code }));
    }
    if (ledgerType === 'customers') {
      return customers.map((c) => ({ value: c.id, label: c.name, sublabel: c.code }));
    }
    if (ledgerType === 'brokers') {
      return brokers.map((b) => ({ value: b.id, label: b.name, sublabel: b.code }));
    }
    return chartAccounts
      .filter((a) => !a.isGroup)
      .map((a) => ({ value: a.id, label: a.name, sublabel: a.code }));
  }, [brokers, chartAccounts, customers, ledgerType, suppliers]);

  const currencyFilterOptions = useMemo(
    () =>
      (currencies.length > 0
        ? currencies
        : [{ code: 'YER', name: 'ريال يمني', symbol: 'ر.ي' }]
      ).map((c) => ({ value: c.code, label: `${c.name} (${c.symbol})`, sublabel: c.code })),
    [currencies]
  );

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      {/* Crisp A4 White Print View (#9) */}
      <div className="hidden print-only bg-white text-slate-900 p-4" dir="rtl">
        <ReportLetterhead />
        <div className="text-center mb-3">
          <h2 className="text-base font-bold text-slate-900">كشف حساب: {selectedStatement.name || '—'}</h2>
          <p className="text-[11px] text-slate-600 font-num">
            رقم الحساب: {selectedStatement.code || '—'}
            {(fromDate || toDate) && ` · الفترة: ${fromDate || 'البداية'} إلى ${toDate || 'تاريخه'}`}
          </p>
        </div>
        <table className="w-full text-[11px] border-collapse border border-slate-500">
          <thead className="bg-slate-200 text-slate-900 font-bold">
            <tr>
              <th className="border border-slate-400 px-2 py-1.5 text-right">التاريخ</th>
              <th className="border border-slate-400 px-2 py-1.5 text-right">المستند</th>
              {selectedStatement.isMulti && (
                <th className="border border-slate-400 px-2 py-1.5 text-right">الحساب</th>
              )}
              <th className="border border-slate-400 px-2 py-1.5 text-right">البيان</th>
              <th className="border border-slate-400 px-2 py-1.5 text-left">مدين</th>
              <th className="border border-slate-400 px-2 py-1.5 text-left">دائن</th>
              <th className="border border-slate-400 px-2 py-1.5 text-left">الرصيد</th>
            </tr>
          </thead>
          <tbody>
            {fromDate && (
              <tr className="bg-slate-100 font-bold">
                <td className="border border-slate-300 px-2 py-1 font-num">{formatDateSlash(fromDate)}</td>
                <td className="border border-slate-300 px-2 py-1">رصيد سابق</td>
                {selectedStatement.isMulti && <td className="border border-slate-300 px-2 py-1">—</td>}
                <td className="border border-slate-300 px-2 py-1">رصيد ما قبل الفترة ({selectedStatement.priorCount} حركة)</td>
                <td className="border border-slate-300 px-2 py-1 text-left font-num">—</td>
                <td className="border border-slate-300 px-2 py-1 text-left font-num">—</td>
                <td className="border border-slate-300 px-2 py-1 text-left font-num">
                  {formatNum(selectedStatement.broughtForwardBalance)}
                </td>
              </tr>
            )}
            {displayedStatementRows.map((row, idx) => (
              <tr key={idx}>
                <td className="border border-slate-300 px-2 py-1 font-num">{formatDateSlash(row.date)}</td>
                <td className="border border-slate-300 px-2 py-1">{row.docRef}</td>
                {selectedStatement.isMulti && (
                  <td className="border border-slate-300 px-2 py-1">{row.accountName}</td>
                )}
                <td className="border border-slate-300 px-2 py-1">{row.description}</td>
                <td className="border border-slate-300 px-2 py-1 text-left font-num">
                  {row.debit > 0 ? formatNum(row.debit) : '—'}
                </td>
                <td className="border border-slate-300 px-2 py-1 text-left font-num">
                  {row.credit > 0 ? formatNum(row.credit) : '—'}
                </td>
                <td className="border border-slate-300 px-2 py-1 text-left font-num font-bold">
                  {formatNum(row.running)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-slate-100 font-bold">
            <tr>
              <td colSpan={selectedStatement.isMulti ? 4 : 3} className="border border-slate-400 px-2 py-1.5 text-right">
                الإجمالي والرصيد الختامي
              </td>
              <td className="border border-slate-400 px-2 py-1.5 text-left font-num">
                {formatNum(selectedStatement.periodDebit)}
              </td>
              <td className="border border-slate-400 px-2 py-1.5 text-left font-num">
                {formatNum(selectedStatement.periodCredit)}
              </td>
              <td className="border border-slate-400 px-2 py-1.5 text-left font-num">
                {formatNum(selectedStatement.finalBalance)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Screen UI */}
      <div className="no-print space-y-4">
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-base font-bold text-[var(--erp-heading-text)]">كشوفات الحساب والأرصدة</h1>
              <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
                متابعة مستحقات المزارعين، ذمم عملاء الآجل، حسابات الدلالين، وكافة الحسابات الفرعية مع التصفية بأكثر من حساب والفترة الزمنية
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div
                className="flex flex-wrap items-center gap-1 p-1 bg-[var(--erp-surface-2)] border border-[var(--erp-border)]"
                title="التبديل بين الكشوفات (Alt+PgDn / Alt+PgUp)"
              >
                <button
                  type="button"
                  onClick={() => handleSwitchTab('suppliers')}
                  className={`px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    ledgerType === 'suppliers'
                      ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                      : 'text-[var(--erp-text-muted)] hover:text-[var(--erp-text)] hover:bg-[var(--erp-surface)]'
                  }`}
                >
                  الموردون (المزارعون)
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchTab('customers')}
                  className={`px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    ledgerType === 'customers'
                      ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                      : 'text-[var(--erp-text-muted)] hover:text-[var(--erp-text)] hover:bg-[var(--erp-surface)]'
                  }`}
                >
                  العملاء (الآجل)
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchTab('brokers')}
                  className={`px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    ledgerType === 'brokers'
                      ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                      : 'text-[var(--erp-text-muted)] hover:text-[var(--erp-text)] hover:bg-[var(--erp-surface)]'
                  }`}
                >
                  الدلالون (المندوبون)
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchTab('general')}
                  className={`px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    ledgerType === 'general'
                      ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                      : 'text-[var(--erp-text-muted)] hover:text-[var(--erp-text)] hover:bg-[var(--erp-surface)]'
                  }`}
                >
                  حساب عام
                </button>
              </div>

              <button
                type="button"
                onClick={() => window.print()}
                title="طباعة الكشف / تصدير PDF (F8 أو Ctrl+P)"
                className="flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة / PDF</span>
                <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
                  F8
                </kbd>
              </button>
            </div>
          </div>

          {/* Filters: Search + Multi-Account (#10) + Currency + Group + Date Range (#7) + Sort */}
          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[var(--erp-border)]">
            <div className="relative">
              <Search className="w-4 h-4 text-[var(--erp-text-soft)] absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث بالاسم أو الرقم... (F3)"
                title="التركيز على البحث (F3 أو Ctrl+F)"
                className="h-9 border border-[var(--erp-border-strong)] pr-9 pl-3 text-xs rounded-lg bg-[var(--erp-input-bg)] w-52 focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
            </div>

            <MultiSelectFilter
              label="تصفية بأكثر من حساب"
              selectedValues={selectedAccountIds}
              onChange={setSelectedAccountIds}
              options={multiAccountOptions}
              placeholder="كل الحسابات"
              className="min-w-[205px]"
            />

            <MultiSelectFilter
              label="العملة"
              selectedValues={selectedCurrencies}
              onChange={setSelectedCurrencies}
              options={currencyFilterOptions}
              placeholder="كل العملات"
              className="min-w-[165px]"
            />

            {groupFilterOptions.length > 0 && (
              <MultiSelectFilter
                label={ledgerType === 'general' ? 'التصنيف / المجموعة' : 'المجموعة'}
                selectedValues={selectedGroups}
                onChange={setSelectedGroups}
                options={groupFilterOptions}
                placeholder="كل المجموعات"
                className="min-w-[185px]"
              />
            )}

            {/* #7 Date Window (with Brought-Forward Opening Balance) */}
            <div className="flex items-center gap-1.5 text-xs bg-[var(--erp-surface-2)] border border-[var(--erp-border)] px-2.5 py-1 rounded-lg">
              <Calendar className="w-3.5 h-3.5 text-[var(--erp-text-soft)]" />
              <label className="font-semibold">من:</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-0.5 font-num text-xs"
              />
              <label className="font-semibold">إلى:</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-2 py-0.5 font-num text-xs"
              />
              {(fromDate || toDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setFromDate('');
                    setToDate('');
                  }}
                  title="إلغاء تحديد الفترة وعرض جميع الحركات"
                  className="p-1 text-[var(--erp-text-soft)] hover:text-[var(--erp-text)] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="w-48">
              <AutocompleteSelect
                size="md"
                value={sortBy}
                onChange={(val) => {
                  leftSort.setSort({ key: null, direction: 'asc' });
                  setSortBy(val as 'default' | 'name' | 'code' | 'balance_desc' | 'balance_asc');
                }}
                options={[
                  { value: 'default', label: 'الترتيب: الافتراضي' },
                  { value: 'code', label: 'الترتيب: رقم الحساب' },
                  { value: 'name', label: 'الترتيب: الاسم (أ-ي)' },
                  { value: 'balance_desc', label: 'الترتيب: الرصيد (الأعلى أولاً)' },
                  { value: 'balance_asc', label: 'الترتيب: الرصيد (الأقل أولاً)' },
                ]}
                searchPlaceholder="اختر طريقة الترتيب..."
              />
            </div>
          </div>
        </div>

        {/* 2-Column Split: Accounts Table + Selected Statement */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Accounts Summary List */}
          <div className="lg:col-span-6 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
            <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-3 py-2 text-xs font-semibold flex justify-between">
              <span>
                {ledgerType === 'suppliers'
                  ? 'قائمة المزارعين والموردين'
                  : ledgerType === 'customers'
                  ? 'قائمة عملاء البيع الآجل'
                  : ledgerType === 'general'
                  ? 'الحسابات الفرعية العامة (دليل الحسابات)'
                  : 'قائمة الدلالين والمندوبين'}
              </span>
              <span className="font-num">{activeList.length} حساب</span>
            </div>
            <div className="overflow-auto max-h-[560px]">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)] sticky top-0">
                  {ledgerType === 'suppliers' ? (
                    <tr>
                      <SortableTh sortKey="code" sort={leftSort.sort} onSort={leftSort.onSort} className="border-b border-[var(--erp-border)] px-3 py-2">الرقم</SortableTh>
                      <SortableTh sortKey="name" sort={leftSort.sort} onSort={leftSort.onSort} className="border-b border-[var(--erp-border)] px-3 py-2">اسم المورد</SortableTh>
                      <SortableTh sortKey="col3" sort={leftSort.sort} onSort={leftSort.onSort} align="center" className="border-b border-[var(--erp-border)] px-2 py-2">الفواتير</SortableTh>
                      <SortableTh sortKey="col4" sort={leftSort.sort} onSort={leftSort.onSort} align="left" className="border-b border-[var(--erp-border)] px-3 py-2">الصافي</SortableTh>
                      <SortableTh sortKey="col5" sort={leftSort.sort} onSort={leftSort.onSort} align="left" className="border-b border-[var(--erp-border)] px-3 py-2">المدفوع</SortableTh>
                      <SortableTh sortKey="balance" sort={leftSort.sort} onSort={leftSort.onSort} align="left" className="border-b border-[var(--erp-border)] px-3 py-2">الرصيد المستحق</SortableTh>
                    </tr>
                  ) : ledgerType === 'customers' ? (
                    <tr>
                      <SortableTh sortKey="code" sort={leftSort.sort} onSort={leftSort.onSort} className="border-b border-[var(--erp-border)] px-3 py-2">الرقم</SortableTh>
                      <SortableTh sortKey="name" sort={leftSort.sort} onSort={leftSort.onSort} className="border-b border-[var(--erp-border)] px-3 py-2">اسم العميل</SortableTh>
                      <SortableTh sortKey="col3" sort={leftSort.sort} onSort={leftSort.onSort} align="center" className="border-b border-[var(--erp-border)] px-2 py-2">الكمية</SortableTh>
                      <SortableTh sortKey="col4" sort={leftSort.sort} onSort={leftSort.onSort} align="left" className="border-b border-[var(--erp-border)] px-3 py-2">المسحوبات + رسوم</SortableTh>
                      <SortableTh sortKey="col5" sort={leftSort.sort} onSort={leftSort.onSort} align="left" className="border-b border-[var(--erp-border)] px-3 py-2">المقبوض</SortableTh>
                      <SortableTh sortKey="balance" sort={leftSort.sort} onSort={leftSort.onSort} align="left" className="border-b border-[var(--erp-border)] px-3 py-2">المتبقي عليه</SortableTh>
                    </tr>
                  ) : ledgerType === 'general' ? (
                    <tr>
                      <SortableTh sortKey="code" sort={leftSort.sort} onSort={leftSort.onSort} className="border-b border-[var(--erp-border)] px-3 py-2">الكود</SortableTh>
                      <SortableTh sortKey="name" sort={leftSort.sort} onSort={leftSort.onSort} className="border-b border-[var(--erp-border)] px-3 py-2">اسم الحساب</SortableTh>
                      <SortableTh sortKey="col3" sort={leftSort.sort} onSort={leftSort.onSort} align="center" className="border-b border-[var(--erp-border)] px-2 py-2">التصنيف</SortableTh>
                      <SortableTh sortKey="col4" sort={leftSort.sort} onSort={leftSort.onSort} align="left" className="border-b border-[var(--erp-border)] px-2 py-2">حركة مدين</SortableTh>
                      <SortableTh sortKey="col5" sort={leftSort.sort} onSort={leftSort.onSort} align="left" className="border-b border-[var(--erp-border)] px-2 py-2">حركة دائن</SortableTh>
                      <SortableTh sortKey="balance" sort={leftSort.sort} onSort={leftSort.onSort} align="left" className="border-b border-[var(--erp-border)] px-3 py-2">الرصيد</SortableTh>
                    </tr>
                  ) : (
                    <tr>
                      <SortableTh sortKey="code" sort={leftSort.sort} onSort={leftSort.onSort} className="border-b border-[var(--erp-border)] px-3 py-2">الرقم</SortableTh>
                      <SortableTh sortKey="name" sort={leftSort.sort} onSort={leftSort.onSort} className="border-b border-[var(--erp-border)] px-3 py-2">اسم الدلال</SortableTh>
                      <SortableTh sortKey="col3" sort={leftSort.sort} onSort={leftSort.onSort} align="left" className="border-b border-[var(--erp-border)] px-2 py-2">النقدي (عليه)</SortableTh>
                      <SortableTh sortKey="col4" sort={leftSort.sort} onSort={leftSort.onSort} align="left" className="border-b border-[var(--erp-border)] px-2 py-2">خصم ومسحوب (له)</SortableTh>
                      <SortableTh sortKey="col5" sort={leftSort.sort} onSort={leftSort.onSort} align="left" className="border-b border-[var(--erp-border)] px-2 py-2">الرسوم (له)</SortableTh>
                      <SortableTh sortKey="balance" sort={leftSort.sort} onSort={leftSort.onSort} align="left" className="border-b border-[var(--erp-border)] px-3 py-2">صافي الرصيد</SortableTh>
                    </tr>
                  )}
                </thead>
                <tbody>
                  {ledgerType === 'suppliers' &&
                    (activeList as typeof supplierSummaries).map((s) => (
                      <tr
                        key={s.id}
                        onClick={() => {
                          setSelectedAccountIds([]);
                          setSelectedPartyId(s.id);
                        }}
                        className={`cursor-pointer border-b border-[var(--erp-border)] transition-colors ${
                          currentPartyId === s.id && !selectedStatement.isMulti
                            ? 'bg-[var(--erp-brand-soft)] font-semibold'
                            : 'hover:bg-[var(--erp-row-hover)]'
                        }`}
                      >
                        <td className="px-3 py-2.5 font-num text-[var(--erp-text-soft)]">{s.code}</td>
                        <td className="px-3 py-2.5 text-[var(--erp-text)]">
                          <div>{s.name}</div>
                          <div className="text-[11px] text-[var(--erp-text-soft)]">{s.region}</div>
                        </td>
                        <td className="px-2 py-2.5 text-center font-num">{s.invoiceCount}</td>
                        <td className="px-3 py-2.5 text-left font-num">{formatNum(s.net)}</td>
                        <td className="px-3 py-2.5 text-left font-num text-emerald-700 dark:text-emerald-400">
                          {formatNum(s.totalPaid)}
                        </td>
                        <td className="px-3 py-2.5 text-left font-num font-bold text-[var(--erp-brand-text)]">
                          {formatNum(s.balance)}
                        </td>
                      </tr>
                    ))}

                  {ledgerType === 'customers' &&
                    (activeList as typeof customerSummaries).map((c) => (
                      <tr
                        key={c.id}
                        onClick={() => {
                          setSelectedAccountIds([]);
                          setSelectedPartyId(c.id);
                        }}
                        className={`cursor-pointer border-b border-[var(--erp-border)] transition-colors ${
                          currentPartyId === c.id && !selectedStatement.isMulti
                            ? 'bg-[var(--erp-brand-soft)] font-semibold'
                            : 'hover:bg-[var(--erp-row-hover)]'
                        }`}
                      >
                        <td className="px-3 py-2.5 font-num text-[var(--erp-text-soft)]">{c.code}</td>
                        <td className="px-3 py-2.5 text-[var(--erp-text)]">{c.name}</td>
                        <td className="px-2 py-2.5 text-center font-num">{formatNum(c.qty)}</td>
                        <td className="px-3 py-2.5 text-left font-num">{formatNum(c.purchases + c.fees)}</td>
                        <td className="px-3 py-2.5 text-left font-num text-emerald-700 dark:text-emerald-400">
                          {formatNum(c.receipts)}
                        </td>
                        <td className="px-3 py-2.5 text-left font-num font-bold text-red-700 dark:text-red-400">
                          {formatNum(c.balance)}
                        </td>
                      </tr>
                    ))}

                  {ledgerType === 'brokers' &&
                    (activeList as typeof brokerSummaries).map((b) => (
                      <tr
                        key={b.id}
                        onClick={() => {
                          setSelectedAccountIds([]);
                          setSelectedPartyId(b.id);
                        }}
                        className={`cursor-pointer border-b border-[var(--erp-border)] transition-colors ${
                          currentPartyId === b.id && !selectedStatement.isMulti
                            ? 'bg-[var(--erp-brand-soft)] font-semibold'
                            : 'hover:bg-[var(--erp-row-hover)]'
                        }`}
                      >
                        <td className="px-3 py-2.5 font-num text-[var(--erp-text-soft)]">{b.code}</td>
                        <td className="px-3 py-2.5 text-[var(--erp-text)]">
                          <div>{b.name}</div>
                          <div className="text-[11px] text-[var(--erp-text-soft)]">{b.role}</div>
                        </td>
                        <td className="px-2 py-2.5 text-left font-num text-red-700 dark:text-red-400">
                          {formatNum(b.cashSalesDebit)}
                        </td>
                        <td className="px-2 py-2.5 text-left font-num text-emerald-700 dark:text-emerald-400">
                          {formatNum(b.discountsCredit + b.withdrawalsCredit)}
                        </td>
                        <td className="px-2 py-2.5 text-left font-num text-emerald-700 dark:text-emerald-400">
                          {formatNum(b.feesCredit)}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-left font-num font-bold ${
                            b.balance > 0
                              ? 'text-red-700 dark:text-red-400'
                              : b.balance < 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-[var(--erp-text-muted)]'
                          }`}
                        >
                          {formatNum(b.balance)}
                        </td>
                      </tr>
                    ))}

                  {ledgerType === 'general' &&
                    (activeList as typeof generalAccountSummaries).map((acc) => (
                      <tr
                        key={acc.id}
                        onClick={() => {
                          setSelectedAccountIds([]);
                          setSelectedPartyId(acc.id);
                        }}
                        className={`cursor-pointer border-b border-[var(--erp-border)] transition-colors ${
                          currentPartyId === acc.id && !selectedStatement.isMulti
                            ? 'bg-[var(--erp-brand-soft)] font-semibold'
                            : 'hover:bg-[var(--erp-row-hover)]'
                        }`}
                      >
                        <td className="px-3 py-2.5 font-num text-[var(--erp-text-soft)]">{acc.code}</td>
                        <td className="px-3 py-2.5 text-[var(--erp-text)]">
                          <div>{acc.name}</div>
                          <div className="text-[11px] text-[var(--erp-text-soft)]">
                            {acc.nature} {acc.currencyCode ? `· ${acc.currencyCode}` : ''}
                          </div>
                        </td>
                        <td className="px-2 py-2.5 text-center text-[var(--erp-text-muted)]">{acc.category}</td>
                        <td className="px-2 py-2.5 text-left font-num text-emerald-700 dark:text-emerald-400">
                          {formatNum(acc.periodDebit)}
                        </td>
                        <td className="px-2 py-2.5 text-left font-num text-red-700 dark:text-red-400">
                          {formatNum(acc.periodCredit)}
                        </td>
                        <td className="px-3 py-2.5 text-left font-num font-bold text-[var(--erp-brand-text)]">
                          {formatNum(acc.balance)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Detailed Account Statement */}
          <div className="lg:col-span-6 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
            <div className="bg-[var(--erp-surface-2)] border-b border-[var(--erp-border-strong)] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[var(--erp-heading-text)] flex items-center gap-1.5">
                  <FileText className="w-4 h-4" />
                  كشف حساب: {selectedStatement.name || '—'}
                </h2>
                <p className="text-[11px] text-[var(--erp-text-soft)] font-num">
                  رقم الحساب: {selectedStatement.code || '—'}
                  {(fromDate || toDate) && ` · من ${fromDate || 'البداية'} إلى ${toDate || 'تاريخه'}`}
                </p>
              </div>
              {currentPartyId && !selectedStatement.isMulti && ledgerType !== 'general' && (
                <button
                  type="button"
                  onClick={() => {
                    if (ledgerType === 'suppliers') {
                      onQuickVoucher('payment', currentPartyId, 'supplier');
                    } else if (ledgerType === 'customers') {
                      onQuickVoucher('receipt', currentPartyId, 'customer');
                    } else {
                      onQuickVoucher('receipt', currentPartyId, 'broker');
                    }
                  }}
                  title="تسجيل سند سريع لهذا الحساب (F2)"
                  className="px-3 py-1.5 text-xs font-semibold bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] cursor-pointer whitespace-nowrap flex items-center gap-1.5"
                >
                  <span>
                    {ledgerType === 'suppliers'
                      ? '+ تسجيل سند صرف للمورد'
                      : ledgerType === 'customers'
                      ? '+ تسجيل سند قبض من العميل'
                      : '+ تسجيل سند قبض من الدلال'}
                  </span>
                  <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
                    F2
                  </kbd>
                </button>
              )}
            </div>

            <div className="overflow-auto max-h-[480px]">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] sticky top-0">
                  <tr>
                    <SortableTh sortKey="date" sort={stmtSort.sort} onSort={stmtSort.onSort} className="px-2.5 py-2">التاريخ</SortableTh>
                    <SortableTh sortKey="docRef" sort={stmtSort.sort} onSort={stmtSort.onSort} className="px-2.5 py-2">المستند</SortableTh>
                    {selectedStatement.isMulti && <th className="px-2.5 py-2 text-right">الحساب</th>}
                    <SortableTh sortKey="description" sort={stmtSort.sort} onSort={stmtSort.onSort} className="px-2.5 py-2">البيان</SortableTh>
                    <SortableTh sortKey="debit" sort={stmtSort.sort} onSort={stmtSort.onSort} align="left" className="px-2.5 py-2">مدين</SortableTh>
                    <SortableTh sortKey="credit" sort={stmtSort.sort} onSort={stmtSort.onSort} align="left" className="px-2.5 py-2">دائن</SortableTh>
                    <SortableTh sortKey="running" sort={stmtSort.sort} onSort={stmtSort.onSort} align="left" className="px-2.5 py-2">الرصيد</SortableTh>
                  </tr>
                </thead>
                <tbody>
                  {fromDate && (
                    <tr className="border-b border-[var(--erp-border-strong)] bg-amber-50/70 dark:bg-amber-950/30 font-semibold">
                      <td className="px-2.5 py-2 font-num whitespace-nowrap">{formatDateSlash(fromDate)}</td>
                      <td className="px-2.5 py-2 whitespace-nowrap text-amber-800 dark:text-amber-300">رصيد سابق</td>
                      {selectedStatement.isMulti && <td className="px-2.5 py-2">—</td>}
                      <td className="px-2.5 py-2 text-[var(--erp-text)]">
                        رصيد سابق ما قبل الفترة ({selectedStatement.priorCount} حركة سابقة)
                      </td>
                      <td className="px-2.5 py-2 text-left font-num">—</td>
                      <td className="px-2.5 py-2 text-left font-num">—</td>
                      <td className="px-2.5 py-2 text-left font-num font-bold text-amber-900 dark:text-amber-200">
                        {formatNum(selectedStatement.broughtForwardBalance)}
                      </td>
                    </tr>
                  )}

                  {displayedStatementRows.map((row, idx) => (
                    <tr key={idx} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                      <td className="px-2.5 py-2 font-num whitespace-nowrap">{formatDateSlash(row.date)}</td>
                      <td className="px-2.5 py-2 whitespace-nowrap">
                        {row.invoiceId ? (
                          <button
                            type="button"
                            onClick={() => onOpenInvoice(row.invoiceId!)}
                            className="inline-flex items-center gap-0.5 text-blue-700 dark:text-sky-400 hover:underline font-medium cursor-pointer"
                          >
                            {row.docRef}
                            <ArrowUpLeft className="w-3 h-3" />
                          </button>
                        ) : (
                          <span className="font-medium text-[var(--erp-text-muted)]">{row.docRef}</span>
                        )}
                      </td>
                      {selectedStatement.isMulti && (
                        <td className="px-2.5 py-2 font-semibold text-[var(--erp-brand-text)] whitespace-nowrap">
                          {row.accountName}
                        </td>
                      )}
                      <td className="px-2.5 py-2 text-[var(--erp-text-muted)]">{row.description}</td>
                      <td className="px-2.5 py-2 text-left font-num text-red-700 dark:text-red-400">
                        {row.debit > 0 ? formatNum(row.debit) : '—'}
                      </td>
                      <td className="px-2.5 py-2 text-left font-num text-emerald-700 dark:text-emerald-400">
                        {row.credit > 0 ? formatNum(row.credit) : '—'}
                      </td>
                      <td className="px-2.5 py-2 text-left font-num font-bold text-[var(--erp-brand-text)]">
                        {formatNum(row.running)}
                      </td>
                    </tr>
                  ))}
                  {displayedStatementRows.length === 0 && (
                    <tr>
                      <td colSpan={selectedStatement.isMulti ? 7 : 6} className="py-10 text-center text-[var(--erp-text-soft)]">
                        {fromDate || toDate
                          ? 'لا توجد حركات مسجلة ضمن الفترة المحددة — يمكنك إلغاء الفلتر الزمني لعرض كل الحركات'
                          : 'لا توجد حركات مسجلة لهذا الحساب حتى الآن'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="bg-[var(--erp-surface-2)] border-t border-[var(--erp-border-strong)] px-4 py-2.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--erp-text-muted)]">
                {ledgerType === 'suppliers'
                  ? 'صافي الرصيد المستحق للمزارع:'
                  : ledgerType === 'customers'
                  ? 'إجمالي الرصيد المتبقي على العميل:'
                  : ledgerType === 'general'
                  ? 'الرصيد الختامي للحساب العام:'
                  : 'صافي حساب الدلال (عليه موجب / له سالب):'}
              </span>
              <span className="text-base font-num font-bold text-[var(--erp-brand-text)]">
                {formatNum(selectedStatement.finalBalance)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
