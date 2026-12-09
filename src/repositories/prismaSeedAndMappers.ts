import { Prisma, PrismaClient } from '@prisma/client';
import { DecimalLike, toNullableNumeric, toNumeric } from '../core/decimalMath';
import { DEFAULT_ROLES } from '../core/rbac';
import {
  DEFAULT_INVOICE_EXPENSE_CONFIGS,
  INITIAL_ACCOUNTING_PERIODS,
  INITIAL_BRANCHES,
  INITIAL_CASHBOX_SESSIONS,
  INITIAL_COMPANIES,
  INITIAL_FISCAL_YEARS,
  INITIAL_MARKETING_CENTERS,
  INITIAL_POSTING_TEMPLATES,
  INITIAL_SYSTEM_SETTINGS,
} from '../data/erpSeeds';
import {
  INITIAL_ACCOUNT_GROUPS,
  INITIAL_BROKERS,
  INITIAL_CASHBOXES,
  INITIAL_CHART_OF_ACCOUNTS,
  INITIAL_CURRENCIES,
  INITIAL_CUSTOMER_GROUPS,
  INITIAL_CUSTOMERS,
  INITIAL_INVOICES,
  INITIAL_JOURNAL_ENTRIES,
  INITIAL_MEASURE_UNITS,
  INITIAL_PRODUCE_ITEMS,
  INITIAL_SUPPLIER_GROUPS,
  INITIAL_SUPPLIERS,
  INITIAL_VOUCHERS,
} from '../data/seedData';
import type {
  AccountGroup,
  AccountingPeriod,
  AuditLogRecord,
  BackupSnapshot,
  Branch,
  BrokerEmployee,
  Cashbox,
  CashboxSession,
  CashboxTransfer,
  ChartAccount,
  Company,
  ConsignmentInvoice,
  ConsignmentStockLot,
  ConsignmentStockMovement,
  CreditCustomer,
  Currency,
  CustomerGroup,
  ErpUserProfile,
  FarmerAdvance,
  FarmerSettlement,
  FarmerSupplier,
  FiscalYear,
  InventoryWarehouse,
  InvoiceExpenseConfig,
  JournalEntry,
  JournalLifecycleStatus,
  MarketingCenter,
  MeasureUnit,
  OwnedInventoryBalance,
  OwnedInventoryCostLayer,
  OwnedInventoryMovement,
  PermissionKey,
  PostingTemplate,
  ProduceItem,
  RecordVersionSnapshot,
  RecycleBinItem,
  RoleCode,
  RoleDefinition,
  SupplierGroup,
  SyncAuditLogRecord,
  SystemSettings,
  Voucher,
} from '../types/accounting';
import type { RepositoryContext } from './contracts';

export function sid(companyId: string, baseId: string): string {
  return companyId === 'comp-main' ? baseId : `${companyId}-${baseId}`;
}

export function normalizeExpenseConfigs(raw: unknown): InvoiceExpenseConfig[] {
  let list: InvoiceExpenseConfig[] = [];
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed as InvoiceExpenseConfig[];
    } catch {
      list = [];
    }
  } else if (Array.isArray(raw)) {
    list = raw as InvoiceExpenseConfig[];
  }
  return DEFAULT_INVOICE_EXPENSE_CONFIGS.map((def) => {
    const found = list.find((c) => c && c.key === def.key);
    if (!found) return { ...def };
    return {
      ...def,
      ...found,
      name: (found.name || def.name).trim(),
      value: Number.isFinite(Number(found.value)) ? Number(found.value) : 0,
      tiers: Array.isArray(found.tiers) ? found.tiers : [],
    };
  });
}

export function mapInvoiceRowToDomain(
  row: NonNullable<Awaited<ReturnType<PrismaClient['consignmentInvoice']['findFirst']>>> & {
    cashSales?: Array<{
      id: string;
      item: string;
      repName: string;
      qty: DecimalLike;
      price: DecimalLike;
      currencyCode: string;
      exchangeRate: DecimalLike;
      date: string;
      lineOrder: number;
    }>;
    creditSales?: Array<{
      id: string;
      item: string;
      customerId: string;
      customerName: string;
      qty: DecimalLike;
      price: DecimalLike;
      fees: DecimalLike;
      currencyCode: string;
      exchangeRate: DecimalLike;
      date: string;
      lineOrder: number;
    }>;
  }
): ConsignmentInvoice {
  return {
    id: row.id,
    refNo: row.refNo,
    entryNo: row.entryNo,
    date: row.date,
    center: row.center,
    saleType: row.saleType as ConsignmentInvoice['saleType'],
    accountNo: row.accountNo,
    externalRef: row.externalRef,
    supplierId: row.supplierId,
    supplierName: row.supplierName,
    repName: row.repName,
    defaultItem: row.defaultItem,
    unit: row.unit,
    isPending: row.isPending,
    isPosted: row.isPosted,
    lockItem: row.lockItem,
    commissionRate: toNumeric(row.commissionRate, 5),
    applyCommission: row.applyCommission,
    manualCommission: toNullableNumeric(row.manualCommission),
    expenses: {
      bags: toNumeric(row.expenseBags),
      labor: toNumeric(row.expenseLabor),
      gate: toNumeric(row.expenseGate),
      cashAdvance: toNumeric(row.expenseCashAdvance),
      guard: toNumeric(row.expenseGuard),
    },
    discounts: toNumeric(row.discounts),
    paid: toNumeric(row.paid),
    driver: row.driver,
    notes: row.notes,
    cashboxId: row.cashboxId,
    currencyCode: row.currencyCode,
    exchangeRate: toNumeric(row.exchangeRate, 1),
    companyId: row.companyId,
    branchId: row.branchId ?? undefined,
    centerId: row.centerId ?? undefined,
    fiscalYearId: row.fiscalYearId ?? undefined,
    periodId: row.periodId ?? undefined,
    lifecycleStatus: row.lifecycleStatus as ConsignmentInvoice['lifecycleStatus'],
    inventoryMode: row.inventoryMode as ConsignmentInvoice['inventoryMode'],
    settledAmount: toNumeric(row.settledAmount),
    reviewedBy: row.reviewedBy ?? undefined,
    reviewedAt: row.reviewedAt ?? undefined,
    approvedBy: row.approvedBy ?? undefined,
    approvedAt: row.approvedAt ?? undefined,
    postedBy: row.postedBy ?? undefined,
    postedAt: row.postedAt ?? undefined,
    reversedBy: row.reversedBy ?? undefined,
    reversedAt: row.reversedAt ?? undefined,
    reversalReason: row.reversalReason ?? undefined,
    reversalJournalEntryId: row.reversalJournalEntryId ?? undefined,
    postedJournalEntryId: row.postedJournalEntryId ?? undefined,
    sourceRefKey: row.sourceRefKey ?? undefined,
    createdBy: row.createdBy ?? undefined,
    updatedBy: row.updatedBy ?? undefined,
    version: row.version,
    isDeleted: row.isDeleted,
    deletedAt: row.deletedAt ?? undefined,
    deletedBy: row.deletedBy ?? undefined,
    cashSales: (row.cashSales ?? []).map((c) => ({
      id: c.id,
      item: c.item,
      repName: c.repName,
      qty: toNumeric(c.qty),
      price: toNumeric(c.price),
      currencyCode: c.currencyCode,
      exchangeRate: toNumeric(c.exchangeRate, 1),
      date: c.date,
      order: c.lineOrder,
    })),
    creditSales: (row.creditSales ?? []).map((c) => ({
      id: c.id,
      item: c.item,
      customerId: c.customerId,
      customerName: c.customerName,
      qty: toNumeric(c.qty),
      price: toNumeric(c.price),
      fees: toNumeric(c.fees),
      currencyCode: c.currencyCode,
      exchangeRate: toNumeric(c.exchangeRate, 1),
      date: c.date,
      order: c.lineOrder,
    })),
  };
}

