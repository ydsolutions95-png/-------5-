import {
  AccountingPeriod,
  BrokerEmployee,
  Cashbox,
  CashboxTransfer,
  CashFlowLineItem,
  CashFlowStatement,
  ChartAccount,
  ConsignmentInvoice,
  CreditCustomer,
  FarmerSettlement,
  FarmerSupplier,
  FiscalYear,
  InvoiceComputedTotals,
  InvoiceExpenseConfig,
  InvoiceExpenseKey,
  JournalEntry,
  JournalEntryLine,
  PostingTemplate,
  PriceBreakdownRow,
  SystemSettings,
  Voucher,
} from '../types/accounting';
import {
  Decimal,
  addDec,
  dec,
  divDec,
  mulDec,
  roundMoney,
  roundMoneyDec,
  subDec,
  sumDec,
} from './decimalMath';

export { roundMoney };

export function applyCommissionRounding(
  raw: number | Decimal,
  mode: SystemSettings['commissionRounding'] = 'round'
): number {
  const d = dec(raw);
  if (mode === 'floor') return d.floor().toNumber();
  if (mode === 'ceil') return d.ceil().toNumber();
  if (mode === 'none') return roundMoney(d, 2);
  return roundMoney(d, 0);
}

/**
 * Computes the customer fee amount for a single sales grid line based on:
 * - System settings (`useFeesInSalesInvoice`, `defaultFeeAmount`, `feeCalculationMode`)
 * - Row type (`اجل` vs `نقد`)
 * - Item eligibility (`subjectToFees`)
 * - Customer eligibility (`subjectToFees` and optional custom `feeAmount`)
 */
export function computeLineFeeAmount(params: {
  useFeesInSalesInvoice?: boolean;
  rowKind: 'نقد' | 'اجل';
  qty: number;
  itemSubjectToFees?: boolean;
  customerSubjectToFees?: boolean;
  customerFeeAmount?: number | null;
  defaultFeeAmount?: number;
  feeCalculationMode?: 'per_line' | 'per_unit';
}): number {
  if (params.useFeesInSalesInvoice === false) return 0;
  if (params.rowKind !== 'اجل') return 0;
  if (!params.itemSubjectToFees || !params.customerSubjectToFees) return 0;

  const hasCustomFee =
    params.customerFeeAmount !== null &&
    params.customerFeeAmount !== undefined &&
    Number.isFinite(Number(params.customerFeeAmount));

  const unitOrLineFee = hasCustomFee
    ? Decimal.max(0, dec(params.customerFeeAmount))
    : Decimal.max(0, dec(params.defaultFeeAmount ?? 100));

  if ((params.feeCalculationMode ?? 'per_line') === 'per_unit') {
    return roundMoney(mulDec(params.qty ?? 0, unitOrLineFee), 2);
  }
  return roundMoney(unitOrLineFee, 2);
}

const DEFAULT_EXPENSE_LABELS: Record<InvoiceExpenseKey, string> = {
  bags: 'اكياس',
  labor: 'عمال',
  gate: 'بوابة',
  cashAdvance: 'نقد',
  guard: 'حراسة',
};

/**
 * Computes a single invoice expense field based on configured calculation mode (#10).
 */
export function calculateConfiguredExpenseAmount(
  config: InvoiceExpenseConfig,
  grossTotal: number,
  totalQty: number,
  manualValue = 0
): number {
  if (config.calcMode === 'manual') {
    return roundMoney(Math.max(0, manualValue), 2);
  }
  if (config.calcMode === 'percent_of_invoice') {
    return roundMoney(divDec(mulDec(Math.max(0, grossTotal), config.value || 0), 100), 2);
  }
  if (config.calcMode === 'per_unit') {
    return roundMoney(mulDec(Math.max(0, totalQty), config.value || 0), 2);
  }
  if (config.calcMode === 'tiered') {
    const basis = config.tierBasis === 'grossTotal' ? Math.max(0, grossTotal) : Math.max(0, totalQty);
    const tiers = Array.isArray(config.tiers) ? config.tiers : [];
    const matched = tiers.find(
      (t) => basis >= t.minVal && (t.maxVal === null || t.maxVal === undefined || basis <= t.maxVal)
    );
    return matched ? roundMoney(Math.max(0, matched.amount), 2) : roundMoney(Math.max(0, manualValue), 2);
  }
  return roundMoney(Math.max(0, manualValue), 2);
}

/**
 * Returns active cashboxes plus optional collector/broker virtual cashboxes when enabled (#11).
 */
export function getEffectiveCashboxes(
  cashboxes: Cashbox[],
  brokers: BrokerEmployee[],
  showCollectorsInCashboxList?: boolean,
  chartAccounts: ChartAccount[] = []
): Cashbox[] {
  if (!showCollectorsInCashboxList) return cashboxes;
  const brokerCoa = resolveLinkedChartAccount('brokers', '1103', chartAccounts);
  const existingIds = new Set(cashboxes.map((c) => c.id));
  const collectorCashboxes: Cashbox[] = brokers
    .filter((b) => !b.isDeleted)
    .map((b) => ({
      id: `collector:${b.id}`,
      name: `متحصل: ${b.name} (${b.role})`,
      currencyCode: 'YER',
      openingBalance: 0,
      companyId: b.companyId,
      branchId: b.branchId,
      chartAccountId: brokerCoa?.id ?? 'coa-1103',
      isActive: true,
    }))
    .filter((c) => !existingIds.has(c.id));
  return [...cashboxes, ...collectorCashboxes];
}

/**
 * Keeps a linked CreditCustomer synchronized whenever a FarmerSupplier has `isCustomer` toggled.
 */
export function syncLinkedCustomerForSupplier(
  supplier: FarmerSupplier,
  customers: CreditCustomer[]
): CreditCustomer[] {
  const linkedId = `cus-sup-${supplier.id}`;
  const existingIdx = customers.findIndex(
    (c) => c.linkedSupplierId === supplier.id || c.id === linkedId
  );
  const existing = existingIdx >= 0 ? customers[existingIdx] : undefined;

  if (supplier.isCustomer && !supplier.isDeleted) {
    const syncedCustomer: CreditCustomer = {
      id: existing?.id ?? linkedId,
      code: supplier.code,
      name: supplier.name,
      phone: supplier.phone,
      groupId: existing?.groupId,
      creditLimit: existing?.creditLimit,
      openingBalance: existing?.openingBalance ?? 0,
      subjectToFees:
        supplier.subjectToFees !== undefined
          ? Boolean(supplier.subjectToFees)
          : (existing?.subjectToFees ?? false),
      feeAmount:
        supplier.feeAmount !== undefined
          ? supplier.feeAmount
          : (existing?.feeAmount ?? null),
      linkedSupplierId: supplier.id,
      companyId: supplier.companyId,
      branchId: supplier.branchId,
      isDeleted: false,
    };
    if (existingIdx >= 0) {
      return customers.map((c, idx) => (idx === existingIdx ? syncedCustomer : c));
    }
    return [...customers, syncedCustomer];
  }

  if (existingIdx >= 0 && existing && !existing.isDeleted) {
    return customers.map((c, idx) =>
      idx === existingIdx ? { ...c, isDeleted: true, linkedSupplierId: supplier.id } : c
    );
  }
  return customers;
}

/**
 * Groups cash & credit lines by item + effective unit price in invoice currency.
 * Preserves 100% of existing InvoiceWorkspace & PrintableSalesInvoice breakdown behavior.
 */
export function groupSalesByItemAndPrice(invoice: ConsignmentInvoice): PriceBreakdownRow[] {
  const map = new Map<string, { item: string; qty: Decimal; price: number; amount: Decimal }>();
  const invRate = dec(invoice.exchangeRate || 1, 1);
  const safeInvRate = invRate.isZero() ? new Decimal(1) : invRate;

  const accumulate = (row: { item: string; qty: number; price: number; exchangeRate?: number }) => {
    if (!row.item || (row.qty === 0 && row.price === 0)) return;
    const lineRate = dec(row.exchangeRate ?? invoice.exchangeRate ?? 1, safeInvRate);
    const effectivePrice = lineRate.equals(safeInvRate)
      ? roundMoney(row.price, 2)
      : roundMoney(divDec(mulDec(row.price, lineRate), safeInvRate), 2);
    const key = `${row.item}__${effectivePrice}`;
    const existing = map.get(key);
    const amount = roundMoneyDec(
      divDec(mulDec(mulDec(row.qty, row.price), lineRate), safeInvRate),
      4
    );
    if (existing) {
      existing.qty = addDec(existing.qty, row.qty);
      existing.amount = roundMoneyDec(addDec(existing.amount, amount), 4);
    } else {
      map.set(key, { item: row.item, qty: dec(row.qty), price: effectivePrice, amount });
    }
  };

  for (const row of invoice.cashSales) accumulate(row);
  for (const row of invoice.creditSales) accumulate(row);

  return Array.from(map.values())
    .map((r) => ({
      item: r.item,
      qty: roundMoney(r.qty, 4),
      price: r.price,
      amount: roundMoney(r.amount, 2),
    }))
    .sort((a, b) => {
      if (a.item !== b.item) return a.item.localeCompare(b.item, 'ar');
      return b.price - a.price;
    });
}

