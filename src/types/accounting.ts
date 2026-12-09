export interface CashSaleLine {
  id: string;
  item: string;
  repName: string;
  qty: number;
  price: number;
  currencyCode?: string;
  exchangeRate?: number;
  date: string;
  order?: number;
}

export interface CreditSaleLine {
  id: string;
  item: string;
  customerId: string;
  customerName: string;
  qty: number;
  price: number;
  fees: number;
  currencyCode?: string;
  exchangeRate?: number;
  date: string;
  order?: number;
}

export interface InvoiceExpenses {
  bags: number;       // اكياس
  labor: number;      // عامل
  gate: number;       // بوابة
  cashAdvance: number;// نقد
  guard: number;      // حراسة
}

export type InvoiceExpenseKey = keyof InvoiceExpenses;
export type InvoiceExpenseCalcMode = 'manual' | 'percent_of_invoice' | 'per_unit' | 'tiered';

export interface InvoiceExpenseTier {
  id: string;
  minVal: number;
  maxVal: number | null;
  amount: number;
}

export interface InvoiceExpenseConfig {
  key: InvoiceExpenseKey;
  defaultLabel: string;
  name: string;
  calcMode: InvoiceExpenseCalcMode;
  value: number; // Percentage or fixed amount per unit depending on calcMode
  tierBasis?: 'qty' | 'grossTotal';
  tiers?: InvoiceExpenseTier[];
}

export type InvoiceLifecycleStatus =
  | 'draft'
  | 'pending'
  | 'review'
  | 'approved'
  | 'posted'
  | 'partial_settled'
  | 'settled'
  | 'cancelled'
  | 'reversed';

export type InventoryMode = 'consignment' | 'owned';

export interface ConsignmentInvoice {
  id: string;
  refNo: number;          // رقم المرجع
  entryNo: number;        // رقم القيد
  date: string;           // التاريخ (YYYY-MM-DD)
  center: string;         // المركز (الوكالة)
  saleType: 'اجل' | 'نقد' | 'مختلط'; // النوع
  accountNo: string;      // الرقم (122695)
  externalRef: string;    // الرقم الإضافي (185903550)
  supplierId: string;     // معرف المورد
  supplierName: string;   // المورد (بشير الطيري)
  repName: string;        // المندوب (محمد عباد)
  defaultItem: string;    // الصنف (بطاط)
  unit: string;           // الوحدة (سلة)
  isPending: boolean;     // معلقة
  isPosted: boolean;      // مرحلة
  lockItem: boolean;      // تثبيت الصنف
  commissionRate: number; // نسبة العمولة %
  applyCommission: boolean; // هل العمولة معتمدة في الصافي أم معاينة فقط
  manualCommission?: number | null;
  expenses: InvoiceExpenses;
  discounts: number;      // الخصميات
  paid: number;           // مسلم
  driver: string;         // السائق
  notes: string;          // ملاحظات
  cashboxId: string;      // الصندوق
  currencyCode?: string;  // العملة (الافتراضية YER - ريال يمني)
  exchangeRate?: number;  // سعر الصرف مقابل الريال اليمني
  cashSales: CashSaleLine[];
  creditSales: CreditSaleLine[];
  // ERP Enterprise Extensions (optional for full backward compatibility)
  companyId?: string;
  branchId?: string;
  centerId?: string;
  fiscalYearId?: string;
  periodId?: string;
  lifecycleStatus?: InvoiceLifecycleStatus;
  inventoryMode?: InventoryMode;
  settledAmount?: number;
  reviewedBy?: string;
  reviewedAt?: string;
  approvedBy?: string;
  approvedAt?: string;
  postedBy?: string;
  postedAt?: string;
  reversedBy?: string;
  reversedAt?: string;
  reversalReason?: string;
  reversalJournalEntryId?: string;
  postedJournalEntryId?: string;
  sourceRefKey?: string;
  createdBy?: string;
  updatedBy?: string;
  createdAt?: string;
  updatedAt?: string;
  version?: number;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
}

export interface SupplierGroup {
  id: string;
  code: string;
  name: string;
  defaultCommissionRate: number;
  regionHint: string;
  notes: string;
  isActive: boolean;
  isDeleted?: boolean;
}

export interface CustomerGroup {
  id: string;
  code: string;
  name: string;
  defaultCreditLimit: number;
  defaultDiscountRate: number;
  notes: string;
  isActive: boolean;
  isDeleted?: boolean;
}

export interface AccountGroup {
  id: string;
  code: string;
  name: string;
  category: AccountCategory;
  nature: AccountNature;
  parentChartAccountId?: string;
  notes: string;
  isActive: boolean;
  isDeleted?: boolean;
}

export interface FarmerSupplier {
  id: string;
  code: string;
  externalRef: string;
  name: string;
  phone: string;
  region: string;
  groupId?: string;
  openingBalance: number; // دائن للمزارع (مستحق له)
  isCustomer?: boolean;   // مورد عميل (يظهر ضمن قائمة العملاء في فواتير البيع)
  subjectToFees?: boolean;
  feeAmount?: number | null;
  commissionRate?: number | null; // #18 نسبة العمولة الخاصة بالمورد
  enableSms?: boolean;            // #19 تفعيل رسائل SMS
  enableWhatsApp?: boolean;       // #20 تفعيل واتس اب
  companyId?: string;
  branchId?: string;
  isDeleted?: boolean;
}

