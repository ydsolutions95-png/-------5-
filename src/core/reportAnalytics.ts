import Decimal from 'decimal.js';
import {
  ConsignmentInvoice,
  CreditCustomer,
  Currency,
  FarmerSettlement,
  FarmerSupplier,
  JournalEntry,
  SystemSettings,
  Voucher,
} from '../types/accounting';
import { calculateInvoiceTotals } from './accountingEngine';
import { addDec, divDec, mulDec, roundMoney, subDec } from './decimalMath';

export interface DatedLedgerMove {
  date: string;
  docRef: string;
  invoiceId?: string;
  description: string;
  currencyCode?: string;
  debit: number;
  credit: number;
}

export interface SlicedLedgerResult<T extends DatedLedgerMove> {
  broughtForwardBalance: number;
  priorCount: number;
  rows: (T & { running: number })[];
  periodDebit: number;
  periodCredit: number;
  finalBalance: number;
}

export function subtractDaysIso(isoDate: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  const base = match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    : new Date();
  base.setUTCDate(base.getUTCDate() - days);
  return base.toISOString().slice(0, 10);
}

/**
 * #7: Computes exact brought-forward opening balance prior to `fromDate`, filters rows to
 * `[fromDate, toDate]`, and tracks accurate running & closing balance.
 */
export function sliceLedgerMovementsByDate<T extends DatedLedgerMove>(
  moves: T[],
  balanceMode: 'debit_minus_credit' | 'credit_minus_debit',
  fromDate?: string,
  toDate?: string
): SlicedLedgerResult<T> {
  const fromClean = fromDate?.trim() || '';
  const toClean = toDate?.trim() || '';

  let broughtDec = new Decimal(0);
  let priorCount = 0;
  let periodDebitDec = new Decimal(0);
  let periodCreditDec = new Decimal(0);

  const inRange: T[] = [];
  for (const m of moves) {
    const delta =
      balanceMode === 'debit_minus_credit'
        ? subDec(m.debit || 0, m.credit || 0)
        : subDec(m.credit || 0, m.debit || 0);

    if (fromClean && m.date < fromClean) {
      broughtDec = addDec(broughtDec, delta);
      priorCount += 1;
      continue;
    }
    if (toClean && m.date > toClean) {
      continue;
    }
    periodDebitDec = addDec(periodDebitDec, m.debit || 0);
    periodCreditDec = addDec(periodCreditDec, m.credit || 0);
    inRange.push(m);
  }

  let runningDec = broughtDec;
  const rows = inRange.map((m) => {
    const delta =
      balanceMode === 'debit_minus_credit'
        ? subDec(m.debit || 0, m.credit || 0)
        : subDec(m.credit || 0, m.debit || 0);
    runningDec = addDec(runningDec, delta);
    return {
      ...m,
      running: roundMoney(runningDec, 2),
    };
  });

  return {
    broughtForwardBalance: roundMoney(broughtDec, 2),
    priorCount,
    rows,
    periodDebit: roundMoney(periodDebitDec, 2),
    periodCredit: roundMoney(periodCreditDec, 2),
    finalBalance: roundMoney(runningDec, 2),
  };
}

function isActiveInvoice(inv: ConsignmentInvoice): boolean {
  return !inv.isDeleted && inv.lifecycleStatus !== 'reversed' && inv.lifecycleStatus !== 'cancelled';
}

function isActiveVoucher(v: Voucher): boolean {
  return !v.isDeleted && v.status !== 'reversed' && v.status !== 'cancelled';
}

// 1) تقرير العملات (Currencies Report)
export interface CurrencyReportRow {
  code: string;
  name: string;
  symbol: string;
  exchangeRate: number;
  isDefault: boolean;
  invoiceCount: number;
  voucherCount: number;
  journalCount: number;
  invoicesGrossForeign: number;
  vouchersForeign: number;
  totalBaseEquivalent: number;
}

