import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { signInWithPopup, signOut, User } from 'firebase/auth';
import {
  INITIAL_ACCOUNT_GROUPS,
  INITIAL_BROKERS,
  INITIAL_CASHBOXES,
  INITIAL_CHART_OF_ACCOUNTS,
  INITIAL_CURRENCIES,
  INITIAL_CUSTOMERS,
  INITIAL_CUSTOMER_GROUPS,
  INITIAL_INVOICES,
  INITIAL_JOURNAL_ENTRIES,
  INITIAL_MEASURE_UNITS,
  INITIAL_PRODUCE_ITEMS,
  INITIAL_SUPPLIERS,
  INITIAL_SUPPLIER_GROUPS,
  INITIAL_VOUCHERS,
} from './data/seedData';
import {
  INITIAL_ACCOUNTING_PERIODS,
  INITIAL_BRANCHES,
  INITIAL_CASHBOX_SESSIONS,
  INITIAL_CASHBOX_TRANSFERS,
  INITIAL_COMPANIES,
  INITIAL_FISCAL_YEARS,
  INITIAL_MARKETING_CENTERS,
  INITIAL_POSTING_TEMPLATES,
  INITIAL_SETTLEMENTS,
  INITIAL_SYSTEM_SETTINGS,
} from './data/erpSeeds';
import {
  AccountGroup,
  AccountingPeriod,
  AppTab,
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
  CreditCustomer,
  Currency,
  CustomerGroup,
  ErpUserProfile,
  FarmerAdvance,
  FarmerSettlement,
  FarmerSupplier,
  FiscalYear,
  JournalEntry,
  MarketingCenter,
  MeasureUnit,
  PermissionKey,
  PostingTemplate,
  ProduceItem,
  RecordVersionSnapshot,
  RecycleBinItem,
  RoleCode,
  RoleDefinition,
  SupplierGroup,
  SyncQueueItem,
  SyncSessionLogEntry,
  SystemSettings,
  Voucher,
} from './types/accounting';
import {
  assertPeriodOpen,
  calculateCashboxBalances,
  generateCashboxTransferJournalEntry,
  generateInvoiceJournalEntry,
  generateReversalJournalEntry,
  generateSettlementJournalEntry,
  roundMoney,
  syncLinkedCustomerForSupplier,
} from './core/accountingEngine';
import { checkSeparationOfDuties, DEFAULT_ROLES, hasPermission } from './core/rbac';
import {
  invoiceValidationSchema,
  settlementValidationSchema,
  cashboxTransferValidationSchema,
} from './core/validationSchemas';
import { auth, googleProvider } from './services/firebaseClient';
import {
  clearErpAuthContext,
  erpApiClient,
  ErpApiError,
  getErpAuthToken,
  ServerSessionUser,
  setErpAuthContext,
} from './services/erpApiClient';
import type { WorkspaceSnapshot } from './repositories/contracts';
import type { WorkspaceSyncCollectionName } from './services/firestoreRepository';
import {
  clearOfflineQueue,
  clearSyncedQueueItems,
  deleteOfflineQueueItem,
  enqueueOfflineOperation,
  getOfflineQueue,
  loadOfflineSnapshot,
  markOfflineOperationRetry,
  resolveOfflineConflict,
  saveOfflineSnapshot,
  updateOfflineQueueItem,
} from './services/offlineDb';
import { TopNav } from './components/TopNav';
import { SidebarNav } from './components/SidebarNav';
import { ExecutiveDashboard } from './components/ExecutiveDashboard';
import { InvoiceWorkspace } from './components/InvoiceWorkspace';
import { InvoiceExpensesScreen } from './components/InvoiceExpensesScreen';
import { PartiesDirectory } from './components/PartiesDirectory';
import { InventoryConsignmentScreen } from './components/InventoryConsignmentScreen';
import { WarehousesLocationsScreen } from './components/commercial/WarehousesLocationsScreen';
import { ProcurementWorkspace } from './components/commercial/ProcurementWorkspace';
import { CommercialSalesWorkspace } from './components/commercial/CommercialSalesWorkspace';
import { StockCountsAndOwnershipScreen } from './components/commercial/StockCountsAndOwnershipScreen';
import { CommercialReportsCenter } from './components/commercial/CommercialReportsCenter';
import { ItemsScreen } from './components/ItemsScreen';
import { UnitsScreen } from './components/UnitsScreen';
import { CurrenciesScreen } from './components/CurrenciesScreen';
import { AccountGroupsScreen } from './components/AccountGroupsScreen';
import { CustomerGroupsScreen } from './components/CustomerGroupsScreen';
import { SupplierGroupsScreen } from './components/SupplierGroupsScreen';
import { ChartOfAccountsTree } from './components/ChartOfAccountsTree';
import { AccountsLedger } from './components/AccountsLedger';
import { PartyBalancesScreen } from './components/PartyBalancesScreen';
import { VouchersAndCashbox } from './components/VouchersAndCashbox';
import { SettlementsScreen } from './components/SettlementsScreen';
import { JournalEntriesWorkspace } from './components/JournalEntriesWorkspace';
import { AgencyReports } from './components/AgencyReports';
import { FinancialStatementsCenter } from './components/FinancialStatementsCenter';
import {
  AuditAndVersionsScreen,
  BackupsScreen,
  OrgManagementScreen,
  RecycleBinScreen,
  SystemSettingsScreen,
  UsersRolesScreen,
} from './components/EnterpriseAdminScreens';
import { SyncManagementScreen } from './components/SyncManagementScreen';
import { AuthGateModal } from './components/AuthGateModal';
import { OfflineIndicator, useOnlineStatus } from './components/PWAControls';
import { ShortcutsModal } from './components/ShortcutsModal';
import { subtractDaysIso } from './core/reportAnalytics';
import {
  dispatchShortcutAction,
  formatKeyboardEventToCombo,
  matchesShortcutCombo,
  normalizeShortcutOverrides,
  resolveShortcutMap,
  SHORTCUT_DEFINITIONS,
} from './utils/shortcuts';
import {
  loadThemePreferences,
  saveAndApplyThemePreferences,
  ThemePreferences,
} from './utils/themes';

const LEGACY_STORAGE_KEY = 'farmers_agency_accounting_v1';
const STORAGE_KEY = 'farmer_trust_erp_v2';

interface PersistedErpState {
  invoices: ConsignmentInvoice[];
  suppliers: FarmerSupplier[];
  customers: CreditCustomer[];
  vouchers: Voucher[];
  brokers: BrokerEmployee[];
  chartAccounts: ChartAccount[];
  produceItems: ProduceItem[];
  measureUnits: MeasureUnit[];
  currencies: Currency[];
  accountGroups: AccountGroup[];
  customerGroups: CustomerGroup[];
  supplierGroups: SupplierGroup[];
  journalEntries: JournalEntry[];
  companies: Company[];
  branches: Branch[];
  centers: MarketingCenter[];
  fiscalYears: FiscalYear[];
  periods: AccountingPeriod[];
  roles: RoleDefinition[];
  users: ErpUserProfile[];
  settlements: FarmerSettlement[];
  cashboxSessions: CashboxSession[];
  cashboxTransfers: CashboxTransfer[];
  postingTemplates: PostingTemplate[];
  auditLogs: AuditLogRecord[];
  recordVersions: RecordVersionSnapshot[];
  recycleBin: RecycleBinItem[];
  backups: BackupSnapshot[];
  settings: SystemSettings;
}

const DEFAULT_LOCAL_USERS: ErpUserProfile[] = [
  {
    uid: 'local-viewer',
    code: 'USR-001',
    displayName: 'مستخدم تشغيل محلي (عرض وإدخال)',
    email: 'viewer@farmertrust.local',
    phone: '',
    roleCode: 'sales_entry',
    companyId: 'comp-main',
    branchId: 'br-main',
    centerId: 'ctr-1',
    isActive: true,
  },
  {
    uid: 'local-accountant',
    code: 'USR-002',
    displayName: 'محاسب تشغيلي',
    email: 'accountant@farmertrust.local',
    phone: '',
    roleCode: 'senior_accountant',
    companyId: 'comp-main',
    branchId: 'br-main',
    centerId: 'ctr-1',
    isActive: true,
  },
  {
    uid: 'local-cashier',
    code: 'USR-003',
    displayName: 'أمين الصندوق',
    email: 'cashier@farmertrust.local',
    phone: '',
    roleCode: 'cashier',
    companyId: 'comp-main',
    branchId: 'br-main',
    centerId: 'ctr-1',
    isActive: true,
  },
];

function buildDefaultState(): PersistedErpState {
  return {
    invoices: INITIAL_INVOICES,
    suppliers: INITIAL_SUPPLIERS,
    customers: INITIAL_CUSTOMERS,
    vouchers: INITIAL_VOUCHERS,
    brokers: INITIAL_BROKERS,
    chartAccounts: INITIAL_CHART_OF_ACCOUNTS,
    produceItems: INITIAL_PRODUCE_ITEMS,
    measureUnits: INITIAL_MEASURE_UNITS,
    currencies: INITIAL_CURRENCIES,
    accountGroups: INITIAL_ACCOUNT_GROUPS,
    customerGroups: INITIAL_CUSTOMER_GROUPS,
    supplierGroups: INITIAL_SUPPLIER_GROUPS,
    journalEntries: INITIAL_JOURNAL_ENTRIES,
    companies: INITIAL_COMPANIES,
    branches: INITIAL_BRANCHES,
    centers: INITIAL_MARKETING_CENTERS,
    fiscalYears: INITIAL_FISCAL_YEARS,
    periods: INITIAL_ACCOUNTING_PERIODS,
    roles: DEFAULT_ROLES,
    users: DEFAULT_LOCAL_USERS,
    settlements: INITIAL_SETTLEMENTS,
    cashboxSessions: INITIAL_CASHBOX_SESSIONS,
    cashboxTransfers: INITIAL_CASHBOX_TRANSFERS,
    postingTemplates: INITIAL_POSTING_TEMPLATES,
    auditLogs: [],
    recordVersions: [],
    recycleBin: [],
    backups: [],
    settings: INITIAL_SYSTEM_SETTINGS,
  };
}

function hydratePartialState(parsed: Partial<PersistedErpState>): PersistedErpState {
  const def = buildDefaultState();
  const suppliersList = (
    Array.isArray(parsed.suppliers) && parsed.suppliers.length > 0
      ? parsed.suppliers
      : def.suppliers
  ).map((s) => {
    const seed = INITIAL_SUPPLIERS.find((x) => x.id === s.id);
    return {
      ...s,
      groupId: s.groupId ?? seed?.groupId,
      commissionRate: s.commissionRate !== undefined ? s.commissionRate : (seed?.commissionRate ?? null),
      enableSms: s.enableSms !== undefined ? s.enableSms : (seed?.enableSms ?? false),
      enableWhatsApp: s.enableWhatsApp !== undefined ? s.enableWhatsApp : (seed?.enableWhatsApp ?? false),
    };
  });

  const baseCustomersList: CreditCustomer[] = (
    Array.isArray(parsed.customers) && parsed.customers.length > 0
      ? parsed.customers
      : def.customers
  ).map((c): CreditCustomer => {
    const seed = INITIAL_CUSTOMERS.find((x) => x.id === c.id);
    return {
      ...c,
      groupId: c.groupId ?? seed?.groupId,
      subjectToFees: c.subjectToFees !== undefined ? c.subjectToFees : seed?.subjectToFees,
      feeAmount: c.feeAmount !== undefined ? c.feeAmount : (seed?.feeAmount ?? null),
      enableSms: c.enableSms !== undefined ? c.enableSms : (seed?.enableSms ?? false),
      enableWhatsApp: c.enableWhatsApp !== undefined ? c.enableWhatsApp : (seed?.enableWhatsApp ?? false),
    };
  });

  const customersList: CreditCustomer[] = suppliersList.reduce<CreditCustomer[]>(
    (acc, sup) => syncLinkedCustomerForSupplier(sup, acc),
    baseCustomersList
  );

  const brokersList = (
    Array.isArray(parsed.brokers) && parsed.brokers.length > 0 ? parsed.brokers : def.brokers
  ).map((b) => {
    const seed = INITIAL_BROKERS.find((x) => x.id === b.id);
    return {
      ...b,
      enableSms: b.enableSms !== undefined ? b.enableSms : (seed?.enableSms ?? false),
      enableWhatsApp: b.enableWhatsApp !== undefined ? b.enableWhatsApp : (seed?.enableWhatsApp ?? false),
    };
  });

  const coaList = (
    Array.isArray(parsed.chartAccounts) && parsed.chartAccounts.length > 0
      ? parsed.chartAccounts
      : def.chartAccounts
  ).map((a) => {
    if (a.groupId) return a;
    const seed = INITIAL_CHART_OF_ACCOUNTS.find((x) => x.id === a.id);
    return seed?.groupId ? { ...a, groupId: seed.groupId } : a;
  });

  const produceItemsList = (
    Array.isArray(parsed.produceItems) && parsed.produceItems.length > 0
      ? parsed.produceItems
      : def.produceItems
  ).map((it) => {
    const seed = INITIAL_PRODUCE_ITEMS.find((x) => x.id === it.id);
    return {
      ...it,
      subjectToFees: it.subjectToFees !== undefined ? it.subjectToFees : seed?.subjectToFees,
    };
  });

  return {
    invoices:
      Array.isArray(parsed.invoices) && parsed.invoices.length > 0 ? parsed.invoices : def.invoices,
    suppliers: suppliersList,
    customers: customersList,
    vouchers: Array.isArray(parsed.vouchers) ? parsed.vouchers : def.vouchers,
    brokers: brokersList,
    chartAccounts: coaList,
    produceItems: produceItemsList,
    measureUnits:
      Array.isArray(parsed.measureUnits) && parsed.measureUnits.length > 0
        ? parsed.measureUnits
        : def.measureUnits,
    currencies:
      Array.isArray(parsed.currencies) && parsed.currencies.length > 0
        ? parsed.currencies
        : def.currencies,
    accountGroups:
      Array.isArray(parsed.accountGroups) && parsed.accountGroups.length > 0
        ? parsed.accountGroups
        : def.accountGroups,
    customerGroups:
      Array.isArray(parsed.customerGroups) && parsed.customerGroups.length > 0
        ? parsed.customerGroups
        : def.customerGroups,
    supplierGroups:
      Array.isArray(parsed.supplierGroups) && parsed.supplierGroups.length > 0
        ? parsed.supplierGroups
        : def.supplierGroups,
    journalEntries:
      Array.isArray(parsed.journalEntries) && parsed.journalEntries.length > 0
        ? parsed.journalEntries
        : def.journalEntries,
    companies:
      Array.isArray(parsed.companies) && parsed.companies.length > 0
        ? parsed.companies
        : def.companies,
    branches:
      Array.isArray(parsed.branches) && parsed.branches.length > 0 ? parsed.branches : def.branches,
    centers:
      Array.isArray(parsed.centers) && parsed.centers.length > 0 ? parsed.centers : def.centers,
    fiscalYears:
      Array.isArray(parsed.fiscalYears) && parsed.fiscalYears.length > 0
        ? parsed.fiscalYears
        : def.fiscalYears,
    periods:
      Array.isArray(parsed.periods) && parsed.periods.length > 0 ? parsed.periods : def.periods,
    roles: Array.isArray(parsed.roles) && parsed.roles.length > 0 ? parsed.roles : def.roles,
    users: Array.isArray(parsed.users) && parsed.users.length > 0 ? parsed.users : def.users,
    settlements: Array.isArray(parsed.settlements) ? parsed.settlements : def.settlements,
    cashboxSessions:
      Array.isArray(parsed.cashboxSessions) && parsed.cashboxSessions.length > 0
        ? parsed.cashboxSessions
        : def.cashboxSessions,
    cashboxTransfers: Array.isArray(parsed.cashboxTransfers)
      ? parsed.cashboxTransfers
      : def.cashboxTransfers,
    postingTemplates:
      Array.isArray(parsed.postingTemplates) && parsed.postingTemplates.length > 0
        ? parsed.postingTemplates
        : def.postingTemplates,
    auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
    recordVersions: Array.isArray(parsed.recordVersions) ? parsed.recordVersions : [],
    recycleBin: Array.isArray(parsed.recycleBin) ? parsed.recycleBin : [],
    backups: Array.isArray(parsed.backups) ? parsed.backups : [],
    settings: parsed.settings ? { ...def.settings, ...parsed.settings } : def.settings,
  };
}

function loadSyncInitialState(): PersistedErpState {
  try {
    const rawV2 = localStorage.getItem(STORAGE_KEY);
    if (rawV2) {
      return hydratePartialState(JSON.parse(rawV2) as Partial<PersistedErpState>);
    }
    const rawV1 = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (rawV1) {
      return hydratePartialState(JSON.parse(rawV1) as Partial<PersistedErpState>);
    }
  } catch {
    // fallback
  }
  return buildDefaultState();
}