export function mapJournalRowToDomain(
  row: NonNullable<Awaited<ReturnType<PrismaClient['journalEntry']['findFirst']>>> & {
    lines: Array<{
      id: string;
      accountId: string;
      accountCode: string;
      accountName: string;
      partyKind: string;
      partyId: string | null;
      partyName: string | null;
      currencyCode: string;
      exchangeRate: DecimalLike;
      debit: DecimalLike;
      credit: DecimalLike;
      description: string;
    }>;
  }
): JournalEntry {
  return {
    id: row.id,
    entryNo: row.entryNo,
    date: row.date,
    type: row.type as JournalEntry['type'],
    currencyCode: row.currencyCode,
    exchangeRate: toNumeric(row.exchangeRate, 1),
    reference: row.reference,
    description: row.description,
    isPosted: row.isPosted,
    lifecycleStatus: (row.lifecycleStatus || (row.isPosted ? 'posted' : 'draft')) as JournalLifecycleStatus,
    isReversed: row.isReversed,
    sourceType: (row.sourceType as JournalEntry['sourceType']) ?? undefined,
    sourceId: row.sourceId ?? undefined,
    sourceRefKey: row.sourceRefKey ?? undefined,
    reversalOfEntryId: row.reversalOfEntryId ?? undefined,
    reversalEntryId: row.reversalEntryId ?? undefined,
    companyId: row.companyId,
    branchId: row.branchId ?? undefined,
    centerId: row.centerId ?? undefined,
    periodId: row.periodId ?? undefined,
    createdBy: row.createdBy ?? undefined,
    reviewedBy: row.reviewedBy ?? undefined,
    reviewedAt: row.reviewedAt ?? undefined,
    approvedBy: row.approvedBy ?? undefined,
    approvedAt: row.approvedAt ?? undefined,
    postedBy: row.postedBy ?? undefined,
    postedAt: row.postedAt ?? undefined,
    version: row.version ?? 1,
    isDeleted: row.isDeleted,
    lines: row.lines.map((l) => ({
      id: l.id,
      accountId: l.accountId,
      accountCode: l.accountCode,
      accountName: l.accountName,
      partyKind: l.partyKind as JournalEntry['lines'][number]['partyKind'],
      partyId: l.partyId ?? undefined,
      partyName: l.partyName ?? undefined,
      currencyCode: l.currencyCode,
      exchangeRate: toNumeric(l.exchangeRate, 1),
      debit: toNumeric(l.debit),
      credit: toNumeric(l.credit),
      description: l.description,
    })),
  };
}

export function mapSupplierRow(
  r: NonNullable<Awaited<ReturnType<PrismaClient['farmerSupplier']['findFirst']>>>
): FarmerSupplier {
  return {
    id: r.id,
    code: r.code,
    externalRef: r.externalRef,
    name: r.name,
    phone: r.phone,
    region: r.region,
    groupId: r.groupId ?? undefined,
    openingBalance: toNumeric(r.openingBalance),
    isCustomer: r.isCustomer,
    subjectToFees: r.subjectToFees,
    feeAmount: toNullableNumeric(r.feeAmount),
    commissionRate: toNullableNumeric(r.commissionRate),
    enableSms: Boolean(r.enableSms),
    enableWhatsApp: Boolean(r.enableWhatsApp),
    companyId: r.companyId,
    branchId: r.branchId ?? undefined,
    isDeleted: r.isDeleted,
  };
}

export function mapCustomerRow(
  r: NonNullable<Awaited<ReturnType<PrismaClient['creditCustomer']['findFirst']>>>
): CreditCustomer {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    phone: r.phone,
    groupId: r.groupId ?? undefined,
    creditLimit: toNumeric(r.creditLimit),
    openingBalance: toNumeric(r.openingBalance),
    subjectToFees: r.subjectToFees,
    feeAmount: toNullableNumeric(r.feeAmount),
    enableSms: Boolean(r.enableSms),
    enableWhatsApp: Boolean(r.enableWhatsApp),
    linkedSupplierId: r.linkedSupplierId ?? undefined,
    companyId: r.companyId,
    branchId: r.branchId ?? undefined,
    isDeleted: r.isDeleted,
  };
}

export function mapBrokerRow(
  r: NonNullable<Awaited<ReturnType<PrismaClient['brokerEmployee']['findFirst']>>>
): BrokerEmployee {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    role: r.role as BrokerEmployee['role'],
    phone: r.phone,
    commissionShare: toNumeric(r.commissionShare),
    openingBalance: toNumeric(r.openingBalance),
    enableSms: Boolean(r.enableSms),
    enableWhatsApp: Boolean(r.enableWhatsApp),
    companyId: r.companyId,
    isDeleted: r.isDeleted,
  };
}

export function mapChartAccountRow(
  a: NonNullable<Awaited<ReturnType<PrismaClient['chartAccount']['findFirst']>>>
): ChartAccount {
  return {
    id: a.id,
    code: a.code,
    name: a.name,
    parentId: a.parentId,
    groupId: a.groupId ?? undefined,
    category: a.category as ChartAccount['category'],
    nature: a.nature as ChartAccount['nature'],
    isGroup: a.isGroup,
    isSystem: a.isSystem,
    openingBalance: toNumeric(a.openingBalance),
    linkedEntity: (a.linkedEntity ?? undefined) as ChartAccount['linkedEntity'],
  };
}

export function mapVoucherRow(
  v: NonNullable<Awaited<ReturnType<PrismaClient['voucher']['findFirst']>>>
): Voucher {
  return {
    id: v.id,
    voucherNo: v.voucherNo,
    batchId: v.batchId ?? undefined,
    type: v.type as Voucher['type'],
    partyKind: (v.partyKind ?? undefined) as Voucher['partyKind'],
    date: v.date,
    partyId: v.partyId,
    partyName: v.partyName,
    amount: toNumeric(v.amount),
    currencyCode: v.currencyCode,
    exchangeRate: toNumeric(v.exchangeRate, 1),
    cashboxId: v.cashboxId,
    notes: v.notes,
    refInvoiceNo: v.refInvoiceNo ?? undefined,
    settlementId: v.settlementId ?? undefined,
    status: v.status as Voucher['status'],
    isPosted: v.isPosted,
    companyId: v.companyId,
    branchId: v.branchId ?? undefined,
    centerId: v.centerId ?? undefined,
    periodId: v.periodId ?? undefined,
    createdBy: v.createdBy ?? undefined,
    approvedBy: v.approvedBy ?? undefined,
    postedBy: v.postedBy ?? undefined,
    isDeleted: v.isDeleted,
  };
}

export function mapSettlementRow(
  s: NonNullable<Awaited<ReturnType<PrismaClient['farmerSettlement']['findFirst']>>> & {
    allocations: Array<{
      invoiceId: string;
      refNo: number;
      date: string;
      invoiceNet: DecimalLike;
      previouslySettled: DecimalLike;
      remainingBefore: DecimalLike;
      allocateAmount: DecimalLike;
    }>;
  }
): FarmerSettlement {
  return {
    id: s.id,
    settlementNo: s.settlementNo,
    supplierId: s.supplierId,
    supplierName: s.supplierName,
    date: s.date,
    currencyCode: s.currencyCode,
    exchangeRate: toNumeric(s.exchangeRate, 1),
    totalAllocated: toNumeric(s.totalAllocated),
    paidAmount: toNumeric(s.paidAmount),
    cashboxId: s.cashboxId,
    paymentMethod: s.paymentMethod as FarmerSettlement['paymentMethod'],
    status: s.status as FarmerSettlement['status'],
    voucherId: s.voucherId ?? undefined,
    journalEntryId: s.journalEntryId ?? undefined,
    overpayOverrideReason: s.overpayOverrideReason ?? undefined,
    overpayApprovedBy: s.overpayApprovedBy ?? undefined,
    notes: s.notes,
    companyId: s.companyId,
    branchId: s.branchId ?? undefined,
    centerId: s.centerId ?? undefined,
    createdBy: s.createdBy ?? undefined,
    reviewedBy: s.reviewedBy ?? undefined,
    reviewedAt: s.reviewedAt ?? undefined,
    approvedBy: s.approvedBy ?? undefined,
    approvedAt: s.approvedAt ?? undefined,
    postedBy: s.postedBy ?? undefined,
    postedAt: s.postedAt ?? undefined,
    reversedBy: s.reversedBy ?? undefined,
    version: s.version ?? 1,
    isDeleted: s.isDeleted,
    allocations: s.allocations.map((a) => ({
      invoiceId: a.invoiceId,
      refNo: a.refNo,
      date: a.date,
      invoiceNet: toNumeric(a.invoiceNet),
      previouslySettled: toNumeric(a.previouslySettled),
      remainingBefore: toNumeric(a.remainingBefore),
      allocateAmount: toNumeric(a.allocateAmount),
    })),
  };
}

