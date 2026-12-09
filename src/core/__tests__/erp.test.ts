import { describe, expect, it } from 'vitest';
import {
  INITIAL_BROKERS,
  INITIAL_CASHBOXES,
  INITIAL_CHART_OF_ACCOUNTS,
  INITIAL_CUSTOMERS,
  INITIAL_INVOICES,
  INITIAL_JOURNAL_ENTRIES,
  INITIAL_SUPPLIERS,
  INITIAL_VOUCHERS,
} from '../../data/seedData';
import { INITIAL_ACCOUNTING_PERIODS, INITIAL_FISCAL_YEARS } from '../../data/erpSeeds';
import {
  assertPeriodOpen,
  calculateBrokerSummary,
  calculateCashboxBalances,
  calculateCustomerBalance,
  calculateInvoiceTotals,
  calculateSupplierBalance,
  computeFinancialStatements,
  generateCashboxTransferJournalEntry,
  generateInvoiceJournalEntry,
  generateReversalJournalEntry,
  generateSettlementJournalEntry,
  roundMoney,
} from '../accountingEngine';
import { checkSeparationOfDuties, DEFAULT_ROLES, hasPermission } from '../rbac';
import { ConsignmentInvoice, ErpUserProfile, FarmerSettlement } from '../../types/accounting';

