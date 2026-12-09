import {
  AccountingPeriod,
  Branch,
  CashboxSession,
  CashboxTransfer,
  Company,
  FarmerSettlement,
  FiscalYear,
  InvoiceExpenseConfig,
  MarketingCenter,
  PostingTemplate,
  SystemSettings,
} from '../types/accounting';

export const DEFAULT_INVOICE_EXPENSE_CONFIGS: InvoiceExpenseConfig[] = [
  { key: 'bags', defaultLabel: 'اكياس', name: 'اكياس', calcMode: 'manual', value: 0, tierBasis: 'qty', tiers: [] },
  { key: 'labor', defaultLabel: 'عمال', name: 'عمال', calcMode: 'manual', value: 0, tierBasis: 'qty', tiers: [] },
  { key: 'gate', defaultLabel: 'بوابة', name: 'بوابة', calcMode: 'manual', value: 0, tierBasis: 'qty', tiers: [] },
  { key: 'cashAdvance', defaultLabel: 'نقد', name: 'نقد', calcMode: 'manual', value: 0, tierBasis: 'grossTotal', tiers: [] },
  { key: 'guard', defaultLabel: 'حراسة', name: 'حراسة', calcMode: 'manual', value: 0, tierBasis: 'qty', tiers: [] },
];

export const INITIAL_COMPANIES: Company[] = [
  {
    id: 'comp-main',
    code: 'FT-01',
    name: 'وكالة أبوبشير الطيري وهيثم أبو راس لتسويق المنتجات الزراعية',
    legalName: 'مؤسسة أمانات المزارعين للتسويق الزراعي والتجارة',
    taxNumber: '3104558291',
    phone: '777123456',
    address: 'صنعاء — السوق المركزي للخضار والفواكه',
    baseCurrencyCode: 'YER',
    operatingMode: 'consignment_only',
    isActive: true,
  },
];

export const INITIAL_BRANCHES: Branch[] = [
  {
    id: 'br-main',
    companyId: 'comp-main',
    code: 'BR-01',
    name: 'المركز الرئيسي — السوق المركزي',
    city: 'صنعاء',
    phone: '01-445566',
    isActive: true,
  },
  {
    id: 'br-wholesale',
    companyId: 'comp-main',
    code: 'BR-02',
    name: 'فرع الجملة والخطوط',
    city: 'صنعاء — نقم',
    phone: '01-445577',
    isActive: true,
  },
];

export const INITIAL_MARKETING_CENTERS: MarketingCenter[] = [
  {
    id: 'ctr-1',
    companyId: 'comp-main',
    branchId: 'br-main',
    code: 'MC-01',
    name: 'الوكالة',
    commissionRateDefault: 5,
    isActive: true,
  },
  {
    id: 'ctr-2',
    companyId: 'comp-main',
    branchId: 'br-main',
    code: 'MC-02',
    name: 'فرع السوق المركزي',
    commissionRateDefault: 5,
    isActive: true,
  },
  {
    id: 'ctr-3',
    companyId: 'comp-main',
    branchId: 'br-wholesale',
    code: 'MC-03',
    name: 'فرع الجملة',
    commissionRateDefault: 6,
    isActive: true,
  },
];

export const INITIAL_FISCAL_YEARS: FiscalYear[] = [
  {
    id: 'fy-2026',
    companyId: 'comp-main',
    code: 'FY-2026',
    name: 'السنة المالية 2026',
    startDate: '2026-01-01',
    endDate: '2026-12-31',
    status: 'open',
    isCurrent: true,
  },
];

const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

export const INITIAL_ACCOUNTING_PERIODS: AccountingPeriod[] = ARABIC_MONTHS.map((mName, idx) => {
  const m = idx + 1;
  const mm = String(m).padStart(2, '0');
  const lastDay = new Date(2026, m, 0).getDate();
  return {
    id: `per-2026-${mm}`,
    companyId: 'comp-main',
    fiscalYearId: 'fy-2026',
    code: `2026-${mm}`,
    name: `${mName} 2026`,
    monthIndex: m,
    startDate: `2026-${mm}-01`,
    endDate: `2026-${mm}-${String(lastDay).padStart(2, '0')}`,
    status: m < 6 ? 'closed' : 'open',
  };
});