export interface CreditCustomer {
  id: string;
  code: string;
  name: string;
  phone: string;
  groupId?: string;
  creditLimit?: number;
  openingBalance: number; // مدين على العميل (مستحق عليه للوكالة)
  subjectToFees?: boolean;
  feeAmount?: number | null;
  enableSms?: boolean;            // #19 تفعيل رسائل SMS
  enableWhatsApp?: boolean;       // #20 تفعيل واتس اب
  linkedSupplierId?: string;
  companyId?: string;
  branchId?: string;
  isDeleted?: boolean;
}

export interface Voucher {
  id: string;
  voucherNo: number;
  batchId?: string; // معرف السند المتعدد لربط عدة أطراف برقم سند واحد
  type: 'receipt' | 'payment'; // receipt: سند قبض | payment: سند صرف
  partyKind?: 'customer' | 'supplier' | 'broker';
  date: string;
  partyId: string;
  partyName: string;
  amount: number;
  currencyCode?: string;
  exchangeRate?: number;
  cashboxId: string;
  notes: string;
  refInvoiceNo?: number;
  settlementId?: string;
  status?: 'draft' | 'approved' | 'posted' | 'reversed' | 'cancelled';
  isPosted?: boolean;
  companyId?: string;
  branchId?: string;
  centerId?: string;
  periodId?: string;
  createdBy?: string;
  approvedBy?: string;
  postedBy?: string;
  isDeleted?: boolean;
}

export interface Cashbox {
  id: string;
  name: string;
  currencyCode?: string;
  openingBalance: number;
  companyId?: string;
  branchId?: string;
  chartAccountId?: string;
  isActive?: boolean;
}

export interface Currency {
  id: string;
  code: string;         // YER, SAR, USD
  name: string;         // ريال يمني
  symbol: string;       // ر.ي
  fractionName: string; // فلس
  exchangeRate: number; // مقابل العملة الافتراضية (ريال يمني = 1)
  isDefault: boolean;
  isActive: boolean;
}

export interface ExchangeRateHistoryRecord {
  id: string;
  currencyId: string;
  currencyCode: string;
  previousRate: number;
  newRate: number;
  changedAt: string;
  changedBy: string;
  reason: string;
}

export interface PriceBreakdownRow {
  item: string;
  qty: number;
  price: number;
  amount: number;
}

export interface InvoiceComputedTotals {
  cashQty: number;
  cashAmount: number;
  creditQty: number;
  creditFees: number;
  creditAmount: number;
  totalQty: number;
  grossTotal: number;       // الإجمالي
  suggestedCommission: number; // العمولة المحسوبة من النسبة
  appliedCommission: number;   // العمولة المطبقة فعلياً
  totalExpenses: number;    // مجموع (اكياس + عامل + بوابة + نقد + حراسة)
  totalDeductions?: number; // إجمالي الخصميات (العمولة + المصروفات الخمسة)
  netPayable: number;       // الصافي
  remainingBalance: number; // الباقي
  breakdown: PriceBreakdownRow[];
}

export interface BrokerEmployee {
  id: string;
  code: string;
  name: string;
  role: 'دلال / مندوب' | 'محاسب' | 'أمين صندوق' | 'مشرف بوابة';
  phone: string;
  commissionShare: number;
  openingBalance: number;
  enableSms?: boolean;            // #19 تفعيل رسائل SMS
  enableWhatsApp?: boolean;       // #20 تفعيل واتس اب
  companyId?: string;
  branchId?: string;
  isDeleted?: boolean;
}

export type AccountNature = 'مدين' | 'دائن';
export type AccountCategory = 'أصول' | 'التزامات' | 'حقوق ملكية' | 'إيرادات' | 'مصروفات';

export interface ChartAccount {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  groupId?: string;
  category: AccountCategory;
  nature: AccountNature;
  isGroup: boolean;
  isSystem?: boolean;
  openingBalance: number;
  currencyCode?: string;
  linkedEntity?: 'cashboxes' | 'customers' | 'suppliers' | 'brokers' | 'commission' | 'fees';
}

export type ProduceItemCategory =
  | 'خضروات'
  | 'فواكه'
  | 'ورقيات'
  | 'حبوب وبقوليات'
  | 'مواد تغليف'
  | 'مستلزمات زراعية'
  | 'منتجات أخرى';

export interface ProductUnitConversion {
  id: string;
  companyId: string;
  itemId: string;
  unitId?: string;
  unitName: string;
  conversionFactor: number;
  barcode: string;
  defaultPurchasePrice?: number | null;
  defaultSalePrice?: number | null;
  isDefaultPurchase: boolean;
  isDefaultSale: boolean;
  isActive: boolean;
}

export interface ProduceItem {
  id: string;
  code: string;
  name: string;
  nameEn?: string;
  description?: string;
  barcode?: string;
  category: ProduceItemCategory;
  defaultUnit: string;
  defaultPrice: number;
  subjectToFees?: boolean;
  ownedStockQty?: number;
  ownedAvgCost?: number;
  minStockQty?: number;
  reorderPoint?: number;
  maxStockQty?: number;
  valuationPolicy?: 'FIFO' | 'MWAC';
  trackBatches?: boolean;
  trackExpiry?: boolean;
  sellByWeight?: boolean;
  allowFractional?: boolean;
  unitConversions?: ProductUnitConversion[];
  notes: string;
  isActive: boolean;
  isDeleted?: boolean;
}