export function buildCurrenciesReport(params: {
  currencies: Currency[];
  invoices: ConsignmentInvoice[];
  vouchers: Voucher[];
  journalEntries: JournalEntry[];
  fromDate?: string;
  toDate?: string;
}): CurrencyReportRow[] {
  const { currencies, invoices, vouchers, journalEntries, fromDate, toDate } = params;
  const activeCurrencies = currencies.length > 0 ? currencies : [
    { code: 'YER', name: 'ريال يمني', symbol: 'ر.ي', exchangeRate: 1, isDefault: true, isActive: true },
  ];

  return activeCurrencies.map((cur) => {
    let invoiceCount = 0;
    let invoicesGrossForeignDec = new Decimal(0);
    let invoicesBaseDec = new Decimal(0);

    for (const inv of invoices) {
      if (!isActiveInvoice(inv)) continue;
      if (fromDate && inv.date < fromDate) continue;
      if (toDate && inv.date > toDate) continue;
      if ((inv.currencyCode || 'YER') !== cur.code) continue;
      invoiceCount += 1;
      const t = calculateInvoiceTotals(inv);
      const rate = inv.exchangeRate ?? cur.exchangeRate ?? 1;
      invoicesGrossForeignDec = addDec(invoicesGrossForeignDec, t.grossTotal);
      invoicesBaseDec = addDec(invoicesBaseDec, mulDec(t.grossTotal, rate));
    }

    let voucherCount = 0;
    let vouchersForeignDec = new Decimal(0);
    let vouchersBaseDec = new Decimal(0);

    for (const v of vouchers) {
      if (!isActiveVoucher(v)) continue;
      if (fromDate && v.date < fromDate) continue;
      if (toDate && v.date > toDate) continue;
      if ((v.currencyCode || 'YER') !== cur.code) continue;
      voucherCount += 1;
      const rate = v.exchangeRate ?? cur.exchangeRate ?? 1;
      vouchersForeignDec = addDec(vouchersForeignDec, v.amount);
      vouchersBaseDec = addDec(vouchersBaseDec, mulDec(v.amount, rate));
    }

    const journalCount = journalEntries.filter((je) => {
      if (je.isDeleted) return false;
      if (fromDate && je.date < fromDate) return false;
      if (toDate && je.date > toDate) return false;
      return (je.currencyCode || 'YER') === cur.code;
    }).length;

    return {
      code: cur.code,
      name: cur.name,
      symbol: cur.symbol,
      exchangeRate: cur.exchangeRate,
      isDefault: cur.isDefault,
      invoiceCount,
      voucherCount,
      journalCount,
      invoicesGrossForeign: roundMoney(invoicesGrossForeignDec, 2),
      vouchersForeign: roundMoney(vouchersForeignDec, 2),
      totalBaseEquivalent: roundMoney(addDec(invoicesBaseDec, vouchersBaseDec), 2),
    };
  });
}

// 2) تقرير الرسوم (Fees Report)
export interface FeesReportRow {
  id: string;
  date: string;
  invoiceId: string;
  refNo: number;
  supplierName: string;
  customerId: string;
  customerName: string;
  item: string;
  qty: number;
  price: number;
  fees: number;
  totalWithFees: number;
  currencyCode: string;
  baseFees: number;
}

export function buildFeesReport(params: {
  invoices: ConsignmentInvoice[];
  fromDate?: string;
  toDate?: string;
  customerId?: string;
  currencyCodes?: string[];
}): FeesReportRow[] {
  const { invoices, fromDate, toDate, customerId, currencyCodes = [] } = params;
  const rows: FeesReportRow[] = [];

  for (const inv of invoices) {
    if (!isActiveInvoice(inv)) continue;
    const invRate = inv.exchangeRate ?? 1;
    for (const line of inv.creditSales) {
      const lineDate = line.date || inv.date;
      if (fromDate && lineDate < fromDate) continue;
      if (toDate && lineDate > toDate) continue;
      if (customerId && line.customerId !== customerId) continue;
      const cur = line.currencyCode || inv.currencyCode || 'YER';
      if (currencyCodes.length > 0 && !currencyCodes.includes(cur)) continue;
      if ((line.fees || 0) <= 0) continue;

      const lineRate = line.exchangeRate ?? invRate;
      const amount = mulDec(line.qty, line.price);
      rows.push({
        id: `${inv.id}-${line.id}`,
        date: lineDate,
        invoiceId: inv.id,
        refNo: inv.refNo,
        supplierName: inv.supplierName,
        customerId: line.customerId,
        customerName: line.customerName,
        item: line.item,
        qty: roundMoney(line.qty, 4),
        price: roundMoney(line.price, 2),
        fees: roundMoney(line.fees, 2),
        totalWithFees: roundMoney(addDec(amount, line.fees), 2),
        currencyCode: cur,
        baseFees: roundMoney(mulDec(line.fees, lineRate), 2),
      });
    }
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.refNo - a.refNo);
}

