import React, { useMemo, useRef, useState } from 'react';
import { Plus, Pencil, Trash2, Search, X, FileText, Download, Upload, FileSpreadsheet } from 'lucide-react';
import { useShortcutAction } from '../utils/shortcuts';
import {
  BrokerEmployee,
  ConsignmentInvoice,
  CreditCustomer,
  CustomerGroup,
  FarmerSupplier,
  SupplierGroup,
  Voucher,
} from '../types/accounting';
import { calculateBrokerSummary, calculateInvoiceTotals, formatNum } from '../utils/format';
import { AutocompleteSelect } from './ui/AutocompleteSelect';
import {
  isValidInternationalPhone,
  normalizeInternationalPhone,
} from '../core/validationSchemas';
import {
  downloadBrokersTemplate,
  downloadCustomersTemplate,
  downloadSuppliersTemplate,
  exportBrokersToExcel,
  exportCustomersToExcel,
  exportSuppliersToExcel,
  parseBrokersFromRows,
  parseCustomersFromRows,
  parseSuppliersFromRows,
  readSpreadsheetRows,
} from '../utils/excelUtils';

interface PartiesDirectoryProps {
  suppliers: FarmerSupplier[];
  customers: CreditCustomer[];
  brokers: BrokerEmployee[];
  supplierGroups: SupplierGroup[];
  customerGroups: CustomerGroup[];
  invoices: ConsignmentInvoice[];
  vouchers: Voucher[];
  onAddSupplier: (s: Omit<FarmerSupplier, 'id'>) => FarmerSupplier;
  onUpdateSupplier: (s: FarmerSupplier) => void;
  onDeleteSupplier: (id: string) => void;
  onAddCustomer: (c: Omit<CreditCustomer, 'id'>) => CreditCustomer;
  onUpdateCustomer: (c: CreditCustomer) => void;
  onDeleteCustomer: (id: string) => void;
  onAddBroker: (b: Omit<BrokerEmployee, 'id'>) => BrokerEmployee;
  onUpdateBroker: (b: BrokerEmployee) => void;
  onDeleteBroker: (id: string) => void;
  onBulkImportSuppliers?: (items: FarmerSupplier[]) => Promise<{ createdCount: number; updatedCount: number } | void> | void;
  onBulkImportCustomers?: (items: CreditCustomer[]) => Promise<{ createdCount: number; updatedCount: number } | void> | void;
  onBulkImportBrokers?: (items: BrokerEmployee[]) => Promise<{ createdCount: number; updatedCount: number } | void> | void;
  onOpenLedger: (ledgerType?: 'suppliers' | 'customers' | 'brokers', partyId?: string) => void;
}

type DirectoryTab = 'suppliers' | 'customers' | 'brokers';

