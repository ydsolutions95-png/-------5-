import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';
import { createIsolatedTestPrismaClient } from '../../db/prisma';
import { createServerApp } from '../../server/app';
import { signServerToken } from '../../server/authMiddleware';
import { PrismaErpRepository } from '../../repositories/prismaErpRepository';
import { computeFinancialStatements } from '../accountingEngine';

describe('Enterprise Production Readiness Audit Suite — Security, FIFO, Consignment Locks, Advances, Sync, Restore & 16-Step E2E', () => {
  let prisma: PrismaClient;
  let closeDb: () => Promise<void>;
  let app: ReturnType<typeof createServerApp>;
  let repo: PrismaErpRepository;

  const COMP = 'comp-ent';
  const COMP_OTHER = 'comp-other';
  const BR_1 = 'br-ent-1';
  const BR_2 = 'br-ent-2';
  const CTR_1 = 'ctr-ent-1';
  const CTR_2 = 'ctr-ent-2';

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
    await prisma.syncAuditLog.deleteMany({});
    await prisma.farmerAdvance.deleteMany({});
    await prisma.consignmentStockMovement.deleteMany({});
    await prisma.consignmentStockLot.deleteMany({});
    await prisma.ownedInventoryCostLayer.deleteMany({});
    await prisma.ownedInventoryMovement.deleteMany({});
    await prisma.ownedInventoryBalance.deleteMany({});
    await prisma.backupSnapshot.deleteMany({});
    await prisma.settlementAllocation.deleteMany({});
    await prisma.farmerSettlement.deleteMany({});
    await prisma.cashSaleLine.deleteMany({});
    await prisma.creditSaleLine.deleteMany({});
    await prisma.consignmentInvoice.deleteMany({});
    await prisma.$executeRawUnsafe('ALTER TABLE "vouchers" DISABLE TRIGGER trg_voucher_immutable_posted');
    await prisma.voucher.deleteMany({});
    await prisma.$executeRawUnsafe('ALTER TABLE "vouchers" ENABLE TRIGGER trg_voucher_immutable_posted');
    await prisma.$executeRawUnsafe('ALTER TABLE "journal_entries" DISABLE TRIGGER trg_je_immutable_posted');
    await prisma.$executeRawUnsafe('ALTER TABLE "journal_entry_lines" DISABLE TRIGGER trg_je_line_immutable_posted');
    await prisma.journalEntryLine.deleteMany({});
    await prisma.journalEntry.deleteMany({});
    await prisma.$executeRawUnsafe('ALTER TABLE "journal_entry_lines" ENABLE TRIGGER trg_je_line_immutable_posted');
    await prisma.$executeRawUnsafe('ALTER TABLE "journal_entries" ENABLE TRIGGER trg_je_immutable_posted');
    await prisma.serverSession.deleteMany({});
    await prisma.erpUser.deleteMany({});
    await prisma.serverAuthCredential.deleteMany({});

    await prisma.company.upsert({
      where: { id: COMP },
      update: { ownerUid: 'u-admin', isDemo: false },
      create: { id: COMP, code: 'ENT-1', name: 'وكالة الثقة للاختبار الشامل', ownerUid: 'u-admin', isDemo: false },
    });
    await prisma.company.upsert({
      where: { id: COMP_OTHER },
      update: { ownerUid: 'u-other-admin', isDemo: false },
      create: { id: COMP_OTHER, code: 'ENT-2', name: 'شركة معزولة أخرى', ownerUid: 'u-other-admin', isDemo: false },
    });

    for (const br of [
      { id: BR_1, companyId: COMP, code: 'BR-1', name: 'فرع صنعاء الرئيسي' },
      { id: BR_2, companyId: COMP, code: 'BR-2', name: 'فرع ذمار' },
      { id: 'br-other', companyId: COMP_OTHER, code: 'BR-O', name: 'فرع آخر' },
    ]) {
      await prisma.branch.upsert({ where: { id: br.id }, update: {}, create: br });
    }

    for (const ctr of [
      { id: CTR_1, companyId: COMP, branchId: BR_1, code: 'C1', name: 'مركز الجملة' },
      { id: CTR_2, companyId: COMP, branchId: BR_1, code: 'C2', name: 'مركز التصدير' },
    ]) {
      await prisma.marketingCenter.upsert({ where: { id: ctr.id }, update: {}, create: ctr });
    }

    await prisma.systemSetting.upsert({
      where: { companyId: COMP },
      update: {
        enforceClosedPeriod: true,
        enforceCashboxBalance: true,
        enforceMakerChecker: true,
        useFeesInSalesInvoice: true,
        defaultFeeAmount: 100,
      },
      create: {
        companyId: COMP,
        agencyName: 'وكالة الثقة للاختبار الشامل',
        enforceClosedPeriod: true,
        enforceCashboxBalance: true,
        enforceMakerChecker: true,
        useFeesInSalesInvoice: true,
        defaultFeeAmount: 100,
      },
    });

    await prisma.fiscalYear.upsert({
      where: { id: 'fy-ent-2026' },
      update: {},
      create: {
        id: 'fy-ent-2026',
        companyId: COMP,
        code: 'FY-2026',
        name: '2026',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        status: 'open',
      },
    });

    await prisma.accountingPeriod.upsert({
      where: { id: 'per-ent-jun' },
      update: { status: 'open' },
      create: {
        id: 'per-ent-jun',
        companyId: COMP,
        fiscalYearId: 'fy-ent-2026',
        code: '2026-06',
        name: 'يونيو 2026',
        monthIndex: 6,
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'open',
      },
    });

    // Base Chart Accounts + Cashbox
    for (const acc of [
      { id: 'ent-acc-cash', companyId: COMP, code: '1101', name: 'الصندوق الرئيسي', category: 'أصول', nature: 'مدين', isSystem: true, linkedEntity: 'cashboxes' },
      { id: 'ent-acc-brk', companyId: COMP, code: '1103', name: 'عهد الدلالين والموظفين', category: 'أصول', nature: 'مدين', isSystem: true, linkedEntity: 'brokers' },
      { id: 'ent-acc-cust', companyId: COMP, code: '1201', name: 'ذمم العملاء', category: 'أصول', nature: 'مدين', isSystem: true, linkedEntity: 'customers' },
      { id: 'ent-acc-sup', companyId: COMP, code: '2101', name: 'مستحقات المزارعين', category: 'التزامات', nature: 'دائن', isSystem: true, linkedEntity: 'suppliers' },
      { id: 'ent-acc-comm', companyId: COMP, code: '4101', name: 'إيراد عمولة الوكالة', category: 'إيرادات', nature: 'دائن', isSystem: true, linkedEntity: 'commission' },
      { id: 'ent-acc-fees', companyId: COMP, code: '4102', name: 'إيراد رسوم الخدمات', category: 'إيرادات', nature: 'دائن', isSystem: true, linkedEntity: 'fees' },
      { id: 'ent-acc-exp', companyId: COMP, code: '210201', name: 'مستحقات المصاريف والخصميات', category: 'التزامات', nature: 'دائن', isSystem: true, linkedEntity: null },
      { id: 'ent-acc-cap', companyId: COMP, code: '3101', name: 'رأس المال الافتتاحي', category: 'حقوق ملكية', nature: 'دائن', isSystem: true, openingBalance: 100000, linkedEntity: null },
    ]) {
      await prisma.chartAccount.upsert({ where: { id: acc.id }, update: {}, create: acc });
    }

    await prisma.cashbox.upsert({
      where: { id: 'ent-cb-1' },
      update: { openingBalance: 100000 },
      create: {
        id: 'ent-cb-1',
        companyId: COMP,
        branchId: BR_1,
        name: 'الصندوق الرئيسي',
        currencyCode: 'YER',
        chartAccountId: 'ent-acc-cash',
        openingBalance: 100000,
      },
    });

    for (const wh of [
      { id: 'ent-wh-1', companyId: COMP, branchId: BR_1, code: 'WH-1', name: 'مستودع المركز الرئيسي', allowNegativeStock: false },
      { id: 'ent-wh-2', companyId: COMP, branchId: BR_2, code: 'WH-2', name: 'مستودع ذمار', allowNegativeStock: false },
    ]) {
      await prisma.inventoryWarehouse.upsert({ where: { id: wh.id }, update: {}, create: wh });
    }

    await prisma.produceItem.upsert({
      where: { id: 'ent-itm-tomato' },
      update: {},
      create: {
        id: 'ent-itm-tomato',
        companyId: COMP,
        code: 'ITM-T1',
        name: 'طماطم محمية',
        category: 'خضروات',
        defaultUnit: 'سلة',
        defaultPrice: 3000,
        subjectToFees: true,
      },
    });

    await prisma.produceItem.upsert({
      where: { id: 'ent-itm-crates' },
      update: {},
      create: {
        id: 'ent-itm-crates',
        companyId: COMP,
        code: 'ITM-C1',
        name: 'أكياس وصناديق مملوكة',
        category: 'مستلزمات',
        defaultUnit: 'ربطة',
        defaultPrice: 1500,
        subjectToFees: false,
      },
    });

    await prisma.farmerSupplier.upsert({
      where: { id: 'ent-sup-1' },
      update: {},
      create: {
        id: 'ent-sup-1',
        companyId: COMP,
        branchId: BR_1,
        code: 'SUP-ENT-1',
        name: 'مزارع أبو بشير',
        isCustomer: true,
        subjectToFees: true,
        feeAmount: 100,
      },
    });

    await prisma.creditCustomer.upsert({
      where: { id: 'ent-cus-1' },
      update: {},
      create: {
        id: 'ent-cus-1',
        companyId: COMP,
        branchId: BR_1,
        code: 'CUS-ENT-1',
        name: 'تاجر التجزئة المعتمد',
        subjectToFees: true,
        feeAmount: 100,
      },
    });

    // Seed Active + Inactive Users
    for (const u of [
      { uid: 'u-admin', companyId: COMP, branchId: BR_1, code: 'U-1', displayName: 'المدير العام', email: 'admin@ent.local', roleCode: 'super_admin', isActive: true },
      { uid: 'u-maker', companyId: COMP, branchId: BR_1, code: 'U-2', displayName: 'المحاسب المعد', email: 'maker@ent.local', roleCode: 'sales_entry', isActive: true },
      { uid: 'u-checker', companyId: COMP, branchId: BR_1, code: 'U-3', displayName: 'المراجع والمعتمد', email: 'checker@ent.local', roleCode: 'agency_manager', isActive: true },
      { uid: 'u-acct', companyId: COMP, branchId: BR_1, code: 'U-4', displayName: 'كبير المحاسبين', email: 'acct@ent.local', roleCode: 'senior_accountant', isActive: true },
      { uid: 'u-ctr1', companyId: COMP, branchId: BR_1, centerId: CTR_1, code: 'U-5', displayName: 'موظف مركز 1', email: 'ctr1@ent.local', roleCode: 'sales_entry', isActive: true },
      { uid: 'u-disabled', companyId: COMP, branchId: BR_1, code: 'U-6', displayName: 'مستخدم معطل', email: 'disabled@ent.local', roleCode: 'agency_manager', isActive: false },
    ]) {
      await prisma.erpUser.create({ data: u });
    }
  });

  // =========================================================================
  // 1. Hardened Security, Fail-Fast Production Secret, Inactive User & Center Isolation, PWA NetworkOnly
  // =========================================================================
  it('1. Verifies production fail-fast secret check, disabled DB user rejection, centerId isolation, and PWA NetworkOnly for /api', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.AUTH_TOKEN_SECRET;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.AUTH_TOKEN_SECRET;
      expect(() =>
        signServerToken({
          uid: 'u-admin',
          email: 'admin@ent.local',
          roleCode: 'super_admin',
          companyId: COMP,
          branchId: BR_1,
          authProvider: 'server_session',
        })
      ).toThrow(/FATAL SECURITY ERROR/);
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevSecret !== undefined) process.env.AUTH_TOKEN_SECRET = prevSecret;
    }

    // Disabled user token rejected 403
    const disabledToken = signServerToken({
      uid: 'u-disabled',
      email: 'disabled@ent.local',
      roleCode: 'agency_manager',
      companyId: COMP,
      branchId: BR_1,
      authProvider: 'server_session',
    });
    const disabledRes = await request(app)
      .get('/api/erp/invoices')
      .set('Authorization', `Bearer ${disabledToken}`)
      .set('x-company-id', COMP);
    expect(disabledRes.status).toBe(403);

    // Center-scoped user blocked from accessing another centerId
    const ctr1Token = signServerToken({
      uid: 'u-ctr1',
      email: 'ctr1@ent.local',
      roleCode: 'sales_entry',
      companyId: COMP,
      branchId: BR_1,
      centerId: CTR_1,
      authProvider: 'server_session',
    });
    const crossCenterRes = await request(app)
      .get('/api/erp/invoices')
      .set('Authorization', `Bearer ${ctr1Token}`)
      .set('x-company-id', COMP)
      .set('x-center-id', CTR_2);
    expect(crossCenterRes.status).toBe(403);

    // Verify vite.config.ts enforces NetworkOnly for /api/ routes in Service Worker
    const viteText = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    expect(viteText).toMatch(/\/api\/.*NetworkOnly|NetworkOnly/s);
    expect(viteText).toContain("handler: 'NetworkOnly'");
  });

  // =========================================================================
  // 2. Strict 4-Stage Workflow + Maker-Checker SoD + Posted Voucher SQL Trigger
  // =========================================================================
  it('2. Enforces 4-stage Draft -> Review -> Approved -> Posted workflow, Maker-Checker SoD, and SQL trigger immutability on posted vouchers', async () => {
    const makerToken = signServerToken({
      uid: 'u-maker',
      email: 'maker@ent.local',
      roleCode: 'sales_entry',
      companyId: COMP,
      branchId: BR_1,
      authProvider: 'server_session',
    });
    const checkerToken = signServerToken({
      uid: 'u-checker',
      email: 'checker@ent.local',
      roleCode: 'agency_manager',
      companyId: COMP,
      branchId: BR_1,
      authProvider: 'server_session',
    });
    const acctToken = signServerToken({
      uid: 'u-acct',
      email: 'acct@ent.local',
      roleCode: 'senior_accountant',
      companyId: COMP,
      branchId: BR_1,
      authProvider: 'server_session',
    });

    // Maker creates draft invoice
    const invCreate = await request(app)
      .post('/api/erp/invoices')
      .set('Authorization', `Bearer ${makerToken}`)
      .set('x-company-id', COMP)
      .send({
        id: 'inv-wf-1',
        refNo: 5001,
        entryNo: 5001,
        date: '2026-06-28',
        center: 'الوكالة',
        saleType: 'نقد',
        accountNo: 'SUP-ENT-1',
        supplierId: 'ent-sup-1',
        supplierName: 'مزارع أبو بشير',
        defaultItem: 'طماطم محمية',
        unit: 'سلة',
        isPending: false,
        isPosted: false,
        lockItem: true,
        commissionRate: 5,
        applyCommission: true,
        manualCommission: null,
        expenses: { bags: 100, labor: 50, gate: 0, cashAdvance: 0, guard: 0 },
        discounts: 150,
        paid: 0,
        cashboxId: 'ent-cb-1',
        currencyCode: 'YER',
        exchangeRate: 1,
        cashSales: [{ id: 'cs-wf-1', qty: 10, price: 2000 }],
        creditSales: [],
      });
    expect(invCreate.status).toBe(200);
    expect(invCreate.body.invoice.lifecycleStatus).toBe('draft');

    // Trying to approve/post directly from 'draft' MUST FAIL
    const skipApprove = await request(app)
      .post('/api/erp/invoices/inv-wf-1/approve')
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP)
      .send({});
    expect(skipApprove.status).toBe(422);

    const skipPost = await request(app)
      .post('/api/erp/invoices/inv-wf-1/post')
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP)
      .send({});
    expect(skipPost.status).toBe(422);

    // Review passes
    const revwRes = await request(app)
      .post('/api/erp/invoices/inv-wf-1/review')
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP)
      .send({});
    expect(revwRes.status).toBe(200);
    expect(revwRes.body.invoice.lifecycleStatus).toBe('review');

    // Maker-Checker SoD: if u-acct creates a JE, u-acct cannot approve their own JE!
    const jeCreate = await request(app)
      .post('/api/erp/journals')
      .set('Authorization', `Bearer ${acctToken}`)
      .set('x-company-id', COMP)
      .send({
        id: 'je-sod-1',
        entryNo: 6001,
        date: '2026-06-28',
        type: 'قيد يومية',
        description: 'اختبار فصل المهام',
        lines: [
          { accountId: 'ent-acc-cash', accountCode: '1101', accountName: 'الصندوق', debit: 1000, credit: 0, description: 'مدين' },
          { accountId: 'ent-acc-comm', accountCode: '4101', accountName: 'العمولة', debit: 0, credit: 1000, description: 'دائن' },
        ],
      });
    expect(jeCreate.status).toBe(201);

    await request(app)
      .post('/api/erp/journals/je-sod-1/review')
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP)
      .send({});

    const sameActorApprove = await request(app)
      .post('/api/erp/journals/je-sod-1/approve')
      .set('Authorization', `Bearer ${acctToken}`)
      .set('x-company-id', COMP)
      .send({});
    expect(sameActorApprove.status).toBe(403);

    // Checker approves & posts -> triggers voucher SQL immutability check
    const diffActorApprove = await request(app)
      .post('/api/erp/journals/je-sod-1/approve')
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP)
      .send({});
    expect(diffActorApprove.status).toBe(200);

    // Posted voucher SQL trigger immutability check
    const vRes = await request(app)
      .post('/api/erp/vouchers/batch')
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP)
      .send({
        lines: [
          {
            id: 'v-imm-1',
            voucherNo: 910,
            date: '2026-06-28',
            type: 'receipt',
            partyKind: 'customer',
            partyId: 'ent-cus-1',
            partyName: 'تاجر التجزئة المعتمد',
            cashboxId: 'ent-cb-1',
            currencyCode: 'YER',
            exchangeRate: 1,
            amount: 2500,
            notes: 'سند محمي',
          },
        ],
      });
    expect(vRes.status).toBe(201);
    expect(vRes.body.vouchers[0].isPosted).toBe(true);

    await expect(
      prisma.voucher.update({
        where: { id: 'v-imm-1' },
        data: { amount: 9999 },
      })
    ).rejects.toThrow(/cannot be modified|trg_voucher/i);
  });

  // =========================================================================
  // 3. Owned Inventory FIFO Layers + Transfers + Concurrent Consignment Row Locks + Damage Invariant
  // =========================================================================
  it('3. Proves real FIFO cost-layer COGS depletion, warehouse FIFO transfer, sale/purchase returns, and concurrent FOR UPDATE consignment lock', async () => {
    const ctx = {
      companyId: COMP,
      branchId: BR_1,
      actorUid: 'u-admin',
      actorName: 'المدير العام',
      actorRole: 'super_admin' as const,
    };

    // Batch 1: 10 units @ 100
    const b1 = await repo.recordOwnedStockMovement(ctx, {
      warehouseId: 'ent-wh-1',
      itemId: 'ent-itm-crates',
      movementType: 'PURCHASE_IN',
      direction: 'IN',
      qty: 10,
      unitCost: 100,
      date: '2026-06-01',
      idempotencyKey: 'fifo-in-1',
    });
    expect(b1.balanceQtyAfter).toBe(10);
    expect(b1.avgCostAfter).toBe(100);

    // Batch 2: 10 units @ 200 (MWAC = 150, FIFO layers: [10@100, 10@200])
    const b2 = await repo.recordOwnedStockMovement(ctx, {
      warehouseId: 'ent-wh-1',
      itemId: 'ent-itm-crates',
      movementType: 'PURCHASE_IN',
      direction: 'IN',
      qty: 10,
      unitCost: 200,
      date: '2026-06-02',
      idempotencyKey: 'fifo-in-2',
    });
    expect(b2.balanceQtyAfter).toBe(20);
    expect(b2.avgCostAfter).toBe(150);

    // Sale OUT of 12 units -> FIFO consumes 10@100 (1000) + 2@200 (400) = 1400 exact FIFO COGS!
    const sale1 = await repo.recordOwnedStockMovement(ctx, {
      warehouseId: 'ent-wh-1',
      itemId: 'ent-itm-crates',
      movementType: 'OWNED_SALE_OUT',
      direction: 'OUT',
      qty: 12,
      unitCost: 0,
      salePrice: 250,
      date: '2026-06-05',
      idempotencyKey: 'fifo-sale-1',
    });
    expect(sale1.balanceQtyAfter).toBe(8);
    expect(sale1.fifoCostTotal).toBe(1400);
    expect(sale1.journalEntryId).toBeTruthy();

    // Transfer 3 remaining units (from 8@200 layer) to ent-wh-2 preserving FIFO layer
    const tr = await repo.transferOwnedStock(ctx, {
      fromWarehouseId: 'ent-wh-1',
      toWarehouseId: 'ent-wh-2',
      itemId: 'ent-itm-crates',
      qty: 3,
      date: '2026-06-06',
      idempotencyKey: 'fifo-tr-1',
    });
    expect(tr.fromQtyAfter).toBe(5);
    expect(tr.toQtyAfter).toBe(3);
    expect(tr.fifoCostTotal).toBe(600); // 3 * 200

    // Sale return + Purchase return
    const sr = await repo.recordOwnedStockMovement(ctx, {
      warehouseId: 'ent-wh-1',
      itemId: 'ent-itm-crates',
      movementType: 'SALE_RETURN',
      direction: 'IN',
      qty: 2,
      unitCost: 200,
      date: '2026-06-07',
      idempotencyKey: 'fifo-sr-1',
    });
    expect(sr.balanceQtyAfter).toBe(7);

    const pr = await repo.recordOwnedStockMovement(ctx, {
      warehouseId: 'ent-wh-1',
      itemId: 'ent-itm-crates',
      movementType: 'PURCHASE_RETURN',
      direction: 'OUT',
      qty: 1,
      unitCost: 200,
      date: '2026-06-08',
      idempotencyKey: 'fifo-pr-1',
    });
    expect(pr.balanceQtyAfter).toBe(6);

    // Concurrent Consignment Sales race protection via SELECT ... FOR UPDATE
    const lot = await repo.createConsignmentLot(ctx, {
      warehouseId: 'ent-wh-1',
      supplierId: 'ent-sup-1',
      itemId: 'ent-itm-tomato',
      lotCode: 'LOT-RACE-1',
      receivedDate: '2026-06-10',
      receivedQty: 10,
      commissionRate: 5,
    });

    const raceResults = await Promise.allSettled([
      repo.recordConsignmentSale(ctx, {
        lotId: lot.id,
        qty: 7,
        salePrice: 1000,
        idempotencyKey: 'race-s1',
      }),
      repo.recordConsignmentSale(ctx, {
        lotId: lot.id,
        qty: 7,
        salePrice: 1000,
        idempotencyKey: 'race-s2',
      }),
    ]);
    const fulfilled = raceResults.filter((r) => r.status === 'fulfilled');
    const rejected = raceResults.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    // Record 2 units damaged + 1 unit returned -> invariant received(10) = sold(7) + returned(1) + damaged(2) + remaining(0)
    await repo.recordConsignmentDamage(ctx, {
      lotId: lot.id,
      qty: 2,
      reason: 'تلف أثناء النقل',
      idempotencyKey: 'dmg-1',
    });
    await repo.returnConsignmentToFarmer(ctx, {
      lotId: lot.id,
      qty: 1,
      idempotencyKey: 'ret-1',
    });

    const lotRow = await prisma.consignmentStockLot.findUniqueOrThrow({ where: { id: lot.id } });
    expect(Number(lotRow.receivedQty)).toBe(10);
    expect(Number(lotRow.soldQty)).toBe(7);
    expect(Number(lotRow.damagedQty)).toBe(2);
    expect(Number(lotRow.returnedQty)).toBe(1);
    expect(Number(lotRow.remainingQty)).toBe(0);
  });

  // =========================================================================
  // 4. Real PostgreSQL Backup Export + Mutation + Transactional Restore + Trial Balance Verification
  // =========================================================================
  it('4. Executes full server-side PostgreSQL backup export, deletes records, and performs transactional restore with safety snapshot and balanced Trial Balance', async () => {
    const adminToken = signServerToken({
      uid: 'u-admin',
      email: 'admin@ent.local',
      roleCode: 'super_admin',
      companyId: COMP,
      branchId: BR_1,
      authProvider: 'server_session',
    });

    // Create an invoice & review -> approve -> post
    await request(app)
      .post('/api/erp/invoices')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP)
      .send({
        id: 'inv-bak-1',
        refNo: 7701,
        entryNo: 7701,
        date: '2026-06-28',
        center: 'الوكالة',
        saleType: 'نقد',
        accountNo: 'SUP-ENT-1',
        supplierId: 'ent-sup-1',
        supplierName: 'مزارع أبو بشير',
        defaultItem: 'طماطم محمية',
        unit: 'سلة',
        isPending: false,
        isPosted: false,
        lockItem: true,
        commissionRate: 5,
        applyCommission: true,
        manualCommission: null,
        expenses: { bags: 100, labor: 50, gate: 0, cashAdvance: 0, guard: 0 },
        discounts: 150,
        paid: 0,
        cashboxId: 'ent-cb-1',
        currencyCode: 'YER',
        exchangeRate: 1,
        cashSales: [{ id: 'cs-bak-1', qty: 10, price: 3000 }],
        creditSales: [],
      });
    const revInvBak = await request(app).post('/api/erp/invoices/inv-bak-1/review').set('Authorization', `Bearer ${adminToken}`).set('x-company-id', COMP).send({});
    expect(revInvBak.status).toBe(200);
    const appInvBak = await request(app).post('/api/erp/invoices/inv-bak-1/approve').set('Authorization', `Bearer ${adminToken}`).set('x-company-id', COMP).send({});
    expect(appInvBak.status).toBe(200);
    const postInvBak = await request(app).post('/api/erp/invoices/inv-bak-1/post').set('Authorization', `Bearer ${adminToken}`).set('x-company-id', COMP).send({});
    expect(postInvBak.status).toBe(200);

    // Export full authoritative PG backup fromServer: true
    const createBak = await request(app)
      .post('/api/backup/create')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP)
      .send({ fromServer: true, passphrase: 'RestoreSecret#2026' });
    expect(createBak.status).toBe(201);
    expect(createBak.body.snapshot.counts.invoices).toBe(1);
    expect(createBak.body.snapshot.counts.journalEntries).toBe(1);

    // Mutate live DB (add extra supplier and unposted draft invoice)
    await request(app)
      .post('/api/erp/suppliers')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP)
      .send({
        id: 'ent-sup-temp',
        code: 'SUP-TEMP',
        name: 'مورد مؤقت قبل الاستعادة',
        openingBalance: 0,
      });
    expect(await prisma.farmerSupplier.count({ where: { companyId: COMP } })).toBe(2);

    // Restore from backup with applyToDatabase: true
    const restoreRes = await request(app)
      .post('/api/backup/restore')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP)
      .send({
        rawBackupJson: createBak.body.backupFileContent,
        passphrase: 'RestoreSecret#2026',
        applyToDatabase: true,
      });
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.ok).toBe(true);
    expect(restoreRes.body.safetyBackupId).toMatch(/^bak-prerestore-/);
    expect(restoreRes.body.verification.trialBalanceBalanced).toBe(true);
    expect(restoreRes.body.verification.counts.invoices).toBe(1);

    // Temporary supplier is gone; original invoice + posted JE restored 100%
    expect(await prisma.farmerSupplier.count({ where: { companyId: COMP } })).toBe(1);
    const safetyRow = await prisma.backupSnapshot.findUnique({ where: { id: restoreRes.body.safetyBackupId } });
    expect(safetyRow).toBeTruthy();
  });

  // =========================================================================
  // 5. Offline Sync Replay, Idempotency Deduplication & Version Conflict Resolution (409)
  // =========================================================================
  it('5. Handles offline sync replay idempotency, version conflict detection (409 -> conflict), forceRebase resolution, and persistent SyncAuditLog', async () => {
    const adminToken = signServerToken({
      uid: 'u-admin',
      email: 'admin@ent.local',
      roleCode: 'super_admin',
      companyId: COMP,
      branchId: BR_1,
      authProvider: 'server_session',
    });

    const baseInv = {
      id: 'inv-sync-1',
      refNo: 8801,
      entryNo: 8801,
      date: '2026-06-28',
      center: 'الوكالة',
      saleType: 'نقد',
      accountNo: 'SUP-ENT-1',
      supplierId: 'ent-sup-1',
      supplierName: 'مزارع أبو بشير',
      defaultItem: 'طماطم محمية',
      unit: 'سلة',
      isPending: false,
      isPosted: false,
      lockItem: true,
      commissionRate: 5,
      applyCommission: true,
      manualCommission: null,
      expenses: { bags: 0, labor: 0, gate: 0, cashAdvance: 0, guard: 0 },
      discounts: 0,
      paid: 0,
      cashboxId: 'ent-cb-1',
      currencyCode: 'YER',
      exchangeRate: 1,
      cashSales: [{ id: 'cs-sy-1', qty: 2, price: 1000 }],
      creditSales: [],
    };

    // Save v1 then v2 on server
    await request(app).post('/api/erp/invoices').set('Authorization', `Bearer ${adminToken}`).set('x-company-id', COMP).send(baseInv);
    await request(app)
      .post('/api/erp/invoices')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP)
      .send({ ...baseInv, notes: 'تعديل خادم v2' });

    // Offline client sends stale expectedVersion: 1 -> conflict recorded in SyncAuditLog
    const conflictReplay = await request(app)
      .post('/api/sync/replay')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP)
      .send({
        operations: [
          {
            id: 'op-stale-1',
            idempotencyKey: 'idem-stale-1',
            actionType: 'upsert',
            entityType: 'invoice',
            entityId: 'inv-sync-1',
            expectedVersion: 1,
            summary: 'محاولة مزامنة بإصدار قديم',
            payload: { ...baseInv, notes: 'تعديل محلي قديم' },
          },
        ],
      });
    expect(conflictReplay.status).toBe(200);
    expect(conflictReplay.body.results[0].status).toBe('conflict');
    expect(conflictReplay.body.results[0].serverVersion).toBe(2);

    // Resolve via forceRebase: true
    const rebaseReplay = await request(app)
      .post('/api/sync/replay')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP)
      .send({
        operations: [
          {
            id: 'op-rebase-1',
            idempotencyKey: 'idem-rebase-1',
            actionType: 'upsert',
            entityType: 'invoice',
            entityId: 'inv-sync-1',
            forceRebase: true,
            summary: 'حل التعارض وإعادة الترحيل',
            payload: { ...baseInv, notes: 'النسخة المعتمدة بعد الحل' },
          },
        ],
      });
    expect(rebaseReplay.status).toBe(200);
    expect(rebaseReplay.body.results[0].status).toBe('applied');

    // Replay same idempotencyKey -> deduplicated!
    const dupReplay = await request(app)
      .post('/api/sync/replay')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP)
      .send({
        operations: [
          {
            id: 'op-rebase-1-dup',
            idempotencyKey: 'idem-rebase-1',
            actionType: 'upsert',
            entityType: 'invoice',
            entityId: 'inv-sync-1',
            summary: 'إعادة إرسال مكررة',
            payload: baseInv,
          },
        ],
      });
    expect(dupReplay.status).toBe(200);
    expect(dupReplay.body.results[0].status).toBe('deduplicated');

    const logsRes = await request(app)
      .get('/api/sync/audit')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP);
    expect(logsRes.status).toBe(200);
    expect(logsRes.body.logs.length).toBeGreaterThanOrEqual(2);
  });

  // =========================================================================
  // 6. Full 16-Step End-to-End Business Acceptance Scenario + All 4 Financial Statements
  // =========================================================================
  it('6. Executes the 16-step Farmers Consignment + Dual Supplier/Customer + Fees + Advances (no double deduction) + Damage + Return + Settlement + 4 Financial Statements', async () => {
    const makerToken = signServerToken({
      uid: 'u-maker',
      email: 'maker@ent.local',
      roleCode: 'sales_entry',
      companyId: COMP,
      branchId: BR_1,
      authProvider: 'server_session',
    });
    const checkerToken = signServerToken({
      uid: 'u-checker',
      email: 'checker@ent.local',
      roleCode: 'agency_manager',
      companyId: COMP,
      branchId: BR_1,
      authProvider: 'server_session',
    });
    const acctToken = signServerToken({
      uid: 'u-acct',
      email: 'acct@ent.local',
      roleCode: 'senior_accountant',
      companyId: COMP,
      branchId: BR_1,
      authProvider: 'server_session',
    });

    // Step 1-2: Stock owned crates (for in-kind advance) & receive Consignment Lot from farmer
    await request(app)
      .post('/api/inventory/owned/movements')
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP)
      .send({
        warehouseId: 'ent-wh-1',
        itemId: 'ent-itm-crates',
        movementType: 'PURCHASE_IN',
        direction: 'IN',
        qty: 20,
        unitCost: 1000,
        date: '2026-06-20',
        idempotencyKey: 'e2e16-owned-crates',
      });

    const lotRes = await request(app)
      .post('/api/consignment/lots')
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP)
      .send({
        warehouseId: 'ent-wh-1',
        supplierId: 'ent-sup-1',
        itemId: 'ent-itm-tomato',
        lotCode: 'LOT-E2E-16',
        receivedDate: '2026-06-21',
        receivedQty: 100,
        commissionRate: 5,
      });
    expect(lotRes.status).toBe(201);
    const lotId = lotRes.body.id;

    // Step 3-4: Cash + Credit + Dual Customer (مورد عميل) + Fees invoice
    const supSync = await request(app)
      .post('/api/erp/suppliers')
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP)
      .send({
        id: 'ent-sup-1',
        code: 'SUP-ENT-1',
        name: 'مزارع أبو بشير',
        openingBalance: 0,
        isCustomer: true,
        subjectToFees: true,
        feeAmount: 100,
      });
    expect(supSync.status).toBe(200);
    const dualCustomerId = supSync.body.linkedCustomer.id;

    const invRes = await request(app)
      .post('/api/erp/invoices')
      .set('Authorization', `Bearer ${makerToken}`)
      .set('x-company-id', COMP)
      .send({
        id: 'inv-e2e16-1',
        refNo: 9001,
        entryNo: 9001,
        date: '2026-06-22',
        center: 'الوكالة',
        saleType: 'نقد',
        accountNo: 'SUP-ENT-1',
        supplierId: 'ent-sup-1',
        supplierName: 'مزارع أبو بشير',
        defaultItem: 'طماطم محمية',
        unit: 'سلة',
        isPending: false,
        isPosted: false,
        lockItem: true,
        commissionRate: 5,
        applyCommission: true,
        manualCommission: null,
        expenses: { bags: 200, labor: 100, gate: 0, cashAdvance: 0, guard: 0 },
        discounts: 300,
        paid: 0,
        cashboxId: 'ent-cb-1',
        currencyCode: 'YER',
        exchangeRate: 1,
        cashSales: [{ id: 'e2e16-cs-1', qty: 40, price: 2000 }], // 80,000
        creditSales: [
          {
            id: 'e2e16-cr-1',
            customerId: dualCustomerId,
            customerName: 'مزارع أبو بشير',
            qty: 20,
            price: 2000, // 40,000 + fees 2000 (100/qty or per_line=100; server preserves line fees=200)
            fees: 200,
          },
        ],
      });
    expect(invRes.status).toBe(200);

    // Approve & Post invoice (Maker=u-maker, Checker=u-checker)
    await request(app).post('/api/erp/invoices/inv-e2e16-1/review').set('Authorization', `Bearer ${checkerToken}`).set('x-company-id', COMP).send({});
    await request(app).post('/api/erp/invoices/inv-e2e16-1/approve').set('Authorization', `Bearer ${checkerToken}`).set('x-company-id', COMP).send({});
    const postInv = await request(app).post('/api/erp/invoices/inv-e2e16-1/post').set('Authorization', `Bearer ${checkerToken}`).set('x-company-id', COMP).send({});
    expect(postInv.status).toBe(200);

    // Step 5-7: Consignment Sale (60) + Damage (5) + Return remaining (35) => 60+5+35=100, remaining=0
    await request(app)
      .post('/api/consignment/sales')
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP)
      .send({ lotId, qty: 60, salePrice: 2000, idempotencyKey: 'e2e16-cs-sale' });
    await request(app)
      .post('/api/consignment/damage')
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP)
      .send({ lotId, qty: 5, reason: 'تلف عرض في السوق', idempotencyKey: 'e2e16-cs-dmg' });
    const retLot = await request(app)
      .post('/api/consignment/returns')
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP)
      .send({ lotId, qty: 35, idempotencyKey: 'e2e16-cs-ret' });
    expect(retLot.body.lotRemainingAfter).toBe(0);

    // Step 8-10: Farmer Cash Advance (5,000) + In-Kind Advance (3 crates @ 1,000 = 3,000)
    const cashAdv = await request(app)
      .post('/api/erp/advances')
      .set('Authorization', `Bearer ${acctToken}`)
      .set('x-company-id', COMP)
      .send({
        supplierId: 'ent-sup-1',
        advanceKind: 'cash',
        date: '2026-06-23',
        amount: 5000,
        cashboxId: 'ent-cb-1',
        notes: 'سلفة نقدية للمزارع',
      });
    expect(cashAdv.status).toBe(201);
    const cashAdvPost = await request(app)
      .post(`/api/erp/advances/${cashAdv.body.advance.id}/post`)
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP)
      .send({});
    expect(cashAdvPost.status).toBe(200);

    const kindAdv = await request(app)
      .post('/api/erp/advances')
      .set('Authorization', `Bearer ${acctToken}`)
      .set('x-company-id', COMP)
      .send({
        supplierId: 'ent-sup-1',
        advanceKind: 'in_kind',
        date: '2026-06-23',
        itemId: 'ent-itm-crates',
        qty: 3,
        unitCost: 1000,
        amount: 3000,
        notes: 'سلفة عينية صناديق',
      });
    expect(kindAdv.status).toBe(201);
    const kindAdvPost = await request(app)
      .post(`/api/erp/advances/${kindAdv.body.advance.id}/post`)
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP)
      .send({});
    expect(kindAdvPost.status).toBe(200);

    // Collect dual customer credit invoice (40,200) into cashbox via Receipt Voucher before final farmer settlement
    const custRcv = await request(app)
      .post('/api/erp/vouchers/batch')
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP)
      .send({
        lines: [
          {
            id: 'v-e2e16-rcv',
            voucherNo: 9010,
            date: '2026-06-24',
            type: 'receipt',
            partyKind: 'customer',
            partyId: dualCustomerId,
            partyName: 'مزارع أبو بشير',
            cashboxId: 'ent-cb-1',
            amount: 40200,
            currencyCode: 'YER',
            exchangeRate: 1,
            notes: 'تحصيل ذمة مزارع أبو بشير (مورد عميل)',
          },
        ],
      });
    expect(custRcv.status).toBe(201);

    // Step 11-14: Settlement paying remaining invoice net while offsetting both open advances without double deduction
    // Gross=120,000, 5% comm=6,000, expenses=300, discounts=300 => netPayable=113,400
    const stRes = await request(app)
      .post('/api/erp/settlements')
      .set('Authorization', `Bearer ${acctToken}`)
      .set('x-company-id', COMP)
      .send({
        date: '2026-06-25',
        supplierId: 'ent-sup-1',
        supplierName: 'مزارع أبو بشير',
        allocations: [
          {
            invoiceId: 'inv-e2e16-1',
            refNo: 9001,
            date: '2026-06-22',
            invoiceNet: 113400,
            previouslySettled: 0,
            remainingBefore: 113400,
            allocateAmount: 113400,
          },
        ],
        totalAllocated: 113400,
        paidAmount: 105400, // 113,400 - (5,000 + 3,000) advances offset cleanly
        paymentMethod: 'cash',
        cashboxId: 'ent-cb-1',
        currencyCode: 'YER',
        exchangeRate: 1,
        notes: 'تسوية شاملة مع مقاصة السلف دون خصم مزدوج',
      });
    expect(stRes.status).toBe(201);
    const setId = stRes.body.settlement.id;

    await request(app).post(`/api/erp/settlements/${setId}/review`).set('Authorization', `Bearer ${checkerToken}`).set('x-company-id', COMP).send({});
    await request(app).post(`/api/erp/settlements/${setId}/approve`).set('Authorization', `Bearer ${checkerToken}`).set('x-company-id', COMP).send({});
    const stPost = await request(app)
      .post(`/api/erp/settlements/${setId}/post`)
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP)
      .send({
        advanceIdsToOffset: [cashAdv.body.advance.id, kindAdv.body.advance.id],
      });
    expect(stPost.status).toBe(200);
    expect(stPost.body.settlement.status).toBe('posted');

    // Confirm both advances are now 'settled' (reconciled cleanly without double deduction!)
    const advAfterRes = await request(app)
      .get('/api/erp/advances')
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP);
    expect(advAfterRes.status).toBe(200);
    expect(advAfterRes.body.advances.every((a: { status: string }) => a.status === 'settled')).toBe(true);

    // Step 15-16: Fetch workspace & compute all 4 Financial Statements
    const wsRes = await request(app)
      .get('/api/erp/workspace')
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP);
    expect(wsRes.status).toBe(200);
    const ws = wsRes.body.workspace;

    const fsRes = await request(app)
      .post('/api/accounting/financial-statements')
      .set('Authorization', `Bearer ${checkerToken}`)
      .set('x-company-id', COMP)
      .send({
        accounts: ws.chartAccounts,
        invoices: ws.invoices,
        vouchers: ws.vouchers,
        suppliers: ws.suppliers,
        customers: ws.customers,
        brokers: ws.brokers,
        cashboxes: ws.cashboxes,
        journalEntries: ws.journalEntries,
        transfers: ws.cashboxTransfers,
        settlements: ws.settlements,
      });
    expect(fsRes.status).toBe(200);
    const bundle = fsRes.body as ReturnType<typeof computeFinancialStatements>;
    expect(bundle.isBalanced).toBe(true);
    expect(bundle.totalPeriodDebit).toBeGreaterThan(0);
    expect(bundle.totalPeriodCredit).toBe(bundle.totalPeriodDebit);
    expect(bundle.incomeStatement.totalRevenues).toBeGreaterThan(0);
    expect(Math.abs(bundle.balanceSheet.equationDifference)).toBeLessThan(0.05);
    expect(typeof bundle.cashFlowStatement.endingCashBalance).toBe('number');
    expect(Math.abs(bundle.cashFlowStatement.reconciliationDiff)).toBeLessThan(0.05);
  });
});