export function mapSystemSettingRow(
  row: NonNullable<Awaited<ReturnType<PrismaClient['systemSetting']['findFirst']>>>
): SystemSettings {
  return {
    agencyName: row.agencyName,
    agencySubtitle: row.agencySubtitle,
    agencyPhone: row.agencyPhone,
    agencyAddress: row.agencyAddress,
    defaultCommissionRate: toNumeric(row.defaultCommissionRate, 5),
    commissionRounding: row.commissionRounding as SystemSettings['commissionRounding'],
    decimalPlaces: row.decimalPlaces,
    defaultPrintMode: row.defaultPrintMode as SystemSettings['defaultPrintMode'],
    autoPostVouchers: row.autoPostVouchers,
    enforceClosedPeriod: row.enforceClosedPeriod,
    enforceCashboxBalance: row.enforceCashboxBalance,
    enforceMakerChecker: row.enforceMakerChecker,
    allowOfflineDrafts: row.allowOfflineDrafts,
    operatingMode: row.operatingMode as SystemSettings['operatingMode'],
    autoBackupIntervalHours: row.autoBackupIntervalHours,
    invoicePrefix: row.invoicePrefix,
    voucherPrefix: row.voucherPrefix,
    settlementPrefix: row.settlementPrefix,
    useFeesInSalesInvoice: row.useFeesInSalesInvoice,
    allowEditFeesInInvoice: row.allowEditFeesInInvoice !== false,
    defaultFeeAmount: toNumeric(row.defaultFeeAmount, 100),
    feeCalculationMode: row.feeCalculationMode as SystemSettings['feeCalculationMode'],
    showDateColumnInSalesGrid: row.showDateColumnInSalesGrid,
    postInvoiceWithdrawalsAsTotal: Boolean(row.postInvoiceWithdrawalsAsTotal),
    showCollectorsInCashboxList: Boolean(row.showCollectorsInCashboxList),
    mainCashboxAccountId: row.mainCashboxAccountId ?? sid(row.companyId, 'coa-110101'),
    cashShortageAccountId: row.cashShortageAccountId ?? sid(row.companyId, 'coa-5201'),
    cashSurplusAccountId: row.cashSurplusAccountId ?? sid(row.companyId, 'coa-4201'),
    invoiceExpenseConfigs: normalizeExpenseConfigs(row.invoiceExpenseConfigs),
    autoBackupEnabled: Boolean(row.autoBackupEnabled),
    autoBackupTime: row.autoBackupTime || '02:00',
    autoBackupRetentionCount: row.autoBackupRetentionCount ?? 10,
    lastAutoBackupAt: row.lastAutoBackupAt ?? null,
    enterKeyNavigation: Boolean(row.enterKeyNavigation),
    autoPostOperations: Boolean(row.autoPostOperations),
    allowDuplicateVendorInvoice: Boolean(row.allowDuplicateVendorInvoice),
    allowOverReceiptPercent: toNumeric(row.allowOverReceiptPercent, 0),
    defaultValuationPolicy: (row.defaultValuationPolicy === 'MWAC' ? 'MWAC' : 'FIFO') as 'FIFO' | 'MWAC',
    allowNegativeCommercialStock: Boolean(row.allowNegativeCommercialStock),
    creditLimitAction: (row.creditLimitAction === 'warn' ? 'warn' : 'block') as 'block' | 'warn',
  };
}

export function mapRoleRow(
  r: NonNullable<Awaited<ReturnType<PrismaClient['roleDefinition']['findFirst']>>>
): RoleDefinition {
  let perms: PermissionKey[] = [];
  if (typeof r.permissions === 'string') {
    try {
      const parsed = JSON.parse(r.permissions);
      if (Array.isArray(parsed)) perms = parsed as PermissionKey[];
    } catch {
      perms = [];
    }
  } else if (Array.isArray(r.permissions)) {
    perms = r.permissions as PermissionKey[];
  }
  return {
    id: r.id,
    code: r.code as RoleCode,
    nameAr: r.nameAr,
    description: r.description,
    permissions: perms,
    isSystem: r.isSystem,
  };
}

export function mapCompanyRow(
  c: NonNullable<Awaited<ReturnType<PrismaClient['company']['findFirst']>>>
): Company {
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    legalName: c.legalName,
    taxNumber: c.taxNumber,
    phone: c.phone,
    address: c.address,
    baseCurrencyCode: c.baseCurrencyCode,
    operatingMode: c.operatingMode as Company['operatingMode'],
    isActive: c.isActive,
  };
}

export function mapBranchRow(
  b: NonNullable<Awaited<ReturnType<PrismaClient['branch']['findFirst']>>>
): Branch {
  return {
    id: b.id,
    companyId: b.companyId,
    code: b.code,
    name: b.name,
    city: b.city,
    phone: b.phone,
    isActive: b.isActive,
  };
}

export function mapCenterRow(
  c: NonNullable<Awaited<ReturnType<PrismaClient['marketingCenter']['findFirst']>>>
): MarketingCenter {
  return {
    id: c.id,
    companyId: c.companyId,
    branchId: c.branchId,
    code: c.code,
    name: c.name,
    commissionRateDefault: toNumeric(c.commissionRateDefault, 5),
    isActive: c.isActive,
  };
}

export function mapFiscalYearRow(
  f: NonNullable<Awaited<ReturnType<PrismaClient['fiscalYear']['findFirst']>>>
): FiscalYear {
  return {
    id: f.id,
    companyId: f.companyId,
    code: f.code,
    name: f.name,
    startDate: f.startDate,
    endDate: f.endDate,
    status: f.status as FiscalYear['status'],
    isCurrent: f.isCurrent,
  };
}

export function mapPeriodRow(
  p: NonNullable<Awaited<ReturnType<PrismaClient['accountingPeriod']['findFirst']>>>
): AccountingPeriod {
  return {
    id: p.id,
    companyId: p.companyId,
    fiscalYearId: p.fiscalYearId,
    code: p.code,
    name: p.name,
    monthIndex: p.monthIndex,
    startDate: p.startDate,
    endDate: p.endDate,
    status: p.status as AccountingPeriod['status'],
  };
}

export function mapCashboxRow(
  c: NonNullable<Awaited<ReturnType<PrismaClient['cashbox']['findFirst']>>>
): Cashbox {
  return {
    id: c.id,
    name: c.name,
    currencyCode: c.currencyCode,
    openingBalance: toNumeric(c.openingBalance),
    chartAccountId: c.chartAccountId ?? undefined,
    companyId: c.companyId,
    branchId: c.branchId ?? undefined,
    isActive: c.isActive,
  };
}

export function mapCurrencyRow(
  c: NonNullable<Awaited<ReturnType<PrismaClient['currency']['findFirst']>>>
): Currency {
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    symbol: c.symbol,
    fractionName: c.fractionName,
    exchangeRate: toNumeric(c.exchangeRate, 1),
    isDefault: c.isDefault,
    isActive: c.isActive,
  };
}

export function mapItemRow(
  i: NonNullable<Awaited<ReturnType<PrismaClient['produceItem']['findFirst']>>> & {
    unitConversions?: Array<{
      id: string;
      companyId: string;
      itemId: string;
      unitId: string | null;
      unitName: string;
      conversionFactor: DecimalLike;
      barcode: string;
      defaultPurchasePrice: DecimalLike | null;
      defaultSalePrice: DecimalLike | null;
      isDefaultPurchase: boolean;
      isDefaultSale: boolean;
      isActive: boolean;
    }>;
  }
): ProduceItem {
  return {
    id: i.id,
    code: i.code,
    name: i.name,
    nameEn: i.nameEn ?? '',
    description: i.description ?? '',
    barcode: i.barcode ?? '',
    category: i.category as ProduceItem['category'],
    defaultUnit: i.defaultUnit,
    defaultPrice: toNumeric(i.defaultPrice),
    subjectToFees: i.subjectToFees,
    ownedStockQty: toNumeric(i.ownedStockQty),
    ownedAvgCost: toNumeric(i.ownedAvgCost),
    minStockQty: toNumeric(i.minStockQty),
    reorderPoint: toNumeric(i.reorderPoint),
    maxStockQty: toNumeric(i.maxStockQty),
    valuationPolicy: (i.valuationPolicy === 'MWAC' ? 'MWAC' : 'FIFO') as 'FIFO' | 'MWAC',
    trackBatches: Boolean(i.trackBatches),
    trackExpiry: Boolean(i.trackExpiry),
    sellByWeight: Boolean(i.sellByWeight),
    allowFractional: i.allowFractional !== false,
    unitConversions: i.unitConversions?.map((u) => ({
      id: u.id,
      companyId: u.companyId,
      itemId: u.itemId,
      unitId: u.unitId ?? undefined,
      unitName: u.unitName,
      conversionFactor: toNumeric(u.conversionFactor, 1),
      barcode: u.barcode,
      defaultPurchasePrice: toNullableNumeric(u.defaultPurchasePrice),
      defaultSalePrice: toNullableNumeric(u.defaultSalePrice),
      isDefaultPurchase: u.isDefaultPurchase,
      isDefaultSale: u.isDefaultSale,
      isActive: u.isActive,
    })),
    notes: i.notes,
    isActive: i.isActive,
    isDeleted: i.isDeleted,
  };
}