// 3) تقرير مبيعات عميل (Customer Sales Summary Report)
export interface CustomerSalesSummaryRow {
  customerId: string;
  customerCode: string;
  customerName: string;
  invoiceCount: number;
  qty: number;
  purchasesAmount: number;
  feesAmount: number;
  totalWithFees: number;
  receiptsAmount: number;
  balance: number;
  lastSaleDate: string;
}

export function buildCustomerSalesSummaryReport(params: {
  customers: CreditCustomer[];
  invoices: ConsignmentInvoice[];
  vouchers: Voucher[];
  fromDate?: string;
  toDate?: string;
  customerId?: string;
  currencyCodes?: string[];
}): CustomerSalesSummaryRow[] {
  const { customers, invoices, vouchers, fromDate, toDate, customerId, currencyCodes = [] } = params;
  const list = customerId ? customers.filter((c) => c.id === customerId) : customers;

  return list.map((cus) => {
    const invoiceIds = new Set<string>();
    let qtyDec = new Decimal(0);
    let purchasesDec = new Decimal(0);
    let feesDec = new Decimal(0);
    let lastSaleDate = '';

    for (const inv of invoices) {
      if (!isActiveInvoice(inv)) continue;
      const invRate = inv.exchangeRate ?? 1;
      for (const line of inv.creditSales) {
        if (line.customerId !== cus.id) continue;
        const lineDate = line.date || inv.date;
        if (fromDate && lineDate < fromDate) continue;
        if (toDate && lineDate > toDate) continue;
        const cur = line.currencyCode || inv.currencyCode || 'YER';
        if (currencyCodes.length > 0 && !currencyCodes.includes(cur)) continue;

        const rate = line.exchangeRate ?? invRate;
        invoiceIds.add(inv.id);
        qtyDec = addDec(qtyDec, line.qty);
        purchasesDec = addDec(purchasesDec, mulDec(mulDec(line.qty, line.price), rate));
        feesDec = addDec(feesDec, mulDec(line.fees, rate));
        if (!lastSaleDate || lineDate > lastSaleDate) lastSaleDate = lineDate;
      }
    }

    let receiptsDec = new Decimal(0);
    for (const v of vouchers) {
      if (!isActiveVoucher(v) || v.type !== 'receipt' || v.partyId !== cus.id) continue;
      if (fromDate && v.date < fromDate) continue;
      if (toDate && v.date > toDate) continue;
      if (currencyCodes.length > 0 && !currencyCodes.includes(v.currencyCode || 'YER')) continue;
      receiptsDec = addDec(receiptsDec, mulDec(v.amount, v.exchangeRate ?? 1));
    }

    const totalDec = addDec(purchasesDec, feesDec);
    const opening = !fromDate && (currencyCodes.length === 0 || currencyCodes.includes('YER')) ? cus.openingBalance : 0;
    const balanceDec = subDec(addDec(opening, totalDec), receiptsDec);

    return {
      customerId: cus.id,
      customerCode: cus.code,
      customerName: cus.name,
      invoiceCount: invoiceIds.size,
      qty: roundMoney(qtyDec, 4),
      purchasesAmount: roundMoney(purchasesDec, 2),
      feesAmount: roundMoney(feesDec, 2),
      totalWithFees: roundMoney(totalDec, 2),
      receiptsAmount: roundMoney(receiptsDec, 2),
      balance: roundMoney(balanceDec, 2),
      lastSaleDate,
    };
  });
}

// 4) تقرير مبيعات عميل تفصيلي (Detailed Customer Sales Report)
export interface CustomerSalesDetailedRow {
  id: string;
  date: string;
  invoiceId: string;
  refNo: number;
  supplierName: string;
  customerId: string;
  customerName: string;
  item: string;
  qty: number;
  price: number;
  amount: number;
  fees: number;
  totalLine: number;
  currencyCode: string;
  exchangeRate: number;
  baseTotal: number;
}