export const INITIAL_POSTING_TEMPLATES: PostingTemplate[] = [
  {
    id: 'pt-1',
    code: 'PT-INV-CASH',
    name: 'ترحيل المبيعات النقدية لعهدة الدلال',
    eventType: 'invoice_cash_sale',
    debitAccountId: 'coa-1103',
    creditAccountId: 'coa-2101',
    notes: 'إثبات مبيعات النقد على الدلال لصالح ذمة المزارع',
    isActive: true,
  },
  {
    id: 'pt-2',
    code: 'PT-INV-CREDIT',
    name: 'ترحيل المبيعات الآجلة لذمم العملاء',
    eventType: 'invoice_credit_sale',
    debitAccountId: 'coa-1102',
    creditAccountId: 'coa-2101',
    notes: 'إثبات مديونية تاجر الآجل وإضافة صافي المبلغ لأمانة المزارع',
    isActive: true,
  },
  {
    id: 'pt-3',
    code: 'PT-INV-COMM',
    name: 'إثبات عمولة الوكالة التسويقية',
    eventType: 'invoice_commission',
    debitAccountId: 'coa-2101',
    creditAccountId: 'coa-4101',
    notes: 'استقطاع عمولة التسويق لإيرادات الوكالة',
    isActive: true,
  },
  {
    id: 'pt-4',
    code: 'PT-SET-PAY',
    name: 'تسوية وصرف مستحقات المزارع',
    eventType: 'settlement_payment',
    debitAccountId: 'coa-2101',
    creditAccountId: 'coa-110101',
    notes: 'تصفية رصيد ذمة المزارع من الصندوق',
    isActive: true,
  },
];

export const INITIAL_SYSTEM_SETTINGS: SystemSettings = {
  agencyName: 'وكالة أبوبشير الطيري وهيثم أبو راس لتسويق المنتجات الزراعية',
  agencySubtitle: 'نظام وكالة أمانات المزارعين والتسويق الزراعي والمحاسبة المتكاملة (FARMER TRUST ERP)',
  agencyPhone: '777123456',
  agencyAddress: 'السوق المركزي للخضار والفواكه',
  defaultCommissionRate: 5,
  commissionRounding: 'round',
  decimalPlaces: 2,
  defaultPrintMode: 'invoice-photo',
  autoPostVouchers: true,
  enforceClosedPeriod: true,
  enforceCashboxBalance: true,
  enforceMakerChecker: false,
  allowOfflineDrafts: true,
  operatingMode: 'consignment_only',
  autoBackupIntervalHours: 24,
  invoicePrefix: 'INV-',
  voucherPrefix: 'VCH-',
  settlementPrefix: 'SET-',
  useFeesInSalesInvoice: true,
  allowEditFeesInInvoice: true,
  defaultFeeAmount: 100,
  feeCalculationMode: 'per_line',
  showDateColumnInSalesGrid: true,
  postInvoiceWithdrawalsAsTotal: false,
  showCollectorsInCashboxList: false,
  mainCashboxAccountId: 'coa-110101',
  cashShortageAccountId: 'coa-5201',
  cashSurplusAccountId: 'coa-4201',
  invoiceExpenseConfigs: DEFAULT_INVOICE_EXPENSE_CONFIGS,
  autoBackupEnabled: false,
  autoBackupTime: '02:00',
  autoBackupRetentionCount: 10,
  lastAutoBackupAt: null,
  enterKeyNavigation: false,
  autoPostOperations: false,
  themeId: 'oceanic-trust',
  colorMode: 'light',
  eyeComfortFilter: false,
};

export const INITIAL_CASHBOX_SESSIONS: CashboxSession[] = [
  {
    id: 'cbs-1',
    sessionNo: 101,
    cashboxId: 'cb-1',
    cashboxName: 'الصندوق',
    date: '2026-06-28',
    openedAt: '2026-06-28T06:00:00.000Z',
    openedBy: 'ياسر الحذيفي',
    openingBalance: 450000,
    expectedIn: 220000,
    expectedOut: 150000,
    expectedBalance: 520000,
    countedBalance: null,
    variance: 0,
    status: 'open',
    notes: 'الوردية الصباحية ليوم 2026/06/28',
    companyId: 'comp-main',
    branchId: 'br-main',
  },
];

export const INITIAL_CASHBOX_TRANSFERS: CashboxTransfer[] = [];

export const INITIAL_SETTLEMENTS: FarmerSettlement[] = [];