/**
 * Exact Consignment Invoice Formula Engine (Decimal-safe via decimal.js).
 */
export function calculateInvoiceTotals(
  invoice: ConsignmentInvoice,
  commissionRounding: SystemSettings['commissionRounding'] = 'round'
): InvoiceComputedTotals {
  const rawInvRate = dec(invoice.exchangeRate || 1, 1);
  const invRate = rawInvRate.isZero() ? new Decimal(1) : rawInvRate;

  let cashQtyDec = new Decimal(0);
  let cashAmountDec = new Decimal(0);
  for (const r of invoice.cashSales) {
    const lineRate = dec(r.exchangeRate ?? invRate, invRate);
    cashQtyDec = addDec(cashQtyDec, r.qty);
    cashAmountDec = addDec(
      cashAmountDec,
      divDec(mulDec(mulDec(r.qty, r.price), lineRate), invRate)
    );
  }

  let creditQtyDec = new Decimal(0);
  let creditFeesDec = new Decimal(0);
  let creditAmountDec = new Decimal(0);
  for (const r of invoice.creditSales) {
    const lineRate = dec(r.exchangeRate ?? invRate, invRate);
    creditQtyDec = addDec(creditQtyDec, r.qty);
    creditFeesDec = addDec(creditFeesDec, divDec(mulDec(r.fees, lineRate), invRate));
    creditAmountDec = addDec(
      creditAmountDec,
      divDec(mulDec(mulDec(r.qty, r.price), lineRate), invRate)
    );
  }

  const cashQty = roundMoney(cashQtyDec, 4);
  const creditQty = roundMoney(creditQtyDec, 4);
  const cashAmount = roundMoney(cashAmountDec, 2);
  const creditFees = roundMoney(creditFeesDec, 2);
  const creditAmount = roundMoney(creditAmountDec, 2);

  const totalQty = roundMoney(addDec(cashQtyDec, creditQtyDec), 4);
  const grossTotalDec = roundMoneyDec(addDec(cashAmount, creditAmount), 2);
  const grossTotal = grossTotalDec.toNumber();

  const suggestedCommission = applyCommissionRounding(
    divDec(mulDec(grossTotalDec, invoice.commissionRate ?? 0), 100),
    commissionRounding
  );
  const appliedCommission = invoice.applyCommission
    ? invoice.manualCommission !== null && invoice.manualCommission !== undefined
      ? roundMoney(invoice.manualCommission, 2)
      : suggestedCommission
    : 0;

  const exp = invoice.expenses;
  const totalExpensesDec = roundMoneyDec(
    addDec(
      addDec(exp.bags, exp.labor),
      addDec(addDec(exp.gate, exp.cashAdvance), exp.guard)
    ),
    2
  );
  const totalExpenses = totalExpensesDec.toNumber();

  const totalDeductions = roundMoney(addDec(appliedCommission, totalExpensesDec), 2);
  const netPayableDec = roundMoneyDec(
    subDec(subDec(subDec(grossTotalDec, appliedCommission), totalExpensesDec), invoice.discounts ?? 0),
    2
  );
  const netPayable = netPayableDec.toNumber();
  const remainingBalance = roundMoney(subDec(netPayableDec, invoice.paid ?? 0), 2);

  return {
    cashQty,
    cashAmount,
    creditQty,
    creditFees,
    creditAmount,
    totalQty,
    grossTotal,
    suggestedCommission,
    appliedCommission,
    totalExpenses,
    totalDeductions,
    netPayable,
    remainingBalance,
    breakdown: groupSalesByItemAndPrice(invoice),
  };
}

/**
 * #27: Header `saleType` governs settlement with the supplier ONLY (not grid row kinds):
 * - When `saleType === 'نقد'`, `paid` (المسلّم) equals full `netPayable` so `remainingBalance === 0`.
 * - When `saleType === 'اجل'` or `'مختلط'`, unpaid remainder carries to the supplier account.
 */
export function resolveInvoicePaidBySaleType(
  invoice: ConsignmentInvoice,
  commissionRounding: SystemSettings['commissionRounding'] = 'round'
): number {
  if (invoice.saleType === 'نقد') {
    const totals = calculateInvoiceTotals(invoice, commissionRounding);
    return Math.max(0, roundMoney(totals.netPayable, 2));
  }
  return Math.max(0, roundMoney(invoice.paid ?? 0, 2));
}

export interface BrokerAccountingSummary {
  qty: number;
  cashSalesDebit: number;
  discountsCredit: number;
  withdrawalsCredit: number;
  feesCredit: number;
  vouchersReceipt: number;
  vouchersPayment: number;
  balance: number;
}

export function calculateBrokerSummary(
  broker: BrokerEmployee,
  invoices: ConsignmentInvoice[],
  vouchers: Voucher[]
): BrokerAccountingSummary {
  let qtyDec = new Decimal(0);
  let cashSalesDebitDec = new Decimal(0);
  let discountsCreditDec = new Decimal(0);
  let withdrawalsCreditDec = new Decimal(0);
  let feesCreditDec = new Decimal(0);

  for (const inv of invoices) {
    if (inv.isDeleted || inv.lifecycleStatus === 'reversed' || inv.lifecycleStatus === 'cancelled') continue;
    const rate = dec(inv.exchangeRate ?? 1, 1);
    for (const line of inv.cashSales) {
      if (line.repName === broker.name) {
        const lineRate = dec(line.exchangeRate ?? rate, rate);
        qtyDec = addDec(qtyDec, line.qty);
        cashSalesDebitDec = addDec(cashSalesDebitDec, mulDec(mulDec(line.qty, line.price), lineRate));
      }
    }

    const invBrokerName = inv.repName || inv.cashSales[0]?.repName || '';
    if (invBrokerName === broker.name) {
      discountsCreditDec = addDec(discountsCreditDec, mulDec(inv.discounts ?? 0, rate));
      const fiveExpenses = sumDec([
        inv.expenses.bags ?? 0,
        inv.expenses.labor ?? 0,
        inv.expenses.gate ?? 0,
        inv.expenses.cashAdvance ?? 0,
        inv.expenses.guard ?? 0,
      ]);
      withdrawalsCreditDec = addDec(withdrawalsCreditDec, mulDec(fiveExpenses, rate));
      for (const line of inv.creditSales) {
        const lineRate = dec(line.exchangeRate ?? rate, rate);
        feesCreditDec = addDec(feesCreditDec, mulDec(line.fees ?? 0, lineRate));
      }
    }
  }

  let vouchersReceiptDec = new Decimal(0);
  let vouchersPaymentDec = new Decimal(0);
  for (const v of vouchers) {
    if (v.isDeleted || v.status === 'reversed' || v.status === 'cancelled') continue;
    if (v.partyId === broker.id) {
      const rate = dec(v.exchangeRate ?? 1, 1);
      const amtBase = mulDec(v.amount, rate);
      if (v.type === 'receipt') vouchersReceiptDec = addDec(vouchersReceiptDec, amtBase);
      else vouchersPaymentDec = addDec(vouchersPaymentDec, amtBase);
    }
  }

  const balanceDec = dec(broker.openingBalance)
    .plus(cashSalesDebitDec)
    .plus(vouchersPaymentDec)
    .minus(discountsCreditDec)
    .minus(withdrawalsCreditDec)
    .minus(feesCreditDec)
    .minus(vouchersReceiptDec);

  return {
    qty: roundMoney(qtyDec, 4),
    cashSalesDebit: roundMoney(cashSalesDebitDec, 2),
    discountsCredit: roundMoney(discountsCreditDec, 2),
    withdrawalsCredit: roundMoney(withdrawalsCreditDec, 2),
    feesCredit: roundMoney(feesCreditDec, 2),
    vouchersReceipt: roundMoney(vouchersReceiptDec, 2),
    vouchersPayment: roundMoney(vouchersPaymentDec, 2),
    balance: roundMoney(balanceDec, 2),
  };
}

/**
 * Unified Customer Balance Engine (Decimal-safe, preserves line.exchangeRate consistency across all screens)
 */