export interface MeasureUnit {
  id: string;
  code: string;
  name: string;
  symbol: string;
  approxWeightKg: number;
  notes: string;
  isDeleted?: boolean;
}

export type JournalEntryType = 'قيد يومية' | 'قيد تسوية' | 'قيد افتتاحي' | 'قيد إقفال' | 'قيد عكسي';

export interface JournalEntryLine {
  id: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  partyKind?: 'none' | 'supplier' | 'customer' | 'broker';
  partyId?: string;
  partyName?: string;
  currencyCode?: string;
  exchangeRate?: number;
  debit: number;
  credit: number;
  description: string;
}

export type JournalLifecycleStatus = 'draft' | 'review' | 'approved' | 'posted' | 'reversed';

export interface JournalEntry {
  id: string;
  entryNo: number;
  date: string;
  type: JournalEntryType;
  currencyCode: string;
  exchangeRate: number;
  reference: string;
  description: string;
  isPosted: boolean;
  lifecycleStatus?: JournalLifecycleStatus;
  lines: JournalEntryLine[];
  sourceType?:
    | 'manual'
    | 'invoice'
    | 'voucher'
    | 'settlement'
    | 'cashbox_session'
    | 'cashbox_transfer'
    | 'fx_revaluation'
    | 'inventory'
    | 'advance'
    | 'reversal';
  sourceId?: string;
  sourceRefKey?: string;
  isReversed?: boolean;
  reversalOfEntryId?: string;
  reversalEntryId?: string;
  companyId?: string;
  branchId?: string;
  centerId?: string;
  periodId?: string;
  createdBy?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  approvedBy?: string;
  approvedAt?: string;
  postedBy?: string;
  postedAt?: string;
  version?: number;
  isDeleted?: boolean;
}

// --- New ERP Entities ---

export interface Company {
  id: string;
  code: string;
  name: string;
  legalName: string;
  taxNumber: string;
  phone: string;
  address: string;
  baseCurrencyCode: string;
  operatingMode: 'consignment_only' | 'hybrid_inventory';
  isActive: boolean;
}

export interface Branch {
  id: string;
  companyId: string;
  code: string;
  name: string;
  city: string;
  phone: string;
  isActive: boolean;
}

export interface MarketingCenter {
  id: string;
  companyId: string;
  branchId: string;
  code: string;
  name: string;
  commissionRateDefault: number;
  isActive: boolean;
}

export interface FiscalYear {
  id: string;
  companyId: string;
  code: string;
  name: string;
  startDate: string;
  endDate: string;
  status: 'open' | 'closed';
  isCurrent: boolean;
}

export interface AccountingPeriod {
  id: string;
  companyId: string;
  fiscalYearId: string;
  code: string;
  name: string;
  monthIndex: number;
  startDate: string;
  endDate: string;
  status: 'open' | 'locked' | 'closed';
}

export type RoleCode =
  | 'super_admin'
  | 'agency_manager'
  | 'company_manager'
  | 'branch_manager'
  | 'senior_accountant'
  | 'accountant'
  | 'financial_reviewer'
  | 'purchase_manager'
  | 'purchase_officer'
  | 'sales_manager'
  | 'sales_officer'
  | 'warehouse_keeper'
  | 'inventory_controller'
  | 'cashier'
  | 'sales_entry'
  | 'auditor';

export type PermissionKey =
  | 'dashboard.view'
  | 'invoice.view'
  | 'invoice.create'
  | 'invoice.edit'
  | 'invoice.review'
  | 'invoice.approve'
  | 'invoice.post'
  | 'invoice.reverse'
  | 'invoice.delete'
  | 'settlement.view'
  | 'settlement.create'
  | 'settlement.review'
  | 'settlement.approve'
  | 'settlement.post'
  | 'settlement.reverse'
  | 'voucher.view'
  | 'voucher.create'
  | 'voucher.post'
  | 'voucher.reverse'
  | 'voucher.delete'
  | 'cashbox.manage_sessions'
  | 'cashbox.transfer'
  | 'journal.view'
  | 'journal.create'
  | 'journal.review'
  | 'journal.approve'
  | 'journal.post'
  | 'journal.reverse'
  | 'coa.manage'
  | 'parties.manage'
  | 'masterdata.manage'
  | 'inventory.view'
  | 'inventory.manage'
  | 'inventory.create'
  | 'inventory.adjust'
  | 'inventory.transfer'
  | 'inventory.post'
  | 'inventory.valuation.view'
  | 'purchases.view'
  | 'purchases.create'
  | 'purchases.approve'
  | 'purchases.post'
  | 'purchases.return'
  | 'sales.view'
  | 'sales.create'
  | 'sales.discount.approve'
  | 'sales.post'
  | 'sales.return'
  | 'reports.view'
  | 'reports.profit.view'
  | 'reports.financial_statements'
  | 'org.manage'
  | 'users.manage'
  | 'audit.view'
  | 'recycle.manage'
  | 'backup.manage'
  | 'sync.manage'
  | 'settings.manage'
  | 'override.overpay'
  | 'override.negative_cashbox'
  | 'override.negative_stock'
  | 'override.closed_period'
  | 'hard_delete';