export function buildCustomerSalesDetailedReport(params: {
  invoices: ConsignmentInvoice[];
  fromDate?: string;
  toDate?: string;
  customerId?: string;
  currencyCodes?: string[];
}): CustomerSalesDetailedRow[] {
  const { invoices, fromDate, toDate, customerId, currencyCodes = [] } = params;
  const rows: CustomerSalesDetailedRow[] = [];

  for (const inv of invoices) {
    if (!isActiveInvoice(inv)) continue;
    const invRate = inv.exchangeRate ?? 1;
    for (const line of inv.creditSales) {
      if (customerId && line.customerId !== customerId) continue;
      const lineDate = line.date || inv.date;
      if (fromDate && lineDate < fromDate) continue;
      if (toDate && lineDate > toDate) continue;
      const cur = line.currencyCode || inv.currencyCode || 'YER';
      if (currencyCodes.length > 0 && !currencyCodes.includes(cur)) continue;

      const rate = line.exchangeRate ?? invRate;
      const amountDec = mulDec(line.qty, line.price);
      const totalLineDec = addDec(amountDec, line.fees);
      rows.push({
        id: `${inv.id}-${line.id}`,
        date: lineDate,
        invoiceId: inv.id,
        refNo: inv.refNo,
        supplierName: inv.supplierName,
        customerId: line.customerId,
        customerName: line.customerName,
        item: line.item,
        qty: roundMoney(line.qty, 4),
        price: roundMoney(line.price, 2),
        amount: roundMoney(amountDec, 2),
        fees: roundMoney(line.fees, 2),
        totalLine: roundMoney(totalLineDec, 2),
        currencyCode: cur,
        exchangeRate: rate,
        baseTotal: roundMoney(mulDec(totalLineDec, rate), 2),
      });
    }
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.refNo - a.refNo);
}

// 5) تقرير فواتير عميل (Customer Invoices Report)
export interface CustomerInvoiceReportRow {
  id: string;
  invoiceId: string;
  refNo: number;
  date: string;
  supplierName: string;
  customerId: string;
  customerName: string;
  itemsSummary: string;
  lineCount: number;
  qty: number;
  amount: number;
  fees: number;
  total: number;
  currencyCode: string;
  baseTotal: number;
}

export function buildCustomerInvoicesReport(params: {
  invoices: ConsignmentInvoice[];
  fromDate?: string;
  toDate?: string;
  customerId?: string;
  currencyCodes?: string[];
}): CustomerInvoiceReportRow[] {
  const { invoices, fromDate, toDate, customerId, currencyCodes = [] } = params;
  const rows: CustomerInvoiceReportRow[] = [];

  for (const inv of invoices) {
    if (!isActiveInvoice(inv)) continue;
    if (fromDate && inv.date < fromDate) continue;
    if (toDate && inv.date > toDate) continue;

    const invRate = inv.exchangeRate ?? 1;
    const byCustomer = new Map<
      string,
      {
        customerName: string;
        items: Set<string>;
        lineCount: number;
        qtyDec: Decimal;
        amtDec: Decimal;
        feesDec: Decimal;
        baseTotalDec: Decimal;
        currencyCode: string;
      }
    >();

    for (const line of inv.creditSales) {
      if (customerId && line.customerId !== customerId) continue;
      const cur = line.currencyCode || inv.currencyCode || 'YER';
      if (currencyCodes.length > 0 && !currencyCodes.includes(cur)) continue;

      const rate = line.exchangeRate ?? invRate;
      const amtDec = mulDec(line.qty, line.price);
      const totalDec = addDec(amtDec, line.fees);

      const entry = byCustomer.get(line.customerId) ?? {
        customerName: line.customerName,
        items: new Set<string>(),
        lineCount: 0,
        qtyDec: new Decimal(0),
        amtDec: new Decimal(0),
        feesDec: new Decimal(0),
        baseTotalDec: new Decimal(0),
        currencyCode: cur,
      };
      entry.items.add(line.item);
      entry.lineCount += 1;
      entry.qtyDec = addDec(entry.qtyDec, line.qty);
      entry.amtDec = addDec(entry.amtDec, amtDec);
      entry.feesDec = addDec(entry.feesDec, line.fees);
      entry.baseTotalDec = addDec(entry.baseTotalDec, mulDec(totalDec, rate));
      byCustomer.set(line.customerId, entry);
    }

    for (const [cid, entry] of byCustomer.entries()) {
      const totalDec = addDec(entry.amtDec, entry.feesDec);
      rows.push({
        id: `${inv.id}-${cid}`,
        invoiceId: inv.id,
        refNo: inv.refNo,
        date: inv.date,
        supplierName: inv.supplierName,
        customerId: cid,
        customerName: entry.customerName,
        itemsSummary: Array.from(entry.items).join('، '),
        lineCount: entry.lineCount,
        qty: roundMoney(entry.qtyDec, 4),
        amount: roundMoney(entry.amtDec, 2),
        fees: roundMoney(entry.feesDec, 2),
        total: roundMoney(totalDec, 2),
        currencyCode: entry.currencyCode,
        baseTotal: roundMoney(entry.baseTotalDec, 2),
      });
    }
  }

  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.refNo - a.refNo);
}

