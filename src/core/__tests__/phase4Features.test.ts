import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createIsolatedTestPrismaClient } from '../../db/prisma';
import { createServerApp } from '../../server/app';
import { signServerToken } from '../../server/authMiddleware';
import { PrismaErpRepository } from '../../repositories/prismaErpRepository';
import type { RepositoryContext } from '../../repositories/contracts';
import { calculateInvoiceTotals, resolveInvoicePaidBySaleType } from '../accountingEngine';
import {
  buildCurrenciesReport,
  buildCustomerInvoicesReport,
  buildCustomerSalesDetailedReport,
  buildCustomerSalesSummaryReport,
  buildFeesReport,
  buildSupplierInvoicesDetailedReport,
  buildSupplierInvoicesSummaryReport,
  sliceLedgerMovementsByDate,
  subtractDaysIso,
} from '../reportAnalytics';
import { sortTableRows, toggleSortState } from '../../utils/tableSort';
import {
  matchesShortcutCombo,
  normalizeShortcutOverrides,
  resolveShortcutMap,
  SHORTCUT_DEFINITIONS,
} from '../../utils/shortcuts';
import { INITIAL_SYSTEM_SETTINGS } from '../../data/erpSeeds';
import { ConsignmentInvoice, CreditCustomer, Currency, FarmerSupplier, JournalEntry, Voucher } from '../../types/accounting';