export interface RoleDefinition {
  id: string;
  code: RoleCode;
  nameAr: string;
  description: string;
  permissions: PermissionKey[];
  isSystem: boolean;
}

export interface ErpUserProfile {
  uid: string;
  code: string;
  displayName: string;
  email: string;
  phone: string;
  roleCode: RoleCode;
  companyId: string;
  branchId: string;
  centerId: string;
  isActive: boolean;
  maxDiscountPercent?: number;
  maxApprovalAmount?: number | null;
  allowNegativeStockOverride?: boolean;
  allowedWarehouseIds?: string[];
  shortcutOverrides?: Record<string, string>;
  lastLoginAt?: string;
}

export interface SettlementAllocation {
  invoiceId: string;
  refNo: number;
  date: string;
  invoiceNet: number;
  previouslySettled: number;
  remainingBefore: number;
  allocateAmount: number;
}

export interface FarmerSettlement {
  id: string;
  settlementNo: number;
  supplierId: string;
  supplierName: string;
  date: string;
  currencyCode: string;
  exchangeRate: number;
  allocations: SettlementAllocation[];
  totalAllocated: number;
  paidAmount: number;
  cashboxId: string;
  paymentMethod: 'cash' | 'transfer' | 'offset';
  status: 'draft' | 'review' | 'approved' | 'posted' | 'reversed';
  voucherId?: string;
  journalEntryId?: string;
  overpayOverrideReason?: string;
  overpayApprovedBy?: string;
  notes: string;
  companyId?: string;
  branchId?: string;
  centerId?: string;
  createdBy?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  approvedBy?: string;
  approvedAt?: string;
  postedBy?: string;
  postedAt?: string;
  reversedBy?: string;
  version?: number;
  isDeleted?: boolean;
}

export interface CashboxSession {
  id: string;
  sessionNo: number;
  cashboxId: string;
  cashboxName: string;
  date: string;
  openedAt: string;
  closedAt?: string;
  openedBy: string;
  closedBy?: string;
  openingBalance: number;
  expectedIn: number;
  expectedOut: number;
  expectedBalance: number;
  countedBalance: number | null;
  variance: number;
  status: 'open' | 'closed' | 'approved';
  varianceJournalEntryId?: string;
  notes: string;
  companyId?: string;
  branchId?: string;
}

export interface CashboxTransfer {
  id: string;
  transferNo: number;
  date: string;
  fromCashboxId: string;
  fromCashboxName: string;
  toCashboxId: string;
  toCashboxName: string;
  amount: number;
  currencyCode: string;
  exchangeRate: number;
  baseAmount: number;
  status: 'draft' | 'posted' | 'reversed';
  journalEntryId?: string;
  notes: string;
  companyId?: string;
  branchId?: string;
  createdBy?: string;
  postedBy?: string;
}

export interface PostingTemplate {
  id: string;
  code: string;
  name: string;
  eventType:
    | 'invoice_cash_sale'
    | 'invoice_credit_sale'
    | 'invoice_commission'
    | 'invoice_expenses'
    | 'invoice_supplier_net'
    | 'voucher_receipt'
    | 'voucher_payment'
    | 'settlement_payment'
    | 'cashbox_variance'
    | 'fx_difference';
  debitAccountId: string;
  creditAccountId: string;
  notes: string;
  isActive: boolean;
}

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole: RoleCode | string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  beforeSnapshot?: Record<string, unknown>;
  afterSnapshot?: Record<string, unknown>;
  companyId?: string;
  createdAt: string;
}

export interface RecordVersionSnapshot {
  id: string;
  entityType: string;
  entityId: string;
  version: number;
  summary: string;
  snapshot: Record<string, unknown>;
  createdAt: string;
  createdBy: string;
}

export interface RecycleBinItem {
  id: string;
  entityType: 'invoice' | 'supplier' | 'customer' | 'broker' | 'voucher' | 'journalEntry' | 'settlement' | 'item' | 'unit';
  entityId: string;
  displayName: string;
  deletedAt: string;
  deletedBy: string;
  reason: string;
  snapshot: Record<string, unknown>;
}

export interface BackupSnapshot {
  id: string;
  name: string;
  createdAt: string;
  createdBy: string;
  sizeBytes: number;
  checksum: string;
  counts: {
    invoices: number;
    suppliers: number;
    customers: number;
    vouchers: number;
    journalEntries: number;
    settlements: number;
  };
}