export function mapUnitRow(
  u: NonNullable<Awaited<ReturnType<PrismaClient['measureUnit']['findFirst']>>>
): MeasureUnit {
  return {
    id: u.id,
    code: u.code,
    name: u.name,
    symbol: u.symbol,
    approxWeightKg: toNumeric(u.approxWeightKg, 1),
    notes: u.notes,
    isDeleted: u.isDeleted,
  };
}

export function mapCashboxSessionRow(
  s: NonNullable<Awaited<ReturnType<PrismaClient['cashboxSession']['findFirst']>>>
): CashboxSession {
  return {
    id: s.id,
    sessionNo: s.sessionNo,
    cashboxId: s.cashboxId,
    cashboxName: s.cashboxName,
    date: s.date,
    openedAt: s.openedAt,
    closedAt: s.closedAt ?? undefined,
    openedBy: s.openedBy,
    closedBy: s.closedBy ?? undefined,
    openingBalance: toNumeric(s.openingBalance),
    expectedIn: toNumeric(s.expectedIn),
    expectedOut: toNumeric(s.expectedOut),
    expectedBalance: toNumeric(s.expectedBalance),
    countedBalance: toNullableNumeric(s.countedBalance),
    variance: toNumeric(s.variance),
    status: s.status as CashboxSession['status'],
    varianceJournalEntryId: s.varianceJournalEntryId ?? undefined,
    notes: s.notes,
    companyId: s.companyId,
    branchId: s.branchId ?? undefined,
  };
}

export function mapCashboxTransferRow(
  t: NonNullable<Awaited<ReturnType<PrismaClient['cashboxTransfer']['findFirst']>>>
): CashboxTransfer {
  return {
    id: t.id,
    transferNo: t.transferNo,
    date: t.date,
    fromCashboxId: t.fromCashboxId,
    fromCashboxName: t.fromCashboxName,
    toCashboxId: t.toCashboxId,
    toCashboxName: t.toCashboxName,
    amount: toNumeric(t.amount),
    currencyCode: t.currencyCode,
    exchangeRate: toNumeric(t.exchangeRate, 1),
    baseAmount: toNumeric(t.baseAmount),
    status: t.status as CashboxTransfer['status'],
    journalEntryId: t.journalEntryId ?? undefined,
    notes: t.notes,
    companyId: t.companyId,
    branchId: t.branchId ?? undefined,
    createdBy: t.createdBy ?? undefined,
    postedBy: t.postedBy ?? undefined,
  };
}

export function mapAccountGroupRow(
  g: NonNullable<Awaited<ReturnType<PrismaClient['accountGroup']['findFirst']>>>
): AccountGroup {
  return {
    id: g.id,
    code: g.code,
    name: g.name,
    category: g.category as AccountGroup['category'],
    nature: g.nature as AccountGroup['nature'],
    parentChartAccountId: g.parentChartAccountId ?? undefined,
    notes: g.notes,
    isActive: g.isActive,
    isDeleted: g.isDeleted,
  };
}

export function mapCustomerGroupRow(
  g: NonNullable<Awaited<ReturnType<PrismaClient['customerGroup']['findFirst']>>>
): CustomerGroup {
  return {
    id: g.id,
    code: g.code,
    name: g.name,
    defaultCreditLimit: toNumeric(g.defaultCreditLimit),
    defaultDiscountRate: toNumeric(g.defaultDiscountRate),
    notes: g.notes,
    isActive: g.isActive,
    isDeleted: g.isDeleted,
  };
}

export function mapSupplierGroupRow(
  g: NonNullable<Awaited<ReturnType<PrismaClient['supplierGroup']['findFirst']>>>
): SupplierGroup {
  return {
    id: g.id,
    code: g.code,
    name: g.name,
    defaultCommissionRate: toNumeric(g.defaultCommissionRate, 5),
    regionHint: g.regionHint,
    notes: g.notes,
    isActive: g.isActive,
    isDeleted: g.isDeleted,
  };
}

export function mapUserRow(
  u: NonNullable<Awaited<ReturnType<PrismaClient['erpUser']['findFirst']>>>
): ErpUserProfile {
  let shortcutOverrides: Record<string, string> | undefined;
  if (u.shortcutOverrides && typeof u.shortcutOverrides === 'object' && !Array.isArray(u.shortcutOverrides)) {
    shortcutOverrides = Object.fromEntries(
      Object.entries(u.shortcutOverrides as Record<string, unknown>)
        .filter(([, v]) => typeof v === 'string' && v.trim().length > 0)
        .map(([k, v]) => [k, String(v)])
    );
  }
  let allowedWarehouseIds: string[] | undefined;
  if (Array.isArray(u.allowedWarehouseIds)) {
    allowedWarehouseIds = u.allowedWarehouseIds.map((v) => String(v));
  }
  return {
    uid: u.uid,
    code: u.code,
    displayName: u.displayName,
    email: u.email,
    phone: u.phone,
    roleCode: u.roleCode as RoleCode,
    companyId: u.companyId,
    branchId: u.branchId,
    centerId: u.centerId || '',
    isActive: u.isActive,
    maxDiscountPercent: toNumeric(u.maxDiscountPercent, 100),
    maxApprovalAmount: toNullableNumeric(u.maxApprovalAmount),
    allowNegativeStockOverride: Boolean(u.allowNegativeStockOverride),
    allowedWarehouseIds,
    shortcutOverrides,
    lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : undefined,
  };
}

export function mapPostingTemplateRow(
  t: NonNullable<Awaited<ReturnType<PrismaClient['postingTemplate']['findFirst']>>>
): PostingTemplate {
  return {
    id: t.id,
    code: t.code,
    name: t.name,
    eventType: t.eventType as PostingTemplate['eventType'],
    debitAccountId: t.debitAccountId,
    creditAccountId: t.creditAccountId,
    notes: t.notes,
    isActive: t.isActive,
  };
}

export function mapAuditLogRow(
  a: NonNullable<Awaited<ReturnType<PrismaClient['auditLog']['findFirst']>>>
): AuditLogRecord {
  return {
    id: a.id,
    createdAt: a.createdAt.toISOString(),
    actorUid: a.actorUid,
    actorName: a.actorName,
    actorRole: a.actorRole as RoleCode,
    action: a.action,
    entityType: a.entityType,
    entityId: a.entityId,
    summary: a.summary,
    beforeSnapshot: (a.beforeSnapshot as Record<string, unknown> | null) ?? undefined,
    afterSnapshot: (a.afterSnapshot as Record<string, unknown> | null) ?? undefined,
    companyId: a.companyId,
  };
}

export function mapRecordVersionRow(
  v: NonNullable<Awaited<ReturnType<PrismaClient['recordVersionSnapshot']['findFirst']>>>
): RecordVersionSnapshot {
  return {
    id: v.id,
    entityType: v.entityType,
    entityId: v.entityId,
    version: v.version,
    createdAt: v.createdAt.toISOString(),
    createdBy: v.createdBy,
    summary: v.summary,
    snapshot: (v.snapshot && typeof v.snapshot === 'object' ? v.snapshot : {}) as Record<string, unknown>,
  };
}

export function mapRecycleBinRow(
  r: NonNullable<Awaited<ReturnType<PrismaClient['recycleBinItem']['findFirst']>>>
): RecycleBinItem {
  return {
    id: r.id,
    entityType: r.entityType as RecycleBinItem['entityType'],
    entityId: r.entityId,
    displayName: r.displayName,
    deletedAt: r.deletedAt,
    deletedBy: r.deletedBy,
    reason: r.reason || '',
    snapshot: (r.snapshot && typeof r.snapshot === 'object' ? r.snapshot : {}) as Record<string, unknown>,
  };
}

export function mapBackupRow(
  b: NonNullable<Awaited<ReturnType<PrismaClient['backupSnapshot']['findFirst']>>>
): BackupSnapshot {
  const counts = (b.counts && typeof b.counts === 'object' ? b.counts : {}) as Record<string, number>;
  return {
    id: b.id,
    name: b.name,
    createdAt: b.createdAt,
    createdBy: b.createdBy,
    sizeBytes: b.sizeBytes,
    checksum: b.checksum,
    counts: {
      invoices: counts.invoices ?? 0,
      suppliers: counts.suppliers ?? 0,
      customers: counts.customers ?? 0,
      vouchers: counts.vouchers ?? 0,
      journalEntries: counts.journalEntries ?? 0,
      settlements: counts.settlements ?? 0,
    },
  };
}

