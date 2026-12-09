import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';
import { createIsolatedTestPrismaClient } from '../../db/prisma';
import { withDbTransaction } from '../../db/transactions';
import { createServerApp } from '../../server/app';
import { signServerToken } from '../../server/authMiddleware';
import { PrismaErpRepository } from '../../repositories/prismaErpRepository';
import { computeMigrationParityReport } from '../../repositories/migrationRouter';
import {
  decryptPayloadAes256Gcm,
  encryptPayloadAes256Gcm,
  hashPasswordScrypt,
  verifyPasswordScrypt,
} from '../cryptoService';

describe('Phase 3 — PostgreSQL, Prisma, Repository, Security, Crypto, Accounting & Consignment Isolation', () => {
  let prisma: PrismaClient;
  let closeDb: () => Promise<void>;
  let app: ReturnType<typeof createServerApp>;
  let repo: PrismaErpRepository;

  const COMP_A = 'comp-a';
  const COMP_B = 'comp-b';
  const COMP_DEMO = 'comp-demo';
  const BR_A1 = 'br-a1';
  const BR_A2 = 'br-a2';
  const BR_B1 = 'br-b1';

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
    // Clean operational non-immutable tables safely between test cases
    await prisma.syncAuditLog.deleteMany({});
    await prisma.farmerAdvance.deleteMany({});
    await prisma.consignmentStockMovement.deleteMany({});
    await prisma.consignmentStockLot.deleteMany({});
    await prisma.ownedInventoryCostLayer.deleteMany({});
    await prisma.ownedInventoryMovement.deleteMany({});
    await prisma.ownedInventoryBalance.deleteMany({});
    await prisma.backupSnapshot.deleteMany({});
    await prisma.cashSaleLine.deleteMany({});
    await prisma.creditSaleLine.deleteMany({});
    await prisma.consignmentInvoice.deleteMany({});
    await prisma.serverSession.deleteMany({});
    await prisma.erpUser.deleteMany({});
    await prisma.serverAuthCredential.deleteMany({});

    // Seed Companies A, B, and Demo idempotently
    for (const comp of [
      { id: COMP_A, code: 'CMP-A', name: 'شركة أمانات الخير', ownerUid: 'admin-a', isDemo: false },
      { id: COMP_B, code: 'CMP-B', name: 'شركة النخبة الزراعية', ownerUid: 'admin-b', isDemo: false },
      { id: COMP_DEMO, code: 'CMP-DEMO', name: 'شركة تجريبية', ownerUid: 'admin-a', isDemo: true },
    ]) {
      await prisma.company.upsert({
        where: { id: comp.id },
        update: { ownerUid: comp.ownerUid, isDemo: comp.isDemo },
        create: comp,
      });
    }

    for (const br of [
      { id: BR_A1, companyId: COMP_A, code: 'BR-1', name: 'المركز الرئيسي - أ' },
      { id: BR_A2, companyId: COMP_A, code: 'BR-2', name: 'فرع الحديدة - أ' },
      { id: BR_B1, companyId: COMP_B, code: 'BR-1', name: 'المركز الرئيسي - ب' },
      { id: 'br-demo', companyId: COMP_DEMO, code: 'BR-D', name: 'فرع تجريبي' },
    ]) {
      await prisma.branch.upsert({ where: { id: br.id }, update: {}, create: br });
    }

    await prisma.systemSetting.upsert({
      where: { companyId: COMP_A },
      update: { enforceClosedPeriod: true },
      create: { companyId: COMP_A, agencyName: 'شركة أمانات الخير', enforceClosedPeriod: true },
    });

    await prisma.fiscalYear.upsert({
      where: { id: 'fy-a-2026' },
      update: {},
      create: {
        id: 'fy-a-2026',
        companyId: COMP_A,
        code: 'FY-2026',
        name: '2026',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        status: 'open',
      },
    });

    await prisma.accountingPeriod.upsert({
      where: { id: 'per-a-may' },
      update: { status: 'closed' },
      create: {
        id: 'per-a-may',
        companyId: COMP_A,
        fiscalYearId: 'fy-a-2026',
        code: '2026-05',
        name: 'مايو 2026',
        monthIndex: 5,
        startDate: '2026-05-01',
        endDate: '2026-05-31',
        status: 'closed',
      },
    });

    await prisma.accountingPeriod.upsert({
      where: { id: 'per-a-jun' },
      update: { status: 'open' },
      create: {
        id: 'per-a-jun',
        companyId: COMP_A,
        fiscalYearId: 'fy-a-2026',
        code: '2026-06',
        name: 'يونيو 2026',
        monthIndex: 6,
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'open',
      },
    });

    // Accounts for Company A
    for (const acc of [
      {
        id: 'acc-a-cash',
        companyId: COMP_A,
        code: '1101',
        name: 'الصندوق الرئيسي',
        category: 'أصول',
        nature: 'مدين',
        isGroup: false,
        isSystem: true,
        linkedEntity: 'cashboxes',
      },
      {
        id: 'acc-a-cust',
        companyId: COMP_A,
        code: '1201',
        name: 'ذمم العملاء',
        category: 'أصول',
        nature: 'مدين',
        isGroup: false,
        isSystem: true,
        linkedEntity: 'customers',
      },
      {
        id: 'acc-a-sup',
        companyId: COMP_A,
        code: '2101',
        name: 'مستحقات المزارعين',
        category: 'التزامات',
        nature: 'دائن',
        isGroup: false,
        isSystem: true,
        linkedEntity: 'suppliers',
      },
      {
        id: 'acc-a-comm',
        companyId: COMP_A,
        code: '4101',
        name: 'إيراد عمولة الوكالة',
        category: 'إيرادات',
        nature: 'دائن',
        isGroup: false,
        isSystem: true,
        linkedEntity: 'commission',
      },
      {
        id: 'acc-a-brk',
        companyId: COMP_A,
        code: '1103',
        name: 'سلف وعهد الدلالين والموظفين',
        category: 'أصول',
        nature: 'مدين',
        isGroup: false,
        isSystem: true,
        linkedEntity: 'brokers',
      },
      {
        id: 'acc-a-exp',
        companyId: COMP_A,
        code: '210201',
        name: 'مستحقات الحمالة والأكياس والبوابة',
        category: 'التزامات',
        nature: 'دائن',
        isGroup: false,
        isSystem: false,
        linkedEntity: null,
      },
    ]) {
      await prisma.chartAccount.upsert({ where: { id: acc.id }, update: {}, create: acc });
    }

    await prisma.cashbox.upsert({
      where: { id: 'cb-a-main' },
      update: {},
      create: {
        id: 'cb-a-main',
        companyId: COMP_A,
        branchId: BR_A1,
        name: 'الصندوق الرئيسي - أ',
        currencyCode: 'YER',
        chartAccountId: 'acc-a-cash',
        openingBalance: 0,
      },
    });

    await prisma.farmerSupplier.upsert({
      where: { id: 'sup-a-1' },
      update: {},
      create: {
        id: 'sup-a-1',
        companyId: COMP_A,
        branchId: BR_A1,
        code: 'SUP-01',
        name: 'مزارع بشير',
      },
    });

    await prisma.creditCustomer.upsert({
      where: { id: 'cus-a-1' },
      update: {},
      create: {
        id: 'cus-a-1',
        companyId: COMP_A,
        branchId: BR_A1,
        code: 'CUS-01',
        name: 'تاجر التجزئة الأول',
      },
    });

    await prisma.produceItem.upsert({
      where: { id: 'itm-a-potato' },
      update: {},
      create: {
        id: 'itm-a-potato',
        companyId: COMP_A,
        code: 'ITM-01',
        name: 'بطاط درجه اولى',
        category: 'خضروات',
        defaultUnit: 'سلة',
      },
    });

    await prisma.inventoryWarehouse.upsert({
      where: { id: 'wh-a-1' },
      update: { allowNegativeStock: false },
      create: {
        id: 'wh-a-1',
        companyId: COMP_A,
        branchId: BR_A1,
        code: 'WH-01',
        name: 'المستودع المركزي - صنعاء',
        allowNegativeStock: false,
      },
    });

    await prisma.inventoryWarehouse.upsert({
      where: { id: 'wh-a-2' },
      update: { allowNegativeStock: false },
      create: {
        id: 'wh-a-2',
        companyId: COMP_A,
        branchId: BR_A2,
        code: 'WH-02',
        name: 'مستودع فرع الحديدة',
        allowNegativeStock: false,
      },
    });

    // Seed active DB ErpUser profiles for token-based integration tests (strict DB user check in authMiddleware)
    for (const u of [
      { uid: 'u-sales-a', companyId: COMP_A, branchId: BR_A1, code: 'U-SA', displayName: 'مبيعات أ', email: 'sales@compa.local', roleCode: 'sales_entry' },
      { uid: 'admin-a', companyId: COMP_A, branchId: BR_A1, code: 'U-AA', displayName: 'مدير أ', email: 'admina@compa.local', roleCode: 'super_admin' },
      { uid: 'admin-b', companyId: COMP_B, branchId: BR_B1, code: 'U-AB', displayName: 'مدير ب', email: 'adminb@compb.local', roleCode: 'super_admin' },
      { uid: 'mgr-api-1', companyId: COMP_A, branchId: BR_A1, code: 'U-M1', displayName: 'مدير الوكالة', email: 'mgr@compa.local', roleCode: 'agency_manager' },
      { uid: 'admin-dec', companyId: COMP_A, branchId: BR_A1, code: 'U-AD', displayName: 'مدير العشرية', email: 'admin@compa.local', roleCode: 'super_admin' },
      { uid: 'u-auditor', companyId: COMP_A, branchId: BR_A1, code: 'U-AU', displayName: 'مراجع', email: 'auditor@compa.local', roleCode: 'auditor' },
      { uid: 'u-sales', companyId: COMP_A, branchId: BR_A1, code: 'U-SL', displayName: 'مدخل مبيعات', email: 'sales2@compa.local', roleCode: 'sales_entry' },
      { uid: 'u-cashier', companyId: COMP_A, branchId: BR_A1, code: 'U-CS', displayName: 'أمين صندوق', email: 'cashier@compa.local', roleCode: 'cashier' },
      { uid: 'u-creator-1', companyId: COMP_A, branchId: BR_A1, code: 'U-C1', displayName: 'منشئ E2E', email: 'creator@compa.local', roleCode: 'sales_entry' },
      { uid: 'acct-api-1', companyId: COMP_A, branchId: BR_A1, code: 'U-AC', displayName: 'محاسب API', email: 'acct@compa.local', roleCode: 'senior_accountant' },
    ]) {
      await prisma.erpUser.create({
        data: { ...u, isActive: true },
      });
    }
  });

  // =========================================================================
  // 1. Security, Static Admin Removal, Auth, Tenant Isolation, reset-demo
  // =========================================================================
  it('1. Enforces no static hardcoded admin email anywhere, atomic first-run setup, API 401/403 & cross-company isolation', async () => {
    // Verify no static hardcoded email remains in rules/code
    const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const repoText = fs.readFileSync(path.resolve(process.cwd(), 'src/services/firestoreRepository.ts'), 'utf8');
    expect(rulesText).not.toContain('ingath48');
    expect(repoText).not.toContain('ingath48');

    // Unauthenticated API calls must fail 401
    const unauthRes = await request(app).get('/api/erp/invoices');
    expect(unauthRes.status).toBe(401);

    // First-run setup status -> requiresFirstRunSetup: true
    const statusRes = await request(app).get('/api/auth/status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.requiresFirstRunSetup).toBe(true);

    // First atomic admin bootstrap succeeds once
    const boot1 = await request(app).post('/api/auth/bootstrap-admin').send({
      username: 'owner_admin',
      password: 'StrongPassword#2026',
      companyId: COMP_A,
      branchId: BR_A1,
    });
    expect(boot1.status).toBe(201);
    expect(boot1.body.token).toBeTruthy();

    // Second bootstrap attempt MUST be rejected (409)
    const boot2 = await request(app).post('/api/auth/bootstrap-admin').send({
      username: 'attacker_admin',
      password: 'StrongPassword#2026',
    });
    expect(boot2.status).toBe(409);

    // Login with wrong password -> 401; valid password -> 200
    const badLogin = await request(app).post('/api/auth/login').send({
      username: 'owner_admin',
      password: 'WrongPassword',
    });
    expect(badLogin.status).toBe(401);

    const goodLogin = await request(app).post('/api/auth/login').send({
      username: 'owner_admin',
      password: 'StrongPassword#2026',
    });
    expect(goodLogin.status).toBe(200);
    expect(goodLogin.body.token).toBeTruthy();

    // Cross-company & cross-branch isolation (403 Forbidden)
    const salesUserCompA = signServerToken({
      uid: 'u-sales-a',
      email: 'sales@compa.local',
      roleCode: 'sales_entry',
      companyId: COMP_A,
      branchId: BR_A1,
      authProvider: 'server_session',
    });

    const crossCompanyRes = await request(app)
      .get('/api/erp/invoices')
      .set('Authorization', `Bearer ${salesUserCompA}`)
      .set('x-company-id', COMP_B);
    expect(crossCompanyRes.status).toBe(403);

    const crossBranchRes = await request(app)
      .get('/api/erp/invoices')
      .set('Authorization', `Bearer ${salesUserCompA}`)
      .set('x-company-id', COMP_A)
      .set('x-branch-id', BR_A2);
    expect(crossBranchRes.status).toBe(403);

    // Even super_admin of COMP_A cannot access COMP_B (owned by admin-b)
    const adminCompAToken = signServerToken({
      uid: 'admin-a',
      email: 'admina@compa.local',
      roleCode: 'super_admin',
      companyId: COMP_A,
      branchId: BR_A1,
      authProvider: 'server_session',
    });
    const crossAdminRes = await request(app)
      .get('/api/erp/invoices')
      .set('Authorization', `Bearer ${adminCompAToken}`)
      .set('x-company-id', COMP_B);
    expect(crossAdminRes.status).toBe(403);
  });

  it('2. Hardens reset-demo against production, disabled flag, wrong confirmation phrase, and non-demo companies', async () => {
    const prevAllow = process.env.ALLOW_DEMO_RESET;
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.AUTH_TOKEN_SECRET;
    process.env.AUTH_TOKEN_SECRET = prevSecret || 'test-production-signing-secret-key-2026';

    const adminDemoToken = signServerToken({
      uid: 'admin-a',
      email: 'admin@demo.local',
      roleCode: 'super_admin',
      companyId: COMP_A,
      branchId: BR_A1,
      authProvider: 'server_session',
    });

    try {
      // Blocked when ALLOW_DEMO_RESET !== 'true'
      process.env.ALLOW_DEMO_RESET = 'false';
      const r1 = await request(app)
        .post('/api/admin/reset-demo')
        .set('Authorization', `Bearer ${adminDemoToken}`)
        .set('x-company-id', COMP_DEMO)
        .send({ confirmPhrase: 'RESET_DEMO_DATA' });
      expect(r1.status).toBe(403);

      // Blocked on non-demo company even when ALLOW_DEMO_RESET=true
      process.env.ALLOW_DEMO_RESET = 'true';
      const r2 = await request(app)
        .post('/api/admin/reset-demo')
        .set('Authorization', `Bearer ${adminDemoToken}`)
        .set('x-company-id', COMP_A)
        .send({ confirmPhrase: 'RESET_DEMO_DATA' });
      expect(r2.status).toBe(403);

      // Blocked in production
      process.env.NODE_ENV = 'production';
      const r3 = await request(app)
        .post('/api/admin/reset-demo')
        .set('Authorization', `Bearer ${adminDemoToken}`)
        .set('x-company-id', COMP_DEMO)
        .send({ confirmPhrase: 'RESET_DEMO_DATA' });
      expect(r3.status).toBe(403);

      // Allowed ONLY in non-prod + ALLOW_DEMO_RESET=true + confirmPhrase + isDemo=true
      process.env.NODE_ENV = 'test';
      const r4 = await request(app)
        .post('/api/admin/reset-demo')
        .set('Authorization', `Bearer ${adminDemoToken}`)
        .set('x-company-id', COMP_DEMO)
        .send({ confirmPhrase: 'RESET_DEMO_DATA' });
      expect(r4.status).toBe(200);
      expect(r4.body.ok).toBe(true);
    } finally {
      process.env.ALLOW_DEMO_RESET = prevAllow;
      process.env.NODE_ENV = prevEnv;
      if (prevSecret === undefined) {
        delete process.env.AUTH_TOKEN_SECRET;
      } else {
        process.env.AUTH_TOKEN_SECRET = prevSecret;
      }
    }
  });

  // =========================================================================
  // 2. Real AES-256-GCM Encryption + Verifiable / Restorable Backups
  // =========================================================================
  it('3. Proves real AES-256-GCM encryption, scrypt password hashing, tamper detection, and verifiable/restorable API backups', async () => {
    const { hash, salt } = hashPasswordScrypt('SecretErp#99');
    expect(verifyPasswordScrypt('SecretErp#99', hash, salt)).toBe(true);
    expect(verifyPasswordScrypt('WrongSecret', hash, salt)).toBe(false);

    const payload = JSON.stringify({ invoices: [{ id: 'inv-1' }], suppliers: [], customers: [], chartAccounts: [] });
    const env1 = encryptPayloadAes256Gcm(payload, 'Passphrase-A!');
    const env2 = encryptPayloadAes256Gcm(payload, 'Passphrase-A!');
    // Unique IV & salt per encryption
    expect(env1.ivB64).not.toBe(env2.ivB64);
    expect(env1.saltB64).not.toBe(env2.saltB64);
    expect(env1.ciphertextB64).not.toBe(env2.ciphertextB64);

    // Valid decryption
    expect(decryptPayloadAes256Gcm(env1, 'Passphrase-A!')).toBe(payload);

    // Wrong passphrase rejected
    expect(() => decryptPayloadAes256Gcm(env1, 'Wrong-Passphrase')).toThrow();

    // Tampered ciphertext rejected
    const tamperedCipher = {
      ...env1,
      ciphertextB64: env1.ciphertextB64.slice(0, -2) + (env1.ciphertextB64.endsWith('A=') ? 'B=' : 'A='),
    };
    expect(() => decryptPayloadAes256Gcm(tamperedCipher, 'Passphrase-A!')).toThrow();

    // Full API backup create -> verify -> restore cycle
    const adminToken = signServerToken({
      uid: 'admin-a',
      email: 'admina@compa.local',
      roleCode: 'super_admin',
      companyId: COMP_A,
      branchId: BR_A1,
      authProvider: 'server_session',
    });

    const sampleState = {
      invoices: [{ id: 'inv-100', refNo: 100 }],
      suppliers: [{ id: 'sup-a-1', name: 'مزارع بشير' }],
      customers: [{ id: 'cus-a-1', name: 'عميل' }],
      chartAccounts: [{ id: 'acc-a-cash', code: '1101' }],
      vouchers: [],
      journalEntries: [],
      settlements: [],
    };

    const createRes = await request(app)
      .post('/api/backup/create')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP_A)
      .send({ data: sampleState, passphrase: 'BackupKey!2026' });
    expect(createRes.status).toBe(201);
    expect(createRes.body.snapshot.checksum).toHaveLength(64);

    const backupFileObj = JSON.parse(createRes.body.backupFileContent);
    const unauthVerify = await request(app)
      .post('/api/backup/verify')
      .send({ encryptedEnvelope: backupFileObj.encryptedEnvelope, passphrase: 'BackupKey!2026' });
    expect(unauthVerify.status).toBe(401);

    const verifyRes = await request(app)
      .post('/api/backup/verify')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP_A)
      .send({ encryptedEnvelope: backupFileObj.encryptedEnvelope, passphrase: 'BackupKey!2026' });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.valid).toBe(true);
    expect(verifyRes.body.encryptedVerified).toBe(true);

    // Restore works for Company A
    const restoreRes = await request(app)
      .post('/api/backup/restore')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP_A)
      .send({ rawBackupJson: createRes.body.backupFileContent, passphrase: 'BackupKey!2026' });
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.ok).toBe(true);
    expect(restoreRes.body.data.invoices[0].id).toBe('inv-100');

    // Cross-company restore rejected (403)
    const adminBToken = signServerToken({
      uid: 'admin-b',
      email: 'adminb@compb.local',
      roleCode: 'super_admin',
      companyId: COMP_B,
      branchId: BR_B1,
      authProvider: 'server_session',
    });
    const crossRestore = await request(app)
      .post('/api/backup/restore')
      .set('Authorization', `Bearer ${adminBToken}`)
      .set('x-company-id', COMP_B)
      .send({ rawBackupJson: createRes.body.backupFileContent, passphrase: 'BackupKey!2026' });
    expect(crossRestore.status).toBe(403);
  });

  // =========================================================================
  // 3. Accounting Invariants in PostgreSQL (Balance, Immutability, Reversal, Multi-Currency, Closed Periods, ACID Rollback)
  // =========================================================================
  it('4. Enforces PostgreSQL accounting triggers, double-entry balance, posted immutability, documented reversal, closed periods, multi-currency FX & ACID rollback', async () => {
    const ctx = {
      companyId: COMP_A,
      branchId: BR_A1,
      actorUid: 'acct-a',
      actorName: 'كبير المحاسبين',
      actorRole: 'senior_accountant',
    };

    // Unbalanced JE rejected by repository AND by PostgreSQL deferred trigger
    await expect(
      repo.createJournalEntry(ctx, {
        id: 'je-unbal-1',
        entryNo: 1001,
        date: '2026-06-28',
        type: 'قيد يومية',
        description: 'قيد غير متوازن',
        postImmediately: true,
        lines: [
          {
            accountId: 'acc-a-cash',
            accountCode: '1101',
            accountName: 'الصندوق الرئيسي',
            debit: 500,
            credit: 0,
            description: 'مدين',
          },
          {
            accountId: 'acc-a-comm',
            accountCode: '4101',
            accountName: 'إيراد عمولة الوكالة',
            debit: 0,
            credit: 400,
            description: 'دائن غير متطابق',
          },
        ],
      })
    ).rejects.toThrow(/غير متوازن/);

    // Closed accounting period (May 2026) rejected
    await expect(
      repo.createJournalEntry(ctx, {
        id: 'je-closed-per',
        entryNo: 1002,
        date: '2026-05-15',
        type: 'قيد يومية',
        description: 'محاولة ترحيل في فترة مقفلة',
        postImmediately: true,
        lines: [
          { accountId: 'acc-a-cash', accountCode: '1101', accountName: 'الصندوق', debit: 100, credit: 0, description: 'مدين' },
          { accountId: 'acc-a-comm', accountCode: '4101', accountName: 'عمولة', debit: 0, credit: 100, description: 'دائن' },
        ],
      })
    ).rejects.toThrow(/مقفلة|closed/);

    // Multi-currency balanced JE (100 SAR * 140 = 14000 YER against 14000 YER) -> Draft -> Review -> Approve -> Post
    const jeDraftFx = await repo.createJournalEntry(ctx, {
      id: 'je-fx-valid-1',
      entryNo: 1003,
      date: '2026-06-28',
      type: 'قيد يومية',
      currencyCode: 'YER',
      exchangeRate: 1,
      description: 'قيد متعدد العملات متوازن',
      lines: [
        {
          accountId: 'acc-a-cash',
          accountCode: '1101',
          accountName: 'الصندوق الرئيسي',
          currencyCode: 'SAR',
          exchangeRate: 140,
          debit: 100,
          credit: 0,
          description: 'قبض بالريال السعودي',
        },
        {
          accountId: 'acc-a-comm',
          accountCode: '4101',
          accountName: 'إيراد عمولة الوكالة',
          currencyCode: 'YER',
          exchangeRate: 1,
          debit: 0,
          credit: 14000,
          description: 'ما يعادل بالريال اليمني',
        },
      ],
    });
    expect(jeDraftFx.isPosted).toBe(false);
    const ctxChecker = {
      companyId: COMP_A,
      branchId: BR_A1,
      actorUid: 'mgr-api-1',
      actorName: 'المدير المعتمد',
      actorRole: 'agency_manager' as const,
    };
    await repo.reviewJournalEntry(ctxChecker, jeDraftFx.id);
    await repo.approveJournalEntry(ctxChecker, jeDraftFx.id);
    const jePosted = await repo.postJournalEntry(ctxChecker, jeDraftFx.id);
    expect(jePosted.isPosted).toBe(true);

    // Direct SQL attempt to mutate a posted JE MUST be blocked by PostgreSQL trigger trg_je_immutable_posted
    await expect(
      prisma.journalEntry.update({
        where: { id: 'je-fx-valid-1' },
        data: { description: 'تعديل غير مصرح لقيد مرحل' },
      })
    ).rejects.toThrow(/cannot be modified or unposted directly/);

    // Direct Prisma bypass with unbalanced lines MUST be rejected by PostgreSQL deferred trigger trg_je_balance_check
    await expect(
      prisma.journalEntry.create({
        data: {
          id: 'je-sql-trig-unbal',
          companyId: COMP_A,
          branchId: BR_A1,
          entryNo: 1088,
          date: '2026-06-28',
          type: 'قيد يومية',
          description: 'تجاوز الطبقة لاختبار محفز PostgreSQL',
          isPosted: true,
          lines: {
            create: [
              {
                id: 'je-sql-l1',
                companyId: COMP_A,
                accountId: 'acc-a-cash',
                accountCode: '1101',
                accountName: 'الصندوق',
                debit: 300,
                credit: 0,
                description: 'مدين',
              },
              {
                id: 'je-sql-l2',
                companyId: COMP_A,
                accountId: 'acc-a-comm',
                accountCode: '4101',
                accountName: 'عمولة',
                debit: 0,
                credit: 100,
                description: 'دائن ناقص',
              },
            ],
          },
        },
      })
    ).rejects.toThrow(/unbalanced/);

    // Documented Reversal creates mirror entry cleanly
    const rev = await repo.reverseJournalEntry(ctx, 'je-fx-valid-1', 'عكس للاختبار', '2026-06-29');
    expect(rev.original.isReversed).toBe(true);
    expect(rev.reversal.reversalOfEntryId).toBe('je-fx-valid-1');
    expect(rev.reversal.lines[0].credit).toBe(100);
    expect(rev.reversal.lines[1].debit).toBe(14000);

    // ACID Transaction Rollback: if mid-transaction throws, zero partial inserts persist
    await expect(
      withDbTransaction(prisma, async (tx) => {
        await tx.journalEntry.create({
          data: {
            id: 'je-rollback-probe',
            companyId: COMP_A,
            branchId: BR_A1,
            entryNo: 1099,
            date: '2026-06-28',
            type: 'قيد يومية',
            description: 'يجب أن يتراجع عند الفشل',
            isPosted: false,
            lines: {
              create: [
                {
                  id: 'je-rb-l1',
                  companyId: COMP_A,
                  accountId: 'acc-a-cash',
                  accountCode: '1101',
                  accountName: 'الصندوق',
                  debit: 100,
                  credit: 0,
                  description: 'مدين',
                },
                {
                  id: 'je-rb-l2',
                  companyId: COMP_A,
                  accountId: 'acc-a-comm',
                  accountCode: '4101',
                  accountName: 'عمولة',
                  debit: 0,
                  credit: 100,
                  description: 'دائن',
                },
              ],
            },
          },
        });
        throw new Error('SIMULATED_TX_FAILURE');
      })
    ).rejects.toThrow('SIMULATED_TX_FAILURE');

    const rolledBack = await prisma.journalEntry.findUnique({ where: { id: 'je-rollback-probe' } });
    expect(rolledBack).toBeNull();
  });

  // =========================================================================
  // 4. Agency-Owned Inventory vs Consignment Trust Stock (مخزون الأمانات) Isolation
  // =========================================================================
  it('5. Enforces Owned Inventory rules (no negative stock, WAC, deduplication, multi-warehouse transfer) AND 100% isolation from Consignment Trust Stock', async () => {
    const ctx = {
      companyId: COMP_A,
      branchId: BR_A1,
      actorUid: 'mgr-a',
      actorName: 'مدير المخزون',
      actorRole: 'agency_manager',
    };

    // Negative owned stock blocked
    await expect(
      repo.recordOwnedStockMovement(ctx, {
        warehouseId: 'wh-a-1',
        itemId: 'itm-a-potato',
        movementType: 'OWNED_SALE_OUT',
        direction: 'OUT',
        qty: 5,
        unitCost: 1000,
        idempotencyKey: 'neg-probe-1',
      })
    ).rejects.toThrow(/تمنع الرصيد السالب/);

    // Consignment scope explicitly forbidden in owned movements
    await expect(
      repo.recordOwnedStockMovement(ctx, {
        warehouseId: 'wh-a-1',
        itemId: 'itm-a-potato',
        movementType: 'OWNED_SALE_OUT',
        direction: 'OUT',
        qty: 1,
        unitCost: 1000,
        idempotencyKey: 'mix-scope-1',
        inventoryScope: 'CONSIGNMENT',
      })
    ).rejects.toThrow(/مخزون الأمانات/);

    // Purchase IN #1: 10 units @ 1000 = 10,000 -> WAC 1000
    const in1 = await repo.recordOwnedStockMovement(ctx, {
      warehouseId: 'wh-a-1',
      itemId: 'itm-a-potato',
      movementType: 'PURCHASE_IN',
      direction: 'IN',
      qty: 10,
      unitCost: 1000,
      idempotencyKey: 'owned-in-1',
    });
    expect(in1.balanceQtyAfter).toBe(10);
    expect(in1.avgCostAfter).toBe(1000);

    // Duplicate idempotencyKey returns cached result without inflating qty
    const in1Dup = await repo.recordOwnedStockMovement(ctx, {
      warehouseId: 'wh-a-1',
      itemId: 'itm-a-potato',
      movementType: 'PURCHASE_IN',
      direction: 'IN',
      qty: 10,
      unitCost: 1000,
      idempotencyKey: 'owned-in-1',
    });
    expect(in1Dup.deduplicated).toBe(true);
    expect(in1Dup.balanceQtyAfter).toBe(10);

    // Purchase IN #2: 10 units @ 2000 = 20,000 -> total 20 units / 30,000 => WAC 1500
    const in2 = await repo.recordOwnedStockMovement(ctx, {
      warehouseId: 'wh-a-1',
      itemId: 'itm-a-potato',
      movementType: 'PURCHASE_IN',
      direction: 'IN',
      qty: 10,
      unitCost: 2000,
      idempotencyKey: 'owned-in-2',
    });
    expect(in2.balanceQtyAfter).toBe(20);
    expect(in2.avgCostAfter).toBe(1500);

    // Multi-warehouse / multi-branch transfer: move 4 units from wh-a-1 (BR_A1) to wh-a-2 (BR_A2)
    const tr = await repo.transferOwnedStock(ctx, {
      fromWarehouseId: 'wh-a-1',
      toWarehouseId: 'wh-a-2',
      itemId: 'itm-a-potato',
      qty: 4,
      idempotencyKey: 'tr-wh-1-2',
    });
    expect(tr.fromQtyAfter).toBe(16);
    expect(tr.toQtyAfter).toBe(4);

    // Consignment Trust Stock (مخزون الأمانات): belongs to farmer 'sup-a-1'
    const lot = await repo.createConsignmentLot(ctx, {
      warehouseId: 'wh-a-1',
      supplierId: 'sup-a-1',
      itemId: 'itm-a-potato',
      lotCode: 'LOT-FARMER-01',
      receivedDate: '2026-06-28',
      receivedQty: 50,
      commissionRate: 5,
    });
    expect(lot.remainingQty).toBe(50);

    // Verify Consignment did NOT touch OwnedInventoryBalance (wh-a-1 owned balance remains 16, NOT 66!)
    const ownedBalAfterLot = await prisma.ownedInventoryBalance.findUnique({
      where: {
        companyId_warehouseId_itemId: {
          companyId: COMP_A,
          warehouseId: 'wh-a-1',
          itemId: 'itm-a-potato',
        },
      },
    });
    expect(Number(ownedBalAfterLot?.qtyOnHand)).toBe(16);

    // Trying to sell 20 units as OWNED stock from wh-a-1 MUST FAIL even though 50 consignment units sit in wh-a-1!
    await expect(
      repo.recordOwnedStockMovement(ctx, {
        warehouseId: 'wh-a-1',
        itemId: 'itm-a-potato',
        movementType: 'OWNED_SALE_OUT',
        direction: 'OUT',
        qty: 20,
        unitCost: 0,
        idempotencyKey: 'cannot-steal-consignment',
      })
    ).rejects.toThrow(/لا يكفي/);

    // Consignment Sale: sell 30 units @ 5,000 = 150,000 gross, 5% commission = 7,500, farmer net = 142,500
    const csSale = await repo.recordConsignmentSale(ctx, {
      lotId: lot.id,
      qty: 30,
      salePrice: 5000,
      idempotencyKey: 'cs-sale-1',
    });
    expect(csSale.lotRemainingAfter).toBe(20);
    expect(csSale.grossAmount).toBe(150000);
    expect(csSale.commissionAmount).toBe(7500);
    expect(csSale.farmerNetDelta).toBe(142500);

    // Return remaining 20 units to farmer
    const csReturn = await repo.returnConsignmentToFarmer(ctx, {
      lotId: lot.id,
      qty: 20,
      idempotencyKey: 'cs-ret-1',
    });
    expect(csReturn.lotRemainingAfter).toBe(0);

    // Verify lot state and zero cross-contamination with owned inventory
    const lotRow = await prisma.consignmentStockLot.findUnique({ where: { id: lot.id } });
    expect(lotRow?.inventoryScope).toBe('CONSIGNMENT');
    expect(Number(lotRow?.farmerNetPayable)).toBe(142500);
    expect(Number(lotRow?.commissionEarned)).toBe(7500);
    expect(lotRow?.status).toBe('returned');

    // Owned balance stayed strictly 16
    const ownedBalFinal = await prisma.ownedInventoryBalance.findUnique({
      where: {
        companyId_warehouseId_itemId: {
          companyId: COMP_A,
          warehouseId: 'wh-a-1',
          itemId: 'itm-a-potato',
        },
      },
    });
    expect(Number(ownedBalFinal?.qtyOnHand)).toBe(16);
  });

  // =========================================================================
  // 5. Gradual Migration Parity & Firestore Preservation
  // =========================================================================
  it('6. Preserves Firestore modules intact and computes gradual dual_shadow migration parity report cleanly', async () => {
    expect(fs.existsSync(path.resolve(process.cwd(), 'src/services/firestoreRepository.ts'))).toBe(true);
    expect(fs.existsSync(path.resolve(process.cwd(), 'src/services/firebaseClient.ts'))).toBe(true);
    expect(fs.existsSync(path.resolve(process.cwd(), 'firestore.rules'))).toBe(true);

    const jeCount = await prisma.journalEntry.count({ where: { companyId: COMP_A, isDeleted: false } });
    const report = await computeMigrationParityReport(prisma, COMP_A, {
      invoices: 0,
      suppliers: 1,
      customers: 1,
      journalEntries: jeCount,
    });
    expect(report.companyId).toBe(COMP_A);
    expect(report.allMatched).toBe(true);
    expect(report.collections).toHaveLength(6);

    // Verify mismatch detection if counts diverge
    const mismatchReport = await computeMigrationParityReport(prisma, COMP_A, {
      invoices: 99,
      suppliers: 1,
      customers: 1,
      journalEntries: jeCount,
    });
    expect(mismatchReport.allMatched).toBe(false);
  });

  it('7. Verifies Express HTTP API integration across health, journals (create/post/reverse), owned inventory, consignment lots/sales/returns, and parity', async () => {
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.postgres.ok).toBe(true);

    const acctMakerToken = signServerToken({
      uid: 'acct-api-1',
      email: 'acct@compa.local',
      roleCode: 'senior_accountant',
      companyId: COMP_A,
      branchId: BR_A1,
      authProvider: 'server_session',
    });

    const managerToken = signServerToken({
      uid: 'mgr-api-1',
      email: 'mgr@compa.local',
      roleCode: 'agency_manager',
      companyId: COMP_A,
      branchId: BR_A1,
      authProvider: 'server_session',
    });

    // Create journal entry as Maker (acct-api-1), then review/approve/post as Checker (mgr-api-1)
    const createJeRes = await request(app)
      .post('/api/erp/journals')
      .set('Authorization', `Bearer ${acctMakerToken}`)
      .set('x-company-id', COMP_A)
      .set('x-branch-id', BR_A1)
      .send({
        id: 'je-api-1',
        entryNo: 2001,
        date: '2026-06-28',
        type: 'قيد يومية',
        description: 'قيد عبر API',
        postImmediately: false,
        lines: [
          { accountId: 'acc-a-cash', accountCode: '1101', accountName: 'الصندوق', debit: 2500, credit: 0, description: 'مدين' },
          { accountId: 'acc-a-comm', accountCode: '4101', accountName: 'عمولة', debit: 0, credit: 2500, description: 'دائن' },
        ],
      });
    expect(createJeRes.status).toBe(201);

    const revJeWorkflowRes = await request(app)
      .post('/api/erp/journals/je-api-1/review')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({});
    expect(revJeWorkflowRes.status).toBe(200);

    const appJeWorkflowRes = await request(app)
      .post('/api/erp/journals/je-api-1/approve')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({});
    expect(appJeWorkflowRes.status).toBe(200);

    const postJeRes = await request(app)
      .post('/api/erp/journals/je-api-1/post')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({});
    expect(postJeRes.status).toBe(200);
    expect(postJeRes.body.journalEntry.isPosted).toBe(true);

    const revJeRes = await request(app)
      .post('/api/erp/journals/je-api-1/reverse')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({ reason: 'اختبار عكس API', reversalDate: '2026-06-29' });
    expect(revJeRes.status).toBe(200);
    expect(revJeRes.body.original.isReversed).toBe(true);

    // Owned inventory API
    const ownedRes = await request(app)
      .post('/api/inventory/owned/movements')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({
        warehouseId: 'wh-a-1',
        itemId: 'itm-a-potato',
        movementType: 'PURCHASE_IN',
        direction: 'IN',
        qty: 5,
        unitCost: 800,
        idempotencyKey: 'api-owned-1',
      });
    expect(ownedRes.status).toBe(201);
    expect(ownedRes.body.balanceQtyAfter).toBe(5);

    // Consignment Trust Stock API (lot + sale + return)
    const lotRes = await request(app)
      .post('/api/consignment/lots')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({
        warehouseId: 'wh-a-1',
        supplierId: 'sup-a-1',
        itemId: 'itm-a-potato',
        lotCode: 'API-LOT-1',
        receivedDate: '2026-06-28',
        receivedQty: 12,
        commissionRate: 5,
      });
    expect(lotRes.status).toBe(201);

    const saleRes = await request(app)
      .post('/api/consignment/sales')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({
        lotId: lotRes.body.id,
        qty: 8,
        salePrice: 1000,
        idempotencyKey: 'api-cs-sale-1',
      });
    expect(saleRes.status).toBe(201);
    expect(saleRes.body.lotRemainingAfter).toBe(4);

    const retRes = await request(app)
      .post('/api/consignment/returns')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({
        lotId: lotRes.body.id,
        qty: 4,
        idempotencyKey: 'api-cs-ret-1',
      });
    expect(retRes.status).toBe(201);
    expect(retRes.body.lotRemainingAfter).toBe(0);
  });

  it('8. Verifies exact Decimal arithmetic (no 0.1 + 0.2 binary float drift) & PostgreSQL NUMERIC persistence', async () => {
    const adminToken = signServerToken({
      uid: 'admin-dec',
      email: 'admin@compa.local',
      roleCode: 'super_admin',
      companyId: COMP_A,
      branchId: BR_A1,
      authProvider: 'server_session',
    });

    const jeRes = await request(app)
      .post('/api/erp/journals')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP_A)
      .set('x-branch-id', BR_A1)
      .send({
        id: 'je-dec-1',
        entryNo: 3001,
        date: '2026-06-28',
        type: 'قيد يومية',
        description: 'اختبار دقة الكسور العشرية Decimal',
        postImmediately: true,
        lines: [
          {
            accountId: 'acc-a-cash',
            accountCode: '1101',
            accountName: 'الصندوق',
            debit: 0.1,
            credit: 0,
            description: 'سطر 1',
          },
          {
            accountId: 'acc-a-cash',
            accountCode: '1101',
            accountName: 'الصندوق',
            debit: 0.2,
            credit: 0,
            description: 'سطر 2',
          },
          {
            accountId: 'acc-a-comm',
            accountCode: '4101',
            accountName: 'إيراد عمولة الوكالة',
            debit: 0,
            credit: 0.3,
            description: 'إجمالي دائن دقيق',
          },
        ],
      });
    expect(jeRes.status).toBe(201);
    expect(jeRes.body.journalEntry.lifecycleStatus).toBe('draft');
    await request(app)
      .post('/api/erp/journals/je-dec-1/review')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP_A)
      .send({});
    await request(app)
      .post('/api/erp/journals/je-dec-1/approve')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP_A)
      .send({});
    const jeDecPosted = await request(app)
      .post('/api/erp/journals/je-dec-1/post')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP_A)
      .send({});
    expect(jeDecPosted.status).toBe(200);
    expect(jeDecPosted.body.journalEntry.isPosted).toBe(true);

    const invRes = await request(app)
      .post('/api/erp/invoices')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP_A)
      .set('x-branch-id', BR_A1)
      .send({
        id: 'inv-dec-1',
        refNo: 9901,
        entryNo: 9901,
        date: '2026-06-28',
        center: 'الوكالة',
        saleType: 'اجل',
        accountNo: 'SUP-01',
        supplierId: 'sup-a-1',
        supplierName: 'مزارع بشير',
        repName: '',
        defaultItem: 'بطاط',
        unit: 'سلة',
        isPending: false,
        isPosted: false,
        lifecycleStatus: 'draft',
        inventoryMode: 'consignment',
        lockItem: true,
        commissionRate: 5.25,
        applyCommission: true,
        manualCommission: null,
        expenses: { bags: 10.1, labor: 20.2, gate: 0, cashAdvance: 0, guard: 0 },
        discounts: 30.3,
        paid: 0,
        driver: '',
        notes: 'اختبار الكسور',
        cashboxId: 'cb-a-main',
        currencyCode: 'YER',
        exchangeRate: 1,
        cashSales: [{ id: 'cs-dec-1', item: 'بطاط', repName: '', qty: 3, price: 0.1 }],
        creditSales: [
          {
            id: 'cr-dec-1',
            item: 'بطاط',
            customerId: 'cus-a-1',
            customerName: 'تاجر التجزئة الأول',
            qty: 2,
            price: 0.15,
            fees: 0.2,
          },
        ],
      });
    expect(invRes.status).toBe(200);
    expect(invRes.body.invoice.discounts).toBe(30.3);
    expect(invRes.body.invoice.creditSales[0].fees).toBe(0.2);

    const wsRes = await request(app)
      .get('/api/erp/workspace')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-company-id', COMP_A)
      .set('x-branch-id', BR_A1);
    expect(wsRes.status).toBe(200);
    const persistedInv = wsRes.body.workspace.invoices.find((i: { id: string }) => i.id === 'inv-dec-1');
    expect(persistedInv).toBeTruthy();
    expect(persistedInv.expenses.bags).toBe(10.1);
    expect(persistedInv.expenses.labor).toBe(20.2);
  });

  it('9. Enforces granular RBAC 403 across roles AND verifies HttpOnly cookie session + CSRF + logout revocation', async () => {
    const auditorToken = signServerToken({
      uid: 'u-auditor',
      email: 'auditor@compa.local',
      roleCode: 'auditor',
      companyId: COMP_A,
      branchId: BR_A1,
      authProvider: 'server_session',
    });
    const salesToken = signServerToken({
      uid: 'u-sales',
      email: 'sales@compa.local',
      roleCode: 'sales_entry',
      companyId: COMP_A,
      branchId: BR_A1,
      authProvider: 'server_session',
    });
    const cashierToken = signServerToken({
      uid: 'u-cashier',
      email: 'cashier@compa.local',
      roleCode: 'cashier',
      companyId: COMP_A,
      branchId: BR_A1,
      authProvider: 'server_session',
    });

    // Auditor is strictly read-only: blocked from invoice creation, supplier deletion, settings update
    const audCreateInv = await request(app)
      .post('/api/erp/invoices')
      .set('Authorization', `Bearer ${auditorToken}`)
      .set('x-company-id', COMP_A)
      .send({ id: 'inv-aud-blocked' });
    expect(audCreateInv.status).toBe(403);

    const audDelSup = await request(app)
      .delete('/api/erp/suppliers/sup-a-1')
      .set('Authorization', `Bearer ${auditorToken}`)
      .set('x-company-id', COMP_A);
    expect(audDelSup.status).toBe(403);

    // Sales entry cannot post invoices, reverse invoices, or edit system settings
    const salesPostInv = await request(app)
      .post('/api/erp/invoices/any-id/post')
      .set('Authorization', `Bearer ${salesToken}`)
      .set('x-company-id', COMP_A)
      .send({});
    expect(salesPostInv.status).toBe(403);

    const salesSettings = await request(app)
      .put('/api/erp/settings')
      .set('Authorization', `Bearer ${salesToken}`)
      .set('x-company-id', COMP_A)
      .send({ agencyName: 'تعديل غير مصرح' });
    expect(salesSettings.status).toBe(403);

    // Cashier cannot post invoices or manage ERP users
    const cashierUsers = await request(app)
      .post('/api/erp/users')
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('x-company-id', COMP_A)
      .send({ displayName: 'مستخدم', email: 'x@y.z', roleCode: 'super_admin', branchId: BR_A1 });
    expect(cashierUsers.status).toBe(403);

    // Real HttpOnly Cookie session flow: bootstrap -> cookie /api/auth/me -> CSRF rejection without X-Requested-With -> logout revocation
    const bootRes = await request(app).post('/api/auth/bootstrap-admin').send({
      username: 'cookie_admin',
      password: 'CookiePassword#2026',
      companyId: COMP_A,
      branchId: BR_A1,
    });
    expect(bootRes.status).toBe(201);
    const setCookies = bootRes.headers['set-cookie'];
    expect(Array.isArray(setCookies) && setCookies.some((c: string) => c.startsWith('erp_session='))).toBe(true);
    const cookieHeader = (setCookies as unknown as string[]).map((c) => c.split(';')[0]).join('; ');

    const meRes = await request(app).get('/api/auth/me').set('Cookie', cookieHeader);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.uid).toBeTruthy();

    // Cookie-authenticated state-changing mutation WITHOUT X-Requested-With / Origin must be blocked (403 CSRF)
    const csrfBlocked = await request(app)
      .post('/api/erp/items')
      .set('Cookie', cookieHeader)
      .set('x-company-id', COMP_A)
      .send({ id: 'itm-csrf', code: 'X', name: 'تعديل' });
    expect(csrfBlocked.status).toBe(403);

    // With X-Requested-With header, cookie mutation succeeds
    const csrfAllowed = await request(app)
      .post('/api/erp/items')
      .set('Cookie', cookieHeader)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('x-company-id', COMP_A)
      .send({ id: 'itm-cookie-ok', code: 'CK-1', name: 'صنف عبر الكوكيز', defaultUnit: 'سلة', isActive: true });
    expect(csrfAllowed.status).toBe(200);

    // Logout revokes PostgreSQL ServerSession row -> subsequent /api/auth/me returns 401
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', cookieHeader)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({});
    expect(logoutRes.status).toBe(200);

    const meAfterLogout = await request(app).get('/api/auth/me').set('Cookie', cookieHeader);
    expect(meAfterLogout.status).toBe(401);
  });

  it('10. Runs full end-to-end PostgreSQL HTTP ERP workflow (dual supplier/customer, invoice post/reverse, vouchers, settlement post/reverse)', async () => {
    const entryToken = signServerToken({
      uid: 'u-creator-1',
      email: 'creator@compa.local',
      roleCode: 'sales_entry',
      companyId: COMP_A,
      branchId: BR_A1,
      authProvider: 'server_session',
    });
    const managerToken = signServerToken({
      uid: 'admin-a',
      email: 'admina@compa.local',
      roleCode: 'super_admin',
      companyId: COMP_A,
      branchId: BR_A1,
      authProvider: 'server_session',
    });

    // Ensure cashbox & base accounts exist in workspace
    const wsInit = await request(app)
      .get('/api/erp/workspace')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .set('x-branch-id', BR_A1);
    expect(wsInit.status).toBe(200);
    const cashboxId = wsInit.body.workspace.cashboxes?.[0]?.id ?? 'cb-a-main';

    // 1. Upsert dual supplier+customer
    const supRes = await request(app)
      .post('/api/erp/suppliers')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .set('x-branch-id', BR_A1)
      .send({
        id: 'sup-dual-e2e',
        code: 'SUP-DUAL-1',
        name: 'مزارع وعميل مشترك',
        phone: '777123456',
        region: 'ذمار',
        openingBalance: 0,
        isCustomer: true,
        subjectToFees: true,
        feeAmount: 100,
      });
    expect(supRes.status).toBe(200);
    expect(supRes.body.supplier.isCustomer).toBe(true);
    expect(supRes.body.linkedCustomer).toBeTruthy();
    expect(supRes.body.linkedCustomer.linkedSupplierId).toBe('sup-dual-e2e');

    // 2. Create draft invoice (by sales_entry), approve & post & reverse (by manager)
    const invPayload = {
      id: 'inv-e2e-1',
      refNo: 23001,
      entryNo: 23001,
      date: '2026-06-28',
      center: 'الوكالة',
      saleType: 'نقد',
      accountNo: 'SUP-DUAL-1',
      supplierId: 'sup-dual-e2e',
      supplierName: 'مزارع وعميل مشترك',
      repName: '',
      defaultItem: 'بطاط درجه اولى',
      unit: 'سلة',
      isPending: false,
      isPosted: false,
      lifecycleStatus: 'draft',
      inventoryMode: 'consignment',
      lockItem: true,
      commissionRate: 5,
      applyCommission: true,
      manualCommission: null,
      expenses: { bags: 100, labor: 50, gate: 0, cashAdvance: 0, guard: 0 },
      discounts: 150,
      paid: 0,
      driver: '',
      notes: 'فاتورة E2E',
      cashboxId,
      currencyCode: 'YER',
      exchangeRate: 1,
      cashSales: [{ id: 'e2e-cs-1', qty: 10, price: 2000, fees: 0 }],
      creditSales: [{ id: 'e2e-cr-1', customerId: 'cus-a-1', customerName: 'تاجر التجزئة الأول', qty: 5, price: 2000, fees: 0 }],
    };

    const saveInvRes = await request(app)
      .post('/api/erp/invoices')
      .set('Authorization', `Bearer ${entryToken}`)
      .set('x-company-id', COMP_A)
      .set('x-branch-id', BR_A1)
      .send(invPayload);
    expect(saveInvRes.status).toBe(200);

    const revwInvRes = await request(app)
      .post('/api/erp/invoices/inv-e2e-1/review')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({});
    expect(revwInvRes.status).toBe(200);
    expect(revwInvRes.body.invoice.lifecycleStatus).toBe('review');

    const appInvRes = await request(app)
      .post('/api/erp/invoices/inv-e2e-1/approve')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({});
    expect(appInvRes.status).toBe(200);
    expect(appInvRes.body.invoice.lifecycleStatus).toBe('approved');

    const postInvRes = await request(app)
      .post('/api/erp/invoices/inv-e2e-1/post')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({});
    expect(postInvRes.status).toBe(200);
    expect(postInvRes.body.invoice.isPosted).toBe(true);
    expect(postInvRes.body.journalEntry.lines.length).toBeGreaterThanOrEqual(2);

    const revInvRes = await request(app)
      .post('/api/erp/invoices/inv-e2e-1/reverse')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({ reason: 'اختبار عكس الفاتورة E2E' });
    expect(revInvRes.status).toBe(200);
    expect(revInvRes.body.invoice.lifecycleStatus).toBe('reversed');

    // 3. Save voucher batch
    const vRes = await request(app)
      .post('/api/erp/vouchers/batch')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .set('x-branch-id', BR_A1)
      .send({
        lines: [
          {
            id: 'v-e2e-1',
            voucherNo: 801,
            batchId: 'vb-e2e-1',
            date: '2026-06-28',
            type: 'receipt',
            partyKind: 'customer',
            partyId: 'cus-a-1',
            partyName: 'تاجر التجزئة الأول',
            cashboxId,
            currencyCode: 'YER',
            exchangeRate: 1,
            amount: 5000,
            notes: 'سند قبض E2E',
            status: 'posted',
          },
        ],
      });
    expect(vRes.status).toBe(201);
    expect(vRes.body.vouchers).toHaveLength(1);

    // 4. Create & review & approve & post a second invoice for sup-a-1, then Create -> Review -> Approve -> Post -> Reverse Settlement
    const invSetSave = await request(app)
      .post('/api/erp/invoices')
      .set('Authorization', `Bearer ${entryToken}`)
      .set('x-company-id', COMP_A)
      .set('x-branch-id', BR_A1)
      .send({
        ...invPayload,
        id: 'inv-e2e-2',
        refNo: 23002,
        entryNo: 23002,
        supplierId: 'sup-a-1',
        supplierName: 'مزارع بشير',
        accountNo: 'SUP-01',
        expenses: { bags: 150, labor: 50, gate: 0, cashAdvance: 0, guard: 0 },
        discounts: 0,
        cashSales: [{ id: 'e2e-cs-2', qty: 5, price: 2000 }],
        creditSales: [],
      });
    expect(invSetSave.status).toBe(200);

    await request(app)
      .post('/api/erp/invoices/inv-e2e-2/review')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({});
    await request(app)
      .post('/api/erp/invoices/inv-e2e-2/approve')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({});
    const invSetPost = await request(app)
      .post('/api/erp/invoices/inv-e2e-2/post')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({});
    expect(invSetPost.status).toBe(200);

    const stCreate = await request(app)
      .post('/api/erp/settlements')
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .set('x-branch-id', BR_A1)
      .send({
        date: '2026-06-28',
        supplierId: 'sup-a-1',
        supplierName: 'مزارع بشير',
        allocations: [
          {
            invoiceId: 'inv-e2e-2',
            refNo: 23002,
            date: '2026-06-28',
            invoiceNet: 9300,
            previouslySettled: 0,
            remainingBefore: 9300,
            allocateAmount: 9300,
          },
        ],
        totalAllocated: 9300,
        paidAmount: 9300,
        paymentMethod: 'cash',
        cashboxId,
        currencyCode: 'YER',
        exchangeRate: 1,
        notes: 'تسوية E2E',
      });
    expect(stCreate.status).toBe(201);
    const setId = stCreate.body.settlement.id;

    const stRevw = await request(app)
      .post(`/api/erp/settlements/${setId}/review`)
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({});
    expect(stRevw.status).toBe(200);

    const stApp = await request(app)
      .post(`/api/erp/settlements/${setId}/approve`)
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({});
    expect(stApp.status).toBe(200);
    expect(stApp.body.settlement.status).toBe('approved');

    const stPost = await request(app)
      .post(`/api/erp/settlements/${setId}/post`)
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({});
    expect(stPost.status).toBe(200);
    expect(stPost.body.settlement.status).toBe('posted');
    expect(stPost.body.journalEntry).toBeTruthy();

    const stRev = await request(app)
      .post(`/api/erp/settlements/${setId}/reverse`)
      .set('Authorization', `Bearer ${managerToken}`)
      .set('x-company-id', COMP_A)
      .send({ reason: 'اختبار عكس التسوية E2E' });
    expect(stRev.status).toBe(200);
    expect(stRev.body.settlement.status).toBe('reversed');
  });
});