export function calculateCustomerBalance(
  customer: CreditCustomer,
  invoices: ConsignmentInvoice[],
  vouchers: Voucher[]
): { creditSales: number; receipts: number; balance: number } {
  let creditSalesDec = new Decimal(0);
  for (const inv of invoices) {
    if (inv.isDeleted || inv.lifecycleStatus === 'reversed' || inv.lifecycleStatus === 'cancelled') continue;
    const invRate = dec(inv.exchangeRate ?? 1, 1);
    for (const line of inv.creditSales) {
      if (line.customerId === customer.id) {
        const lineRate = dec(line.exchangeRate ?? invRate, invRate);
        const lineTotal = addDec(mulDec(line.qty, line.price), line.fees);
        creditSalesDec = addDec(creditSalesDec, mulDec(lineTotal, lineRate));
      }
    }
  }

  let receiptsDec = new Decimal(0);
  for (const v of vouchers) {
    if (
      !v.isDeleted &&
      v.status !== 'reversed' &&
      v.status !== 'cancelled' &&
      v.type === 'receipt' &&
      v.partyId === customer.id
    ) {
      receiptsDec = addDec(receiptsDec, mulDec(v.amount, v.exchangeRate ?? 1));
    }
  }

  return {
    creditSales: roundMoney(creditSalesDec, 2),
    receipts: roundMoney(receiptsDec, 2),
    balance: roundMoney(dec(customer.openingBalance).plus(creditSalesDec).minus(receiptsDec), 2),
  };
}

/**
 * Unified Supplier Balance Engine (Decimal-safe; incorporates invoices, vouchers, and posted settlements without double-counting).
 */
export function calculateSupplierBalance(
  supplier: FarmerSupplier,
  invoices: ConsignmentInvoice[],
  vouchers: Voucher[],
  settlements: FarmerSettlement[] = []
): {
  totalGross: number;
  totalDeductions: number;
  totalNetPayable: number;
  paidAtInvoice: number;
  vouchersPaid: number;
  settledViaSettlements: number;
  balance: number;
} {
  let totalGrossDec = new Decimal(0);
  let totalDeductionsDec = new Decimal(0);
  let totalNetPayableDec = new Decimal(0);
  let paidAtInvoiceDec = new Decimal(0);

  for (const inv of invoices) {
    if (inv.isDeleted || inv.lifecycleStatus === 'reversed' || inv.lifecycleStatus === 'cancelled') continue;
    if (inv.supplierId !== supplier.id) continue;
    const rate = dec(inv.exchangeRate ?? 1, 1);
    const t = calculateInvoiceTotals(inv);
    totalGrossDec = addDec(totalGrossDec, mulDec(t.grossTotal, rate));
    totalDeductionsDec = addDec(
      totalDeductionsDec,
      mulDec(addDec(addDec(t.appliedCommission, t.totalExpenses), inv.discounts ?? 0), rate)
    );
    totalNetPayableDec = addDec(totalNetPayableDec, mulDec(t.netPayable, rate));
    paidAtInvoiceDec = addDec(paidAtInvoiceDec, mulDec(inv.paid ?? 0, rate));
  }

  let vouchersPaidDec = new Decimal(0);
  for (const v of vouchers) {
    if (
      !v.isDeleted &&
      v.status !== 'reversed' &&
      v.status !== 'cancelled' &&
      v.type === 'payment' &&
      v.partyId === supplier.id
    ) {
      vouchersPaidDec = addDec(vouchersPaidDec, mulDec(v.amount, v.exchangeRate ?? 1));
    }
  }

  let settledViaSettlementsDec = new Decimal(0);
  let unvoucheredSettlementPaidDec = new Decimal(0);
  for (const s of settlements) {
    if (!s.isDeleted && s.status === 'posted' && s.supplierId === supplier.id) {
      const amtBase = mulDec(s.paidAmount, s.exchangeRate || 1);
      settledViaSettlementsDec = addDec(settledViaSettlementsDec, amtBase);
      if (!s.voucherId) {
        unvoucheredSettlementPaidDec = addDec(unvoucheredSettlementPaidDec, amtBase);
      }
    }
  }

  const balanceDec = dec(supplier.openingBalance)
    .plus(totalNetPayableDec)
    .minus(paidAtInvoiceDec)
    .minus(vouchersPaidDec)
    .minus(unvoucheredSettlementPaidDec);

  return {
    totalGross: roundMoney(totalGrossDec, 2),
    totalDeductions: roundMoney(totalDeductionsDec, 2),
    totalNetPayable: roundMoney(totalNetPayableDec, 2),
    paidAtInvoice: roundMoney(paidAtInvoiceDec, 2),
    vouchersPaid: roundMoney(vouchersPaidDec, 2),
    settledViaSettlements: roundMoney(settledViaSettlementsDec, 2),
    balance: roundMoney(balanceDec, 2),
  };
}

export function resolveCashboxChartAccount(
  cashboxId: string,
  cashboxes: Cashbox[],
  chartAccounts: ChartAccount[]
): ChartAccount | undefined {
  const cb = cashboxes.find((c) => c.id === cashboxId);
  if (cb?.chartAccountId) {
    const byId = chartAccounts.find((a) => a.id === cb.chartAccountId);
    if (byId) return byId;
  }
  const cashboxGroup = chartAccounts.find((a) => a.linkedEntity === 'cashboxes');
  const cashLeafs = chartAccounts.filter(
    (a) => !a.isGroup && (a.linkedEntity === 'cashboxes' || (cashboxGroup && a.parentId === cashboxGroup.id))
  );
  if (cashLeafs.length === 0) {
    return chartAccounts.find((a) => !a.isGroup && a.category === 'أصول');
  }
  const cbIdx = cashboxes.findIndex((c) => c.id === cashboxId);
  if (cbIdx >= 0 && cashLeafs[cbIdx]) {
    return cashLeafs[cbIdx];
  }
  return cashLeafs[0];
}

export function resolveLinkedChartAccount(
  linkedEntity: ChartAccount['linkedEntity'],
  fallbackCode: string,
  chartAccounts: ChartAccount[]
): ChartAccount | undefined {
  return (
    chartAccounts.find((a) => a.linkedEntity === linkedEntity) ??
    chartAccounts.find((a) => a.code === fallbackCode)
  );
}

/**
 * Cashbox balance calculator supporting multiple cashboxes, vouchers, transfers, and unvouchered cash settlements.
 */
export function calculateCashboxBalances(
  cashboxes: Cashbox[],
  vouchers: Voucher[],
  transfers: CashboxTransfer[] = [],
  settlements: FarmerSettlement[] = [],
  journalEntries: JournalEntry[] = [],
  invoices: ConsignmentInvoice[] = []
): Map<string, { opening: number; totalIn: number; totalOut: number; balance: number }> {
  const accMap = new Map<string, { opening: Decimal; totalIn: Decimal; totalOut: Decimal }>();

  for (const cb of cashboxes) {
    accMap.set(cb.id, {
      opening: roundMoneyDec(cb.openingBalance, 2),
      totalIn: new Decimal(0),
      totalOut: new Decimal(0),
    });
  }

  for (const v of vouchers) {
    if (v.isDeleted || v.status === 'reversed' || v.status === 'cancelled') continue;
    const entry = accMap.get(v.cashboxId);
    if (!entry) continue;
    const amtBase = mulDec(v.amount, v.exchangeRate ?? 1);
    if (v.type === 'receipt') {
      entry.totalIn = addDec(entry.totalIn, amtBase);
    } else {
      entry.totalOut = addDec(entry.totalOut, amtBase);
    }
  }

  for (const inv of invoices) {
    if (inv.isDeleted || inv.lifecycleStatus === 'reversed' || inv.lifecycleStatus === 'cancelled') continue;
    if ((inv.paid || 0) <= 0) continue;
    const entry = accMap.get(inv.cashboxId);
    if (!entry) continue;
    entry.totalOut = addDec(entry.totalOut, mulDec(inv.paid, inv.exchangeRate ?? 1));
  }

  for (const tr of transfers) {
    if (tr.status !== 'posted') continue;
    const fromEntry = accMap.get(tr.fromCashboxId);
    const toEntry = accMap.get(tr.toCashboxId);
    if (fromEntry) fromEntry.totalOut = addDec(fromEntry.totalOut, tr.baseAmount);
    if (toEntry) toEntry.totalIn = addDec(toEntry.totalIn, tr.baseAmount);
  }

  for (const st of settlements) {
    if (st.isDeleted || st.status !== 'posted' || st.voucherId) continue;
    if (st.paymentMethod === 'offset') continue;
    const entry = accMap.get(st.cashboxId);
    if (entry) entry.totalOut = addDec(entry.totalOut, mulDec(st.paidAmount, st.exchangeRate || 1));
  }

  for (const je of journalEntries) {
    if (je.isDeleted || !je.isPosted || je.isReversed) continue;
    if (je.sourceType && je.sourceType !== 'manual' && je.sourceType !== 'cashbox_session') continue;
    const jeRate = dec(je.exchangeRate || 1, 1);
    for (const line of je.lines) {
      const targetCb =
        cashboxes.find((cb) => cb.chartAccountId && cb.chartAccountId === line.accountId) ??
        cashboxes.find((cb, idx) => !cb.chartAccountId && line.accountCode === `11010${idx + 1}`);
      if (!targetCb) continue;
      const entry = accMap.get(targetCb.id);
      if (!entry) continue;
      const lRate = dec(line.exchangeRate ?? jeRate, jeRate);
      if (dec(line.debit).gt(0)) entry.totalIn = addDec(entry.totalIn, mulDec(line.debit, lRate));
      if (dec(line.credit).gt(0)) entry.totalOut = addDec(entry.totalOut, mulDec(line.credit, lRate));
    }
  }

  const out = new Map<string, { opening: number; totalIn: number; totalOut: number; balance: number }>();
  for (const [id, entry] of accMap.entries()) {
    const totalIn = roundMoneyDec(entry.totalIn, 2);
    const totalOut = roundMoneyDec(entry.totalOut, 2);
    const balance = roundMoney(entry.opening.plus(totalIn).minus(totalOut), 2);
    out.set(id, {
      opening: entry.opening.toNumber(),
      totalIn: totalIn.toNumber(),
      totalOut: totalOut.toNumber(),
      balance,
    });
  }

  return out;
}