export function mapWarehouseRow(
  w: NonNullable<Awaited<ReturnType<PrismaClient['inventoryWarehouse']['findFirst']>>>
): InventoryWarehouse {
  return {
    id: w.id,
    companyId: w.companyId,
    branchId: w.branchId,
    code: w.code,
    name: w.name,
    managerName: w.managerName ?? '',
    address: w.address ?? '',
    warehouseType: (w.warehouseType || 'main') as InventoryWarehouse['warehouseType'],
    allowReceipt: w.allowReceipt !== false,
    allowIssue: w.allowIssue !== false,
    allowTransfer: w.allowTransfer !== false,
    allowNegativeStock: w.allowNegativeStock,
    isActive: w.isActive,
  };
}

export function mapOwnedBalanceRow(
  b: NonNullable<Awaited<ReturnType<PrismaClient['ownedInventoryBalance']['findFirst']>>>
): OwnedInventoryBalance {
  const qtyOnHand = toNumeric(b.qtyOnHand);
  const reservedQty = toNumeric(b.reservedQty);
  const qcPendingQty = toNumeric(b.qcPendingQty);
  const damagedQty = toNumeric(b.damagedQty);
  const nonSellableQty = toNumeric(b.nonSellableQty);
  const availableQty = Math.max(0, Number((qtyOnHand - reservedQty - damagedQty - nonSellableQty).toFixed(4)));
  return {
    id: b.id,
    companyId: b.companyId,
    warehouseId: b.warehouseId,
    itemId: b.itemId,
    inventoryScope: 'OWNED',
    qtyOnHand,
    reservedQty,
    qcPendingQty,
    damagedQty,
    nonSellableQty,
    availableQty,
    avgCost: toNumeric(b.avgCost),
    totalCostValue: toNumeric(b.totalCostValue),
    updatedAt: b.updatedAt.toISOString(),
  };
}

export function mapOwnedCostLayerRow(
  l: NonNullable<Awaited<ReturnType<PrismaClient['ownedInventoryCostLayer']['findFirst']>>>
): OwnedInventoryCostLayer {
  return {
    id: l.id,
    companyId: l.companyId,
    warehouseId: l.warehouseId,
    locationId: l.locationId ?? undefined,
    itemId: l.itemId,
    receiptMovementId: l.receiptMovementId,
    purchaseInvoiceId: l.purchaseInvoiceId ?? undefined,
    batchNo: l.batchNo ?? undefined,
    expiryDate: l.expiryDate ?? undefined,
    receivedDate: l.receivedDate,
    unitCost: toNumeric(l.unitCost),
    landedCostAdded: toNumeric(l.landedCostAdded),
    originalQty: toNumeric(l.originalQty),
    remainingQty: toNumeric(l.remainingQty),
    createdAt: l.createdAt.toISOString(),
  };
}

export function mapOwnedMovementRow(
  m: NonNullable<Awaited<ReturnType<PrismaClient['ownedInventoryMovement']['findFirst']>>>
): OwnedInventoryMovement {
  return {
    id: m.id,
    companyId: m.companyId,
    branchId: m.branchId,
    warehouseId: m.warehouseId,
    locationId: m.locationId ?? undefined,
    itemId: m.itemId,
    inventoryScope: 'OWNED',
    ownershipType: (m.ownershipType || 'AGENCY_OWNED') as OwnedInventoryMovement['ownershipType'],
    movementType: m.movementType as OwnedInventoryMovement['movementType'],
    direction: m.direction as OwnedInventoryMovement['direction'],
    qty: toNumeric(m.qty),
    unitName: m.unitName ?? undefined,
    originalQty: toNullableNumeric(m.originalQty) ?? undefined,
    conversionFactor: toNumeric(m.conversionFactor, 1),
    unitCost: toNumeric(m.unitCost),
    totalCost: toNumeric(m.totalCost),
    fifoCostTotal: toNumeric(m.fifoCostTotal),
    valuationMethod: (m.valuationMethod || 'MWAC') as OwnedInventoryMovement['valuationMethod'],
    balanceQtyAfter: toNumeric(m.balanceQtyAfter),
    avgCostAfter: toNumeric(m.avgCostAfter),
    idempotencyKey: m.idempotencyKey,
    referenceNo: m.referenceNo,
    sourceDocType: m.sourceDocType ?? undefined,
    sourceDocId: m.sourceDocId ?? undefined,
    batchNo: m.batchNo ?? undefined,
    expiryDate: m.expiryDate ?? undefined,
    journalEntryId: m.journalEntryId ?? undefined,
    notes: m.notes,
    createdBy: m.createdBy ?? undefined,
    createdAt: m.createdAt.toISOString(),
  };
}

export function mapConsignmentLotRow(
  l: NonNullable<Awaited<ReturnType<PrismaClient['consignmentStockLot']['findFirst']>>>
): ConsignmentStockLot {
  return {
    id: l.id,
    companyId: l.companyId,
    branchId: l.branchId,
    warehouseId: l.warehouseId,
    supplierId: l.supplierId,
    itemId: l.itemId,
    invoiceId: l.invoiceId ?? undefined,
    inventoryScope: 'CONSIGNMENT',
    lotCode: l.lotCode,
    receivedDate: l.receivedDate,
    receivedQty: toNumeric(l.receivedQty),
    soldQty: toNumeric(l.soldQty),
    returnedQty: toNumeric(l.returnedQty),
    damagedQty: toNumeric(l.damagedQty),
    remainingQty: toNumeric(l.remainingQty),
    commissionRate: toNumeric(l.commissionRate, 5),
    grossSalesAmount: toNumeric(l.grossSalesAmount),
    commissionEarned: toNumeric(l.commissionEarned),
    farmerNetPayable: toNumeric(l.farmerNetPayable),
    status: l.status as ConsignmentStockLot['status'],
    createdBy: l.createdBy ?? undefined,
    createdAt: l.createdAt.toISOString(),
  };
}

export function mapConsignmentMovementRow(
  m: NonNullable<Awaited<ReturnType<PrismaClient['consignmentStockMovement']['findFirst']>>>
): ConsignmentStockMovement {
  return {
    id: m.id,
    companyId: m.companyId,
    branchId: m.branchId,
    lotId: m.lotId,
    warehouseId: m.warehouseId,
    supplierId: m.supplierId,
    itemId: m.itemId,
    invoiceId: m.invoiceId ?? undefined,
    settlementId: m.settlementId ?? undefined,
    inventoryScope: 'CONSIGNMENT',
    movementType: m.movementType as ConsignmentStockMovement['movementType'],
    qty: toNumeric(m.qty),
    salePrice: toNumeric(m.salePrice),
    grossAmount: toNumeric(m.grossAmount),
    commissionAmount: toNumeric(m.commissionAmount),
    farmerNetDelta: toNumeric(m.farmerNetDelta),
    remainingAfter: toNumeric(m.remainingAfter),
    idempotencyKey: m.idempotencyKey,
    notes: m.notes,
    createdBy: m.createdBy ?? undefined,
    createdAt: m.createdAt.toISOString(),
  };
}

export function mapFarmerAdvanceRow(
  a: NonNullable<Awaited<ReturnType<PrismaClient['farmerAdvance']['findFirst']>>>
): FarmerAdvance {
  return {
    id: a.id,
    companyId: a.companyId,
    branchId: a.branchId ?? undefined,
    advanceNo: a.advanceNo,
    supplierId: a.supplierId,
    supplierName: a.supplierName,
    advanceKind: a.advanceKind as FarmerAdvance['advanceKind'],
    date: a.date,
    itemId: a.itemId ?? undefined,
    itemName: a.itemName ?? undefined,
    qty: toNullableNumeric(a.qty) ?? undefined,
    unitCost: toNullableNumeric(a.unitCost) ?? undefined,
    amount: toNumeric(a.amount),
    currencyCode: a.currencyCode,
    exchangeRate: toNumeric(a.exchangeRate, 1),
    cashboxId: a.cashboxId ?? undefined,
    settledAmount: toNumeric(a.settledAmount),
    status: a.status as FarmerAdvance['status'],
    settlementId: a.settlementId ?? undefined,
    journalEntryId: a.journalEntryId ?? undefined,
    notes: a.notes,
    createdBy: a.createdBy ?? undefined,
    approvedBy: a.approvedBy ?? undefined,
    postedBy: a.postedBy ?? undefined,
    version: a.version,
    isDeleted: a.isDeleted,
  };
}