export const PartiesDirectory: React.FC<PartiesDirectoryProps> = ({
  suppliers,
  customers,
  brokers,
  supplierGroups,
  customerGroups,
  invoices,
  vouchers,
  onAddSupplier,
  onUpdateSupplier,
  onDeleteSupplier,
  onAddCustomer,
  onUpdateCustomer,
  onDeleteCustomer,
  onAddBroker,
  onUpdateBroker,
  onDeleteBroker,
  onBulkImportSuppliers,
  onBulkImportCustomers,
  onBulkImportBrokers,
  onOpenLedger,
}) => {
  const [tab, setTab] = useState<DirectoryTab>('suppliers');
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [excelNotice, setExcelNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [phoneError, setPhoneError] = useState('');

  const searchInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);

  // Shared form state
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [region, setRegion] = useState('');
  const [externalRef, setExternalRef] = useState('');
  const [groupId, setGroupId] = useState('');
  const [role, setRole] = useState<BrokerEmployee['role']>('دلال / مندوب');
  const [commissionShare, setCommissionShare] = useState('1.5');
  const [commissionRate, setCommissionRate] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [isCustomer, setIsCustomer] = useState(false);
  const [subjectToFees, setSubjectToFees] = useState(false);
  const [feeAmount, setFeeAmount] = useState('');
  const [enableSms, setEnableSms] = useState(false);
  const [enableWhatsApp, setEnableWhatsApp] = useState(false);

  const supplierBalances = useMemo(() => {
    const map = new Map<string, number>();
    for (const sup of suppliers) {
      let net = 0;
      let paid = 0;
      for (const inv of invoices.filter((i) => !i.isDeleted && i.lifecycleStatus !== 'reversed' && i.lifecycleStatus !== 'cancelled' && i.supplierId === sup.id)) {
        const rate = inv.exchangeRate ?? 1;
        net += calculateInvoiceTotals(inv).netPayable * rate;
        paid += inv.paid * rate;
      }
      const vPaid = vouchers
        .filter((v) => !v.isDeleted && v.status !== 'reversed' && v.status !== 'cancelled' && v.type === 'payment' && v.partyId === sup.id)
        .reduce((a, v) => a + v.amount * (v.exchangeRate ?? 1), 0);
      map.set(sup.id, sup.openingBalance + net - paid - vPaid);
    }
    return map;
  }, [suppliers, invoices, vouchers]);

  const customerBalances = useMemo(() => {
    const map = new Map<string, number>();
    for (const cus of customers) {
      let sales = 0;
      for (const inv of invoices) {
        if (inv.isDeleted || inv.lifecycleStatus === 'reversed' || inv.lifecycleStatus === 'cancelled') continue;
        const rate = inv.exchangeRate ?? 1;
        for (const l of inv.creditSales) {
          if (l.customerId === cus.id) {
            const lineRate = l.exchangeRate ?? rate;
            sales += (l.qty * l.price + l.fees) * lineRate;
          }
        }
      }
      const rec = vouchers
        .filter((v) => !v.isDeleted && v.status !== 'reversed' && v.status !== 'cancelled' && v.type === 'receipt' && v.partyId === cus.id)
        .reduce((a, v) => a + v.amount * (v.exchangeRate ?? 1), 0);
      map.set(cus.id, cus.openingBalance + sales - rec);
    }
    return map;
  }, [customers, invoices, vouchers]);

  const brokerStats = useMemo(() => {
    const map = new Map<string, ReturnType<typeof calculateBrokerSummary>>();
    for (const b of brokers) {
      map.set(b.id, calculateBrokerSummary(b, invoices, vouchers));
    }
    return map;
  }, [brokers, invoices, vouchers]);

  const openAddModal = () => {
    setEditingId(null);
    setName('');
    setPhone('');
    setPhoneError('');
    setRegion('');
    setExternalRef('');
    setRole('دلال / مندوب');
    setCommissionShare('1.5');
    setCommissionRate('');
    setOpeningBalance('0');
    setIsCustomer(false);
    setSubjectToFees(false);
    setFeeAmount('');
    setEnableSms(false);
    setEnableWhatsApp(false);
    if (tab === 'suppliers') {
      setCode(String(122700 + suppliers.length + 1));
      const firstSupGroup = supplierGroups.find((g) => g.isActive) ?? supplierGroups[0];
      setGroupId(firstSupGroup?.id ?? '');
      if (firstSupGroup?.regionHint) setRegion(firstSupGroup.regionHint);
    } else if (tab === 'customers') {
      setCode(String(2001 + customers.length));
      const firstCusGroup = customerGroups.find((g) => g.isActive) ?? customerGroups[0];
      setGroupId(firstCusGroup?.id ?? '');
    } else {
      setCode(String(3001 + brokers.length));
      setGroupId('');
    }
    setModalOpen(true);
  };

  const openEditSupplier = (s: FarmerSupplier) => {
    setEditingId(s.id);
    setCode(s.code);
    setName(s.name);
    setPhone(s.phone);
    setPhoneError('');
    setRegion(s.region);
    setExternalRef(s.externalRef);
    setGroupId(s.groupId ?? '');
    setOpeningBalance(String(s.openingBalance));
    setCommissionRate(s.commissionRate !== null && s.commissionRate !== undefined ? String(s.commissionRate) : '');
    setIsCustomer(Boolean(s.isCustomer));
    setSubjectToFees(Boolean(s.subjectToFees));
    setFeeAmount(s.feeAmount !== null && s.feeAmount !== undefined ? String(s.feeAmount) : '');
    setEnableSms(Boolean(s.enableSms));
    setEnableWhatsApp(Boolean(s.enableWhatsApp));
    setModalOpen(true);
  };

  const openEditCustomer = (c: CreditCustomer) => {
    setEditingId(c.id);
    setCode(c.code);
    setName(c.name);
    setPhone(c.phone);
    setPhoneError('');
    setGroupId(c.groupId ?? '');
    setOpeningBalance(String(c.openingBalance));
    setIsCustomer(false);
    setSubjectToFees(Boolean(c.subjectToFees));
    setFeeAmount(c.feeAmount !== null && c.feeAmount !== undefined ? String(c.feeAmount) : '');
    setEnableSms(Boolean(c.enableSms));
    setEnableWhatsApp(Boolean(c.enableWhatsApp));
    setModalOpen(true);
  };

  const openEditBroker = (b: BrokerEmployee) => {
    setEditingId(b.id);
    setCode(b.code);
    setName(b.name);
    setPhone(b.phone);
    setPhoneError('');
    setRole(b.role);
    setCommissionShare(String(b.commissionShare));
    setOpeningBalance(String(b.openingBalance));
    setIsCustomer(false);
    setSubjectToFees(false);
    setFeeAmount('');
    setEnableSms(Boolean(b.enableSms));
    setEnableWhatsApp(Boolean(b.enableWhatsApp));
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const cleanedPhone = normalizeInternationalPhone(phone);
    if ((enableSms || enableWhatsApp) && !isValidInternationalPhone(cleanedPhone)) {
      setPhoneError('عند تفعيل SMS أو واتساب يجب إدخال رقم هاتف دولي صحيح يبدأ بـ + (مثال: +967771234567)');
      return;
    }
    setPhoneError('');

    const parsedFeeAmount =
      feeAmount.trim() !== '' && Number.isFinite(Number(feeAmount))
        ? Math.max(0, Number(feeAmount))
        : null;

    const parsedCommRate =
      commissionRate.trim() !== '' && Number.isFinite(Number(commissionRate))
        ? Math.min(100, Math.max(0, Number(commissionRate)))
        : null;

    const finalPhone = cleanedPhone || phone.trim();

    if (tab === 'suppliers') {
      const payload: Omit<FarmerSupplier, 'id'> = {
        code: code.trim() || String(122700 + suppliers.length + 1),
        externalRef: externalRef.trim() || String(Math.floor(185904000 + Math.random() * 9000)),
        name: name.trim(),
        phone: finalPhone,
        region: region.trim() || 'الوكالة',
        groupId: groupId || undefined,
        openingBalance: Number(openingBalance) || 0,
        isCustomer,
        subjectToFees: isCustomer ? subjectToFees : false,
        feeAmount: isCustomer ? parsedFeeAmount : null,
        commissionRate: parsedCommRate,
        enableSms,
        enableWhatsApp,
      };
      if (editingId) {
        const existingSup = suppliers.find((x) => x.id === editingId);
        onUpdateSupplier({ ...(existingSup ?? {}), id: editingId, ...payload });
      } else {
        onAddSupplier(payload);
      }
    } else if (tab === 'customers') {
      const existingCus = editingId ? customers.find((x) => x.id === editingId) : undefined;
      const payload: Omit<CreditCustomer, 'id'> = {
        code: code.trim() || String(2001 + customers.length),
        name: name.trim(),
        phone: finalPhone,
        groupId: groupId || undefined,
        openingBalance: Number(openingBalance) || 0,
        subjectToFees,
        feeAmount: parsedFeeAmount,
        enableSms,
        enableWhatsApp,
        linkedSupplierId: existingCus?.linkedSupplierId,
      };
      if (editingId) {
        onUpdateCustomer({ ...(existingCus ?? {}), id: editingId, ...payload });
      } else {
        onAddCustomer(payload);
      }
    } else {
      const payload = {
        code: code.trim() || String(3001 + brokers.length),
        name: name.trim(),
        role,
        phone: finalPhone,
        commissionShare: Number(commissionShare) || 0,
        openingBalance: Number(openingBalance) || 0,
        enableSms,
        enableWhatsApp,
      };
      if (editingId) {
        onUpdateBroker({ id: editingId, ...payload });
      } else {
        onAddBroker(payload);
      }
    }
    setModalOpen(false);
  };

  const handleExcelFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const rows = await readSpreadsheetRows(file);
      if (tab === 'suppliers') {
        const { items, errors } = parseSuppliersFromRows(rows, suppliers, supplierGroups);
        if (errors.length > 0 && items.length === 0) {
          setExcelNotice({ kind: 'err', text: errors.slice(0, 3).join(' | ') });
          return;
        }
        if (onBulkImportSuppliers) {
          const res = await onBulkImportSuppliers(items);
          setExcelNotice({
            kind: errors.length ? 'err' : 'ok',
            text: `تم استيراد ${items.length} مورد (${res ? `إضافة ${res.createdCount}، تحديث ${res.updatedCount}` : 'تم الحفظ'})${
              errors.length ? ` · تم تخطي ${errors.length} صف: ${errors[0]}` : ''
            }`,
          });
        } else {
          items.forEach((s) => {
            if (suppliers.some((x) => x.id === s.id)) onUpdateSupplier(s);
            else onAddSupplier(s);
          });
          setExcelNotice({ kind: 'ok', text: `تم استيراد ${items.length} مورد بنجاح.` });
        }
      } else if (tab === 'customers') {
        const { items, errors } = parseCustomersFromRows(rows, customers, customerGroups);
        if (errors.length > 0 && items.length === 0) {
          setExcelNotice({ kind: 'err', text: errors.slice(0, 3).join(' | ') });
          return;
        }
        if (onBulkImportCustomers) {
          const res = await onBulkImportCustomers(items);
          setExcelNotice({
            kind: errors.length ? 'err' : 'ok',
            text: `تم استيراد ${items.length} عميل (${res ? `إضافة ${res.createdCount}، تحديث ${res.updatedCount}` : 'تم الحفظ'})${
              errors.length ? ` · تم تخطي ${errors.length} صف: ${errors[0]}` : ''
            }`,
          });
        } else {
          items.forEach((c) => {
            if (customers.some((x) => x.id === c.id)) onUpdateCustomer(c);
            else onAddCustomer(c);
          });
          setExcelNotice({ kind: 'ok', text: `تم استيراد ${items.length} عميل بنجاح.` });
        }
      } else {
        const { items, errors } = parseBrokersFromRows(rows, brokers);
        if (errors.length > 0 && items.length === 0) {
          setExcelNotice({ kind: 'err', text: errors.slice(0, 3).join(' | ') });
          return;
        }
        if (onBulkImportBrokers) {
          const res = await onBulkImportBrokers(items);
          setExcelNotice({
            kind: errors.length ? 'err' : 'ok',
            text: `تم استيراد ${items.length} دلال/موظف (${res ? `إضافة ${res.createdCount}، تحديث ${res.updatedCount}` : 'تم الحفظ'})${
              errors.length ? ` · تم تخطي ${errors.length} صف: ${errors[0]}` : ''
            }`,
          });
        } else {
          items.forEach((b) => {
            if (brokers.some((x) => x.id === b.id)) onUpdateBroker(b);
            else onAddBroker(b);
          });
          setExcelNotice({ kind: 'ok', text: `تم استيراد ${items.length} سجل بنجاح.` });
        }
      }
    } catch (err) {
      setExcelNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'تعذر قراءة ملف الإكسل',
      });
    }
  };

  const q = search.trim().toLowerCase();
  const filteredSuppliers = suppliers.filter((s) => {
    if (groupFilter !== 'all' && s.groupId !== groupFilter) return false;
    return !q || s.name.toLowerCase().includes(q) || s.code.includes(q) || s.region.toLowerCase().includes(q);
  });
  const filteredCustomers = customers.filter((c) => {
    if (groupFilter !== 'all' && c.groupId !== groupFilter) return false;
    return !q || c.name.toLowerCase().includes(q) || c.code.includes(q) || c.phone.includes(q);
  });
  const filteredBrokers = brokers.filter(
    (b) => !q || b.name.toLowerCase().includes(q) || b.code.includes(q) || b.role.toLowerCase().includes(q)
  );

  const cycleSubTab = (dir: 1 | -1) => {
    const order: DirectoryTab[] = ['suppliers', 'customers', 'brokers'];
    const idx = order.indexOf(tab);
    const next = order[(idx + dir + order.length) % order.length];
    setTab(next);
    setGroupFilter('all');
  };

  useShortcutAction({
    new: () => openAddModal(),
    search: () => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    },
    switchSubTabNext: () => cycleSubTab(1),
    switchSubTabPrev: () => cycleSubTab(-1),
    save: () => {
      if (modalOpen) formRef.current?.requestSubmit();
    },
    closeModal: () => {
      if (deleteTarget) setDeleteTarget(null);
      else if (modalOpen) setModalOpen(false);
    },
  });

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      {/* Header Bar */}
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-[var(--erp-brand-text)]">
            إدارة الموردين والعملاء والدلالين (الموظفين)
          </h1>
          <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
            إضافة وتعديل وحذف بطاقات المزارعين وتجار الآجل والدلالين وربطهم المباشر بشاشة البيع ودليل الحسابات
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            className="flex items-center gap-1 p-1 bg-[var(--erp-surface-2)] border border-[var(--erp-border)]"
            title="التبديل بين التبويبات (Alt+PgDn / Alt+PgUp)"
          >
            <button
              type="button"
              onClick={() => {
                setTab('suppliers');
                setGroupFilter('all');
              }}
              className={`px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'suppliers' ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]' : 'text-[var(--erp-text-muted)] hover:text-[var(--erp-text)]'
              }`}
            >
              الموردون / المزارعون ({suppliers.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('customers');
                setGroupFilter('all');
              }}
              className={`px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'customers' ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]' : 'text-[var(--erp-text-muted)] hover:text-[var(--erp-text)]'
              }`}
            >
              العملاء / الآجل ({customers.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('brokers');
                setGroupFilter('all');
              }}
              className={`px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'brokers' ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]' : 'text-[var(--erp-text-muted)] hover:text-[var(--erp-text)]'
              }`}
            >
              الدلالون والموظفون ({brokers.length})
            </button>
          </div>

          {tab !== 'brokers' && (
            <div className="w-52">
              <AutocompleteSelect
                size="sm"
                value={groupFilter}
                onChange={setGroupFilter}
                options={[
                  {
                    value: 'all',
                    label: tab === 'suppliers' ? 'كل مجموعات الموردين' : 'كل مجموعات العملاء',
                  },
                  ...(tab === 'suppliers' ? supplierGroups : customerGroups).map((g) => ({
                    value: g.id,
                    label: g.name,
                    keywords: g.code,
                  })),
                ]}
              />
            </div>
          )}

          <div className="relative">
            <Search className="w-4 h-4 text-[var(--erp-text-soft)] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث بالاسم أو الرقم... (F3)"
              title="التركيز على البحث (F3 أو Ctrl+F)"
              className="border border-[var(--erp-border-strong)] pr-9 pl-3 py-1.5 text-xs bg-[var(--erp-input-bg)] text-[var(--erp-text)] w-48 focus:outline-none focus:border-[var(--erp-brand-border)]"
            />
          </div>

          <input
            ref={excelInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleExcelFile}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => {
              if (tab === 'suppliers') exportSuppliersToExcel(filteredSuppliers, supplierGroups);
              else if (tab === 'customers') exportCustomersToExcel(filteredCustomers, customerGroups);
              else exportBrokersToExcel(filteredBrokers);
            }}
            className="flex items-center gap-1.5 border border-[var(--erp-border-strong)] bg-[var(--erp-surface-2)] hover:bg-[var(--erp-row-hover)] text-[var(--erp-text)] px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
            title="تصدير الجدول الحالي إلى ملف إكسل"
          >
            <Download className="w-3.5 h-3.5" />
            <span>تصدير إكسل</span>
          </button>

          <button
            type="button"
            onClick={() => excelInputRef.current?.click()}
            className="flex items-center gap-1.5 border border-[var(--erp-border-strong)] bg-[var(--erp-surface-2)] hover:bg-[var(--erp-row-hover)] text-[var(--erp-brand-text)] px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
            title="استيراد بيانات من ملف إكسل"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>استيراد إكسل</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (tab === 'suppliers') downloadSuppliersTemplate();
              else if (tab === 'customers') downloadCustomersTemplate();
              else downloadBrokersTemplate();
            }}
            className="flex items-center gap-1.5 border border-[var(--erp-border-strong)] bg-[var(--erp-surface-2)] hover:bg-[var(--erp-row-hover)] text-[var(--erp-text-soft)] px-2.5 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap"
            title="تنزيل قالب إكسل فارغ للبيانات"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>قالب</span>
          </button>

          <button
            type="button"
            onClick={openAddModal}
            title="إضافة سجل جديد (F2)"
            className="flex items-center gap-1.5 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>
              {tab === 'suppliers'
                ? 'إضافة مورد جديد'
                : tab === 'customers'
                ? 'إضافة عميل جديد'
                : 'إضافة دلال / موظف'}
            </span>
            <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
              F2
            </kbd>
          </button>
        </div>
      </div>

      {excelNotice && (
        <div
          className={`border px-4 py-2.5 text-xs font-semibold flex items-center justify-between ${
            excelNotice.kind === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-700 text-red-900 dark:text-red-200'
          }`}
        >
          <span>{excelNotice.text}</span>
          <button type="button" onClick={() => setExcelNotice(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Directory Grid */}
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
        <div className="overflow-auto">
          {tab === 'suppliers' && (
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
                <tr>
                  <th className="px-3 py-2.5 text-right">رقم الحساب</th>
                  <th className="px-3 py-2.5 text-right">المرجع الخارجي</th>
                  <th className="px-3 py-2.5 text-right">اسم المورد (المزارع)</th>
                  <th className="px-3 py-2.5 text-right">مجموعة الموردين</th>
                  <th className="px-3 py-2.5 text-right">الهاتف</th>
                  <th className="px-3 py-2.5 text-right">المنطقة / المصدر</th>
                  <th className="px-3 py-2.5 text-left">الرصيد الافتتاحي</th>
                  <th className="px-3 py-2.5 text-left">صافي الرصيد الحالي</th>
                  <th className="px-3 py-2.5 text-center w-36">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {filteredSuppliers.map((s) => {
                  const sGroup = supplierGroups.find((g) => g.id === s.groupId);
                  return (
                    <tr key={s.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                      <td className="px-3 py-2.5 font-num font-bold text-[var(--erp-brand-text)]">{s.code}</td>
                      <td className="px-3 py-2.5 font-num text-[var(--erp-text-soft)]">{s.externalRef}</td>
                      <td className="px-3 py-2.5 font-semibold text-[var(--erp-text)]">
                        <span>{s.name}</span>
                        {s.isCustomer && (
                          <span className="mr-2 text-[10px] font-bold text-[var(--erp-brand-text)]">
                            (مورد عميل)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-[var(--erp-text-muted)]">{sGroup?.name ?? '—'}</td>
                      <td className="px-3 py-2.5 font-num text-[var(--erp-text-muted)]">{s.phone || '—'}</td>
                      <td className="px-3 py-2.5 text-[var(--erp-text-muted)]">{s.region}</td>
                      <td className="px-3 py-2.5 text-left font-num">{formatNum(s.openingBalance)}</td>
                      <td className="px-3 py-2.5 text-left font-num font-bold text-[var(--erp-brand-text)]">
                        {formatNum(supplierBalances.get(s.id) ?? 0)}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenLedger('suppliers', s.id)}
                            title="كشف الحساب"
                            className="p-1 text-[var(--erp-text-muted)] hover:text-[var(--erp-brand-text)] cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditSupplier(s)}
                            title="تعديل"
                            className="p-1 text-blue-700 dark:text-blue-400 hover:opacity-80 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ id: s.id, name: s.name })}
                            title="حذف"
                            className="p-1 text-red-600 dark:text-red-400 hover:opacity-80 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredSuppliers.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-[var(--erp-text-soft)]">
                      لا يوجد موردون مطابقون للبحث
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {tab === 'customers' && (
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
                <tr>
                  <th className="px-3 py-2.5 text-right">رقم العميل</th>
                  <th className="px-3 py-2.5 text-right">اسم العميل (التاجر)</th>
                  <th className="px-3 py-2.5 text-right">مجموعة العملاء</th>
                  <th className="px-3 py-2.5 text-right">رقم الهاتف</th>
                  <th className="px-3 py-2.5 text-center">خاضع للرسوم</th>
                  <th className="px-3 py-2.5 text-center">مبلغ الرسوم</th>
                  <th className="px-3 py-2.5 text-left">الرصيد الافتتاحي</th>
                  <th className="px-3 py-2.5 text-left">المديونية الحالية</th>
                  <th className="px-3 py-2.5 text-center w-36">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {filteredCustomers.map((c) => {
                  const cGroup = customerGroups.find((g) => g.id === c.groupId);
                  return (
                    <tr key={c.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                      <td className="px-3 py-2.5 font-num font-bold text-[var(--erp-brand-text)]">{c.code}</td>
                      <td className="px-3 py-2.5 font-semibold text-[var(--erp-text)]">
                        <span>{c.name}</span>
                        {c.linkedSupplierId && (
                          <span className="mr-2 text-[10px] font-bold text-[var(--erp-brand-text)]">
                            (مورد عميل)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-[var(--erp-text-muted)]">{cGroup?.name ?? '—'}</td>
                      <td className="px-3 py-2.5 font-num text-[var(--erp-text-muted)]">{c.phone || '—'}</td>
                      <td className="px-3 py-2.5 text-center">
                        <span
                          className={`font-semibold ${
                            c.subjectToFees ? 'text-[var(--erp-brand-text)]' : 'text-[var(--erp-text-soft)]'
                          }`}
                        >
                          {c.subjectToFees ? 'نعم' : 'لا'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-center font-num text-[var(--erp-text-muted)]">
                        {c.feeAmount !== null && c.feeAmount !== undefined
                          ? formatNum(c.feeAmount)
                          : c.subjectToFees
                          ? 'افتراضي النظام'
                          : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-left font-num">{formatNum(c.openingBalance)}</td>
                      <td className="px-3 py-2.5 text-left font-num font-bold text-red-700 dark:text-red-400">
                        {formatNum(customerBalances.get(c.id) ?? 0)}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenLedger('customers', c.id)}
                            title="كشف الحساب"
                            className="p-1 text-[var(--erp-text-muted)] hover:text-[var(--erp-brand-text)] cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditCustomer(c)}
                            title="تعديل"
                            className="p-1 text-blue-700 dark:text-blue-400 hover:opacity-80 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ id: c.id, name: c.name })}
                            title="حذف"
                            className="p-1 text-red-600 dark:text-red-400 hover:opacity-80 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredCustomers.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-[var(--erp-text-soft)]">
                      لا يوجد عملاء مطابقون للبحث
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {tab === 'brokers' && (
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
                <tr>
                  <th className="px-3 py-2.5 text-right">الرقم الوظيفي</th>
                  <th className="px-3 py-2.5 text-right">اسم الدلال / الموظف</th>
                  <th className="px-3 py-2.5 text-right">الصفة / الدور</th>
                  <th className="px-3 py-2.5 text-center">نسبة الدلالة %</th>
                  <th className="px-3 py-2.5 text-left">المبيعات النقدية (عليه)</th>
                  <th className="px-3 py-2.5 text-left">الخصومات والمسحوبات (له)</th>
                  <th className="px-3 py-2.5 text-left">الرسوم المرحلة (له)</th>
                  <th className="px-3 py-2.5 text-left">صافي الرصيد الحالي</th>
                  <th className="px-3 py-2.5 text-center w-36">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {filteredBrokers.map((b) => {
                  const st = brokerStats.get(b.id) ?? {
                    qty: 0,
                    cashSalesDebit: 0,
                    discountsCredit: 0,
                    withdrawalsCredit: 0,
                    feesCredit: 0,
                    vouchersReceipt: 0,
                    vouchersPayment: 0,
                    balance: b.openingBalance,
                  };
                  return (
                    <tr key={b.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                      <td className="px-3 py-2.5 font-num font-bold text-[var(--erp-brand-text)]">{b.code}</td>
                      <td className="px-3 py-2.5 font-semibold text-[var(--erp-text)]">{b.name}</td>
                      <td className="px-3 py-2.5 text-[var(--erp-text-muted)]">{b.role}</td>
                      <td className="px-3 py-2.5 text-center font-num">{b.commissionShare}%</td>
                      <td className="px-3 py-2.5 text-left font-num font-semibold text-red-700 dark:text-red-400">
                        {formatNum(st.cashSalesDebit)}
                      </td>
                      <td className="px-3 py-2.5 text-left font-num font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatNum(st.discountsCredit + st.withdrawalsCredit)}
                      </td>
                      <td className="px-3 py-2.5 text-left font-num font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatNum(st.feesCredit)}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-left font-num font-bold ${
                          st.balance > 0 ? 'text-red-700 dark:text-red-400' : st.balance < 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-[var(--erp-brand-text)]'
                        }`}
                      >
                        {formatNum(st.balance)}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenLedger('brokers', b.id)}
                            title="كشف الحساب"
                            className="p-1 text-[var(--erp-text-muted)] hover:text-[var(--erp-brand-text)] cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditBroker(b)}
                            title="تعديل"
                            className="p-1 text-blue-700 dark:text-blue-400 hover:opacity-80 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ id: b.id, name: b.name })}
                            title="حذف"
                            className="p-1 text-red-600 dark:text-red-400 hover:opacity-80 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredBrokers.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-[var(--erp-text-soft)]">
                      لا يوجد دلالون أو موظفون مطابقون للبحث
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] w-full max-w-md shadow-xl text-[var(--erp-text)]">
            <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-3 flex items-center justify-between">
              <h2 className="text-sm font-bold">
                {editingId
                  ? 'تعديل بيانات السجل'
                  : tab === 'suppliers'
                  ? 'إضافة مورد (مزارع) جديد'
                  : tab === 'customers'
                  ? 'إضافة عميل آجل جديد'
                  : 'إضافة دلال / موظف جديد'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="opacity-75 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form ref={formRef} onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الرقم / الكود</label>
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">
                    رقم الهاتف الدولي {(enableSms || enableWhatsApp) ? '*' : ''}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      if (phoneError) setPhoneError('');
                    }}
                    placeholder="+967771234567"
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num text-left focus:outline-none focus:border-[var(--erp-brand-border)]"
                  />
                </div>
              </div>
              {phoneError && (
                <div className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                  {phoneError}
                </div>
              )}

              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الاسم الكامل *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 text-sm focus:outline-none focus:border-[var(--erp-brand-border)]"
                  autoFocus
                />
              </div>

              {tab === 'suppliers' && (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="col-span-2">
                      <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">مجموعة الموردين</label>
                      <AutocompleteSelect
                        size="sm"
                        allowClear
                        value={groupId}
                        onChange={(nextId) => {
                          setGroupId(nextId);
                          const chosen = supplierGroups.find((g) => g.id === nextId);
                          if (chosen && !region.trim()) {
                            setRegion(chosen.regionHint);
                          }
                        }}
                        placeholder="بدون مجموعة"
                        options={supplierGroups
                          .filter((g) => g.isActive || g.id === groupId)
                          .map((g) => ({
                            value: g.id,
                            label: `${g.name} (عمولة ${g.defaultCommissionRate}%)`,
                            keywords: g.code,
                          }))}
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">نسبة العمولة %</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="0.5"
                        value={commissionRate}
                        onChange={(e) => setCommissionRate(e.target.value)}
                        placeholder="افتراضي"
                        className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">المنطقة / المصدر</label>
                      <input
                        type="text"
                        value={region}
                        onChange={(e) => setRegion(e.target.value)}
                        className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 focus:outline-none focus:border-[var(--erp-brand-border)]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">المرجع الإضافي</label>
                      <input
                        type="text"
                        value={externalRef}
                        onChange={(e) => setExternalRef(e.target.value)}
                        className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                      />
                    </div>
                  </div>

                  <div className="border border-[var(--erp-border)] bg-[var(--erp-surface-2)] p-2.5 space-y-2">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isCustomer}
                        onChange={(e) => setIsCustomer(e.target.checked)}
                        className="accent-[var(--erp-brand)]"
                      />
                      <span className="font-semibold text-[var(--erp-text)]">مورد عميل</span>
                      <span className="text-[11px] text-[var(--erp-text-soft)]">
                        (إظهار المورد ضمن قائمة العملاء في سطور شبكة فواتير البيع)
                      </span>
                    </label>

                    {isCustomer && (
                      <div className="grid grid-cols-2 gap-3 pt-1 border-t border-[var(--erp-border)]">
                        <label className="flex items-center gap-2 cursor-pointer self-center">
                          <input
                            type="checkbox"
                            checked={subjectToFees}
                            onChange={(e) => setSubjectToFees(e.target.checked)}
                            className="accent-[var(--erp-brand)]"
                          />
                          <span className="font-semibold text-[var(--erp-text)]">خاضع للرسوم</span>
                        </label>
                        <div>
                          <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">مبلغ الرسوم</label>
                          <input
                            type="number"
                            min={0}
                            step="1"
                            value={feeAmount}
                            onChange={(e) => setFeeAmount(e.target.value)}
                            placeholder="افتراضي النظام (100)"
                            className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}

              {tab === 'customers' && (
                <div className="space-y-3">
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">مجموعة العملاء</label>
                    <AutocompleteSelect
                      size="sm"
                      allowClear
                      value={groupId}
                      onChange={setGroupId}
                      placeholder="بدون مجموعة"
                      options={customerGroups
                        .filter((g) => g.isActive || g.id === groupId)
                        .map((g) => ({ value: g.id, label: g.name, keywords: g.code }))}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3 border border-[var(--erp-border)] bg-[var(--erp-surface-2)] p-2.5">
                    <label className="flex items-center gap-2 cursor-pointer self-center">
                      <input
                        type="checkbox"
                        checked={subjectToFees}
                        onChange={(e) => setSubjectToFees(e.target.checked)}
                        className="accent-[var(--erp-brand)]"
                      />
                      <span className="font-semibold text-[var(--erp-text)]">خاضع للرسوم</span>
                    </label>

                    <div>
                      <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">مبلغ الرسوم</label>
                      <input
                        type="number"
                        min={0}
                        step="1"
                        value={feeAmount}
                        onChange={(e) => setFeeAmount(e.target.value)}
                        placeholder="افتراضي النظام (100)"
                        className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {tab === 'brokers' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">الصفة / الدور</label>
                    <AutocompleteSelect
                      size="sm"
                      value={role}
                      onChange={(v) => setRole(v as BrokerEmployee['role'])}
                      options={[
                        { value: 'دلال / مندوب', label: 'دلال / مندوب' },
                        { value: 'محاسب', label: 'محاسب' },
                        { value: 'أمين صندوق', label: 'أمين صندوق' },
                        { value: 'مشرف بوابة', label: 'مشرف بوابة' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">نسبة الدلالة %</label>
                    <input
                      type="number"
                      step="0.25"
                      min="0"
                      value={commissionShare}
                      onChange={(e) => setCommissionShare(e.target.value)}
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block font-semibold text-[var(--erp-text-muted)] mb-1">
                  {tab === 'brokers' ? 'رصيد العهدة / السلف الافتتاحي' : 'الرصيد الافتتاحي'}
                </label>
                <input
                  type="number"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                  className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num focus:outline-none focus:border-[var(--erp-brand-border)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 border border-[var(--erp-border)] bg-[var(--erp-surface-2)] p-2.5">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enableSms}
                    onChange={(e) => setEnableSms(e.target.checked)}
                    className="accent-[var(--erp-brand)]"
                  />
                  <span className="font-semibold text-[var(--erp-text)]">تفعيل رسائل SMS</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enableWhatsApp}
                    onChange={(e) => setEnableWhatsApp(e.target.checked)}
                    className="accent-[var(--erp-brand)]"
                  />
                  <span className="font-semibold text-[var(--erp-text)]">تفعيل واتس اب</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--erp-border)]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 border border-[var(--erp-border-strong)] text-[var(--erp-text-muted)] hover:bg-[var(--erp-surface-2)] cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  title="حفظ البيانات (F9 أو Ctrl+S)"
                  className="px-5 py-2 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] font-semibold hover:bg-[var(--erp-brand-hover)] cursor-pointer flex items-center gap-1.5"
                >
                  <span>حفظ البيانات</span>
                  <kbd dir="ltr" className="text-[10px] font-num bg-white/15 px-1 py-0.5">
                    F9
                  </kbd>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] w-full max-w-sm shadow-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-[var(--erp-text)]">تأكيد الحذف</h3>
            <p className="text-xs text-[var(--erp-text-muted)]">
              هل تريد حذف سجل <span className="font-bold text-red-700 dark:text-red-400">{deleteTarget.name}</span>؟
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
                  if (tab === 'suppliers') onDeleteSupplier(deleteTarget.id);
                  else if (tab === 'customers') onDeleteCustomer(deleteTarget.id);
                  else onDeleteBroker(deleteTarget.id);
                  setDeleteTarget(null);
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