/**
 * Validates that a transaction date falls inside an open accounting period & open fiscal year.
 */
export function assertPeriodOpen(
  isoDate: string,
  periods: AccountingPeriod[],
  fiscalYears: FiscalYear[],
  allowOverride = false
): { ok: boolean; period?: AccountingPeriod; message?: string } {
  if (!isoDate) return { ok: false, message: 'تاريخ المستند مطلوب.' };
  const period = periods.find((p) => isoDate >= p.startDate && isoDate <= p.endDate);
  if (!period) {
    return { ok: true }; // Dates outside configured periods default to permitted unless period exists and is locked
  }
  const fy = fiscalYears.find((y) => y.id === period.fiscalYearId);
  if (fy && fy.status === 'closed' && !allowOverride) {
    return {
      ok: false,
      period,
      message: `السنة المالية "${fy.name}" مقفلة بالكامل ولا يُسمح بالترحيل ضمنها.`,
    };
  }
  if (period.status !== 'open' && !allowOverride) {
    return {
      ok: false,
      period,
      message: `الفترة المحاسبية "${period.name}" (${period.code}) بحالة "${period.status === 'locked' ? 'مقفلة مؤقتاً' : 'مغلقة'}" ولا يُسمح بالترحيل ضمنها.`,
    };
  }
  return { ok: true, period };
}

/**
 * Generates a balanced double-entry JournalEntry from a ConsignmentInvoice.
 */
