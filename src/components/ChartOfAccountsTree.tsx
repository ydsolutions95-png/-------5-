import React, { useMemo, useRef, useState } from 'react';
import { useShortcutAction } from '../utils/shortcuts';
import {
  ChevronDown,
  ChevronLeft,
  Folder,
  FolderOpen,
  FileSpreadsheet,
  Plus,
  Pencil,
  Trash2,
  Search,
  X,
} from 'lucide-react';
import {
  AccountCategory,
  AccountGroup,
  AccountNature,
  BrokerEmployee,
  Cashbox,
  CashboxTransfer,
  ChartAccount,
  ConsignmentInvoice,
  CreditCustomer,
  FarmerSupplier,
  JournalEntry,
  Voucher,
} from '../types/accounting';
import { calculateBrokerSummary, calculateCashboxBalances, calculateInvoiceTotals, formatNum } from '../utils/format';
import { AutocompleteSelect } from './ui/AutocompleteSelect';

interface ChartOfAccountsTreeProps {
  accounts: ChartAccount[];
  accountGroups: AccountGroup[];
  invoices: ConsignmentInvoice[];
  suppliers: FarmerSupplier[];
  customers: CreditCustomer[];
  brokers: BrokerEmployee[];
  vouchers: Voucher[];
  cashboxes: Cashbox[];
  journalEntries?: JournalEntry[];
  transfers?: CashboxTransfer[];
  onAddAccount: (acc: Omit<ChartAccount, 'id'>) => ChartAccount;
  onUpdateAccount: (acc: ChartAccount) => void;
  onDeleteAccount: (id: string) => void;
}

interface ComputedTreeNode extends ChartAccount {
  children: ComputedTreeNode[];
  balance: number;
  isVirtualSubLedger?: boolean;
}

