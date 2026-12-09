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
  JournalEntry,
  JournalEntryLine,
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

export interface RepositoryContext {
  companyId: string;
  branchId?: string;
  centerId?: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  permissions?: PermissionKey[];
}

export interface OwnedStockMovementInput {
  warehouseId: string;
  itemId: string;
  movementType:
    | 'PURCHASE_IN'
    | 'OWNED_SALE_OUT'
    | 'SALE_RETURN'
    | 'PURCHASE_RETURN'
    | 'TRANSFER_IN'
    | 'TRANSFER_OUT'
    | 'ADJUSTMENT'
    | 'STOCKTAKE_ADJUSTMENT';
  direction?: 'IN' | 'OUT';
  stocktakeDirection?: 'IN' | 'OUT';
  qty: number;
  unitCost?: number;
  salePrice?: number;
  date?: string;
  idempotencyKey: string;
  referenceNo?: string;
  notes?: string;
  inventoryScope?: 'OWNED' | 'CONSIGNMENT';
  consignmentLotId?: string;
  postJournal?: boolean;
}

export interface OwnedStockTransferInput {
  fromWarehouseId: string;
  toWarehouseId: string;
  itemId: string;
  qty: number;
  date?: string;
  idempotencyKey: string;
  referenceNo?: string;
  notes?: string;
}

export interface ConsignmentLotCreateInput {
  warehouseId: string;
  supplierId: string;
  itemId: string;
  lotCode: string;
  receivedDate: string;
  receivedQty: number;
  commissionRate: number;
  invoiceId?: string;
}

export interface ConsignmentSaleInput {
  lotId: string;
  qty: number;
  salePrice: number;
  idempotencyKey: string;
  invoiceId?: string;
  notes?: string;
}

export interface ConsignmentReturnInput {
  lotId: string;
  qty: number;
  idempotencyKey: string;
  notes?: string;
}

export interface ConsignmentDamageInput {
  lotId: string;
  qty: number;
  idempotencyKey: string;
  reason: string;
  notes?: string;
}

export interface FarmerAdvanceInput {
  supplierId: string;
  advanceKind: 'cash' | 'in_kind';
  date: string;
  itemId?: string;
  warehouseId?: string;
  qty?: number;
  unitCost?: number;
  amount: number;
  currencyCode?: string;
  exchangeRate?: number;
  cashboxId?: string;
  notes?: string;
}

export interface InventoryAndConsignmentState {
  warehouses: InventoryWarehouse[];
  ownedBalances: OwnedInventoryBalance[];
  ownedCostLayers: OwnedInventoryCostLayer[];
  ownedMovements: OwnedInventoryMovement[];
  consignmentLots: ConsignmentStockLot[];
  consignmentMovements: ConsignmentStockMovement[];
  advances: FarmerAdvance[];
}

export interface SyncReplayOperationInput {
  id: string;
  idempotencyKey: string;
  actionType: 'upsert' | 'soft_delete';
  entityType: 'invoice' | 'supplier' | 'customer' | 'broker' | 'item' | 'unit';
  entityId: string;
  expectedVersion?: number;
  forceRebase?: boolean;
  summary?: string;
  payload: Record<string, unknown>;
}

export interface SyncReplayResultItem {
  id: string;
  entityType: string;
  entityId: string;
  status: 'applied' | 'deduplicated' | 'conflict' | 'failed';
  serverVersion?: number;
  expectedVersion?: number;
  error?: string;
}

export interface CreateJournalEntryInput {
  id: string;
  entryNo: number;
  date: string;
  type: JournalEntry['type'];
  currencyCode?: string;
  exchangeRate?: number;
  reference?: string;
  description: string;
  postImmediately?: boolean;
  sourceType?: JournalEntry['sourceType'];
  sourceId?: string;
  sourceRefKey?: string;
  lines: Array<Omit<JournalEntryLine, 'id'> & { id?: string }>;
}