export function mapSyncAuditLogRow(
  s: NonNullable<Awaited<ReturnType<PrismaClient['syncAuditLog']['findFirst']>>>
): SyncAuditLogRecord {
  return {
    id: s.id,
    companyId: s.companyId,
    operationId: s.operationId,
    entityType: s.entityType,
    entityId: s.entityId,
    actionType: s.actionType,
    status: s.status as SyncAuditLogRecord['status'],
    expectedVersion: s.expectedVersion ?? undefined,
    serverVersion: s.serverVersion ?? undefined,
    details: s.details,
    actorUid: s.actorUid,
    createdAt: s.createdAt.toISOString(),
  };
}

/**
 * Idempotently seeds baseline company data into PostgreSQL if and only if
 * the company does not yet have its chart of accounts initialized.
 */
export async function ensureCompanySeededTx(
  tx: Prisma.TransactionClient,
  ctx: RepositoryContext
): Promise<void> {
  const cid = ctx.companyId;
  const seedComp = INITIAL_COMPANIES[0];

  await tx.company.upsert({
    where: { id: cid },
    update: {},
    create: {
      id: cid,
      code: cid === 'comp-main' ? seedComp.code : `CMP-${cid.slice(0, 6).toUpperCase()}`,
      name: cid === 'comp-main' ? seedComp.name : `شركة ${cid}`,
      legalName: cid === 'comp-main' ? seedComp.legalName : '',
      taxNumber: cid === 'comp-main' ? seedComp.taxNumber : '',
      phone: cid === 'comp-main' ? seedComp.phone : '',
      address: cid === 'comp-main' ? seedComp.address : '',
      baseCurrencyCode: 'YER',
      operatingMode: 'consignment_only',
      ownerUid: ctx.actorUid,
    },
  });

  // Always ensure system roles exist
  for (const r of DEFAULT_ROLES) {
    await tx.roleDefinition.upsert({
      where: { companyId_code: { companyId: cid, code: r.code } },
      update: {},
      create: {
        id: sid(cid, r.id),
        companyId: cid,
        code: r.code,
        nameAr: r.nameAr,
        description: r.description,
        permissions: r.permissions as unknown as Prisma.InputJsonValue,
        isSystem: r.isSystem,
      },
    });
  }

  // Ensure SystemSetting exists
  await tx.systemSetting.upsert({
    where: { companyId: cid },
    update: {},
    create: {
      companyId: cid,
      agencyName: INITIAL_SYSTEM_SETTINGS.agencyName,
      agencySubtitle: INITIAL_SYSTEM_SETTINGS.agencySubtitle,
      agencyPhone: INITIAL_SYSTEM_SETTINGS.agencyPhone,
      agencyAddress: INITIAL_SYSTEM_SETTINGS.agencyAddress,
      defaultCommissionRate: INITIAL_SYSTEM_SETTINGS.defaultCommissionRate,
      commissionRounding: INITIAL_SYSTEM_SETTINGS.commissionRounding,
      decimalPlaces: INITIAL_SYSTEM_SETTINGS.decimalPlaces,
      defaultPrintMode: INITIAL_SYSTEM_SETTINGS.defaultPrintMode,
      autoPostVouchers: INITIAL_SYSTEM_SETTINGS.autoPostVouchers,
      enforceClosedPeriod: INITIAL_SYSTEM_SETTINGS.enforceClosedPeriod,
      enforceCashboxBalance: INITIAL_SYSTEM_SETTINGS.enforceCashboxBalance,
      enforceMakerChecker: INITIAL_SYSTEM_SETTINGS.enforceMakerChecker,
      allowOfflineDrafts: INITIAL_SYSTEM_SETTINGS.allowOfflineDrafts,
      operatingMode: INITIAL_SYSTEM_SETTINGS.operatingMode,
      autoBackupIntervalHours: INITIAL_SYSTEM_SETTINGS.autoBackupIntervalHours,
      invoicePrefix: INITIAL_SYSTEM_SETTINGS.invoicePrefix,
      voucherPrefix: INITIAL_SYSTEM_SETTINGS.voucherPrefix,
      settlementPrefix: INITIAL_SYSTEM_SETTINGS.settlementPrefix,
      useFeesInSalesInvoice: INITIAL_SYSTEM_SETTINGS.useFeesInSalesInvoice ?? true,
      allowEditFeesInInvoice: INITIAL_SYSTEM_SETTINGS.allowEditFeesInInvoice ?? true,
      defaultFeeAmount: INITIAL_SYSTEM_SETTINGS.defaultFeeAmount ?? 100,
      feeCalculationMode: INITIAL_SYSTEM_SETTINGS.feeCalculationMode ?? 'per_line',
      showDateColumnInSalesGrid: INITIAL_SYSTEM_SETTINGS.showDateColumnInSalesGrid ?? true,
      postInvoiceWithdrawalsAsTotal: INITIAL_SYSTEM_SETTINGS.postInvoiceWithdrawalsAsTotal ?? false,
      showCollectorsInCashboxList: INITIAL_SYSTEM_SETTINGS.showCollectorsInCashboxList ?? false,
      mainCashboxAccountId: sid(cid, 'coa-110101'),
      cashShortageAccountId: sid(cid, 'coa-5201'),
      cashSurplusAccountId: sid(cid, 'coa-4201'),
      invoiceExpenseConfigs: DEFAULT_INVOICE_EXPENSE_CONFIGS as unknown as Prisma.InputJsonValue,
      autoBackupEnabled: INITIAL_SYSTEM_SETTINGS.autoBackupEnabled ?? false,
      autoBackupTime: INITIAL_SYSTEM_SETTINGS.autoBackupTime ?? '02:00',
      autoBackupRetentionCount: INITIAL_SYSTEM_SETTINGS.autoBackupRetentionCount ?? 10,
      lastAutoBackupAt: null,
      enterKeyNavigation: INITIAL_SYSTEM_SETTINGS.enterKeyNavigation ?? false,
      autoPostOperations: INITIAL_SYSTEM_SETTINGS.autoPostOperations ?? false,
    },
  });

  // Ensure at least one branch exists
  const existingBranches = await tx.branch.count({ where: { companyId: cid } });
  if (existingBranches === 0) {
    for (const b of INITIAL_BRANCHES) {
      await tx.branch.create({
        data: {
          id: sid(cid, b.id),
          companyId: cid,
          code: b.code,
          name: b.name,
          city: b.city,
          phone: b.phone,
          isActive: b.isActive,
        },
      });
    }
  }

  // Check if COA has already been seeded for this company
  const coaCount = await tx.chartAccount.count({ where: { companyId: cid } });
  if (coaCount > 0) {
    // Idempotently ensure new enterprise system accounts exist without altering existing rows
    const parentAssets = await tx.chartAccount.findUnique({ where: { companyId_code: { companyId: cid, code: '11' } } });
    const parentRev = await tx.chartAccount.findUnique({ where: { companyId_code: { companyId: cid, code: '4' } } });
    const parentExp = await tx.chartAccount.findUnique({ where: { companyId_code: { companyId: cid, code: '5' } } });
    if (parentAssets) {
      await tx.chartAccount.upsert({
        where: { companyId_code: { companyId: cid, code: '110401' } },
        update: {},
        create: {
          id: sid(cid, 'coa-110401'),
          companyId: cid,
          code: '110401',
          name: 'المخزون المملوك للوكالة',
          parentId: parentAssets.id,
          category: 'أصول',
          nature: 'مدين',
          isGroup: false,
          isSystem: true,
          openingBalance: 0,
        },
      });
      await tx.chartAccount.upsert({
        where: { companyId_code: { companyId: cid, code: '110501' } },
        update: {},
        create: {
          id: sid(cid, 'coa-110501'),
          companyId: cid,
          code: '110501',
          name: 'سلف المزارعين النقدية والعينية',
          parentId: parentAssets.id,
          category: 'أصول',
          nature: 'مدين',
          isGroup: false,
          isSystem: true,
          openingBalance: 0,
        },
      });
    }
    if (parentRev) {
      await tx.chartAccount.upsert({
        where: { companyId_code: { companyId: cid, code: '4103' } },
        update: {},
        create: {
          id: sid(cid, 'coa-4103'),
          companyId: cid,
          code: '4103',
          name: 'إيرادات مبيعات المخزون المملوك',
          parentId: parentRev.id,
          category: 'إيرادات',
          nature: 'دائن',
          isGroup: false,
          isSystem: true,
          openingBalance: 0,
        },
      });
      await tx.chartAccount.upsert({
        where: { companyId_code: { companyId: cid, code: '4201' } },
        update: {},
        create: {
          id: sid(cid, 'coa-4201'),
          companyId: cid,
          code: '4201',
          name: 'فائض النقدية والصندوق',
          parentId: parentRev.id,
          category: 'إيرادات',
          nature: 'دائن',
          isGroup: false,
          isSystem: true,
          openingBalance: 0,
        },
      });
    }
    if (parentExp) {
      await tx.chartAccount.upsert({
        where: { companyId_code: { companyId: cid, code: '5103' } },
        update: {},
        create: {
          id: sid(cid, 'coa-5103'),
          companyId: cid,
          code: '5103',
          name: 'تكلفة البضاعة المباعة - المخزون المملوك',
          parentId: parentExp.id,
          category: 'مصروفات',
          nature: 'مدين',
          isGroup: false,
          isSystem: true,
          openingBalance: 0,
        },
      });
      await tx.chartAccount.upsert({
        where: { companyId_code: { companyId: cid, code: '5201' } },
        update: {},
        create: {
          id: sid(cid, 'coa-5201'),
          companyId: cid,
          code: '5201',
          name: 'عجز النقدية والصندوق',
          parentId: parentExp.id,
          category: 'مصروفات',
          nature: 'مدين',
          isGroup: false,
          isSystem: true,
          openingBalance: 0,
        },
      });
    }
    return;
  }

  const branchRows = await tx.branch.findMany({ where: { companyId: cid }, orderBy: { id: 'asc' } });
  const branchIdSet = new Set(branchRows.map((b) => b.id));
  const firstBranchId = branchRows[0]?.id ?? sid(cid, INITIAL_BRANCHES[0].id);

  for (const ctr of INITIAL_MARKETING_CENTERS) {
    const resolvedCtrBranchId = branchIdSet.has(sid(cid, ctr.branchId))
      ? sid(cid, ctr.branchId)
      : firstBranchId;
    await tx.marketingCenter.upsert({
      where: { companyId_code: { companyId: cid, code: ctr.code } },
      update: {},
      create: {
        id: sid(cid, ctr.id),
        companyId: cid,
        branchId: resolvedCtrBranchId,
        code: ctr.code,
        name: ctr.name,
        commissionRateDefault: ctr.commissionRateDefault,
        isActive: ctr.isActive,
      },
    });
  }

  for (const fy of INITIAL_FISCAL_YEARS) {
    await tx.fiscalYear.upsert({
      where: { companyId_code: { companyId: cid, code: fy.code } },
      update: {},
      create: {
        id: sid(cid, fy.id),
        companyId: cid,
        code: fy.code,
        name: fy.name,
        startDate: fy.startDate,
        endDate: fy.endDate,
        status: fy.status,
        isCurrent: fy.isCurrent,
      },
    });
  }

  for (const p of INITIAL_ACCOUNTING_PERIODS) {
    await tx.accountingPeriod.upsert({
      where: { companyId_code: { companyId: cid, code: p.code } },
      update: {},
      create: {
        id: sid(cid, p.id),
        companyId: cid,
        fiscalYearId: sid(cid, p.fiscalYearId),
        code: p.code,
        name: p.name,
        monthIndex: p.monthIndex,
        startDate: p.startDate,
        endDate: p.endDate,
        status: p.status,
      },
    });
  }

  for (const g of INITIAL_SUPPLIER_GROUPS) {
    await tx.supplierGroup.upsert({
      where: { companyId_code: { companyId: cid, code: g.code } },
      update: {},
      create: {
        id: sid(cid, g.id),
        companyId: cid,
        code: g.code,
        name: g.name,
        defaultCommissionRate: g.defaultCommissionRate ?? 5,
        regionHint: g.regionHint ?? '',
        notes: g.notes ?? '',
        isActive: g.isActive,
      },
    });
  }

  for (const g of INITIAL_CUSTOMER_GROUPS) {
    await tx.customerGroup.upsert({
      where: { companyId_code: { companyId: cid, code: g.code } },
      update: {},
      create: {
        id: sid(cid, g.id),
        companyId: cid,
        code: g.code,
        name: g.name,
        defaultCreditLimit: g.defaultCreditLimit ?? 0,
        defaultDiscountRate: g.defaultDiscountRate ?? 0,
        notes: g.notes ?? '',
        isActive: g.isActive,
      },
    });
  }

  for (const g of INITIAL_ACCOUNT_GROUPS) {
    await tx.accountGroup.upsert({
      where: { companyId_code: { companyId: cid, code: g.code } },
      update: {},
      create: {
        id: sid(cid, g.id),
        companyId: cid,
        code: g.code,
        name: g.name,
        category: g.category,
        nature: g.nature,
        parentChartAccountId: g.parentChartAccountId ? sid(cid, g.parentChartAccountId) : null,
        notes: g.notes ?? '',
        isActive: g.isActive,
      },
    });
  }

  const seedCoaList: ChartAccount[] = [
    ...INITIAL_CHART_OF_ACCOUNTS,
    { id: 'coa-110401', code: '110401', name: 'المخزون المملوك للوكالة', parentId: 'coa-11', groupId: 'ag-1', category: 'أصول', nature: 'مدين', isGroup: false, isSystem: true, openingBalance: 0 },
    { id: 'coa-110501', code: '110501', name: 'سلف المزارعين النقدية والعينية', parentId: 'coa-11', groupId: 'ag-2', category: 'أصول', nature: 'مدين', isGroup: false, isSystem: true, openingBalance: 0 },
    { id: 'coa-4103', code: '4103', name: 'إيرادات مبيعات المخزون المملوك', parentId: 'coa-4', groupId: 'ag-4', category: 'إيرادات', nature: 'دائن', isGroup: false, isSystem: true, openingBalance: 0 },
    { id: 'coa-5103', code: '5103', name: 'تكلفة البضاعة المباعة - المخزون المملوك', parentId: 'coa-5', groupId: 'ag-5', category: 'مصروفات', nature: 'مدين', isGroup: false, isSystem: true, openingBalance: 0 },
  ];
  for (const a of seedCoaList) {
    await tx.chartAccount.upsert({
      where: { companyId_code: { companyId: cid, code: a.code } },
      update: {},
      create: {
        id: sid(cid, a.id),
        companyId: cid,
        code: a.code,
        name: a.name,
        parentId: a.parentId ? sid(cid, a.parentId) : null,
        groupId: a.groupId ? sid(cid, a.groupId) : null,
        category: a.category,
        nature: a.nature,
        isGroup: a.isGroup,
        isSystem: Boolean(a.isSystem),
        openingBalance: a.openingBalance,
        linkedEntity: a.linkedEntity ?? null,
      },
    });
  }

  for (const cb of INITIAL_CASHBOXES) {
    await tx.cashbox.upsert({
      where: { id: sid(cid, cb.id) },
      update: {},
      create: {
        id: sid(cid, cb.id),
        companyId: cid,
        branchId: firstBranchId,
        name: cb.name,
        currencyCode: cb.currencyCode,
        openingBalance: cb.openingBalance,
        chartAccountId: cb.id === 'cb-2' ? sid(cid, 'coa-110102') : sid(cid, 'coa-110101'),
        isActive: true,
      },
    });
  }

  for (const cur of INITIAL_CURRENCIES) {
    await tx.currency.upsert({
      where: { companyId_code: { companyId: cid, code: cur.code } },
      update: {},
      create: {
        id: sid(cid, cur.id),
        companyId: cid,
        code: cur.code,
        name: cur.name,
        symbol: cur.symbol,
        fractionName: cur.fractionName,
        exchangeRate: cur.exchangeRate,
        isDefault: cur.isDefault,
        isActive: cur.isActive,
      },
    });
  }

  for (const item of INITIAL_PRODUCE_ITEMS) {
    await tx.produceItem.upsert({
      where: { companyId_code: { companyId: cid, code: item.code } },
      update: {},
      create: {
        id: sid(cid, item.id),
        companyId: cid,
        code: item.code,
        name: item.name,
        category: item.category,
        defaultUnit: item.defaultUnit,
        defaultPrice: item.defaultPrice,
        subjectToFees: Boolean(item.subjectToFees),
        notes: item.notes ?? '',
        isActive: item.isActive,
      },
    });
  }

  for (const unit of INITIAL_MEASURE_UNITS) {
    await tx.measureUnit.upsert({
      where: { companyId_code: { companyId: cid, code: unit.code } },
      update: {},
      create: {
        id: sid(cid, unit.id),
        companyId: cid,
        code: unit.code,
        name: unit.name,
        symbol: unit.symbol,
        approxWeightKg: unit.approxWeightKg,
        notes: unit.notes ?? '',
      },
    });
  }

  for (const brk of INITIAL_BROKERS) {
    await tx.brokerEmployee.upsert({
      where: { companyId_code: { companyId: cid, code: brk.code } },
      update: {},
      create: {
        id: sid(cid, brk.id),
        companyId: cid,
        code: brk.code,
        name: brk.name,
        role: brk.role,
        phone: brk.phone,
        commissionShare: brk.commissionShare,
        openingBalance: brk.openingBalance,
      },
    });
  }

  for (const sup of INITIAL_SUPPLIERS) {
    await tx.farmerSupplier.upsert({
      where: { companyId_code: { companyId: cid, code: sup.code } },
      update: {},
      create: {
        id: sid(cid, sup.id),
        companyId: cid,
        branchId: firstBranchId,
        groupId: sup.groupId ? sid(cid, sup.groupId) : null,
        code: sup.code,
        externalRef: sup.externalRef,
        name: sup.name,
        phone: sup.phone,
        region: sup.region,
        openingBalance: sup.openingBalance,
        isCustomer: Boolean(sup.isCustomer),
        subjectToFees: Boolean(sup.subjectToFees),
        feeAmount: sup.feeAmount ?? null,
      },
    });
  }

  for (const cus of INITIAL_CUSTOMERS) {
    await tx.creditCustomer.upsert({
      where: { companyId_code: { companyId: cid, code: cus.code } },
      update: {},
      create: {
        id: sid(cid, cus.id),
        companyId: cid,
        branchId: firstBranchId,
        groupId: cus.groupId ? sid(cid, cus.groupId) : null,
        code: cus.code,
        name: cus.name,
        phone: cus.phone,
        creditLimit: cus.creditLimit ?? 0,
        openingBalance: cus.openingBalance,
        subjectToFees: Boolean(cus.subjectToFees),
        feeAmount: cus.feeAmount ?? null,
      },
    });
  }

  for (const v of INITIAL_VOUCHERS) {
    await tx.voucher.upsert({
      where: { id: sid(cid, v.id) },
      update: {},
      create: {
        id: sid(cid, v.id),
        companyId: cid,
        branchId: firstBranchId,
        voucherNo: v.voucherNo,
        type: v.type,
        partyKind: v.partyKind ?? (v.type === 'receipt' ? 'customer' : 'supplier'),
        date: v.date,
        partyId: sid(cid, v.partyId),
        partyName: v.partyName,
        amount: v.amount,
        currencyCode: v.currencyCode ?? 'YER',
        exchangeRate: v.exchangeRate ?? 1,
        cashboxId: sid(cid, v.cashboxId),
        notes: v.notes ?? '',
        refInvoiceNo: v.refInvoiceNo ?? null,
        status: v.status ?? 'posted',
        isPosted: true,
      },
    });
  }

  for (const inv of INITIAL_INVOICES) {
    await tx.consignmentInvoice.upsert({
      where: { id: sid(cid, inv.id) },
      update: {},
      create: {
        id: sid(cid, inv.id),
        companyId: cid,
        branchId: firstBranchId,
        centerId: sid(cid, 'ctr-1'),
        fiscalYearId: sid(cid, 'fy-2026'),
        periodId: sid(cid, 'per-2026-06'),
        refNo: inv.refNo,
        entryNo: inv.entryNo,
        date: inv.date,
        center: inv.center,
        saleType: inv.saleType,
        accountNo: inv.accountNo,
        externalRef: inv.externalRef,
        supplierId: sid(cid, inv.supplierId),
        supplierName: inv.supplierName,
        repName: inv.repName,
        defaultItem: inv.defaultItem,
        unit: inv.unit,
        isPending: inv.isPending,
        isPosted: inv.isPosted,
        lockItem: inv.lockItem,
        commissionRate: inv.commissionRate,
        applyCommission: inv.applyCommission,
        manualCommission: inv.manualCommission,
        expenseBags: inv.expenses.bags,
        expenseLabor: inv.expenses.labor,
        expenseGate: inv.expenses.gate,
        expenseCashAdvance: inv.expenses.cashAdvance,
        expenseGuard: inv.expenses.guard,
        discounts: inv.discounts,
        paid: inv.paid,
        driver: inv.driver,
        notes: inv.notes,
        cashboxId: sid(cid, inv.cashboxId),
        currencyCode: inv.currencyCode ?? 'YER',
        exchangeRate: inv.exchangeRate ?? 1,
        lifecycleStatus: inv.isPosted ? 'posted' : 'draft',
        inventoryMode: 'consignment',
        cashSales: {
          create: inv.cashSales.map((c, idx) => ({
            id: sid(cid, c.id),
            companyId: cid,
            item: c.item,
            repName: c.repName,
            qty: c.qty,
            price: c.price,
            currencyCode: c.currencyCode ?? 'YER',
            exchangeRate: c.exchangeRate ?? 1,
            date: c.date,
            lineOrder: c.order ?? idx,
          })),
        },
        creditSales: {
          create: inv.creditSales.map((c, idx) => ({
            id: sid(cid, c.id),
            companyId: cid,
            item: c.item,
            customerId: sid(cid, c.customerId),
            customerName: c.customerName,
            qty: c.qty,
            price: c.price,
            fees: c.fees,
            currencyCode: c.currencyCode ?? 'YER',
            exchangeRate: c.exchangeRate ?? 1,
            date: c.date,
            lineOrder: c.order ?? idx,
          })),
        },
      },
    });
  }

  for (const je of INITIAL_JOURNAL_ENTRIES) {
    await tx.journalEntry.upsert({
      where: { id: sid(cid, je.id) },
      update: {},
      create: {
        id: sid(cid, je.id),
        companyId: cid,
        branchId: firstBranchId,
        entryNo: je.entryNo,
        date: je.date,
        type: je.type,
        currencyCode: je.currencyCode,
        exchangeRate: je.exchangeRate,
        reference: je.reference,
        description: je.description,
        isPosted: je.isPosted,
        lifecycleStatus: je.isPosted ? 'posted' : 'draft',
        sourceType: 'manual',
        lines: {
          create: je.lines.map((l) => ({
            id: sid(cid, l.id),
            companyId: cid,
            accountId: sid(cid, l.accountId),
            accountCode: l.accountCode,
            accountName: l.accountName,
            partyKind: l.partyKind ?? 'none',
            partyId: l.partyId ? sid(cid, l.partyId) : null,
            partyName: l.partyName ?? null,
            currencyCode: l.currencyCode ?? 'YER',
            exchangeRate: l.exchangeRate ?? 1,
            debit: l.debit,
            credit: l.credit,
            description: l.description,
          })),
        },
      },
    });
  }

  for (const cbs of INITIAL_CASHBOX_SESSIONS) {
    await tx.cashboxSession.upsert({
      where: { id: sid(cid, cbs.id) },
      update: {},
      create: {
        id: sid(cid, cbs.id),
        companyId: cid,
        branchId: firstBranchId,
        sessionNo: cbs.sessionNo,
        cashboxId: sid(cid, cbs.cashboxId),
        cashboxName: cbs.cashboxName,
        date: cbs.date,
        openedAt: cbs.openedAt,
        openedBy: cbs.openedBy,
        openingBalance: cbs.openingBalance,
        expectedIn: cbs.expectedIn,
        expectedOut: cbs.expectedOut,
        expectedBalance: cbs.expectedBalance,
        countedBalance: cbs.countedBalance,
        variance: cbs.variance,
        status: cbs.status,
        notes: cbs.notes,
      },
    });
  }

  for (const pt of INITIAL_POSTING_TEMPLATES) {
    await tx.postingTemplate.upsert({
      where: { companyId_code: { companyId: cid, code: pt.code } },
      update: {},
      create: {
        id: sid(cid, pt.id),
        companyId: cid,
        code: pt.code,
        name: pt.name,
        eventType: pt.eventType,
        debitAccountId: sid(cid, pt.debitAccountId),
        creditAccountId: sid(cid, pt.creditAccountId),
        notes: pt.notes,
        isActive: pt.isActive,
      },
    });
  }

  await tx.inventoryWarehouse.upsert({
    where: { companyId_code: { companyId: cid, code: 'WH-01' } },
    update: {},
    create: {
      id: sid(cid, 'wh-main'),
      companyId: cid,
      branchId: firstBranchId,
      code: 'WH-01',
      name: 'المستودع الرئيسي',
      allowNegativeStock: false,
      isActive: true,
    },
  });
}
