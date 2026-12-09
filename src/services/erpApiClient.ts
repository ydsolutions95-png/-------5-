import type {
  InventoryAndConsignmentState,
  MigrationParityReport,
  SyncReplayOperationInput,
  SyncReplayResultItem,
  WorkspaceSnapshot,
} from '../repositories/contracts';

export type InventoryStatePayload = InventoryAndConsignmentState;
import type {
  AccountGroup,
  AccountingPeriod,
  BackupSnapshot,
  Branch,
  BrokerEmployee,
  CashboxSession,
  CashboxTransfer,
  ChartAccount,
  CommercialSalesInvoiceRecord,
  Company,
  ConsignmentInvoice,
  CreditCustomer,
  Currency,
  CustomerGroup,
  ErpUserProfile,
  FarmerAdvance,
  FarmerSettlement,
  FarmerSupplier,
  GoodsReceiptRecord,
  InventoryReservationRecord,
  InventoryWarehouse,
  JournalEntry,
  MarketingCenter,
  MeasureUnit,
  OwnershipTransferRecord,
  PermissionKey,
  ProduceItem,
  ProductUnitConversion,
  PurchaseInvoiceRecord,
  PurchaseOrderRecord,
  PurchaseRequestRecord,
  PurchaseReturnRecord,
  RecordVersionSnapshot,
  RecycleBinItem,
  RoleCode,
  RoleDefinition,
  SalesDeliveryRecord,
  SalesOrderRecord,
  SalesQuotationRecord,
  SalesReturnRecord,
  StockCountRecord,
  SupplierGroup,
  SyncAuditLogRecord,
  SystemSettings,
  Voucher,
  WarehouseLocation,
} from '../types/accounting';

export interface ServerSessionUser {
  uid: string;
  email: string;
  displayName?: string;
  code?: string;
  roleCode: RoleCode;
  companyId: string;
  branchId: string;
  centerId?: string;
  authProvider: 'server_session' | 'firebase';
  permissions: PermissionKey[];
}

export class ErpApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ErpApiError';
    this.status = status;
  }
}

// Keep bearer token strictly in memory — NEVER write auth secrets to localStorage
let inMemoryAuthToken: string | null = null;
let inMemoryCompanyId = 'comp-main';
let inMemoryBranchId = 'br-main';

export function setErpAuthContext(opts: {
  token?: string | null;
  companyId?: string;
  branchId?: string;
}): void {
  if (opts.token !== undefined) {
    inMemoryAuthToken = opts.token;
  }
  if (opts.companyId) {
    inMemoryCompanyId = opts.companyId;
  }
  if (opts.branchId) {
    inMemoryBranchId = opts.branchId;
  }
}

export function clearErpAuthContext(): void {
  inMemoryAuthToken = null;
}

export function getErpAuthToken(): string | null {
  return inMemoryAuthToken;
}

