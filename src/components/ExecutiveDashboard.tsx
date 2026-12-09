import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  Banknote,
  Building2,
  FileSpreadsheet,
  HandCoins,
  Receipt,
  Scale,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AppTab,
  BrokerEmployee,
  Cashbox,
  CashboxSession,
  CashboxTransfer,
  ConsignmentInvoice,
  CreditCustomer,
  FarmerSettlement,
  FarmerSupplier,
  JournalEntry,
  Voucher,
} from '../types/accounting';
import {
  calculateCashboxBalances,
  calculateCustomerBalance,
  calculateInvoiceTotals,
  calculateSupplierBalance,
  formatNum,
} from '../utils/format';
import { getThemeDefinition, ThemeId } from '../utils/themes';

interface ExecutiveDashboardProps {
  invoices: ConsignmentInvoice[];
  suppliers: FarmerSupplier[];
  customers: CreditCustomer[];
  brokers: BrokerEmployee[];
  vouchers: Voucher[];
  cashboxes: Cashbox[];
  cashboxSessions: CashboxSession[];
  transfers: CashboxTransfer[];
  settlements: FarmerSettlement[];
  journalEntries?: JournalEntry[];
  activeCompanyName: string;
  activeBranchName: string;
  themeId?: ThemeId;
  isDarkMode?: boolean;
  onNavigate: (tab: AppTab) => void;
  onOpenInvoice: (id: string) => void;
}