export interface WorkspaceSnapshot {
  companyId: string;
  companies: Company[];
  branches: Branch[];
  centers: MarketingCenter[];
  fiscalYears: FiscalYear[];
  periods: AccountingPeriod[];
  roles: RoleDefinition[];
  users: ErpUserProfile[];
  cashboxes: Cashbox[];
  currencies: Currency[];
  accountGroups: AccountGroup[];
  customerGroups: CustomerGroup[];
  supplierGroups: SupplierGroup[];
  chartAccounts: ChartAccount[];
  produceItems: ProduceItem[];
  measureUnits: MeasureUnit[];
  brokers: BrokerEmployee[];
  suppliers: FarmerSupplier[];
  customers: CreditCustomer[];
  invoices: ConsignmentInvoice[];
  vouchers: Voucher[];
  journalEntries: JournalEntry[];
  cashboxSessions: CashboxSession[];
  cashboxTransfers: CashboxTransfer[];
  settlements: FarmerSettlement[];
  postingTemplates: PostingTemplate[];
  warehouses?: InventoryWarehouse[];
  ownedBalances?: OwnedInventoryBalance[];
  ownedCostLayers?: OwnedInventoryCostLayer[];
  consignmentLots?: ConsignmentStockLot[];
  farmerAdvances?: FarmerAdvance[];
  auditLogs: AuditLogRecord[];
  recordVersions: RecordVersionSnapshot[];
  recycleBin: RecycleBinItem[];
  backups: BackupSnapshot[];
  settings: SystemSettings;
}

export interface MigrationParityReport {
  companyId: string;
  backendMode: 'firestore' | 'dual_shadow' | 'postgresql_primary';
  checkedAt: string;
  collections: Array<{
    collectionName: string;
    firestoreCount: number;
    postgresCount: number;
    matched: boolean;
  }>;
  allMatched: boolean;
}

export interface IErpRepository {
  // Multi-tenant workspace hydration & reads
  ensureCompanySeededInDb(ctx: RepositoryContext): Promise<void>;
  getWorkspaceSnapshot(ctx: RepositoryContext): Promise<WorkspaceSnapshot>;
  listInvoices(ctx: RepositoryContext): Promise<ConsignmentInvoice[]>;
  getInvoiceById(ctx: RepositoryContext, invoiceId: string): Promise<ConsignmentInvoice | null>;
  listSuppliers(ctx: RepositoryContext): Promise<FarmerSupplier[]>;
  listCustomers(ctx: RepositoryContext): Promise<CreditCustomer[]>;
  listJournalEntries(ctx: RepositoryContext): Promise<JournalEntry[]>;
  getSettings(ctx: RepositoryContext): Promise<SystemSettings | null>;

  // Invoice lifecycle (4-stage: draft -> review -> approved -> posted)
  saveInvoice(
    ctx: RepositoryContext,
    invoice: ConsignmentInvoice
  ): Promise<{ invoice: ConsignmentInvoice; versionSnapshot?: RecordVersionSnapshot }>;
  copyInvoice(ctx: RepositoryContext, sourceInvoiceId: string): Promise<ConsignmentInvoice>;
  reviewInvoice(ctx: RepositoryContext, invoiceId: string): Promise<ConsignmentInvoice>;
  approveInvoice(ctx: RepositoryContext, invoiceId: string): Promise<ConsignmentInvoice>;
  postInvoiceAtomically(ctx: RepositoryContext, invoiceId: string): Promise<{
    invoiceId: string;
    invoice?: ConsignmentInvoice;
    journalEntry: JournalEntry;
  }>;
  unpostInvoice(
    ctx: RepositoryContext,
    invoiceId: string,
    reason?: string
  ): Promise<{ invoice: ConsignmentInvoice; reversalJournalEntry?: JournalEntry }>;
  reverseInvoice(
    ctx: RepositoryContext,
    invoiceId: string,
    reason: string
  ): Promise<{ invoice: ConsignmentInvoice; reversalJournalEntry?: JournalEntry }>;
  softDeleteInvoice(ctx: RepositoryContext, invoiceId: string, reason?: string): Promise<{ recycleItem: RecycleBinItem }>;