export interface SystemSettings {
  agencyName: string;
  agencySubtitle: string;
  agencyPhone: string;
  agencyAddress: string;
  defaultCommissionRate: number;
  commissionRounding: 'round' | 'floor' | 'ceil' | 'none';
  decimalPlaces: number;
  defaultPrintMode: 'invoice-photo' | 'detailed' | 'sheet-all';
  autoPostVouchers: boolean;
  enforceClosedPeriod: boolean;
  enforceCashboxBalance: boolean;
  enforceMakerChecker: boolean;
  allowOfflineDrafts: boolean;
  operatingMode: 'consignment_only' | 'hybrid_inventory';
  autoBackupIntervalHours: number;
  invoicePrefix: string;
  voucherPrefix: string;
  settlementPrefix: string;
  useFeesInSalesInvoice?: boolean;
  allowEditFeesInInvoice?: boolean;        // #24 السماح بتعديل الرسوم في شاشة الفاتورة
  defaultFeeAmount?: number;
  feeCalculationMode?: 'per_line' | 'per_unit';
  showDateColumnInSalesGrid?: boolean;
  postInvoiceWithdrawalsAsTotal?: boolean; // #8 ترحيل مسحوبات الفاتورة مبلغ اجمالي
  showCollectorsInCashboxList?: boolean;   // #11 اظهار المتحصلين ضمن قائمة الصناديق النقدية
  mainCashboxAccountId?: string | null;    // #15 حساب الصندوق الرئيسي
  cashShortageAccountId?: string | null;   // #15 حساب عجز النقدية
  cashSurplusAccountId?: string | null;    // #15 حساب فائض النقدية
  invoiceExpenseConfigs?: InvoiceExpenseConfig[]; // #10 إعدادات مصروفات الفاتورة الخمسة
  autoBackupEnabled?: boolean;             // #25 تفعيل النسخ الاحتياطي الآلي المجدول
  autoBackupTime?: string;                 // #25 وقت تنفيذ النسخ المجدول (HH:mm)
  autoBackupRetentionCount?: number;       // #25 عدد النسخ الآلية المحتفظ بها
  lastAutoBackupAt?: string | null;        // #25 وقت آخر نسخة آلية
  enterKeyNavigation?: boolean;            // #2 استخدام زر Enter للانتقال بين أدوات التحكم
  autoPostOperations?: boolean;            // #3 الترحيل التلقائي للقيود المحاسبية للعمليات
  allowDuplicateVendorInvoice?: boolean;
  allowOverReceiptPercent?: number;
  defaultValuationPolicy?: 'FIFO' | 'MWAC';
  allowNegativeCommercialStock?: boolean;
  creditLimitAction?: 'block' | 'warn';
  themeId?: 'oceanic-trust' | 'sage-harvest' | 'warm-paper' | 'nordic-slate' | 'indigo-dusk';
  colorMode?: 'light' | 'dark' | 'system';
  eyeComfortFilter?: boolean;
}

export interface SyncQueueItem {
  id: string;
  idempotencyKey: string;
  actionType: 'upsert' | 'soft_delete';
  entityType: string;
  entityId: string;
  summary: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'syncing' | 'synced' | 'conflict' | 'failed';
  createdAt: string;
  lastError?: string;
  retryCount?: number;
  nextRetryAt?: string;
  expectedVersion?: number;
  serverVersion?: number;
  conflictReason?: string;
  resolvedByStrategy?: 'keep_server' | 'rebase_local' | 'discard';
}

export interface SyncSessionLogEntry {
  id: string;
  timestamp: string;
  direction: 'push' | 'pull' | 'inspect' | 'queue_retry' | 'conflict_resolved';
  scope: string;
  durationMs: number;
  outcome: 'success' | 'error' | 'partial' | 'conflict';
  details: string;
}

export interface SyncAuditLogRecord {
  id: string;
  companyId: string;
  operationId: string;
  entityType: string;
  entityId: string;
  actionType: string;
  status: 'synced' | 'conflict' | 'failed' | 'resolved';
  expectedVersion?: number | null;
  serverVersion?: number | null;
  details: string;
  actorUid: string;
  createdAt: string;
}

export interface InventoryWarehouse {
  id: string;
  companyId: string;
  branchId: string;
  code: string;
  name: string;
  managerName?: string;
  address?: string;
  warehouseType?: 'main' | 'branch' | 'cold' | 'consignment' | 'virtual';
  allowReceipt?: boolean;
  allowIssue?: boolean;
  allowTransfer?: boolean;
  allowNegativeStock: boolean;
  isActive: boolean;
}

export type WarehouseZoneType =
  | 'receiving'
  | 'sorting'
  | 'storage'
  | 'picking'
  | 'returns'
  | 'damaged'
  | 'virtual';

export interface WarehouseLocation {
  id: string;
  companyId: string;
  warehouseId: string;
  code: string;
  name: string;
  zoneType: WarehouseZoneType;
  isActive: boolean;
}

export type Warehouse = InventoryWarehouse;

export interface OwnedInventoryBalance {
  id: string;
  companyId: string;
  warehouseId: string;
  itemId: string;
  inventoryScope?: 'OWNED' | 'CONSIGNMENT';
  qtyOnHand: number;
  reservedQty?: number;
  qcPendingQty?: number;
  damagedQty?: number;
  nonSellableQty?: number;
  availableQty?: number;
  avgCost: number;
  totalCostValue: number;
  fifoValue?: number;
  updatedAt?: string;
}

export interface OwnedInventoryCostLayer {
  id: string;
  companyId: string;
  warehouseId: string;
  locationId?: string;
  itemId: string;
  receiptMovementId: string;
  purchaseInvoiceId?: string;
  batchNo?: string;
  expiryDate?: string;
  receivedDate: string;
  unitCost: number;
  landedCostAdded?: number;
  originalQty: number;
  remainingQty: number;
  createdAt?: string;
}