export const ChartOfAccountsTree: React.FC<ChartOfAccountsTreeProps> = ({
  accounts,
  accountGroups,
  invoices,
  suppliers,
  customers,
  brokers,
  vouchers,
  cashboxes,
  journalEntries = [],
  transfers = [],
  onAddAccount,
  onUpdateAccount,
  onDeleteAccount,
}) => {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(accounts.filter((a) => a.isGroup).map((a) => a.id))
  );
  const [selectedId, setSelectedId] = useState<string>(accounts[0]?.id ?? 'coa-1');
  const [search, setSearch] = useState('');
  const [modalMode, setModalMode] = useState<'add' | 'edit' | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // Modal Form state
  const [formCode, setFormCode] = useState('');
  const [formName, setFormName] = useState('');
  const [formParentId, setFormParentId] = useState<string | null>(null);
  const [formGroupId, setFormGroupId] = useState<string>('');
  const [formCategory, setFormCategory] = useState<AccountCategory>('أصول');
  const [formNature, setFormNature] = useState<AccountNature>('مدين');
  const [formIsGroup, setFormIsGroup] = useState(false);
  const [formOpening, setFormOpening] = useState('0');

  // Compute live balances for dynamic sub-ledger accounts & revenues
  const liveMetrics = useMemo(() => {
    let totalCommission = 0;
    // Credit sale fees are charged to customers and credited directly to broker accounts (coa-1103),
    // not recognized in agency fee revenue (coa-4102).
    const totalFees = 0;
    const cashboxBalances = calculateCashboxBalances(cashboxes, vouchers, transfers, [], journalEntries, invoices);

    // Compute posted manual journal entry movements per account
    const manualJeDelta = new Map<string, number>();
    for (const je of journalEntries) {
      if (je.isDeleted || !je.isPosted || je.isReversed) continue;
      if (je.sourceType && je.sourceType !== 'manual' && je.sourceType !== 'cashbox_session') continue;
      const jeRate = je.exchangeRate ?? 1;
      for (const line of je.lines) {
        const acc = accounts.find((a) => a.id === line.accountId || a.code === line.accountCode);
        if (!acc) continue;
        // Skip cashbox accounts here as calculateCashboxBalances already accounts for them
        if (acc.code === '110101' || acc.code === '110102') continue;
        const lRate = line.exchangeRate ?? jeRate;
        const netDr = ((line.debit || 0) - (line.credit || 0)) * lRate;
        const signed = acc.nature === 'مدين' ? netDr : -netDr;
        manualJeDelta.set(acc.id, (manualJeDelta.get(acc.id) ?? 0) + signed);
      }
    }

    for (const inv of invoices) {
      if (inv.isDeleted || inv.lifecycleStatus === 'reversed' || inv.lifecycleStatus === 'cancelled') continue;
      const rate = inv.exchangeRate ?? 1;
      const t = calculateInvoiceTotals(inv);
      totalCommission += t.appliedCommission * rate;
    }

    const customerNodes: ComputedTreeNode[] = customers.map((c) => {
      let purchases = 0;
      for (const inv of invoices) {
        if (inv.isDeleted || inv.lifecycleStatus === 'reversed' || inv.lifecycleStatus === 'cancelled') continue;
        const rate = inv.exchangeRate ?? 1;
        for (const l of inv.creditSales) {
          if (l.customerId === c.id) {
            const lineRate = l.exchangeRate ?? rate;
            purchases += (l.qty * l.price + l.fees) * lineRate;
          }
        }
      }
      const receipts = vouchers
        .filter((v) => !v.isDeleted && v.status !== 'reversed' && v.status !== 'cancelled' && v.type === 'receipt' && v.partyId === c.id)
        .reduce((a, v) => a + v.amount * (v.exchangeRate ?? 1), 0);
      return {
        id: `virt-cus-${c.id}`,
        code: `1102-${c.code}`,
        name: c.name,
        parentId: 'coa-1102',
        category: 'أصول',
        nature: 'مدين',
        isGroup: false,
        openingBalance: c.openingBalance,
        children: [],
        balance: c.openingBalance + purchases - receipts,
        isVirtualSubLedger: true,
      };
    });

    const supplierNodes: ComputedTreeNode[] = suppliers.map((s) => {
      let net = 0;
      let paid = 0;
      for (const inv of invoices.filter((i) => !i.isDeleted && i.lifecycleStatus !== 'reversed' && i.lifecycleStatus !== 'cancelled' && i.supplierId === s.id)) {
        const rate = inv.exchangeRate ?? 1;
        net += calculateInvoiceTotals(inv).netPayable * rate;
        paid += inv.paid * rate;
      }
      const vPaid = vouchers
        .filter((v) => !v.isDeleted && v.status !== 'reversed' && v.status !== 'cancelled' && v.type === 'payment' && v.partyId === s.id)
        .reduce((a, v) => a + v.amount * (v.exchangeRate ?? 1), 0);
      return {
        id: `virt-sup-${s.id}`,
        code: `2101-${s.code}`,
        name: s.name,
        parentId: 'coa-2101',
        category: 'التزامات',
        nature: 'دائن',
        isGroup: false,
        openingBalance: s.openingBalance,
        children: [],
        balance: s.openingBalance + net - paid - vPaid,
        isVirtualSubLedger: true,
      };
    });

    const brokerNodes: ComputedTreeNode[] = brokers.map((b) => {
      const summary = calculateBrokerSummary(b, invoices, vouchers);
      return {
        id: `virt-emp-${b.id}`,
        code: `1103-${b.code}`,
        name: `${b.name} (${b.role})`,
        parentId: 'coa-1103',
        category: 'أصول',
        nature: 'مدين',
        isGroup: false,
        openingBalance: b.openingBalance,
        children: [],
        balance: summary.balance,
        isVirtualSubLedger: true,
      };
    });

    return {
      totalCommission,
      totalFees,
      cashbox1Balance: cashboxBalances.get('cb-1')?.balance ?? cashboxes[0]?.openingBalance ?? 0,
      cashbox2Balance: cashboxBalances.get('cb-2')?.balance ?? cashboxes[1]?.openingBalance ?? 0,
      manualJeDelta,
      customerNodes,
      supplierNodes,
      brokerNodes,
    };
  }, [invoices, customers, suppliers, brokers, vouchers, cashboxes, accounts, journalEntries, transfers]);

  // Build hierarchical tree and roll up child balances
  const { treeRoots, flatById } = useMemo(() => {
    const nodeMap = new Map<string, ComputedTreeNode>();
    for (const acc of accounts) {
      let baseBalance = acc.openingBalance + (liveMetrics.manualJeDelta.get(acc.id) ?? 0);
      if (acc.id === 'coa-110101') baseBalance = liveMetrics.cashbox1Balance;
      else if (acc.id === 'coa-110102') baseBalance = liveMetrics.cashbox2Balance;
      else if (acc.linkedEntity === 'commission') baseBalance = acc.openingBalance + liveMetrics.totalCommission + (liveMetrics.manualJeDelta.get(acc.id) ?? 0);
      else if (acc.linkedEntity === 'fees') baseBalance = acc.openingBalance + liveMetrics.totalFees + (liveMetrics.manualJeDelta.get(acc.id) ?? 0);

      nodeMap.set(acc.id, {
        ...acc,
        children: [],
        balance: baseBalance,
      });
    }

    const roots: ComputedTreeNode[] = [];
    for (const acc of accounts) {
      const node = nodeMap.get(acc.id)!;
      if (acc.parentId && nodeMap.has(acc.parentId)) {
        nodeMap.get(acc.parentId)!.children.push(node);
      } else {
        roots.push(node);
      }
    }

    // Attach dynamic sub-ledger accounts (Customers, Suppliers, Brokers)
    if (nodeMap.has('coa-1102')) {
      for (const cn of liveMetrics.customerNodes) {
        nodeMap.get('coa-1102')!.children.push(cn);
        nodeMap.set(cn.id, cn);
      }
    }
    if (nodeMap.has('coa-2101')) {
      for (const sn of liveMetrics.supplierNodes) {
        nodeMap.get('coa-2101')!.children.push(sn);
        nodeMap.set(sn.id, sn);
      }
    }
    if (nodeMap.has('coa-1103')) {
      for (const bn of liveMetrics.brokerNodes) {
        nodeMap.get('coa-1103')!.children.push(bn);
        nodeMap.set(bn.id, bn);
      }
    }

    const rollUp = (node: ComputedTreeNode): number => {
      node.children.sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
      if (node.children.length === 0) return node.balance;
      const sumChildren = node.children.reduce((acc, child) => acc + rollUp(child), 0);
      node.balance = node.openingBalance + sumChildren;
      return node.balance;
    };

    roots.sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
    for (const r of roots) rollUp(r);

    return { treeRoots: roots, flatById: nodeMap };
  }, [accounts, liveMetrics]);

  const selectedAccount = flatById.get(selectedId) ?? treeRoots[0];

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAll = () => {
    const allGroupIds = accounts.filter((a) => a.isGroup).map((a) => a.id);
    setExpandedIds(new Set(allGroupIds));
  };

  const collapseAll = () => {
    setExpandedIds(new Set());
  };

  const suggestChildCode = (parent: ChartAccount | null): string => {
    if (!parent) {
      const topCodes = accounts.filter((a) => !a.parentId).map((a) => Number(a.code) || 0);
      return String((Math.max(0, ...topCodes) || 0) + 1);
    }
    const siblings = accounts.filter((a) => a.parentId === parent.id);
    const nextIdx = siblings.length + 1;
    const suffix = parent.code.length >= 4 ? String(nextIdx).padStart(2, '0') : String(nextIdx);
    return `${parent.code}${suffix}`;
  };

  const openAddChild = (parent: ChartAccount | null) => {
    setModalMode('add');
    setFormParentId(parent ? parent.id : null);
    setFormGroupId(parent?.groupId ?? '');
    setFormCode(suggestChildCode(parent));
    setFormName('');
    setFormCategory(parent ? parent.category : 'أصول');
    setFormNature(parent ? parent.nature : 'مدين');
    setFormIsGroup(false);
    setFormOpening('0');
  };

  const openEditSelected = () => {
    if (!selectedAccount || selectedAccount.isVirtualSubLedger) return;
    setModalMode('edit');
    setFormParentId(selectedAccount.parentId);
    setFormGroupId(selectedAccount.groupId ?? '');
    setFormCode(selectedAccount.code);
    setFormName(selectedAccount.name);
    setFormCategory(selectedAccount.category);
    setFormNature(selectedAccount.nature);
    setFormIsGroup(selectedAccount.isGroup);
    setFormOpening(String(selectedAccount.openingBalance));
  };

  const handleSaveModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formCode.trim()) return;
    if (modalMode === 'add') {
      const created = onAddAccount({
        code: formCode.trim(),
        name: formName.trim(),
        parentId: formParentId,
        groupId: formGroupId || undefined,
        category: formCategory,
        nature: formNature,
        isGroup: formIsGroup,
        openingBalance: formIsGroup ? 0 : Number(formOpening) || 0,
      });
      if (formParentId) {
        setExpandedIds((prev) => new Set(prev).add(formParentId));
      }
      setSelectedId(created.id);
    } else if (modalMode === 'edit' && selectedAccount && !selectedAccount.isVirtualSubLedger) {
      onUpdateAccount({
        ...selectedAccount,
        code: formCode.trim(),
        name: formName.trim(),
        groupId: formGroupId || undefined,
        category: formCategory,
        nature: formNature,
        isGroup: formIsGroup,
        openingBalance: formIsGroup ? 0 : Number(formOpening) || 0,
      });
    }
    setModalMode(null);
  };

  useShortcutAction({
    new: () => {
      if (selectedAccount && !selectedAccount.isVirtualSubLedger && selectedAccount.isGroup) {
        openAddChild(selectedAccount);
      } else {
        openAddChild(null);
      }
    },
    search: () => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    },
    save: () => {
      if (modalMode) formRef.current?.requestSubmit();
    },
    delete: () => {
      if (
        selectedAccount &&
        !selectedAccount.isVirtualSubLedger &&
        !selectedAccount.isSystem &&
        selectedAccount.children.length === 0
      ) {
        onDeleteAccount(selectedAccount.id);
        setSelectedId(treeRoots[0]?.id ?? '');
      }
    },
    closeModal: () => {
      if (modalMode) setModalMode(null);
    },
  });

  const matchesSearch = (node: ComputedTreeNode): boolean => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    if (node.name.toLowerCase().includes(q) || node.code.toLowerCase().includes(q)) return true;
    return node.children.some(matchesSearch);
  };

  const renderTreeNode = (node: ComputedTreeNode, depth = 0): React.ReactNode => {
    if (!matchesSearch(node)) return null;
    const hasChildren = node.children.length > 0;
    const isExpanded = search.trim().length > 0 || expandedIds.has(node.id);
    const isSelected = selectedId === node.id;

    return (
      <div key={node.id}>
        <div
          onClick={() => setSelectedId(node.id)}
          style={{ paddingRight: `${depth * 22 + 10}px` }}
          className={`flex items-center justify-between py-2 pl-3 border-b border-[var(--erp-border)] cursor-pointer text-xs transition-colors ${
            isSelected ? 'bg-[var(--erp-brand-soft)] text-[var(--erp-brand-text)] font-semibold' : 'hover:bg-[var(--erp-row-hover)] text-[var(--erp-text)]'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {hasChildren ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpand(node.id);
                }}
                className="p-0.5 text-[var(--erp-text-soft)] hover:text-[var(--erp-brand-text)] cursor-pointer shrink-0"
              >
                {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
              </button>
            ) : (
              <span className="w-4.5 shrink-0" />
            )}

            {node.isGroup || hasChildren ? (
              isExpanded ? (
                <FolderOpen className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              ) : (
                <Folder className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              )
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--erp-brand-text)] shrink-0" />
            )}

            <span className="font-num text-[var(--erp-text-soft)] shrink-0">{node.code}</span>
            <span className="truncate">{node.name}</span>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <span
              className={`text-[11px] ${
                node.nature === 'مدين' ? 'text-blue-700 dark:text-blue-400' : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {node.nature}
            </span>
            <span className="font-num font-bold min-w-[90px] text-left text-[var(--erp-brand-text)]">
              {formatNum(node.balance)}
            </span>
          </div>
        </div>

        {hasChildren && isExpanded && (
          <div>{node.children.map((child) => renderTreeNode(child, depth + 1))}</div>
        )}
      </div>
    );
  };

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      {/* Top Bar */}
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-[var(--erp-brand-text)]">دليل الحسابات الشجري</h1>
          <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
            شجرة الحسابات المحاسبية للوكالة مع ربط تلقائي بأرصدة الصناديق والمزارعين والعملاء والعمولات
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--erp-text-soft)] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث برقم أو اسم الحساب... (F3)"
              title="التركيز على البحث (F3 أو Ctrl+F)"
              className="border border-[var(--erp-border-strong)] pr-9 pl-3 py-1.5 text-xs bg-[var(--erp-input-bg)] text-[var(--erp-text)] w-52 focus:outline-none focus:border-[var(--erp-brand-border)]"
            />
          </div>
          <button
            type="button"
            onClick={expandAll}
            className="px-3 py-1.5 text-xs border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] hover:bg-[var(--erp-surface-2)] text-[var(--erp-text-muted)] cursor-pointer"
          >
            توسيع الكل
          </button>
          <button
            type="button"
            onClick={collapseAll}
            className="px-3 py-1.5 text-xs border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] hover:bg-[var(--erp-surface-2)] text-[var(--erp-text-muted)] cursor-pointer"
          >
            طي الكل
          </button>
          <button
            type="button"
            onClick={() => openAddChild(null)}
            title="إضافة حساب جديد (F2)"
            className="flex items-center gap-1.5 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>حساب رئيسي جديد</span>
            <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
              F2
            </kbd>
          </button>
        </div>
      </div>

      {/* Tree + Inspector Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left/Right Tree View */}
        <div className="lg:col-span-8 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
          <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-3 py-2 text-xs font-semibold flex justify-between">
            <span>شجرة الحسابات (الرمز · الاسم)</span>
            <span>الطبيعة · الرصيد التراكمي</span>
          </div>
          <div className="max-h-[580px] overflow-auto">
            {treeRoots.map((root) => renderTreeNode(root, 0))}
          </div>
        </div>

        {/* Account Details / Actions Panel */}
        <div className="lg:col-span-4 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)]">
          <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2.5 text-sm font-bold">
            بطاقة الحساب المحدد
          </div>
          {selectedAccount ? (
            <div className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3 bg-[var(--erp-surface-2)] border border-[var(--erp-border)] p-3">
                <div>
                  <span className="text-[var(--erp-text-soft)] block">رمز الحساب</span>
                  <span className="font-num font-bold text-sm text-[var(--erp-brand-text)]">
                    {selectedAccount.code}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--erp-text-soft)] block">نوع الحساب</span>
                  <span className="font-semibold text-[var(--erp-text)]">
                    {selectedAccount.isVirtualSubLedger
                      ? 'حساب فرعي مرتبط تلقائياً'
                      : selectedAccount.isGroup
                      ? 'حساب رئيسي (تجميعي)'
                      : 'حساب فرعي (حركة)'}
                  </span>
                </div>
              </div>

              <div>
                <span className="text-[var(--erp-text-soft)] block">اسم الحساب</span>
                <span className="text-sm font-bold text-[var(--erp-text)]">{selectedAccount.name}</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="text-[var(--erp-text-soft)] block">التصنيف</span>
                  <span className="font-semibold text-[var(--erp-text)]">{selectedAccount.category}</span>
                </div>
                <div>
                  <span className="text-[var(--erp-text-soft)] block">طبيعة الحساب</span>
                  <span
                    className={`font-bold ${
                      selectedAccount.nature === 'مدين' ? 'text-blue-700 dark:text-blue-400' : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {selectedAccount.nature}
                  </span>
                </div>
              </div>

              <div>
                <span className="text-[var(--erp-text-soft)] block">مجموعة الحسابات</span>
                <span className="font-semibold text-[var(--erp-brand-text)]">
                  {accountGroups.find((g) => g.id === selectedAccount.groupId)?.name ?? 'غير مصنف ضمن مجموعة'}
                </span>
              </div>

              <div className="border-t border-[var(--erp-border)] pt-3 space-y-2">
                <div className="flex justify-between">
                  <span className="text-[var(--erp-text-muted)]">الرصيد الافتتاحي:</span>
                  <span className="font-num font-semibold text-[var(--erp-text)]">
                    {formatNum(selectedAccount.openingBalance)}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="font-semibold text-[var(--erp-text)]">الرصيد الحالي التراكمي:</span>
                  <span className="font-num font-bold text-[var(--erp-brand-text)]">
                    {formatNum(selectedAccount.balance)}
                  </span>
                </div>
              </div>

              {/* Actions */}
              {!selectedAccount.isVirtualSubLedger && (
                <div className="pt-3 border-t border-[var(--erp-border)] space-y-2">
                  {selectedAccount.isGroup && (
                    <button
                      type="button"
                      onClick={() => openAddChild(selectedAccount)}
                      className="w-full flex items-center justify-center gap-1.5 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] py-2 font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      إضافة حساب فرعي تحت ({selectedAccount.name})
                    </button>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={openEditSelected}
                      className="flex items-center justify-center gap-1 border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] hover:bg-[var(--erp-surface-2)] text-[var(--erp-text)] py-2 font-medium cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                      تعديل
                    </button>
                    <button
                      type="button"
                      disabled={selectedAccount.isSystem || selectedAccount.children.length > 0}
                      onClick={() => {
                        onDeleteAccount(selectedAccount.id);
                        setSelectedId(treeRoots[0]?.id ?? '');
                      }}
                      title={
                        selectedAccount.isSystem
                          ? 'حساب نظام أساسي لا يمكن حذفه'
                          : selectedAccount.children.length > 0
                          ? 'احذف الحسابات الفرعية أولاً'
                          : 'حذف الحساب'
                      }
                      className="flex items-center justify-center gap-1 border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] hover:bg-red-50 dark:hover:bg-red-950/30 text-red-700 dark:text-red-400 disabled:opacity-40 py-2 font-medium cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      حذف
                    </button>
                  </div>
                </div>
              )}

              {selectedAccount.isVirtualSubLedger && (
                <p className="text-[11px] text-[var(--erp-text-muted)] bg-[var(--erp-surface-2)] border border-[var(--erp-border)] p-2.5">
                  هذا الحساب مرتبط تلقائياً بدليل الموردين والعملاء والدلالين؛ لتعديل اسمه أو بياناته استخدم شاشة <strong>العملاء والدلالون</strong>.
                </p>
              )}
            </div>
          ) : null}
        </div>
      </div>

      {/* Add / Edit Account Modal */}
      {modalMode && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] w-full max-w-md shadow-xl text-[var(--erp-text)]">
            <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-3 flex items-center justify-between">
              <h2 className="text-sm font-bold">
                {modalMode === 'add' ? 'إضافة حساب جديد في الدليل' : 'تعديل بيانات الحساب'}
              </h2>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="opacity-75 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form ref={formRef} onSubmit={handleSaveModal} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">مجموعة الحسابات</label>
                <AutocompleteSelect
                  size="sm"
                  value={formGroupId}
                  onChange={(nextGroupId) => {
                    setFormGroupId(nextGroupId);
                    const grp = accountGroups.find((g) => g.id === nextGroupId);
                    if (grp) {
                      setFormCategory(grp.category);
                      setFormNature(grp.nature);
                      if (modalMode === 'add' && !formParentId && grp.parentChartAccountId) {
                        const parentAcc = accounts.find((a) => a.id === grp.parentChartAccountId) ?? null;
                        if (parentAcc) {
                          setFormParentId(parentAcc.id);
                          setFormCode(suggestChildCode(parentAcc));
                        }
                      }
                    }
                  }}
                  options={[
                    { value: '', label: 'بدون مجموعة' },
                    ...accountGroups
                      .filter((g) => g.isActive || g.id === formGroupId)
                      .map((g) => ({
                        value: g.id,
                        label: `${g.code} - ${g.name} (${g.category})`,
                        keywords: `${g.code} ${g.name} ${g.category}`,
                      })),
                  ]}
                  placeholder="بدون مجموعة"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">رمز الحساب *</label>
                  <input
                    type="text"
                    required
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">طبيعة الحساب</label>
                  <AutocompleteSelect
                    size="sm"
                    value={formNature}
                    onChange={(val) => setFormNature((val || 'مدين') as AccountNature)}
                    options={[
                      { value: 'مدين', label: 'مدين' },
                      { value: 'دائن', label: 'دائن' },
                    ]}
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">اسم الحساب *</label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 text-sm focus:outline-none focus:border-[var(--erp-brand-border)]"
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">التصنيف</label>
                  <AutocompleteSelect
                    size="sm"
                    value={formCategory}
                    onChange={(val) => setFormCategory((val || 'أصول') as AccountCategory)}
                    options={[
                      { value: 'أصول', label: 'أصول' },
                      { value: 'التزامات', label: 'التزامات' },
                      { value: 'حقوق ملكية', label: 'حقوق ملكية' },
                      { value: 'إيرادات', label: 'إيرادات' },
                      { value: 'مصروفات', label: 'مصروفات' },
                    ]}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">مستوى الحساب</label>
                  <AutocompleteSelect
                    size="sm"
                    value={formIsGroup ? 'group' : 'leaf'}
                    onChange={(val) => setFormIsGroup(val === 'group')}
                    options={[
                      { value: 'leaf', label: 'فرعي (يقبل قيود)' },
                      { value: 'group', label: 'رئيسي (مجموعة أب)' },
                    ]}
                  />
                </div>
              </div>

              {!formIsGroup && (
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الرصيد الافتتاحي</label>
                  <input
                    type="number"
                    value={formOpening}
                    onChange={(e) => setFormOpening(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--erp-border)]">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="px-4 py-2 border border-[var(--erp-border-strong)] text-[var(--erp-text-muted)] hover:bg-[var(--erp-surface-2)] cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  title="حفظ الحساب (F9 أو Ctrl+S)"
                  className="px-5 py-2 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] font-semibold hover:bg-[var(--erp-brand-hover)] cursor-pointer flex items-center gap-1.5"
                >
                  <span>حفظ الحساب</span>
                  <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
                    F9
                  </kbd>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
