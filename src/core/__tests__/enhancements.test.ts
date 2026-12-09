import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createIsolatedTestPrismaClient } from '../../db/prisma';
import { createServerApp } from '../../server/app';
import { signServerToken } from '../../server/authMiddleware';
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
import { DEFAULT_INVOICE_EXPENSE_CONFIGS, INITIAL_SYSTEM_SETTINGS } from '../../data/erpSeeds';
import {
  calculateBrokerSummary,
  calculateCashboxBalances,
  calculateConfiguredExpenseAmount,
  computeFinancialStatements,
  generateInvoiceJournalEntry,
  getEffectiveCashboxes,
  roundMoney,
} from '../accountingEngine';
import {
  brokerUpsertSchema,
  customerUpsertSchema,
  e164PhoneRegex,
  isValidInternationalPhone,
  normalizeInternationalPhone,
  supplierUpsertSchema,
} from '../validationSchemas';
import {
  parseBrokersFromRows,
  parseCustomersFromRows,
  parseProduceItemsFromRows,
  parseSuppliersFromRows,
  sanitizeSpreadsheetCell,
} from '../../utils/excelUtils';
import { ConsignmentInvoice, InvoiceExpenseConfig } from '../../types/accounting';

describe('ERP Enhancements (#8-#20, #22-#23) — Unit & PostgreSQL Integration Suite', () => {
  it('1. (#10) Computes invoice expense amounts across manual, percent_of_invoice, per_unit, and tiered modes', () => {
    const manualCfg: InvoiceExpenseConfig = {
      key: 'bags',
      defaultLabel: 'اكياس',
      name: 'أكياس تغليف',
      calcMode: 'manual',
      value: 0,
      tierBasis: 'qty',
      tiers: [],
    };
    expect(calculateConfiguredExpenseAmount(manualCfg, 100000, 50, 450)).toBe(450);

    const pctCfg: InvoiceExpenseConfig = {
      key: 'labor',
      defaultLabel: 'عمال',
      name: 'أجور عمال',
      calcMode: 'percent_of_invoice',
      value: 1.5,
      tierBasis: 'grossTotal',
      tiers: [],
    };
    expect(calculateConfiguredExpenseAmount(pctCfg, 200000, 50, 0)).toBe(3000);

    const perUnitCfg: InvoiceExpenseConfig = {
      key: 'gate',
      defaultLabel: 'بوابة',
      name: 'رسوم بوابة',
      calcMode: 'per_unit',
      value: 25,
      tierBasis: 'qty',
      tiers: [],
    };
    expect(calculateConfiguredExpenseAmount(perUnitCfg, 200000, 80, 0)).toBe(2000);

    const tieredCfg: InvoiceExpenseConfig = {
      key: 'guard',
      defaultLabel: 'حراسة',
      name: 'حراسة متدرجة',
      calcMode: 'tiered',
      value: 0,
      tierBasis: 'qty',
      tiers: [
        { id: 't1', minVal: 1, maxVal: 50, amount: 500 },
        { id: 't2', minVal: 51, maxVal: 150, amount: 1200 },
        { id: 't3', minVal: 151, maxVal: null, amount: 2500 },
      ],
    };
    expect(calculateConfiguredExpenseAmount(tieredCfg, 200000, 30, 0)).toBe(500);
    expect(calculateConfiguredExpenseAmount(tieredCfg, 200000, 120, 0)).toBe(1200);
    expect(calculateConfiguredExpenseAmount(tieredCfg, 200000, 300, 0)).toBe(2500);
  });

  it('2. (#8, #11, #16) Handles combined vs itemized withdrawals, collector virtual cashboxes, and invoice paid to selected cashbox account', () => {
    const baseInv: ConsignmentInvoice = {
      ...INITIAL_INVOICES[0],
      id: 'inv-enh-1',
      refNo: 98001,
      entryNo: 98001,
      repName: INITIAL_BROKERS[0].name,
      cashSales: INITIAL_INVOICES[0].cashSales.map((c) => ({ ...c, repName: INITIAL_BROKERS[0].name })),
      cashboxId: 'cb-2', // الصندوق الرئيسي للوكالة (coa-110102)
      paid: 25000,
      expenses: { bags: 1000, labor: 2000, gate: 500, cashAdvance: 0, guard: 500 },
      discounts: 4000,
    };

    const customConfigs = DEFAULT_INVOICE_EXPENSE_CONFIGS.map((c) =>
      c.key === 'bags' ? { ...c, name: 'صناديق وكراتين' } : c
    );

    // Combined withdrawals (#8 = true)
    const jeCombined = generateInvoiceJournalEntry(baseInv, 901, {
      chartAccounts: INITIAL_CHART_OF_ACCOUNTS,
      cashboxes: INITIAL_CASHBOXES,
      settings: {
        ...INITIAL_SYSTEM_SETTINGS,
        postInvoiceWithdrawalsAsTotal: true,
        invoiceExpenseConfigs: customConfigs,
      },
    });
    const combinedExpLine = jeCombined.lines.find((l) => l.id === `jel-${baseInv.id}-withdrawals-total`);
    expect(combinedExpLine).toBeDefined();
    expect(combinedExpLine!.credit).toBe(4000);
    expect(combinedExpLine!.accountCode).toBe('1103');
    expect(combinedExpLine!.description).toContain('صناديق وكراتين');

    // Itemized withdrawals (#8 = false)
    const jeItemized = generateInvoiceJournalEntry(baseInv, 902, {
      chartAccounts: INITIAL_CHART_OF_ACCOUNTS,
      cashboxes: INITIAL_CASHBOXES,
      settings: {
        ...INITIAL_SYSTEM_SETTINGS,
        postInvoiceWithdrawalsAsTotal: false,
        invoiceExpenseConfigs: customConfigs,
      },
    });
    expect(jeItemized.lines.filter((l) => l.id.includes('-exp-'))).toHaveLength(4);
    expect(jeItemized.lines.find((l) => l.id === `jel-${baseInv.id}-exp-bags`)?.description).toContain('صناديق وكراتين');

    // Paid (#16) credits cb-2's chartAccountId (110102), NOT broker 1103
    const paidCrLine = jeCombined.lines.find((l) => l.id === `jel-${baseInv.id}-paid-cr`);
    expect(paidCrLine).toBeDefined();
    expect(paidCrLine!.accountCode).toBe('110102');
    expect(paidCrLine!.credit).toBe(25000);
    expect(paidCrLine!.partyKind).toBe('none');

    // Verify Double-Entry Balance
    const drSum = roundMoney(jeCombined.lines.reduce((s, l) => s + l.debit, 0), 2);
    const crSum = roundMoney(jeCombined.lines.reduce((s, l) => s + l.credit, 0), 2);
    expect(drSum).toBe(crSum);

    // Cashbox balance deducts invoice.paid from cb-2 (#16)
    const cbBalancesNoInv = calculateCashboxBalances(INITIAL_CASHBOXES, INITIAL_VOUCHERS);
    const cbBalancesWithInv = calculateCashboxBalances(
      INITIAL_CASHBOXES,
      INITIAL_VOUCHERS,
      [],
      [],
      [],
      [baseInv]
    );
    expect(
      roundMoney((cbBalancesNoInv.get('cb-2')?.balance ?? 0) - (cbBalancesWithInv.get('cb-2')?.balance ?? 0), 2)
    ).toBe(25000);

    // Broker summary does NOT deduct invoice.paid when paid from cashbox cb-2 (#16)
    const brkSummary = calculateBrokerSummary(INITIAL_BROKERS[0], [baseInv], []);
    expect(brkSummary.withdrawalsCredit).toBe(4000);
    expect(brkSummary.discountsCredit).toBe(4000);

    // Collector virtual cashboxes (#11)
    const hidden = getEffectiveCashboxes(INITIAL_CASHBOXES, INITIAL_BROKERS, false, INITIAL_CHART_OF_ACCOUNTS);
    expect(hidden).toHaveLength(INITIAL_CASHBOXES.length);
    const shown = getEffectiveCashboxes(INITIAL_CASHBOXES, INITIAL_BROKERS, true, INITIAL_CHART_OF_ACCOUNTS);
    expect(shown.length).toBe(INITIAL_CASHBOXES.length + INITIAL_BROKERS.length);
    const collectorCb = shown.find((c) => c.id.startsWith('collector:'));
    expect(collectorCb?.chartAccountId).toBe('coa-1103');

    // Financial statements remain balanced with invoice.paid credited to cashbox
    const bundle = computeFinancialStatements({
      accounts: INITIAL_CHART_OF_ACCOUNTS,
      invoices: [...INITIAL_INVOICES, baseInv],
      vouchers: INITIAL_VOUCHERS,
      suppliers: INITIAL_SUPPLIERS,
      customers: INITIAL_CUSTOMERS,
      brokers: INITIAL_BROKERS,
      cashboxes: INITIAL_CASHBOXES,
      journalEntries: INITIAL_JOURNAL_ENTRIES,
      settings: INITIAL_SYSTEM_SETTINGS,
    });
    expect(bundle.isBalanced).toBe(true);
  });

  it('3. (#13, #14, #19, #20) Enforces international E.164 phones when SMS/WhatsApp enabled & sanitizes Excel formula injection', () => {
    expect(e164PhoneRegex.test('+967771234567')).toBe(true);
    expect(isValidInternationalPhone('+967 771-234-567')).toBe(true);
    expect(normalizeInternationalPhone('+967 771-234-567')).toBe('+967771234567');
    expect(isValidInternationalPhone('771234567')).toBe(false);

    // Formula injection sanitization
    expect(sanitizeSpreadsheetCell('=CMD|calc')).toBe("'=CMD|calc");
    expect(sanitizeSpreadsheetCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(sanitizeSpreadsheetCell('+967771234567')).toBe("'+967771234567");
    expect(sanitizeSpreadsheetCell('مزارع الخير')).toBe('مزارع الخير');

    // Zod validation rejects missing/local phone when SMS/WhatsApp enabled
    expect(
      supplierUpsertSchema.safeParse({
        id: 's-1',
        code: 'SUP-1',
        name: 'مزارع اختبار',
        phone: '777111222',
        openingBalance: 0,
        enableSms: true,
        enableWhatsApp: false,
      }).success
    ).toBe(false);

    expect(
      supplierUpsertSchema.safeParse({
        id: 's-1',
        code: 'SUP-1',
        name: 'مزارع اختبار',
        phone: '+967777111222',
        openingBalance: 0,
        enableSms: true,
        enableWhatsApp: true,
        commissionRate: 6.5,
      }).success
    ).toBe(true);

    expect(
      customerUpsertSchema.safeParse({
        id: 'c-1',
        code: 'CUS-1',
        name: 'عميل اختبار',
        phone: '',
        openingBalance: 0,
        enableWhatsApp: true,
      }).success
    ).toBe(false);

    expect(
      brokerUpsertSchema.safeParse({
        id: 'b-1',
        code: 'EMP-1',
        name: 'دلال اختبار',
        role: 'دلال / مندوب',
        phone: '+967771234569',
        commissionShare: 20,
        openingBalance: 0,
        enableSms: true,
      }).success
    ).toBe(true);

    // Excel row parsers
    const supParsed = parseSuppliersFromRows(
      [
        {
          الكود: 'SUP-EX-1',
          الاسم: 'مورد مستورد',
          'رقم الهاتف الدولي': "'+967771234560",
          'نسبة العمولة %': '7.5',
          'مورد عميل': 'نعم',
          'تفعيل SMS': 'نعم',
          'تفعيل واتساب': 'لا',
        },
        {
          الكود: 'SUP-BAD',
          الاسم: 'مورد بدون هاتف دولي',
          'رقم الهاتف الدولي': '771234560',
          'تفعيل SMS': 'نعم',
        },
      ],
      [],
      []
    );
    expect(supParsed.items).toHaveLength(1);
    expect(supParsed.items[0].phone).toBe('+967771234560');
    expect(supParsed.items[0].commissionRate).toBe(7.5);
    expect(supParsed.items[0].isCustomer).toBe(true);
    expect(supParsed.errors).toHaveLength(1);

    const cusParsed = parseCustomersFromRows(
      [{ الكود: 'C-EX', الاسم: 'تاجر مستورد', 'رقم الهاتف الدولي': '+967771234561', 'تفعيل واتساب': 'نعم', 'مبلغ الرسوم': '150' }],
      [],
      []
    );
    expect(cusParsed.items).toHaveLength(1);
    expect(cusParsed.items[0].feeAmount).toBe(150);

    const brkParsed = parseBrokersFromRows(
      [{ الكود: 'B-EX', الاسم: 'مندوب مستورد', 'الدور الوظيفي': 'دلال / مندوب', 'نسبة الحصة %': '15' }],
      []
    );
    expect(brkParsed.items).toHaveLength(1);
    expect(brkParsed.items[0].commissionShare).toBe(15);

    const itmParsed = parseProduceItemsFromRows(
      [{ الكود: 'I-EX', 'اسم الصنف': 'مانجو تيمور', التصنيف: 'فواكه', 'الوحدة الافتراضية': 'كرتون', 'السعر الاسترشادي': '4500', 'خاضع للرسوم': 'نعم' }],
      []
    );
    expect(itmParsed.items).toHaveLength(1);
    expect(itmParsed.items[0].subjectToFees).toBe(true);
    expect(itmParsed.items[0].defaultPrice).toBe(4500);
  });

  describe('PostgreSQL Backend & HTTP API Integration (#8, #12, #13-#16, #18-#20)', () => {
    let prisma: PrismaClient;
    let closeDb: () => Promise<void>;
    let app: ReturnType<typeof createServerApp>;
    const COMP = 'comp-enh';
    const BR = 'br-enh-1';

    beforeAll(async () => {
      const isolated = await createIsolatedTestPrismaClient();
      prisma = isolated.prisma;
      closeDb = isolated.close;
      app = createServerApp({ prismaClient: prisma });
    }, 30000);

    afterAll(async () => {
      await closeDb();
    });

    beforeEach(async () => {
      await prisma.syncAuditLog.deleteMany({});
      await prisma.cashboxSession.deleteMany({});
      await prisma.cashSaleLine.deleteMany({});
      await prisma.creditSaleLine.deleteMany({});
      await prisma.consignmentInvoice.deleteMany({});
      await prisma.$executeRawUnsafe('ALTER TABLE "journal_entries" DISABLE TRIGGER trg_je_immutable_posted');
      await prisma.$executeRawUnsafe('ALTER TABLE "journal_entry_lines" DISABLE TRIGGER trg_je_line_immutable_posted');
      await prisma.journalEntryLine.deleteMany({});
      await prisma.journalEntry.deleteMany({});
      await prisma.$executeRawUnsafe('ALTER TABLE "journal_entry_lines" ENABLE TRIGGER trg_je_line_immutable_posted');
      await prisma.$executeRawUnsafe('ALTER TABLE "journal_entries" ENABLE TRIGGER trg_je_immutable_posted');
      await prisma.erpUser.deleteMany({});

      await prisma.company.upsert({
        where: { id: COMP },
        update: { ownerUid: 'u-enh-admin', isDemo: false },
        create: { id: COMP, code: 'ENH-1', name: 'وكالة اختبارات المزايا', ownerUid: 'u-enh-admin', isDemo: false },
      });
      await prisma.branch.upsert({
        where: { id: BR },
        update: {},
        create: { id: BR, companyId: COMP, code: 'BR-1', name: 'الفرع الرئيسي' },
      });
      await prisma.erpUser.create({
        data: {
          uid: 'u-enh-admin',
          companyId: COMP,
          branchId: BR,
          code: 'U-1',
          displayName: 'مدير الاختبار',
          email: 'enh-admin@test.local',
          roleCode: 'super_admin',
          isActive: true,
        },
      });
    });

    it('4. (#12, #13, #14, #15, #18, #19, #20) Persists bulk Excel imports, commissionRate, SMS/WhatsApp, duplicate same-supplier refNo only, and cashbox shortage/surplus variance JE', async () => {
      const token = signServerToken({
        uid: 'u-enh-admin',
        email: 'enh-admin@test.local',
        roleCode: 'super_admin',
        companyId: COMP,
        branchId: BR,
        authProvider: 'server_session',
      });

      // Seed workspace & accounts via initial /api/erp/workspace
      const wsRes = await request(app)
        .get('/api/erp/workspace')
        .set('Authorization', `Bearer ${token}`)
        .set('x-company-id', COMP)
        .set('x-branch-id', BR);
      expect(wsRes.status).toBe(200);
      const ws = wsRes.body.workspace;
      const coaShortage = ws.chartAccounts.find((a: { code: string }) => a.code === '5201');
      const coaSurplus = ws.chartAccounts.find((a: { code: string }) => a.code === '4201');
      const coaMainCash = ws.chartAccounts.find((a: { code: string }) => a.code === '110101');
      const mainCbId =
        ws.cashboxes.find((c: { chartAccountId?: string }) => c.chartAccountId === coaMainCash?.id)?.id ??
        ws.cashboxes[0].id;
      expect(coaShortage).toBeTruthy();
      expect(coaSurplus).toBeTruthy();

      // #15 + #8 + #10 + #11: Update SystemSettings
      const setRes = await request(app)
        .put('/api/erp/settings')
        .set('Authorization', `Bearer ${token}`)
        .set('x-company-id', COMP)
        .send({
          ...ws.settings,
          postInvoiceWithdrawalsAsTotal: true,
          showCollectorsInCashboxList: true,
          mainCashboxAccountId: coaMainCash.id,
          cashShortageAccountId: coaShortage.id,
          cashSurplusAccountId: coaSurplus.id,
        });
      expect(setRes.status).toBe(200);
      expect(setRes.body.settings.postInvoiceWithdrawalsAsTotal).toBe(true);
      expect(setRes.body.settings.showCollectorsInCashboxList).toBe(true);
      expect(setRes.body.settings.cashShortageAccountId).toBe(coaShortage.id);

      // #13 & #14 & #18 & #19 & #20: Bulk import suppliers, customers, brokers, and items
      const bulkSupRes = await request(app)
        .post('/api/erp/suppliers/bulk')
        .set('Authorization', `Bearer ${token}`)
        .set('x-company-id', COMP)
        .send({
          items: [
            {
              id: 'sup-b1',
              code: 'SB-1',
              name: 'مورد أول',
              phone: '+967771110001',
              openingBalance: 0,
              commissionRate: 8,
              enableSms: true,
              enableWhatsApp: true,
              isCustomer: false,
            },
            {
              id: 'sup-b2',
              code: 'SB-2',
              name: 'مورد ثاني',
              phone: '+967771110002',
              openingBalance: 0,
              commissionRate: 6,
              enableSms: true,
              enableWhatsApp: false,
              isCustomer: false,
            },
          ],
        });
      expect(bulkSupRes.status).toBe(200);
      expect(bulkSupRes.body.count).toBe(2);

      const bulkItmRes = await request(app)
        .post('/api/erp/items/bulk')
        .set('Authorization', `Bearer ${token}`)
        .set('x-company-id', COMP)
        .send({
          items: [
            {
              id: 'itm-b1',
              code: 'IB-1',
              name: 'بطاط حرضي مستورد',
              category: 'خضروات',
              defaultUnit: 'سلة',
              defaultPrice: 4000,
              subjectToFees: true,
              isActive: true,
            },
          ],
        });
      expect(bulkItmRes.status).toBe(200);
      expect(bulkItmRes.body.count).toBe(1);

      // #12: Same refNo allowed ONLY for the SAME supplierId; rejected for a different supplierId
      const invBase = {
        refNo: 44001,
        entryNo: 44001,
        date: '2026-06-28',
        center: 'الوكالة',
        saleType: 'نقد',
        accountNo: 'SB-1',
        supplierId: 'sup-b1',
        supplierName: 'مورد أول',
        defaultItem: 'بطاط حرضي مستورد',
        unit: 'سلة',
        isPending: false,
        isPosted: false,
        lockItem: true,
        commissionRate: 8,
        applyCommission: true,
        manualCommission: null,
        expenses: { bags: 0, labor: 0, gate: 0, cashAdvance: 0, guard: 0 },
        discounts: 0,
        paid: 0,
        cashboxId: mainCbId,
        currencyCode: 'YER',
        exchangeRate: 1,
        cashSales: [{ id: 'cs-dup-1', qty: 5, price: 2000 }],
        creditSales: [],
      };
      const firstInv = await request(app)
        .post('/api/erp/invoices')
        .set('Authorization', `Bearer ${token}`)
        .set('x-company-id', COMP)
        .send({ ...invBase, id: 'inv-dup-1' });
      expect(firstInv.status).toBe(200);

      // Same supplier + same refNo -> ALLOWED (#12)
      const sameSupDup = await request(app)
        .post('/api/erp/invoices')
        .set('Authorization', `Bearer ${token}`)
        .set('x-company-id', COMP)
        .send({
          ...invBase,
          id: 'inv-dup-2',
          cashSales: [{ id: 'cs-dup-2', qty: 3, price: 2000 }],
        });
      expect(sameSupDup.status).toBe(200);

      // Different supplier + same refNo -> BLOCKED (#12)
      const diffSupDup = await request(app)
        .post('/api/erp/invoices')
        .set('Authorization', `Bearer ${token}`)
        .set('x-company-id', COMP)
        .send({
          ...invBase,
          id: 'inv-dup-3',
          supplierId: 'sup-b2',
          supplierName: 'مورد ثاني',
          accountNo: 'SB-2',
          cashSales: [{ id: 'cs-dup-3', qty: 2, price: 2000 }],
        });
      expect(diffSupDup.status).toBe(409);

      // #15: Cashbox session close shortage variance posts balanced JE to configured cashShortageAccountId
      await prisma.cashboxSession.deleteMany({ where: { companyId: COMP } });
      const openSes = await request(app)
        .post('/api/erp/cashbox-sessions/open')
        .set('Authorization', `Bearer ${token}`)
        .set('x-company-id', COMP)
        .send({ cashboxId: mainCbId, notes: 'وردية فحص العجز' });
      expect(openSes.status).toBe(201);
      const ses = openSes.body.session;
      const countedWithShortage = Math.max(0, ses.expectedBalance - 500);

      const closeSes = await request(app)
        .post(`/api/erp/cashbox-sessions/${ses.id}/close`)
        .set('Authorization', `Bearer ${token}`)
        .set('x-company-id', COMP)
        .send({ countedBalance: countedWithShortage, notes: 'عجز 500 عند الجرد' });
      expect(closeSes.status).toBe(200);
      expect(closeSes.body.session.variance).toBe(-500);
      expect(closeSes.body.session.varianceJournalEntryId).toBeTruthy();

      const varianceJe = await prisma.journalEntry.findUnique({
        where: { id: closeSes.body.session.varianceJournalEntryId },
        include: { lines: true },
      });
      expect(varianceJe).toBeTruthy();
      expect(varianceJe!.lines.some((l) => l.accountId === coaShortage.id && Number(l.debit) === 500)).toBe(true);
      expect(varianceJe!.lines.some((l) => l.accountId === coaMainCash.id && Number(l.credit) === 500)).toBe(true);
    });
  });
});