export interface OwnedInventoryMovement {
  id: string;
  companyId: string;
  branchId: string;
  warehouseId: string;
  locationId?: string;
  itemId: string;
  inventoryScope?: 'OWNED' | 'CONSIGNMENT';
  ownershipType?: 'AGENCY_OWNED' | 'FARMER_CONSIGNMENT';
  movementType:
    | 'PURCHASE_IN'
    | 'OWNED_SALE_OUT'
    | 'SALE_RETURN'
    | 'PURCHASE_RETURN'
    | 'TRANSFER_IN'
    | 'TRANSFER_OUT'
    | 'ADJUSTMENT'
    | 'STOCKTAKE_ADJUSTMENT'
    | 'DAMAGED'
    | 'LOSS'
    | 'INTERNAL_USE'
    | 'OWNERSHIP_IN'
    | 'OWNERSHIP_OUT';
  direction: 'IN' | 'OUT';
  qty: number;
  unitName?: string;
  originalQty?: number;
  conversionFactor?: number;
  unitCost: number;
  totalCost: number;
  fifoCostTotal?: number;
  valuationMethod?: 'MWAC' | 'FIFO' | 'MWAC+FIFO';
  balanceQtyAfter: number;
  avgCostAfter: number;
  idempotencyKey: string;
  referenceNo: string;
  sourceDocType?: string;
  sourceDocId?: string;
  batchNo?: string;
  expiryDate?: string;
  journalEntryId?: string;
  notes: string;
  createdBy?: string;
  createdAt: string;
}

export interface ConsignmentStockLot {
  id: string;
  companyId: string;
  branchId: string;
  warehouseId: string;
  supplierId: string;
  itemId: string;
  invoiceId?: string | null;
  inventoryScope?: 'OWNED' | 'CONSIGNMENT';
  lotCode: string;
  receivedDate: string;
  receivedQty: number;
  soldQty: number;
  returnedQty: number;
  damagedQty: number;
  remainingQty: number;
  commissionRate: number;
  grossSalesAmount: number;
  commissionEarned: number;
  farmerNetPayable: number;
  status: 'open' | 'closed' | 'settled';
  createdBy?: string;
  createdAt?: string;
}

export interface ConsignmentStockMovement {
  id: string;
  companyId: string;
  branchId?: string;
  lotId: string;
  warehouseId: string;
  supplierId: string;
  itemId: string;
  invoiceId?: string;
  settlementId?: string;
  inventoryScope?: 'OWNED' | 'CONSIGNMENT';
  movementType:
    | 'CONSIGNMENT_RECEIPT'
    | 'CONSIGNMENT_SALE'
    | 'CONSIGNMENT_RETURN'
    | 'CONSIGNMENT_DAMAGE'
    | 'CONSIGNMENT_SETTLEMENT';
  qty: number;
  salePrice: number;
  grossAmount: number;
  commissionAmount: number;
  farmerNetDelta: number;
  remainingAfter: number;
  idempotencyKey: string;
  notes: string;
  createdBy?: string;
  createdAt: string;
}

export interface FarmerAdvance {
  id: string;
  companyId: string;
  branchId?: string;
  advanceNo: number;
  supplierId: string;
  supplierName: string;
  advanceKind: 'cash' | 'in_kind';
  date: string;
  itemId?: string;
  itemName?: string;
  qty?: number;
  unitCost?: number;
  amount: number;
  currencyCode: string;
  exchangeRate: number;
  cashboxId?: string;
  settledAmount: number;
  status: 'draft' | 'approved' | 'posted' | 'settled' | 'reversed';
  settlementId?: string;
  journalEntryId?: string;
  notes: string;
  createdBy?: string;
  approvedBy?: string;
  postedBy?: string;
  version?: number;
  isDeleted?: boolean;
}

export interface CashFlowLineItem {
  label: string;
  amount: number;
  category: 'operating' | 'investing' | 'financing';
}

export interface CashFlowStatement {
  openingCashBalance: number;
  operatingInflows: number;
  operatingOutflows: number;
  netCashFromOperating: number;
  investingInflows: number;
  investingOutflows: number;
  netCashFromInvesting: number;
  financingInflows: number;
  financingOutflows: number;
  netCashFromFinancing: number;
  netCashChange: number;
  endingCashBalance: number;
  computedClosingCash: number;
  reconciliationDiff: number;
  lines: CashFlowLineItem[];
}

// --- UNIFIED COMMERCIAL PROCUREMENT, SALES, STOCK COUNTS & OWNERSHIP TRANSFERS ---

export type CommercialWorkflowStatus =
  | 'draft'
  | 'submitted'
  | 'review'
  | 'approved'
  | 'posted'
  | 'partial_received'
  | 'received'
  | 'partial_delivered'
  | 'delivered'
  | 'invoiced'
  | 'partial_returned'
  | 'returned'
  | 'rejected'
  | 'cancelled'
  | 'reversed';

export interface InventoryReservationRecord {
  id: string;
  companyId: string;
  branchId: string;
  warehouseId: string;
  locationId?: string;
  itemId: string;
  ownershipType: 'AGENCY_OWNED';
  salesOrderId: string;
  salesOrderLineId?: string;
  qty: number;
  fulfilledQty: number;
  status: 'active' | 'fulfilled' | 'released';
  expiresAt?: string;
  createdAt: string;
}

export interface OwnershipTransferRecord {
  id: string;
  companyId: string;
  branchId: string;
  transferNo: string;
  date: string;
  direction: 'CONSIGNMENT_TO_OWNED' | 'OWNED_TO_CONSIGNMENT';
  warehouseId: string;
  supplierId?: string;
  supplierName?: string;
  lotId?: string;
  status: string;
  totalAmount: number;
  notes: string;
  journalEntryId?: string;
  createdBy?: string;
  approvedBy?: string;
  postedBy?: string;
  postedAt?: string;
  lines: Array<{
    id: string;
    itemId: string;
    itemName: string;
    unitName: string;
    originalQty: number;
    conversionFactor: number;
    baseQty: number;
    unitCost: number;
    lineTotal: number;
    lotId?: string;
    notes: string;
  }>;
}