export const ExecutiveDashboard: React.FC<ExecutiveDashboardProps> = ({
  invoices,
  suppliers,
  customers,
  vouchers,
  cashboxes,
  cashboxSessions,
  transfers,
  settlements,
  journalEntries = [],
  activeCompanyName,
  activeBranchName,
  themeId,
  isDarkMode = false,
  onNavigate,
  onOpenInvoice,
}) => {
  const [periodView, setPeriodView] = useState<'day' | 'week' | 'month' | 'year'>('day');

  const themeDef = useMemo(() => getThemeDefinition(themeId), [themeId]);
  const chartPalette = isDarkMode ? themeDef.chartPaletteDark : themeDef.chartPaletteLight;
  const gridStroke = isDarkMode ? '#293548' : '#E2E8F0';
  const axisTickColor = isDarkMode ? '#94A3B8' : '#475569';
  const tooltipStyle: React.CSSProperties = {
    backgroundColor: 'var(--erp-tooltip-bg)',
    border: '1px solid var(--erp-tooltip-border)',
    color: 'var(--erp-text)',
    fontSize: '12px',
  };

  const activeInvoices = useMemo(
    () =>
      invoices.filter(
        (i) => !i.isDeleted && i.lifecycleStatus !== 'reversed' && i.lifecycleStatus !== 'cancelled'
      ),
    [invoices]
  );

  const metrics = useMemo(() => {
    let totalGross = 0;
    let totalCash = 0;
    let totalCredit = 0;
    let totalCommission = 0;
    let totalQty = 0;
    let postedCount = 0;
    let pendingCount = 0;

    for (const inv of activeInvoices) {
      const rate = inv.exchangeRate ?? 1;
      const t = calculateInvoiceTotals(inv);
      totalGross += t.grossTotal * rate;
      totalCash += t.cashAmount * rate;
      totalCredit += t.creditAmount * rate;
      totalCommission += t.appliedCommission * rate;
      totalQty += t.totalQty;
      if (inv.isPosted) postedCount += 1;
      else pendingCount += 1;
    }

    const totalSupplierPayables = suppliers
      .filter((s) => !s.isDeleted)
      .reduce(
        (sum, s) => sum + Math.max(0, calculateSupplierBalance(s, invoices, vouchers, settlements).balance),
        0
      );

    const totalCustomerReceivables = customers
      .filter((c) => !c.isDeleted)
      .reduce((sum, c) => sum + Math.max(0, calculateCustomerBalance(c, invoices, vouchers).balance), 0);

    const cbMap = calculateCashboxBalances(cashboxes, vouchers, transfers, settlements, journalEntries, invoices);
    let totalCashboxLiquidity = 0;
    for (const [, val] of cbMap.entries()) {
      totalCashboxLiquidity += val.balance;
    }

    return {
      totalGross,
      totalCash,
      totalCredit,
      totalCommission,
      totalQty,
      postedCount,
      pendingCount,
      totalSupplierPayables,
      totalCustomerReceivables,
      totalCashboxLiquidity,
    };
  }, [activeInvoices, cashboxes, customers, invoices, journalEntries, settlements, suppliers, transfers, vouchers]);

  // Time-series aggregation based on periodView
  const salesTrendData = useMemo(() => {
    const map = new Map<string, { label: string; gross: number; commission: number; cash: number; credit: number }>();
    for (const inv of activeInvoices) {
      const rate = inv.exchangeRate ?? 1;
      const t = calculateInvoiceTotals(inv);
      let key = inv.date;
      if (periodView === 'month') key = inv.date.slice(0, 7);
      else if (periodView === 'year') key = inv.date.slice(0, 4);
      else if (periodView === 'week') {
        const d = new Date(inv.date);
        const dayNum = Math.ceil(d.getDate() / 7);
        key = `${inv.date.slice(0, 7)} (أسبوع ${dayNum})`;
      }
      const prev = map.get(key) ?? { label: key, gross: 0, commission: 0, cash: 0, credit: 0 };
      prev.gross += Math.round(t.grossTotal * rate);
      prev.commission += Math.round(t.appliedCommission * rate);
      prev.cash += Math.round(t.cashAmount * rate);
      prev.credit += Math.round(t.creditAmount * rate);
      map.set(key, prev);
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [activeInvoices, periodView]);

  const itemBreakdownData = useMemo(() => {
    const map = new Map<string, { name: string; amount: number; qty: number }>();
    for (const inv of activeInvoices) {
      const rate = inv.exchangeRate ?? 1;
      const t = calculateInvoiceTotals(inv);
      for (const row of t.breakdown) {
        const prev = map.get(row.item) ?? { name: row.item, amount: 0, qty: 0 };
        prev.amount += Math.round(row.amount * rate);
        prev.qty += row.qty;
        map.set(row.item, prev);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.amount - a.amount).slice(0, 8);
  }, [activeInvoices]);

  const saleTypePieData = useMemo(
    () => [
      { name: 'مبيعات آجل', value: Math.round(metrics.totalCredit) },
      { name: 'مبيعات نقد', value: Math.round(metrics.totalCash) },
    ],
    [metrics.totalCash, metrics.totalCredit]
  );

  const highDebtCustomers = useMemo(
    () =>
      customers
        .map((c) => ({
          ...c,
          balance: calculateCustomerBalance(c, invoices, vouchers).balance,
          limit: c.creditLimit ?? 500000,
        }))
        .filter((c) => c.balance > c.limit * 0.8)
        .sort((a, b) => b.balance - a.balance)
        .slice(0, 5),
    [customers, invoices, vouchers]
  );

  const pendingInvoices = useMemo(
    () => activeInvoices.filter((i) => !i.isPosted).slice(0, 6),
    [activeInvoices]
  );

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      {/* Header Banner */}
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
            <Building2 className="w-4 h-4" />
            <span>{activeCompanyName}</span>
            <span className="text-[var(--erp-text-soft)]">·</span>
            <span className="text-[var(--erp-text-muted)]">{activeBranchName}</span>
          </div>
          <h1 className="text-lg font-bold text-[var(--erp-brand-text)] mt-1">
            لوحة القيادة التنفيذية — مؤشرات وكالة أمانات المزارعين
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-[var(--erp-surface-2)] border border-[var(--erp-border)] p-1 text-xs">
            {(
              [
                ['day', 'يومي'],
                ['week', 'أسبوعي'],
                ['month', 'شهري'],
                ['year', 'سنوي'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setPeriodView(k)}
                className={`px-3 py-1 font-semibold cursor-pointer ${
                  periodView === k
                    ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                    : 'text-[var(--erp-text-muted)] hover:text-[var(--erp-text)]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('settlements')}
            className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 text-xs font-semibold cursor-pointer"
          >
            <HandCoins className="w-4 h-4" />
            <span>تسويات المزارعين</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('financialStatements')}
            className="flex items-center gap-1.5 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-3 py-2 text-xs font-semibold cursor-pointer"
          >
            <Scale className="w-4 h-4" />
            <span>القوائم المالية</span>
          </button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--erp-text-soft)]">
            <span>إجمالي المبيعات</span>
            <TrendingUp className="w-4 h-4 text-[var(--erp-brand-text)]" />
          </div>
          <div className="text-xl font-bold font-num text-[var(--erp-brand-text)] mt-2">
            {formatNum(metrics.totalGross)} <span className="text-xs font-normal">ر.ي</span>
          </div>
          <div className="text-[11px] text-[var(--erp-text-soft)] mt-1 font-num">
            {formatNum(metrics.totalQty)} وحدة · {activeInvoices.length} فواتير
          </div>
        </div>

        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--erp-text-soft)]">
            <span>السيولة بالصناديق</span>
            <Banknote className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-xl font-bold font-num text-emerald-700 dark:text-emerald-400 mt-2">
            {formatNum(metrics.totalCashboxLiquidity)} <span className="text-xs font-normal">ر.ي</span>
          </div>
          <div className="text-[11px] text-[var(--erp-text-soft)] mt-1">
            {cashboxSessions.filter((s) => s.status === 'open').length} وردية صندوق مفتوحة
          </div>
        </div>

        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--erp-text-soft)]">
            <span>عمولات الوكالة المحققة</span>
            <Receipt className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="text-xl font-bold font-num text-amber-700 dark:text-amber-400 mt-2">
            {formatNum(metrics.totalCommission)} <span className="text-xs font-normal">ر.ي</span>
          </div>
          <div className="text-[11px] text-[var(--erp-text-soft)] mt-1 font-num">
            {metrics.postedCount} مرحلة · {metrics.pendingCount} معلقة/مسودة
          </div>
        </div>

        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--erp-text-soft)]">
            <span>مستحقات المزارعين (لهم)</span>
            <Users className="w-4 h-4 text-blue-600 dark:text-sky-400" />
          </div>
          <div className="text-xl font-bold font-num text-blue-800 dark:text-sky-300 mt-2">
            {formatNum(metrics.totalSupplierPayables)} <span className="text-xs font-normal">ر.ي</span>
          </div>
          <div className="text-[11px] text-[var(--erp-text-soft)] mt-1">
            صافي الرصيد القابل للتسوية
          </div>
        </div>

        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--erp-text-soft)]">
            <span>مديونية تجار الآجل (عليهم)</span>
            <FileSpreadsheet className="w-4 h-4 text-red-600 dark:text-red-400" />
          </div>
          <div className="text-xl font-bold font-num text-red-700 dark:text-red-400 mt-2">
            {formatNum(metrics.totalCustomerReceivables)} <span className="text-xs font-normal">ر.ي</span>
          </div>
          <div className="text-[11px] text-[var(--erp-text-soft)] mt-1">
            ذمم العملاء القائمة بالريال
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4">
          <h2 className="text-sm font-bold text-[var(--erp-brand-text)] mb-3">حركة المبيعات والعمولات حسب الفترة</h2>
          <div className="h-64 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={salesTrendData}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: axisTickColor }} />
                <YAxis tick={{ fontSize: 11, fill: axisTickColor }} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v) => formatNum(Number(v) || 0)} />
                <Area
                  type="monotone"
                  dataKey="gross"
                  name="إجمالي المبيعات"
                  stroke={chartPalette[0]}
                  fill={chartPalette[0]}
                  fillOpacity={isDarkMode ? 0.22 : 0.14}
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="commission"
                  name="العمولة"
                  stroke={chartPalette[1]}
                  fill={chartPalette[1]}
                  fillOpacity={0.2}
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4">
          <h2 className="text-sm font-bold text-[var(--erp-brand-text)] mb-3">توزيع المبيعات (نقد مقابل آجل)</h2>
          <div className="h-52 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={saleTypePieData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={45}
                  outerRadius={78}
                  paddingAngle={3}
                >
                  {saleTypePieData.map((_, i) => (
                    <Cell key={i} fill={chartPalette[i % chartPalette.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={tooltipStyle} formatter={(v) => formatNum(Number(v) || 0)} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="flex justify-around text-xs border-t border-[var(--erp-border)] pt-2">
            <div>
              <span
                className="inline-block w-2.5 h-2.5 ml-1.5"
                style={{ backgroundColor: chartPalette[0] }}
              />
              <span>آجل: </span>
              <strong className="font-num">{formatNum(metrics.totalCredit)}</strong>
            </div>
            <div>
              <span
                className="inline-block w-2.5 h-2.5 ml-1.5"
                style={{ backgroundColor: chartPalette[1] }}
              />
              <span>نقد: </span>
              <strong className="font-num">{formatNum(metrics.totalCash)}</strong>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Row: Top Items Bar Chart + Operational Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4">
          <h2 className="text-sm font-bold text-[var(--erp-brand-text)] mb-3">أعلى الأصناف مبيعاً (القيمة بالريال)</h2>
          <div className="h-60 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={itemBreakdownData}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: axisTickColor }} />
                <YAxis tick={{ fontSize: 11, fill: axisTickColor }} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v) => formatNum(Number(v) || 0)} />
                <Bar dataKey="amount" name="قيمة المبيعات" fill={chartPalette[0]} radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--erp-brand-text)] flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>تنبيهات الرقابة والتشغيل الحية</span>
            </h2>
            <span className="text-[11px] text-[var(--erp-text-soft)]">محدث لحظياً</span>
          </div>

          <div className="space-y-2 text-xs">
            {pendingInvoices.length > 0 && (
              <div className="border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 p-2.5 space-y-1.5">
                <div className="font-bold text-amber-900 dark:text-amber-200">
                  يوجد {pendingInvoices.length} فواتير غير مرحلة (مسودة / معلقة):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {pendingInvoices.map((inv) => (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => onOpenInvoice(inv.id)}
                      className="inline-flex items-center gap-1 bg-[var(--erp-surface)] border border-amber-300 dark:border-amber-700 px-2 py-1 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer font-num"
                    >
                      <span>#{inv.refNo} ({inv.supplierName})</span>
                      <ArrowUpLeft className="w-3 h-3" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {highDebtCustomers.length > 0 && (
              <div className="border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/35 p-2.5 space-y-1">
                <div className="font-bold text-red-900 dark:text-red-200">
                  عملاء اقتربوا أو تجاوزوا سقف الائتمان:
                </div>
                <div className="divide-y divide-red-200/70 dark:divide-red-800/50">
                  {highDebtCustomers.map((c) => (
                    <div key={c.id} className="py-1 flex items-center justify-between">
                      <span className="font-medium text-red-950 dark:text-red-100">{c.name}</span>
                      <span className="font-num font-bold text-red-700 dark:text-red-300">
                        {formatNum(c.balance)} / {formatNum(c.limit)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {pendingInvoices.length === 0 && highDebtCustomers.length === 0 && (
              <div className="border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/35 p-4 text-center text-emerald-800 dark:text-emerald-300 font-medium">
                لا توجد تنبيهات حرجة حالياً — كافة الفواتير والحدود الائتمانية ضمن النطاق الآمن.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
