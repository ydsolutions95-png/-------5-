import { describe, expect, it } from 'vitest';
import {
  calculateCustomerBalance,
  calculateInvoiceTotals,
  computeLineFeeAmount,
  syncLinkedCustomerForSupplier,
} from '../accountingEngine';
import { INITIAL_INVOICES } from '../../data/seedData';
import { INITIAL_SYSTEM_SETTINGS } from '../../data/erpSeeds';
import { ConsignmentInvoice, CreditCustomer, FarmerSupplier } from '../../types/accounting';

describe('Sales Fees, Supplier-Customers & Invoice Deductions', () => {
  it('1. Enforces system fee toggle, item & customer subjectToFees, and custom vs default fee amount', () => {
    expect(INITIAL_SYSTEM_SETTINGS.useFeesInSalesInvoice).toBe(true);
    expect(INITIAL_SYSTEM_SETTINGS.defaultFeeAmount).toBe(100);
    expect(INITIAL_SYSTEM_SETTINGS.showDateColumnInSalesGrid).toBe(true);

    // Hidden / disabled in system settings -> 0
    expect(
      computeLineFeeAmount({
        useFeesInSalesInvoice: false,
        rowKind: 'اجل',
        qty: 5,
        itemSubjectToFees: true,
        customerSubjectToFees: true,
        customerFeeAmount: 250,
        defaultFeeAmount: 100,
      })
    ).toBe(0);

    // Cash line -> 0
    expect(
      computeLineFeeAmount({
        useFeesInSalesInvoice: true,
        rowKind: 'نقد',
        qty: 5,
        itemSubjectToFees: true,
        customerSubjectToFees: true,
        customerFeeAmount: 250,
        defaultFeeAmount: 100,
      })
    ).toBe(0);

    // Item not subjectToFees -> 0
    expect(
      computeLineFeeAmount({
        useFeesInSalesInvoice: true,
        rowKind: 'اجل',
        qty: 5,
        itemSubjectToFees: false,
        customerSubjectToFees: true,
        customerFeeAmount: 250,
        defaultFeeAmount: 100,
      })
    ).toBe(0);

    // Customer not subjectToFees -> 0
    expect(
      computeLineFeeAmount({
        useFeesInSalesInvoice: true,
        rowKind: 'اجل',
        qty: 5,
        itemSubjectToFees: true,
        customerSubjectToFees: false,
        customerFeeAmount: 250,
        defaultFeeAmount: 100,
      })
    ).toBe(0);

    // Both eligible, no custom customer fee -> falls back to default 100
    expect(
      computeLineFeeAmount({
        useFeesInSalesInvoice: true,
        rowKind: 'اجل',
        qty: 5,
        itemSubjectToFees: true,
        customerSubjectToFees: true,
        customerFeeAmount: null,
        defaultFeeAmount: 100,
        feeCalculationMode: 'per_line',
      })
    ).toBe(100);

    // Both eligible, custom customer fee filled -> uses custom fee (250) directly in grid line
    expect(
      computeLineFeeAmount({
        useFeesInSalesInvoice: true,
        rowKind: 'اجل',
        qty: 5,
        itemSubjectToFees: true,
        customerSubjectToFees: true,
        customerFeeAmount: 250,
        defaultFeeAmount: 100,
        feeCalculationMode: 'per_line',
      })
    ).toBe(250);

    // Per-unit mode multiplies qty * fee rate
    expect(
      computeLineFeeAmount({
        useFeesInSalesInvoice: true,
        rowKind: 'اجل',
        qty: 5,
        itemSubjectToFees: true,
        customerSubjectToFees: true,
        customerFeeAmount: 150,
        defaultFeeAmount: 100,
        feeCalculationMode: 'per_unit',
      })
    ).toBe(750);
  });

  it('2. Computes totalDeductions as (appliedCommission + bags + labor + gate + cashAdvance + guard) without double-subtracting netPayable', () => {
    const base = INITIAL_INVOICES[0];
    const testInv: ConsignmentInvoice = {
      ...base,
      commissionRate: 5,
      applyCommission: true,
      manualCommission: 5000,
      expenses: {
        bags: 1000,
        labor: 2000,
        gate: 500,
        cashAdvance: 3000,
        guard: 400,
      },
      discounts: 0,
    };

    const totals = calculateInvoiceTotals(testInv);
    expect(totals.totalExpenses).toBe(6900);
    expect(totals.totalDeductions).toBe(5000 + 6900);
    expect(totals.netPayable).toBe(totals.grossTotal - 5000 - 6900);
  });

  it('3. Synchronizes supplier-as-customer (مورد عميل) into CreditCustomer list and posts fees to customer balance', () => {
    const sup: FarmerSupplier = {
      id: 'sup-dual-1',
      code: '122888',
      externalRef: '999001',
      name: 'مزارع وتاجر التجربة',
      phone: '777000111',
      region: 'ذمار',
      openingBalance: 90000,
      isCustomer: true,
      subjectToFees: true,
      feeAmount: 300,
    };

    const customersAfterAdd = syncLinkedCustomerForSupplier(sup, []);
    expect(customersAfterAdd).toHaveLength(1);
    const linked = customersAfterAdd[0];
    expect(linked.linkedSupplierId).toBe('sup-dual-1');
    expect(linked.name).toBe('مزارع وتاجر التجربة');
    expect(linked.openingBalance).toBe(0); // Supplier payable openingBalance does not leak into customer receivable
    expect(linked.subjectToFees).toBe(true);
    expect(linked.feeAmount).toBe(300);
    expect(linked.isDeleted).toBe(false);

    // Posts fees onto linked customer balance
    const inv: ConsignmentInvoice = {
      ...INITIAL_INVOICES[0],
      id: 'inv-dual',
      discounts: 0,
      cashSales: [],
      creditSales: [
        {
          id: 'cr-dual',
          item: 'بطاط',
          customerId: linked.id,
          customerName: linked.name,
          qty: 10,
          price: 1000,
          fees: 300,
          date: '2026-06-28',
        },
      ],
    };
    const cusBal = calculateCustomerBalance(linked as CreditCustomer, [inv], []);
    expect(cusBal.creditSales).toBe(10300);
    expect(cusBal.balance).toBe(10300);

    // Unchecking isCustomer hides/soft-deletes linked customer
    const customersAfterDisable = syncLinkedCustomerForSupplier({ ...sup, isCustomer: false }, customersAfterAdd);
    expect(customersAfterDisable[0].isDeleted).toBe(true);

    // Re-checking isCustomer restores linked customer
    const customersAfterReenable = syncLinkedCustomerForSupplier({ ...sup, isCustomer: true }, customersAfterDisable);
    expect(customersAfterReenable[0].isDeleted).toBe(false);
  });
});