export interface StockCountRecord {
  id: string;
  companyId: string;
  branchId: string;
  countNo: string;
  date: string;
  warehouseId: string;
  ownershipScope: 'AGENCY_OWNED' | 'FARMER_CONSIGNMENT';
  countMode: 'full' | 'partial' | 'cycle' | 'surprise' | 'periodic';
  status: string;
  notes: string;
  journalEntryId?: string;
  createdBy?: string;
  approvedBy?: string;
  postedBy?: string;
  postedAt?: string;
  lines: Array<{
    id: string;
    itemId: string;
    itemName: string;
    locationId?: string;
    lotId?: string;
    ownershipScope: 'AGENCY_OWNED' | 'FARMER_CONSIGNMENT';
    bookQty: number;
    countedQty: number | null;
    varianceQty: number;
    unitCost: number;
    varianceValue: number;
    reason: string;
  }>;
}

export interface PurchaseRequestRecord {
  id: string;
  companyId: string;
  branchId: string;
  requestNo: string;
  date: string;
  neededDate?: string;
  warehouseId?: string;
  department: string;
  status: string;
  notes: string;
  createdBy?: string;
  approvedBy?: string;
  lines: Array<{
    id: string;
    itemId: string;
    itemName: string;
    unitName: string;
    qty: number;
    conversionFactor: number;
    baseQty: number;
    estimatedPrice: number;
    orderedQty: number;
    notes: string;
  }>;
}

export interface PurchaseOrderRecord {
  id: string;
  companyId: string;
  branchId: string;
  orderNo: string;
  date: string;
  expectedDate?: string;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  requestId?: string;
  currencyCode: string;
  exchangeRate: number;
  paymentTerms: string;
  status: string;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  netTotal: number;
  notes: string;
  createdBy?: string;
  approvedBy?: string;
  lines: Array<{
    id: string;
    itemId: string;
    itemName: string;
    unitName: string;
    qty: number;
    conversionFactor: number;
    baseQty: number;
    unitPrice: number;
    discountAmount: number;
    taxAmount: number;
    lineTotal: number;
    receivedBaseQty: number;
    invoicedBaseQty: number;
    notes: string;
  }>;
}

export interface GoodsReceiptRecord {
  id: string;
  companyId: string;
  branchId: string;
  receiptNo: string;
  date: string;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  purchaseOrderId?: string;
  deliveryNoteNo: string;
  status: string;
  totalAcceptedCost: number;
  journalEntryId?: string;
  notes: string;
  createdBy?: string;
  postedBy?: string;
  lines: Array<{
    id: string;
    purchaseOrderLineId?: string;
    itemId: string;
    itemName: string;
    locationId?: string;
    unitName: string;
    orderedQty: number;
    receivedQty: number;
    acceptedQty: number;
    rejectedQty: number;
    conversionFactor: number;
    acceptedBaseQty: number;
    unitCost: number;
    lineTotalCost: number;
    qcStatus: string;
    batchNo?: string;
    expiryDate?: string;
    invoicedBaseQty: number;
    notes: string;
  }>;
}

export interface PurchaseExpenseAllocationRecord {
  id: string;
  expenseType: string;
  description: string;
  amount: number;
  allocationMethod: 'value' | 'qty' | 'weight' | 'manual';
  capitalizeToInventory: boolean;
  creditAccountId?: string;
  cashboxId?: string;
}

export interface PurchaseInvoiceRecord {
  id: string;
  companyId: string;
  branchId: string;
  invoiceNo: string;
  vendorInvoiceNo: string;
  date: string;
  dueDate?: string;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  purchaseOrderId?: string;
  goodsReceiptId?: string;
  paymentType: 'cash' | 'credit' | 'mixed';
  cashboxId?: string;
  currencyCode: string;
  exchangeRate: number;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  landedCostTotal: number;
  netTotal: number;
  paidAmount: number;
  remainingAmount: number;
  status: string;
  isPosted: boolean;
  journalEntryId?: string;
  notes: string;
  createdBy?: string;
  postedBy?: string;
  lines: Array<{
    id: string;
    itemId: string;
    itemName: string;
    locationId?: string;
    goodsReceiptLineId?: string;
    unitName: string;
    qty: number;
    conversionFactor: number;
    baseQty: number;
    unitPrice: number;
    discountAmount: number;
    taxAmount: number;
    allocatedExpense: number;
    effectiveUnitCost: number;
    lineTotal: number;
    batchNo?: string;
    expiryDate?: string;
    returnedBaseQty: number;
  }>;
  expenseAllocations: PurchaseExpenseAllocationRecord[];
}

export interface PurchaseReturnRecord {
  id: string;
  companyId: string;
  branchId: string;
  returnNo: string;
  date: string;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  purchaseInvoiceId?: string;
  settlementMode: 'credit_note' | 'cash_refund';
  cashboxId?: string;
  totalAmount: number;
  status: string;
  isPosted: boolean;
  journalEntryId?: string;
  notes: string;
  lines: Array<{
    id: string;
    itemId: string;
    itemName: string;
    locationId?: string;
    unitName: string;
    qty: number;
    conversionFactor: number;
    baseQty: number;
    unitCost: number;
    lineTotal: number;
    reason: string;
  }>;
}