async function computeSha256Hex(text: string): Promise<string> {
  const encoded = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

const TAB_PERMISSION_MAP: Record<AppTab, PermissionKey> = {
  dashboard: 'dashboard.view',
  invoice: 'invoice.view',
  invoiceExpenses: 'settings.manage',
  directory: 'parties.manage',
  inventory: 'inventory.view',
  warehousesLocations: 'inventory.view',
  procurement: 'purchases.view',
  commercialSales: 'sales.view',
  stockCounts: 'inventory.view',
  ownershipTransfers: 'inventory.view',
  commercialReports: 'reports.view',
  items: 'masterdata.manage',
  units: 'masterdata.manage',
  currencies: 'masterdata.manage',
  accountGroups: 'masterdata.manage',
  customerGroups: 'masterdata.manage',
  supplierGroups: 'masterdata.manage',
  coa: 'coa.manage',
  ledger: 'reports.view',
  customerBalances: 'reports.view',
  supplierBalances: 'reports.view',
  vouchers: 'voucher.view',
  settlements: 'settlement.view',
  journalEntry: 'journal.view',
  journalReport: 'journal.view',
  reports: 'reports.view',
  financialStatements: 'reports.financial_statements',
  orgSettings: 'org.manage',
  usersRoles: 'users.manage',
  auditCenter: 'audit.view',
  recycleBin: 'recycle.manage',
  backups: 'backup.manage',
  syncCenter: 'sync.manage',
  systemSettings: 'settings.manage',
};

function mapSessionUserToProfile(u: ServerSessionUser): ErpUserProfile {
  return {
    uid: u.uid,
    code: u.code || (u.roleCode === 'super_admin' ? 'USR-ADMIN' : 'USR-ERP'),
    displayName: u.displayName || u.email,
    email: u.email,
    phone: '',
    roleCode: u.roleCode,
    companyId: u.companyId,
    branchId: u.branchId,
    centerId: u.centerId || 'ctr-1',
    isActive: true,
    lastLoginAt: new Date().toISOString(),
  };
}

export default function App() {
  const [initial] = useState<PersistedErpState>(() => loadSyncInitialState());
  const isOnline = useOnlineStatus();

  // Core + Enterprise state
  const [invoices, setInvoices] = useState<ConsignmentInvoice[]>(initial.invoices);
  const [suppliers, setSuppliers] = useState<FarmerSupplier[]>(initial.suppliers);
  const [customers, setCustomers] = useState<CreditCustomer[]>(initial.customers);
  const [vouchers, setVouchers] = useState<Voucher[]>(initial.vouchers);
  const [brokers, setBrokers] = useState<BrokerEmployee[]>(initial.brokers);
  const [chartAccounts, setChartAccounts] = useState<ChartAccount[]>(initial.chartAccounts);
  const [produceItems, setProduceItems] = useState<ProduceItem[]>(initial.produceItems);
  const [measureUnits, setMeasureUnits] = useState<MeasureUnit[]>(initial.measureUnits);
  const [currencies, setCurrencies] = useState<Currency[]>(initial.currencies);
  const [accountGroups, setAccountGroups] = useState<AccountGroup[]>(initial.accountGroups);
  const [customerGroups, setCustomerGroups] = useState<CustomerGroup[]>(initial.customerGroups);
  const [supplierGroups, setSupplierGroups] = useState<SupplierGroup[]>(initial.supplierGroups);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>(initial.journalEntries);

  const [companies, setCompanies] = useState<Company[]>(initial.companies);
  const [branches, setBranches] = useState<Branch[]>(initial.branches);
  const [centers, setCenters] = useState<MarketingCenter[]>(initial.centers);
  const [fiscalYears, setFiscalYears] = useState<FiscalYear[]>(initial.fiscalYears);
  const [periods, setPeriods] = useState<AccountingPeriod[]>(initial.periods);
  const [roles, setRoles] = useState<RoleDefinition[]>(initial.roles);
  const [users, setUsers] = useState<ErpUserProfile[]>(initial.users);
  const [cashboxes, setCashboxes] = useState<Cashbox[]>(INITIAL_CASHBOXES);
  const [settlements, setSettlements] = useState<FarmerSettlement[]>(initial.settlements);
  const [farmerAdvances, setFarmerAdvances] = useState<FarmerAdvance[]>([]);
  const [cashboxSessions, setCashboxSessions] = useState<CashboxSession[]>(initial.cashboxSessions);
  const [cashboxTransfers, setCashboxTransfers] = useState<CashboxTransfer[]>(initial.cashboxTransfers);
  const [postingTemplates, setPostingTemplates] = useState<PostingTemplate[]>(initial.postingTemplates);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>(initial.auditLogs);
  const [recordVersions, setRecordVersions] = useState<RecordVersionSnapshot[]>(initial.recordVersions);
  const [recycleBin, setRecycleBin] = useState<RecycleBinItem[]>(initial.recycleBin);
  const [backups, setBackups] = useState<BackupSnapshot[]>(initial.backups);
  const [settings, setSettings] = useState<SystemSettings>(initial.settings);

  // Auth & Sync state (Bearer token strictly kept in memory, never localStorage)
  const [authMode, setAuthMode] = useState<'cloud' | 'server' | 'offlineDemo' | null>(null);
  const [serverToken, setServerToken] = useState<string | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [currentUser, setCurrentUser] = useState<ErpUserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>([]);
  const [autoCloudSync, setAutoCloudSync] = useState<boolean>(() => {
    try {
      return localStorage.getItem('farmer_trust_auto_cloud_sync') !== '0';
    } catch {
      return true;
    }
  });
  const [isSyncingNow, setIsSyncingNow] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncLogs, setSyncLogs] = useState<SyncSessionLogEntry[]>([]);

  // Active navigation & workspace context
  const [activeCompanyId, setActiveCompanyId] = useState(initial.companies[0]?.id ?? 'comp-main');
  const [activeBranchId, setActiveBranchId] = useState(initial.branches[0]?.id ?? 'br-main');
  const [currentInvoiceId, setCurrentInvoiceId] = useState<string>(
    initial.invoices.find((i) => !i.isDeleted && i.refNo === 22785)?.id ??
      initial.invoices.find((i) => !i.isDeleted)?.id ??
      initial.invoices[0]?.id ??
      ''
  );
  const [activeTab, setActiveTab] = useState<AppTab>('invoice');
  const [isEditingInvoice, setIsEditingInvoice] = useState(false);
  const [preselectedVoucherDraft, setPreselectedVoucherDraft] = useState<{
    type: 'receipt' | 'payment';
    partyId: string;
    partyKind?: 'customer' | 'supplier' | 'broker';
  } | null>(null);
  const [preselectedLedgerTarget, setPreselectedLedgerTarget] = useState<{
    type: 'suppliers' | 'customers' | 'brokers' | 'general';
    partyId?: string;
    fromDate?: string;
    toDate?: string;
  } | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('farmer_trust_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [globalNotice, setGlobalNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [themePrefs, setThemePrefs] = useState<ThemePreferences>(() => loadThemePreferences());
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() =>
    saveAndApplyThemePreferences(loadThemePreferences())
  );
  const syncInFlightRef = useRef(false);
  const unsavedLocalJournalIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setIsDarkMode(saveAndApplyThemePreferences(themePrefs));
    if (themePrefs.colorMode !== 'system' || typeof window === 'undefined' || !window.matchMedia) {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      setIsDarkMode(saveAndApplyThemePreferences(themePrefs));
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [themePrefs]);

  const handleToggleColorMode = useCallback(() => {
    setThemePrefs((prev) => {
      const currentlyDark =
        prev.colorMode === 'dark' ||
        (prev.colorMode === 'system' &&
          typeof window !== 'undefined' &&
          window.matchMedia?.('(prefers-color-scheme: dark)').matches);
      return {
        ...prev,
        colorMode: currentlyDark ? 'light' : 'dark',
      };
    });
  }, []);

  const notify = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    setGlobalNotice({ kind, text });
  }, []);

  useEffect(() => {
    if (!globalNotice) return;
    const t = setTimeout(() => setGlobalNotice(null), 4500);
    return () => clearTimeout(t);
  }, [globalNotice]);

  const applyWorkspaceSnapshot = useCallback(
    (ws: WorkspaceSnapshot) => {
      if (Array.isArray(ws.companies) && ws.companies.length > 0) setCompanies(ws.companies);
      if (Array.isArray(ws.branches) && ws.branches.length > 0) setBranches(ws.branches);
      if (Array.isArray(ws.centers)) setCenters(ws.centers);
      if (Array.isArray(ws.fiscalYears) && ws.fiscalYears.length > 0) setFiscalYears(ws.fiscalYears);
      if (Array.isArray(ws.periods)) setPeriods(ws.periods);
      if (Array.isArray(ws.roles) && ws.roles.length > 0) setRoles(ws.roles);
      if (Array.isArray(ws.users) && ws.users.length > 0) setUsers(ws.users);
      if (Array.isArray(ws.cashboxes) && ws.cashboxes.length > 0) setCashboxes(ws.cashboxes);
      if (Array.isArray(ws.currencies) && ws.currencies.length > 0) setCurrencies(ws.currencies);
      if (Array.isArray(ws.accountGroups)) setAccountGroups(ws.accountGroups);
      if (Array.isArray(ws.customerGroups)) setCustomerGroups(ws.customerGroups);
      if (Array.isArray(ws.supplierGroups)) setSupplierGroups(ws.supplierGroups);
      if (Array.isArray(ws.chartAccounts) && ws.chartAccounts.length > 0) {
        setChartAccounts(ws.chartAccounts);
      }
      if (Array.isArray(ws.produceItems)) setProduceItems(ws.produceItems);
      if (Array.isArray(ws.measureUnits)) setMeasureUnits(ws.measureUnits);
      if (Array.isArray(ws.brokers)) setBrokers(ws.brokers);
      if (Array.isArray(ws.suppliers)) setSuppliers(ws.suppliers);
      if (Array.isArray(ws.customers)) setCustomers(ws.customers);
      if (Array.isArray(ws.invoices)) setInvoices(ws.invoices);
      if (Array.isArray(ws.vouchers)) setVouchers(ws.vouchers);
      if (Array.isArray(ws.journalEntries)) setJournalEntries(ws.journalEntries);
      if (Array.isArray(ws.cashboxSessions)) setCashboxSessions(ws.cashboxSessions);
      if (Array.isArray(ws.cashboxTransfers)) setCashboxTransfers(ws.cashboxTransfers);
      if (Array.isArray(ws.settlements)) setSettlements(ws.settlements);
      if (Array.isArray(ws.postingTemplates) && ws.postingTemplates.length > 0) {
        setPostingTemplates(ws.postingTemplates);
      }
      if (Array.isArray(ws.auditLogs)) setAuditLogs(ws.auditLogs);
      if (Array.isArray(ws.recordVersions)) setRecordVersions(ws.recordVersions);
      if (Array.isArray(ws.recycleBin)) setRecycleBin(ws.recycleBin);
      if (Array.isArray(ws.backups)) setBackups(ws.backups);
      if (ws.settings) {
        setSettings((prev) => ({
          ...prev,
          ...ws.settings,
          themeId: prev.themeId,
          colorMode: prev.colorMode,
          eyeComfortFilter: prev.eyeComfortFilter,
        }));
      }
      setLastSyncAt(new Date().toISOString());
    },
    []
  );

  const hydrateFromPostgres = useCallback(
    async (companyId?: string, branchId?: string): Promise<WorkspaceSnapshot | null> => {
      const targetCompany = companyId ?? activeCompanyId;
      const targetBranch = branchId ?? activeBranchId;
      setErpAuthContext({ companyId: targetCompany, branchId: targetBranch });
      const [{ workspace }, advancesRes] = await Promise.all([
        erpApiClient.fetchWorkspace({
          companyId: targetCompany,
          branchId: targetBranch,
        }),
        erpApiClient.listFarmerAdvances().catch(() => null),
      ]);
      applyWorkspaceSnapshot(workspace);
      if (advancesRes?.advances) {
        setFarmerAdvances(advancesRes.advances);
      }
      return workspace;
    },
    [activeBranchId, activeCompanyId, applyWorkspaceSnapshot]
  );

  // Startup hydration: restore PostgreSQL cookie session + authoritative workspace
  useEffect(() => {
    let mounted = true;
    (async () => {
      const q = await getOfflineQueue();
      if (mounted) setSyncQueue(q);

      try {
        const { user } = await erpApiClient.getCurrentSession();
        if (!mounted) return;
        setErpAuthContext({ companyId: user.companyId, branchId: user.branchId });
        setActiveCompanyId(user.companyId);
        setActiveBranchId(user.branchId);
        setCurrentUser(mapSessionUserToProfile(user));
        setAuthMode(user.authProvider === 'firebase' ? 'cloud' : 'server');

        const [{ workspace }, advancesRes] = await Promise.all([
          erpApiClient.fetchWorkspace({
            companyId: user.companyId,
            branchId: user.branchId,
          }),
          erpApiClient.listFarmerAdvances().catch(() => null),
        ]);
        if (!mounted) return;
        applyWorkspaceSnapshot(workspace);
        if (advancesRes?.advances) {
          setFarmerAdvances(advancesRes.advances);
        }
      } catch {
        // Not authenticated yet — load IndexedDB cache only as fallback preview base
        const idbSnap = await loadOfflineSnapshot<Partial<PersistedErpState>>(STORAGE_KEY);
        if (mounted && idbSnap && Array.isArray(idbSnap.invoices) && idbSnap.invoices.length > 0) {
          const h = hydratePartialState(idbSnap);
          setInvoices(h.invoices);
          setSuppliers(h.suppliers);
          setCustomers(h.customers);
          setVouchers(h.vouchers);
          setBrokers(h.brokers);
          setChartAccounts(h.chartAccounts);
          setProduceItems(h.produceItems);
          setMeasureUnits(h.measureUnits);
          setCurrencies(h.currencies);
          setAccountGroups(h.accountGroups);
          setCustomerGroups(h.customerGroups);
          setSupplierGroups(h.supplierGroups);
          setJournalEntries(h.journalEntries);
          setCompanies(h.companies);
          setBranches(h.branches);
          setCenters(h.centers);
          setPeriods(h.periods);
          setRoles(h.roles);
          setUsers(h.users);
          setSettlements(h.settlements);
          setCashboxSessions(h.cashboxSessions);
          setCashboxTransfers(h.cashboxTransfers);
          setAuditLogs(h.auditLogs);
          setRecordVersions(h.recordVersions);
          setRecycleBin(h.recycleBin);
          setBackups(h.backups);
          setSettings(h.settings);
        }
      } finally {
        if (mounted) setAuthLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [applyWorkspaceSnapshot]);

  const snapshotPayload = useMemo<PersistedErpState>(
    () => ({
      invoices,
      suppliers,
      customers,
      vouchers,
      brokers,
      chartAccounts,
      produceItems,
      measureUnits,
      currencies,
      accountGroups,
      customerGroups,
      supplierGroups,
      journalEntries,
      companies,
      branches,
      centers,
      fiscalYears,
      periods,
      roles,
      users,
      settlements,
      cashboxSessions,
      cashboxTransfers,
      postingTemplates,
      auditLogs,
      recordVersions,
      recycleBin,
      backups,
      settings,
    }),
    [
      accountGroups,
      auditLogs,
      backups,
      branches,
      brokers,
      cashboxSessions,
      cashboxTransfers,
      centers,
      chartAccounts,
      companies,
      currencies,
      customerGroups,
      customers,
      fiscalYears,
      invoices,
      journalEntries,
      measureUnits,
      periods,
      postingTemplates,
      produceItems,
      recordVersions,
      recycleBin,
      roles,
      settings,
      settlements,
      supplierGroups,
      suppliers,
      users,
      vouchers,
    ]
  );

  // Persist to IndexedDB & localStorage continuously
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshotPayload));
    } catch {
      // Ignore quota errors
    }
    void saveOfflineSnapshot(STORAGE_KEY, snapshotPayload);
  }, [snapshotPayload]);

  const appendSyncLog = useCallback((entry: Omit<SyncSessionLogEntry, 'id' | 'timestamp'>) => {
    setSyncLogs((prev) =>
      [
        {
          ...entry,
          id: `slog-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          timestamp: new Date().toISOString(),
        },
        ...prev,
      ].slice(0, 60)
    );
  }, []);

  const handleToggleAutoCloudSync = useCallback((enabled: boolean) => {
    setAutoCloudSync(enabled);
    try {
      localStorage.setItem('farmer_trust_auto_cloud_sync', enabled ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const syncCollectionCounts = useMemo(
    () => ({
      invoices: {
        active: invoices.filter((x) => !x.isDeleted).length,
        deleted: invoices.filter((x) => Boolean(x.isDeleted)).length,
        total: invoices.length,
      },
      suppliers: {
        active: suppliers.filter((x) => !x.isDeleted).length,
        deleted: suppliers.filter((x) => Boolean(x.isDeleted)).length,
        total: suppliers.length,
      },
      customers: {
        active: customers.filter((x) => !x.isDeleted).length,
        deleted: customers.filter((x) => Boolean(x.isDeleted)).length,
        total: customers.length,
      },
      vouchers: {
        active: vouchers.filter((x) => !x.isDeleted).length,
        deleted: vouchers.filter((x) => Boolean(x.isDeleted)).length,
        total: vouchers.length,
      },
      journalEntries: {
        active: journalEntries.filter((x) => !x.isDeleted).length,
        deleted: journalEntries.filter((x) => Boolean(x.isDeleted)).length,
        total: journalEntries.length,
      },
      settlements: {
        active: settlements.filter((x) => !x.isDeleted).length,
        deleted: settlements.filter((x) => Boolean(x.isDeleted)).length,
        total: settlements.length,
      },
    }),
    [customers, invoices, journalEntries, settlements, suppliers, vouchers]
  );

  const replaySingleQueueItem = useCallback(async (item: SyncQueueItem): Promise<void> => {
    const p = item.payload;
    if (item.entityType === 'invoice') {
      if (item.actionType === 'upsert') {
        await erpApiClient.saveInvoice(p as unknown as ConsignmentInvoice);
      } else {
        await erpApiClient.softDeleteInvoice(item.entityId);
      }
    } else if (item.entityType === 'supplier') {
      if (item.actionType === 'upsert') {
        await erpApiClient.upsertSupplier(p as unknown as FarmerSupplier);
      } else {
        await erpApiClient.softDeleteSupplier(item.entityId);
      }
    } else if (item.entityType === 'customer') {
      if (item.actionType === 'upsert') {
        await erpApiClient.upsertCustomer(p as unknown as CreditCustomer);
      } else {
        await erpApiClient.softDeleteCustomer(item.entityId);
      }
    } else if (item.entityType === 'broker') {
      if (item.actionType === 'upsert') {
        await erpApiClient.upsertBroker(p as unknown as BrokerEmployee);
      } else {
        await erpApiClient.softDeleteBroker(item.entityId);
      }
    } else if (item.entityType === 'voucherBatch') {
      if (item.actionType === 'upsert' && Array.isArray(p.lines)) {
        await erpApiClient.saveVoucherBatch(p.lines as Voucher[]);
      } else if (item.actionType === 'soft_delete') {
        await erpApiClient.softDeleteVoucherBatch(item.entityId);
      }
    } else if (item.entityType === 'voucher' && item.actionType === 'soft_delete') {
      await erpApiClient.softDeleteVoucher(item.entityId);
    } else if (item.entityType === 'journalEntry') {
      if (item.actionType === 'upsert') {
        await erpApiClient.upsertJournalEntry(p as unknown as JournalEntry);
      } else {
        await erpApiClient.softDeleteJournalEntry(item.entityId);
      }
    } else if (item.entityType === 'settlement' && item.actionType === 'upsert') {
      await erpApiClient.createSettlement(
        p as unknown as Omit<FarmerSettlement, 'id' | 'settlementNo' | 'status'>
      );
    } else if (item.entityType === 'item') {
      if (item.actionType === 'upsert') await erpApiClient.upsertItem(p as unknown as ProduceItem);
      else await erpApiClient.softDeleteItem(item.entityId);
    } else if (item.entityType === 'unit') {
      if (item.actionType === 'upsert') await erpApiClient.upsertUnit(p as unknown as MeasureUnit);
      else await erpApiClient.softDeleteUnit(item.entityId);
    } else if (item.entityType === 'currency') {
      if (item.actionType === 'upsert') await erpApiClient.upsertCurrency(p as unknown as Currency);
      else await erpApiClient.deleteCurrency(item.entityId);
    } else if (item.entityType === 'chartAccount') {
      if (item.actionType === 'upsert') {
        await erpApiClient.upsertChartAccount(p as unknown as ChartAccount);
      } else {
        await erpApiClient.deleteChartAccount(item.entityId);
      }
    } else if (item.entityType === 'settings') {
      await erpApiClient.updateSettings(p as unknown as SystemSettings);
    }
  }, []);

  const syncQueueToPostgres = useCallback(
    async (manualTrigger = false) => {
      if ((authMode !== 'server' && authMode !== 'cloud') || !isOnline) {
        if (manualTrigger) {
          notify('المزامنة مع PostgreSQL تتطلب اتصالاً نشطاً بالخادم وجلسة مصادقة.', 'err');
        }
        return;
      }
      if (syncInFlightRef.current) return;
      syncInFlightRef.current = true;
      setIsSyncingNow(true);
      const started = performance.now();
      try {
        const currentQueue = await getOfflineQueue();
        const nowMs = Date.now();
        const pending = currentQueue.filter((q) => {
          if (q.status === 'synced' || q.status === 'conflict') return false;
          if (!manualTrigger && q.nextRetryAt && new Date(q.nextRetryAt).getTime() > nowMs) {
            return false;
          }
          return true;
        });
        let processed = 0;
        let failedCount = 0;

        for (const qItem of pending) {
          try {
            await replaySingleQueueItem(qItem);
            await deleteOfflineQueueItem(qItem.id);
            processed += 1;
          } catch (err) {
            failedCount += 1;
            const msg = err instanceof Error ? err.message : 'فشل إرسال العملية للخادم';
            const isConflict = err instanceof ErpApiError && err.status === 409;
            await markOfflineOperationRetry(qItem.id, msg, { isConflict });
          }
        }

        await hydrateFromPostgres(activeCompanyId, activeBranchId);
        setSyncQueue(await getOfflineQueue());
        setLastSyncAt(new Date().toISOString());

        const durationMs = Math.round(performance.now() - started);
        if (manualTrigger || processed > 0 || failedCount > 0) {
          appendSyncLog({
            direction: 'push',
            scope: 'مزامنة الطابور وتحديث PostgreSQL',
            durationMs,
            outcome: failedCount === 0 ? 'success' : processed > 0 ? 'partial' : 'error',
            details:
              pending.length === 0
                ? 'تمت مزامنة وتحديث كافة البيانات مباشرة من PostgreSQL'
                : `تم إرسال ${processed} عملية وتبقى ${failedCount} عملية معلقة`,
          });
        }
        if (manualTrigger) {
          notify(
            failedCount === 0
              ? 'تمت مزامنة وتحديث جميع البيانات مع PostgreSQL بنجاح.'
              : `تمت معالجة ${processed} عملية مع وجود ${failedCount} أخطاء في الطابور.`,
            failedCount === 0 ? 'ok' : 'err'
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'تعذر الاتصال بخادم PostgreSQL';
        appendSyncLog({
          direction: 'push',
          scope: 'مزامنة PostgreSQL',
          durationMs: Math.round(performance.now() - started),
          outcome: 'error',
          details: msg,
        });
        if (manualTrigger) notify(msg, 'err');
      } finally {
        syncInFlightRef.current = false;
        setIsSyncingNow(false);
      }
    },
    [
      activeBranchId,
      activeCompanyId,
      appendSyncLog,
      authMode,
      hydrateFromPostgres,
      isOnline,
      notify,
      replaySingleQueueItem,
    ]
  );

  const handlePushSingleCollection = useCallback(
    async (col: WorkspaceSyncCollectionName) => {
      if ((authMode !== 'server' && authMode !== 'cloud') || !isOnline) {
        notify('المزامنة تتطلب اتصالاً نشطاً وجلسة موثقة مع PostgreSQL.', 'err');
        return;
      }
      setIsSyncingNow(true);
      const started = performance.now();
      try {
        await syncQueueToPostgres(false);
        appendSyncLog({
          direction: 'push',
          scope: col,
          durationMs: Math.round(performance.now() - started),
          outcome: 'success',
          details: `تم التحقق ومزامنة عمليات (${col}) مع PostgreSQL`,
        });
        notify(`تمت مطابقة (${col}) مع قاعدة بيانات PostgreSQL بنجاح.`);
      } finally {
        setIsSyncingNow(false);
      }
    },
    [appendSyncLog, authMode, isOnline, notify, syncQueueToPostgres]
  );

  const handlePullSingleCollection = useCallback(
    async (col: WorkspaceSyncCollectionName) => {
      if ((authMode !== 'server' && authMode !== 'cloud') || !isOnline) {
        notify('التحديث من الخادم يتطلب اتصالاً نشطاً وجلسة مصادقة.', 'err');
        return;
      }
      setIsSyncingNow(true);
      const started = performance.now();
      try {
        await hydrateFromPostgres(activeCompanyId, activeBranchId);
        appendSyncLog({
          direction: 'pull',
          scope: col,
          durationMs: Math.round(performance.now() - started),
          outcome: 'success',
          details: `تم تحديث (${col}) من قاعدة بيانات PostgreSQL الرئيسية`,
        });
        notify(`تم تحديث بيانات (${col}) من PostgreSQL بنجاح.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'فشل التحديث من PostgreSQL';
        appendSyncLog({
          direction: 'pull',
          scope: col,
          durationMs: Math.round(performance.now() - started),
          outcome: 'error',
          details: msg,
        });
        notify(msg, 'err');
      } finally {
        setIsSyncingNow(false);
      }
    },
    [activeBranchId, activeCompanyId, appendSyncLog, authMode, hydrateFromPostgres, isOnline, notify]
  );

  const handlePullAllFromServer = useCallback(async () => {
    if ((authMode !== 'server' && authMode !== 'cloud') || !isOnline) {
      notify('التحديث يتطلب اتصالاً نشطاً بالخادم وجلسة مصادقة.', 'err');
      return;
    }
    setIsSyncingNow(true);
    const started = performance.now();
    try {
      await hydrateFromPostgres(activeCompanyId, activeBranchId);
      appendSyncLog({
        direction: 'pull',
        scope: 'كافة جداول مساحة العمل (PostgreSQL)',
        durationMs: Math.round(performance.now() - started),
        outcome: 'success',
        details: 'تم تحديث كافة السجلات والقيود والإعدادات من PostgreSQL',
      });
      notify('تم تحديث جميع البيانات من قاعدة بيانات PostgreSQL بنجاح.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر التحديث من PostgreSQL';
      appendSyncLog({
        direction: 'pull',
        scope: 'PostgreSQL',
        durationMs: Math.round(performance.now() - started),
        outcome: 'error',
        details: msg,
      });
      notify(msg, 'err');
    } finally {
      setIsSyncingNow(false);
    }
  }, [activeBranchId, activeCompanyId, appendSyncLog, authMode, hydrateFromPostgres, isOnline, notify]);

  const handleRetryQueueItem = useCallback(
    async (item: SyncQueueItem) => {
      if ((authMode !== 'server' && authMode !== 'cloud') || !isOnline) {
        notify('إعادة الإرسال تتطلب اتصالاً نشطاً وجلسة موثقة مع الخادم.', 'err');
        return;
      }
      const started = performance.now();
      await updateOfflineQueueItem({ ...item, status: 'syncing' });
      setSyncQueue(await getOfflineQueue());
      try {
        await replaySingleQueueItem(item);
        await deleteOfflineQueueItem(item.id);
        await hydrateFromPostgres(activeCompanyId, activeBranchId);
        setSyncQueue(await getOfflineQueue());
        appendSyncLog({
          direction: 'queue_retry',
          scope: item.summary,
          durationMs: Math.round(performance.now() - started),
          outcome: 'success',
          details: 'تمت إعادة إرسال العملية المعلقة وحفظها في PostgreSQL',
        });
        notify('تمت مزامنة العملية المعلقة مع PostgreSQL بنجاح.');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'فشلت إعادة الإرسال للخادم';
        const isConflict = err instanceof ErpApiError && err.status === 409;
        await markOfflineOperationRetry(item.id, msg, { isConflict });
        setSyncQueue(await getOfflineQueue());
        appendSyncLog({
          direction: 'queue_retry',
          scope: item.summary,
          durationMs: Math.round(performance.now() - started),
          outcome: isConflict ? 'conflict' : 'error',
          details: msg,
        });
        notify(msg, 'err');
      }
    },
    [
      activeBranchId,
      activeCompanyId,
      appendSyncLog,
      authMode,
      hydrateFromPostgres,
      isOnline,
      notify,
      replaySingleQueueItem,
    ]
  );

  const handleResolveConflict = useCallback(
    async (item: SyncQueueItem, strategy: 'accept_server' | 'rebase_local') => {
      if ((authMode !== 'server' && authMode !== 'cloud') || !isOnline) {
        notify('معالجة التعارض تتطلب اتصالاً نشطاً وجلسة موثقة مع PostgreSQL.', 'err');
        return;
      }
      const started = performance.now();
      const updated = await resolveOfflineConflict(item.id, strategy);
      if (strategy === 'accept_server') {
        await hydrateFromPostgres(activeCompanyId, activeBranchId);
        setSyncQueue(await getOfflineQueue());
        appendSyncLog({
          direction: 'conflict_resolved',
          scope: item.summary,
          durationMs: Math.round(performance.now() - started),
          outcome: 'success',
          details: 'تم اعتماد نسخة الخادم وإسقاط المسودة المتعارضة من الطابور',
        });
        notify('تم اعتماد نسخة قاعدة البيانات الرئيسية وإغلاق التعارض.');
        return;
      }
      if (updated) {
        await handleRetryQueueItem(updated);
      }
    },
    [
      activeBranchId,
      activeCompanyId,
      appendSyncLog,
      authMode,
      handleRetryQueueItem,
      hydrateFromPostgres,
      isOnline,
      notify,
    ]
  );

  const handleRetryAllQueue = useCallback(async () => {
    await syncQueueToPostgres(true);
  }, [syncQueueToPostgres]);

  const handleDeleteQueueItem = useCallback(
    async (id: string) => {
      await deleteOfflineQueueItem(id);
      setSyncQueue(await getOfflineQueue());
      notify('تم حذف العنصر من طابور المزامنة.');
    },
    [notify]
  );

  const handleClearQueue = useCallback(
    async (mode: 'synced' | 'all') => {
      if (mode === 'synced') {
        await clearSyncedQueueItems();
      } else {
        await clearOfflineQueue('all');
      }
      setSyncQueue(await getOfflineQueue());
      notify(mode === 'synced' ? 'تم تنظيف العناصر المكتملة من الطابور.' : 'تم تفريغ طابور المزامنة بالكامل.');
    },
    [notify]
  );

  // Auto-replay offline queue when connectivity returns
  useEffect(() => {
    if ((authMode !== 'server' && authMode !== 'cloud') || !autoCloudSync || !isOnline) return;
    if (!syncQueue.some((q) => q.status === 'pending' || q.status === 'failed')) return;
    const timer = setTimeout(() => {
      void syncQueueToPostgres(false);
    }, 2000);
    return () => clearTimeout(timer);
  }, [authMode, autoCloudSync, isOnline, syncQueue, syncQueueToPostgres]);

  // Visible active (non-deleted & tenant-scoped) entity lists for operational screens
  const inActiveCompany = useCallback(
    (companyId?: string) => (companyId ?? 'comp-main') === activeCompanyId,
    [activeCompanyId]
  );
  const inActiveBranch = useCallback(
    (branchId?: string) => !branchId || branchId === activeBranchId,
    [activeBranchId]
  );

  const activeInvoices = useMemo(
    () => invoices.filter((i) => !i.isDeleted && inActiveCompany(i.companyId) && inActiveBranch(i.branchId)),
    [inActiveBranch, inActiveCompany, invoices]
  );
  const activeSuppliers = useMemo(
    () => suppliers.filter((s) => !s.isDeleted && inActiveCompany(s.companyId) && inActiveBranch(s.branchId)),
    [inActiveBranch, inActiveCompany, suppliers]
  );
  const activeCustomers = useMemo(
    () => customers.filter((c) => !c.isDeleted && inActiveCompany(c.companyId) && inActiveBranch(c.branchId)),
    [customers, inActiveBranch, inActiveCompany]
  );
  const activeBrokers = useMemo(
    () => brokers.filter((b) => !b.isDeleted && inActiveCompany(b.companyId) && inActiveBranch(b.branchId)),
    [brokers, inActiveBranch, inActiveCompany]
  );
  const activeVouchers = useMemo(
    () => vouchers.filter((v) => !v.isDeleted && inActiveCompany(v.companyId) && inActiveBranch(v.branchId)),
    [inActiveBranch, inActiveCompany, vouchers]
  );
  const activeChartAccounts = chartAccounts;
  const activeProduceItems = useMemo(() => produceItems.filter((p) => !p.isDeleted), [produceItems]);
  const activeMeasureUnits = useMemo(() => measureUnits.filter((u) => !u.isDeleted), [measureUnits]);
  const activeCurrencies = currencies;
  const activeJournalEntries = useMemo(
    () => journalEntries.filter((j) => !j.isDeleted && inActiveCompany(j.companyId) && inActiveBranch(j.branchId)),
    [inActiveBranch, inActiveCompany, journalEntries]
  );
  const activeSettlements = useMemo(
    () => settlements.filter((s) => inActiveCompany(s.companyId) && inActiveBranch(s.branchId)),
    [inActiveBranch, inActiveCompany, settlements]
  );
  const activeCashboxSessions = useMemo(
    () => cashboxSessions.filter((s) => inActiveCompany(s.companyId) && inActiveBranch(s.branchId)),
    [cashboxSessions, inActiveBranch, inActiveCompany]
  );
  const activeCashboxTransfers = useMemo(
    () => cashboxTransfers.filter((t) => inActiveCompany(t.companyId) && inActiveBranch(t.branchId)),
    [cashboxTransfers, inActiveBranch, inActiveCompany]
  );

  // Ensure currentInvoiceId stays valid
  useEffect(() => {
    if (activeInvoices.length > 0 && !activeInvoices.some((i) => i.id === currentInvoiceId)) {
      setCurrentInvoiceId(activeInvoices[activeInvoices.length - 1].id);
    }
  }, [activeInvoices, currentInvoiceId]);

  // Helpers: RBAC + Audit + Versioning + Offline Guard
  const can = useCallback(
    (perm: PermissionKey) => hasPermission(currentUser, roles, perm),
    [currentUser, roles]
  );

  const canAccessTab = useCallback(
    (tab: AppTab) => can(TAB_PERMISSION_MAP[tab]),
    [can]
  );

  const recordAudit = useCallback(
    (
      action: string,
      entityType: string,
      entityId: string,
      summary: string,
      beforeObj?: unknown,
      afterObj?: unknown
    ) => {
      const actor = currentUser ?? DEFAULT_LOCAL_USERS[0];
      const entry: AuditLogRecord = {
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        companyId: activeCompanyId,
        actorUid: actor.uid,
        actorName: actor.displayName,
        actorRole: actor.roleCode,
        action,
        entityType,
        entityId,
        summary,
        beforeSnapshot: beforeObj ? (JSON.parse(JSON.stringify(beforeObj)) as Record<string, unknown>) : undefined,
        afterSnapshot: afterObj ? (JSON.parse(JSON.stringify(afterObj)) as Record<string, unknown>) : undefined,
        createdAt: new Date().toISOString(),
      };
      setAuditLogs((prev) => [entry, ...prev].slice(0, 500));

      if (afterObj && ['update', 'post', 'reverse', 'approve'].includes(action)) {
        const snap: RecordVersionSnapshot = {
          id: `ver-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          entityType,
          entityId,
          version: recordVersions.filter((v) => v.entityId === entityId).length + 1,
          snapshot: JSON.parse(JSON.stringify(afterObj)) as Record<string, unknown>,
          createdBy: actor.displayName,
          createdAt: new Date().toISOString(),
          summary,
        };
        setRecordVersions((prev) => [snap, ...prev].slice(0, 300));
      }
    },
    [activeCompanyId, currentUser, recordVersions]
  );

  const runServerMutation = useCallback(
    async <T,>(opts: {
      action: () => Promise<T>;
      onSuccess?: (result: T) => void;
      rollback?: () => void;
      queueOp?: {
        actionType: 'upsert' | 'soft_delete';
        entityType: string;
        entityId: string;
        summary: string;
        payload: Record<string, unknown>;
      };
    }): Promise<boolean> => {
      if (authMode !== 'server' && authMode !== 'cloud') return true;
      try {
        const res = await opts.action();
        setLastSyncAt(new Date().toISOString());
        opts.onSuccess?.(res);
        return true;
      } catch (err) {
        if (err instanceof ErpApiError) {
          if (opts.rollback) opts.rollback();
          else void hydrateFromPostgres(activeCompanyId, activeBranchId).catch(() => {});
          notify(err.message, 'err');
          return false;
        }
        // Network failure -> queue draft/master change if allowed
        const msg = err instanceof Error ? err.message : 'تعذر الاتصال بالخادم';
        if (opts.queueOp && settings.allowOfflineDrafts) {
          await enqueueOfflineOperation({
            id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            idempotencyKey: `${opts.queueOp.entityType}:${opts.queueOp.entityId}:${Date.now()}`,
            actionType: opts.queueOp.actionType,
            entityType: opts.queueOp.entityType,
            entityId: opts.queueOp.entityId,
            summary: opts.queueOp.summary,
            payload: opts.queueOp.payload,
            status: 'pending',
            createdAt: new Date().toISOString(),
            lastError: msg,
          });
          setSyncQueue(await getOfflineQueue());
          notify('تم الحفظ محلياً وجدولة العملية لإرسالها إلى PostgreSQL عند عودة الاتصال.', 'err');
          return true;
        } else {
          if (opts.rollback) opts.rollback();
          notify(`فشل حفظ العملية في PostgreSQL: ${msg}`, 'err');
          return false;
        }
      }
    },
    [activeBranchId, activeCompanyId, authMode, hydrateFromPostgres, notify, settings.allowOfflineDrafts]
  );

  const assertCloudOnlineForFinalPosting = useCallback((): boolean => {
    if ((authMode === 'server' || authMode === 'cloud') && !isOnline) {
      notify(
        'انقطع الاتصال بالشبكة: يُمنع الترحيل أو العكس المالي النهائي حتى عودة الاتصال بقاعدة بيانات PostgreSQL.',
        'err'
      );
      return false;
    }
    return true;
  }, [authMode, isOnline, notify]);

  const checkClosedPeriod = useCallback(
    (date: string): boolean => {
      if (!settings.enforceClosedPeriod) return true;
      const res = assertPeriodOpen(date, periods, fiscalYears, can('override.closed_period'));
      if (!res.ok) {
        notify(res.message ?? 'الفترة المحاسبية مقفلة.', 'err');
        return false;
      }
      return true;
    },
    [can, fiscalYears, notify, periods, settings.enforceClosedPeriod]
  );

  // Lookup lists
  const repNames = useMemo(() => activeBrokers.map((b) => b.name), [activeBrokers]);
  const activeItemNames = useMemo(() => {
    const active = activeProduceItems.filter((i) => i.isActive).map((i) => i.name);
    return active.length > 0 ? active : activeProduceItems.map((i) => i.name);
  }, [activeProduceItems]);
  const unitNames = useMemo(() => activeMeasureUnits.map((u) => u.name), [activeMeasureUnits]);
  const centerNames = useMemo(
    () => centers.filter((c) => c.isActive).map((c) => c.name),
    [centers]
  );
  const defaultCurrency = useMemo(
    () => activeCurrencies.find((c) => c.isDefault) ?? activeCurrencies[0],
    [activeCurrencies]
  );
  const activeCompany = companies.find((c) => c.id === activeCompanyId) ?? companies[0];
  const activeBranch = branches.find((b) => b.id === activeBranchId) ?? branches[0];

  // Auth handlers (Google federated identity -> PostgreSQL session; or direct PostgreSQL Server Auth)
  const handleGoogleLogin = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const idToken = await cred.user.getIdToken();
      const res = await erpApiClient.exchangeFirebaseSession({
        idToken,
        companyId: activeCompanyId,
        branchId: activeBranchId,
      });
      setFirebaseUser(cred.user);
      setErpAuthContext({
        token: res.token,
        companyId: res.user.companyId,
        branchId: res.user.branchId,
      });
      setServerToken(res.token);
      setActiveCompanyId(res.user.companyId);
      setActiveBranchId(res.user.branchId);
      setCurrentUser(mapSessionUserToProfile(res.user));
      setAuthMode('cloud');
      await hydrateFromPostgres(res.user.companyId, res.user.branchId);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'فشل تسجيل الدخول عبر Google وربطه بالخادم');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleServerBootstrapAdmin = async (input: {
    username: string;
    password: string;
    displayName?: string;
  }) => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await erpApiClient.bootstrapAdmin({
        username: input.username,
        password: input.password,
        displayName: input.displayName,
        companyId: activeCompanyId,
        branchId: activeBranchId,
      });
      setErpAuthContext({
        token: res.token,
        companyId: res.user.companyId,
        branchId: res.user.branchId,
      });
      setServerToken(res.token);
      setActiveCompanyId(res.user.companyId);
      setActiveBranchId(res.user.branchId);
      setCurrentUser(mapSessionUserToProfile(res.user));
      setAuthMode('server');
      await hydrateFromPostgres(res.user.companyId, res.user.branchId);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'تعذر الاتصال بالخادم لتأسيس المدير.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleServerLogin = async (input: { username: string; password: string }) => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await erpApiClient.loginWithPassword({
        username: input.username,
        password: input.password,
        companyId: activeCompanyId,
        branchId: activeBranchId,
      });
      setErpAuthContext({
        token: res.token,
        companyId: res.user.companyId,
        branchId: res.user.branchId,
      });
      setServerToken(res.token);
      setActiveCompanyId(res.user.companyId);
      setActiveBranchId(res.user.branchId);
      setCurrentUser(mapSessionUserToProfile(res.user));
      setAuthMode('server');
      await hydrateFromPostgres(res.user.companyId, res.user.branchId);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'بيانات الدخول للخادم غير صحيحة.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEnterOfflineMode = () => {
    // Least-privilege offline entry: NEVER auto-grants super_admin
    const leastPrivUser =
      users.find((u) => u.roleCode === 'sales_entry' && u.isActive) ?? DEFAULT_LOCAL_USERS[0];
    clearErpAuthContext();
    setServerToken(null);
    setAuthMode('offlineDemo');
    setCurrentUser(leastPrivUser);
    setAuthLoading(false);
  };

  const handleSignOut = async () => {
    await erpApiClient.logoutSession().catch(() => {});
    if (firebaseUser) {
      await signOut(auth).catch(() => {});
    }
    clearErpAuthContext();
    setServerToken(null);
    setAuthMode(null);
    setCurrentUser(null);
    setFirebaseUser(null);
  };

  const handleSelectCompany = useCallback(
    (companyId: string) => {
      setActiveCompanyId(companyId);
      const firstBranch = branches.find((b) => b.companyId === companyId)?.id ?? activeBranchId;
      setActiveBranchId(firstBranch);
      setErpAuthContext({ companyId, branchId: firstBranch });
      if (authMode === 'server' || authMode === 'cloud') {
        void hydrateFromPostgres(companyId, firstBranch).catch((err) => {
          notify(err instanceof Error ? err.message : 'تعذر تحميل بيانات الشركة من PostgreSQL', 'err');
        });
      }
    },
    [activeBranchId, authMode, branches, hydrateFromPostgres, notify]
  );

  const handleSelectBranch = useCallback(
    (branchId: string) => {
      setActiveBranchId(branchId);
      setErpAuthContext({ companyId: activeCompanyId, branchId });
      if (authMode === 'server' || authMode === 'cloud') {
        void hydrateFromPostgres(activeCompanyId, branchId).catch((err) => {
          notify(err instanceof Error ? err.message : 'تعذر تحميل بيانات الفرع من PostgreSQL', 'err');
        });
      }
    },
    [activeCompanyId, authMode, hydrateFromPostgres, notify]
  );

  // Invoice CRUD & Lifecycle
  const handleCreateNewInvoice = () => {
    if (!can('invoice.create')) {
      notify('ليس لديك صلاحية إنشاء فواتير جديدة.', 'err');
      return;
    }
    const maxRef = invoices.reduce((m, i) => Math.max(m, i.refNo), 22785);
    const nextRef = maxRef + 1;
    const defaultSupplier = activeSuppliers[0];
    const defaultSupGroup = supplierGroups.find((g) => g.id === defaultSupplier?.groupId);
    const defaultCashboxId = cashboxes[0]?.id ?? INITIAL_CASHBOXES[0].id;
    const newInv: ConsignmentInvoice = {
      id: `inv-${nextRef}-${Date.now()}`,
      refNo: nextRef,
      entryNo: nextRef,
      date: new Date().toISOString().slice(0, 10),
      center: centerNames[0] ?? 'الوكالة',
      saleType: 'اجل',
      accountNo: defaultSupplier?.code ?? '',
      externalRef: defaultSupplier?.externalRef ?? '',
      supplierId: defaultSupplier?.id ?? '',
      supplierName: defaultSupplier?.name ?? '',
      repName: repNames[0] ?? '',
      defaultItem: activeItemNames[0] ?? 'بطاط',
      unit: unitNames[0] ?? 'سلة',
      isPending: false,
      isPosted: false,
      lifecycleStatus: 'draft',
      inventoryMode: 'consignment',
      lockItem: true,
      commissionRate:
        defaultSupplier?.commissionRate ??
        defaultSupGroup?.defaultCommissionRate ??
        settings.defaultCommissionRate ??
        5,
      applyCommission: true,
      manualCommission: null,
      expenses: { bags: 0, labor: 0, gate: 0, cashAdvance: 0, guard: 0 },
      discounts: 0,
      paid: 0,
      driver: '',
      notes: '',
      cashboxId: defaultCashboxId,
      currencyCode: defaultCurrency?.code ?? 'YER',
      exchangeRate: 1,
      cashSales: [],
      creditSales: [],
      companyId: activeCompanyId,
      branchId: activeBranchId,
      createdBy: currentUser?.uid,
      createdAt: new Date().toISOString(),
      version: 1,
    };
    setInvoices((prev) => [...prev, newInv]);
    setCurrentInvoiceId(newInv.id);
    setActiveTab('invoice');
    setIsEditingInvoice(true);
    recordAudit('create', 'invoice', newInv.id, `إنشاء مسودة فاتورة #${newInv.refNo}`, undefined, newInv);
    void runServerMutation({
      action: () => erpApiClient.saveInvoice(newInv),
      onSuccess: (res) => {
        setInvoices((prev) => prev.map((x) => (x.id === newInv.id ? res.invoice : x)));
      },
      rollback: () => {
        setInvoices((prev) => prev.filter((x) => x.id !== newInv.id));
      },
      queueOp: {
        actionType: 'upsert',
        entityType: 'invoice',
        entityId: newInv.id,
        summary: `إنشاء مسودة فاتورة #${newInv.refNo}`,
        payload: newInv as unknown as Record<string, unknown>,
      },
    });
  };

  const handleCopyInvoice = (id: string) => {
    if (!can('invoice.create')) {
      notify('ليس لديك صلاحية نسخ الفاتورة.', 'err');
      return;
    }
    const src = invoices.find((i) => i.id === id);
    if (!src) return;
    const maxRef = invoices.reduce((m, i) => Math.max(m, i.refNo), 22785);
    const nextRef = maxRef + 1;
    const copied: ConsignmentInvoice = {
      ...JSON.parse(JSON.stringify(src)),
      id: `inv-${nextRef}-${Date.now()}`,
      refNo: nextRef,
      entryNo: nextRef,
      date: new Date().toISOString().slice(0, 10),
      isPosted: false,
      isPending: false,
      lifecycleStatus: 'draft',
      postedAt: undefined,
      postedBy: undefined,
      approvedAt: undefined,
      approvedBy: undefined,
      reversalJournalEntryId: undefined,
      reversalReason: undefined,
      createdBy: currentUser?.uid,
      createdAt: new Date().toISOString(),
      version: 1,
    };
    setInvoices((prev) => [...prev, copied]);
    setCurrentInvoiceId(copied.id);
    setIsEditingInvoice(true);
    recordAudit('copy', 'invoice', copied.id, `نسخ الفاتورة #${src.refNo} إلى #${copied.refNo}`);
    notify(`تم نسخ الفاتورة إلى مسودة جديدة #${copied.refNo}`);
    void runServerMutation({
      action: () => erpApiClient.saveInvoice(copied),
      onSuccess: (res) => {
        setInvoices((prev) => prev.map((x) => (x.id === copied.id ? res.invoice : x)));
      },
      rollback: () => {
        setInvoices((prev) => prev.filter((x) => x.id !== copied.id));
      },
      queueOp: {
        actionType: 'upsert',
        entityType: 'invoice',
        entityId: copied.id,
        summary: `نسخ فاتورة #${copied.refNo}`,
        payload: copied as unknown as Record<string, unknown>,
      },
    });
  };

  const handleSaveInvoice = (updated: ConsignmentInvoice) => {
    if (!can('invoice.create') && !can('invoice.edit')) {
      notify('ليس لديك صلاحية حفظ تعديلات الفواتير.', 'err');
      return;
    }
    const parsed = invoiceValidationSchema.safeParse(updated);
    if (!parsed.success) {
      notify(parsed.error.issues[0]?.message ?? 'بيانات الفاتورة غير مكتملة.', 'err');
      return;
    }
    const crossSupplierDuplicate = invoices.find(
      (i) =>
        !i.isDeleted &&
        i.id !== updated.id &&
        i.refNo === updated.refNo &&
        i.supplierId !== updated.supplierId
    );
    if (crossSupplierDuplicate) {
      notify(
        `رقم الفاتورة (#${updated.refNo}) مستخدم مسبقاً لمورد آخر (${crossSupplierDuplicate.supplierName}) — يُسمح بتكرار رقم الفاتورة فقط لنفس المورد.`,
        'err'
      );
      return;
    }
    const prevObj = invoices.find((i) => i.id === updated.id);
    const shouldOfflineAutoPost =
      authMode === 'offlineDemo' &&
      Boolean(settings.autoPostOperations) &&
      !updated.isPosted &&
      (updated.cashSales.length > 0 || updated.creditSales.length > 0);
    const nowIso = new Date().toISOString();
    const enriched: ConsignmentInvoice = {
      ...updated,
      companyId: updated.companyId ?? activeCompanyId,
      branchId: updated.branchId ?? activeBranchId,
      updatedBy: currentUser?.uid,
      updatedAt: nowIso,
      version: (updated.version ?? 1) + 1,
      ...(shouldOfflineAutoPost
        ? {
            isPosted: true,
            isPending: false,
            lifecycleStatus: 'posted' as const,
            postedBy: currentUser?.uid,
            postedAt: nowIso,
          }
        : {}),
    };
    setInvoices((prev) => prev.map((inv) => (inv.id === updated.id ? enriched : inv)));
    if (shouldOfflineAutoPost && currentUser) {
      const sourceRefKey = `invoice:${enriched.id}`;
      const existingJe = journalEntries.find(
        (j) => !j.isDeleted && j.sourceRefKey === sourceRefKey && !j.isReversed
      );
      if (!existingJe) {
        const nextEntryNo = journalEntries.reduce((m, j) => Math.max(m, j.entryNo), 100) + 1;
        const je = generateInvoiceJournalEntry(enriched, nextEntryNo, {
          chartAccounts,
          postingTemplates,
          cashboxes,
          settings,
          actorUid: currentUser.uid,
        });
        setJournalEntries((prev) => [...prev, je]);
      }
    }
    recordAudit('update', 'invoice', updated.id, `حفظ تعديلات فاتورة #${updated.refNo}`, prevObj, enriched);
    void runServerMutation({
      action: () => erpApiClient.saveInvoice(enriched),
      onSuccess: (res) => {
        setInvoices((prev) => prev.map((x) => (x.id === updated.id ? res.invoice : x)));
        const autoJe = res.autoPostedJournalEntry;
        if (autoJe) {
          setJournalEntries((prev) => [...prev.filter((j) => j.id !== autoJe.id), autoJe]);
        }
        const snap = res.versionSnapshot;
        if (snap) {
          setRecordVersions((prev) => [snap, ...prev].slice(0, 300));
        }
      },
      rollback: () => {
        if (prevObj) setInvoices((prev) => prev.map((x) => (x.id === updated.id ? prevObj : x)));
      },
      queueOp: {
        actionType: 'upsert',
        entityType: 'invoice',
        entityId: enriched.id,
        summary: `حفظ تعديلات فاتورة #${enriched.refNo}`,
        payload: enriched as unknown as Record<string, unknown>,
      },
    });
  };

  const handleReviewInvoice = (id: string) => {
    if (!can('invoice.review') || !currentUser) {
      notify('ليس لديك صلاحية مراجعة الفواتير.', 'err');
      return;
    }
    const inv = invoices.find((i) => i.id === id);
    if (!inv || inv.isPosted) return;
    const reviewed: ConsignmentInvoice = {
      ...inv,
      lifecycleStatus: 'review',
      isPending: false,
      reviewedBy: currentUser.uid,
      reviewedAt: new Date().toISOString(),
    };
    setInvoices((prev) => prev.map((x) => (x.id === id ? reviewed : x)));
    recordAudit('review', 'invoice', id, `مراجعة فاتورة #${inv.refNo}`, inv, reviewed);
    notify(`تم تحويل الفاتورة رقم #${inv.refNo} إلى حالة قيد المراجعة`);
    void runServerMutation({
      action: () => erpApiClient.reviewInvoice(id),
      onSuccess: (res) => {
        setInvoices((prev) => prev.map((x) => (x.id === id ? res.invoice : x)));
      },
      rollback: () => {
        setInvoices((prev) => prev.map((x) => (x.id === id ? inv : x)));
      },
    });
  };

  const handleApproveInvoice = (id: string) => {
    if (!can('invoice.approve') || !currentUser) {
      notify('ليس لديك صلاحية اعتماد الفواتير.', 'err');
      return;
    }
    const inv = invoices.find((i) => i.id === id);
    if (!inv || inv.isPosted) return;
    const sod = checkSeparationOfDuties('اعتماد الفاتورة', inv.createdBy, currentUser, settings);
    if (!sod.allowed) {
      notify(sod.reason!, 'err');
      return;
    }
    const approved: ConsignmentInvoice = {
      ...inv,
      lifecycleStatus: 'approved',
      isPending: false,
      approvedBy: currentUser.uid,
      approvedAt: new Date().toISOString(),
    };
    setInvoices((prev) => prev.map((x) => (x.id === id ? approved : x)));
    recordAudit('approve', 'invoice', id, `اعتماد فاتورة #${inv.refNo}`, inv, approved);
    notify(`تم اعتماد الفاتورة رقم #${inv.refNo} وهي جاهزة للترحيل`);
    void runServerMutation({
      action: () => erpApiClient.approveInvoice(id),
      onSuccess: (res) => {
        setInvoices((prev) => prev.map((x) => (x.id === id ? res.invoice : x)));
      },
      rollback: () => {
        setInvoices((prev) => prev.map((x) => (x.id === id ? inv : x)));
      },
    });
  };

  const handleTogglePostInvoice = (id: string) => {
    if (!can('invoice.post') || !currentUser) {
      notify('ليس لديك صلاحية ترحيل أو فك ترحيل الفواتير.', 'err');
      return;
    }
    if (!assertCloudOnlineForFinalPosting()) return;
    const inv = invoices.find((i) => i.id === id);
    if (!inv) return;
    if (!checkClosedPeriod(inv.date)) return;

    if (!inv.isPosted) {
      const sod = checkSeparationOfDuties('ترحيل الفاتورة', inv.createdBy, currentUser, settings);
      if (!sod.allowed) {
        notify(sod.reason!, 'err');
        return;
      }
      const sourceRefKey = `invoice:${inv.id}`;
      const existingActiveJe = journalEntries.find(
        (j) => !j.isDeleted && j.sourceRefKey === sourceRefKey && !j.isReversed
      );
      const nextEntryNo = journalEntries.reduce((m, j) => Math.max(m, j.entryNo), 100) + 1;
      const generatedJe =
        existingActiveJe ??
        generateInvoiceJournalEntry(inv, nextEntryNo, {
          chartAccounts,
          postingTemplates,
          cashboxes,
          settings,
          actorUid: currentUser.uid,
        });

      const postedInv: ConsignmentInvoice = {
        ...inv,
        isPosted: true,
        isPending: false,
        lifecycleStatus: 'posted',
        postedBy: currentUser.uid,
        postedAt: new Date().toISOString(),
      };
      setInvoices((prev) => prev.map((x) => (x.id === id ? postedInv : x)));
      if (!existingActiveJe && generatedJe.lines.length >= 2) {
        setJournalEntries((prev) => [...prev, generatedJe]);
      }
      recordAudit('post', 'invoice', id, `ترحيل فاتورة #${inv.refNo} وتوليد القيد المحاسبي #${generatedJe.entryNo}`, inv, postedInv);
      notify(`تم ترحيل الفاتورة #${inv.refNo} وتوليد القيد المحاسبي المزدوج #${generatedJe.entryNo}`);

      void runServerMutation({
        action: () => erpApiClient.postInvoice(id),
        onSuccess: (res) => {
          if (res.invoice) {
            setInvoices((prev) => prev.map((x) => (x.id === id ? res.invoice! : x)));
          }
          if (res.journalEntry) {
            setJournalEntries((prev) => [
              ...prev.filter((j) => j.id !== generatedJe.id && j.id !== res.journalEntry.id),
              res.journalEntry,
            ]);
          }
        },
        rollback: () => {
          setInvoices((prev) => prev.map((x) => (x.id === id ? inv : x)));
          if (!existingActiveJe) {
            setJournalEntries((prev) => prev.filter((j) => j.id !== generatedJe.id));
          }
        },
      });
    } else {
      const prevInvoices = invoices;
      const prevJournalEntries = journalEntries;
      const sourceRefKey = `invoice:${inv.id}`;
      const linkedJe = journalEntries.find(
        (j) => !j.isDeleted && j.sourceRefKey === sourceRefKey && !j.isReversed
      );
      if (linkedJe) {
        const nextEntryNo = journalEntries.reduce((m, j) => Math.max(m, j.entryNo), 100) + 1;
        const revJe = generateReversalJournalEntry(
          linkedJe,
          nextEntryNo,
          `فك ترحيل الفاتورة #${inv.refNo}`,
          currentUser.uid,
          inv.date
        );
        setJournalEntries((prev) => [
          ...prev.map((j) => (j.id === linkedJe.id ? { ...j, isReversed: true } : j)),
          revJe,
        ]);
      }
      const unposted: ConsignmentInvoice = {
        ...inv,
        isPosted: false,
        lifecycleStatus: 'draft',
      };
      setInvoices((prev) => prev.map((x) => (x.id === id ? unposted : x)));
      recordAudit('unpost', 'invoice', id, `فك ترحيل الفاتورة #${inv.refNo} وإصدار قيد عكسي للقيد المرتبط`, inv, unposted);
      notify(`تم فك ترحيل الفاتورة #${inv.refNo} وإلغاء أثر القيد المحاسبي`);

      void runServerMutation({
        action: () => erpApiClient.unpostInvoice(id, `فك ترحيل الفاتورة #${inv.refNo}`),
        onSuccess: (res) => {
          setInvoices((prev) => prev.map((x) => (x.id === id ? res.invoice : x)));
          void hydrateFromPostgres(activeCompanyId, activeBranchId).catch(() => {});
        },
        rollback: () => {
          setInvoices(prevInvoices);
          setJournalEntries(prevJournalEntries);
        },
      });
    }
  };

  const handleReverseInvoice = (id: string, reason: string) => {
    if (!can('invoice.reverse') || !currentUser) {
      notify('ليس لديك صلاحية عكس ترحيل الفواتير.', 'err');
      return;
    }
    if (!assertCloudOnlineForFinalPosting()) return;
    const inv = invoices.find((i) => i.id === id);
    if (!inv || !inv.isPosted || inv.lifecycleStatus === 'reversed') return;
    if (!checkClosedPeriod(inv.date)) return;

    const prevInvoices = invoices;
    const prevJournalEntries = journalEntries;
    const sourceRefKey = `invoice:${inv.id}`;
    const linkedJe = journalEntries.find(
      (j) => !j.isDeleted && j.sourceRefKey === sourceRefKey && !j.isReversed
    );
    let reversalJeId: string | undefined;
    if (linkedJe) {
      const nextEntryNo = journalEntries.reduce((m, j) => Math.max(m, j.entryNo), 100) + 1;
      const revJe = generateReversalJournalEntry(linkedJe, nextEntryNo, reason, currentUser.uid);
      reversalJeId = revJe.id;
      setJournalEntries((prev) => [
        ...prev.map((j) => (j.id === linkedJe.id ? { ...j, isReversed: true } : j)),
        revJe,
      ]);
    }
    const reversedInv: ConsignmentInvoice = {
      ...inv,
      isPosted: false,
      lifecycleStatus: 'reversed',
      reversalReason: reason,
      reversalJournalEntryId: reversalJeId,
      updatedBy: currentUser.uid,
      updatedAt: new Date().toISOString(),
    };
    setInvoices((prev) => prev.map((x) => (x.id === id ? reversedInv : x)));
    recordAudit('reverse', 'invoice', id, `عكس الفاتورة #${inv.refNo}: ${reason}`, inv, reversedInv);
    notify(`تم عكس الفاتورة #${inv.refNo} وتوليد قيد عكسي في السجل`);

    void runServerMutation({
      action: () => erpApiClient.reverseInvoice(id, reason),
      onSuccess: () => {
        void hydrateFromPostgres(activeCompanyId, activeBranchId).catch(() => {});
      },
      rollback: () => {
        setInvoices(prevInvoices);
        setJournalEntries(prevJournalEntries);
      },
    });
  };

  // Soft Delete helper to Recycle Bin
  const moveToRecycleBin = useCallback(
    (
      entityType: RecycleBinItem['entityType'],
      entityId: string,
      displayName: string,
      isPosted: boolean,
      payload: unknown,
      reason = 'حذف من شاشة التشغيل'
    ) => {
      const rec: RecycleBinItem = {
        id: `rb-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        entityType,
        entityId,
        displayName,
        deletedAt: new Date().toISOString(),
        deletedBy: currentUser?.displayName ?? 'مستخدم النظام',
        reason,
        snapshot: { isPosted, data: JSON.parse(JSON.stringify(payload)) as unknown },
      };
      setRecycleBin((prev) => [rec, ...prev]);
    },
    [currentUser?.displayName]
  );

  const handleDeleteInvoice = (id: string) => {
    if (!can('invoice.delete')) {
      notify('ليس لديك صلاحية حذف الفواتير.', 'err');
      return;
    }
    const target = invoices.find((i) => i.id === id);
    if (!target || target.isPosted) {
      notify('لا يمكن حذف فاتورة مرحلة.', 'err');
      return;
    }
    setInvoices((prev) =>
      prev.map((i) =>
        i.id === id
          ? { ...i, isDeleted: true, deletedAt: new Date().toISOString(), deletedBy: currentUser?.uid }
          : i
      )
    );
    moveToRecycleBin('invoice', target.id, `فاتورة #${target.refNo} — ${target.supplierName}`, false, target);
    recordAudit('soft_delete', 'invoice', id, `نقل الفاتورة #${target.refNo} لسلة المحذوفات`, target);
    setIsEditingInvoice(false);
    void runServerMutation({
      action: () => erpApiClient.softDeleteInvoice(id),
      onSuccess: (res) => {
        setRecycleBin((prev) => [
          res.recycleItem,
          ...prev.filter((r) => !(r.entityType === 'invoice' && r.entityId === id)),
        ]);
      },
      rollback: () => {
        setInvoices((prev) => prev.map((i) => (i.id === id ? target : i)));
      },
      queueOp: {
        actionType: 'soft_delete',
        entityType: 'invoice',
        entityId: id,
        summary: `حذف مسودة فاتورة #${target.refNo}`,
        payload: { id },
      },
    });
  };

  // Suppliers / Customers / Brokers CRUD
  const handleAddSupplier = (s: Omit<FarmerSupplier, 'id'>): FarmerSupplier => {
    const created: FarmerSupplier = {
      ...s,
      id: `sup-${Date.now()}`,
      companyId: s.companyId ?? activeCompanyId,
      branchId: s.branchId ?? activeBranchId,
    };
    setSuppliers((prev) => [...prev, created]);
    if (created.isCustomer) {
      setCustomers((prev) => syncLinkedCustomerForSupplier(created, prev));
    }
    recordAudit('create', 'supplier', created.id, `إضافة مزارع: ${created.name}`, undefined, created);
    void runServerMutation({
      action: () => erpApiClient.upsertSupplier(created),
      onSuccess: (res) => {
        setSuppliers((prev) => prev.map((x) => (x.id === created.id ? res.supplier : x)));
        if (res.linkedCustomer) {
          setCustomers((prev) => {
            const exists = prev.some((c) => c.id === res.linkedCustomer!.id);
            return exists
              ? prev.map((c) => (c.id === res.linkedCustomer!.id ? res.linkedCustomer! : c))
              : [...prev, res.linkedCustomer!];
          });
        }
      },
      rollback: () => {
        setSuppliers((prev) => prev.filter((x) => x.id !== created.id));
      },
      queueOp: {
        actionType: 'upsert',
        entityType: 'supplier',
        entityId: created.id,
        summary: `إضافة مزارع: ${created.name}`,
        payload: created as unknown as Record<string, unknown>,
      },
    });
    return created;
  };

  const handleUpdateSupplier = (s: FarmerSupplier) => {
    const prevSupplier = suppliers.find((x) => x.id === s.id);
    setSuppliers((prev) => prev.map((item) => (item.id === s.id ? s : item)));
    setCustomers((prev) => syncLinkedCustomerForSupplier(s, prev));
    recordAudit('update', 'supplier', s.id, `تعديل بيانات مزارع: ${s.name}`);
    void runServerMutation({
      action: () => erpApiClient.upsertSupplier(s),
      onSuccess: (res) => {
        setSuppliers((prev) => prev.map((x) => (x.id === s.id ? res.supplier : x)));
        if (res.linkedCustomer) {
          setCustomers((prev) => {
            const exists = prev.some((c) => c.id === res.linkedCustomer!.id);
            return exists
              ? prev.map((c) => (c.id === res.linkedCustomer!.id ? res.linkedCustomer! : c))
              : [...prev, res.linkedCustomer!];
          });
        }
      },
      rollback: () => {
        if (prevSupplier) setSuppliers((prev) => prev.map((x) => (x.id === s.id ? prevSupplier : x)));
      },
      queueOp: {
        actionType: 'upsert',
        entityType: 'supplier',
        entityId: s.id,
        summary: `تعديل مزارع: ${s.name}`,
        payload: s as unknown as Record<string, unknown>,
      },
    });
  };

  const handleDeleteSupplier = (id: string) => {
    const target = suppliers.find((s) => s.id === id);
    if (!target) return;
    setSuppliers((prev) => prev.map((item) => (item.id === id ? { ...item, isDeleted: true } : item)));
    setCustomers((prev) => syncLinkedCustomerForSupplier({ ...target, isDeleted: true }, prev));
    moveToRecycleBin('supplier', target.id, `مورد: ${target.name}`, false, target);
    recordAudit('soft_delete', 'supplier', id, `حذف منطقي للمزارع ${target.name}`);
    void runServerMutation({
      action: () => erpApiClient.softDeleteSupplier(id),
      onSuccess: (res) => {
        setRecycleBin((prev) => [
          res.recycleItem,
          ...prev.filter((r) => !(r.entityType === 'supplier' && r.entityId === id)),
        ]);
      },
      rollback: () => {
        setSuppliers((prev) => prev.map((x) => (x.id === id ? target : x)));
      },
      queueOp: {
        actionType: 'soft_delete',
        entityType: 'supplier',
        entityId: id,
        summary: `حذف المزارع ${target.name}`,
        payload: { id },
      },
    });
  };

  const handleAddCustomer = (c: Omit<CreditCustomer, 'id'>): CreditCustomer => {
    const created: CreditCustomer = {
      ...c,
      id: `cus-${Date.now()}`,
      companyId: c.companyId ?? activeCompanyId,
      branchId: c.branchId ?? activeBranchId,
    };
    setCustomers((prev) => [...prev, created]);
    recordAudit('create', 'customer', created.id, `إضافة عميل: ${created.name}`);
    void runServerMutation({
      action: () => erpApiClient.upsertCustomer(created),
      onSuccess: (res) => {
        setCustomers((prev) => prev.map((x) => (x.id === created.id ? res.customer : x)));
      },
      rollback: () => {
        setCustomers((prev) => prev.filter((x) => x.id !== created.id));
      },
      queueOp: {
        actionType: 'upsert',
        entityType: 'customer',
        entityId: created.id,
        summary: `إضافة عميل: ${created.name}`,
        payload: created as unknown as Record<string, unknown>,
      },
    });
    return created;
  };

  const handleUpdateCustomer = (c: CreditCustomer) => {
    const prevCustomer = customers.find((x) => x.id === c.id);
    setCustomers((prev) => prev.map((item) => (item.id === c.id ? c : item)));
    if (c.linkedSupplierId) {
      setSuppliers((prev) =>
        prev.map((sup) =>
          sup.id === c.linkedSupplierId
            ? { ...sup, subjectToFees: c.subjectToFees, feeAmount: c.feeAmount }
            : sup
        )
      );
    }
    recordAudit('update', 'customer', c.id, `تعديل عميل: ${c.name}`);
    void runServerMutation({
      action: () => erpApiClient.upsertCustomer(c),
      onSuccess: (res) => {
        setCustomers((prev) => prev.map((x) => (x.id === c.id ? res.customer : x)));
        if (res.updatedSupplier) {
          setSuppliers((prev) =>
            prev.map((s) => (s.id === res.updatedSupplier!.id ? res.updatedSupplier! : s))
          );
        }
      },
      rollback: () => {
        if (prevCustomer) setCustomers((prev) => prev.map((x) => (x.id === c.id ? prevCustomer : x)));
      },
      queueOp: {
        actionType: 'upsert',
        entityType: 'customer',
        entityId: c.id,
        summary: `تعديل عميل: ${c.name}`,
        payload: c as unknown as Record<string, unknown>,
      },
    });
  };

  const handleDeleteCustomer = (id: string) => {
    const target = customers.find((c) => c.id === id);
    if (!target) return;
    setCustomers((prev) => prev.map((item) => (item.id === id ? { ...item, isDeleted: true } : item)));
    moveToRecycleBin('customer', target.id, `عميل: ${target.name}`, false, target);
    recordAudit('soft_delete', 'customer', id, `حذف منطقي للعميل ${target.name}`);
    void runServerMutation({
      action: () => erpApiClient.softDeleteCustomer(id),
      onSuccess: (res) => {
        setRecycleBin((prev) => [
          res.recycleItem,
          ...prev.filter((r) => !(r.entityType === 'customer' && r.entityId === id)),
        ]);
      },
      rollback: () => {
        setCustomers((prev) => prev.map((x) => (x.id === id ? target : x)));
      },
      queueOp: {
        actionType: 'soft_delete',
        entityType: 'customer',
        entityId: id,
        summary: `حذف العميل ${target.name}`,
        payload: { id },
      },
    });
  };

  const handleAddBroker = (b: Omit<BrokerEmployee, 'id'>): BrokerEmployee => {
    const created: BrokerEmployee = {
      ...b,
      id: `emp-${Date.now()}`,
      companyId: b.companyId ?? activeCompanyId,
      branchId: b.branchId ?? activeBranchId,
    };
    setBrokers((prev) => [...prev, created]);
    recordAudit('create', 'broker', created.id, `إضافة دلال/موظف: ${created.name}`);
    void runServerMutation({
      action: () => erpApiClient.upsertBroker(created),
      onSuccess: (res) => {
        setBrokers((prev) => prev.map((x) => (x.id === created.id ? res.broker : x)));
      },
      rollback: () => {
        setBrokers((prev) => prev.filter((x) => x.id !== created.id));
      },
      queueOp: {
        actionType: 'upsert',
        entityType: 'broker',
        entityId: created.id,
        summary: `إضافة دلال: ${created.name}`,
        payload: created as unknown as Record<string, unknown>,
      },
    });
    return created;
  };

  const handleUpdateBroker = (b: BrokerEmployee) => {
    const prevBroker = brokers.find((x) => x.id === b.id);
    setBrokers((prev) => prev.map((item) => (item.id === b.id ? b : item)));
    void runServerMutation({
      action: () => erpApiClient.upsertBroker(b),
      onSuccess: (res) => {
        setBrokers((prev) => prev.map((x) => (x.id === b.id ? res.broker : x)));
      },
      rollback: () => {
        if (prevBroker) setBrokers((prev) => prev.map((x) => (x.id === b.id ? prevBroker : x)));
      },
      queueOp: {
        actionType: 'upsert',
        entityType: 'broker',
        entityId: b.id,
        summary: `تعديل دلال: ${b.name}`,
        payload: b as unknown as Record<string, unknown>,
      },
    });
  };

  const handleDeleteBroker = (id: string) => {
    const target = brokers.find((b) => b.id === id);
    if (!target) return;
    setBrokers((prev) => prev.map((item) => (item.id === id ? { ...item, isDeleted: true } : item)));
    moveToRecycleBin('broker', target.id, `دلال: ${target.name}`, false, target);
    recordAudit('soft_delete', 'broker', id, `حذف منطقي للدلال ${target.name}`);
    void runServerMutation({
      action: () => erpApiClient.softDeleteBroker(id),
      onSuccess: (res) => {
        setRecycleBin((prev) => [
          res.recycleItem,
          ...prev.filter((r) => !(r.entityType === 'broker' && r.entityId === id)),
        ]);
      },
      rollback: () => {
        setBrokers((prev) => prev.map((x) => (x.id === id ? target : x)));
      },
      queueOp: {
        actionType: 'soft_delete',
        entityType: 'broker',
        entityId: id,
        summary: `حذف الدلال ${target.name}`,
        payload: { id },
      },
    });
  };

  // Master Data CRUD
  const handleAddItem = (it: Omit<ProduceItem, 'id'>) => {
    const created: ProduceItem = { ...it, id: `itm-${Date.now()}` };
    setProduceItems((prev) => [...prev, created]);
    void runServerMutation({
      action: () => erpApiClient.upsertItem(created),
      onSuccess: (res) => setProduceItems((prev) => prev.map((x) => (x.id === created.id ? res.item : x))),
      rollback: () => setProduceItems((prev) => prev.filter((x) => x.id !== created.id)),
      queueOp: {
        actionType: 'upsert',
        entityType: 'item',
        entityId: created.id,
        summary: `إضافة صنف: ${created.name}`,
        payload: created as unknown as Record<string, unknown>,
      },
    });
  };
  const handleUpdateItem = (it: ProduceItem) => {
    const prevItem = produceItems.find((x) => x.id === it.id);
    setProduceItems((prev) => prev.map((item) => (item.id === it.id ? it : item)));
    void runServerMutation({
      action: () => erpApiClient.upsertItem(it),
      onSuccess: (res) => setProduceItems((prev) => prev.map((x) => (x.id === it.id ? res.item : x))),
      rollback: () => {
        if (prevItem) setProduceItems((prev) => prev.map((x) => (x.id === it.id ? prevItem : x)));
      },
      queueOp: {
        actionType: 'upsert',
        entityType: 'item',
        entityId: it.id,
        summary: `تعديل صنف: ${it.name}`,
        payload: it as unknown as Record<string, unknown>,
      },
    });
  };
  const handleDeleteItem = (id: string) => {
    const target = produceItems.find((i) => i.id === id);
    if (!target) return;
    setProduceItems((prev) => prev.map((item) => (item.id === id ? { ...item, isDeleted: true } : item)));
    moveToRecycleBin('item', target.id, `صنف: ${target.name}`, false, target);
    void runServerMutation({
      action: () => erpApiClient.softDeleteItem(id),
      rollback: () => setProduceItems((prev) => prev.map((x) => (x.id === id ? target : x))),
      queueOp: {
        actionType: 'soft_delete',
        entityType: 'item',
        entityId: id,
        summary: `حذف صنف: ${target.name}`,
        payload: { id },
      },
    });
  };

  // Bulk Excel Import Handlers (#13 & #14) & Shared Settings Updater (#8 & #10 & #11 & #15)
  const handleBulkImportSuppliers = async (
    items: FarmerSupplier[]
  ): Promise<{ createdCount: number; updatedCount: number }> => {
    const normalized = items.map((item, idx) => ({
      ...item,
      id: item.id || `sup-imp-${Date.now()}-${idx}`,
      companyId: item.companyId ?? activeCompanyId,
      branchId: item.branchId ?? activeBranchId,
    }));
    if ((authMode === 'server' || authMode === 'cloud') && isOnline) {
      const res = await erpApiClient.bulkImportSuppliers(normalized);
      setSuppliers((prev) => {
        const map = new Map(prev.map((x) => [x.id, x]));
        for (const s of res.suppliers) map.set(s.id, s);
        return Array.from(map.values());
      });
      if (res.linkedCustomers.length > 0) {
        setCustomers((prev) => {
          const map = new Map(prev.map((x) => [x.id, x]));
          for (const c of res.linkedCustomers) map.set(c.id, c);
          return Array.from(map.values());
        });
      }
      recordAudit('create', 'supplier', 'bulk', `استيراد ${res.suppliers.length} مزارع من إكسل`);
      notify(`تم استيراد الموردين: إضافة ${res.createdCount}، تحديث ${res.updatedCount}`);
      return { createdCount: res.createdCount, updatedCount: res.updatedCount };
    }

    let createdCount = 0;
    let updatedCount = 0;
    setSuppliers((prev) => {
      const next = [...prev];
      for (const item of normalized) {
        const idx = next.findIndex((x) => x.id === item.id || x.code === item.code);
        if (idx >= 0) {
          next[idx] = { ...next[idx], ...item, id: next[idx].id };
          updatedCount += 1;
        } else {
          next.push(item);
          createdCount += 1;
        }
      }
      return next;
    });
    setCustomers((prev) =>
      normalized.reduce<CreditCustomer[]>((acc, s) => syncLinkedCustomerForSupplier(s, acc), prev)
    );
    recordAudit('create', 'supplier', 'bulk', `استيراد محلي لـ ${normalized.length} مزارع من إكسل`);
    notify(`تم استيراد الموردين محلياً: إضافة ${createdCount}، تحديث ${updatedCount}`);
    return { createdCount, updatedCount };
  };

  const handleBulkImportCustomers = async (
    items: CreditCustomer[]
  ): Promise<{ createdCount: number; updatedCount: number }> => {
    const normalized = items.map((item, idx) => ({
      ...item,
      id: item.id || `cus-imp-${Date.now()}-${idx}`,
      companyId: item.companyId ?? activeCompanyId,
      branchId: item.branchId ?? activeBranchId,
    }));
    if ((authMode === 'server' || authMode === 'cloud') && isOnline) {
      const res = await erpApiClient.bulkImportCustomers(normalized);
      setCustomers((prev) => {
        const map = new Map(prev.map((x) => [x.id, x]));
        for (const c of res.customers) map.set(c.id, c);
        return Array.from(map.values());
      });
      if (res.updatedSuppliers.length > 0) {
        setSuppliers((prev) => {
          const map = new Map(prev.map((x) => [x.id, x]));
          for (const s of res.updatedSuppliers) map.set(s.id, s);
          return Array.from(map.values());
        });
      }
      recordAudit('create', 'customer', 'bulk', `استيراد ${res.customers.length} عميل من إكسل`);
      notify(`تم استيراد العملاء: إضافة ${res.createdCount}، تحديث ${res.updatedCount}`);
      return { createdCount: res.createdCount, updatedCount: res.updatedCount };
    }

    let createdCount = 0;
    let updatedCount = 0;
    setCustomers((prev) => {
      const next = [...prev];
      for (const item of normalized) {
        const idx = next.findIndex((x) => x.id === item.id || x.code === item.code);
        if (idx >= 0) {
          next[idx] = { ...next[idx], ...item, id: next[idx].id };
          updatedCount += 1;
        } else {
          next.push(item);
          createdCount += 1;
        }
      }
      return next;
    });
    recordAudit('create', 'customer', 'bulk', `استيراد محلي لـ ${normalized.length} عميل من إكسل`);
    notify(`تم استيراد العملاء محلياً: إضافة ${createdCount}، تحديث ${updatedCount}`);
    return { createdCount, updatedCount };
  };

  const handleBulkImportBrokers = async (
    items: BrokerEmployee[]
  ): Promise<{ createdCount: number; updatedCount: number }> => {
    const normalized = items.map((item, idx) => ({
      ...item,
      id: item.id || `emp-imp-${Date.now()}-${idx}`,
      companyId: item.companyId ?? activeCompanyId,
      branchId: item.branchId ?? activeBranchId,
    }));
    if ((authMode === 'server' || authMode === 'cloud') && isOnline) {
      const res = await erpApiClient.bulkImportBrokers(normalized);
      setBrokers((prev) => {
        const map = new Map(prev.map((x) => [x.id, x]));
        for (const b of res.brokers) map.set(b.id, b);
        return Array.from(map.values());
      });
      recordAudit('create', 'broker', 'bulk', `استيراد ${res.brokers.length} دلال/موظف من إكسل`);
      notify(`تم استيراد الدلالين/الموظفين: إضافة ${res.createdCount}، تحديث ${res.updatedCount}`);
      return { createdCount: res.createdCount, updatedCount: res.updatedCount };
    }

    let createdCount = 0;
    let updatedCount = 0;
    setBrokers((prev) => {
      const next = [...prev];
      for (const item of normalized) {
        const idx = next.findIndex((x) => x.id === item.id || x.code === item.code);
        if (idx >= 0) {
          next[idx] = { ...next[idx], ...item, id: next[idx].id };
          updatedCount += 1;
        } else {
          next.push(item);
          createdCount += 1;
        }
      }
      return next;
    });
    recordAudit('create', 'broker', 'bulk', `استيراد محلي لـ ${normalized.length} دلال/موظف من إكسل`);
    notify(`تم استيراد الدلالين محلياً: إضافة ${createdCount}، تحديث ${updatedCount}`);
    return { createdCount, updatedCount };
  };

  const handleBulkImportItems = async (
    items: ProduceItem[]
  ): Promise<{ createdCount: number; updatedCount: number }> => {
    const normalized = items.map((item, idx) => ({
      ...item,
      id: item.id || `itm-imp-${Date.now()}-${idx}`,
    }));
    if ((authMode === 'server' || authMode === 'cloud') && isOnline) {
      const res = await erpApiClient.bulkImportItems(normalized);
      setProduceItems((prev) => {
        const map = new Map(prev.map((x) => [x.id, x]));
        for (const it of res.items) map.set(it.id, it);
        return Array.from(map.values());
      });
      recordAudit('create', 'item', 'bulk', `استيراد ${res.items.length} صنف من إكسل`);
      notify(`تم استيراد الأصناف: إضافة ${res.createdCount}، تحديث ${res.updatedCount}`);
      return { createdCount: res.createdCount, updatedCount: res.updatedCount };
    }

    let createdCount = 0;
    let updatedCount = 0;
    setProduceItems((prev) => {
      const next = [...prev];
      for (const item of normalized) {
        const idx = next.findIndex((x) => x.id === item.id || x.code === item.code || x.name === item.name);
        if (idx >= 0) {
          next[idx] = { ...next[idx], ...item, id: next[idx].id };
          updatedCount += 1;
        } else {
          next.push(item);
          createdCount += 1;
        }
      }
      return next;
    });
    recordAudit('create', 'item', 'bulk', `استيراد محلي لـ ${normalized.length} صنف من إكسل`);
    notify(`تم استيراد الأصناف محلياً: إضافة ${createdCount}، تحديث ${updatedCount}`);
    return { createdCount, updatedCount };
  };

  const handleUpdateSettings = (next: SystemSettings) => {
    const prevSettings = settings;
    setSettings(next);
    setCompanies((prev) =>
      prev.map((c) =>
        c.id === activeCompanyId ? { ...c, operatingMode: next.operatingMode } : c
      )
    );
    recordAudit('update_settings', 'system', 'settings', 'تحديث إعدادات وسياسات النظام المالي');
    void runServerMutation({
      action: () => erpApiClient.updateSettings(next),
      onSuccess: (res) => {
        setSettings((prev) => ({
          ...prev,
          ...res.settings,
          themeId: prev.themeId,
          colorMode: prev.colorMode,
          eyeComfortFilter: prev.eyeComfortFilter,
        }));
      },
      rollback: () => setSettings(prevSettings),
      queueOp: {
        actionType: 'upsert',
        entityType: 'settings',
        entityId: activeCompanyId,
        summary: 'تحديث إعدادات النظام',
        payload: next as unknown as Record<string, unknown>,
      },
    });
  };

  const handleAddUnit = (u: Omit<MeasureUnit, 'id'>) => {
    const created: MeasureUnit = { ...u, id: `unt-${Date.now()}` };
    setMeasureUnits((prev) => [...prev, created]);
    void runServerMutation({
      action: () => erpApiClient.upsertUnit(created),
      onSuccess: (res) => setMeasureUnits((prev) => prev.map((x) => (x.id === created.id ? res.unit : x))),
      rollback: () => setMeasureUnits((prev) => prev.filter((x) => x.id !== created.id)),
      queueOp: {
        actionType: 'upsert',
        entityType: 'unit',
        entityId: created.id,
        summary: `إضافة وحدة: ${created.name}`,
        payload: created as unknown as Record<string, unknown>,
      },
    });
  };
  const handleUpdateUnit = (u: MeasureUnit) => {
    const prevUnit = measureUnits.find((x) => x.id === u.id);
    setMeasureUnits((prev) => prev.map((item) => (item.id === u.id ? u : item)));
    void runServerMutation({
      action: () => erpApiClient.upsertUnit(u),
      onSuccess: (res) => setMeasureUnits((prev) => prev.map((x) => (x.id === u.id ? res.unit : x))),
      rollback: () => {
        if (prevUnit) setMeasureUnits((prev) => prev.map((x) => (x.id === u.id ? prevUnit : x)));
      },
      queueOp: {
        actionType: 'upsert',
        entityType: 'unit',
        entityId: u.id,
        summary: `تعديل وحدة: ${u.name}`,
        payload: u as unknown as Record<string, unknown>,
      },
    });
  };
  const handleDeleteUnit = (id: string) => {
    const target = measureUnits.find((u) => u.id === id);
    if (!target) return;
    setMeasureUnits((prev) => prev.map((item) => (item.id === id ? { ...item, isDeleted: true } : item)));
    moveToRecycleBin('unit', target.id, `وحدة: ${target.name}`, false, target);
    void runServerMutation({
      action: () => erpApiClient.softDeleteUnit(id),
      rollback: () => setMeasureUnits((prev) => prev.map((x) => (x.id === id ? target : x))),
      queueOp: {
        actionType: 'soft_delete',
        entityType: 'unit',
        entityId: id,
        summary: `حذف وحدة: ${target.name}`,
        payload: { id },
      },
    });
  };

  const handleAddCurrency = (c: Omit<Currency, 'id'>) => {
    const created: Currency = { ...c, id: `cur-${Date.now()}` };
    setCurrencies((prev) => [...prev, created]);
    void runServerMutation({
      action: () => erpApiClient.upsertCurrency(created),
      onSuccess: (res) => setCurrencies(res.currencies),
      rollback: () => setCurrencies((prev) => prev.filter((x) => x.id !== created.id)),
      queueOp: {
        actionType: 'upsert',
        entityType: 'currency',
        entityId: created.id,
        summary: `إضافة عملة: ${created.name}`,
        payload: created as unknown as Record<string, unknown>,
      },
    });
  };
  const handleUpdateCurrency = (c: Currency) => {
    const prevCurrency = currencies.find((x) => x.id === c.id);
    setCurrencies((prev) => prev.map((item) => (item.id === c.id ? c : item)));
    void runServerMutation({
      action: () => erpApiClient.upsertCurrency(c),
      onSuccess: (res) => setCurrencies(res.currencies),
      rollback: () => {
        if (prevCurrency) setCurrencies((prev) => prev.map((x) => (x.id === c.id ? prevCurrency : x)));
      },
      queueOp: {
        actionType: 'upsert',
        entityType: 'currency',
        entityId: c.id,
        summary: `تعديل عملة: ${c.name}`,
        payload: c as unknown as Record<string, unknown>,
      },
    });
  };
  const handleDeleteCurrency = (id: string) => {
    const prevCurrencies = currencies;
    setCurrencies((prev) => prev.filter((item) => item.id !== id));
    void runServerMutation({
      action: () => erpApiClient.deleteCurrency(id),
      rollback: () => setCurrencies(prevCurrencies),
      queueOp: {
        actionType: 'soft_delete',
        entityType: 'currency',
        entityId: id,
        summary: 'حذف عملة',
        payload: { id },
      },
    });
  };
  const handleSetDefaultCurrency = (id: string) => {
    const prevCurrencies = currencies;
    setCurrencies((prev) => {
      const target = prev.find((c) => c.id === id);
      if (!target) return prev;
      const baseRate = target.exchangeRate > 0 ? target.exchangeRate : 1;
      return prev.map((c) =>
        c.id === id
          ? { ...c, isDefault: true, isActive: true, exchangeRate: 1 }
          : {
              ...c,
              isDefault: false,
              exchangeRate: Math.max(0.0001, Number((c.exchangeRate / baseRate).toFixed(4))),
            }
      );
    });
    void runServerMutation({
      action: () => erpApiClient.setDefaultCurrency(id),
      onSuccess: (res) => setCurrencies(res.currencies),
      rollback: () => setCurrencies(prevCurrencies),
    });
  };

  // Groups CRUD
  const handleAddAccountGroup = (g: Omit<AccountGroup, 'id'>) => {
    const created: AccountGroup = { ...g, id: `ag-${Date.now()}` };
    setAccountGroups((prev) => [...prev, created]);
    void runServerMutation({
      action: () => erpApiClient.upsertAccountGroup(created),
      onSuccess: (res) => setAccountGroups((prev) => prev.map((x) => (x.id === created.id ? res.group : x))),
      rollback: () => setAccountGroups((prev) => prev.filter((x) => x.id !== created.id)),
    });
  };
  const handleUpdateAccountGroup = (g: AccountGroup) => {
    const prevGroup = accountGroups.find((x) => x.id === g.id);
    setAccountGroups((prev) => prev.map((item) => (item.id === g.id ? g : item)));
    void runServerMutation({
      action: () => erpApiClient.upsertAccountGroup(g),
      onSuccess: (res) => setAccountGroups((prev) => prev.map((x) => (x.id === g.id ? res.group : x))),
      rollback: () => {
        if (prevGroup) setAccountGroups((prev) => prev.map((x) => (x.id === g.id ? prevGroup : x)));
      },
    });
  };
  const handleDeleteAccountGroup = (id: string) => {
    const prevGroups = accountGroups;
    setAccountGroups((prev) => prev.filter((item) => item.id !== id));
    void runServerMutation({
      action: () => erpApiClient.deleteAccountGroup(id),
      rollback: () => setAccountGroups(prevGroups),
    });
  };

  const handleAddCustomerGroup = (g: Omit<CustomerGroup, 'id'>) => {
    const created: CustomerGroup = { ...g, id: `cg-${Date.now()}` };
    setCustomerGroups((prev) => [...prev, created]);
    void runServerMutation({
      action: () => erpApiClient.upsertCustomerGroup(created),
      onSuccess: (res) => setCustomerGroups((prev) => prev.map((x) => (x.id === created.id ? res.group : x))),
      rollback: () => setCustomerGroups((prev) => prev.filter((x) => x.id !== created.id)),
    });
  };
  const handleUpdateCustomerGroup = (g: CustomerGroup) => {
    const prevGroup = customerGroups.find((x) => x.id === g.id);
    setCustomerGroups((prev) => prev.map((item) => (item.id === g.id ? g : item)));
    void runServerMutation({
      action: () => erpApiClient.upsertCustomerGroup(g),
      onSuccess: (res) => setCustomerGroups((prev) => prev.map((x) => (x.id === g.id ? res.group : x))),
      rollback: () => {
        if (prevGroup) setCustomerGroups((prev) => prev.map((x) => (x.id === g.id ? prevGroup : x)));
      },
    });
  };
  const handleDeleteCustomerGroup = (id: string) => {
    const prevGroups = customerGroups;
    setCustomerGroups((prev) => prev.filter((item) => item.id !== id));
    void runServerMutation({
      action: () => erpApiClient.deleteCustomerGroup(id),
      rollback: () => setCustomerGroups(prevGroups),
    });
  };

  const handleAddSupplierGroup = (g: Omit<SupplierGroup, 'id'>) => {
    const created: SupplierGroup = { ...g, id: `sg-${Date.now()}` };
    setSupplierGroups((prev) => [...prev, created]);
    void runServerMutation({
      action: () => erpApiClient.upsertSupplierGroup(created),
      onSuccess: (res) => setSupplierGroups((prev) => prev.map((x) => (x.id === created.id ? res.group : x))),
      rollback: () => setSupplierGroups((prev) => prev.filter((x) => x.id !== created.id)),
    });
  };
  const handleUpdateSupplierGroup = (g: SupplierGroup) => {
    const prevGroup = supplierGroups.find((x) => x.id === g.id);
    setSupplierGroups((prev) => prev.map((item) => (item.id === g.id ? g : item)));
    void runServerMutation({
      action: () => erpApiClient.upsertSupplierGroup(g),
      onSuccess: (res) => setSupplierGroups((prev) => prev.map((x) => (x.id === g.id ? res.group : x))),
      rollback: () => {
        if (prevGroup) setSupplierGroups((prev) => prev.map((x) => (x.id === g.id ? prevGroup : x)));
      },
    });
  };
  const handleDeleteSupplierGroup = (id: string) => {
    const prevGroups = supplierGroups;
    setSupplierGroups((prev) => prev.filter((item) => item.id !== id));
    void runServerMutation({
      action: () => erpApiClient.deleteSupplierGroup(id),
      rollback: () => setSupplierGroups(prevGroups),
    });
  };

  // COA CRUD
  const handleAddChartAccount = (acc: Omit<ChartAccount, 'id'>): ChartAccount => {
    const created: ChartAccount = { ...acc, id: `coa-${Date.now()}` };
    setChartAccounts((prev) => [...prev, created]);
    void runServerMutation({
      action: () => erpApiClient.upsertChartAccount(created),
      onSuccess: (res) => setChartAccounts((prev) => prev.map((x) => (x.id === created.id ? res.account : x))),
      rollback: () => setChartAccounts((prev) => prev.filter((x) => x.id !== created.id)),
      queueOp: {
        actionType: 'upsert',
        entityType: 'chartAccount',
        entityId: created.id,
        summary: `إضافة حساب: ${created.code} ${created.name}`,
        payload: created as unknown as Record<string, unknown>,
      },
    });
    return created;
  };
  const handleUpdateChartAccount = (acc: ChartAccount) => {
    const prevAcc = chartAccounts.find((x) => x.id === acc.id);
    setChartAccounts((prev) => prev.map((item) => (item.id === acc.id ? acc : item)));
    void runServerMutation({
      action: () => erpApiClient.upsertChartAccount(acc),
      onSuccess: (res) => setChartAccounts((prev) => prev.map((x) => (x.id === acc.id ? res.account : x))),
      rollback: () => {
        if (prevAcc) setChartAccounts((prev) => prev.map((x) => (x.id === acc.id ? prevAcc : x)));
      },
      queueOp: {
        actionType: 'upsert',
        entityType: 'chartAccount',
        entityId: acc.id,
        summary: `تعديل حساب: ${acc.code} ${acc.name}`,
        payload: acc as unknown as Record<string, unknown>,
      },
    });
  };
  const handleDeleteChartAccount = (id: string) => {
    const target = chartAccounts.find((a) => a.id === id);
    if (!target || target.isSystem) return;
    const prevAccounts = chartAccounts;
    setChartAccounts((prev) => prev.filter((item) => item.id !== id));
    recordAudit('delete', 'chartAccount', id, `حذف حساب من شجرة الحسابات: ${target.code} - ${target.name}`);
    void runServerMutation({
      action: () => erpApiClient.deleteChartAccount(id),
      rollback: () => setChartAccounts(prevAccounts),
      queueOp: {
        actionType: 'soft_delete',
        entityType: 'chartAccount',
        entityId: id,
        summary: `حذف حساب: ${target.code}`,
        payload: { id },
      },
    });
  };

  // Vouchers
  const handleSaveVoucherBatch = (
    lines: Omit<Voucher, 'id' | 'voucherNo' | 'batchId'>[],
    existingBatchKey?: string
  ): number => {
    if (lines.length === 0) return 0;
    if (!can('voucher.create')) {
      notify('ليس لديك صلاحية إنشاء أو تعديل السندات.', 'err');
      return 0;
    }
    for (const ln of lines) {
      if (!checkClosedPeriod(ln.date)) return 0;
    }

    let targetVoucherNo = vouchers.reduce((m, x) => Math.max(m, x.voucherNo), 500) + 1;
    let targetBatchId = `vb-${Date.now()}`;
    if (existingBatchKey) {
      const existing = vouchers.find((v) => (v.batchId || v.id) === existingBatchKey);
      if (existing) {
        targetVoucherNo = existing.voucherNo;
        targetBatchId = existing.batchId || existingBatchKey;
      }
    }

    const baseTime = Date.now();
    const createdRows: Voucher[] = lines.map((line, idx) => ({
      ...line,
      id: `v-${baseTime}-${idx}`,
      voucherNo: targetVoucherNo,
      batchId: targetBatchId,
      companyId: line.companyId ?? activeCompanyId,
      branchId: line.branchId ?? activeBranchId,
      status: settings.autoPostVouchers || settings.autoPostOperations ? 'posted' : 'draft',
      createdBy: currentUser?.uid,
      createdAt: new Date().toISOString(),
    }));

    const prevVouchers = vouchers;
    setVouchers((prev) => {
      const cleaned = existingBatchKey
        ? prev.filter((v) => (v.batchId || v.id) !== existingBatchKey)
        : prev;
      return [...createdRows, ...cleaned];
    });
    recordAudit(
      existingBatchKey ? 'update' : 'create',
      'voucher',
      targetBatchId,
      `حفظ سند ${createdRows[0].type === 'receipt' ? 'قبض' : 'صرف'} رقم #${targetVoucherNo} (${createdRows.length} سطور)`
    );
    void runServerMutation({
      action: () => erpApiClient.saveVoucherBatch(createdRows),
      onSuccess: (res) => {
        setVouchers((prev) => {
          const withoutBatch = prev.filter((v) => (v.batchId || v.id) !== targetBatchId);
          return [...res.vouchers, ...withoutBatch];
        });
      },
      rollback: () => setVouchers(prevVouchers),
      queueOp: {
        actionType: 'upsert',
        entityType: 'voucherBatch',
        entityId: targetBatchId,
        summary: `حفظ سند رقم #${targetVoucherNo}`,
        payload: { lines: createdRows },
      },
    });
    return targetVoucherNo;
  };

  const handleDeleteVoucherBatch = (batchKey: string) => {
    if (!can('voucher.delete')) {
      notify('ليس لديك صلاحية حذف السندات.', 'err');
      return;
    }
    const items = vouchers.filter((v) => (v.batchId || v.id) === batchKey);
    if (items.length === 0) return;
    const prevVouchers = vouchers;
    setVouchers((prev) =>
      prev.map((v) =>
        (v.batchId || v.id) === batchKey ? { ...v, isDeleted: true, deletedAt: new Date().toISOString() } : v
      )
    );
    moveToRecycleBin(
      'voucher',
      batchKey,
      `سند #${items[0].voucherNo} (${items[0].partyName})`,
      false,
      items
    );
    recordAudit('soft_delete', 'voucher', batchKey, `نقل السند #${items[0].voucherNo} لسلة المحذوفات`);
    void runServerMutation({
      action: () => erpApiClient.softDeleteVoucherBatch(batchKey),
      onSuccess: (res) => {
        if (res.recycleItems.length > 0) {
          setRecycleBin((prev) => [...res.recycleItems, ...prev]);
        }
      },
      rollback: () => setVouchers(prevVouchers),
      queueOp: {
        actionType: 'soft_delete',
        entityType: 'voucherBatch',
        entityId: batchKey,
        summary: `حذف السند #${items[0].voucherNo}`,
        payload: { batchKey },
      },
    });
  };

  const handleDeleteVoucher = (id: string) => {
    const target = vouchers.find((v) => v.id === id);
    if (!target) return;
    const prevVouchers = vouchers;
    setVouchers((prev) => prev.map((v) => (v.id === id ? { ...v, isDeleted: true } : v)));
    moveToRecycleBin('voucher', id, `سند #${target.voucherNo} — ${target.partyName}`, false, target);
    void runServerMutation({
      action: () => erpApiClient.softDeleteVoucher(id),
      onSuccess: (res) => {
        setRecycleBin((prev) => [res.recycleItem, ...prev]);
      },
      rollback: () => setVouchers(prevVouchers),
      queueOp: {
        actionType: 'soft_delete',
        entityType: 'voucher',
        entityId: id,
        summary: `حذف سند #${target.voucherNo}`,
        payload: { id },
      },
    });
  };

  // Cashbox Sessions & Transfers
  const handleOpenCashboxSession = (cashboxId: string, date: string, notes: string) => {
    if (!can('cashbox.manage_sessions')) {
      notify('ليس لديك صلاحية فتح ورديات الصناديق.', 'err');
      return;
    }
    const cbList = cashboxes.length > 0 ? cashboxes : INITIAL_CASHBOXES;
    const cb = cbList.find((c) => c.id === cashboxId);
    const balances = calculateCashboxBalances(
      cbList,
      activeVouchers,
      cashboxTransfers,
      settlements,
      activeJournalEntries,
      activeInvoices
    );
    const bal = balances.get(cashboxId)?.balance ?? 0;
    const nextNo = cashboxSessions.reduce((m, s) => Math.max(m, s.sessionNo), 100) + 1;
    const created: CashboxSession = {
      id: `cbs-${Date.now()}`,
      sessionNo: nextNo,
      cashboxId,
      cashboxName: cb?.name ?? 'الصندوق',
      date,
      openedAt: new Date().toISOString(),
      openedBy: currentUser?.displayName ?? 'أمين الصندوق',
      openingBalance: bal,
      expectedIn: 0,
      expectedOut: 0,
      expectedBalance: bal,
      countedBalance: null,
      variance: 0,
      status: 'open',
      notes,
      companyId: activeCompanyId,
      branchId: activeBranchId,
    };
    setCashboxSessions((prev) => [created, ...prev]);
    recordAudit('open_session', 'cashbox_session', created.id, `فتح وردية #${nextNo} لصندوق ${created.cashboxName}`);
    notify(`تم فتح وردية الصندوق رقم #${nextNo} بنجاح`);
    void runServerMutation({
      action: () => erpApiClient.openCashboxSession({ cashboxId, notes }),
      onSuccess: (res) => {
        setCashboxSessions((prev) => prev.map((s) => (s.id === created.id ? res.session : s)));
      },
      rollback: () => setCashboxSessions((prev) => prev.filter((s) => s.id !== created.id)),
    });
  };

  const handleCloseCashboxSession = (sessionId: string, countedBalance: number, notes: string) => {
    if (!can('cashbox.manage_sessions')) {
      notify('ليس لديك صلاحية إغلاق وجرد الصندوق.', 'err');
      return;
    }
    const cbList = cashboxes.length > 0 ? cashboxes : INITIAL_CASHBOXES;
    const prevSessions = cashboxSessions;
    const targetSession = prevSessions.find((s) => s.id === sessionId);
    const balances = calculateCashboxBalances(
      cbList,
      activeVouchers,
      cashboxTransfers,
      settlements,
      activeJournalEntries,
      activeInvoices
    );
    const expectedBal = targetSession ? (balances.get(targetSession.cashboxId)?.balance ?? targetSession.expectedBalance) : 0;
    const variance = roundMoney(countedBalance - expectedBal, 2);

    let localVarianceJeId: string | undefined;
    if (targetSession && Math.abs(variance) >= 0.01 && authMode === 'offlineDemo') {
      const cb = cbList.find((c) => c.id === targetSession.cashboxId);
      const cbAcc =
        chartAccounts.find((a) => a.id === cb?.chartAccountId) ??
        chartAccounts.find((a) => a.id === settings.mainCashboxAccountId) ??
        chartAccounts.find((a) => a.code === '110101') ??
        { id: 'coa-110101', code: '110101', name: cb?.name || 'الصندوق الرئيسي للوكالة' };
      const isShortage = variance < 0;
      const varianceAcc = isShortage
        ? chartAccounts.find((a) => a.id === settings.cashShortageAccountId) ??
          chartAccounts.find((a) => a.code === '5201') ??
          { id: 'coa-5201', code: '5201', name: 'عجز النقدية والصندوق' }
        : chartAccounts.find((a) => a.id === settings.cashSurplusAccountId) ??
          chartAccounts.find((a) => a.code === '4201') ??
          { id: 'coa-4201', code: '4201', name: 'فائض النقدية والصندوق' };
      const absVar = roundMoney(Math.abs(variance), 2);
      const nextEntryNo = journalEntries.reduce((m, j) => Math.max(m, j.entryNo), 100) + 1;
      const jeId = `je-cbs-${targetSession.id}-${Date.now()}`;
      localVarianceJeId = jeId;
      const je: JournalEntry = {
        id: jeId,
        entryNo: nextEntryNo,
        date: targetSession.date,
        type: 'قيد تسوية',
        reference: `CBS-${targetSession.sessionNo}`,
        description: `${isShortage ? 'عجز' : 'فائض'} جرد وردية صندوق #${targetSession.sessionNo} — ${targetSession.cashboxName}`,
        sourceType: 'cashbox_session',
        sourceId: targetSession.id,
        sourceRefKey: `cashbox_session:${targetSession.id}`,
        currencyCode: 'YER',
        exchangeRate: 1,
        isPosted: true,
        lifecycleStatus: 'posted',
        companyId: activeCompanyId,
        branchId: activeBranchId,
        createdBy: currentUser?.uid ?? 'local-cashier',
        lines: isShortage
          ? [
              {
                id: `jel-${jeId}-1`,
                accountId: varianceAcc.id,
                accountCode: varianceAcc.code,
                accountName: varianceAcc.name,
                partyKind: 'none',
                currencyCode: 'YER',
                exchangeRate: 1,
                debit: absVar,
                credit: 0,
                description: `إثبات عجز نقدية وردية #${targetSession.sessionNo}`,
              },
              {
                id: `jel-${jeId}-2`,
                accountId: cbAcc.id,
                accountCode: cbAcc.code,
                accountName: cbAcc.name,
                partyKind: 'none',
                currencyCode: 'YER',
                exchangeRate: 1,
                debit: 0,
                credit: absVar,
                description: `تسوية عجز جرد الصندوق #${targetSession.sessionNo}`,
              },
            ]
          : [
              {
                id: `jel-${jeId}-1`,
                accountId: cbAcc.id,
                accountCode: cbAcc.code,
                accountName: cbAcc.name,
                partyKind: 'none',
                currencyCode: 'YER',
                exchangeRate: 1,
                debit: absVar,
                credit: 0,
                description: `تسوية فائض جرد الصندوق #${targetSession.sessionNo}`,
              },
              {
                id: `jel-${jeId}-2`,
                accountId: varianceAcc.id,
                accountCode: varianceAcc.code,
                accountName: varianceAcc.name,
                partyKind: 'none',
                currencyCode: 'YER',
                exchangeRate: 1,
                debit: 0,
                credit: absVar,
                description: `إثبات فائض نقدية وردية #${targetSession.sessionNo}`,
              },
            ],
      };
      setJournalEntries((prev) => [...prev, je]);
    }

    setCashboxSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        return {
          ...s,
          closedAt: new Date().toISOString(),
          closedBy: currentUser?.displayName ?? 'أمين الصندوق',
          expectedBalance: expectedBal,
          countedBalance,
          variance,
          varianceJournalEntryId: localVarianceJeId ?? s.varianceJournalEntryId,
          status: 'closed',
          notes: notes || s.notes,
        };
      })
    );
    recordAudit('close_session', 'cashbox_session', sessionId, `إغلاق وجرد وردية صندوق (الجرد الفعلي: ${countedBalance})`);
    notify('تم إغلاق الوردية وحفظ نتيجة الجرد الفعلي بنجاح');
    void runServerMutation({
      action: () => erpApiClient.closeCashboxSession(sessionId, { countedBalance, notes }),
      onSuccess: (res) => {
        setCashboxSessions((prev) => prev.map((s) => (s.id === sessionId ? res.session : s)));
        if (res.session.varianceJournalEntryId) {
          void hydrateFromPostgres(activeCompanyId, activeBranchId).catch(() => {});
        }
      },
      rollback: () => setCashboxSessions(prevSessions),
    });
  };

  const handleCreateCashboxTransfer = (payload: {
    fromCashboxId: string;
    toCashboxId: string;
    amount: number;
    currencyCode: string;
    exchangeRate: number;
    date: string;
    notes: string;
  }): { ok: boolean; message?: string } => {
    if (!can('cashbox.transfer')) {
      return { ok: false, message: 'ليس لديك صلاحية التحويل بين الصناديق.' };
    }
    if (!assertCloudOnlineForFinalPosting()) {
      return { ok: false, message: 'لا يمكن ترحيل التحويل النقدي أثناء انقطاع الاتصال بقاعدة بيانات PostgreSQL.' };
    }
    const parsed = cashboxTransferValidationSchema.safeParse(payload);
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? 'بيانات التحويل غير صحيحة.' };
    }
    if (settings.enforceClosedPeriod) {
      const pCheck = assertPeriodOpen(payload.date, periods, fiscalYears, can('override.closed_period'));
      if (!pCheck.ok) return { ok: false, message: pCheck.message };
    }
    const cbList = cashboxes.length > 0 ? cashboxes : INITIAL_CASHBOXES;
    const baseAmount = roundMoney(payload.amount * payload.exchangeRate, 2);
    const balances = calculateCashboxBalances(
      cbList,
      activeVouchers,
      cashboxTransfers,
      settlements,
      activeJournalEntries,
      activeInvoices
    );
    const fromBal = balances.get(payload.fromCashboxId)?.balance ?? 0;
    if (settings.enforceCashboxBalance && baseAmount > fromBal && !can('override.negative_cashbox')) {
      return {
        ok: false,
        message: `رصيد الصندوق المُحوِّل (${fromBal}) لا يكفي لإتمام التحويل (${baseAmount}).`,
      };
    }

    const nextNo = cashboxTransfers.reduce((m, t) => Math.max(m, t.transferNo), 900) + 1;
    const fromCb = cbList.find((c) => c.id === payload.fromCashboxId);
    const toCb = cbList.find((c) => c.id === payload.toCashboxId);

    const transfer: CashboxTransfer = {
      id: `tr-${Date.now()}`,
      transferNo: nextNo,
      date: payload.date,
      fromCashboxId: payload.fromCashboxId,
      fromCashboxName: fromCb?.name ?? payload.fromCashboxId,
      toCashboxId: payload.toCashboxId,
      toCashboxName: toCb?.name ?? payload.toCashboxId,
      amount: payload.amount,
      currencyCode: payload.currencyCode,
      exchangeRate: payload.exchangeRate,
      baseAmount,
      notes: payload.notes,
      status: 'posted',
      companyId: activeCompanyId,
      branchId: activeBranchId,
      createdBy: currentUser?.uid ?? 'local-admin',
      postedBy: currentUser?.uid ?? 'local-admin',
    };
    const nextEntryNo = journalEntries.reduce((m, j) => Math.max(m, j.entryNo), 100) + 1;
    const je = generateCashboxTransferJournalEntry(
      transfer,
      nextEntryNo,
      cbList,
      chartAccounts,
      currentUser?.uid
    );
    transfer.journalEntryId = je.id;

    setCashboxTransfers((prev) => [transfer, ...prev]);
    setJournalEntries((prev) => [...prev, je]);
    recordAudit('transfer', 'cashbox_transfer', transfer.id, `تحويل نقدي #${nextNo} من ${transfer.fromCashboxName} إلى ${transfer.toCashboxName}`);

    void runServerMutation({
      action: () =>
        erpApiClient.createCashboxTransfer({
          fromCashboxId: payload.fromCashboxId,
          toCashboxId: payload.toCashboxId,
          amount: payload.amount,
          currencyCode: payload.currencyCode,
          date: payload.date,
          notes: payload.notes,
        }),
      onSuccess: (res) => {
        setCashboxTransfers((prev) => prev.map((t) => (t.id === transfer.id ? res.transfer : t)));
        setJournalEntries((prev) => [...prev.filter((j) => j.id !== je.id), res.journalEntry]);
      },
      rollback: () => {
        setCashboxTransfers((prev) => prev.filter((t) => t.id !== transfer.id));
        setJournalEntries((prev) => prev.filter((j) => j.id !== je.id));
      },
    });
    return { ok: true, message: `تم ترحيل التحويل النقدي #${nextNo} وتوليد القيد #${je.entryNo}` };
  };

  // Settlements Lifecycle (Draft -> Approve -> Post -> Reverse)
  const handleCreateSettlement = (
    draftSettlement: Omit<FarmerSettlement, 'id' | 'settlementNo'>
  ): FarmerSettlement => {
    const parsed = settlementValidationSchema.safeParse(draftSettlement);
    if (!parsed.success) {
      notify(parsed.error.issues[0]?.message ?? 'بيانات التسوية غير صالحة.', 'err');
    }
    const nextNo = settlements.reduce((m, s) => Math.max(m, s.settlementNo), 700) + 1;
    const created: FarmerSettlement = {
      ...draftSettlement,
      id: `set-${Date.now()}`,
      settlementNo: nextNo,
      companyId: activeCompanyId,
      branchId: activeBranchId,
      createdBy: currentUser?.uid ?? 'local-admin',
    };
    setSettlements((prev) => [created, ...prev]);
    recordAudit('create', 'settlement', created.id, `إنشاء مسودة تسوية #${nextNo} للمزارع ${created.supplierName}`, undefined, created);
    void runServerMutation({
      action: () => erpApiClient.createSettlement(created),
      onSuccess: (res) => {
        setSettlements((prev) => prev.map((s) => (s.id === created.id ? res.settlement : s)));
        if (res.settlement.status === 'posted') {
          void hydrateFromPostgres(activeCompanyId, activeBranchId).catch(() => {});
        }
      },
      rollback: () => setSettlements((prev) => prev.filter((s) => s.id !== created.id)),
      queueOp: {
        actionType: 'upsert',
        entityType: 'settlement',
        entityId: created.id,
        summary: `إنشاء مسودة تسوية #${nextNo}`,
        payload: created as unknown as Record<string, unknown>,
      },
    });
    return created;
  };

  const handleReviewSettlement = (id: string) => {
    if (!can('settlement.review') || !currentUser) {
      notify('ليس لديك صلاحية مراجعة تسويات المزارعين.', 'err');
      return;
    }
    const target = settlements.find((s) => s.id === id);
    if (!target || target.status !== 'draft') return;
    setSettlements((prev) =>
      prev.map((s) =>
        s.id === id ? { ...s, status: 'review', reviewedBy: currentUser.uid } : s
      )
    );
    recordAudit('review', 'settlement', id, `مراجعة تسوية #${target.settlementNo}`);
    void runServerMutation({
      action: () => erpApiClient.reviewSettlement(id),
      onSuccess: (res) => setSettlements((prev) => prev.map((s) => (s.id === id ? res.settlement : s))),
      rollback: () => setSettlements((prev) => prev.map((s) => (s.id === id ? target : s))),
    });
  };

  const handleApproveSettlement = (id: string) => {
    if (!can('settlement.approve') || !currentUser) {
      notify('ليس لديك صلاحية اعتماد تسويات المزارعين.', 'err');
      return;
    }
    const target = settlements.find((s) => s.id === id);
    if (!target || (target.status !== 'draft' && target.status !== 'review')) return;
    const sod = checkSeparationOfDuties('اعتماد التسوية', target.createdBy, currentUser, settings);
    if (!sod.allowed) {
      notify(sod.reason!, 'err');
      return;
    }
    setSettlements((prev) =>
      prev.map((s) =>
        s.id === id
          ? { ...s, status: 'approved', approvedBy: currentUser.uid }
          : s
      )
    );
    recordAudit('approve', 'settlement', id, `اعتماد تسوية #${target.settlementNo}`);
    void runServerMutation({
      action: () => erpApiClient.approveSettlement(id),
      onSuccess: (res) => setSettlements((prev) => prev.map((s) => (s.id === id ? res.settlement : s))),
      rollback: () => setSettlements((prev) => prev.map((s) => (s.id === id ? target : s))),
    });
  };

  const handlePostSettlement = (
    id: string,
    advanceIdsToOffset?: string[]
  ): { ok: boolean; message?: string } => {
    if (!can('settlement.post') || !currentUser) {
      return { ok: false, message: 'ليس لديك صلاحية ترحيل وصرف تسويات المزارعين.' };
    }
    if (!assertCloudOnlineForFinalPosting()) {
      return { ok: false, message: 'يُمنع ترحيل التسوية أثناء انقطاع الاتصال بقاعدة بيانات PostgreSQL.' };
    }
    const st = settlements.find((s) => s.id === id);
    if (!st) return { ok: false, message: 'التسوية غير موجودة.' };
    if (st.status === 'posted' || st.status === 'reversed') {
      return { ok: false, message: 'تم ترحيل أو عكس هذه التسوية مسبقاً.' };
    }
    if (settings.enforceClosedPeriod) {
      const pCheck = assertPeriodOpen(st.date, periods, fiscalYears, can('override.closed_period'));
      if (!pCheck.ok) return { ok: false, message: pCheck.message };
    }
    const sod = checkSeparationOfDuties('ترحيل وصرف التسوية', st.createdBy, currentUser, settings);
    if (!sod.allowed) return { ok: false, message: sod.reason };

    const cbList = cashboxes.length > 0 ? cashboxes : INITIAL_CASHBOXES;
    const baseAmt = roundMoney(st.paidAmount * (st.exchangeRate || 1), 2);
    if (st.paymentMethod !== 'offset' && settings.enforceCashboxBalance && !can('override.negative_cashbox')) {
      const balances = calculateCashboxBalances(
        cbList,
        activeVouchers,
        cashboxTransfers,
        settlements,
        activeJournalEntries,
        activeInvoices
      );
      const cbBal = balances.get(st.cashboxId)?.balance ?? 0;
      if (baseAmt > cbBal) {
        return {
          ok: false,
          message: `رصيد الصندوق (${cbBal}) لا يكفي لصرف مبلغ التسوية (${baseAmt}).`,
        };
      }
    }

    const prevVouchers = vouchers;
    const prevJournals = journalEntries;
    const prevSettlements = settlements;

    let linkedVoucherId = st.voucherId;
    if (st.paymentMethod !== 'offset' && !linkedVoucherId) {
      const nextVNo = vouchers.reduce((m, v) => Math.max(m, v.voucherNo), 500) + 1;
      const newVoucher: Voucher = {
        id: `v-set-${st.id}-${Date.now()}`,
        voucherNo: nextVNo,
        date: st.date,
        type: 'payment',
        partyKind: 'supplier',
        partyId: st.supplierId,
        partyName: st.supplierName,
        cashboxId: st.cashboxId,
        currencyCode: st.currencyCode,
        exchangeRate: st.exchangeRate,
        amount: st.paidAmount,
        notes: `صرف تسوية مستحقات المزارع #${st.settlementNo}`,
        status: 'posted',
        companyId: activeCompanyId,
        branchId: activeBranchId,
        createdBy: currentUser.uid,
      };
      linkedVoucherId = newVoucher.id;
      setVouchers((prev) => [newVoucher, ...prev]);
    }

    const sourceRefKey = `settlement:${st.id}`;
    const existingJe = journalEntries.find(
      (j) => !j.isDeleted && j.sourceRefKey === sourceRefKey && !j.isReversed
    );
    let jeId = existingJe?.id;
    let optimisticJeId: string | undefined;
    if (!existingJe) {
      const nextEntryNo = journalEntries.reduce((m, j) => Math.max(m, j.entryNo), 100) + 1;
      const je = generateSettlementJournalEntry(
        st,
        nextEntryNo,
        cbList,
        chartAccounts,
        currentUser.uid
      );
      jeId = je.id;
      optimisticJeId = je.id;
      setJournalEntries((prev) => [...prev, je]);
    }

    setSettlements((prev) =>
      prev.map((s) =>
        s.id === id
          ? {
              ...s,
              status: 'posted',
              voucherId: linkedVoucherId,
              journalEntryId: jeId,
              postedBy: currentUser.uid,
            }
          : s
      )
    );
    recordAudit('post', 'settlement', id, `ترحيل وصرف تسوية #${st.settlementNo} للمزارع ${st.supplierName}`);

    void runServerMutation({
      action: () => erpApiClient.postSettlement(id, advanceIdsToOffset),
      onSuccess: (res) => {
        setSettlements((prev) => prev.map((s) => (s.id === id ? res.settlement : s)));
        if (res.voucher) {
          setVouchers((prev) => [
            res.voucher!,
            ...prev.filter((v) => v.id !== linkedVoucherId && v.id !== res.voucher!.id),
          ]);
        }
        if (res.journalEntry) {
          setJournalEntries((prev) => [
            ...prev.filter((j) => j.id !== optimisticJeId && j.id !== res.journalEntry.id),
            res.journalEntry,
          ]);
        }
        if (Array.isArray(res.updatedInvoices) && res.updatedInvoices.length > 0) {
          const map = new Map(res.updatedInvoices.map((inv) => [inv.id, inv]));
          setInvoices((prev) => prev.map((inv) => map.get(inv.id) ?? inv));
        }
        if (advanceIdsToOffset && advanceIdsToOffset.length > 0) {
          void erpApiClient
            .listFarmerAdvances()
            .then((r) => setFarmerAdvances(r.advances))
            .catch(() => {});
        }
      },
      rollback: () => {
        setVouchers(prevVouchers);
        setJournalEntries(prevJournals);
        setSettlements(prevSettlements);
      },
    });
    return { ok: true, message: `تم ترحيل التسوية #${st.settlementNo} وإصدار سند الصرف والقيد بنجاح` };
  };

  const handleReverseSettlement = (id: string, reason: string) => {
    if (!can('settlement.reverse') || !currentUser) {
      notify('ليس لديك صلاحية عكس التسويات.', 'err');
      return;
    }
    if (!assertCloudOnlineForFinalPosting()) return;
    const st = settlements.find((s) => s.id === id);
    if (!st || st.status !== 'posted') return;

    const prevVouchers = vouchers;
    const prevJournals = journalEntries;
    const prevSettlements = settlements;

    if (st.voucherId) {
      setVouchers((prev) =>
        prev.map((v) => (v.id === st.voucherId ? { ...v, status: 'reversed' } : v))
      );
    }
    if (st.journalEntryId) {
      const origJe = journalEntries.find((j) => j.id === st.journalEntryId && !j.isReversed);
      if (origJe) {
        const nextEntryNo = journalEntries.reduce((m, j) => Math.max(m, j.entryNo), 100) + 1;
        const revJe = generateReversalJournalEntry(origJe, nextEntryNo, reason, currentUser.uid);
        setJournalEntries((prev) => [
          ...prev.map((j) => (j.id === origJe.id ? { ...j, isReversed: true } : j)),
          revJe,
        ]);
      }
    }
    setSettlements((prev) =>
      prev.map((s) =>
        s.id === id
          ? { ...s, status: 'reversed', reversedBy: currentUser.uid, notes: `${s.notes ? s.notes + ' | ' : ''}سبب العكس: ${reason}` }
          : s
      )
    );
    recordAudit('reverse', 'settlement', id, `عكس التسوية #${st.settlementNo}: ${reason}`);
    notify(`تم عكس التسوية #${st.settlementNo} وسند الصرف المرتبط بها`);

    void runServerMutation({
      action: () => erpApiClient.reverseSettlement(id, reason),
      onSuccess: () => {
        void hydrateFromPostgres(activeCompanyId, activeBranchId).catch(() => {});
      },
      rollback: () => {
        setVouchers(prevVouchers);
        setJournalEntries(prevJournals);
        setSettlements(prevSettlements);
      },
    });
  };

  // Journal Entries CRUD & Reversal
  const handleCreateJournalEntry = (entry: JournalEntry): boolean => {
    if (!can('journal.create')) {
      notify('ليس لديك صلاحية إنشاء قيود محاسبية.', 'err');
      return false;
    }
    const enriched: JournalEntry = {
      ...entry,
      companyId: entry.companyId ?? activeCompanyId,
      branchId: entry.branchId ?? activeBranchId,
      createdBy: currentUser?.uid,
    };
    const hasAmounts = enriched.lines.some(
      (l) => (Number(l.debit) || 0) > 0 || (Number(l.credit) || 0) > 0
    );
    setJournalEntries((prev) => [...prev, enriched]);

    // Blank 0/0 journal draft stays local in the editor until balanced lines are entered and saved
    if (!hasAmounts) {
      unsavedLocalJournalIdsRef.current.add(enriched.id);
      return true;
    }

    recordAudit('create', 'journalEntry', enriched.id, `إنشاء قيد محاسبي #${enriched.entryNo}`);
    void runServerMutation({
      action: () =>
        erpApiClient.createJournalEntry({
          ...enriched,
          postImmediately: Boolean(enriched.isPosted),
        }),
      onSuccess: (res) => {
        unsavedLocalJournalIdsRef.current.delete(enriched.id);
        setJournalEntries((prev) => prev.map((j) => (j.id === enriched.id ? res.journalEntry : j)));
      },
      rollback: () => setJournalEntries((prev) => prev.filter((j) => j.id !== enriched.id)),
      queueOp: enriched.isPosted
        ? undefined
        : {
            actionType: 'upsert',
            entityType: 'journalEntry',
            entityId: enriched.id,
            summary: `إنشاء مسودة قيد #${enriched.entryNo}`,
            payload: enriched as unknown as Record<string, unknown>,
          },
    });
    return true;
  };

  const handleSaveJournalEntry = async (updated: JournalEntry): Promise<boolean> => {
    if (!can('journal.create')) {
      notify('ليس لديك صلاحية حفظ القيود المحاسبية.', 'err');
      return false;
    }
    const prevEntries = journalEntries;
    const shouldOfflineAutoPost =
      authMode === 'offlineDemo' && Boolean(settings.autoPostOperations) && !updated.isPosted;
    const enriched: JournalEntry = {
      ...updated,
      companyId: updated.companyId ?? activeCompanyId,
      branchId: updated.branchId ?? activeBranchId,
      ...(shouldOfflineAutoPost
        ? {
            isPosted: true,
            lifecycleStatus: 'posted' as const,
            postedBy: currentUser?.uid,
            postedAt: new Date().toISOString(),
          }
        : {}),
    };
    setJournalEntries((prev) => {
      const exists = prev.some((j) => j.id === enriched.id);
      return exists ? prev.map((j) => (j.id === enriched.id ? enriched : j)) : [...prev, enriched];
    });
    recordAudit('update', 'journalEntry', enriched.id, `حفظ قيد محاسبي #${enriched.entryNo}`);
    const ok = await runServerMutation({
      action: () => erpApiClient.upsertJournalEntry(enriched),
      onSuccess: (res) => {
        unsavedLocalJournalIdsRef.current.delete(enriched.id);
        setJournalEntries((prev) => prev.map((j) => (j.id === enriched.id ? res.journalEntry : j)));
      },
      rollback: () => setJournalEntries(prevEntries),
      queueOp: {
        actionType: 'upsert',
        entityType: 'journalEntry',
        entityId: enriched.id,
        summary: `حفظ قيد #${enriched.entryNo}`,
        payload: enriched as unknown as Record<string, unknown>,
      },
    });
    return ok;
  };

  const handleReviewJournalEntry = (id: string) => {
    if (!can('journal.review') || !currentUser) {
      notify('ليس لديك صلاحية مراجعة القيود.', 'err');
      return;
    }
    if (unsavedLocalJournalIdsRef.current.has(id)) {
      notify('يرجى إدخال وحفظ سطور القيد المتوازنة أولاً قبل المراجعة.', 'err');
      return;
    }
    const je = journalEntries.find((j) => j.id === id);
    if (!je || je.isPosted) return;
    const prevJe = je;
    setJournalEntries((prev) =>
      prev.map((j) =>
        j.id === id
          ? { ...j, lifecycleStatus: 'review', reviewedBy: currentUser.uid, reviewedAt: new Date().toISOString() }
          : j
      )
    );
    recordAudit('review', 'journalEntry', id, `مراجعة قيد #${je.entryNo}`);
    void runServerMutation({
      action: () => erpApiClient.reviewJournalEntry(id),
      onSuccess: (res) => setJournalEntries((prev) => prev.map((j) => (j.id === id ? res.journalEntry : j))),
      rollback: () => setJournalEntries((prev) => prev.map((j) => (j.id === id ? prevJe : j))),
    });
  };

  const handleApproveJournalEntry = (id: string) => {
    if (!can('journal.approve') || !currentUser) {
      notify('ليس لديك صلاحية اعتماد القيود.', 'err');
      return;
    }
    if (unsavedLocalJournalIdsRef.current.has(id)) {
      notify('يرجى إدخال وحفظ سطور القيد المتوازنة أولاً قبل الاعتماد.', 'err');
      return;
    }
    const je = journalEntries.find((j) => j.id === id);
    if (!je || je.isPosted) return;
    const sod = checkSeparationOfDuties('اعتماد القيد', je.createdBy, currentUser, settings);
    if (!sod.allowed) {
      notify(sod.reason!, 'err');
      return;
    }
    const prevJe = je;
    setJournalEntries((prev) =>
      prev.map((j) =>
        j.id === id
          ? { ...j, lifecycleStatus: 'approved', approvedBy: currentUser.uid, approvedAt: new Date().toISOString() }
          : j
      )
    );
    recordAudit('approve', 'journalEntry', id, `اعتماد قيد #${je.entryNo}`);
    void runServerMutation({
      action: () => erpApiClient.approveJournalEntry(id),
      onSuccess: (res) => setJournalEntries((prev) => prev.map((j) => (j.id === id ? res.journalEntry : j))),
      rollback: () => setJournalEntries((prev) => prev.map((j) => (j.id === id ? prevJe : j))),
    });
  };

  const handleTogglePostJournalEntry = (id: string) => {
    if (!can('journal.post') || !currentUser) {
      notify('ليس لديك صلاحية ترحيل أو فك ترحيل القيود.', 'err');
      return;
    }
    if (unsavedLocalJournalIdsRef.current.has(id)) {
      notify('يرجى إدخال وحفظ سطور القيد المتوازنة أولاً قبل الترحيل.', 'err');
      return;
    }
    if (!assertCloudOnlineForFinalPosting()) return;
    const je = journalEntries.find((j) => j.id === id);
    if (!je) return;
    if (!checkClosedPeriod(je.date)) return;
    if (je.isPosted) {
      if (authMode === 'server' || authMode === 'cloud') {
        notify('القيود المرحلة لا يمكن تعديلها أو فك ترحيلها مباشرة في PostgreSQL — استخدم آلية القيد العكسي الموثق.', 'err');
        return;
      }
    } else {
      const sod = checkSeparationOfDuties('ترحيل القيد', je.createdBy, currentUser, settings);
      if (!sod.allowed) {
        notify(sod.reason!, 'err');
        return;
      }
    }
    const prevJe = je;
    setJournalEntries((prev) =>
      prev.map((j) =>
        j.id === id
          ? {
              ...j,
              isPosted: !j.isPosted,
              lifecycleStatus: !j.isPosted ? 'posted' : 'draft',
              postedBy: !j.isPosted ? currentUser.uid : undefined,
              postedAt: !j.isPosted ? new Date().toISOString() : undefined,
            }
          : j
      )
    );
    recordAudit(je.isPosted ? 'unpost' : 'post', 'journalEntry', id, `${je.isPosted ? 'فك ترحيل' : 'ترحيل'} قيد #${je.entryNo}`);
    if (!je.isPosted) {
      void runServerMutation({
        action: () => erpApiClient.postJournalEntry(id),
        onSuccess: (res) => {
          setJournalEntries((prev) => prev.map((j) => (j.id === id ? res.journalEntry : j)));
        },
        rollback: () => setJournalEntries((prev) => prev.map((j) => (j.id === id ? prevJe : j))),
      });
    }
  };

  const handleReverseJournalEntry = (id: string, reason: string) => {
    if (!can('journal.reverse') || !currentUser) {
      notify('ليس لديك صلاحية عكس القيود المرحلة.', 'err');
      return;
    }
    if (!assertCloudOnlineForFinalPosting()) return;
    const orig = journalEntries.find((j) => j.id === id);
    if (!orig || !orig.isPosted || orig.isReversed) return;
    if (!checkClosedPeriod(orig.date)) return;

    const prevEntries = journalEntries;
    const nextEntryNo = journalEntries.reduce((m, j) => Math.max(m, j.entryNo), 100) + 1;
    const revJe = generateReversalJournalEntry(orig, nextEntryNo, reason, currentUser.uid);
    setJournalEntries((prev) => [
      ...prev.map((j) => (j.id === id ? { ...j, isReversed: true } : j)),
      revJe,
    ]);
    recordAudit('reverse', 'journalEntry', id, `إصدار قيد عكسي #${revJe.entryNo} للقيد #${orig.entryNo}: ${reason}`);
    notify(`تم إصدار القيد العكسي المتوازن #${revJe.entryNo}`);
    void runServerMutation({
      action: () => erpApiClient.reverseJournalEntry(id, reason),
      onSuccess: (res) => {
        setJournalEntries((prev) => [
          ...prev.filter((j) => j.id !== id && j.id !== revJe.id && j.id !== res.reversal.id),
          res.original,
          res.reversal,
        ]);
      },
      rollback: () => setJournalEntries(prevEntries),
    });
  };

  const handleDeleteJournalEntry = (id: string) => {
    const target = journalEntries.find((j) => j.id === id);
    if (!target || target.isPosted) {
      notify('لا يمكن حذف قيد مرحل — استخدم خاصية القيد العكسي.', 'err');
      return;
    }
    if (unsavedLocalJournalIdsRef.current.has(id)) {
      unsavedLocalJournalIdsRef.current.delete(id);
      setJournalEntries((prev) => prev.filter((j) => j.id !== id));
      notify(`تم إلغاء مسودة القيد #${target.entryNo}`);
      return;
    }
    const prevEntries = journalEntries;
    setJournalEntries((prev) => prev.map((j) => (j.id === id ? { ...j, isDeleted: true } : j)));
    moveToRecycleBin('journalEntry', id, `قيد #${target.entryNo}`, false, target);
    void runServerMutation({
      action: () => erpApiClient.softDeleteJournalEntry(id),
      onSuccess: (res) => {
        setRecycleBin((prev) => [res.recycleItem, ...prev]);
      },
      rollback: () => setJournalEntries(prevEntries),
      queueOp: {
        actionType: 'soft_delete',
        entityType: 'journalEntry',
        entityId: id,
        summary: `حذف قيد #${target.entryNo}`,
        payload: { id },
      },
    });
  };

  // Recycle Bin Restore & Guarded Hard Delete
  const handleRestoreRecycleItem = (recycleId: string) => {
    if (!can('recycle.manage')) return;
    const item = recycleBin.find((r) => r.id === recycleId);
    if (!item) return;
    if (item.entityType === 'invoice') {
      setInvoices((prev) => prev.map((i) => (i.id === item.entityId ? { ...i, isDeleted: false } : i)));
    } else if (item.entityType === 'supplier') {
      setSuppliers((prev) => prev.map((s) => (s.id === item.entityId ? { ...s, isDeleted: false } : s)));
    } else if (item.entityType === 'customer') {
      setCustomers((prev) => prev.map((c) => (c.id === item.entityId ? { ...c, isDeleted: false } : c)));
    } else if (item.entityType === 'broker') {
      setBrokers((prev) => prev.map((b) => (b.id === item.entityId ? { ...b, isDeleted: false } : b)));
    } else if (item.entityType === 'item') {
      setProduceItems((prev) => prev.map((p) => (p.id === item.entityId ? { ...p, isDeleted: false } : p)));
    } else if (item.entityType === 'unit') {
      setMeasureUnits((prev) => prev.map((u) => (u.id === item.entityId ? { ...u, isDeleted: false } : u)));
    } else if (item.entityType === 'voucher') {
      setVouchers((prev) =>
        prev.map((v) =>
          v.id === item.entityId || (v.batchId || v.id) === item.entityId ? { ...v, isDeleted: false } : v
        )
      );
    } else if (item.entityType === 'journalEntry') {
      setJournalEntries((prev) => prev.map((j) => (j.id === item.entityId ? { ...j, isDeleted: false } : j)));
    }
    setRecycleBin((prev) => prev.filter((r) => r.id !== recycleId));
    recordAudit('restore', item.entityType, item.entityId, `استعادة "${item.displayName}" من سلة المحذوفات`);
    void runServerMutation({
      action: () => erpApiClient.restoreRecycleItem(recycleId),
      onSuccess: (res) => {
        applyWorkspaceSnapshot(res.workspace);
      },
      rollback: () => {
        void hydrateFromPostgres(activeCompanyId, activeBranchId).catch(() => {});
      },
    });
  };

  const handleHardDeleteRecycleItem = (recycleId: string): { ok: boolean; message?: string } => {
    if (!can('hard_delete')) {
      return { ok: false, message: 'صلاحية الحذف النهائي الدائم متاحة لمدير النظام العام فقط.' };
    }
    const item = recycleBin.find((r) => r.id === recycleId);
    if (!item) return { ok: false, message: 'العنصر غير موجود.' };
    if (Boolean(item.snapshot?.isPosted)) {
      return { ok: false, message: 'مرفوض: لا يُسمح بالحذف النهائي لأي سجل مالي مرحل أو مرتبط بقيود.' };
    }
    if (item.entityType === 'invoice') {
      setInvoices((prev) => prev.filter((i) => i.id !== item.entityId));
    } else if (item.entityType === 'supplier') {
      setSuppliers((prev) => prev.filter((s) => s.id !== item.entityId));
    } else if (item.entityType === 'customer') {
      setCustomers((prev) => prev.filter((c) => c.id !== item.entityId));
    } else if (item.entityType === 'broker') {
      setBrokers((prev) => prev.filter((b) => b.id !== item.entityId));
    } else if (item.entityType === 'item') {
      setProduceItems((prev) => prev.filter((p) => p.id !== item.entityId));
    } else if (item.entityType === 'unit') {
      setMeasureUnits((prev) => prev.filter((u) => u.id !== item.entityId));
    } else if (item.entityType === 'voucher') {
      setVouchers((prev) =>
        prev.filter((v) => v.id !== item.entityId && (v.batchId || v.id) !== item.entityId)
      );
    } else if (item.entityType === 'journalEntry') {
      setJournalEntries((prev) => prev.filter((j) => j.id !== item.entityId));
    }
    setRecycleBin((prev) => prev.filter((r) => r.id !== recycleId));
    recordAudit('hard_delete', item.entityType, item.entityId, `حذف نهائي دائم لـ "${item.displayName}"`);
    void runServerMutation({
      action: () => erpApiClient.hardDeleteRecycleItem(recycleId),
      rollback: () => {
        void hydrateFromPostgres(activeCompanyId, activeBranchId).catch(() => {});
      },
    });
    return { ok: true, message: `تم الحذف النهائي الدائم للعنصر "${item.displayName}".` };
  };

  // Backups Export & Verify/Restore
  const createSnapshotObj = async (labelPrefix = 'نسخة-احتياطية'): Promise<{
    snap: BackupSnapshot;
    envelopeJson: string;
  }> => {
    const coreData = JSON.stringify(snapshotPayload);
    const checksum = await computeSha256Hex(coreData);
    const envelope = {
      app: 'FARMER TRUST ERP',
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      checksum,
      counts: {
        invoices: invoices.length,
        suppliers: suppliers.length,
        customers: customers.length,
        vouchers: vouchers.length,
        journalEntries: journalEntries.length,
        settlements: settlements.length,
      },
      data: snapshotPayload,
    };
    const envelopeJson = JSON.stringify(envelope, null, 2);
    const snap: BackupSnapshot = {
      id: `bak-${Date.now()}`,
      name: `${labelPrefix}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`,
      createdAt: new Date().toISOString(),
      createdBy: currentUser?.displayName ?? 'النظام',
      sizeBytes: new Blob([envelopeJson]).size,
      checksum,
      counts: envelope.counts,
    };
    return { snap, envelopeJson };
  };

  const resolveAuthBearer = async (): Promise<string | null> => {
    const mem = getErpAuthToken() || serverToken;
    if (mem) return mem;
    if (firebaseUser) {
      try {
        return await firebaseUser.getIdToken();
      } catch {
        return null;
      }
    }
    return null;
  };

  const handleCreateAndDownloadBackup = async (passphrase?: string): Promise<BackupSnapshot> => {
    if ((authMode === 'server' || authMode === 'cloud') && isOnline) {
      const res = await erpApiClient.createEncryptedBackup(undefined, passphrase, undefined, true);
      setBackups((prev) => [res.snapshot, ...prev].slice(0, 50));
      const blob = new Blob([res.backupFileContent], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.snapshot.name;
      a.click();
      URL.revokeObjectURL(url);
      recordAudit(
        'backup',
        'system',
        res.snapshot.id,
        `تصدير نسخة احتياطية كاملة من PostgreSQL مشفرة AES-256-GCM (${res.snapshot.name})`
      );
      return res.snapshot;
    }

    const { snap, envelopeJson } = await createSnapshotObj('FarmerTrustERP-Backup');
    setBackups((prev) => [snap, ...prev].slice(0, 50));
    const blob = new Blob([envelopeJson], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = snap.name;
    a.click();
    URL.revokeObjectURL(url);
    recordAudit('backup', 'system', snap.id, `تصدير نسخة احتياطية محلية كاملة (${snap.name})`);
    return snap;
  };

  const handleVerifyAndRestoreJson = async (
    rawJson: string,
    passphrase?: string
  ): Promise<{
    ok: boolean;
    message: string;
    safetyBackupId?: string;
    verification?: {
      trialBalanceBalanced: boolean;
      totalDebit?: number;
      totalCredit?: number;
    };
  }> => {
    try {
      const parsed = JSON.parse(rawJson) as {
        checksum?: string;
        encryptedEnvelope?: Record<string, unknown>;
        data?: Partial<PersistedErpState>;
      };

      if ((authMode === 'server' || authMode === 'cloud') && isOnline) {
        const json = await erpApiClient.restoreBackup({
          rawBackupJson: rawJson,
          passphrase,
          applyToDatabase: true,
        });
        if (!json.ok) {
          return { ok: false, message: 'فشلت استعادة النسخة الاحتياطية على قاعدة البيانات.' };
        }
        if (json.workspace) {
          applyWorkspaceSnapshot(json.workspace);
        } else {
          await hydrateFromPostgres(activeCompanyId, activeBranchId);
        }
        recordAudit(
          'restore_backup',
          'system',
          json.safetyBackupId ?? `restore-${Date.now()}`,
          `استعادة كاملة لقاعدة بيانات PostgreSQL والتحقق من توازن ميزان المراجعة`
        );
        return {
          ok: true,
          message: json.safetyBackupId
            ? `تمت استعادة قاعدة بيانات PostgreSQL بنجاح (نسخة الأمان السابقة: ${json.safetyBackupId}).`
            : 'تمت استعادة قاعدة بيانات PostgreSQL بنجاح بعد التحقق.',
          safetyBackupId: json.safetyBackupId,
          verification: json.verification
            ? {
                trialBalanceBalanced: json.verification.trialBalanceBalanced,
                totalDebit: json.verification.totalDebit,
                totalCredit: json.verification.totalCredit,
              }
            : undefined,
        };
      }

      if (parsed.encryptedEnvelope) {
        return {
          ok: false,
          message: 'هذه النسخة مشفرة (AES-256-GCM) وتستلزم جلسة مصادقة موثقة من الخادم لفك التشفير والاستعادة.',
        };
      }

      const dataToRestore: Partial<PersistedErpState> | undefined = parsed.data;
      if (!dataToRestore || !Array.isArray(dataToRestore.invoices)) {
        return { ok: false, message: 'بنية ملف النسخة الاحتياطية غير مكتملة أو غير صالحة.' };
      }
      if (parsed.checksum) {
        const computed = await computeSha256Hex(JSON.stringify(dataToRestore));
        if (computed !== parsed.checksum) {
          return {
            ok: false,
            message: 'فشل التحقق من بصمة SHA-256: يبدو أن الملف تعرض للتعديل أو التلف.',
          };
        }
      }
      const { snap: preSnap } = await createSnapshotObj('حماية-قبل-الاستعادة');
      const restored = hydratePartialState(dataToRestore);
      setInvoices(restored.invoices);
      setSuppliers(restored.suppliers);
      setCustomers(restored.customers);
      setVouchers(restored.vouchers);
      setBrokers(restored.brokers);
      setChartAccounts(restored.chartAccounts);
      setProduceItems(restored.produceItems);
      setMeasureUnits(restored.measureUnits);
      setCurrencies(restored.currencies);
      setAccountGroups(restored.accountGroups);
      setCustomerGroups(restored.customerGroups);
      setSupplierGroups(restored.supplierGroups);
      setJournalEntries(restored.journalEntries);
      setCompanies(restored.companies);
      setBranches(restored.branches);
      setCenters(restored.centers);
      setPeriods(restored.periods);
      setRoles(restored.roles);
      setUsers(restored.users);
      setSettlements(restored.settlements);
      setCashboxSessions(restored.cashboxSessions);
      setCashboxTransfers(restored.cashboxTransfers);
      setSettings(restored.settings);
      setBackups((prev) => [preSnap, ...prev].slice(0, 50));
      recordAudit(
        'restore_backup',
        'system',
        preSnap.id,
        'استعادة نسخة احتياطية محلية بعد التحقق من SHA-256'
      );
      return { ok: true, message: 'تم التحقق من السلامة واستعادة كافة البيانات المحلية بنجاح.' };
    } catch (e) {
      return {
        ok: false,
        message: e instanceof Error ? e.message : 'تعذر قراءة أو استعادة ملف النسخة الاحتياطية.',
      };
    }
  };

  const handleRunScheduledBackup = async (): Promise<{
    ok: boolean;
    ran?: boolean;
    message?: string;
  }> => {
    if ((authMode !== 'server' && authMode !== 'cloud') || !isOnline) {
      return {
        ok: false,
        message: 'النسخ الاحتياطي المجدول على الخادم يتطلب اتصالاً نشطاً وجلسة موثقة.',
      };
    }
    try {
      const res = await erpApiClient.runScheduledBackup(true);
      if (res.snapshot) {
        setBackups((prev) =>
          [res.snapshot!, ...prev.filter((b) => b.id !== res.snapshot!.id)].slice(0, 50)
        );
        setSettings((prev) => ({ ...prev, lastAutoBackupAt: res.snapshot!.createdAt }));
        recordAudit(
          'backup',
          'system',
          res.snapshot.id,
          `تنفيذ نسخة احتياطية آلية مجدولة (${res.snapshot.name})`
        );
      }
      return {
        ok: true,
        ran: res.executed,
        message: res.executed
          ? `تم إنشاء النسخة الآلية (${res.snapshot?.name ?? ''})${
              res.prunedCount > 0 ? ` وحذف ${res.prunedCount} نسخة قديمة.` : ''
            }`
          : res.reason,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'تعذر تنفيذ النسخ الآلي.',
      };
    }
  };

  const handleDownloadBackupSnapshot = async (snapshotId: string): Promise<void> => {
    if ((authMode !== 'server' && authMode !== 'cloud') || !isOnline) {
      notify('تنزيل النسخ المحفوظة من PostgreSQL يتطلب اتصالاً نشطاً بالخادم.', 'err');
      return;
    }
    try {
      const res = await erpApiClient.downloadBackupSnapshot(snapshotId);
      const blob = new Blob([res.backupFileContent], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.snapshot.name || `${snapshotId}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify(`تم تنزيل ملف النسخة الاحتياطية (${res.snapshot.name}).`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذر تنزيل النسخة الاحتياطية.', 'err');
    }
  };

  const handleResetUserPassword = async (
    uid: string,
    newPassword: string
  ): Promise<{ ok: boolean; message?: string }> => {
    if (!can('users.manage')) {
      return { ok: false, message: 'ليس لديك صلاحية إعادة تعيين كلمات مرور المستخدمين.' };
    }
    if (authMode !== 'server' && authMode !== 'cloud') {
      return {
        ok: false,
        message: 'إعادة تعيين كلمة المرور متاحة عند الاتصال بالخادم (PostgreSQL) فقط.',
      };
    }
    try {
      const res = await erpApiClient.resetUserPassword(uid, newPassword);
      recordAudit('password_reset', 'user', uid, `إعادة تعيين كلمة مرور المستخدم (${res.email})`);
      notify(`تم تحديث كلمة مرور المستخدم وإلغاء ${res.revokedSessions} جلسة نشطة.`);
      return { ok: true, message: 'تم تعيين كلمة المرور الجديدة بنجاح.' };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'تعذر إعادة تعيين كلمة المرور.',
      };
    }
  };

  const handleOpenPartyLedgerFromBalances = (
    partyType: 'customers' | 'suppliers',
    partyId: string,
    lastActivityDate?: string
  ) => {
    const today = new Date().toISOString().slice(0, 10);
    const anchor = lastActivityDate || today;
    const fromDate = subtractDaysIso(anchor, 10);
    setPreselectedLedgerTarget({
      type: partyType,
      partyId,
      fromDate,
      toDate: today,
    });
    setActiveTab('ledger');
  };

  // Load per-user shortcut overrides from server when authenticated
  useEffect(() => {
    if ((authMode !== 'server' && authMode !== 'cloud') || !currentUser?.uid) return;
    let active = true;
    void erpApiClient
      .getUserShortcuts()
      .then((res) => {
        if (!active) return;
        const normalized = normalizeShortcutOverrides(res.shortcutOverrides);
        try {
          localStorage.setItem(
            `farmer_trust_shortcuts_${currentUser.uid}`,
            JSON.stringify(normalized)
          );
        } catch {
          // ignore storage error
        }
        setCurrentUser((prev) => (prev ? { ...prev, shortcutOverrides: normalized } : prev));
        setUsers((prev) =>
          prev.map((u) =>
            u.uid === currentUser.uid ? { ...u, shortcutOverrides: normalized } : u
          )
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authMode, currentUser?.uid]);

  const activeUserShortcuts = useMemo(() => {
    if (!currentUser) return {};
    if (
      currentUser.shortcutOverrides &&
      Object.keys(currentUser.shortcutOverrides).length > 0
    ) {
      return normalizeShortcutOverrides(currentUser.shortcutOverrides);
    }
    const matched = users.find((u) => u.uid === currentUser.uid);
    if (matched?.shortcutOverrides && Object.keys(matched.shortcutOverrides).length > 0) {
      return normalizeShortcutOverrides(matched.shortcutOverrides);
    }
    try {
      const raw = localStorage.getItem(`farmer_trust_shortcuts_${currentUser.uid}`);
      if (raw) {
        return normalizeShortcutOverrides(JSON.parse(raw) as Record<string, string>);
      }
    } catch {
      // ignore storage error
    }
    return {};
  }, [currentUser, users]);

  const handleSaveUserShortcuts = async (nextOverrides: Record<string, string>) => {
    const normalized = normalizeShortcutOverrides(nextOverrides);
    if (currentUser) {
      try {
        localStorage.setItem(
          `farmer_trust_shortcuts_${currentUser.uid}`,
          JSON.stringify(normalized)
        );
      } catch {
        // ignore storage error
      }
      setCurrentUser((prev) => (prev ? { ...prev, shortcutOverrides: normalized } : prev));
      setUsers((prev) =>
        prev.map((u) =>
          u.uid === currentUser.uid ? { ...u, shortcutOverrides: normalized } : u
        )
      );
    }
    if ((authMode === 'server' || authMode === 'cloud') && isOnline) {
      const res = await erpApiClient.updateUserShortcuts(normalized);
      const saved = normalizeShortcutOverrides(res.shortcutOverrides);
      if (currentUser) {
        try {
          localStorage.setItem(
            `farmer_trust_shortcuts_${currentUser.uid}`,
            JSON.stringify(saved)
          );
        } catch {
          // ignore storage error
        }
        setCurrentUser((prev) => (prev ? { ...prev, shortcutOverrides: saved } : prev));
        setUsers((prev) =>
          prev.map((u) => (u.uid === currentUser.uid ? { ...u, shortcutOverrides: saved } : u))
        );
      }
    }
    notify('تم حفظ اختصارات لوحة المفاتيح لحسابك بنجاح.');
  };

  // Global keyboard shortcuts listener (per-user customizable #4 + Enter-key navigation #2)
  useEffect(() => {
    const resolvedShortcuts = resolveShortcutMap(activeUserShortcuts);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.code === 'Escape') {
        if (shortcutsOpen) {
          e.preventDefault();
          setShortcutsOpen(false);
          return;
        }
        dispatchShortcutAction('closeModal');
        return;
      }

      if (!authMode) return;

      const eventCombo = formatKeyboardEventToCombo(e);
      if (eventCombo) {
        const helpDef = SHORTCUT_DEFINITIONS.find((d) => d.id === 'ui:toggleHelp');
        if (helpDef && matchesShortcutCombo(eventCombo, helpDef, resolvedShortcuts)) {
          e.preventDefault();
          setShortcutsOpen((prev) => !prev);
          return;
        }

        if (shortcutsOpen) return;

        for (const def of SHORTCUT_DEFINITIONS) {
          if (def.id === 'ui:toggleHelp' || def.id === 'action:closeModal') continue;
          if (!matchesShortcutCombo(eventCombo, def, resolvedShortcuts)) continue;

          if (def.id === 'action:delete') {
            const tag = (e.target as HTMLElement | null)?.tagName;
            if (!e.altKey && tag && (tag === 'INPUT' || tag === 'TEXTAREA')) {
              continue;
            }
          }

          if (def.uiAction === 'toggleDark') {
            e.preventDefault();
            handleToggleColorMode();
            return;
          }
          if (def.uiAction === 'newInvoiceGlobal') {
            e.preventDefault();
            handleCreateNewInvoice();
            return;
          }
          if (def.tabTarget) {
            if (canAccessTab(def.tabTarget)) {
              e.preventDefault();
              setActiveTab(def.tabTarget);
            }
            return;
          }
          if (def.actionTarget) {
            e.preventDefault();
            dispatchShortcutAction(def.actionTarget);
            return;
          }
        }
      }

      if (shortcutsOpen) return;

      // #2 Enter-key control navigation across form fields (bubble phase after child handlers)
      if (
        settings.enterKeyNavigation &&
        e.key === 'Enter' &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        !e.shiftKey &&
        !e.defaultPrevented
      ) {
        const target = e.target as HTMLElement | null;
        if (!target) return;
        const tag = target.tagName;
        if (tag !== 'INPUT' && tag !== 'SELECT') return;
        if (tag === 'INPUT') {
          const inputType = ((target as HTMLInputElement).type || '').toLowerCase();
          if (
            inputType === 'button' ||
            inputType === 'submit' ||
            inputType === 'reset' ||
            inputType === 'file'
          ) {
            return;
          }
        }
        if (
          target.getAttribute('data-autocomplete-open') === 'true' ||
          target.closest('[role="listbox"]') ||
          target.closest('[data-autocomplete-open="true"]')
        ) {
          return;
        }

        const scopeRoot =
          (target.closest('[role="dialog"]') as HTMLElement | null) ||
          document.querySelector('main');
        if (!scopeRoot) return;

        const candidates = Array.from(
          scopeRoot.querySelectorAll<HTMLElement>(
            'input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="file"]):not([disabled]):not([readonly]), select:not([disabled]), button[aria-haspopup="listbox"]:not([disabled])'
          )
        ).filter(
          (el) =>
            el.offsetParent !== null &&
            el.tabIndex !== -1 &&
            !el.closest('.print-only')
        );

        const idx = candidates.indexOf(target);
        if (idx >= 0 && idx + 1 < candidates.length) {
          e.preventDefault();
          const nextEl = candidates[idx + 1];
          nextEl.focus();
          if (nextEl instanceof HTMLInputElement && typeof nextEl.select === 'function') {
            try {
              nextEl.select();
            } catch {
              // ignore non-selectable input types (e.g. date/checkbox)
            }
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  if (!authMode) {
    return (
      <AuthGateModal
        loading={authLoading}
        error={authError}
        onGoogleLogin={handleGoogleLogin}
        onServerBootstrapAdmin={handleServerBootstrapAdmin}
        onServerLogin={handleServerLogin}
        onContinueOfflineMode={handleEnterOfflineMode}
      />
    );
  }

  const roleLabel = roles.find((r) => r.code === currentUser?.roleCode)?.nameAr ?? '';

  const handleToggleSidebarCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('farmer_trust_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  return (
    <div className="min-h-screen flex bg-[var(--erp-bg)] text-[var(--erp-text)]" dir="rtl">
      <SidebarNav
        activeTab={activeTab}
        onSelectTab={(tab) => {
          if (canAccessTab(tab)) {
            setActiveTab(tab);
          } else {
            notify('ليس لديك صلاحية الوصول إلى هذه الشاشة وفق دورك الوظيفي.', 'err');
          }
        }}
        canAccessTab={canAccessTab}
        collapsed={sidebarCollapsed}
        onToggleCollapse={handleToggleSidebarCollapse}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        companies={companies}
        branches={branches}
        activeCompanyId={activeCompanyId}
        activeBranchId={activeBranchId}
        onSelectCompany={handleSelectCompany}
        onSelectBranch={handleSelectBranch}
        currentUser={currentUser}
        roleLabel={roleLabel}
        authMode={authMode}
        onSignOut={handleSignOut}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopNav
          activeTab={activeTab}
          onOpenMobileMenu={() => setMobileSidebarOpen(true)}
          onNewInvoice={handleCreateNewInvoice}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          companies={companies}
          branches={branches}
          activeCompanyId={activeCompanyId}
          activeBranchId={activeBranchId}
          onSelectCompany={handleSelectCompany}
          onSelectBranch={handleSelectBranch}
          canAccessTab={canAccessTab}
          themePrefs={themePrefs}
          isDarkMode={isDarkMode}
          onUpdateThemePrefs={setThemePrefs}
          onToggleColorMode={handleToggleColorMode}
        />
        <ShortcutsModal
          isOpen={shortcutsOpen}
          onClose={() => setShortcutsOpen(false)}
          shortcutOverrides={activeUserShortcuts}
          userDisplayName={currentUser?.displayName}
          onSaveShortcuts={handleSaveUserShortcuts}
        />

        {globalNotice && (
          <div
            className={`no-print px-4 py-2 text-xs font-semibold flex items-center justify-between border-b ${
              globalNotice.kind === 'err'
                ? 'bg-red-600 text-white border-red-700'
                : 'bg-emerald-700 text-white border-emerald-800'
            }`}
          >
            <span>{globalNotice.text}</span>
            <button type="button" onClick={() => setGlobalNotice(null)} className="cursor-pointer font-bold px-2">
              ×
            </button>
          </div>
        )}

        <main className="flex-1 min-w-0">
        {!canAccessTab(activeTab) && (
          <div className="p-6 max-w-xl mx-auto mt-10 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] shadow-sm text-center space-y-3">
            <h2 className="text-base font-bold text-[var(--erp-heading-text)]">
              هذه الشاشة مقيدة بصلاحيات الدور الوظيفي
            </h2>
            <p className="text-xs text-[var(--erp-text-muted)]">
              لا يملك حسابك الحالي ({roleLabel || currentUser?.roleCode}) صلاحية فتح هذه الشاشة. يمكنك المتابعة في الشاشات المتاحة أو تسجيل الدخول بحساب بصلاحيات أعلى.
            </p>
            <button
              type="button"
              onClick={() => setActiveTab('invoice')}
              className="px-4 py-2 text-xs font-bold bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] hover:bg-[var(--erp-brand-hover)] rounded cursor-pointer"
            >
              العودة إلى فاتورة المبيعات
            </button>
          </div>
        )}
        {activeTab === 'dashboard' && canAccessTab('dashboard') && (
          <ExecutiveDashboard
            invoices={activeInvoices}
            suppliers={activeSuppliers}
            customers={activeCustomers}
            brokers={activeBrokers}
            vouchers={activeVouchers}
            cashboxes={cashboxes}
            cashboxSessions={activeCashboxSessions}
            transfers={activeCashboxTransfers}
            settlements={activeSettlements}
            journalEntries={activeJournalEntries}
            activeCompanyName={activeCompany?.name ?? settings.agencyName}
            activeBranchName={activeBranch?.name ?? 'المركز الرئيسي'}
            themeId={themePrefs.themeId}
            isDarkMode={isDarkMode}
            onNavigate={setActiveTab}
            onOpenInvoice={(id) => {
              setCurrentInvoiceId(id);
              setIsEditingInvoice(false);
              setActiveTab('invoice');
            }}
          />
        )}

        {activeTab === 'invoice' && (
          <InvoiceWorkspace
            invoices={activeInvoices}
            currentInvoiceId={currentInvoiceId}
            suppliers={activeSuppliers}
            customers={activeCustomers}
            supplierGroups={supplierGroups}
            customerGroups={customerGroups}
            items={activeItemNames}
            produceItems={activeProduceItems}
            units={unitNames}
            centers={centerNames.length > 0 ? centerNames : ['الوكالة']}
            reps={repNames}
            cashboxes={cashboxes}
            brokers={activeBrokers}
            chartAccounts={activeChartAccounts}
            currencies={activeCurrencies}
            settings={settings}
            isEditing={isEditingInvoice}
            operatingMode={activeCompany?.operatingMode ?? settings.operatingMode}
            defaultCommissionRate={settings.defaultCommissionRate}
            onSetIsEditing={setIsEditingInvoice}
            onSelectInvoice={(id) => setCurrentInvoiceId(id)}
            onCreateNewInvoice={handleCreateNewInvoice}
            onCopyInvoice={handleCopyInvoice}
            onSaveInvoice={handleSaveInvoice}
            onReviewInvoice={handleReviewInvoice}
            onApproveInvoice={handleApproveInvoice}
            onTogglePostInvoice={handleTogglePostInvoice}
            onReverseInvoice={handleReverseInvoice}
            onDeleteInvoice={handleDeleteInvoice}
            onAddSupplier={handleAddSupplier}
            onAddCustomer={handleAddCustomer}
          />
        )}

        {activeTab === 'invoiceExpenses' && canAccessTab('invoiceExpenses') && (
          <InvoiceExpensesScreen
            settings={settings}
            canManage={can('settings.manage')}
            onSaveSettings={handleUpdateSettings}
          />
        )}

        {activeTab === 'inventory' && canAccessTab('inventory') && (
          <InventoryConsignmentScreen
            suppliers={activeSuppliers}
            produceItems={activeProduceItems}
            cashboxes={cashboxes}
            currencies={activeCurrencies}
            canManageInventory={can('inventory.manage')}
            canApproveOrPostAdvances={can('settlement.post') || can('voucher.post')}
            authMode={authMode}
            onNotify={notify}
            onRefreshWorkspace={async () => {
              if (authMode === 'server' || authMode === 'cloud') {
                await hydrateFromPostgres(activeCompanyId, activeBranchId);
              }
            }}
          />
        )}

        {activeTab === 'directory' && (
          <PartiesDirectory
            suppliers={activeSuppliers}
            customers={activeCustomers}
            brokers={activeBrokers}
            supplierGroups={supplierGroups}
            customerGroups={customerGroups}
            invoices={activeInvoices}
            vouchers={activeVouchers}
            onAddSupplier={handleAddSupplier}
            onUpdateSupplier={handleUpdateSupplier}
            onDeleteSupplier={handleDeleteSupplier}
            onAddCustomer={handleAddCustomer}
            onUpdateCustomer={handleUpdateCustomer}
            onDeleteCustomer={handleDeleteCustomer}
            onAddBroker={handleAddBroker}
            onUpdateBroker={handleUpdateBroker}
            onDeleteBroker={handleDeleteBroker}
            onBulkImportSuppliers={handleBulkImportSuppliers}
            onBulkImportCustomers={handleBulkImportCustomers}
            onBulkImportBrokers={handleBulkImportBrokers}
            onOpenLedger={(ledgerType = 'suppliers', partyId) => {
              setPreselectedLedgerTarget({ type: ledgerType, partyId });
              setActiveTab('ledger');
            }}
          />
        )}

        {activeTab === 'warehousesLocations' && canAccessTab('warehousesLocations') && (
          <WarehousesLocationsScreen
            branches={branches.filter((b) => b.companyId === activeCompanyId)}
            items={activeProduceItems}
            canManage={can('inventory.manage')}
            onNotify={(msg, type) => notify(msg, type === 'error' ? 'err' : 'ok')}
            onRefreshWorkspace={async () => {
              if (authMode === 'server' || authMode === 'cloud') {
                await hydrateFromPostgres(activeCompanyId, activeBranchId);
              }
            }}
          />
        )}

        {activeTab === 'procurement' && canAccessTab('procurement') && (
          <ProcurementWorkspace
            suppliers={activeSuppliers}
            items={activeProduceItems}
            cashboxes={cashboxes}
            currencies={activeCurrencies}
            canCreate={can('purchases.create')}
            canApprove={can('purchases.approve')}
            canPost={can('purchases.post')}
            canReturn={can('purchases.return')}
            onNotify={(msg, type) => notify(msg, type === 'error' ? 'err' : 'ok')}
            onRefreshWorkspace={async () => {
              if (authMode === 'server' || authMode === 'cloud') {
                await hydrateFromPostgres(activeCompanyId, activeBranchId);
              }
            }}
          />
        )}

        {activeTab === 'commercialSales' && canAccessTab('commercialSales') && (
          <CommercialSalesWorkspace
            customers={activeCustomers}
            items={activeProduceItems}
            cashboxes={cashboxes}
            currencies={activeCurrencies}
            canCreate={can('sales.create')}
            canPost={can('sales.post')}
            canApproveDiscount={can('sales.discount.approve')}
            canViewProfit={can('reports.profit.view')}
            canReturn={can('sales.return')}
            onNotify={(msg, type) => notify(msg, type === 'error' ? 'err' : 'ok')}
            onRefreshWorkspace={async () => {
              if (authMode === 'server' || authMode === 'cloud') {
                await hydrateFromPostgres(activeCompanyId, activeBranchId);
              }
            }}
          />
        )}

        {(activeTab === 'stockCounts' || activeTab === 'ownershipTransfers') &&
          canAccessTab(activeTab) && (
            <StockCountsAndOwnershipScreen
              mode={activeTab === 'stockCounts' ? 'stockCounts' : 'ownershipTransfers'}
              items={activeProduceItems}
              suppliers={activeSuppliers}
              canAdjust={can('inventory.adjust')}
              canPost={can('inventory.post')}
              onNotify={(msg, type) => notify(msg, type === 'error' ? 'err' : 'ok')}
              onRefreshWorkspace={async () => {
                if (authMode === 'server' || authMode === 'cloud') {
                  await hydrateFromPostgres(activeCompanyId, activeBranchId);
                }
              }}
            />
          )}

        {activeTab === 'commercialReports' && canAccessTab('commercialReports') && (
          <CommercialReportsCenter
            items={activeProduceItems}
            onNotify={(msg, type) => notify(msg, type === 'error' ? 'err' : 'ok')}
          />
        )}

        {activeTab === 'items' && (
          <ItemsScreen
            items={activeProduceItems}
            units={activeMeasureUnits}
            invoices={activeInvoices}
            operatingMode={activeCompany?.operatingMode ?? settings.operatingMode}
            onAddItem={handleAddItem}
            onUpdateItem={handleUpdateItem}
            onDeleteItem={handleDeleteItem}
            onBulkImportItems={handleBulkImportItems}
            onRefreshWorkspace={async () => {
              if (authMode === 'server' || authMode === 'cloud') {
                await hydrateFromPostgres(activeCompanyId, activeBranchId);
              }
            }}
          />
        )}

        {activeTab === 'units' && (
          <UnitsScreen
            units={activeMeasureUnits}
            invoices={activeInvoices}
            onAddUnit={handleAddUnit}
            onUpdateUnit={handleUpdateUnit}
            onDeleteUnit={handleDeleteUnit}
          />
        )}

        {activeTab === 'currencies' && (
          <CurrenciesScreen
            currencies={activeCurrencies}
            invoices={activeInvoices}
            vouchers={activeVouchers}
            onAddCurrency={handleAddCurrency}
            onUpdateCurrency={handleUpdateCurrency}
            onDeleteCurrency={handleDeleteCurrency}
            onSetDefaultCurrency={handleSetDefaultCurrency}
          />
        )}

        {activeTab === 'accountGroups' && (
          <AccountGroupsScreen
            groups={accountGroups}
            chartAccounts={activeChartAccounts}
            onAddGroup={handleAddAccountGroup}
            onUpdateGroup={handleUpdateAccountGroup}
            onDeleteGroup={handleDeleteAccountGroup}
            onSwitchTab={setActiveTab}
          />
        )}

        {activeTab === 'customerGroups' && (
          <CustomerGroupsScreen
            groups={customerGroups}
            customers={activeCustomers}
            invoices={activeInvoices}
            vouchers={activeVouchers}
            onAddGroup={handleAddCustomerGroup}
            onUpdateGroup={handleUpdateCustomerGroup}
            onDeleteGroup={handleDeleteCustomerGroup}
            onSwitchTab={setActiveTab}
          />
        )}

        {activeTab === 'supplierGroups' && (
          <SupplierGroupsScreen
            groups={supplierGroups}
            suppliers={activeSuppliers}
            invoices={activeInvoices}
            vouchers={activeVouchers}
            onAddGroup={handleAddSupplierGroup}
            onUpdateGroup={handleUpdateSupplierGroup}
            onDeleteGroup={handleDeleteSupplierGroup}
            onSwitchTab={setActiveTab}
          />
        )}

        {activeTab === 'coa' && (
          <ChartOfAccountsTree
            accounts={activeChartAccounts}
            accountGroups={accountGroups}
            invoices={activeInvoices}
            suppliers={activeSuppliers}
            customers={activeCustomers}
            brokers={activeBrokers}
            vouchers={activeVouchers}
            cashboxes={cashboxes}
            journalEntries={activeJournalEntries}
            transfers={cashboxTransfers}
            onAddAccount={handleAddChartAccount}
            onUpdateAccount={handleUpdateChartAccount}
            onDeleteAccount={handleDeleteChartAccount}
          />
        )}

        {activeTab === 'customerBalances' && canAccessTab('customerBalances') && (
          <PartyBalancesScreen
            mode="customers"
            customers={activeCustomers}
            suppliers={activeSuppliers}
            invoices={activeInvoices}
            vouchers={activeVouchers}
            settlements={activeSettlements}
            currencies={activeCurrencies}
            customerGroups={customerGroups}
            supplierGroups={supplierGroups}
            settings={settings}
            onOpenPartyLedger={handleOpenPartyLedgerFromBalances}
          />
        )}

        {activeTab === 'supplierBalances' && canAccessTab('supplierBalances') && (
          <PartyBalancesScreen
            mode="suppliers"
            customers={activeCustomers}
            suppliers={activeSuppliers}
            invoices={activeInvoices}
            vouchers={activeVouchers}
            settlements={activeSettlements}
            currencies={activeCurrencies}
            customerGroups={customerGroups}
            supplierGroups={supplierGroups}
            settings={settings}
            onOpenPartyLedger={handleOpenPartyLedgerFromBalances}
          />
        )}

        {activeTab === 'ledger' && (
          <AccountsLedger
            invoices={activeInvoices}
            suppliers={activeSuppliers}
            customers={activeCustomers}
            brokers={activeBrokers}
            vouchers={activeVouchers}
            chartAccounts={activeChartAccounts}
            journalEntries={activeJournalEntries}
            currencies={activeCurrencies}
            supplierGroups={supplierGroups}
            customerGroups={customerGroups}
            settings={settings}
            initialLedgerTarget={preselectedLedgerTarget}
            onOpenInvoice={(id) => {
              setCurrentInvoiceId(id);
              setIsEditingInvoice(false);
              setActiveTab('invoice');
            }}
            onQuickVoucher={(type, partyId, partyKind) => {
              setPreselectedVoucherDraft({ type, partyId, partyKind });
              setActiveTab('vouchers');
            }}
          />
        )}

        {activeTab === 'vouchers' && (
          <VouchersAndCashbox
            vouchers={activeVouchers}
            invoices={activeInvoices}
            suppliers={activeSuppliers}
            customers={activeCustomers}
            brokers={activeBrokers}
            supplierGroups={supplierGroups}
            customerGroups={customerGroups}
            cashboxes={cashboxes}
            currencies={activeCurrencies}
            sessions={activeCashboxSessions}
            transfers={activeCashboxTransfers}
            settlements={activeSettlements}
            journalEntries={activeJournalEntries}
            chartAccounts={activeChartAccounts}
            showCollectorsInCashboxList={settings.showCollectorsInCashboxList}
            enforceCashboxBalance={settings.enforceCashboxBalance}
            canOverrideNegativeCashbox={can('override.negative_cashbox')}
            onOpenCashboxSession={handleOpenCashboxSession}
            onCloseCashboxSession={handleCloseCashboxSession}
            onCreateCashboxTransfer={handleCreateCashboxTransfer}
            preselectedDraft={preselectedVoucherDraft}
            onSaveVoucherBatch={handleSaveVoucherBatch}
            onDeleteVoucherBatch={handleDeleteVoucherBatch}
            onDeleteVoucher={handleDeleteVoucher}
          />
        )}

        {activeTab === 'settlements' && canAccessTab('settlements') && (
          <SettlementsScreen
            suppliers={activeSuppliers}
            invoices={activeInvoices}
            vouchers={activeVouchers}
            settlements={activeSettlements}
            farmerAdvances={farmerAdvances}
            cashboxes={cashboxes}
            currencies={activeCurrencies}
            settings={settings}
            canReview={can('settlement.review')}
            canApprove={can('settlement.approve')}
            canPost={can('settlement.post')}
            canReverse={can('settlement.reverse')}
            canOverrideOverpay={can('override.overpay')}
            onCreateSettlement={handleCreateSettlement}
            onReviewSettlement={handleReviewSettlement}
            onApproveSettlement={handleApproveSettlement}
            onPostSettlement={handlePostSettlement}
            onReverseSettlement={handleReverseSettlement}
            onOpenInvoice={(id) => {
              setCurrentInvoiceId(id);
              setIsEditingInvoice(false);
              setActiveTab('invoice');
            }}
          />
        )}

        {(activeTab === 'journalEntry' || activeTab === 'journalReport') && (
          <JournalEntriesWorkspace
            mode={activeTab === 'journalReport' ? 'report' : 'entry'}
            journalEntries={activeJournalEntries}
            chartAccounts={activeChartAccounts}
            suppliers={activeSuppliers}
            customers={activeCustomers}
            brokers={activeBrokers}
            currencies={activeCurrencies}
            invoices={activeInvoices}
            vouchers={activeVouchers}
            cashboxes={cashboxes}
            onCreateJournalEntry={handleCreateJournalEntry}
            onSaveJournalEntry={handleSaveJournalEntry}
            onReviewJournalEntry={handleReviewJournalEntry}
            onApproveJournalEntry={handleApproveJournalEntry}
            onTogglePostJournalEntry={handleTogglePostJournalEntry}
            onReverseJournalEntry={handleReverseJournalEntry}
            onDeleteJournalEntry={handleDeleteJournalEntry}
            onChangeTab={setActiveTab}
            onOpenInvoice={(id) => {
              setCurrentInvoiceId(id);
              setIsEditingInvoice(false);
              setActiveTab('invoice');
            }}
          />
        )}

        {activeTab === 'reports' && (
          <AgencyReports
            invoices={activeInvoices}
            suppliers={activeSuppliers}
            customers={activeCustomers}
            brokers={activeBrokers}
            vouchers={activeVouchers}
            journalEntries={activeJournalEntries}
            settlements={activeSettlements}
            currencies={activeCurrencies}
            supplierGroups={supplierGroups}
            customerGroups={customerGroups}
            settings={settings}
            onOpenInvoice={(id) => {
              setCurrentInvoiceId(id);
              setIsEditingInvoice(false);
              setActiveTab('invoice');
            }}
          />
        )}

        {activeTab === 'financialStatements' && canAccessTab('financialStatements') && (
          <FinancialStatementsCenter
            accounts={activeChartAccounts}
            invoices={activeInvoices}
            vouchers={activeVouchers}
            suppliers={activeSuppliers}
            customers={activeCustomers}
            brokers={activeBrokers}
            cashboxes={cashboxes}
            journalEntries={activeJournalEntries}
            transfers={cashboxTransfers}
            settlements={settlements}
            currencies={activeCurrencies}
            settings={settings}
            agencyName={settings.agencyName}
          />
        )}

        {activeTab === 'orgSettings' && canAccessTab('orgSettings') && (
          <OrgManagementScreen
            companies={companies}
            branches={branches}
            centers={centers}
            fiscalYears={fiscalYears}
            periods={periods}
            activeCompanyId={activeCompanyId}
            activeBranchId={activeBranchId}
            onSelectCompany={handleSelectCompany}
            onSelectBranch={handleSelectBranch}
            onAddBranch={(b) => {
              const tempId = `br-${Date.now()}`;
              setBranches((prev) => [...prev, { ...b, id: tempId }]);
              void runServerMutation({
                action: () => erpApiClient.addBranch({ name: b.name, city: b.city, phone: b.phone }),
                onSuccess: (res) => {
                  setBranches((prev) => prev.map((x) => (x.id === tempId ? res.branch : x)));
                },
                rollback: () => setBranches((prev) => prev.filter((x) => x.id !== tempId)),
              });
            }}
            onAddCenter={(c) => {
              const tempId = `ctr-${Date.now()}`;
              setCenters((prev) => [...prev, { ...c, id: tempId }]);
              void runServerMutation({
                action: () =>
                  erpApiClient.addCenter({
                    name: c.name,
                    branchId: c.branchId,
                    commissionRateDefault: c.commissionRateDefault,
                  }),
                onSuccess: (res) => {
                  setCenters((prev) => prev.map((x) => (x.id === tempId ? res.center : x)));
                },
                rollback: () => setCenters((prev) => prev.filter((x) => x.id !== tempId)),
              });
            }}
            onTogglePeriodStatus={(periodId, nextStatus) => {
              const prevPeriods = periods;
              setPeriods((prev) =>
                prev.map((p) => (p.id === periodId ? { ...p, status: nextStatus } : p))
              );
              recordAudit('period_status', 'period', periodId, `تغيير حالة الفترة المحاسبية إلى ${nextStatus}`);
              void runServerMutation({
                action: () => erpApiClient.togglePeriodStatus(periodId),
                onSuccess: (res) => {
                  setPeriods((prev) => prev.map((p) => (p.id === periodId ? res.period : p)));
                },
                rollback: () => setPeriods(prevPeriods),
              });
            }}
            onToggleCompanyOperatingMode={(companyId, mode) => {
              const prevCompanies = companies;
              const prevSettings = settings;
              setCompanies((prev) =>
                prev.map((c) => (c.id === companyId ? { ...c, operatingMode: mode } : c))
              );
              setSettings((prev) => ({ ...prev, operatingMode: mode }));
              void runServerMutation({
                action: () => erpApiClient.updateCompanyOperatingMode(mode),
                onSuccess: (res) => {
                  setCompanies((prev) => prev.map((c) => (c.id === res.company.id ? res.company : c)));
                  setSettings((prev) => ({ ...prev, ...res.settings }));
                },
                rollback: () => {
                  setCompanies(prevCompanies);
                  setSettings(prevSettings);
                },
              });
            }}
          />
        )}

        {activeTab === 'usersRoles' && canAccessTab('usersRoles') && currentUser && (
          <UsersRolesScreen
            users={users}
            currentUser={currentUser}
            roles={roles}
            companies={companies}
            branches={branches}
            onSwitchActiveLocalUser={
              authMode === 'offlineDemo'
                ? (uid) => {
                    const target = users.find((u) => u.uid === uid);
                    if (target) setCurrentUser(target);
                  }
                : undefined
            }
            onUpdateUserRole={(uid, roleCode: RoleCode) => {
              const prevUsers = users;
              setUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, roleCode } : u)));
              if (currentUser.uid === uid) setCurrentUser({ ...currentUser, roleCode });
              recordAudit('role_change', 'user', uid, `تغيير الدور الوظيفي إلى ${roleCode}`);
              void runServerMutation({
                action: () => erpApiClient.updateUserRole(uid, roleCode),
                onSuccess: (res) => {
                  setUsers((prev) => prev.map((u) => (u.uid === uid ? res.user : u)));
                },
                rollback: () => setUsers(prevUsers),
              });
            }}
            onToggleUserActive={(uid) => {
              const prevUsers = users;
              setUsers((prev) =>
                prev.map((u) => (u.uid === uid ? { ...u, isActive: !u.isActive } : u))
              );
              void runServerMutation({
                action: () => erpApiClient.toggleUserActive(uid),
                onSuccess: (res) => {
                  setUsers((prev) => prev.map((u) => (u.uid === uid ? res.user : u)));
                },
                rollback: () => setUsers(prevUsers),
              });
            }}
            onToggleRolePermission={(roleCode, permission) => {
              const prevRoles = roles;
              const targetRole = roles.find((r) => r.code === roleCode);
              setRoles((prev) =>
                prev.map((r) => {
                  if (r.code !== roleCode || r.code === 'super_admin') return r;
                  const has = r.permissions.includes(permission);
                  return {
                    ...r,
                    permissions: has
                      ? r.permissions.filter((p) => p !== permission)
                      : [...r.permissions, permission],
                  };
                })
              );
              if (targetRole) {
                void runServerMutation({
                  action: () => erpApiClient.toggleRolePermission(targetRole.id, permission),
                  onSuccess: (res) => {
                    setRoles((prev) => prev.map((r) => (r.id === res.role.id ? res.role : r)));
                  },
                  rollback: () => setRoles(prevRoles),
                });
              }
            }}
            onResetUserPassword={handleResetUserPassword}
            onAddLocalUser={(u) => {
              const created: ErpUserProfile = { ...u, uid: `usr-${Date.now()}` };
              setUsers((prev) => [...prev, created]);
              recordAudit('create', 'user', created.uid, `إضافة مستخدم: ${created.displayName}`);
              void runServerMutation({
                action: () =>
                  erpApiClient.createErpUser({
                    displayName: u.displayName,
                    email: u.email,
                    roleCode: u.roleCode,
                    branchId: u.branchId,
                    phone: u.phone,
                    username: u.username,
                    password: u.password,
                  }),
                onSuccess: (res) => {
                  setUsers((prev) => prev.map((x) => (x.uid === created.uid ? res.user : x)));
                },
                rollback: () => setUsers((prev) => prev.filter((x) => x.uid !== created.uid)),
              });
            }}
          />
        )}

        {activeTab === 'auditCenter' && canAccessTab('auditCenter') && (
          <AuditAndVersionsScreen auditLogs={auditLogs} versions={recordVersions} />
        )}

        {activeTab === 'recycleBin' && canAccessTab('recycleBin') && (
          <RecycleBinScreen
            items={recycleBin}
            canHardDelete={can('hard_delete')}
            onRestoreItem={handleRestoreRecycleItem}
            onHardDeleteItem={handleHardDeleteRecycleItem}
          />
        )}

        {activeTab === 'backups' && canAccessTab('backups') && (
          <BackupsScreen
            backups={backups}
            autoBackupEnabled={settings.autoBackupEnabled}
            autoBackupIntervalHours={settings.autoBackupIntervalHours}
            autoBackupTime={settings.autoBackupTime}
            autoBackupRetentionCount={settings.autoBackupRetentionCount}
            lastAutoBackupAt={settings.lastAutoBackupAt}
            onCreateAndDownloadBackup={handleCreateAndDownloadBackup}
            onRunScheduledBackup={handleRunScheduledBackup}
            onDownloadBackupSnapshot={handleDownloadBackupSnapshot}
            onVerifyAndRestoreJson={handleVerifyAndRestoreJson}
          />
        )}

        {activeTab === 'syncCenter' && canAccessTab('syncCenter') && (
          <SyncManagementScreen
            authMode={authMode}
            isOnline={isOnline}
            activeCompanyId={activeCompanyId}
            activeCompanyName={activeCompany?.name ?? settings.agencyName}
            activeBranchName={activeBranch?.name ?? 'المركز الرئيسي'}
            firebaseUid={firebaseUser?.uid}
            autoCloudSync={autoCloudSync}
            onToggleAutoCloudSync={handleToggleAutoCloudSync}
            isSyncing={isSyncingNow}
            lastSyncAt={lastSyncAt}
            syncQueue={syncQueue}
            syncLogs={syncLogs}
            collectionCounts={syncCollectionCounts}
            storageKey={STORAGE_KEY}
            onPushAllToCloud={() => syncQueueToPostgres(true)}
            onPullAllFromCloud={handlePullAllFromServer}
            onPushCollection={handlePushSingleCollection}
            onPullCollection={handlePullSingleCollection}
            onRetryQueueItem={handleRetryQueueItem}
            onResolveConflict={handleResolveConflict}
            onRetryAllQueue={handleRetryAllQueue}
            onDeleteQueueItem={handleDeleteQueueItem}
            onClearQueue={handleClearQueue}
            onResolveAuthBearer={resolveAuthBearer}
            onAppendSyncLog={appendSyncLog}
            onNotify={notify}
          />
        )}

        {activeTab === 'systemSettings' && canAccessTab('systemSettings') && (
          <SystemSettingsScreen
            settings={settings}
            chartAccounts={activeChartAccounts}
            themePrefs={themePrefs}
            onUpdateThemePrefs={setThemePrefs}
            onUpdateSettings={handleUpdateSettings}
          />
        )}
        </main>
      </div>

      <OfflineIndicator
        pendingQueue={syncQueue}
        onRetrySync={() => {
          void syncQueueToPostgres(true);
        }}
        onOpenSyncCenter={
          canAccessTab('syncCenter')
            ? () => setActiveTab('syncCenter')
            : undefined
        }
      />
    </div>
  );
}