  // Vouchers & Cashbox
  saveVoucherBatch(ctx: RepositoryContext, lines: Voucher[]): Promise<{ vouchers: Voucher[] }>;
  softDeleteVoucher(ctx: RepositoryContext, voucherId: string, reason?: string): Promise<{ recycleItem: RecycleBinItem }>;
  softDeleteVoucherBatch(ctx: RepositoryContext, batchId: string, reason?: string): Promise<{ recycleItems: RecycleBinItem[] }>;
  openCashboxSession(ctx: RepositoryContext, input: { cashboxId: string; notes?: string }): Promise<CashboxSession>;
  closeCashboxSession(ctx: RepositoryContext, sessionId: string, input: { countedBalance: number; notes?: string }): Promise<CashboxSession>;
  createCashboxTransfer(ctx: RepositoryContext, input: { fromCashboxId: string; toCashboxId: string; amount: number; currencyCode: string; date: string; notes?: string }): Promise<{ transfer: CashboxTransfer; journalEntry: JournalEntry }>;

  // Settlements (4-stage: draft -> review -> approved -> posted)
  createSettlement(
    ctx: RepositoryContext,
    input: Omit<FarmerSettlement, 'id' | 'settlementNo' | 'status'> & { advanceIdsToOffset?: string[] }
  ): Promise<FarmerSettlement>;
  reviewSettlement(ctx: RepositoryContext, settlementId: string): Promise<FarmerSettlement>;
  approveSettlement(ctx: RepositoryContext, settlementId: string): Promise<FarmerSettlement>;
  postSettlement(
    ctx: RepositoryContext,
    settlementId: string,
    advanceIdsToOffset?: string[]
  ): Promise<{ settlement: FarmerSettlement; voucher?: Voucher; journalEntry: JournalEntry; updatedInvoices: ConsignmentInvoice[] }>;
  reverseSettlement(ctx: RepositoryContext, settlementId: string, reason: string): Promise<{ settlement: FarmerSettlement; updatedInvoices: ConsignmentInvoice[] }>;

  // Journals (4-stage: draft -> review -> approved -> posted)
  createJournalEntry(ctx: RepositoryContext, input: CreateJournalEntryInput): Promise<JournalEntry>;
  saveJournalEntry(ctx: RepositoryContext, entry: JournalEntry): Promise<JournalEntry>;
  reviewJournalEntry(ctx: RepositoryContext, journalEntryId: string): Promise<JournalEntry>;
  approveJournalEntry(ctx: RepositoryContext, journalEntryId: string): Promise<JournalEntry>;
  postJournalEntry(ctx: RepositoryContext, journalEntryId: string): Promise<JournalEntry>;
  reverseJournalEntry(
    ctx: RepositoryContext,
    journalEntryId: string,
    reason: string,
    reversalDate?: string
  ): Promise<{ original: JournalEntry; reversal: JournalEntry }>;
  softDeleteJournalEntry(ctx: RepositoryContext, journalEntryId: string): Promise<{ recycleItem: RecycleBinItem }>;