export function generateInvoiceJournalEntry(
  invoice: ConsignmentInvoice,
  nextEntryNo: number,
  options?: {
    chartAccounts?: ChartAccount[];
    postingTemplates?: PostingTemplate[];
    actorUid?: string;
    settings?: Partial<SystemSettings>;
    cashboxes?: Cashbox[];
  }
): JournalEntry {
  const rate = Number(invoice.exchangeRate) || 1;
  const curCode = invoice.currencyCode || 'YER';
  const totals = calculateInvoiceTotals(invoice);
  const lines: JournalEntryLine[] = [];
  const invBroker = invoice.repName || invoice.cashSales[0]?.repName || 'الدلال';

  const getAcc = (
    fallbackId: string,
    fallbackCode: string,
    fallbackName: string,
    linkedEntity?: ChartAccount['linkedEntity']
  ) => {
    const found =
      options?.chartAccounts?.find((a) => a.id === fallbackId || a.code === fallbackCode) ??
      (linkedEntity ? options?.chartAccounts?.find((a) => a.linkedEntity === linkedEntity) : undefined);
    return {
      id: found?.id ?? fallbackId,
      code: found?.code ?? fallbackCode,
      name: found?.name ?? fallbackName,
    };
  };

  const brokersAcc = getAcc('coa-1103', '1103', 'سلف وعهد الدلالين والموظفين', 'brokers');
  const customersAcc = getAcc('coa-1102', '1102', 'ذمم العملاء (البيع الآجل)', 'customers');
  const suppliersAcc = getAcc('coa-2101', '2101', 'ذمم الموردين (أمانات المزارعين)', 'suppliers');
  const commissionAcc = getAcc('coa-4101', '4101', 'إيرادات عمولة التسويق (الوكالة)', 'commission');

  // Debit: Cash Sales to Broker/Rep custody
  if (totals.cashAmount > 0) {
    lines.push({
      id: `jel-${invoice.id}-cash`,
      accountId: brokersAcc.id,
      accountCode: brokersAcc.code,
      accountName: brokersAcc.name,
      partyKind: 'broker',
      partyName: invBroker,
      currencyCode: curCode,
      exchangeRate: rate,
      debit: roundMoney(totals.cashAmount, 2),
      credit: 0,
      description: `مبيعات نقدية فاتورة #${invoice.refNo} — ${invBroker}`,
    });
  }

  // Debit: Credit Sales + Fees by customer
  for (const cr of invoice.creditSales) {
    const lRate = dec(cr.exchangeRate ?? rate, rate);
    const crTotal = addDec(mulDec(cr.qty, cr.price), cr.fees);
    const lineInInvCur = roundMoney(divDec(mulDec(crTotal, lRate), rate), 2);
    if (lineInInvCur <= 0) continue;
    lines.push({
      id: `jel-${invoice.id}-${cr.id}`,
      accountId: customersAcc.id,
      accountCode: customersAcc.code,
      accountName: customersAcc.name,
      partyKind: 'customer',
      partyId: cr.customerId,
      partyName: cr.customerName,
      currencyCode: curCode,
      exchangeRate: rate,
      debit: lineInInvCur,
      credit: 0,
      description: `مبيعات آجل (${cr.item} × ${cr.qty}) فاتورة #${invoice.refNo}`,
    });
  }

  // Credit: Supplier Net + Paid (full net payable before paid deduction, since paid is credited to broker/cash)
  const supplierCredit = roundMoney(totals.netPayable, 2);
  if (supplierCredit > 0) {
    lines.push({
      id: `jel-${invoice.id}-sup`,
      accountId: suppliersAcc.id,
      accountCode: suppliersAcc.code,
      accountName: suppliersAcc.name,
      partyKind: 'supplier',
      partyId: invoice.supplierId,
      partyName: invoice.supplierName,
      currencyCode: curCode,
      exchangeRate: rate,
      debit: 0,
      credit: supplierCredit,
      description: `صافي مستحق المزارع ${invoice.supplierName} عن فاتورة #${invoice.refNo}`,
    });
  }

  // Credit: Agency Commission Revenue
  if (totals.appliedCommission > 0) {
    lines.push({
      id: `jel-${invoice.id}-comm`,
      accountId: commissionAcc.id,
      accountCode: commissionAcc.code,
      accountName: commissionAcc.name,
      partyKind: 'none',
      currencyCode: curCode,
      exchangeRate: rate,
      debit: 0,
      credit: roundMoney(totals.appliedCommission, 2),
      description: `عمولة تسويق (${invoice.commissionRate}%) فاتورة #${invoice.refNo}`,
    });
  }

  // Credit: Invoice Withdrawals / 5 Expenses (bags, labor, gate, cashAdvance, guard) -> Broker (#8)
  const expenseConfigs = options?.settings?.invoiceExpenseConfigs;
  const resolveExpenseLabel = (key: InvoiceExpenseKey): string =>
    expenseConfigs?.find((c) => c.key === key)?.name?.trim() || DEFAULT_EXPENSE_LABELS[key];

  const expenseItems: Array<{ key: InvoiceExpenseKey; label: string; amount: number }> = (
    ['bags', 'labor', 'gate', 'cashAdvance', 'guard'] as InvoiceExpenseKey[]
  ).map((key) => ({
    key,
    label: resolveExpenseLabel(key),
    amount: roundMoney(invoice.expenses?.[key] || 0, 2),
  }));

  const withdrawalsTotal = roundMoney(sumDec(expenseItems.map((e) => e.amount)), 2);
  if (withdrawalsTotal > 0) {
    if (options?.settings?.postInvoiceWithdrawalsAsTotal) {
      const activeNames = expenseItems.filter((e) => e.amount > 0).map((e) => e.label).join(' + ');
      lines.push({
        id: `jel-${invoice.id}-withdrawals-total`,
        accountId: brokersAcc.id,
        accountCode: brokersAcc.code,
        accountName: brokersAcc.name,
        partyKind: 'broker',
        partyName: invBroker,
        currencyCode: curCode,
        exchangeRate: rate,
        debit: 0,
        credit: withdrawalsTotal,
        description: `إجمالي مسحوبات الفاتورة (${activeNames}) — الدلال ${invBroker} فاتورة #${invoice.refNo}`,
      });
    } else {
      for (const item of expenseItems) {
        if (item.amount <= 0) continue;
        lines.push({
          id: `jel-${invoice.id}-exp-${item.key}`,
          accountId: brokersAcc.id,
          accountCode: brokersAcc.code,
          accountName: brokersAcc.name,
          partyKind: 'broker',
          partyName: invBroker,
          currencyCode: curCode,
          exchangeRate: rate,
          debit: 0,
          credit: item.amount,
          description: `${item.label} — مسحوبات فاتورة #${invoice.refNo} (${invBroker})`,
        });
      }
    }
  }

  // Credit: Broker credits (discounts + creditFees)
  const brokerCreditAmount = roundMoney(
    sumDec([invoice.discounts || 0, totals.creditFees]),
    2
  );
  if (brokerCreditAmount > 0) {
    lines.push({
      id: `jel-${invoice.id}-brk-cr`,
      accountId: brokersAcc.id,
      accountCode: brokersAcc.code,
      accountName: brokersAcc.name,
      partyKind: 'broker',
      partyName: invBroker,
      currencyCode: curCode,
      exchangeRate: rate,
      debit: 0,
      credit: brokerCreditAmount,
      description: `خصميات ورسوم آجل مرحلة للدلال ${invBroker} فاتورة #${invoice.refNo}`,
    });
  }

  // Optional direct payment at invoice level (`paid` / المسلم) -> Selected Cashbox COA (#16)
  if ((invoice.paid || 0) > 0) {
    const cashboxesList = options?.cashboxes ?? [];
    const matchedCb = cashboxesList.find((c) => c.id === invoice.cashboxId);
    let paidCashAcc: ChartAccount | undefined;
    if (matchedCb?.chartAccountId && options?.chartAccounts?.length) {
      paidCashAcc = options.chartAccounts.find((a) => a.id === matchedCb.chartAccountId);
    }
    if (!paidCashAcc && cashboxesList.length > 0 && options?.chartAccounts?.length) {
      paidCashAcc = resolveCashboxChartAccount(invoice.cashboxId, cashboxesList, options.chartAccounts);
    }
    if (!paidCashAcc && options?.settings?.mainCashboxAccountId && options?.chartAccounts?.length) {
      paidCashAcc = options.chartAccounts.find((a) => a.id === options.settings!.mainCashboxAccountId);
    }
    const resolvedCashAcc = paidCashAcc
      ? { id: paidCashAcc.id, code: paidCashAcc.code, name: paidCashAcc.name }
      : getAcc('coa-110101', '110101', matchedCb?.name ?? 'الصندوق الرئيسي للوكالة');

    const isCollectorCashbox =
      invoice.cashboxId.startsWith('collector:') || resolvedCashAcc.id === brokersAcc.id;

    lines.push({
      id: `jel-${invoice.id}-paid-dr`,
      accountId: suppliersAcc.id,
      accountCode: suppliersAcc.code,
      accountName: suppliersAcc.name,
      partyKind: 'supplier',
      partyId: invoice.supplierId,
      partyName: invoice.supplierName,
      currencyCode: curCode,
      exchangeRate: rate,
      debit: roundMoney(invoice.paid, 2),
      credit: 0,
      description: `مسلم نقداً للمزارع ${invoice.supplierName} عند الفاتورة #${invoice.refNo}`,
    });
    lines.push({
      id: `jel-${invoice.id}-paid-cr`,
      accountId: resolvedCashAcc.id,
      accountCode: resolvedCashAcc.code,
      accountName: resolvedCashAcc.name,
      partyKind: isCollectorCashbox ? 'broker' : 'none',
      partyName: isCollectorCashbox ? (matchedCb?.name ?? invBroker) : undefined,
      currencyCode: curCode,
      exchangeRate: rate,
      debit: 0,
      credit: roundMoney(invoice.paid, 2),
      description: `صرف مسلم للمزارع من ${matchedCb?.name ?? resolvedCashAcc.name} فاتورة #${invoice.refNo}`,
    });
  }

  // Ensure exact mathematical balance for tiny rounding differences
  const sumDrDec = roundMoneyDec(sumDec(lines.map((l) => l.debit)), 2);
  const sumCrDec = roundMoneyDec(sumDec(lines.map((l) => l.credit)), 2);
  const diffDec = roundMoneyDec(subDec(sumDrDec, sumCrDec), 2);
  const diff = diffDec.toNumber();
  if (Math.abs(diff) > 0 && Math.abs(diff) <= 5 && lines.length > 0) {
    if (diff > 0) {
      lines.push({
        id: `jel-${invoice.id}-rnd`,
        accountId: commissionAcc.id,
        accountCode: commissionAcc.code,
        accountName: commissionAcc.name,
        partyKind: 'none',
        currencyCode: curCode,
        exchangeRate: rate,
        debit: 0,
        credit: diff,
        description: `تسوية فروق تقريب فاتورة #${invoice.refNo}`,
      });
    } else {
      lines.push({
        id: `jel-${invoice.id}-rnd`,
        accountId: commissionAcc.id,
        accountCode: commissionAcc.code,
        accountName: commissionAcc.name,
        partyKind: 'none',
        currencyCode: curCode,
        exchangeRate: rate,
        debit: Math.abs(diff),
        credit: 0,
        description: `تسوية فروق تقريب فاتورة #${invoice.refNo}`,
      });
    }
  }

  return {
    id: `je-inv-${invoice.id}-${Date.now()}`,
    entryNo: nextEntryNo,
    date: invoice.date,
    type: 'قيد يومية',
    currencyCode: curCode,
    exchangeRate: rate,
    reference: `INV-${invoice.refNo}`,
    description: `قيد ترحيل فاتورة مبيعات المورد #${invoice.refNo} — ${invoice.supplierName}`,
    isPosted: true,
    sourceType: 'invoice',
    sourceId: invoice.id,
    sourceRefKey: `invoice:${invoice.id}`,
    companyId: invoice.companyId,
    branchId: invoice.branchId,
    centerId: invoice.centerId,
    periodId: invoice.periodId,
    createdBy: options?.actorUid,
    postedBy: options?.actorUid,
    postedAt: new Date().toISOString(),
    lines,
  };
}

/**
 * Generates a balanced flipped Reversal Journal Entry (`قيد عكسي`).
 */
export function generateReversalJournalEntry(
  original: JournalEntry,
  nextEntryNo: number,
  reason: string,
  actorUid: string,
  reversalDate = new Date().toISOString().slice(0, 10)
): JournalEntry {
  return {
    id: `je-rev-${original.id}-${Date.now()}`,
    entryNo: nextEntryNo,
    date: reversalDate,
    type: 'قيد عكسي',
    currencyCode: original.currencyCode,
    exchangeRate: original.exchangeRate,
    reference: `REV-${original.reference || original.entryNo}`,
    description: `قيد عكسي للقيد #${original.entryNo} (${original.reference || 'بدون مرجع'}): ${reason}`,
    isPosted: true,
    sourceType: 'reversal',
    sourceId: original.id,
    sourceRefKey: `reversal:${original.id}`,
    reversalOfEntryId: original.id,
    companyId: original.companyId,
    branchId: original.branchId,
    centerId: original.centerId,
    createdBy: actorUid,
    postedBy: actorUid,
    postedAt: new Date().toISOString(),
    lines: original.lines.map((line, i) => ({
      ...line,
      id: `jel-rev-${original.id}-${i}-${Date.now()}`,
      debit: line.credit,
      credit: line.debit,
      description: `عكس: ${line.description}`,
    })),
  };
}

/**
 * Generates a balanced Journal Entry for a Farmer Settlement payment.
 */