export interface SalesQuotationRecord {
  id: string;
  companyId: string;
  branchId: string;
  quotationNo: string;
  date: string;
  validUntil?: string;
  customerId: string;
  customerName: string;
  warehouseId: string;
  currencyCode: string;
  exchangeRate: number;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  netTotal: number;
  status: string;
  notes: string;
  lines: Array<{
    id: string;
    itemId: string;
    itemName: string;
    unitName: string;
    qty: number;
    conversionFactor: number;
    baseQty: number;
    unitPrice: number;
    discountAmount: number;
    taxAmount: number;
    lineTotal: number;
  }>;
}

export interface SalesOrderRecord {
  id: string;
  companyId: string;
  branchId: string;
  orderNo: string;
  date: string;
  deliveryDate?: string;
  customerId: string;
  customerName: string;
  warehouseId: string;
  quotationId?: string;
  currencyCode: string;
  exchangeRate: number;
  paymentTerms: string;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  netTotal: number;
  status: string;
  notes: string;
  lines: Array<{
    id: string;
    itemId: string;
    itemName: string;
    locationId?: string;
    unitName: string;
    qty: number;
    conversionFactor: number;
    baseQty: number;
    unitPrice: number;
    discountAmount: number;
    taxAmount: number;
    lineTotal: number;
    reservedBaseQty: number;
    deliveredBaseQty: number;
    invoicedBaseQty: number;
  }>;
}

export interface SalesDeliveryRecord {
  id: string;
  companyId: string;
  branchId: string;
  deliveryNo: string;
  date: string;
  customerId: string;
  customerName: string;
  warehouseId: string;
  salesOrderId?: string;
  driverName: string;
  status: string;
  isPosted: boolean;
  totalCogs: number;
  journalEntryId?: string;
  notes: string;
  lines: Array<{
    id: string;
    salesOrderLineId?: string;
    itemId: string;
    itemName: string;
    locationId?: string;
    unitName: string;
    qty: number;
    conversionFactor: number;
    baseQty: number;
    unitCogs: number;
    lineCogsTotal: number;
    batchNo?: string;
    expiryDate?: string;
  }>;
}

export interface CommercialSalesInvoiceRecord {
  id: string;
  companyId: string;
  branchId: string;
  invoiceNo: string;
  date: string;
  dueDate?: string;
  customerId: string;
  customerName: string;
  warehouseId: string;
  salesOrderId?: string;
  salesDeliveryId?: string;
  paymentType: 'cash' | 'credit' | 'mixed';
  cashboxId?: string;
  currencyCode: string;
  exchangeRate: number;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  commercialExpenses: number;
  netTotal: number;
  cogsTotal: number;
  grossProfit: number;
  paidAmount: number;
  remainingAmount: number;
  status: string;
  isPosted: boolean;
  journalEntryId?: string;
  notes: string;
  createdBy?: string;
  postedBy?: string;
  lines: Array<{
    id: string;
    itemId: string;
    itemName: string;
    locationId?: string;
    unitName: string;
    qty: number;
    conversionFactor: number;
    baseQty: number;
    unitPrice: number;
    discountPercent: number;
    discountAmount: number;
    taxAmount: number;
    lineTotal: number;
    unitCogs: number;
    lineCogsTotal: number;
    lineProfit: number;
    returnedBaseQty: number;
  }>;
}

export interface SalesReturnRecord {
  id: string;
  companyId: string;
  branchId: string;
  returnNo: string;
  date: string;
  customerId: string;
  customerName: string;
  warehouseId: string;
  commercialInvoiceId?: string;
  settlementMode: 'credit_note' | 'cash_refund';
  cashboxId?: string;
  totalAmount: number;
  totalCogsRestored: number;
  status: string;
  isPosted: boolean;
  journalEntryId?: string;
  notes: string;
  lines: Array<{
    id: string;
    itemId: string;
    itemName: string;
    locationId?: string;
    condition: 'good' | 'damaged';
    unitName: string;
    qty: number;
    conversionFactor: number;
    baseQty: number;
    unitPrice: number;
    unitCogs: number;
    lineTotal: number;
    lineCogsTotal: number;
    reason: string;
  }>;
}

export type AppTab =
  | 'dashboard'
  | 'invoice'
  | 'settlements'
  | 'directory'
  | 'inventory'
  | 'warehousesLocations'
  | 'procurement'
  | 'commercialSales'
  | 'stockCounts'
  | 'ownershipTransfers'
  | 'commercialReports'
  | 'items'
  | 'units'
  | 'currencies'
  | 'accountGroups'
  | 'customerGroups'
  | 'supplierGroups'
  | 'coa'
  | 'ledger'
  | 'customerBalances'
  | 'supplierBalances'
  | 'vouchers'
  | 'journalEntry'
  | 'journalReport'
  | 'reports'
  | 'financialStatements'
  | 'orgSettings'
  | 'usersRoles'
  | 'auditCenter'
  | 'recycleBin'
  | 'backups'
  | 'syncCenter'
  | 'invoiceExpenses'
  | 'systemSettings';