// 6) تقرير فواتير الموردين (Suppliers Invoices Summary Report)
export interface SupplierInvoicesSummaryRow {
  supplierId: string;
  supplierCode: string;
  supplierName: string;
  region: string;
  invoiceCount: number;
  totalQty: number;
  grossTotal: number;
  commission: number;
  expenses: number;
  netPayable: number;
  paidOnInvoices: number;
  voucherPayments: number;
  remainingBalance: number;
  lastInvoiceDate: string;
}

export function buildSupplierInvoicesSummaryReport(params: {
  suppliers: FarmerSupplier[];
  invoices: ConsignmentInvoice[];
  vouchers: Voucher[];
  settlements?: FarmerSettlement[];
  commissionRounding?: SystemSettings['commissionRounding'];
  fromDate?: string;
  toDate?: string;
  supplierId?: string;
  currencyCodes?: string[];
}): SupplierInvoicesSummaryRow[] {
  const {
    suppliers,
    invoices,
    vouchers,
    settlements = [],
    commissionRounding = 'round',
    fromDate,
    toDate,
    supplierId,
    currencyCodes = [],
  } = params;
  const list = supplierId ? suppliers.filter((s) => s.id === supplierId) : suppliers;

  return list.map((sup) => {
    let invoiceCount = 0;
    let totalQtyDec = new Decimal(0);
    let grossDec = new Decimal(0);
    let commDec = new Decimal(0);
    let expDec = new Decimal(0);
    let netDec = new Decimal(0);
    let paidInvDec = new Decimal(0);
    let lastInvoiceDate = '';

    for (const inv of invoices) {
      if (!isActiveInvoice(inv) || inv.supplierId !== sup.id) continue;
      if (fromDate && inv.date < fromDate) continue;
      if (toDate && inv.date > toDate) continue;
      if (currencyCodes.length > 0 && !currencyCodes.includes(inv.currencyCode || 'YER')) continue;

      invoiceCount += 1;
      const rate = inv.exchangeRate ?? 1;
      const t = calculateInvoiceTotals(inv, commissionRounding);
      totalQtyDec = addDec(totalQtyDec, t.totalQty);
      grossDec = addDec(grossDec, mulDec(t.grossTotal, rate));
      commDec = addDec(commDec, mulDec(t.appliedCommission, rate));
      expDec = addDec(expDec, mulDec(t.totalExpenses + (inv.discounts || 0), rate));
      netDec = addDec(netDec, mulDec(t.netPayable, rate));
      paidInvDec = addDec(paidInvDec, mulDec(inv.paid || 0, rate));
      if (!lastInvoiceDate || inv.date > lastInvoiceDate) lastInvoiceDate = inv.date;
    }

    let voucherPaymentsDec = new Decimal(0);
    for (const v of vouchers) {
      if (!isActiveVoucher(v) || v.type !== 'payment' || v.partyId !== sup.id) continue;
      if (fromDate && v.date < fromDate) continue;
      if (toDate && v.date > toDate) continue;
      if (currencyCodes.length > 0 && !currencyCodes.includes(v.currencyCode || 'YER')) continue;
      voucherPaymentsDec = addDec(voucherPaymentsDec, mulDec(v.amount, v.exchangeRate ?? 1));
    }

    let settlementCashPaidDec = new Decimal(0);
    for (const st of settlements) {
      if (st.isDeleted || st.status !== 'posted' || st.supplierId !== sup.id) continue;
      if (fromDate && st.date < fromDate) continue;
      if (toDate && st.date > toDate) continue;
      if (st.paymentMethod !== 'offset' && st.paidAmount > 0) {
        settlementCashPaidDec = addDec(settlementCashPaidDec, mulDec(st.paidAmount, st.exchangeRate ?? 1));
      }
    }

    const totalPaidDec = addDec(addDec(paidInvDec, voucherPaymentsDec), settlementCashPaidDec);
    const opening = !fromDate && (currencyCodes.length === 0 || currencyCodes.includes('YER')) ? sup.openingBalance : 0;
    const balanceDec = subDec(addDec(opening, netDec), totalPaidDec);

    return {
      supplierId: sup.id,
      supplierCode: sup.code,
      supplierName: sup.name,
      region: sup.region,
      invoiceCount,
      totalQty: roundMoney(totalQtyDec, 4),
      grossTotal: roundMoney(grossDec, 2),
      commission: roundMoney(commDec, 2),
      expenses: roundMoney(expDec, 2),
      netPayable: roundMoney(netDec, 2),
      paidOnInvoices: roundMoney(paidInvDec, 2),
      voucherPayments: roundMoney(voucherPaymentsDec, 2),
      remainingBalance: roundMoney(balanceDec, 2),
      lastInvoiceDate,
    };
  });
}