export function generateSettlementJournalEntry(
  settlement: FarmerSettlement,
  nextEntryNo: number,
  cashboxes: Cashbox[],
  chartAccounts: ChartAccount[],
  actorUid?: string
): JournalEntry {
  const cb = cashboxes.find((c) => c.id === settlement.cashboxId);
  const cbAcc = resolveCashboxChartAccount(settlement.cashboxId, cashboxes, chartAccounts) ?? {
    id: cb?.chartAccountId ?? 'coa-110101',
    code: '110101',
    name: cb?.name ?? 'الصندوق الرئيسي للوكالة',
  };
  const supAcc = resolveLinkedChartAccount('suppliers', '2101', chartAccounts) ?? {
    id: 'coa-2101',
    code: '2101',
    name: 'ذمم الموردين (أمانات المزارعين)',
  };

  const amount = roundMoney(settlement.paidAmount, 2);

  return {
    id: `je-set-${settlement.id}-${Date.now()}`,
    entryNo: nextEntryNo,
    date: settlement.date,
    type: 'قيد تسوية',
    currencyCode: settlement.currencyCode || 'YER',
    exchangeRate: settlement.exchangeRate || 1,
    reference: `SET-${settlement.settlementNo}`,
    description: `قيد تسوية مستحقات المزارع ${settlement.supplierName} رقم #${settlement.settlementNo}`,
    isPosted: true,
    lifecycleStatus: 'posted',
    sourceType: 'settlement',
    sourceId: settlement.id,
    sourceRefKey: `settlement:${settlement.id}`,
    companyId: settlement.companyId,
    branchId: settlement.branchId,
    centerId: settlement.centerId,
    createdBy: actorUid,
    postedBy: actorUid,
    postedAt: new Date().toISOString(),
    lines: [
      {
        id: `jel-set-${settlement.id}-dr`,
        accountId: supAcc.id,
        accountCode: supAcc.code,
        accountName: supAcc.name,
        partyKind: 'supplier',
        partyId: settlement.supplierId,
        partyName: settlement.supplierName,
        currencyCode: settlement.currencyCode,
        exchangeRate: settlement.exchangeRate,
        debit: amount,
        credit: 0,
        description: `تصفية مستحقات فواتير (${settlement.allocations.map((a) => `#${a.refNo}`).join(', ')})`,
      },
      {
        id: `jel-set-${settlement.id}-cr`,
        accountId: cbAcc.id,
        accountCode: cbAcc.code,
        accountName: cbAcc.name,
        partyKind: 'none',
        currencyCode: settlement.currencyCode,
        exchangeRate: settlement.exchangeRate,
        debit: 0,
        credit: amount,
        description: `صرف من ${cb?.name ?? cbAcc.name}`,
      },
    ],
  };
}

/**
 * Generates a balanced Journal Entry for Inter-Cashbox Transfers.
 */
export function generateCashboxTransferJournalEntry(
  transfer: CashboxTransfer,
  nextEntryNo: number,
  cashboxes: Cashbox[],
  chartAccounts: ChartAccount[],
  actorUid?: string
): JournalEntry {
  const resolveCbAcc = (cbId: string) => {
    const cb = cashboxes.find((c) => c.id === cbId);
    return (
      resolveCashboxChartAccount(cbId, cashboxes, chartAccounts) ?? {
        id: cb?.chartAccountId ?? 'coa-110101',
        code: '110101',
        name: cb?.name ?? 'الصندوق الرئيسي للوكالة',
      }
    );
  };
  const fromAcc = resolveCbAcc(transfer.fromCashboxId);
  const toAcc = resolveCbAcc(transfer.toCashboxId);

  return {
    id: `je-tr-${transfer.id}-${Date.now()}`,
    entryNo: nextEntryNo,
    date: transfer.date,
    type: 'قيد يومية',
    currencyCode: transfer.currencyCode,
    exchangeRate: transfer.exchangeRate,
    reference: `TRF-${transfer.transferNo}`,
    description: `تحويل نقدي من ${transfer.fromCashboxName} إلى ${transfer.toCashboxName}`,
    isPosted: true,
    sourceType: 'cashbox_transfer',
    sourceId: transfer.id,
    sourceRefKey: `transfer:${transfer.id}`,
    companyId: transfer.companyId,
    branchId: transfer.branchId,
    createdBy: actorUid,
    postedBy: actorUid,
    postedAt: new Date().toISOString(),
    lines: [
      {
        id: `jel-tr-${transfer.id}-dr`,
        accountId: toAcc.id,
        accountCode: toAcc.code,
        accountName: toAcc.name,
        partyKind: 'none',
        currencyCode: transfer.currencyCode,
        exchangeRate: transfer.exchangeRate,
        debit: roundMoney(transfer.amount, 2),
        credit: 0,
        description: `استلام تحويل من ${transfer.fromCashboxName}`,
      },
      {
        id: `jel-tr-${transfer.id}-cr`,
        accountId: fromAcc.id,
        accountCode: fromAcc.code,
        accountName: fromAcc.name,
        partyKind: 'none',
        currencyCode: transfer.currencyCode,
        exchangeRate: transfer.exchangeRate,
        debit: 0,
        credit: roundMoney(transfer.amount, 2),
        description: `تحويل صادر إلى ${transfer.toCashboxName}`,
      },
    ],
  };
}

export interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  category: ChartAccount['category'];
  nature: ChartAccount['nature'];
  openingDebit: number;
  openingCredit: number;
  periodDebit: number;
  periodCredit: number;
  closingDebit: number;
  closingCredit: number;
  netBalance: number;
}

export interface FinancialStatementsBundle {
  trialBalance: TrialBalanceRow[];
  totalOpeningDebit: number;
  totalOpeningCredit: number;
  totalPeriodDebit: number;
  totalPeriodCredit: number;
  totalClosingDebit: number;
  totalClosingCredit: number;
  isBalanced: boolean;
  incomeStatement: {
    revenues: TrialBalanceRow[];
    expenses: TrialBalanceRow[];
    totalRevenues: number;
    totalExpenses: number;
    netProfit: number;
  };
  balanceSheet: {
    assets: TrialBalanceRow[];
    liabilities: TrialBalanceRow[];
    equity: TrialBalanceRow[];
    totalAssets: number;
    totalLiabilities: number;
    totalEquityWithProfit: number;
    equationDifference: number;
  };
  cashFlowStatement: CashFlowStatement;
}

/**
 * Computes full Financial Statements (Trial Balance, Income Statement, Balance Sheet, Statement of Cash Flows)
 * combining Chart of Accounts opening balances + operational entities + posted manual/auto journal entries
 * without double counting.
 */