  // Parties & Master data
  upsertSupplier(ctx: RepositoryContext, supplier: FarmerSupplier): Promise<{ supplier: FarmerSupplier; linkedCustomer?: CreditCustomer }>;
  bulkUpsertSuppliers(ctx: RepositoryContext, suppliers: FarmerSupplier[]): Promise<{ count: number; suppliers: FarmerSupplier[] }>;
  softDeleteSupplier(ctx: RepositoryContext, supplierId: string): Promise<{ recycleItem: RecycleBinItem }>;
  upsertCustomer(ctx: RepositoryContext, customer: CreditCustomer): Promise<{ customer: CreditCustomer; updatedSupplier?: FarmerSupplier }>;
  bulkUpsertCustomers(ctx: RepositoryContext, customers: CreditCustomer[]): Promise<{ count: number; customers: CreditCustomer[] }>;
  softDeleteCustomer(ctx: RepositoryContext, customerId: string): Promise<{ recycleItem: RecycleBinItem }>;
  upsertBroker(ctx: RepositoryContext, broker: BrokerEmployee): Promise<BrokerEmployee>;
  bulkUpsertBrokers(ctx: RepositoryContext, brokers: BrokerEmployee[]): Promise<{ count: number; brokers: BrokerEmployee[] }>;
  softDeleteBroker(ctx: RepositoryContext, brokerId: string): Promise<{ recycleItem: RecycleBinItem }>;
  upsertItem(ctx: RepositoryContext, item: ProduceItem): Promise<ProduceItem>;
  bulkUpsertItems(ctx: RepositoryContext, items: ProduceItem[]): Promise<{ count: number; items: ProduceItem[] }>;
  softDeleteItem(ctx: RepositoryContext, itemId: string): Promise<void>;
  upsertUnit(ctx: RepositoryContext, unit: MeasureUnit): Promise<MeasureUnit>;
  softDeleteUnit(ctx: RepositoryContext, unitId: string): Promise<void>;
  upsertCurrency(ctx: RepositoryContext, currency: Currency): Promise<{ currencies: Currency[]; rateChanged?: boolean }>;
  deleteCurrency(ctx: RepositoryContext, currencyId: string): Promise<void>;
  setDefaultCurrency(ctx: RepositoryContext, currencyId: string): Promise<{ currencies: Currency[] }>;
  upsertAccountGroup(ctx: RepositoryContext, group: AccountGroup): Promise<AccountGroup>;
  deleteAccountGroup(ctx: RepositoryContext, groupId: string): Promise<void>;
  upsertCustomerGroup(ctx: RepositoryContext, group: CustomerGroup): Promise<CustomerGroup>;
  deleteCustomerGroup(ctx: RepositoryContext, groupId: string): Promise<void>;
  upsertSupplierGroup(ctx: RepositoryContext, group: SupplierGroup): Promise<SupplierGroup>;
  deleteSupplierGroup(ctx: RepositoryContext, groupId: string): Promise<void>;
  upsertChartAccount(ctx: RepositoryContext, account: ChartAccount): Promise<ChartAccount>;
  deleteChartAccount(ctx: RepositoryContext, accountId: string): Promise<void>;

  // Organization, Governance, Settings, Users & Recycle Bin
  addBranch(ctx: RepositoryContext, input: { name: string; city: string; phone: string }): Promise<Branch>;
  addCenter(ctx: RepositoryContext, input: { name: string; branchId: string; commissionRateDefault: number }): Promise<MarketingCenter>;
  togglePeriodStatus(ctx: RepositoryContext, periodId: string): Promise<AccountingPeriod>;
  updateCompanyOperatingMode(ctx: RepositoryContext, mode: Company['operatingMode']): Promise<{ company: Company; settings: SystemSettings }>;
  updateSettings(ctx: RepositoryContext, settings: SystemSettings): Promise<SystemSettings>;
  createErpUser(
    ctx: RepositoryContext,
    input: { displayName: string; email: string; roleCode: RoleCode; branchId: string; phone?: string; username?: string; password?: string }
  ): Promise<ErpUserProfile>;
  updateUserRole(ctx: RepositoryContext, targetUid: string, roleCode: RoleCode): Promise<ErpUserProfile>;
  toggleUserActive(ctx: RepositoryContext, targetUid: string): Promise<ErpUserProfile>;
  resetUserPassword(
    ctx: RepositoryContext,
    targetUid: string,
    newPassword: string
  ): Promise<{ uid: string; email: string; revokedSessions: number }>;
  getUserShortcuts(ctx: RepositoryContext): Promise<Record<string, string>>;
  updateUserShortcuts(
    ctx: RepositoryContext,
    overrides: Record<string, string>
  ): Promise<Record<string, string>>;
  toggleRolePermission(ctx: RepositoryContext, roleId: string, perm: PermissionKey): Promise<RoleDefinition>;
  restoreRecycleItem(ctx: RepositoryContext, recycleItemId: string): Promise<WorkspaceSnapshot>;
  hardDeleteRecycleItem(ctx: RepositoryContext, recycleItemId: string): Promise<void>;