// 7) تقرير فواتير الموردين تفصيلي (Detailed Suppliers Invoices Report)
export interface SupplierInvoiceDetailedRow {
  invoiceId: string;
  refNo: number;
  entryNo: number;
  date: string;
  supplierId: string;
  supplierName: string;
  saleType: string;
  defaultItem: string;
  currencyCode: string;
  exchangeRate: number;
  cashQty: number;
  cashAmount: number;
  creditQty: number;
  creditAmount: number;
  creditFees: number;
  grossTotal: number;
  appliedCommission: number;
  totalExpenses: number;
  discounts: number;
  netPayable: number;
  paid: number;
  remainingBalance: number;
  statusLabel: string;
}

export function buildSupplierInvoicesDetailedReport(params: {
  invoices: ConsignmentInvoice[];
  commissionRounding?: SystemSettings['commissionRounding'];
  fromDate?: string;
  toDate?: string;
  supplierId?: string;
  currencyCodes?: string[];
}): SupplierInvoiceDetailedRow[] {
  const {
    invoices,
    commissionRounding = 'round',
    fromDate,
    toDate,
    supplierId,
    currencyCodes = [],
  } = params;

  const rows: SupplierInvoiceDetailedRow[] = [];
  for (const inv of invoices) {
    if (!isActiveInvoice(inv)) continue;
    if (supplierId && inv.supplierId !== supplierId) continue;
    if (fromDate && inv.date < fromDate) continue;
    if (toDate && inv.date > toDate) continue;
    const cur = inv.currencyCode || 'YER';
    if (currencyCodes.length > 0 && !currencyCodes.includes(cur)) continue;

    const rate = inv.exchangeRate ?? 1;
    const t = calculateInvoiceTotals(inv, commissionRounding);
    rows.push({
      invoiceId: inv.id,
      refNo: inv.refNo,
      entryNo: inv.entryNo,
      date: inv.date,
      supplierId: inv.supplierId,
      supplierName: inv.supplierName,
      saleType: inv.saleType,
      defaultItem: inv.defaultItem,
      currencyCode: cur,
      exchangeRate: rate,
      cashQty: t.cashQty,
      cashAmount: roundMoney(mulDec(t.cashAmount, rate), 2),
      creditQty: t.creditQty,
      creditAmount: roundMoney(mulDec(t.creditAmount, rate), 2),
      creditFees: roundMoney(mulDec(t.creditFees, rate), 2),
      grossTotal: roundMoney(mulDec(t.grossTotal, rate), 2),
      appliedCommission: roundMoney(mulDec(t.appliedCommission, rate), 2),
      totalExpenses: roundMoney(mulDec(t.totalExpenses, rate), 2),
      discounts: roundMoney(mulDec(inv.discounts || 0, rate), 2),
      netPayable: roundMoney(mulDec(t.netPayable, rate), 2),
      paid: roundMoney(mulDec(inv.paid || 0, rate), 2),
      remainingBalance: roundMoney(mulDec(t.remainingBalance, rate), 2),
      statusLabel: inv.isPosted ? 'مرحلة' : inv.isPending ? 'معلقة' : 'مسودة',
    });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.refNo - a.refNo);
}