async function apiFetch<T>(
  path: string,
  options: RequestInit & { companyId?: string; branchId?: string; skipTenantHeaders?: boolean } = {}
): Promise<T> {
  const { companyId, branchId, skipTenantHeaders, headers: customHeaders, ...rest } = options;
  const headers = new Headers(customHeaders);

  if (!headers.has('Content-Type') && rest.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'XMLHttpRequest');

  if (inMemoryAuthToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryAuthToken}`);
  }
  if (!skipTenantHeaders) {
    headers.set('x-company-id', companyId ?? inMemoryCompanyId);
    headers.set('x-branch-id', branchId ?? inMemoryBranchId);
  }

  const resp = await fetch(path, {
    ...rest,
    headers,
    credentials: 'include',
  });

  if (!resp.ok) {
    let errMessage = `HTTP ${resp.status}`;
    try {
      const errBody = (await resp.json()) as { error?: string; message?: string };
      if (errBody?.error) errMessage = errBody.error;
      else if (errBody?.message) errMessage = errBody.message;
    } catch {
      // Ignore parse failure
    }
    throw new ErpApiError(resp.status, errMessage);
  }

  return (await resp.json()) as T;
}

export const erpApiClient = {
  // Health & Auth
  getHealth() {
    return apiFetch<{
      status: string;
      service: string;
      version: string;
      dataBackendMode: string;
      postgres: { ok: boolean; mode: string; latencyMs: number };
      timestamp: string;
    }>('/api/health', { skipTenantHeaders: true });
  },

  getAuthStatus() {
    return apiFetch<{
      bootstrapClaimed: boolean;
      hasEnvPasscode: boolean;
      requiresFirstRunSetup: boolean;
    }>('/api/auth/status', { skipTenantHeaders: true });
  },

  bootstrapAdmin(input: {
    username: string;
    password: string;
    displayName?: string;
    companyId?: string;
    branchId?: string;
  }) {
    return apiFetch<{ token: string; user: ServerSessionUser }>('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: JSON.stringify(input),
      skipTenantHeaders: true,
    });
  },

  loginWithPassword(input: {
    username: string;
    password: string;
    companyId?: string;
    branchId?: string;
  }) {
    return apiFetch<{ token: string; user: ServerSessionUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
      skipTenantHeaders: true,
    });
  },

  exchangeFirebaseSession(input: { idToken: string; companyId?: string; branchId?: string }) {
    return apiFetch<{ token: string; user: ServerSessionUser }>('/api/auth/firebase-session', {
      method: 'POST',
      body: JSON.stringify(input),
      skipTenantHeaders: true,
    });
  },

  getCurrentSession() {
    return apiFetch<{ user: ServerSessionUser }>('/api/auth/me', { skipTenantHeaders: true });
  },

  logoutSession() {
    return apiFetch<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
      body: JSON.stringify({}),
      skipTenantHeaders: true,
    });
  },

  changePassword(input: { currentPassword: string; newPassword: string }) {
    return apiFetch<{ ok: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(input),
      skipTenantHeaders: true,
    });
  },

  // Authoritative PostgreSQL Workspace Hydration
  fetchWorkspace(opts?: { companyId?: string; branchId?: string }) {
    return apiFetch<{ workspace: WorkspaceSnapshot }>('/api/erp/workspace', {
      companyId: opts?.companyId,
      branchId: opts?.branchId,
    });
  },

  // Invoices
  saveInvoice(invoice: ConsignmentInvoice) {
    return apiFetch<{
      invoice: ConsignmentInvoice;
      versionSnapshot?: RecordVersionSnapshot;
      autoPostedJournalEntry?: JournalEntry;
    }>('/api/erp/invoices', {
      method: 'POST',
      body: JSON.stringify(invoice),
    });
  },

  copyInvoice(id: string) {
    return apiFetch<{ invoice: ConsignmentInvoice }>(`/api/erp/invoices/${encodeURIComponent(id)}/copy`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  reviewInvoice(id: string) {
    return apiFetch<{ invoice: ConsignmentInvoice }>(
      `/api/erp/invoices/${encodeURIComponent(id)}/review`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
  },

  approveInvoice(id: string) {
    return apiFetch<{ invoice: ConsignmentInvoice }>(
      `/api/erp/invoices/${encodeURIComponent(id)}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
  },

  postInvoice(id: string) {
    return apiFetch<{
      invoiceId: string;
      invoice?: ConsignmentInvoice;
      journalEntry: JournalEntry;
    }>(`/api/erp/invoices/${encodeURIComponent(id)}/post`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  unpostInvoice(id: string, reason?: string) {
    return apiFetch<{ invoice: ConsignmentInvoice; reversalJournalEntry?: JournalEntry }>(
      `/api/erp/invoices/${encodeURIComponent(id)}/unpost`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    );
  },

  reverseInvoice(id: string, reason: string) {
    return apiFetch<{ invoice: ConsignmentInvoice; reversalJournalEntry?: JournalEntry }>(
      `/api/erp/invoices/${encodeURIComponent(id)}/reverse`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    );
  },

  softDeleteInvoice(id: string, reason?: string) {
    return apiFetch<{ recycleItem: RecycleBinItem }>(`/api/erp/invoices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({ reason }),
    });
  },

  // Vouchers & Cashboxes
  saveVoucherBatch(lines: Voucher[]) {
    return apiFetch<{ vouchers: Voucher[] }>('/api/erp/vouchers/batch', {
      method: 'POST',
      body: JSON.stringify({ lines }),
    });
  },

  softDeleteVoucherBatch(batchId: string) {
    return apiFetch<{ recycleItems: RecycleBinItem[] }>(
      `/api/erp/vouchers/batch/${encodeURIComponent(batchId)}`,
      {
        method: 'DELETE',
        body: JSON.stringify({}),
      }
    );
  },

  softDeleteVoucher(id: string) {
    return apiFetch<{ recycleItem: RecycleBinItem }>(`/api/erp/vouchers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
  },

  openCashboxSession(input: { cashboxId: string; notes?: string }) {
    return apiFetch<{ session: CashboxSession }>('/api/erp/cashbox-sessions/open', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  closeCashboxSession(sessionId: string, input: { countedBalance: number; notes?: string }) {
    return apiFetch<{ session: CashboxSession }>(
      `/api/erp/cashbox-sessions/${encodeURIComponent(sessionId)}/close`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
  },

  createCashboxTransfer(input: {
    fromCashboxId: string;
    toCashboxId: string;
    amount: number;
    currencyCode: string;
    date: string;
    notes?: string;
  }) {
    return apiFetch<{ transfer: CashboxTransfer; journalEntry: JournalEntry }>(
      '/api/erp/cashbox-transfers',
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
  },

  // Farmer Settlements
  createSettlement(input: Omit<FarmerSettlement, 'id' | 'settlementNo' | 'status'>) {
    return apiFetch<{ settlement: FarmerSettlement }>('/api/erp/settlements', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  reviewSettlement(id: string) {
    return apiFetch<{ settlement: FarmerSettlement }>(
      `/api/erp/settlements/${encodeURIComponent(id)}/review`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
  },

  approveSettlement(id: string) {
    return apiFetch<{ settlement: FarmerSettlement }>(
      `/api/erp/settlements/${encodeURIComponent(id)}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
  },

  postSettlement(id: string, advanceIdsToOffset?: string[]) {
    return apiFetch<{
      settlement: FarmerSettlement;
      voucher?: Voucher;
      journalEntry: JournalEntry;
      updatedInvoices: ConsignmentInvoice[];
    }>(`/api/erp/settlements/${encodeURIComponent(id)}/post`, {
      method: 'POST',
      body: JSON.stringify({ advanceIdsToOffset }),
    });
  },

  reverseSettlement(id: string, reason: string) {
    return apiFetch<{
      settlement: FarmerSettlement;
      updatedInvoices: ConsignmentInvoice[];
    }>(`/api/erp/settlements/${encodeURIComponent(id)}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  // Journal Entries
  createJournalEntry(input: JournalEntry & { postImmediately?: boolean }) {
    return apiFetch<{ journalEntry: JournalEntry }>('/api/erp/journals', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  upsertJournalEntry(entry: JournalEntry) {
    return apiFetch<{ journalEntry: JournalEntry }>('/api/erp/journals/upsert', {
      method: 'POST',
      body: JSON.stringify(entry),
    });
  },

  reviewJournalEntry(id: string) {
    return apiFetch<{ journalEntry: JournalEntry }>(
      `/api/erp/journals/${encodeURIComponent(id)}/review`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
  },

  approveJournalEntry(id: string) {
    return apiFetch<{ journalEntry: JournalEntry }>(
      `/api/erp/journals/${encodeURIComponent(id)}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
  },

  postJournalEntry(id: string) {
    return apiFetch<{ journalEntry: JournalEntry }>(
      `/api/erp/journals/${encodeURIComponent(id)}/post`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
  },

  reverseJournalEntry(id: string, reason: string, reversalDate?: string) {
    return apiFetch<{ original: JournalEntry; reversal: JournalEntry }>(
      `/api/erp/journals/${encodeURIComponent(id)}/reverse`,
      {
        method: 'POST',
        body: JSON.stringify({ reason, reversalDate }),
      }
    );
  },

  softDeleteJournalEntry(id: string) {
    return apiFetch<{ recycleItem: RecycleBinItem }>(`/api/erp/journals/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
  },

  // Parties, Master Data, Groups & Chart of Accounts
  upsertSupplier(supplier: FarmerSupplier) {
    return apiFetch<{ supplier: FarmerSupplier; linkedCustomer?: CreditCustomer }>(
      '/api/erp/suppliers',
      {
        method: 'POST',
        body: JSON.stringify(supplier),
      }
    );
  },

  softDeleteSupplier(id: string) {
    return apiFetch<{ recycleItem: RecycleBinItem }>(`/api/erp/suppliers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
  },

  upsertCustomer(customer: CreditCustomer) {
    return apiFetch<{ customer: CreditCustomer; updatedSupplier?: FarmerSupplier }>(
      '/api/erp/customers',
      {
        method: 'POST',
        body: JSON.stringify(customer),
      }
    );
  },

  softDeleteCustomer(id: string) {
    return apiFetch<{ recycleItem: RecycleBinItem }>(`/api/erp/customers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
  },

  upsertBroker(broker: BrokerEmployee) {
    return apiFetch<{ broker: BrokerEmployee }>('/api/erp/brokers', {
      method: 'POST',
      body: JSON.stringify(broker),
    });
  },

  softDeleteBroker(id: string) {
    return apiFetch<{ recycleItem: RecycleBinItem }>(`/api/erp/brokers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
  },

  upsertItem(item: ProduceItem) {
    return apiFetch<{ item: ProduceItem }>('/api/erp/items', {
      method: 'POST',
      body: JSON.stringify(item),
    });
  },

  softDeleteItem(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/erp/items/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
  },

  bulkImportSuppliers(items: FarmerSupplier[]) {
    return apiFetch<{
      suppliers: FarmerSupplier[];
      linkedCustomers: CreditCustomer[];
      createdCount: number;
      updatedCount: number;
    }>('/api/erp/suppliers/bulk', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  },

  bulkImportCustomers(items: CreditCustomer[]) {
    return apiFetch<{
      customers: CreditCustomer[];
      updatedSuppliers: FarmerSupplier[];
      createdCount: number;
      updatedCount: number;
    }>('/api/erp/customers/bulk', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  },

  bulkImportBrokers(items: BrokerEmployee[]) {
    return apiFetch<{
      brokers: BrokerEmployee[];
      createdCount: number;
      updatedCount: number;
    }>('/api/erp/brokers/bulk', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  },

  bulkImportItems(items: ProduceItem[]) {
    return apiFetch<{
      items: ProduceItem[];
      createdCount: number;
      updatedCount: number;
    }>('/api/erp/items/bulk', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  },

  upsertUnit(unit: MeasureUnit) {
    return apiFetch<{ unit: MeasureUnit }>('/api/erp/units', {
      method: 'POST',
      body: JSON.stringify(unit),
    });
  },

  softDeleteUnit(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/erp/units/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
  },

  upsertCurrency(currency: Currency) {
    return apiFetch<{ currencies: Currency[]; rateChanged?: boolean }>('/api/erp/currencies', {
      method: 'POST',
      body: JSON.stringify(currency),
    });
  },

  deleteCurrency(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/erp/currencies/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
  },

  setDefaultCurrency(id: string) {
    return apiFetch<{ currencies: Currency[] }>(
      `/api/erp/currencies/${encodeURIComponent(id)}/default`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
  },

  upsertAccountGroup(group: AccountGroup) {
    return apiFetch<{ group: AccountGroup }>('/api/erp/account-groups', {
      method: 'POST',
      body: JSON.stringify(group),
    });
  },

  deleteAccountGroup(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/erp/account-groups/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
  },

  upsertCustomerGroup(group: CustomerGroup) {
    return apiFetch<{ group: CustomerGroup }>('/api/erp/customer-groups', {
      method: 'POST',
      body: JSON.stringify(group),
    });
  },

  deleteCustomerGroup(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/erp/customer-groups/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
  },

  upsertSupplierGroup(group: SupplierGroup) {
    return apiFetch<{ group: SupplierGroup }>('/api/erp/supplier-groups', {
      method: 'POST',
      body: JSON.stringify(group),
    });
  },

  deleteSupplierGroup(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/erp/supplier-groups/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
  },

  upsertChartAccount(account: ChartAccount) {
    return apiFetch<{ account: ChartAccount }>('/api/erp/chart-accounts', {
      method: 'POST',
      body: JSON.stringify(account),
    });
  },

  deleteChartAccount(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/erp/chart-accounts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
  },

  // Organization, Settings, Users & Recycle Bin
  addBranch(input: { name: string; city: string; phone: string }) {
    return apiFetch<{ branch: Branch }>('/api/erp/org/branches', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  addCenter(input: { name: string; branchId: string; commissionRateDefault: number }) {
    return apiFetch<{ center: MarketingCenter }>('/api/erp/org/centers', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  togglePeriodStatus(periodId: string) {
    return apiFetch<{ period: AccountingPeriod }>(
      `/api/erp/org/periods/${encodeURIComponent(periodId)}/toggle`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
  },

  updateCompanyOperatingMode(operatingMode: Company['operatingMode']) {
    return apiFetch<{ company: Company; settings: SystemSettings }>('/api/erp/org/operating-mode', {
      method: 'POST',
      body: JSON.stringify({ operatingMode }),
    });
  },

  updateSettings(settings: SystemSettings) {
    return apiFetch<{ settings: SystemSettings }>('/api/erp/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
  },

  createErpUser(input: {
    displayName: string;
    email: string;
    roleCode: RoleCode;
    branchId: string;
    phone?: string;
    username?: string;
    password?: string;
  }) {
    return apiFetch<{ user: ErpUserProfile }>('/api/erp/users', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateUserRole(uid: string, roleCode: RoleCode) {
    return apiFetch<{ user: ErpUserProfile }>(`/api/erp/users/${encodeURIComponent(uid)}/role`, {
      method: 'POST',
      body: JSON.stringify({ roleCode }),
    });
  },

  toggleUserActive(uid: string) {
    return apiFetch<{ user: ErpUserProfile }>(
      `/api/erp/users/${encodeURIComponent(uid)}/toggle-active`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
  },

  resetUserPassword(uid: string, newPassword: string) {
    return apiFetch<{ ok: boolean; uid: string; email: string; revokedSessions: number }>(
      `/api/erp/users/${encodeURIComponent(uid)}/reset-password`,
      {
        method: 'POST',
        body: JSON.stringify({ newPassword }),
      }
    );
  },

  getUserShortcuts() {
    return apiFetch<{ shortcutOverrides: Record<string, string> }>('/api/erp/users/me/shortcuts');
  },

  updateUserShortcuts(shortcutOverrides: Record<string, string>) {
    return apiFetch<{ shortcutOverrides: Record<string, string> }>('/api/erp/users/me/shortcuts', {
      method: 'PUT',
      body: JSON.stringify({ shortcutOverrides }),
    });
  },

  toggleRolePermission(roleId: string, permission: PermissionKey) {
    return apiFetch<{ role: RoleDefinition }>(
      `/api/erp/roles/${encodeURIComponent(roleId)}/toggle-permission`,
      {
        method: 'POST',
        body: JSON.stringify({ permission }),
      }
    );
  },

  restoreRecycleItem(id: string) {
    return apiFetch<{ workspace: WorkspaceSnapshot }>(
      `/api/erp/recycle-bin/${encodeURIComponent(id)}/restore`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
  },

  hardDeleteRecycleItem(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/erp/recycle-bin/${encodeURIComponent(id)}/hard`, {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
  },

  // Owned Inventory, Consignment Trust Stock & Farmer Advances
  getInventoryState() {
    return apiFetch<InventoryAndConsignmentState>('/api/inventory/state');
  },

  recordOwnedMovement(input: {
    warehouseId: string;
    itemId: string;
    movementType: 'PURCHASE_IN' | 'OWNED_SALE_OUT' | 'SALE_RETURN' | 'PURCHASE_RETURN' | 'STOCKTAKE_ADJUSTMENT';
    qty: number;
    unitCost?: number;
    salePrice?: number;
    valuationMethod?: 'MWAC' | 'FIFO';
    supplierId?: string;
    stocktakeDirection?: 'IN' | 'OUT';
    date?: string;
    idempotencyKey: string;
    referenceNo?: string;
    notes?: string;
    postJournal?: boolean;
  }) {
    return apiFetch<{
      movementId: string;
      balanceQtyAfter: number;
      avgCostAfter: number;
      totalCost: number;
      fifoCostTotal: number;
      valuationMethod: string;
      journalEntryId?: string;
      deduplicated: boolean;
    }>('/api/inventory/owned/movements', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  transferOwnedStock(input: {
    fromWarehouseId: string;
    toWarehouseId: string;
    itemId: string;
    qty: number;
    date?: string;
    idempotencyKey: string;
    notes?: string;
  }) {
    return apiFetch<{
      outMovementId: string;
      inMovementId: string;
      fromQtyAfter: number;
      toQtyAfter: number;
      fifoCostTotal: number;
    }>('/api/inventory/owned/transfer', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  createConsignmentLot(input: {
    warehouseId: string;
    supplierId: string;
    itemId: string;
    lotCode: string;
    receivedDate: string;
    receivedQty: number;
    commissionRate: number;
    invoiceId?: string;
  }) {
    return apiFetch<{ id: string; lotCode: string; remainingQty: number }>('/api/consignment/lots', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  recordConsignmentSale(input: {
    lotId: string;
    qty: number;
    salePrice: number;
    idempotencyKey: string;
    notes?: string;
  }) {
    return apiFetch<{
      movementId: string;
      lotRemainingAfter: number;
      grossAmount: number;
      commissionAmount: number;
      farmerNetDelta: number;
      deduplicated: boolean;
    }>('/api/consignment/sales', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  returnConsignmentToFarmer(input: {
    lotId: string;
    qty: number;
    idempotencyKey: string;
    notes?: string;
  }) {
    return apiFetch<{ movementId: string; lotRemainingAfter: number; deduplicated: boolean }>(
      '/api/consignment/returns',
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
  },

  recordConsignmentDamage(input: {
    lotId: string;
    qty: number;
    idempotencyKey: string;
    reason: string;
  }) {
    return apiFetch<{
      movementId: string;
      lotRemainingAfter: number;
      damagedQtyAfter: number;
      deduplicated: boolean;
    }>('/api/consignment/damage', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  listFarmerAdvances() {
    return apiFetch<{ advances: FarmerAdvance[] }>('/api/erp/advances');
  },

  createFarmerAdvance(input: {
    supplierId: string;
    advanceKind: 'cash' | 'in_kind';
    date: string;
    warehouseId?: string;
    itemId?: string;
    qty?: number;
    unitCost?: number;
    amount: number;
    currencyCode?: string;
    exchangeRate?: number;
    cashboxId?: string;
    notes?: string;
  }) {
    return apiFetch<{ advance: FarmerAdvance }>('/api/erp/advances', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  postFarmerAdvance(id: string) {
    return apiFetch<{ advance: FarmerAdvance; journalEntry: JournalEntry; voucher?: Voucher }>(
      `/api/erp/advances/${encodeURIComponent(id)}/post`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
  },

  // Offline Sync Replay & Persistent Audit Log
  replaySyncOperations(operations: SyncReplayOperationInput[]) {
    return apiFetch<{ results: SyncReplayResultItem[] }>('/api/sync/replay', {
      method: 'POST',
      body: JSON.stringify({ operations }),
    });
  },

  listSyncAuditLogs() {
    return apiFetch<{ logs: SyncAuditLogRecord[] }>('/api/sync/audit');
  },

  // Backups & Parity Diagnostics
  createEncryptedBackup(data?: unknown, passphrase?: string, name?: string, fromServer = false) {
    return apiFetch<{ snapshot: BackupSnapshot; backupFileContent: string }>('/api/backup/create', {
      method: 'POST',
      body: JSON.stringify({ data, passphrase, name, fromServer }),
    });
  },

  downloadBackupSnapshot(id: string) {
    return apiFetch<{ snapshot: BackupSnapshot; backupFileContent: string }>(
      `/api/backup/${encodeURIComponent(id)}/download`
    );
  },

  runScheduledBackup(force = true) {
    return apiFetch<{
      executed: boolean;
      snapshot?: BackupSnapshot;
      prunedCount: number;
      reason: string;
    }>('/api/backup/run-scheduled', {
      method: 'POST',
      body: JSON.stringify({ force }),
    });
  },

  verifyBackup(body: {
    payloadJson?: string;
    payload?: string;
    expectedChecksum?: string;
    encryptedEnvelope?: Record<string, unknown>;
    passphrase?: string;
  }) {
    return apiFetch<{
      valid: boolean;
      encryptedVerified?: boolean;
      checksum?: string;
      sizeBytes?: number;
    }>('/api/backup/verify', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  restoreBackup(body: {
    rawBackupJson?: string;
    encryptedEnvelope?: Record<string, unknown>;
    passphrase?: string;
    applyToDatabase?: boolean;
  }) {
    return apiFetch<{
      ok: boolean;
      companyId: string;
      checksum: string;
      safetyBackupId?: string;
      verification?: {
        trialBalanceBalanced: boolean;
        totalDebit: number;
        totalCredit: number;
        counts: Record<string, number>;
      };
      workspace?: WorkspaceSnapshot;
      data: unknown;
    }>('/api/backup/restore', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  checkMigrationParity(firestoreCounts: Record<string, number>) {
    return apiFetch<MigrationParityReport>('/api/migration/parity', {
      method: 'POST',
      body: JSON.stringify({ firestoreCounts }),
    });
  },

  // --- Commercial ERP: Unit Conversions, Warehouses/Locations, Stock Counts, Ownership Transfers ---
  listProductConversions(itemId?: string) {
    const q = itemId ? `?itemId=${encodeURIComponent(itemId)}` : '';
    return apiFetch<{ conversions: ProductUnitConversion[] }>(`/api/products/conversions${q}`);
  },

  upsertProductConversion(input: {
    id?: string;
    itemId: string;
    unitId?: string;
    unitName: string;
    conversionFactor: number;
    barcode?: string;
    defaultPurchasePrice?: number | null;
    defaultSalePrice?: number | null;
    isDefaultPurchase?: boolean;
    isDefaultSale?: boolean;
    isActive?: boolean;
  }) {
    return apiFetch<{ conversion: ProductUnitConversion }>('/api/products/conversions', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  listWarehousesAndLocations() {
    return apiFetch<{
      warehouses: InventoryWarehouse[];
      locations: WarehouseLocation[];
      locationBalances: Array<{
        id: string;
        warehouseId: string;
        locationId: string;
        itemId: string;
        qtyOnHand: number;
        reservedQty: number;
        damagedQty: number;
      }>;
    }>('/api/warehouses');
  },

  upsertWarehouse(input: Partial<InventoryWarehouse> & { branchId: string; code: string; name: string }) {
    return apiFetch<{ warehouse: InventoryWarehouse }>('/api/warehouses', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  upsertWarehouseLocation(input: {
    id?: string;
    warehouseId: string;
    code: string;
    name: string;
    zoneType: WarehouseLocation['zoneType'];
    isActive?: boolean;
  }) {
    return apiFetch<{ location: WarehouseLocation }>('/api/warehouse-locations', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  listInventoryReservations() {
    return apiFetch<{ reservations: InventoryReservationRecord[] }>('/api/inventory/reservations');
  },

  listStockCounts() {
    return apiFetch<{ stockCounts: StockCountRecord[] }>('/api/inventory/counts');
  },

  createStockCount(input: {
    date: string;
    warehouseId: string;
    ownershipScope: 'AGENCY_OWNED' | 'FARMER_CONSIGNMENT';
    countMode?: 'full' | 'partial' | 'cycle' | 'surprise' | 'periodic';
    notes?: string;
    itemIds?: string[];
  }) {
    return apiFetch<{ stockCount: StockCountRecord }>('/api/inventory/counts', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateStockCountLines(id: string, lines: Array<{ id: string; countedQty: number; reason?: string }>) {
    return apiFetch<{ stockCount: StockCountRecord }>(`/api/inventory/counts/${encodeURIComponent(id)}/lines`, {
      method: 'PUT',
      body: JSON.stringify({ lines }),
    });
  },

  postStockCount(id: string) {
    return apiFetch<{ stockCount: StockCountRecord }>(`/api/inventory/counts/${encodeURIComponent(id)}/post`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  listOwnershipTransfers() {
    return apiFetch<{ transfers: OwnershipTransferRecord[] }>('/api/inventory/ownership-transfers');
  },

  createOwnershipTransfer(input: {
    date: string;
    direction: 'CONSIGNMENT_TO_OWNED' | 'OWNED_TO_CONSIGNMENT';
    warehouseId: string;
    supplierId?: string;
    lotId?: string;
    notes?: string;
    lines: Array<{
      itemId: string;
      unitName?: string;
      qty: number;
      unitCost: number;
      lotId?: string;
      notes?: string;
    }>;
  }) {
    return apiFetch<{ transfer: OwnershipTransferRecord }>('/api/inventory/ownership-transfers', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  postOwnershipTransfer(id: string) {
    return apiFetch<{ transfer: OwnershipTransferRecord }>(
      `/api/inventory/ownership-transfers/${encodeURIComponent(id)}/post`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  },

  // --- Procurement Cycle ---
  listPurchaseRequests() {
    return apiFetch<{ purchaseRequests: PurchaseRequestRecord[] }>('/api/purchases/requests');
  },

  createPurchaseRequest(input: {
    date: string;
    neededDate?: string;
    warehouseId?: string;
    department?: string;
    notes?: string;
    submitImmediately?: boolean;
    lines: Array<{ itemId: string; unitName?: string; qty: number; estimatedPrice?: number; notes?: string }>;
  }) {
    return apiFetch<{ purchaseRequest: PurchaseRequestRecord }>('/api/purchases/requests', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  transitionPurchaseRequest(id: string, status: 'submitted' | 'approved' | 'rejected') {
    return apiFetch<{ purchaseRequest: PurchaseRequestRecord }>(
      `/api/purchases/requests/${encodeURIComponent(id)}/status`,
      { method: 'POST', body: JSON.stringify({ status }) }
    );
  },

  listPurchaseOrders() {
    return apiFetch<{ purchaseOrders: PurchaseOrderRecord[] }>('/api/purchases/orders');
  },

  createPurchaseOrder(input: {
    date: string;
    expectedDate?: string;
    supplierId: string;
    warehouseId: string;
    requestId?: string;
    currencyCode?: string;
    exchangeRate?: number;
    paymentTerms?: string;
    notes?: string;
    approveImmediately?: boolean;
    lines: Array<{
      itemId: string;
      unitName?: string;
      qty: number;
      unitPrice: number;
      discountAmount?: number;
      taxAmount?: number;
      notes?: string;
    }>;
  }) {
    return apiFetch<{ purchaseOrder: PurchaseOrderRecord }>('/api/purchases/orders', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  approvePurchaseOrder(id: string) {
    return apiFetch<{ purchaseOrder: PurchaseOrderRecord }>(
      `/api/purchases/orders/${encodeURIComponent(id)}/approve`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  },

  listGoodsReceipts() {
    return apiFetch<{ goodsReceipts: GoodsReceiptRecord[] }>('/api/purchases/receipts');
  },

  createGoodsReceipt(input: {
    date: string;
    supplierId: string;
    warehouseId: string;
    purchaseOrderId?: string;
    deliveryNoteNo?: string;
    notes?: string;
    postImmediately?: boolean;
    lines: Array<{
      purchaseOrderLineId?: string;
      itemId: string;
      locationId?: string;
      unitName?: string;
      receivedQty: number;
      acceptedQty: number;
      rejectedQty?: number;
      unitCost: number;
      batchNo?: string;
      expiryDate?: string;
      notes?: string;
    }>;
  }) {
    return apiFetch<{ goodsReceipt: GoodsReceiptRecord }>('/api/purchases/receipts', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  postGoodsReceipt(id: string) {
    return apiFetch<{ goodsReceipt: GoodsReceiptRecord }>(
      `/api/purchases/receipts/${encodeURIComponent(id)}/post`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  },

  listPurchaseInvoices() {
    return apiFetch<{ purchaseInvoices: PurchaseInvoiceRecord[] }>('/api/purchases/invoices');
  },

  createPurchaseInvoice(input: {
    date: string;
    dueDate?: string;
    vendorInvoiceNo?: string;
    supplierId: string;
    warehouseId: string;
    purchaseOrderId?: string;
    goodsReceiptId?: string;
    paymentType: 'cash' | 'credit' | 'mixed';
    cashboxId?: string;
    paidAmount?: number;
    currencyCode?: string;
    exchangeRate?: number;
    notes?: string;
    postImmediately?: boolean;
    lines: Array<{
      itemId: string;
      locationId?: string;
      goodsReceiptLineId?: string;
      unitName?: string;
      qty: number;
      unitPrice: number;
      discountAmount?: number;
      taxAmount?: number;
      allocatedExpense?: number;
      batchNo?: string;
      expiryDate?: string;
    }>;
    expenseAllocations?: Array<{
      expenseType: string;
      description?: string;
      amount: number;
      allocationMethod: 'value' | 'qty' | 'weight' | 'manual';
      capitalizeToInventory: boolean;
      creditAccountId?: string;
      cashboxId?: string;
    }>;
  }) {
    return apiFetch<{ purchaseInvoice: PurchaseInvoiceRecord }>('/api/purchases/invoices', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  postPurchaseInvoice(id: string) {
    return apiFetch<{ purchaseInvoice: PurchaseInvoiceRecord }>(
      `/api/purchases/invoices/${encodeURIComponent(id)}/post`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  },

  listPurchaseReturns() {
    return apiFetch<{ purchaseReturns: PurchaseReturnRecord[] }>('/api/purchases/returns');
  },

  createPurchaseReturn(input: {
    date: string;
    supplierId: string;
    warehouseId: string;
    purchaseInvoiceId?: string;
    settlementMode: 'credit_note' | 'cash_refund';
    cashboxId?: string;
    notes?: string;
    lines: Array<{
      itemId: string;
      locationId?: string;
      unitName?: string;
      qty: number;
      unitCost: number;
      reason?: string;
    }>;
  }) {
    return apiFetch<{ purchaseReturn: PurchaseReturnRecord }>('/api/purchases/returns', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  // --- Commercial Sales Cycle ---
  listSalesQuotations() {
    return apiFetch<{ quotations: SalesQuotationRecord[] }>('/api/sales/quotations');
  },

  createSalesQuotation(input: {
    date: string;
    validUntil?: string;
    customerId: string;
    warehouseId: string;
    currencyCode?: string;
    exchangeRate?: number;
    notes?: string;
    lines: Array<{ itemId: string; unitName?: string; qty: number; unitPrice: number; discountAmount?: number; taxAmount?: number }>;
  }) {
    return apiFetch<{ quotation: SalesQuotationRecord }>('/api/sales/quotations', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  approveSalesQuotation(id: string) {
    return apiFetch<{ quotation: SalesQuotationRecord }>(
      `/api/sales/quotations/${encodeURIComponent(id)}/approve`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  },

  listSalesOrders() {
    return apiFetch<{ salesOrders: SalesOrderRecord[] }>('/api/sales/orders');
  },

  createSalesOrder(input: {
    date: string;
    deliveryDate?: string;
    customerId: string;
    warehouseId: string;
    quotationId?: string;
    currencyCode?: string;
    exchangeRate?: number;
    paymentTerms?: string;
    reserveStock?: boolean;
    notes?: string;
    lines: Array<{
      itemId: string;
      locationId?: string;
      unitName?: string;
      qty: number;
      unitPrice: number;
      discountAmount?: number;
      taxAmount?: number;
    }>;
  }) {
    return apiFetch<{ salesOrder: SalesOrderRecord }>('/api/sales/orders', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  cancelSalesOrder(id: string) {
    return apiFetch<{ salesOrder: SalesOrderRecord }>(
      `/api/sales/orders/${encodeURIComponent(id)}/cancel`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  },

  listSalesDeliveries() {
    return apiFetch<{ deliveries: SalesDeliveryRecord[] }>('/api/sales/deliveries');
  },

  createSalesDelivery(input: {
    date: string;
    customerId: string;
    warehouseId: string;
    salesOrderId?: string;
    driverName?: string;
    notes?: string;
    lines: Array<{
      salesOrderLineId?: string;
      itemId: string;
      locationId?: string;
      unitName?: string;
      qty: number;
      batchNo?: string;
      expiryDate?: string;
    }>;
  }) {
    return apiFetch<{ delivery: SalesDeliveryRecord }>('/api/sales/deliveries', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  listCommercialInvoices() {
    return apiFetch<{ commercialInvoices: CommercialSalesInvoiceRecord[] }>('/api/sales/invoices');
  },

  createCommercialInvoice(input: {
    date: string;
    dueDate?: string;
    customerId: string;
    warehouseId: string;
    salesOrderId?: string;
    salesDeliveryId?: string;
    paymentType: 'cash' | 'credit' | 'mixed';
    cashboxId?: string;
    paidAmount?: number;
    commercialExpenses?: number;
    currencyCode?: string;
    exchangeRate?: number;
    notes?: string;
    postImmediately?: boolean;
    lines: Array<{
      itemId: string;
      locationId?: string;
      unitName?: string;
      qty: number;
      unitPrice: number;
      discountPercent?: number;
      discountAmount?: number;
      taxAmount?: number;
    }>;
  }) {
    return apiFetch<{ commercialInvoice: CommercialSalesInvoiceRecord }>('/api/sales/invoices', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  postCommercialInvoice(id: string) {
    return apiFetch<{ commercialInvoice: CommercialSalesInvoiceRecord }>(
      `/api/sales/invoices/${encodeURIComponent(id)}/post`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  },

  listSalesReturns() {
    return apiFetch<{ salesReturns: SalesReturnRecord[] }>('/api/sales/returns');
  },

  createSalesReturn(input: {
    date: string;
    customerId: string;
    warehouseId: string;
    commercialInvoiceId?: string;
    settlementMode: 'credit_note' | 'cash_refund';
    cashboxId?: string;
    notes?: string;
    lines: Array<{
      itemId: string;
      locationId?: string;
      condition: 'good' | 'damaged';
      unitName?: string;
      qty: number;
      unitPrice: number;
      unitCogs?: number;
      reason?: string;
    }>;
  }) {
    return apiFetch<{ salesReturn: SalesReturnRecord }>('/api/sales/returns', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  getCommercialReports(filters?: { fromDate?: string; toDate?: string; warehouseId?: string; itemId?: string }) {
    const params = new URLSearchParams();
    if (filters?.fromDate) params.set('fromDate', filters.fromDate);
    if (filters?.toDate) params.set('toDate', filters.toDate);
    if (filters?.warehouseId) params.set('warehouseId', filters.warehouseId);
    if (filters?.itemId) params.set('itemId', filters.itemId);
    const q = params.toString() ? `?${params.toString()}` : '';
    return apiFetch<{ report: any }>(`/api/reports/commercial${q}`);
  },
};