  // Agency-Owned Inventory Operations (MWAC + FIFO, strictly isolated from Consignment)
  listInventoryAndConsignmentState(ctx: RepositoryContext): Promise<InventoryAndConsignmentState>;
  recordOwnedStockMovement(
    ctx: RepositoryContext,
    input: OwnedStockMovementInput
  ): Promise<{
    movementId: string;
    balanceQtyAfter: number;
    avgCostAfter: number;
    totalCost: number;
    fifoCostTotal: number;
    valuationMethod: string;
    journalEntryId?: string;
    deduplicated: boolean;
  }>;
  transferOwnedStock(
    ctx: RepositoryContext,
    input: OwnedStockTransferInput
  ): Promise<{
    outMovementId: string;
    inMovementId: string;
    fromQtyAfter: number;
    toQtyAfter: number;
    fifoCostTotal: number;
  }>;

  // Farmer Consignment Trust Stock Operations (مخزون الأمانات - isolated from Agency Owned Stock)
  createConsignmentLot(
    ctx: RepositoryContext,
    input: ConsignmentLotCreateInput
  ): Promise<{
    id: string;
    lotCode: string;
    remainingQty: number;
  }>;
  recordConsignmentSale(
    ctx: RepositoryContext,
    input: ConsignmentSaleInput
  ): Promise<{
    movementId: string;
    lotRemainingAfter: number;
    grossAmount: number;
    commissionAmount: number;
    farmerNetDelta: number;
    deduplicated: boolean;
  }>;
  returnConsignmentToFarmer(
    ctx: RepositoryContext,
    input: ConsignmentReturnInput
  ): Promise<{
    movementId: string;
    lotRemainingAfter: number;
    deduplicated: boolean;
  }>;
  recordConsignmentDamage(
    ctx: RepositoryContext,
    input: ConsignmentDamageInput
  ): Promise<{
    movementId: string;
    lotRemainingAfter: number;
    damagedQtyAfter: number;
    deduplicated: boolean;
  }>;

  // Farmer Cash & In-Kind Advances
  createFarmerAdvance(ctx: RepositoryContext, input: FarmerAdvanceInput): Promise<FarmerAdvance>;
  approveAndPostFarmerAdvance(
    ctx: RepositoryContext,
    advanceId: string
  ): Promise<{ advance: FarmerAdvance; journalEntry: JournalEntry; voucher?: Voucher }>;
  listFarmerAdvances(ctx: RepositoryContext): Promise<FarmerAdvance[]>;

  // Offline Sync Replay & Audit Log
  replaySyncOperations(
    ctx: RepositoryContext,
    operations: SyncReplayOperationInput[]
  ): Promise<{ results: SyncReplayResultItem[] }>;
  listSyncAuditLogs(ctx: RepositoryContext): Promise<SyncAuditLogRecord[]>;

  // Backups & Transactional Restore
  saveEncryptedBackupRecord(
    ctx: RepositoryContext,
    snap: BackupSnapshot & { encryptedPayload: string }
  ): Promise<BackupSnapshot>;
  getBackupSnapshotDownload(
    ctx: RepositoryContext,
    backupId: string
  ): Promise<{ snapshot: BackupSnapshot; backupFileContent: string }>;
  runAutoBackupIfDue(
    companyId: string,
    options?: { force?: boolean; now?: Date; actorEmail?: string }
  ): Promise<{
    executed: boolean;
    snapshot?: BackupSnapshot;
    prunedCount: number;
    reason: string;
  }>;
  exportCompanyBackupSnapshot(ctx: RepositoryContext): Promise<Record<string, unknown>>;
  restoreCompanyBackupTransactionally(
    ctx: RepositoryContext,
    restoredData: Record<string, unknown>,
    actorEmail: string
  ): Promise<{
    safetyBackupId: string;
    workspace: WorkspaceSnapshot;
    verification: {
      trialBalanceBalanced: boolean;
      totalDebit: number;
      totalCredit: number;
      counts: Record<string, number>;
    };
  }>;
}