describe('FARMER TRUST ERP — Accounting & Formula Engine', () => {
  it('1. Preserves exact Invoice #22785 consignment totals & multi-currency line precision', () => {
    const inv22785 = INITIAL_INVOICES.find((i) => i.refNo === 22785)!;
    expect(inv22785).toBeDefined();

    const totals = calculateInvoiceTotals(inv22785);
    expect(totals.totalQty).toBe(246);
    expect(totals.grossTotal).toBe(963900);
    expect(totals.suggestedCommission).toBe(48195);
    expect(totals.netPayable).toBe(totals.grossTotal - totals.appliedCommission - totals.totalExpenses - inv22785.discounts);

    // Multi-currency line conversion (SAR line * 140 inside YER invoice)
    const fxInvoice: ConsignmentInvoice = {
      ...inv22785,
      id: 'inv-fx-test',
      currencyCode: 'YER',
      exchangeRate: 1,
      cashSales: [
        {
          id: 'c-fx',
          item: 'بطاط',
          repName: 'محمد عباد',
          qty: 10,
          price: 100,
          currencyCode: 'SAR',
          exchangeRate: 140,
          date: '2026-06-28',
        },
      ],
      creditSales: [],
      expenses: { bags: 0, labor: 0, gate: 0, cashAdvance: 0, guard: 0 },
      discounts: 0,
      paid: 0,
      applyCommission: false,
    };
    const fxTotals = calculateInvoiceTotals(fxInvoice);
    expect(fxTotals.cashAmount).toBe(140000);
    expect(fxTotals.grossTotal).toBe(140000);
    expect(roundMoney(0.1 + 0.2, 2)).toBe(0.3);
  });

  it('2. Unified Customer, Supplier, Broker & Cashbox balance engines handle line exchange rates and exclude reversed/deleted docs', () => {
    const cus = INITIAL_CUSTOMERS[0];
    const invBase: ConsignmentInvoice = {
      id: 'inv-cus-fx',
      refNo: 99001,
      entryNo: 99001,
      date: '2026-06-28',
      center: 'الوكالة',
      saleType: 'اجل',
      accountNo: '122695',
      externalRef: '1',
      supplierId: INITIAL_SUPPLIERS[0].id,
      supplierName: INITIAL_SUPPLIERS[0].name,
      repName: 'محمد عباد',
      defaultItem: 'بطاط',
      unit: 'سلة',
      isPending: false,
      isPosted: true,
      lockItem: true,
      commissionRate: 5,
      applyCommission: true,
      manualCommission: null,
      expenses: { bags: 0, labor: 0, gate: 0, cashAdvance: 0, guard: 0 },
      discounts: 0,
      paid: 0,
      driver: '',
      notes: '',
      cashboxId: 'cb-1',
      currencyCode: 'YER',
      exchangeRate: 1,
      cashSales: [],
      creditSales: [
        {
          id: 'cr-fx-1',
          item: 'بطاط',
          customerId: cus.id,
          customerName: cus.name,
          qty: 5,
          price: 20,
          fees: 2,
          currencyCode: 'SAR',
          exchangeRate: 140,
          date: '2026-06-28',
        },
      ],
    };

    const reversedInv: ConsignmentInvoice = {
      ...invBase,
      id: 'inv-cus-rev',
      lifecycleStatus: 'reversed',
    };

    const res = calculateCustomerBalance(cus, [invBase, reversedInv], []);
    // (5*20 + 2) * 140 = 102 * 140 = 14280
    expect(res.creditSales).toBe(14280);
    expect(res.balance).toBe(cus.openingBalance + 14280);

    const supRes = calculateSupplierBalance(INITIAL_SUPPLIERS[0], INITIAL_INVOICES, INITIAL_VOUCHERS);
    expect(supRes.totalGross).toBeGreaterThan(0);

    const brkRes = calculateBrokerSummary(INITIAL_BROKERS[0], INITIAL_INVOICES, INITIAL_VOUCHERS);
    expect(typeof brkRes.balance).toBe('number');

    const cbMap = calculateCashboxBalances(INITIAL_CASHBOXES, INITIAL_VOUCHERS);
    expect(cbMap.get('cb-1')?.balance).toBeDefined();
  });

  it('3. Double-Entry Journal generation, Reversal mirroring, Settlement JE, and Transfer JE stay mathematically balanced', () => {
    const inv22782 = INITIAL_INVOICES[0];
    const je = generateInvoiceJournalEntry(inv22782, 501, {
      chartAccounts: INITIAL_CHART_OF_ACCOUNTS,
      actorUid: 'u-1',
    });

    const totalDr = roundMoney(je.lines.reduce((s, l) => s + l.debit, 0), 2);
    const totalCr = roundMoney(je.lines.reduce((s, l) => s + l.credit, 0), 2);
    expect(totalDr).toBeGreaterThan(0);
    expect(totalDr).toBe(totalCr);

    // Reversal flips debit & credit strictly
    const revJe = generateReversalJournalEntry(je, 502, 'تصحيح بيانات المورد', 'u-2', '2026-06-29');
    expect(revJe.type).toBe('قيد عكسي');
    expect(revJe.reversalOfEntryId).toBe(je.id);
    const revDr = roundMoney(revJe.lines.reduce((s, l) => s + l.debit, 0), 2);
    const revCr = roundMoney(revJe.lines.reduce((s, l) => s + l.credit, 0), 2);
    expect(revDr).toBe(totalCr);
    expect(revCr).toBe(totalDr);

    // Settlement JE
    const settlement: FarmerSettlement = {
      id: 'set-t1',
      settlementNo: 701,
      date: '2026-06-28',
      supplierId: INITIAL_SUPPLIERS[0].id,
      supplierName: INITIAL_SUPPLIERS[0].name,
      cashboxId: 'cb-1',
      paymentMethod: 'cash',
      currencyCode: 'YER',
      exchangeRate: 1,
      totalAllocated: 150000,
      paidAmount: 150000,
      notes: 'تسوية اختبار',
      status: 'posted',
      allocations: [
        {
          invoiceId: inv22782.id,
          refNo: inv22782.refNo,
          date: inv22782.date,
          invoiceNet: 200000,
          previouslySettled: 0,
          remainingBefore: 200000,
          allocateAmount: 150000,
        },
      ],
      createdBy: 'u-1',
    };
    const setJe = generateSettlementJournalEntry(
      settlement,
      503,
      INITIAL_CASHBOXES,
      INITIAL_CHART_OF_ACCOUNTS,
      'u-2'
    );
    expect(setJe.lines[0].debit).toBe(150000);
    expect(setJe.lines[1].credit).toBe(150000);

    // Transfer JE
    const trJe = generateCashboxTransferJournalEntry(
      {
        id: 'tr-1',
        transferNo: 901,
        date: '2026-06-28',
        fromCashboxId: 'cb-1',
        fromCashboxName: 'الصندوق',
        toCashboxId: 'cb-2',
        toCashboxName: 'الصندوق الرئيسي للوكالة',
        amount: 50000,
        currencyCode: 'YER',
        exchangeRate: 1,
        baseAmount: 50000,
        notes: 'تغذية',
        status: 'posted',
        createdBy: 'u-1',
      },
      504,
      INITIAL_CASHBOXES,
      INITIAL_CHART_OF_ACCOUNTS,
      'u-1'
    );
    expect(trJe.lines[0].debit).toBe(50000);
    expect(trJe.lines[1].credit).toBe(50000);
  });

  it('4. Financial Statements Center produces balanced Trial Balance & Income Statement', () => {
    const bundle = computeFinancialStatements({
      accounts: INITIAL_CHART_OF_ACCOUNTS,
      invoices: INITIAL_INVOICES,
      vouchers: INITIAL_VOUCHERS,
      suppliers: INITIAL_SUPPLIERS,
      customers: INITIAL_CUSTOMERS,
      brokers: INITIAL_BROKERS,
      cashboxes: INITIAL_CASHBOXES,
      journalEntries: INITIAL_JOURNAL_ENTRIES,
    });

    expect(bundle.isBalanced).toBe(true);
    expect(Math.abs(bundle.totalPeriodDebit - bundle.totalPeriodCredit)).toBeLessThan(0.05);
    expect(bundle.incomeStatement.totalRevenues).toBeGreaterThanOrEqual(0);
    expect(bundle.trialBalance.length).toBeGreaterThan(5);
  });

  it('5. Enforces RBAC role matrix, Separation of Duties (SoD), and Closed Accounting Period Locks', () => {
    const salesUser: ErpUserProfile = {
      uid: 'u-sales',
      code: 'USR-S1',
      displayName: 'مدخل مبيعات',
      email: 'sales@test.local',
      phone: '',
      roleCode: 'sales_entry',
      companyId: 'comp-main',
      branchId: 'br-main',
      centerId: 'ctr-1',
      isActive: true,
    };
    const auditorUser: ErpUserProfile = {
      ...salesUser,
      uid: 'u-audit',
      roleCode: 'auditor',
    };
    const superAdmin: ErpUserProfile = {
      ...salesUser,
      uid: 'u-admin',
      roleCode: 'super_admin',
    };

    expect(hasPermission(salesUser, DEFAULT_ROLES, 'invoice.create')).toBe(true);
    expect(hasPermission(salesUser, DEFAULT_ROLES, 'invoice.post')).toBe(false);
    expect(hasPermission(auditorUser, DEFAULT_ROLES, 'reports.financial_statements')).toBe(true);
    expect(hasPermission(auditorUser, DEFAULT_ROLES, 'voucher.create')).toBe(false);
    expect(hasPermission(superAdmin, DEFAULT_ROLES, 'hard_delete')).toBe(true);

    // SoD check blocks same creator posting when enforceMakerChecker is true (non-super-admin)
    const managerUser: ErpUserProfile = { ...salesUser, uid: 'u-mgr', roleCode: 'agency_manager' };
    const sodSame = checkSeparationOfDuties('ترحيل الفاتورة', 'u-mgr', managerUser, {
      enforceMakerChecker: true,
    });
    expect(sodSame.allowed).toBe(false);

    const sodOther = checkSeparationOfDuties('ترحيل الفاتورة', 'u-sales', managerUser, {
      enforceMakerChecker: true,
    });
    expect(sodOther.allowed).toBe(true);

    // Closed accounting period blocks May 2026, allows June 2026
    const closedMay = assertPeriodOpen(
      '2026-05-15',
      INITIAL_ACCOUNTING_PERIODS,
      INITIAL_FISCAL_YEARS,
      false
    );
    expect(closedMay.ok).toBe(false);

    const openJune = assertPeriodOpen(
      '2026-06-28',
      INITIAL_ACCOUNTING_PERIODS,
      INITIAL_FISCAL_YEARS,
      false
    );
    expect(openJune.ok).toBe(true);
  });
});