describe('Phase 4 — 14 New ERP Features (Unit + PGlite Integration)', () => {
  let prisma: PrismaClient;
  let closeDb: () => Promise<void>;
  let app: ReturnType<typeof createServerApp>;
  let repo: PrismaErpRepository;

  const COMP = 'comp-p4';
  const BR = 'br-p4';

  const makeInvoiceFixture = (overrides?: Partial<ConsignmentInvoice>): ConsignmentInvoice => ({
    id: 'inv-p4-1',
    refNo: 9001,
    entryNo: 9001,
    date: '2026-06-15',
    center: 'الوكالة',
    saleType: 'اجل',
    accountNo: '122695',
    externalRef: '',
    supplierId: 'sup-p4-1',
    supplierName: 'مزارع الهدى',
    repName: 'أحمد',
    defaultItem: 'بطاط',
    unit: 'سلة',
    isPending: false,
    isPosted: false,
    lockItem: false,
    commissionRate: 10,
    applyCommission: true,
    manualCommission: null,
    expenses: { bags: 100, labor: 50, gate: 20, cashAdvance: 0, guard: 30 },
    discounts: 0,
    paid: 0,
    driver: '',
    notes: '',
    cashboxId: 'cb-p4',
    currencyCode: 'YER',
    exchangeRate: 1,
    cashSales: [
      { id: 'c1', item: 'بطاط', repName: 'أحمد', qty: 2, price: 500, date: '2026-06-15' },
    ],
    creditSales: [
      {
        id: 'cr1',
        item: 'بطاط',
        customerId: 'cus-p4-1',
        customerName: 'عميل الخير',
        qty: 3,
        price: 1000,
        fees: 100,
        date: '2026-06-15',
      },
    ],
    companyId: COMP,
    branchId: BR,
    ...overrides,
  });

  beforeAll(async () => {
    const isolated = await createIsolatedTestPrismaClient();
    prisma = isolated.prisma;
    closeDb = isolated.close;
    app = createServerApp({ prismaClient: prisma });
    repo = new PrismaErpRepository(prisma);
  }, 30000);

  afterAll(async () => {
    await closeDb();
  });

  beforeEach(async () => {
    await prisma.backupSnapshot.deleteMany({});
    await prisma.serverSession.deleteMany({});
    await prisma.erpUser.deleteMany({});
    await prisma.serverAuthCredential.deleteMany({});

    await prisma.company.upsert({
      where: { id: COMP },
      update: { ownerUid: 'adm-p4', isDemo: false },
      create: { id: COMP, code: 'CMP-P4', name: 'وكالة الاختبار', ownerUid: 'adm-p4', isDemo: false },
    });

    await prisma.branch.upsert({
      where: { id: BR },
      update: {},
      create: { id: BR, companyId: COMP, code: 'BR-1', name: 'المركز الرئيسي' },
    });

    await prisma.systemSetting.upsert({
      where: { companyId: COMP },
      update: {
        enforceClosedPeriod: false,
        enforceCashboxBalance: false,
        enforceMakerChecker: true,
        allowEditFeesInInvoice: true,
        autoBackupEnabled: false,
        autoBackupIntervalHours: 24,
        autoBackupTime: '02:00',
        autoBackupRetentionCount: 2,
        lastAutoBackupAt: null,
        enterKeyNavigation: false,
        autoPostOperations: false,
      },
      create: {
        companyId: COMP,
        agencyName: 'وكالة الاختبار',
        enforceClosedPeriod: false,
        enforceCashboxBalance: false,
        enforceMakerChecker: true,
        allowEditFeesInInvoice: true,
        autoBackupEnabled: false,
        autoBackupIntervalHours: 24,
        autoBackupTime: '02:00',
        autoBackupRetentionCount: 2,
        enterKeyNavigation: false,
        autoPostOperations: false,
      },
    });

    await prisma.currency.upsert({
      where: { id: 'cur-p4-yer' },
      update: { exchangeRate: 1, isDefault: true, isActive: true },
      create: {
        id: 'cur-p4-yer',
        companyId: COMP,
        code: 'YER',
        name: 'ريال يمني',
        symbol: 'ر.ي',
        exchangeRate: 1,
        isDefault: true,
        isActive: true,
      },
    });

    for (const acc of [
      { id: 'acc-p4-cash', code: '1101', name: 'الصندوق الرئيسي', category: 'أصول', nature: 'مدين', linkedEntity: 'cashboxes' },
      { id: 'acc-p4-cust', code: '1201', name: 'ذمم العملاء', category: 'أصول', nature: 'مدين', linkedEntity: 'customers' },
      { id: 'acc-p4-sup', code: '2101', name: 'ذمم المزارعين', category: 'خصوم', nature: 'دائن', linkedEntity: 'suppliers' },
      { id: 'acc-p4-brk', code: '2105', name: 'حساب الدلالين', category: 'خصوم', nature: 'دائن', linkedEntity: 'brokers' },
      { id: 'acc-p4-comm', code: '4101', name: 'إيراد العمولة', category: 'إيرادات', nature: 'دائن', linkedEntity: 'commission' },
      { id: 'acc-p4-fees', code: '4102', name: 'إيراد الرسوم', category: 'إيرادات', nature: 'دائن', linkedEntity: 'fees' },
    ]) {
      await prisma.chartAccount.upsert({
        where: { id: acc.id },
        update: {},
        create: {
          id: acc.id,
          companyId: COMP,
          code: acc.code,
          name: acc.name,
          category: acc.category,
          nature: acc.nature,
          isGroup: false,
          isSystem: true,
          linkedEntity: acc.linkedEntity,
        },
      });
    }

    await prisma.cashbox.upsert({
      where: { id: 'cb-p4' },
      update: {},
      create: {
        id: 'cb-p4',
        companyId: COMP,
        name: 'الصندوق الرئيسي',
        currencyCode: 'YER',
        openingBalance: 50000,
        chartAccountId: 'acc-p4-cash',
        isActive: true,
      },
    });

    await prisma.farmerSupplier.upsert({
      where: { id: 'sup-p4-1' },
      update: {},
      create: {
        id: 'sup-p4-1',
        companyId: COMP,
        branchId: BR,
        code: 'SUP-1',
        name: 'مزارع الهدى',
        region: 'صنعاء',
        phone: '777111222',
        openingBalance: 0,
      },
    });

    await prisma.creditCustomer.upsert({
      where: { id: 'cus-p4-1' },
      update: {},
      create: {
        id: 'cus-p4-1',
        companyId: COMP,
        branchId: BR,
        code: 'CUS-1',
        name: 'عميل الخير',
        phone: '777333444',
        creditLimit: 100000,
        openingBalance: 0,
        subjectToFees: true,
        feeAmount: 100,
      },
    });
  });

  it('#27: resolveInvoicePaidBySaleType pays full netPayable on نقد without touching grid rows, and keeps supplier debt on اجل', () => {
    const creditHeaderInv = makeInvoiceFixture({ saleType: 'اجل', paid: 0 });
    const totalsCredit = calculateInvoiceTotals(creditHeaderInv);
    // Gross: 2*500 + 3*1000 = 4000; comm 10% = 400; expenses = 200 -> netPayable = 3400
    expect(totalsCredit.grossTotal).toBe(4000);
    expect(totalsCredit.netPayable).toBe(3400);
    expect(resolveInvoicePaidBySaleType(creditHeaderInv)).toBe(0);

    const cashHeaderInv = makeInvoiceFixture({ saleType: 'نقد', paid: 0 });
    const paidForCash = resolveInvoicePaidBySaleType(cashHeaderInv);
    expect(paidForCash).toBe(3400);
    // Grid rows (including creditSales) are unchanged
    expect(cashHeaderInv.creditSales).toHaveLength(1);
    expect(cashHeaderInv.cashSales).toHaveLength(1);
    const updatedTotals = calculateInvoiceTotals({ ...cashHeaderInv, paid: paidForCash });
    expect(updatedTotals.remainingBalance).toBe(0);
  });

  it('#24 & #2 & #3 defaults: new SystemSettings flags have safe defaults and persist through Prisma', async () => {
    expect(INITIAL_SYSTEM_SETTINGS.allowEditFeesInInvoice).toBe(true);
    expect(INITIAL_SYSTEM_SETTINGS.enterKeyNavigation).toBe(false);
    expect(INITIAL_SYSTEM_SETTINGS.autoPostOperations).toBe(false);

    const ctx: RepositoryContext = {
      companyId: COMP,
      branchId: BR,
      actorUid: 'adm-p4',
      actorName: 'المدير',
      actorRole: 'super_admin',
    };
    const updated = await repo.updateSettings(ctx, {
      ...INITIAL_SYSTEM_SETTINGS,
      allowEditFeesInInvoice: false,
      enterKeyNavigation: true,
      autoPostOperations: true,
      autoBackupEnabled: true,
      autoBackupIntervalHours: 12,
      autoBackupTime: '03:30',
      autoBackupRetentionCount: 5,
    });

    expect(updated.allowEditFeesInInvoice).toBe(false);
    expect(updated.enterKeyNavigation).toBe(true);
    expect(updated.autoPostOperations).toBe(true);
    expect(updated.autoBackupEnabled).toBe(true);
    expect(updated.autoBackupIntervalHours).toBe(12);
    expect(updated.autoBackupTime).toBe('03:30');
    expect(updated.autoBackupRetentionCount).toBe(5);
  });

  it('#25: runAutoBackupIfDue respects enabled flag, creates AES-256-GCM snapshots, prunes older bak-auto-* beyond retentionCount, and allows download', async () => {
    const skipped = await repo.runAutoBackupIfDue(COMP, { force: false });
    expect(skipped.executed).toBe(false);
    expect(skipped.reason).toBe('auto_backup_disabled');

    await prisma.systemSetting.update({
      where: { companyId: COMP },
      data: { autoBackupEnabled: true, autoBackupRetentionCount: 2 },
    });

    const t1 = new Date('2026-06-15T04:00:00Z');
    const t2 = new Date('2026-06-16T04:00:00Z');
    const t3 = new Date('2026-06-17T04:00:00Z');

    const r1 = await repo.runAutoBackupIfDue(COMP, { force: true, now: t1 });
    const r2 = await repo.runAutoBackupIfDue(COMP, { force: true, now: t2 });
    const r3 = await repo.runAutoBackupIfDue(COMP, { force: true, now: t3 });

    expect(r1.executed).toBe(true);
    expect(r2.executed).toBe(true);
    expect(r3.executed).toBe(true);
    expect(r3.prunedCount).toBe(1);

    const remaining = await prisma.backupSnapshot.findMany({
      where: { companyId: COMP, id: { startsWith: 'bak-auto-' } },
      orderBy: { createdAt: 'desc' },
    });
    expect(remaining).toHaveLength(2);
    expect(remaining.some((b) => b.id === r3.snapshot!.id)).toBe(true);
    expect(remaining.some((b) => b.id === r1.snapshot!.id)).toBe(false);

    const ctx: RepositoryContext = {
      companyId: COMP,
      branchId: BR,
      actorUid: 'adm-p4',
      actorName: 'المدير',
      actorRole: 'super_admin',
    };
    const dl = await repo.getBackupSnapshotDownload(ctx, r3.snapshot!.id);
    expect(dl.snapshot.id).toBe(r3.snapshot!.id);
    const parsedFile = JSON.parse(dl.backupFileContent) as { encryptedEnvelope?: unknown };
    expect(parsedFile.encryptedEnvelope).toBeTruthy();
  });

  it('#5: admin password reset updates credentials, allows login with new password, revokes active sessions, and denies non-admin roles', async () => {
    // Seed admin and target user
    await prisma.erpUser.create({
      data: {
        uid: 'adm-p4',
        code: 'USR-ADM',
        displayName: 'مدير النظام',
        email: 'admin-p4@test.local',
        roleCode: 'super_admin',
        companyId: COMP,
        branchId: BR,
        isActive: true,
      },
    });
    await prisma.erpUser.create({
      data: {
        uid: 'usr-sales-p4',
        code: 'USR-SLS',
        displayName: 'مدخل مبيعات',
        email: 'sales-p4@test.local',
        roleCode: 'sales_entry',
        companyId: COMP,
        branchId: BR,
        isActive: true,
      },
    });
    await prisma.serverSession.create({
      data: {
        id: 'sess-sales-old',
        tokenHash: 'old-session-hash-p4',
        uid: 'usr-sales-p4',
        email: 'sales-p4@test.local',
        roleCode: 'sales_entry',
        companyId: COMP,
        branchId: BR,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    const adminToken = signServerToken({
      uid: 'adm-p4',
      email: 'admin-p4@test.local',
      roleCode: 'super_admin',
      companyId: COMP,
      branchId: BR,
      authProvider: 'server_session',
    });
    const salesToken = signServerToken({
      uid: 'usr-sales-p4',
      email: 'sales-p4@test.local',
      roleCode: 'sales_entry',
      companyId: COMP,
      branchId: BR,
      authProvider: 'server_session',
    });

    // Non-admin denied (403)
    const deniedRes = await request(app)
      .post('/api/erp/users/adm-p4/reset-password')
      .set('Authorization', `Bearer ${salesToken}`)
      .set('x-company-id', COMP)
      .set('x-branch-id', BR)
      .send({ newPassword: 'NewStrongPassword123' });
    expect(deniedRes.status).toBe(403);

    // Weak password rejected (400)
    const weakRes = await request(app)
      .post('/api/erp/users/usr-sales-p4/reset-password')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP)
      .set('x-branch-id', BR)
      .send({ newPassword: '123' });
    expect(weakRes.status).toBe(400);

    // Valid reset succeeds and revokes active sessions
    const okRes = await request(app)
      .post('/api/erp/users/usr-sales-p4/reset-password')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP)
      .set('x-branch-id', BR)
      .send({ newPassword: 'ResetPassword#2026' });
    expect(okRes.status).toBe(200);
    expect(okRes.body.ok).toBe(true);
    expect(okRes.body.revokedSessions).toBe(1);

    const oldSess = await prisma.serverSession.findUnique({ where: { id: 'sess-sales-old' } });
    expect(oldSess?.revokedAt).not.toBeNull();

    // User can immediately log in with the new password
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'sales-p4@test.local', password: 'ResetPassword#2026', companyId: COMP, branchId: BR });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.token).toBeTruthy();
  });

  it('#4: per-user customizable shortcuts persist isolated per user and drive combo matching', async () => {
    await prisma.erpUser.createMany({
      data: [
        {
          uid: 'usr-a',
          code: 'USR-A',
          displayName: 'مستخدم أ',
          email: 'a@test.local',
          roleCode: 'senior_accountant',
          companyId: COMP,
          branchId: BR,
          isActive: true,
        },
        {
          uid: 'usr-b',
          code: 'USR-B',
          displayName: 'مستخدم ب',
          email: 'b@test.local',
          roleCode: 'sales_entry',
          companyId: COMP,
          branchId: BR,
          isActive: true,
        },
      ],
    });

    const tokenA = signServerToken({ uid: 'usr-a', email: 'a@test.local', roleCode: 'senior_accountant', companyId: COMP, branchId: BR, authProvider: 'server_session' });
    const tokenB = signServerToken({ uid: 'usr-b', email: 'b@test.local', roleCode: 'sales_entry', companyId: COMP, branchId: BR, authProvider: 'server_session' });

    const putA = await request(app)
      .put('/api/erp/users/me/shortcuts')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('x-company-id', COMP)
      .set('x-branch-id', BR)
      .send({ shortcutOverrides: { 'action:save': 'Ctrl+Alt+KeyS', 'tab:customerBalances': 'Alt+Shift+KeyM' } });
    expect(putA.status).toBe(200);

    const getA = await request(app)
      .get('/api/erp/users/me/shortcuts')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('x-company-id', COMP)
      .set('x-branch-id', BR);
    expect(getA.body.shortcutOverrides).toEqual({
      'action:save': 'Ctrl+Alt+KeyS',
      'tab:customerBalances': 'Alt+Shift+KeyM',
    });

    const getB = await request(app)
      .get('/api/erp/users/me/shortcuts')
      .set('Authorization', `Bearer ${tokenB}`)
      .set('x-company-id', COMP)
      .set('x-branch-id', BR);
    expect(getB.body.shortcutOverrides).toEqual({});

    const normalized = normalizeShortcutOverrides(getA.body.shortcutOverrides);
    const resolved = resolveShortcutMap(normalized);
    const saveDef = SHORTCUT_DEFINITIONS.find((d) => d.id === 'action:save')!;
    expect(matchesShortcutCombo('Ctrl+Alt+KeyS', saveDef, resolved)).toBe(true);
    expect(matchesShortcutCombo('F9', saveDef, resolved)).toBe(false);
  });

  it('#3: autoPostOperations automatically posts saved invoices and journals and emits balanced JournalEntries', async () => {
    await prisma.systemSetting.update({
      where: { companyId: COMP },
      data: { autoPostOperations: true },
    });

    const ctx: RepositoryContext = {
      companyId: COMP,
      branchId: BR,
      actorUid: 'adm-p4',
      actorName: 'المدير',
      actorRole: 'super_admin',
    };

    const inv = makeInvoiceFixture({ id: 'inv-auto-1', refNo: 9101, entryNo: 9101 });
    const savedInv = await repo.saveInvoice(ctx, inv);
    expect(savedInv.invoice.isPosted).toBe(true);
    expect(savedInv.invoice.lifecycleStatus).toBe('posted');
    expect(savedInv.autoPostedJournalEntry).toBeDefined();
    expect(savedInv.autoPostedJournalEntry?.isPosted).toBe(true);

    const totalDr = savedInv.autoPostedJournalEntry!.lines.reduce((s, l) => s + l.debit, 0);
    const totalCr = savedInv.autoPostedJournalEntry!.lines.reduce((s, l) => s + l.credit, 0);
    expect(Math.abs(totalDr - totalCr)).toBeLessThan(0.01);

    const draftJe: JournalEntry = {
      id: 'je-auto-1',
      entryNo: 9201,
      date: '2026-06-15',
      type: 'قيد يومية',
      reference: '',
      description: 'قيد اختبار الترحيل التلقائي',
      sourceType: 'manual',
      isPosted: false,
      isReversed: false,
      currencyCode: 'YER',
      exchangeRate: 1,
      lines: [
        { id: 'jl-1', accountId: 'acc-p4-cash', accountCode: '1101', accountName: 'الصندوق الرئيسي', description: 'مدين', debit: 500, credit: 0 },
        { id: 'jl-2', accountId: 'acc-p4-comm', accountCode: '4101', accountName: 'إيراد العمولة', description: 'دائن', debit: 0, credit: 500 },
      ],
    };
    const savedJe = await repo.saveJournalEntry(ctx, draftJe);
    expect(savedJe.isPosted).toBe(true);
    expect(savedJe.lifecycleStatus).toBe('posted');
  });

  it('#7 & #10: 10-day window calculation & sliceLedgerMovementsByDate compute exact broughtForwardBalance', () => {
    expect(subtractDaysIso('2026-06-20', 10)).toBe('2026-06-10');
    expect(subtractDaysIso('2026-03-05', 10)).toBe('2026-02-23');

    const moves = [
      { date: '2026-06-01', docRef: 'رصيد سابق', description: 'افتتاحي', debit: 500, credit: 0 },
      { date: '2026-06-05', docRef: 'فاتورة #1', description: 'مسحوبات', debit: 1500, credit: 200 },
      { date: '2026-06-12', docRef: 'فاتورة #2', description: 'مسحوبات', debit: 800, credit: 0 },
      { date: '2026-06-18', docRef: 'سند #10', description: 'سداد', debit: 0, credit: 600 },
    ];

    const sliced = sliceLedgerMovementsByDate(moves, 'debit_minus_credit', '2026-06-10', '2026-06-20');
    expect(sliced.priorCount).toBe(2);
    expect(sliced.broughtForwardBalance).toBe(1800); // 500 + (1500 - 200)
    expect(sliced.rows).toHaveLength(2);
    expect(sliced.rows[0].running).toBe(2600);
    expect(sliced.rows[1].running).toBe(2000);
    expect(sliced.periodDebit).toBe(800);
    expect(sliced.periodCredit).toBe(600);
    expect(sliced.finalBalance).toBe(2000);
  });

  it('#8 & #11: table sorting & all 7 new ERP reports produce accurate Decimal-safe outputs', () => {
    let sort = toggleSortState({ key: null as 'name' | 'amt' | null, direction: 'asc' }, 'amt');
    expect(sort).toEqual({ key: 'amt', direction: 'asc' });
    sort = toggleSortState(sort, 'amt');
    expect(sort).toEqual({ key: 'amt', direction: 'desc' });

    const sorted = sortTableRows(
      [{ name: 'ب', amt: 10 }, { name: 'أ', amt: 30 }, { name: 'ج', amt: 20 }],
      sort,
      { name: (r) => r.name, amt: (r) => r.amt }
    );
    expect(sorted.map((x) => x.amt)).toEqual([30, 20, 10]);

    const currencies: Currency[] = [
      { id: 'c-yer', code: 'YER', name: 'ريال يمني', fractionName: 'فلس', symbol: 'ر.ي', exchangeRate: 1, isDefault: true, isActive: true },
      { id: 'c-sar', code: 'SAR', name: 'ريال سعودي', fractionName: 'هللة', symbol: 'ر.س', exchangeRate: 140, isDefault: false, isActive: true },
    ];
    const suppliers: FarmerSupplier[] = [
      { id: 'sup-1', code: 'S-1', externalRef: '', name: 'علي المزارع', region: 'ذمار', phone: '777', openingBalance: 100 },
    ];
    const customers: CreditCustomer[] = [
      { id: 'cus-1', code: 'C-1', name: 'سعيد التاجر', phone: '778', creditLimit: 50000, openingBalance: 50, subjectToFees: true, feeAmount: 100 },
    ];
    const invoices: ConsignmentInvoice[] = [
      makeInvoiceFixture({
        id: 'inv-r1',
        refNo: 501,
        date: '2026-06-15',
        supplierId: 'sup-1',
        supplierName: 'علي المزارع',
        creditSales: [
          {
            id: 'cr-1',
            item: 'بطاط',
            customerId: 'cus-1',
            customerName: 'سعيد التاجر',
            qty: 5,
            price: 1000,
            fees: 100,
            date: '2026-06-15',
          },
        ],
      }),
    ];
    const vouchers: Voucher[] = [
      {
        id: 'v-1',
        voucherNo: 801,
        date: '2026-06-16',
        type: 'receipt',
        partyKind: 'customer',
        partyId: 'cus-1',
        partyName: 'سعيد التاجر',
        cashboxId: 'cb-p4',
        currencyCode: 'YER',
        exchangeRate: 1,
        amount: 2000,
        notes: 'تحصيل دفعة',
        status: 'posted',
      },
    ];

    const curRpt = buildCurrenciesReport({ currencies, invoices, vouchers, journalEntries: [] });
    expect(curRpt.find((c) => c.code === 'YER')?.invoiceCount).toBe(1);
    expect(curRpt.find((c) => c.code === 'YER')?.vouchersForeign).toBe(2000);

    const feesRpt = buildFeesReport({ invoices });
    expect(feesRpt).toHaveLength(1);
    expect(feesRpt[0].fees).toBe(100);
    expect(feesRpt[0].totalWithFees).toBe(5100);

    const cusSum = buildCustomerSalesSummaryReport({ customers, invoices, vouchers });
    expect(cusSum[0].purchasesAmount).toBe(5000);
    expect(cusSum[0].feesAmount).toBe(100);
    expect(cusSum[0].receiptsAmount).toBe(2000);
    expect(cusSum[0].balance).toBe(3150); // 50 + 5000 + 100 - 2000

    const cusDet = buildCustomerSalesDetailedReport({ invoices });
    expect(cusDet[0].totalLine).toBe(5100);

    const cusInv = buildCustomerInvoicesReport({ invoices });
    expect(cusInv[0].total).toBe(5100);

    const supSum = buildSupplierInvoicesSummaryReport({ suppliers, invoices, vouchers });
    expect(supSum[0].invoiceCount).toBe(1);
    expect(supSum[0].grossTotal).toBe(6000);

    const supDet = buildSupplierInvoicesDetailedReport({ invoices });
    expect(supDet[0].creditFees).toBe(100);
    expect(supDet[0].grossTotal).toBe(6000);
  });

  it('Auth guard: /api/auth/status and /api/auth/bootstrap-admin lock once admin bootstrap is claimed', async () => {
    const firstBoot = await request(app).post('/api/auth/bootstrap-admin').send({
      username: 'first_owner',
      password: 'Password#1234',
      companyId: COMP,
      branchId: BR,
    });
    expect(firstBoot.status).toBe(201);
    expect(firstBoot.body.user.roleCode).toBe('super_admin');

    const statusRes = await request(app).get('/api/auth/status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.bootstrapClaimed).toBe(true);
    expect(statusRes.body.requiresFirstRunSetup).toBe(false);

    const dupBoot = await request(app).post('/api/auth/bootstrap-admin').send({
      username: 'second_attacker',
      password: 'Password#1234',
      companyId: COMP,
      branchId: BR,
    });
    expect(dupBoot.status).toBe(409);
  });

  it('Journal draft upsert: balanced manual entry with empty description saves cleanly via /api/erp/journals/upsert', async () => {
    await prisma.erpUser.upsert({
      where: { uid: 'adm-p4' },
      update: { isActive: true, roleCode: 'super_admin' },
      create: {
        uid: 'adm-p4',
        companyId: COMP,
        branchId: BR,
        code: 'USR-ADM4',
        displayName: 'مدير الاختبار',
        email: 'adm4@test.local',
        roleCode: 'super_admin',
        isActive: true,
      },
    });
    const cashId = 'acc-p4-cash';
    const revId = 'acc-p4-comm';

    const token = signServerToken({
      uid: 'adm-p4',
      email: 'adm4@test.local',
      roleCode: 'super_admin',
      companyId: COMP,
      branchId: BR,
      authProvider: 'server_session',
    });

    const res = await request(app)
      .post('/api/erp/journals/upsert')
      .set('Authorization', `Bearer ${token}`)
      .set('x-company-id', COMP)
      .set('x-branch-id', BR)
      .send({
        id: 'je-blank-desc-1',
        entryNo: 9501,
        date: '2026-06-15',
        type: 'قيد يومية',
        currencyCode: 'YER',
        exchangeRate: 1,
        reference: '',
        description: '',
        isPosted: false,
        lines: [
          { id: 'l1', accountId: cashId, accountCode: '1101', accountName: 'الصندوق الرئيسي', debit: 500, credit: 0, description: '' },
          { id: 'l2', accountId: revId, accountCode: '4101', accountName: 'إيراد العمولة', debit: 0, credit: 500, description: '' },
        ],
      });
    expect(res.status).toBe(200);
    expect(res.body.journalEntry.id).toBe('je-blank-desc-1');
    expect(res.body.journalEntry.entryNo).toBe(9501);
  });
});

