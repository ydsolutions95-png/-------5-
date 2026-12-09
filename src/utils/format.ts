export {
  roundMoney,
  applyCommissionRounding,
  groupSalesByItemAndPrice,
  calculateInvoiceTotals,
  calculateBrokerSummary,
  calculateCustomerBalance,
  calculateSupplierBalance,
  calculateCashboxBalances,
  assertPeriodOpen,
  generateInvoiceJournalEntry,
  generateReversalJournalEntry,
  generateSettlementJournalEntry,
  generateCashboxTransferJournalEntry,
  computeFinancialStatements,
} from '../core/accountingEngine';
export type {
  BrokerAccountingSummary,
  TrialBalanceRow,
  FinancialStatementsBundle,
} from '../core/accountingEngine';

export function formatNum(n: number | undefined | null): string {
  const val = Number(n ?? 0);
  if (Number.isNaN(val)) return '0';
  return val.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function formatDateSlash(isoDate: string): string {
  if (!isoDate) return '';
  return isoDate.replaceAll('-', '/');
}