export function computeFinancialStatements(params: {
  accounts: ChartAccount[];
  invoices: ConsignmentInvoice[];
  vouchers: Voucher[];
  suppliers: FarmerSupplier[];
  customers: CreditCustomer[];
  brokers: BrokerEmployee[];
  cashboxes: Cashbox[];
  journalEntries: JournalEntry[];
  transfers?: CashboxTransfer[];
  settlements?: FarmerSettlement[];
  settings?: Partial<SystemSettings>;
  fromDate?: string;
  toDate?: string;
}): FinancialStatementsBundle {
  const {
    accounts,
    invoices,
    vouchers,
    suppliers,
    customers,
    brokers,
    cashboxes,
    journalEntries,
    transfers = [],
    settlements = [],
    settings,
    fromDate,
    toDate,
  } = params;

  const inRange = (d: string) => {
    if (fromDate && d < fromDate) return false;
    if (toDate && d > toDate) return false;
    return true;
  };

  // Track which invoices/vouchers already have persisted posted journal entries to avoid double counting
  const postedSourceKeys = new Set(
    journalEntries
      .filter((j) => !j.isDeleted && j.isPosted && !j.isReversed && j.sourceRefKey)
      .map((j) => j.sourceRefKey!)
  );

  // Build effective leaf movements from posted journal entries + live seed invoices/vouchers not yet journalized
  const periodMovements = new Map<string, { debit: Decimal; credit: Decimal }>();
  const addMove = (accountIdOrCode: string, dr: number | Decimal, cr: number | Decimal) => {
    const acc = accounts.find((a) => a.id === accountIdOrCode || a.code === accountIdOrCode);
    if (!acc) return;
    const prev = periodMovements.get(acc.id) ?? { debit: new Decimal(0), credit: new Decimal(0) };
    prev.debit = roundMoneyDec(addDec(prev.debit, dr), 4);
    prev.credit = roundMoneyDec(addDec(prev.credit, cr), 4);
    periodMovements.set(acc.id, prev);
  };

  const cashAccountIds = new Set<string>();
  for (const cb of cashboxes) {
    const resolved = resolveCashboxChartAccount(cb.id, cashboxes, accounts);
    if (resolved) cashAccountIds.add(resolved.id);
  }
  for (const a of accounts) {
    if (!a.isGroup && a.linkedEntity === 'cashboxes') {
      cashAccountIds.add(a.id);
    }
  }

  let operatingInflows = new Decimal(0);
  let operatingOutflows = new Decimal(0);
  let investingInflows = new Decimal(0);
  let investingOutflows = new Decimal(0);
  let financingInflows = new Decimal(0);
  let financingOutflows = new Decimal(0);

  let cfCustomerCollections = new Decimal(0);
  let cfBrokerCollections = new Decimal(0);
  let cfSupplierPayments = new Decimal(0);
  let cfOperatingExpensesCash = new Decimal(0);
  let cfInventoryPurchasesCash = new Decimal(0);
  let cfEquityFinancingCash = new Decimal(0);

  // 1. Posted manual & persisted journal entries
  for (const je of journalEntries) {
    if (je.isDeleted || !je.isPosted) continue;
    if (!inRange(je.date)) continue;
    const jeRate = dec(je.exchangeRate || 1, 1);
    let hasCashDebit = false;
    let hasCashCredit = false;
    let cashAmountDec = new Decimal(0);
    let nonCashCategory: ChartAccount['category'] | null = null;
    let nonCashSource = je.sourceType;

    for (const line of je.lines) {
      const lRate = dec(line.exchangeRate ?? jeRate, jeRate);
      const drBase = mulDec(line.debit || 0, lRate);
      const crBase = mulDec(line.credit || 0, lRate);
      addMove(line.accountId || line.accountCode, drBase, crBase);

      if (cashAccountIds.has(line.accountId)) {
        if (drBase.gt(0)) {
          hasCashDebit = true;
          cashAmountDec = addDec(cashAmountDec, drBase);
        }
        if (crBase.gt(0)) {
          hasCashCredit = true;
          cashAmountDec = addDec(cashAmountDec, crBase);
        }
      } else {
        const counterAcc = accounts.find((a) => a.id === line.accountId || a.code === line.accountCode);
        if (counterAcc) nonCashCategory = counterAcc.category;
      }
    }

    // Classify cash effect (skip internal cash-to-cash transfers which have net zero change)
    if (hasCashDebit && !hasCashCredit && cashAmountDec.gt(0)) {
      if (nonCashCategory === 'حقوق ملكية') {
        financingInflows = addDec(financingInflows, cashAmountDec);
        cfEquityFinancingCash = addDec(cfEquityFinancingCash, cashAmountDec);
      } else if (nonCashSource === 'inventory') {
        operatingInflows = addDec(operatingInflows, cashAmountDec);
      } else {
        operatingInflows = addDec(operatingInflows, cashAmountDec);
        cfCustomerCollections = addDec(cfCustomerCollections, cashAmountDec);
      }
    } else if (hasCashCredit && !hasCashDebit && cashAmountDec.gt(0)) {
      if (nonCashCategory === 'حقوق ملكية') {
        financingOutflows = addDec(financingOutflows, cashAmountDec);
        cfEquityFinancingCash = subDec(cfEquityFinancingCash, cashAmountDec);
      } else if (nonCashSource === 'inventory') {
        investingOutflows = addDec(investingOutflows, cashAmountDec);
        cfInventoryPurchasesCash = addDec(cfInventoryPurchasesCash, cashAmountDec);
      } else if (nonCashSource === 'settlement' || nonCashSource === 'advance' || nonCashSource === 'invoice') {
        operatingOutflows = addDec(operatingOutflows, cashAmountDec);
        cfSupplierPayments = addDec(cfSupplierPayments, cashAmountDec);
      } else {
        operatingOutflows = addDec(operatingOutflows, cashAmountDec);
        cfOperatingExpensesCash = addDec(cfOperatingExpensesCash, cashAmountDec);
      }
    }
  }

  // 2. Posted Invoices without persisted journalEntry yet (seed compatibility)
  for (const inv of invoices) {
    if (inv.isDeleted || !inv.isPosted || inv.lifecycleStatus === 'reversed' || inv.lifecycleStatus === 'cancelled') continue;
    if (!inRange(inv.date)) continue;
    if (postedSourceKeys.has(`invoice:${inv.id}`)) continue;
    const synthetic = generateInvoiceJournalEntry(inv, inv.entryNo, {
      chartAccounts: accounts,
      cashboxes,
      settings,
    });
    const invRate = dec(inv.exchangeRate || 1, 1);
    for (const line of synthetic.lines) {
      const drBase = mulDec(line.debit, invRate);
      const crBase = mulDec(line.credit, invRate);
      addMove(line.accountId, drBase, crBase);
      if (cashAccountIds.has(line.accountId)) {
        if (drBase.gt(0)) {
          operatingInflows = addDec(operatingInflows, drBase);
        }
        if (crBase.gt(0)) {
          operatingOutflows = addDec(operatingOutflows, crBase);
          cfSupplierPayments = addDec(cfSupplierPayments, crBase);
        }
      }
    }
  }

  const customersAcc = resolveLinkedChartAccount('customers', '1102', accounts);
  const suppliersAcc = resolveLinkedChartAccount('suppliers', '2101', accounts);
  const brokersAcc = resolveLinkedChartAccount('brokers', '1103', accounts);

  // 3. Vouchers without persisted journalEntry yet (seed compatibility)
  for (const v of vouchers) {
    if (v.isDeleted || v.status === 'reversed' || v.status === 'cancelled') continue;
    if (!inRange(v.date)) continue;
    if (postedSourceKeys.has(`voucher:${v.id}`)) continue;
    const amtBase = mulDec(v.amount, v.exchangeRate ?? 1);
    const cbAcc = resolveCashboxChartAccount(v.cashboxId, cashboxes, accounts);
    const cbAccKey = cbAcc?.id ?? '110101';
    const partyAccKey =
      v.partyKind === 'supplier'
        ? (suppliersAcc?.id ?? '2101')
        : v.partyKind === 'broker'
        ? (brokersAcc?.id ?? '1103')
        : (customersAcc?.id ?? '1102');
    if (v.type === 'receipt') {
      addMove(cbAccKey, amtBase, 0);
      addMove(partyAccKey, 0, amtBase);
      operatingInflows = addDec(operatingInflows, amtBase);
      if (v.partyKind === 'broker') {
        cfBrokerCollections = addDec(cfBrokerCollections, amtBase);
      } else {
        cfCustomerCollections = addDec(cfCustomerCollections, amtBase);
      }
    } else {
      addMove(partyAccKey, amtBase, 0);
      addMove(cbAccKey, 0, amtBase);
      operatingOutflows = addDec(operatingOutflows, amtBase);
      if (v.partyKind === 'supplier') {
        cfSupplierPayments = addDec(cfSupplierPayments, amtBase);
      } else {
        cfOperatingExpensesCash = addDec(cfOperatingExpensesCash, amtBase);
      }
    }
  }

  // 4. Posted Transfers without persisted JE
  for (const tr of transfers) {
    if (tr.status !== 'posted' || !inRange(tr.date)) continue;
    if (postedSourceKeys.has(`transfer:${tr.id}`)) continue;
    const toAcc = resolveCashboxChartAccount(tr.toCashboxId, cashboxes, accounts);
    const fromAcc = resolveCashboxChartAccount(tr.fromCashboxId, cashboxes, accounts);
    addMove(toAcc?.id ?? '110101', tr.baseAmount, 0);
    addMove(fromAcc?.id ?? '110101', 0, tr.baseAmount);
  }

  // 5. Posted Settlements without persisted JE & without voucher
  for (const st of settlements) {
    if (st.isDeleted || st.status !== 'posted' || st.voucherId || !inRange(st.date)) continue;
    if (postedSourceKeys.has(`settlement:${st.id}`)) continue;
    const amtBase = mulDec(st.paidAmount, st.exchangeRate || 1);
    const cbAcc = resolveCashboxChartAccount(st.cashboxId, cashboxes, accounts);
    addMove(suppliersAcc?.id ?? '2101', amtBase, 0);
    addMove(cbAcc?.id ?? '110101', 0, amtBase);
    if (st.paymentMethod !== 'offset') {
      operatingOutflows = addDec(operatingOutflows, amtBase);
      cfSupplierPayments = addDec(cfSupplierPayments, amtBase);
    }
  }

  // Leaf accounts only for Trial Balance summation (groups aggregate cleanly)
  const leafAccounts = accounts.filter((a) => !a.isGroup);
  const trialBalance: TrialBalanceRow[] = [];

  for (const acc of leafAccounts) {
    let openingValDec = dec(acc.openingBalance || 0);
    const matchedCashbox = cashboxes.find((c) => c.chartAccountId === acc.id)
      ?? cashboxes.find((_c, idx) => acc.code === `11010${idx + 1}`);
    if (matchedCashbox) {
      openingValDec = dec(matchedCashbox.openingBalance ?? acc.openingBalance);
    }

    const parentAcc = accounts.find((p) => p.id === acc.parentId);
    if (acc.linkedEntity === 'customers' || (parentAcc?.linkedEntity === 'customers' && !parentAcc.isGroup)) {
      openingValDec = addDec(openingValDec, sumDec(customers.map((c) => c.openingBalance || 0)));
    }

    const openingDebitDec = acc.nature === 'مدين' ? Decimal.max(0, openingValDec) : Decimal.max(0, openingValDec.negated());
    const openingCreditDec = acc.nature === 'دائن' ? Decimal.max(0, openingValDec) : Decimal.max(0, openingValDec.negated());

    const mov = periodMovements.get(acc.id) ?? { debit: new Decimal(0), credit: new Decimal(0) };
    const netDrMinusCr = openingDebitDec.minus(openingCreditDec).plus(mov.debit.minus(mov.credit));
    const closingDebit = netDrMinusCr.gte(0) ? roundMoney(netDrMinusCr, 2) : 0;
    const closingCredit = netDrMinusCr.lt(0) ? roundMoney(netDrMinusCr.abs(), 2) : 0;

    const netBalance =
      acc.nature === 'مدين'
        ? roundMoney(netDrMinusCr, 2)
        : roundMoney(netDrMinusCr.negated(), 2);

    trialBalance.push({
      accountId: acc.id,
      code: acc.code,
      name: acc.name,
      category: acc.category,
      nature: acc.nature,
      openingDebit: roundMoney(openingDebitDec, 2),
      openingCredit: roundMoney(openingCreditDec, 2),
      periodDebit: roundMoney(mov.debit, 2),
      periodCredit: roundMoney(mov.credit, 2),
      closingDebit,
      closingCredit,
      netBalance,
    });
  }

  const controlGroups: {
    linkedEntity: ChartAccount['linkedEntity'];
    fallbackCode: string;
    openingSum: Decimal;
  }[] = [
    { linkedEntity: 'customers', fallbackCode: '1102', openingSum: sumDec(customers.map((c) => c.openingBalance)) },
    { linkedEntity: 'brokers', fallbackCode: '1103', openingSum: sumDec(brokers.map((b) => b.openingBalance)) },
    { linkedEntity: 'suppliers', fallbackCode: '2101', openingSum: sumDec(suppliers.map((sup) => sup.openingBalance)) },
  ];

  for (const cg of controlGroups) {
    const acc = resolveLinkedChartAccount(cg.linkedEntity, cg.fallbackCode, accounts);
    if (!acc || !acc.isGroup) continue;
    const mov = periodMovements.get(acc.id) ?? { debit: new Decimal(0), credit: new Decimal(0) };
    const openingDebitDec = acc.nature === 'مدين' ? Decimal.max(0, cg.openingSum) : Decimal.max(0, cg.openingSum.negated());
    const openingCreditDec = acc.nature === 'دائن' ? Decimal.max(0, cg.openingSum) : Decimal.max(0, cg.openingSum.negated());
    const netDrMinusCr = openingDebitDec.minus(openingCreditDec).plus(mov.debit.minus(mov.credit));
    trialBalance.push({
      accountId: acc.id,
      code: acc.code,
      name: acc.name,
      category: acc.category,
      nature: acc.nature,
      openingDebit: roundMoney(openingDebitDec, 2),
      openingCredit: roundMoney(openingCreditDec, 2),
      periodDebit: roundMoney(mov.debit, 2),
      periodCredit: roundMoney(mov.credit, 2),
      closingDebit: netDrMinusCr.gte(0) ? roundMoney(netDrMinusCr, 2) : 0,
      closingCredit: netDrMinusCr.lt(0) ? roundMoney(netDrMinusCr.abs(), 2) : 0,
      netBalance: acc.nature === 'مدين' ? roundMoney(netDrMinusCr, 2) : roundMoney(netDrMinusCr.negated(), 2),
    });
  }

  trialBalance.sort((a, b) => a.code.localeCompare(b.code));

  const totalOpeningDebit = roundMoney(sumDec(trialBalance.map((r) => r.openingDebit)), 2);
  const totalOpeningCredit = roundMoney(sumDec(trialBalance.map((r) => r.openingCredit)), 2);
  const totalPeriodDebit = roundMoney(sumDec(trialBalance.map((r) => r.periodDebit)), 2);
  const totalPeriodCredit = roundMoney(sumDec(trialBalance.map((r) => r.periodCredit)), 2);
  const totalClosingDebit = roundMoney(sumDec(trialBalance.map((r) => r.closingDebit)), 2);
  const totalClosingCredit = roundMoney(sumDec(trialBalance.map((r) => r.closingCredit)), 2);

  const revenues = trialBalance.filter((r) => r.category === 'إيرادات');
  const expenses = trialBalance.filter((r) => r.category === 'مصروفات');
  const totalRevenues = roundMoney(sumDec(revenues.map((r) => r.netBalance)), 2);
  const totalExpenses = roundMoney(sumDec(expenses.map((r) => r.netBalance)), 2);
  const netProfit = roundMoney(subDec(totalRevenues, totalExpenses), 2);

  const assets = trialBalance.filter((r) => r.category === 'أصول');
  const liabilities = trialBalance.filter((r) => r.category === 'التزامات');
  const equity = trialBalance.filter((r) => r.category === 'حقوق ملكية');
  const totalAssets = roundMoney(sumDec(assets.map((r) => r.netBalance)), 2);
  const totalLiabilities = roundMoney(sumDec(liabilities.map((r) => r.netBalance)), 2);
  const totalEquity = roundMoney(sumDec(equity.map((r) => r.netBalance)), 2);
  const totalEquityWithProfit = roundMoney(addDec(totalEquity, netProfit), 2);

  // Statement of Cash Flows Reconciliation
  const cashRows = trialBalance.filter((r) => cashAccountIds.has(r.accountId));
  const openingCashDec = sumDec(cashRows.map((r) => subDec(r.openingDebit, r.openingCredit)));
  const endingCashDec = sumDec(cashRows.map((r) => subDec(r.closingDebit, r.closingCredit)));

  const netOperatingDec = roundMoneyDec(subDec(operatingInflows, operatingOutflows), 2);
  const netInvestingDec = roundMoneyDec(subDec(investingInflows, investingOutflows), 2);
  const netFinancingDec = roundMoneyDec(subDec(financingInflows, financingOutflows), 2);
  const netCashChangeDec = roundMoneyDec(addDec(addDec(netOperatingDec, netInvestingDec), netFinancingDec), 2);
  const computedClosingCashDec = roundMoneyDec(addDec(openingCashDec, netCashChangeDec), 2);
  const reconciliationDiff = roundMoney(subDec(endingCashDec, computedClosingCashDec), 2);

  const cfLines: CashFlowLineItem[] = [
    { label: 'تحصيلات نقدية من العملاء ومبيعات السوق', amount: roundMoney(cfCustomerCollections, 2), category: 'operating' },
    { label: 'توريدات نقدية مستلمة من الدلالين', amount: roundMoney(cfBrokerCollections, 2), category: 'operating' },
    { label: 'مدفوعات وتسويات مستحقات المزارعين والسلف', amount: roundMoney(cfSupplierPayments.negated(), 2), category: 'operating' },
    { label: 'مصاريف تشغيلية ونثرية مدفوعة نقداً', amount: roundMoney(cfOperatingExpensesCash.negated(), 2), category: 'operating' },
    { label: 'مشتريات مخزون مملوك وأصول تشغيلية', amount: roundMoney(cfInventoryPurchasesCash.negated(), 2), category: 'investing' },
    { label: 'تدفقات تمويلية ورأسمالية صافية', amount: roundMoney(cfEquityFinancingCash, 2), category: 'financing' },
  ];

  const cashFlowStatement: CashFlowStatement = {
    openingCashBalance: roundMoney(openingCashDec, 2),
    operatingInflows: roundMoney(operatingInflows, 2),
    operatingOutflows: roundMoney(operatingOutflows, 2),
    netCashFromOperating: netOperatingDec.toNumber(),
    investingInflows: roundMoney(investingInflows, 2),
    investingOutflows: roundMoney(investingOutflows, 2),
    netCashFromInvesting: netInvestingDec.toNumber(),
    financingInflows: roundMoney(financingInflows, 2),
    financingOutflows: roundMoney(financingOutflows, 2),
    netCashFromFinancing: netFinancingDec.toNumber(),
    netCashChange: netCashChangeDec.toNumber(),
    endingCashBalance: roundMoney(endingCashDec, 2),
    computedClosingCash: computedClosingCashDec.toNumber(),
    reconciliationDiff,
    lines: cfLines,
  };

  return {
    trialBalance,
    totalOpeningDebit,
    totalOpeningCredit,
    totalPeriodDebit,
    totalPeriodCredit,
    totalClosingDebit,
    totalClosingCredit,
    isBalanced: subDec(totalPeriodDebit, totalPeriodCredit).abs().lte(new Decimal('0.01')),
    incomeStatement: {
      revenues,
      expenses,
      totalRevenues,
      totalExpenses,
      netProfit,
    },
    balanceSheet: {
      assets,
      liabilities,
      equity,
      totalAssets,
      totalLiabilities,
      totalEquityWithProfit,
      equationDifference: roundMoney(subDec(totalAssets, addDec(totalLiabilities, totalEquityWithProfit)), 2),
    },
    cashFlowStatement,
  };
}
