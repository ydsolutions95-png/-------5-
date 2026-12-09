import crypto from 'crypto';
import express, { Express, Request } from 'express';
import { PrismaClient } from '@prisma/client';
import {
  calculateInvoiceTotals,
  computeFinancialStatements,
  generateInvoiceJournalEntry,
} from '../core/accountingEngine';
import {
  computeSha256HexServer,
  decryptPayloadAes256Gcm,
  EncryptedPayloadEnvelope,
  encryptPayloadAes256Gcm,
  hashPasswordScrypt,
  verifyPasswordScrypt,
} from '../core/cryptoService';
import { dec, roundMoney } from '../core/decimalMath';
import {
  brokerUpsertSchema,
  cashboxSessionCloseSchema,
  cashboxSessionOpenSchema,
  cashboxTransferValidationSchema,
  consignmentDamageSchema,
  consignmentLotCreateSchema,
  consignmentReturnSchema,
  consignmentSaleSchema,
  createUserSchema,
  customerUpsertSchema,
  farmerAdvanceCreateSchema,
  invoiceValidationSchema,
  itemUpsertSchema,
  journalEntryValidationSchema,
  ownedMovementSchema,
  ownedTransferSchema,
  resetUserPasswordSchema,
  settlementValidationSchema,
  supplierUpsertSchema,
  syncReplaySchema,
  systemSettingsUpdateSchema,
  updateShortcutsSchema,
  voucherBatchValidationSchema,
} from '../core/validationSchemas';
import { z } from 'zod';
import { checkPostgresHealth, getPrismaClient } from '../db/prisma';
import {
  AccountingInvariantError,
  ConsignmentIsolationError,
  InventoryInvariantError,
  TenantIsolationError,
} from '../db/transactions';
import { computeMigrationParityReport, resolveDataBackendMode } from '../repositories/migrationRouter';
import { RepositoryContext } from '../repositories/contracts';
import { PrismaErpRepository } from '../repositories/prismaErpRepository';
import { RoleCode } from '../types/accounting';
import {
  AuthenticatedRequest,
  clearSessionCookie,
  createAuthRateLimiter,
  createPersistedServerSession,
  extractRequestToken,
  getEffectivePermissions,
  requireAuth,
  requirePermission,
  requireRole,
  requireTenantScope,
  revokeServerSession,
  setSessionCookie,
  verifyFirebaseIdToken,
  verifyServerToken,
} from './authMiddleware';
import { createCommercialRouter } from './routes/commercialRouter';

export interface ServerAppOptions {
  prismaClient?: PrismaClient;
}

function handleDomainError(res: express.Response, error: unknown): void {
  if (
    error instanceof TenantIsolationError ||
    error instanceof AccountingInvariantError ||
    error instanceof InventoryInvariantError ||
    error instanceof ConsignmentIsolationError
  ) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }
  const msg = error instanceof Error ? error.message : 'Internal server error';
  if (/unbalanced|cannot be modified|Audit logs are immutable/i.test(msg)) {
    res.status(422).json({ error: msg });
    return;
  }
  res.status(500).json({ error: msg });
}

function isOriginAllowed(origin: string, req: Request): boolean {
  const configuredAppUrl = process.env.APP_URL?.trim();
  const allowedHosts = new Set<string>(['localhost:3000', '127.0.0.1:3000']);
  const reqHost = req.get('host');
  if (reqHost) allowedHosts.add(reqHost);
  if (configuredAppUrl) {
    try {
      allowedHosts.add(new URL(configuredAppUrl).host);
    } catch {
      // ignore invalid APP_URL
    }
  }
  try {
    const parsed = new URL(origin);
    return allowedHosts.has(parsed.host);
  } catch {
    return false;
  }
}

function parseBody<T>(schema: z.ZodType<T>, body: unknown, res: express.Response): T | null {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('؛ ');
    res.status(400).json({ error: `بيانات غير صالحة: ${details}`, issues: parsed.error.issues });
    return null;
  }
  return parsed.data;
}

async function buildRepoCtx(
  req: AuthenticatedRequest,
  prisma: PrismaClient
): Promise<RepositoryContext> {
  const companyId = req.tenantScope!.companyId;
  const roleCode = req.authUser!.roleCode;
  const permissions = await getEffectivePermissions(prisma, companyId, roleCode);
  return {
    companyId,
    branchId: req.tenantScope!.branchId,
    centerId: req.tenantScope!.centerId,
    actorUid: req.authUser!.uid,
    actorName: req.authUser!.displayName || req.authUser!.email,
    actorRole: roleCode,
    permissions,
  };
}

export function createServerApp(options: ServerAppOptions = {}): Express {
  const app = express();
  app.set('trust proxy', 1);

  // Security headers + strict CORS allowlist (never '*' with credentials)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    const origin = req.get('origin');
    if (origin && isOriginAllowed(origin, req)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With, X-Company-Id, X-Branch-Id'
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '25mb' }));

  const resolvePrisma = async () => options.prismaClient ?? (await getPrismaClient());
  app.locals.resolvePrisma = resolvePrisma;

  const authRateLimit = createAuthRateLimiter({ windowMs: 5 * 60 * 1000, maxAttempts: 40 });

  // --------------------------------------------------------------------------
  // 1. Health & Migration Telemetry (Public status only, no secrets)
  // --------------------------------------------------------------------------
  app.get('/api/health', async (_req, res) => {
    const dbHealth = options.prismaClient
      ? { ok: true, mode: 'pglite_embedded', latencyMs: 0 }
      : await checkPostgresHealth();
    res.json({
      status: 'ok',
      service: 'FARMER TRUST ERP',
      version: '3.0.0',
      dataBackendMode: resolveDataBackendMode(),
      postgres: dbHealth,
      timestamp: new Date().toISOString(),
    });
  });

  // --------------------------------------------------------------------------
  // 2. Server-Verified Authentication, Persisted Sessions & RBAC Hydration
  // --------------------------------------------------------------------------
  app.get('/api/auth/status', async (_req, res) => {
    try {
      const prisma = await resolvePrisma();
      const claimedCount = await prisma.serverAuthCredential.count();
      const hasEnvPasscode = Boolean(process.env.ADMIN_BOOT_PASSCODE?.trim());
      res.json({
        bootstrapClaimed: claimedCount > 0,
        hasEnvPasscode,
        requiresFirstRunSetup: !hasEnvPasscode && claimedCount === 0,
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Status check failed' });
    }
  });

  app.post('/api/auth/bootstrap-admin', authRateLimit, async (req, res) => {
    try {
      const { username, password, companyId = 'comp-main', branchId = 'br-main', displayName } =
        req.body ?? {};
      if (typeof username !== 'string' || username.trim().length < 3) {
        res.status(400).json({ error: 'اسم المستخدم يجب أن لا يقل عن 3 أحرف.' });
        return;
      }
      if (typeof password !== 'string' || password.length < 8) {
        res.status(400).json({ error: 'كلمة المرور يجب أن لا تقل عن 8 أحرف.' });
        return;
      }

      const envPasscode = process.env.ADMIN_BOOT_PASSCODE?.trim();
      const prisma = await resolvePrisma();
      const existingCount = await prisma.serverAuthCredential.count();
      if (existingCount > 0 || envPasscode) {
        res.status(409).json({
          error: 'تم إعداد حساب المدير مسبقاً أو تم ضبط مفتاح البيئة ADMIN_BOOT_PASSCODE.',
        });
        return;
      }

      const normalizedUser = username.trim().toLowerCase();
      const resolvedDisplayName =
        typeof displayName === 'string' && displayName.trim() ? displayName.trim() : normalizedUser;
      const { hash, salt } = hashPasswordScrypt(password);
      const uid = `srv-admin-${crypto.randomBytes(6).toString('hex')}`;

      await prisma.$transaction(async (tx) => {
        const company = await tx.company.findUnique({ where: { id: companyId } });
        if (!company) {
          await tx.company.create({
            data: {
              id: companyId,
              code: 'FT-01',
              name: 'وكالة أبوبشير الطيري وهيثم أبو راس لتسويق المنتجات الزراعية',
              ownerUid: uid,
            },
          });
          await tx.branch.create({
            data: {
              id: branchId,
              companyId,
              code: 'BR-01',
              name: 'المركز الرئيسي',
            },
          });
        } else if (!company.ownerUid) {
          await tx.company.update({
            where: { id: companyId },
            data: { ownerUid: uid },
          });
        }

        await tx.serverAuthCredential.create({
          data: {
            id: uid,
            username: normalizedUser,
            passwordHash: hash,
            salt,
            roleCode: 'super_admin',
            companyId,
            branchId,
          },
        });

        await tx.erpUser.upsert({
          where: { uid },
          update: {},
          create: {
            uid,
            companyId,
            branchId,
            code: 'USR-ADMIN',
            displayName: resolvedDisplayName,
            email: normalizedUser.includes('@') ? normalizedUser : `${normalizedUser}@local.erp`,
            roleCode: 'super_admin',
            isActive: true,
            lastLoginAt: new Date(),
          },
        });
      });

      const session = await createPersistedServerSession(prisma, req, {
        uid,
        email: normalizedUser,
        displayName: resolvedDisplayName,
        code: 'USR-ADMIN',
        roleCode: 'super_admin',
        companyId,
        branchId,
        authProvider: 'server_session',
      });
      setSessionCookie(req, res, session.token);

      const permissions = await getEffectivePermissions(prisma, companyId, 'super_admin');
      res.status(201).json({
        token: session.token,
        user: {
          uid,
          email: normalizedUser,
          displayName: resolvedDisplayName,
          code: 'USR-ADMIN',
          roleCode: 'super_admin',
          companyId,
          branchId,
          authProvider: 'server_session',
          permissions,
        },
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Bootstrap failed' });
    }
  });

  app.post('/api/auth/login', authRateLimit, async (req, res) => {
    try {
      const { username, password, companyId = 'comp-main', branchId = 'br-main' } = req.body ?? {};
      if (typeof password !== 'string' || !password) {
        res.status(400).json({ error: 'كلمة المرور مطلوبة.' });
        return;
      }

      const prisma = await resolvePrisma();
      const envPasscode = process.env.ADMIN_BOOT_PASSCODE?.trim();
      if (envPasscode) {
        const a = Buffer.from(password, 'utf8');
        const b = Buffer.from(envPasscode, 'utf8');
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
          const email =
            typeof username === 'string' && username.trim() ? username.trim() : 'admin@server.env';
          const session = await createPersistedServerSession(prisma, req, {
            uid: 'env-admin',
            email,
            displayName: 'مدير النظام',
            code: 'USR-ENV',
            roleCode: 'super_admin',
            companyId,
            branchId,
            authProvider: 'server_session',
          });
          setSessionCookie(req, res, session.token);
          const permissions = await getEffectivePermissions(prisma, companyId, 'super_admin');
          res.json({
            token: session.token,
            user: {
              uid: 'env-admin',
              email,
              displayName: 'مدير النظام',
              code: 'USR-ENV',
              roleCode: 'super_admin',
              companyId,
              branchId,
              authProvider: 'server_session',
              permissions,
            },
          });
          return;
        }
      }

      if (typeof username !== 'string' || !username.trim()) {
        res.status(400).json({ error: 'اسم المستخدم مطلوب.' });
        return;
      }

      const cred = await prisma.serverAuthCredential.findUnique({
        where: { username: username.trim().toLowerCase() },
      });
      if (!cred || !verifyPasswordScrypt(password, cred.passwordHash, cred.salt)) {
        res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
        return;
      }

      const userRow = await prisma.erpUser.findUnique({ where: { uid: cred.id } });
      if (userRow && !userRow.isActive) {
        res.status(403).json({ error: 'حساب المستخدم معطل حالياً.' });
        return;
      }

      const roleCode = ((userRow?.roleCode as RoleCode | undefined) ?? cred.roleCode) as RoleCode;
      const resolvedCompanyId = userRow?.companyId ?? cred.companyId;
      const resolvedBranchId = userRow?.branchId ?? cred.branchId;
      const resolvedEmail = userRow?.email ?? cred.username;
      const resolvedDisplayName = userRow?.displayName ?? cred.username;

      if (userRow) {
        await prisma.erpUser.update({
          where: { uid: userRow.uid },
          data: { lastLoginAt: new Date() },
        });
      }

      const session = await createPersistedServerSession(prisma, req, {
        uid: cred.id,
        email: resolvedEmail,
        displayName: resolvedDisplayName,
        code: userRow?.code,
        roleCode,
        companyId: resolvedCompanyId,
        branchId: resolvedBranchId,
        centerId: userRow?.centerId || undefined,
        authProvider: 'server_session',
      });
      setSessionCookie(req, res, session.token);

      const permissions = await getEffectivePermissions(prisma, resolvedCompanyId, roleCode);
      res.json({
        token: session.token,
        user: {
          uid: cred.id,
          email: resolvedEmail,
          displayName: resolvedDisplayName,
          code: userRow?.code,
          roleCode,
          companyId: resolvedCompanyId,
          branchId: resolvedBranchId,
          centerId: userRow?.centerId || undefined,
          authProvider: 'server_session',
          permissions,
        },
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Login failed' });
    }
  });

  app.post('/api/auth/firebase-session', authRateLimit, async (req, res) => {
    try {
      const { idToken, companyId = 'comp-main', branchId = 'br-main' } = req.body ?? {};
      if (typeof idToken !== 'string' || !idToken.trim()) {
        res.status(400).json({ error: 'Firebase ID token required.' });
        return;
      }

      const decoded = await verifyFirebaseIdToken(idToken);
      if (!decoded.email_verified) {
        res.status(403).json({ error: 'Forbidden: Verified email required.' });
        return;
      }

      const prisma = await resolvePrisma();
      const verifiedEmail = decoded.email ? decoded.email.toLowerCase() : null;
      const email = verifiedEmail ?? `${decoded.uid}@firebase.local`;
      const hasEnvPasscode = Boolean(process.env.ADMIN_BOOT_PASSCODE?.trim());

      const userRow = await prisma.$transaction(async (tx) => {
        let company = await tx.company.findUnique({ where: { id: companyId } });
        if (!company) {
          company = await tx.company.create({
            data: {
              id: companyId,
              code: 'FT-01',
              name: 'وكالة أبوبشير الطيري وهيثم أبو راس لتسويق المنتجات الزراعية',
            },
          });
        }
        const branch = await tx.branch.findUnique({ where: { id: branchId } });
        if (!branch) {
          await tx.branch.create({
            data: { id: branchId, companyId, code: 'BR-01', name: 'المركز الرئيسي' },
          });
        }

        const [serverCredCount, superAdminCount, totalCompanyUsers] = await Promise.all([
          tx.serverAuthCredential.count(),
          tx.erpUser.count({ where: { companyId, roleCode: 'super_admin', isActive: true } }),
          tx.erpUser.count({ where: { companyId } }),
        ]);

        const isUnclaimedSystem =
          !hasEnvPasscode &&
          serverCredCount === 0 &&
          superAdminCount === 0 &&
          !company.ownerUid;

        let existing = await tx.erpUser.findUnique({ where: { uid: decoded.uid } });
        if (!existing && verifiedEmail) {
          existing = await tx.erpUser.findUnique({
            where: { companyId_email: { companyId, email: verifiedEmail } },
          });
        }

        if (!existing) {
          const assignedRole: RoleCode = isUnclaimedSystem ? 'super_admin' : 'sales_entry';
          if (isUnclaimedSystem) {
            await tx.company.update({
              where: { id: companyId },
              data: { ownerUid: decoded.uid },
            });
          }
          return tx.erpUser.create({
            data: {
              uid: decoded.uid,
              companyId,
              branchId,
              code:
                assignedRole === 'super_admin' && totalCompanyUsers === 0
                  ? 'USR-ADMIN'
                  : `USR-FB-${totalCompanyUsers + 1}`,
              displayName: decoded.name || email,
              email,
              roleCode: assignedRole,
              isActive: true,
              lastLoginAt: new Date(),
            },
          });
        }

        if (!existing.isActive) {
          throw new TenantIsolationError('Forbidden: User account is disabled.');
        }

        if (
          isUnclaimedSystem &&
          totalCompanyUsers === 1 &&
          existing.uid === decoded.uid &&
          existing.roleCode !== 'super_admin'
        ) {
          await tx.company.update({
            where: { id: companyId },
            data: { ownerUid: existing.uid },
          });
          return tx.erpUser.update({
            where: { uid: existing.uid },
            data: {
              roleCode: 'super_admin',
              code: existing.code.startsWith('USR-FB-') ? 'USR-ADMIN' : existing.code,
              lastLoginAt: new Date(),
            },
          });
        }

        return tx.erpUser.update({
          where: { uid: existing.uid },
          data: { lastLoginAt: new Date() },
        });
      });

      const roleCode = userRow.roleCode as RoleCode;
      const session = await createPersistedServerSession(prisma, req, {
        uid: userRow.uid,
        email: userRow.email,
        displayName: userRow.displayName,
        code: userRow.code,
        roleCode,
        companyId: userRow.companyId,
        branchId: userRow.branchId,
        centerId: userRow.centerId || undefined,
        authProvider: 'firebase',
      });
      setSessionCookie(req, res, session.token);

      const permissions = await getEffectivePermissions(prisma, userRow.companyId, roleCode);
      res.json({
        token: session.token,
        user: {
          uid: userRow.uid,
          email: userRow.email,
          displayName: userRow.displayName,
          code: userRow.code,
          roleCode,
          companyId: userRow.companyId,
          branchId: userRow.branchId,
          centerId: userRow.centerId || undefined,
          authProvider: 'firebase',
          permissions,
        },
      });
    } catch (error) {
      if (error instanceof TenantIsolationError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      res.status(401).json({ error: 'Unauthorized: Invalid Firebase ID token.' });
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    try {
      const { token } = extractRequestToken(req);
      if (token) {
        const prisma = await resolvePrisma();
        const decoded = verifyServerToken(token);
        await revokeServerSession(prisma, { jti: decoded?.jti, rawToken: token });
      }
      clearSessionCookie(req, res);
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Logout failed' });
    }
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const prisma = await resolvePrisma();
      const permissions = await getEffectivePermissions(
        prisma,
        req.authUser!.companyId,
        req.authUser!.roleCode
      );
      res.json({
        user: {
          ...req.authUser,
          permissions,
        },
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Session lookup failed' });
    }
  });

  app.post('/api/auth/change-password', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { currentPassword, newPassword } = req.body ?? {};
      if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || newPassword.length < 8) {
        res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن لا تقل عن 8 أحرف.' });
        return;
      }
      const prisma = await resolvePrisma();
      const cred = await prisma.serverAuthCredential.findUnique({ where: { id: req.authUser!.uid } });
      if (!cred || !verifyPasswordScrypt(currentPassword, cred.passwordHash, cred.salt)) {
        res.status(401).json({ error: 'كلمة المرور الحالية غير صحيحة.' });
        return;
      }
      const { hash, salt } = hashPasswordScrypt(newPassword);
      await prisma.serverAuthCredential.update({
        where: { id: cred.id },
        data: { passwordHash: hash, salt },
      });
      if (req.authUser?.jti) {
        await prisma.serverSession.updateMany({
          where: { uid: cred.id, NOT: { id: req.authUser.jti }, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Password change failed' });
    }
  });

  // --------------------------------------------------------------------------
  // 3. Accounting Engine Helpers (Authenticated, Tenant-Scoped & RBAC-Checked)
  // --------------------------------------------------------------------------
  app.post(
    '/api/accounting/validate-invoice',
    requireAuth,
    requireTenantScope,
    requirePermission('invoice.view', 'invoice.create', 'invoice.edit'),
    (req: AuthenticatedRequest, res) => {
      try {
        const inv = req.body?.invoice;
        if (inv?.companyId && inv.companyId !== req.tenantScope!.companyId) {
          res.status(403).json({ error: 'Forbidden: Cross-company invoice payload rejected.' });
          return;
        }
        const parsed = invoiceValidationSchema.safeParse(inv);
        if (!parsed.success) {
          res.status(400).json({
            valid: false,
            errors: parsed.error.issues.map((i) => i.message),
          });
          return;
        }
        const totals = calculateInvoiceTotals(inv, req.body.commissionRounding);
        res.json({ valid: true, totals });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/accounting/generate-posting',
    requireAuth,
    requireTenantScope,
    requirePermission('invoice.post', 'journal.create'),
    (req: AuthenticatedRequest, res) => {
      try {
        const { invoice, nextEntryNo, chartAccounts, cashboxes, settings } = req.body ?? {};
        if (!invoice) {
          res.status(400).json({ error: 'Invoice payload required' });
          return;
        }
        if (invoice.companyId && invoice.companyId !== req.tenantScope!.companyId) {
          res.status(403).json({ error: 'Forbidden: Cross-company invoice rejected.' });
          return;
        }
        const entry = generateInvoiceJournalEntry(invoice, Number(nextEntryNo) || invoice.entryNo || 1, {
          chartAccounts,
          cashboxes,
          settings,
          actorUid: req.authUser!.uid,
        });
        let dr = dec(0);
        let cr = dec(0);
        for (const l of entry.lines) {
          dr = dr.plus(dec(l.debit));
          cr = cr.plus(dec(l.credit));
        }
        const totalDebit = roundMoney(dr, 2);
        const totalCredit = roundMoney(cr, 2);
        if (dr.minus(cr).abs().gt(dec('0.01'))) {
          res.status(422).json({ error: 'Generated journal entry is unbalanced' });
          return;
        }
        res.json({ entry, totalDebit, totalCredit });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/accounting/financial-statements',
    requireAuth,
    requireTenantScope,
    requirePermission('reports.view', 'reports.financial_statements'),
    (req: AuthenticatedRequest, res) => {
      try {
        const body = req.body ?? {};
        const bundle = computeFinancialStatements({
          accounts: Array.isArray(body.accounts)
            ? body.accounts
            : Array.isArray(body.chartAccounts)
            ? body.chartAccounts
            : [],
          invoices: Array.isArray(body.invoices) ? body.invoices : [],
          vouchers: Array.isArray(body.vouchers) ? body.vouchers : [],
          suppliers: Array.isArray(body.suppliers) ? body.suppliers : [],
          customers: Array.isArray(body.customers) ? body.customers : [],
          brokers: Array.isArray(body.brokers) ? body.brokers : [],
          cashboxes: Array.isArray(body.cashboxes) ? body.cashboxes : [],
          journalEntries: Array.isArray(body.journalEntries) ? body.journalEntries : [],
          transfers: Array.isArray(body.transfers)
            ? body.transfers
            : Array.isArray(body.cashboxTransfers)
            ? body.cashboxTransfers
            : [],
          settlements: Array.isArray(body.settlements) ? body.settlements : [],
          settings: body.settings,
          fromDate: typeof body.fromDate === 'string' ? body.fromDate : undefined,
          toDate: typeof body.toDate === 'string' ? body.toDate : undefined,
        });
        res.json(bundle);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  // --------------------------------------------------------------------------
  // 4. Full PostgreSQL ERP REST API (/api/erp/*)
  // --------------------------------------------------------------------------
  app.get(
    '/api/erp/workspace',
    requireAuth,
    requireTenantScope,
    requirePermission('dashboard.view', 'invoice.view', 'reports.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const workspace = await repo.getWorkspaceSnapshot(await buildRepoCtx(req, prisma));
        res.json({ workspace });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.get(
    '/api/erp/invoices',
    requireAuth,
    requireTenantScope,
    requirePermission('invoice.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const rows = await repo.listInvoices(await buildRepoCtx(req, prisma));
        res.json({ invoices: rows });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/invoices',
    requireAuth,
    requireTenantScope,
    requirePermission('invoice.create', 'invoice.edit'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(invoiceValidationSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.saveInvoice(await buildRepoCtx(req, prisma), validated as never);
        res.status(200).json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/invoices/:id/copy',
    requireAuth,
    requireTenantScope,
    requirePermission('invoice.create'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const invoice = await repo.copyInvoice(await buildRepoCtx(req, prisma), String(req.params.id));
        res.status(201).json({ invoice });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/invoices/:id/review',
    requireAuth,
    requireTenantScope,
    requirePermission('invoice.review', 'invoice.approve', 'invoice.edit'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const invoice = await repo.reviewInvoice(await buildRepoCtx(req, prisma), String(req.params.id));
        res.json({ invoice });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/invoices/:id/approve',
    requireAuth,
    requireTenantScope,
    requirePermission('invoice.approve'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const invoice = await repo.approveInvoice(await buildRepoCtx(req, prisma), String(req.params.id));
        res.json({ invoice });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/invoices/:id/post',
    requireAuth,
    requireTenantScope,
    requirePermission('invoice.post'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.postInvoiceAtomically(await buildRepoCtx(req, prisma), String(req.params.id));
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/invoices/:id/unpost',
    requireAuth,
    requireTenantScope,
    requirePermission('invoice.reverse', 'invoice.post'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.unpostInvoice(
          await buildRepoCtx(req, prisma),
          String(req.params.id),
          req.body?.reason
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/invoices/:id/reverse',
    requireAuth,
    requireTenantScope,
    requirePermission('invoice.reverse'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.reverseInvoice(
          await buildRepoCtx(req, prisma),
          String(req.params.id),
          String(req.body?.reason || 'عكس فاتورة مبيعات')
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.delete(
    '/api/erp/invoices/:id',
    requireAuth,
    requireTenantScope,
    requirePermission('invoice.delete'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.softDeleteInvoice(
          await buildRepoCtx(req, prisma),
          String(req.params.id),
          req.body?.reason
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  // Vouchers & Cashboxes
  app.post(
    '/api/erp/vouchers/batch',
    requireAuth,
    requireTenantScope,
    requirePermission('voucher.create'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(voucherBatchValidationSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.saveVoucherBatch(await buildRepoCtx(req, prisma), validated.lines as never);
        res.status(201).json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.delete(
    '/api/erp/vouchers/batch/:batchId',
    requireAuth,
    requireTenantScope,
    requirePermission('voucher.delete'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.softDeleteVoucherBatch(
          await buildRepoCtx(req, prisma),
          String(req.params.batchId)
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.delete(
    '/api/erp/vouchers/:id',
    requireAuth,
    requireTenantScope,
    requirePermission('voucher.delete'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.softDeleteVoucher(
          await buildRepoCtx(req, prisma),
          String(req.params.id)
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/cashbox-sessions/open',
    requireAuth,
    requireTenantScope,
    requirePermission('cashbox.manage_sessions'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(cashboxSessionOpenSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const session = await repo.openCashboxSession(await buildRepoCtx(req, prisma), validated);
        res.status(201).json({ session });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/cashbox-sessions/:id/close',
    requireAuth,
    requireTenantScope,
    requirePermission('cashbox.manage_sessions'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(cashboxSessionCloseSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const session = await repo.closeCashboxSession(
          await buildRepoCtx(req, prisma),
          String(req.params.id),
          validated
        );
        res.json({ session });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/cashbox-transfers',
    requireAuth,
    requireTenantScope,
    requirePermission('cashbox.transfer'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(cashboxTransferValidationSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.createCashboxTransfer(await buildRepoCtx(req, prisma), {
          ...validated,
          currencyCode: validated.currencyCode || 'YER',
        });
        res.status(201).json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  // Farmer Settlements
  app.post(
    '/api/erp/settlements',
    requireAuth,
    requireTenantScope,
    requirePermission('settlement.create'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(settlementValidationSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const settlement = await repo.createSettlement(await buildRepoCtx(req, prisma), validated as never);
        res.status(201).json({ settlement });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/settlements/:id/review',
    requireAuth,
    requireTenantScope,
    requirePermission('settlement.review', 'settlement.approve'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const settlement = await repo.reviewSettlement(
          await buildRepoCtx(req, prisma),
          String(req.params.id)
        );
        res.json({ settlement });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/settlements/:id/approve',
    requireAuth,
    requireTenantScope,
    requirePermission('settlement.approve'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const settlement = await repo.approveSettlement(
          await buildRepoCtx(req, prisma),
          String(req.params.id)
        );
        res.json({ settlement });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/settlements/:id/post',
    requireAuth,
    requireTenantScope,
    requirePermission('settlement.post'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const advanceIdsToOffset = Array.isArray(req.body?.advanceIdsToOffset)
          ? (req.body.advanceIdsToOffset as string[])
          : undefined;
        const result = await repo.postSettlement(
          await buildRepoCtx(req, prisma),
          String(req.params.id),
          advanceIdsToOffset
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/settlements/:id/reverse',
    requireAuth,
    requireTenantScope,
    requirePermission('settlement.reverse'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.reverseSettlement(
          await buildRepoCtx(req, prisma),
          String(req.params.id),
          String(req.body?.reason || 'عكس تسوية مزارع')
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  // Double-Entry Journals
  app.post(
    '/api/erp/journals',
    requireAuth,
    requireTenantScope,
    requirePermission('journal.create'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(journalEntryValidationSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const created = await repo.createJournalEntry(await buildRepoCtx(req, prisma), validated as never);
        res.status(201).json({ journalEntry: created });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/journals/upsert',
    requireAuth,
    requireTenantScope,
    requirePermission('journal.create'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(journalEntryValidationSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const saved = await repo.saveJournalEntry(await buildRepoCtx(req, prisma), validated as never);
        res.json({ journalEntry: saved });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/journals/:id/review',
    requireAuth,
    requireTenantScope,
    requirePermission('journal.review', 'journal.approve'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const reviewed = await repo.reviewJournalEntry(
          await buildRepoCtx(req, prisma),
          String(req.params.id)
        );
        res.json({ journalEntry: reviewed });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/journals/:id/approve',
    requireAuth,
    requireTenantScope,
    requirePermission('journal.approve', 'journal.post'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const approved = await repo.approveJournalEntry(
          await buildRepoCtx(req, prisma),
          String(req.params.id)
        );
        res.json({ journalEntry: approved });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/journals/:id/post',
    requireAuth,
    requireTenantScope,
    requirePermission('journal.post'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const posted = await repo.postJournalEntry(
          await buildRepoCtx(req, prisma),
          String(req.params.id)
        );
        res.json({ journalEntry: posted });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/journals/:id/reverse',
    requireAuth,
    requireTenantScope,
    requirePermission('journal.reverse'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const reason = String(req.body?.reason ?? 'عكس قيد محاسبي');
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.reverseJournalEntry(
          await buildRepoCtx(req, prisma),
          String(req.params.id),
          reason,
          req.body?.reversalDate
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.delete(
    '/api/erp/journals/:id',
    requireAuth,
    requireTenantScope,
    requirePermission('journal.create'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.softDeleteJournalEntry(
          await buildRepoCtx(req, prisma),
          String(req.params.id)
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  // Parties, Master Data & Chart of Accounts
  app.post(
    '/api/erp/suppliers',
    requireAuth,
    requireTenantScope,
    requirePermission('parties.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(supplierUpsertSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.upsertSupplier(await buildRepoCtx(req, prisma), validated as never);
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.delete(
    '/api/erp/suppliers/:id',
    requireAuth,
    requireTenantScope,
    requirePermission('parties.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.softDeleteSupplier(
          await buildRepoCtx(req, prisma),
          String(req.params.id)
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/customers',
    requireAuth,
    requireTenantScope,
    requirePermission('parties.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(customerUpsertSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.upsertCustomer(await buildRepoCtx(req, prisma), validated as never);
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.delete(
    '/api/erp/customers/:id',
    requireAuth,
    requireTenantScope,
    requirePermission('parties.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.softDeleteCustomer(
          await buildRepoCtx(req, prisma),
          String(req.params.id)
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/brokers',
    requireAuth,
    requireTenantScope,
    requirePermission('parties.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(brokerUpsertSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const broker = await repo.upsertBroker(await buildRepoCtx(req, prisma), validated as never);
        res.json({ broker });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.delete(
    '/api/erp/brokers/:id',
    requireAuth,
    requireTenantScope,
    requirePermission('parties.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.softDeleteBroker(
          await buildRepoCtx(req, prisma),
          String(req.params.id)
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/suppliers/bulk',
    requireAuth,
    requireTenantScope,
    requirePermission('parties.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({ items: z.array(supplierUpsertSchema).min(1).max(5000) });
        const validated = parseBody(schema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.bulkUpsertSuppliers(
          await buildRepoCtx(req, prisma),
          validated.items as never
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/customers/bulk',
    requireAuth,
    requireTenantScope,
    requirePermission('parties.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({ items: z.array(customerUpsertSchema).min(1).max(5000) });
        const validated = parseBody(schema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.bulkUpsertCustomers(
          await buildRepoCtx(req, prisma),
          validated.items as never
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/brokers/bulk',
    requireAuth,
    requireTenantScope,
    requirePermission('parties.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({ items: z.array(brokerUpsertSchema).min(1).max(5000) });
        const validated = parseBody(schema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.bulkUpsertBrokers(
          await buildRepoCtx(req, prisma),
          validated.items as never
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/items',
    requireAuth,
    requireTenantScope,
    requirePermission('masterdata.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(itemUpsertSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const item = await repo.upsertItem(await buildRepoCtx(req, prisma), validated as never);
        res.json({ item });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/items/bulk',
    requireAuth,
    requireTenantScope,
    requirePermission('masterdata.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const schema = z.object({ items: z.array(itemUpsertSchema).min(1).max(5000) });
        const validated = parseBody(schema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.bulkUpsertItems(
          await buildRepoCtx(req, prisma),
          validated.items as never
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.delete(
    '/api/erp/items/:id',
    requireAuth,
    requireTenantScope,
    requirePermission('masterdata.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        await repo.softDeleteItem(await buildRepoCtx(req, prisma), String(req.params.id));
        res.json({ ok: true });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/units',
    requireAuth,
    requireTenantScope,
    requirePermission('masterdata.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const unit = await repo.upsertUnit(await buildRepoCtx(req, prisma), req.body);
        res.json({ unit });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.delete(
    '/api/erp/units/:id',
    requireAuth,
    requireTenantScope,
    requirePermission('masterdata.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        await repo.softDeleteUnit(await buildRepoCtx(req, prisma), String(req.params.id));
        res.json({ ok: true });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/currencies',
    requireAuth,
    requireTenantScope,
    requirePermission('masterdata.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.upsertCurrency(await buildRepoCtx(req, prisma), req.body);
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.delete(
    '/api/erp/currencies/:id',
    requireAuth,
    requireTenantScope,
    requirePermission('masterdata.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        await repo.deleteCurrency(await buildRepoCtx(req, prisma), String(req.params.id));
        res.json({ ok: true });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/currencies/:id/default',
    requireAuth,
    requireTenantScope,
    requirePermission('masterdata.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.setDefaultCurrency(
          await buildRepoCtx(req, prisma),
          String(req.params.id)
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/account-groups',
    requireAuth,
    requireTenantScope,
    requirePermission('masterdata.manage', 'coa.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const group = await repo.upsertAccountGroup(await buildRepoCtx(req, prisma), req.body);
        res.json({ group });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.delete(
    '/api/erp/account-groups/:id',
    requireAuth,
    requireTenantScope,
    requirePermission('masterdata.manage', 'coa.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        await repo.deleteAccountGroup(await buildRepoCtx(req, prisma), String(req.params.id));
        res.json({ ok: true });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/customer-groups',
    requireAuth,
    requireTenantScope,
    requirePermission('masterdata.manage', 'parties.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const group = await repo.upsertCustomerGroup(await buildRepoCtx(req, prisma), req.body);
        res.json({ group });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.delete(
    '/api/erp/customer-groups/:id',
    requireAuth,
    requireTenantScope,
    requirePermission('masterdata.manage', 'parties.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        await repo.deleteCustomerGroup(await buildRepoCtx(req, prisma), String(req.params.id));
        res.json({ ok: true });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/supplier-groups',
    requireAuth,
    requireTenantScope,
    requirePermission('masterdata.manage', 'parties.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const group = await repo.upsertSupplierGroup(await buildRepoCtx(req, prisma), req.body);
        res.json({ group });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.delete(
    '/api/erp/supplier-groups/:id',
    requireAuth,
    requireTenantScope,
    requirePermission('masterdata.manage', 'parties.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        await repo.deleteSupplierGroup(await buildRepoCtx(req, prisma), String(req.params.id));
        res.json({ ok: true });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/chart-accounts',
    requireAuth,
    requireTenantScope,
    requirePermission('coa.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const account = await repo.upsertChartAccount(await buildRepoCtx(req, prisma), req.body);
        res.json({ account });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.delete(
    '/api/erp/chart-accounts/:id',
    requireAuth,
    requireTenantScope,
    requirePermission('coa.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        await repo.deleteChartAccount(await buildRepoCtx(req, prisma), String(req.params.id));
        res.json({ ok: true });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  // Organization, Settings, Users & Recycle Bin
  app.post(
    '/api/erp/org/branches',
    requireAuth,
    requireTenantScope,
    requirePermission('org.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const branch = await repo.addBranch(await buildRepoCtx(req, prisma), req.body);
        res.status(201).json({ branch });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/org/centers',
    requireAuth,
    requireTenantScope,
    requirePermission('org.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const center = await repo.addCenter(await buildRepoCtx(req, prisma), req.body);
        res.status(201).json({ center });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/org/periods/:id/toggle',
    requireAuth,
    requireTenantScope,
    requirePermission('org.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const period = await repo.togglePeriodStatus(
          await buildRepoCtx(req, prisma),
          String(req.params.id)
        );
        res.json({ period });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/org/operating-mode',
    requireAuth,
    requireTenantScope,
    requirePermission('org.manage', 'settings.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.updateCompanyOperatingMode(
          await buildRepoCtx(req, prisma),
          req.body?.operatingMode
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.put(
    '/api/erp/settings',
    requireAuth,
    requireTenantScope,
    requirePermission('settings.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(systemSettingsUpdateSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const settings = await repo.updateSettings(await buildRepoCtx(req, prisma), validated as never);
        res.json({ settings });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/users',
    requireAuth,
    requireTenantScope,
    requirePermission('users.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(createUserSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const user = await repo.createErpUser(await buildRepoCtx(req, prisma), {
          ...validated,
          branchId: validated.branchId || req.tenantScope!.branchId || 'br-main',
        });
        res.status(201).json({ user });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/users/:uid/role',
    requireAuth,
    requireTenantScope,
    requirePermission('users.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const user = await repo.updateUserRole(
          await buildRepoCtx(req, prisma),
          String(req.params.uid),
          req.body?.roleCode
        );
        res.json({ user });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/users/:uid/toggle-active',
    requireAuth,
    requireTenantScope,
    requirePermission('users.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const user = await repo.toggleUserActive(
          await buildRepoCtx(req, prisma),
          String(req.params.uid)
        );
        res.json({ user });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/users/:uid/reset-password',
    requireAuth,
    requireTenantScope,
    requirePermission('users.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(resetUserPasswordSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.resetUserPassword(
          await buildRepoCtx(req, prisma),
          String(req.params.uid),
          validated.newPassword
        );
        res.json({ ok: true, ...result });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.get(
    '/api/erp/users/me/shortcuts',
    requireAuth,
    requireTenantScope,
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const shortcutOverrides = await repo.getUserShortcuts(await buildRepoCtx(req, prisma));
        res.json({ shortcutOverrides });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.put(
    '/api/erp/users/me/shortcuts',
    requireAuth,
    requireTenantScope,
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(updateShortcutsSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const shortcutOverrides = await repo.updateUserShortcuts(
          await buildRepoCtx(req, prisma),
          validated.shortcutOverrides
        );
        res.json({ shortcutOverrides });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/roles/:roleId/toggle-permission',
    requireAuth,
    requireTenantScope,
    requirePermission('users.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const role = await repo.toggleRolePermission(
          await buildRepoCtx(req, prisma),
          String(req.params.roleId),
          req.body?.permission
        );
        res.json({ role });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/recycle-bin/:id/restore',
    requireAuth,
    requireTenantScope,
    requirePermission('recycle.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const workspace = await repo.restoreRecycleItem(
          await buildRepoCtx(req, prisma),
          String(req.params.id)
        );
        res.json({ workspace });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.delete(
    '/api/erp/recycle-bin/:id/hard',
    requireAuth,
    requireTenantScope,
    requirePermission('hard_delete'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        await repo.hardDeleteRecycleItem(await buildRepoCtx(req, prisma), String(req.params.id));
        res.json({ ok: true });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  // --------------------------------------------------------------------------
  // 5. Owned Inventory vs Consignment Trust Stock, Farmer Advances & Sync Replay
  // --------------------------------------------------------------------------
  app.get(
    '/api/inventory/state',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.view', 'masterdata.manage', 'invoice.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const state = await repo.listInventoryAndConsignmentState(await buildRepoCtx(req, prisma));
        res.json(state);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/inventory/owned/movements',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.manage', 'masterdata.manage', 'invoice.create', 'invoice.post'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(ownedMovementSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.recordOwnedStockMovement(await buildRepoCtx(req, prisma), validated as never);
        res.status(201).json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/inventory/owned/transfer',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.manage', 'masterdata.manage', 'invoice.create', 'invoice.post'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(ownedTransferSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.transferOwnedStock(await buildRepoCtx(req, prisma), validated);
        res.status(201).json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/consignment/lots',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.manage', 'invoice.create', 'invoice.post'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(consignmentLotCreateSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.createConsignmentLot(await buildRepoCtx(req, prisma), validated);
        res.status(201).json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/consignment/sales',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.manage', 'invoice.create', 'invoice.post'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(consignmentSaleSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.recordConsignmentSale(await buildRepoCtx(req, prisma), validated);
        res.status(201).json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/consignment/returns',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.manage', 'invoice.create', 'invoice.post'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(consignmentReturnSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.returnConsignmentToFarmer(await buildRepoCtx(req, prisma), validated);
        res.status(201).json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/consignment/damage',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.manage', 'invoice.edit', 'invoice.post'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(consignmentDamageSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.recordConsignmentDamage(await buildRepoCtx(req, prisma), validated);
        res.status(201).json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  // Farmer Cash & In-Kind Advances
  app.get(
    '/api/erp/advances',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.view', 'settlement.view', 'invoice.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const advances = await repo.listFarmerAdvances(await buildRepoCtx(req, prisma));
        res.json({ advances });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/advances',
    requireAuth,
    requireTenantScope,
    requirePermission('settlement.create', 'voucher.create', 'inventory.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(farmerAdvanceCreateSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const advance = await repo.createFarmerAdvance(await buildRepoCtx(req, prisma), validated);
        res.status(201).json({ advance });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/erp/advances/:id/post',
    requireAuth,
    requireTenantScope,
    requirePermission('settlement.approve', 'settlement.post', 'voucher.post'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.approveAndPostFarmerAdvance(
          await buildRepoCtx(req, prisma),
          String(req.params.id)
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  // Offline Sync Replay & Persistent Audit Log
  app.post(
    '/api/sync/replay',
    requireAuth,
    requireTenantScope,
    requirePermission('sync.manage', 'invoice.create', 'parties.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(syncReplaySchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.replaySyncOperations(
          await buildRepoCtx(req, prisma),
          validated.operations
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.get(
    '/api/sync/audit',
    requireAuth,
    requireTenantScope,
    requirePermission('sync.manage', 'audit.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const logs = await repo.listSyncAuditLogs(await buildRepoCtx(req, prisma));
        res.json({ logs });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  // --------------------------------------------------------------------------
  // 6. Encrypted Backups, Verification, Real Transactional Restore & CSV Export
  // --------------------------------------------------------------------------
  app.post(
    '/api/backup/create',
    requireAuth,
    requireTenantScope,
    requirePermission('backup.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const { data, passphrase, name, fromServer } = req.body ?? {};
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const ctx = await buildRepoCtx(req, prisma);

        const resolvedData: Record<string, unknown> =
          fromServer === true || !data
            ? await repo.exportCompanyBackupSnapshot(ctx)
            : (data as Record<string, unknown>);

        if (!resolvedData || typeof resolvedData !== 'object' || !Array.isArray(resolvedData.invoices)) {
          res.status(400).json({ error: 'بيانات النسخة الاحتياطية غير صالحة.' });
          return;
        }
        const plaintext = JSON.stringify(resolvedData);
        const encryptedEnvelope = encryptPayloadAes256Gcm(plaintext, passphrase);
        const snapName =
          typeof name === 'string' && name.trim()
            ? name.trim()
            : `FarmerTrustERP-Encrypted-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
        const backupId = `bak-${Date.now()}`;
        const counts = {
          invoices: Array.isArray(resolvedData.invoices) ? resolvedData.invoices.length : 0,
          suppliers: Array.isArray(resolvedData.suppliers) ? resolvedData.suppliers.length : 0,
          customers: Array.isArray(resolvedData.customers) ? resolvedData.customers.length : 0,
          vouchers: Array.isArray(resolvedData.vouchers) ? resolvedData.vouchers.length : 0,
          journalEntries: Array.isArray(resolvedData.journalEntries) ? resolvedData.journalEntries.length : 0,
          settlements: Array.isArray(resolvedData.settlements) ? resolvedData.settlements.length : 0,
        };
        const envelopeStr = JSON.stringify({
          app: 'FARMER TRUST ERP',
          schemaVersion: 3,
          companyId: req.tenantScope!.companyId,
          exportedAt: new Date().toISOString(),
          checksum: encryptedEnvelope.plaintextSha256,
          encryptedEnvelope,
          counts,
        });

        const saved = await repo.saveEncryptedBackupRecord(ctx, {
          id: backupId,
          name: snapName,
          createdAt: new Date().toISOString(),
          createdBy: req.authUser!.email,
          sizeBytes: Buffer.byteLength(envelopeStr, 'utf8'),
          checksum: encryptedEnvelope.plaintextSha256,
          counts,
          encryptedPayload: JSON.stringify(encryptedEnvelope),
        });

        res.status(201).json({
          snapshot: saved,
          backupFileContent: envelopeStr,
        });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.get(
    '/api/backup/:id/download',
    requireAuth,
    requireTenantScope,
    requirePermission('backup.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const result = await repo.getBackupSnapshotDownload(
          await buildRepoCtx(req, prisma),
          String(req.params.id)
        );
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/backup/run-scheduled',
    requireAuth,
    requireTenantScope,
    requirePermission('backup.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const repo = new PrismaErpRepository(prisma);
        const force = req.body?.force !== false;
        const result = await repo.runAutoBackupIfDue(req.tenantScope!.companyId, {
          force,
          actorEmail: req.authUser?.email,
        });
        res.json(result);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/backup/verify',
    requireAuth,
    requireTenantScope,
    requirePermission('backup.manage'),
    (req, res) => {
      try {
        const { payloadJson, payload, expectedChecksum, encryptedEnvelope, passphrase } = req.body ?? {};
        if (encryptedEnvelope) {
          const decrypted = decryptPayloadAes256Gcm(
            encryptedEnvelope as EncryptedPayloadEnvelope,
            typeof passphrase === 'string' ? passphrase : undefined
          );
          const parsed = JSON.parse(decrypted) as Record<string, unknown>;
          const validStructure =
            Array.isArray(parsed.invoices) &&
            Array.isArray(parsed.suppliers) &&
            Array.isArray(parsed.customers) &&
            Array.isArray(parsed.chartAccounts);
          res.json({
            valid: validStructure,
            encryptedVerified: true,
            checksum: computeSha256HexServer(decrypted),
            sizeBytes: Buffer.byteLength(decrypted, 'utf8'),
          });
          return;
        }

        const raw = typeof payloadJson === 'string' ? payloadJson : payload;
        if (typeof raw !== 'string') {
          res.status(400).json({ valid: false, error: 'payloadJson string required' });
          return;
        }
        const checksum = computeSha256HexServer(raw);
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const validStructure =
          Array.isArray(parsed.invoices) &&
          Array.isArray(parsed.suppliers) &&
          Array.isArray(parsed.customers) &&
          Array.isArray(parsed.chartAccounts);
        const checksumMatches = expectedChecksum ? checksum === expectedChecksum : true;
        res.json({
          valid: validStructure && checksumMatches,
          checksum,
          sizeBytes: Buffer.byteLength(raw, 'utf8'),
        });
      } catch (error) {
        res.status(400).json({ valid: false, error: error instanceof Error ? error.message : 'Invalid backup JSON' });
      }
    }
  );

  app.post(
    '/api/backup/restore',
    requireAuth,
    requireTenantScope,
    requirePermission('backup.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const { encryptedEnvelope, passphrase, rawBackupJson, applyToDatabase } = req.body ?? {};
        let restoredData: Record<string, unknown>;

        if (encryptedEnvelope) {
          const plaintext = decryptPayloadAes256Gcm(
            encryptedEnvelope as EncryptedPayloadEnvelope,
            typeof passphrase === 'string' ? passphrase : undefined
          );
          restoredData = JSON.parse(plaintext) as Record<string, unknown>;
        } else if (typeof rawBackupJson === 'string') {
          const parsedFile = JSON.parse(rawBackupJson) as {
            encryptedEnvelope?: EncryptedPayloadEnvelope;
            checksum?: string;
            data?: Record<string, unknown>;
            companyId?: string;
          };
          if (parsedFile.companyId && parsedFile.companyId !== req.tenantScope!.companyId) {
            res.status(403).json({ ok: false, error: 'Forbidden: Backup belongs to a different company.' });
            return;
          }
          if (parsedFile.encryptedEnvelope) {
            const plaintext = decryptPayloadAes256Gcm(
              parsedFile.encryptedEnvelope,
              typeof passphrase === 'string' ? passphrase : undefined
            );
            restoredData = JSON.parse(plaintext) as Record<string, unknown>;
          } else if (parsedFile.data) {
            const rawData = JSON.stringify(parsedFile.data);
            if (parsedFile.checksum && computeSha256HexServer(rawData) !== parsedFile.checksum) {
              res.status(400).json({ ok: false, error: 'SHA-256 checksum verification failed.' });
              return;
            }
            restoredData = parsedFile.data;
          } else {
            res.status(400).json({ ok: false, error: 'Invalid backup envelope format.' });
            return;
          }
        } else {
          res.status(400).json({ ok: false, error: 'Backup payload required.' });
          return;
        }

        if (!Array.isArray(restoredData.invoices) || !Array.isArray(restoredData.suppliers)) {
          res.status(400).json({ ok: false, error: 'Restored backup structure is incomplete.' });
          return;
        }

        const isFullDbSnapshot =
          applyToDatabase === true ||
          (Array.isArray(restoredData.cashboxes) &&
            Array.isArray(restoredData.branches) &&
            restoredData.invoices.every(
              (inv) =>
                Boolean(inv) &&
                typeof inv === 'object' &&
                Boolean((inv as Record<string, unknown>).supplierId) &&
                Boolean((inv as Record<string, unknown>).cashboxId)
            ));

        if (isFullDbSnapshot && applyToDatabase !== false) {
          const prisma = await resolvePrisma();
          const repo = new PrismaErpRepository(prisma);
          const ctx = await buildRepoCtx(req, prisma);
          const restored = await repo.restoreCompanyBackupTransactionally(
            ctx,
            restoredData,
            req.authUser!.email
          );
          res.json({
            ok: true,
            companyId: req.tenantScope!.companyId,
            checksum: computeSha256HexServer(JSON.stringify(restoredData)),
            safetyBackupId: restored.safetyBackupId,
            verification: restored.verification,
            workspace: restored.workspace,
            data: restoredData,
          });
          return;
        }

        res.json({
          ok: true,
          companyId: req.tenantScope!.companyId,
          checksum: computeSha256HexServer(JSON.stringify(restoredData)),
          data: restoredData,
        });
      } catch (error) {
        if (error instanceof TenantIsolationError) {
          res.status(403).json({ ok: false, error: error.message });
          return;
        }
        res.status(400).json({
          ok: false,
          error: error instanceof Error ? error.message : 'Backup restore verification failed.',
        });
      }
    }
  );

  app.post(
    '/api/reports/export-csv',
    requireAuth,
    requireTenantScope,
    requirePermission('reports.view', 'reports.financial_statements'),
    (req, res) => {
      try {
        const { headers, rows, filename = 'report.csv' } = req.body ?? {};
        if (!Array.isArray(headers) || !Array.isArray(rows)) {
          res.status(400).json({ error: 'headers and rows arrays required' });
          return;
        }
        const escape = (cell: unknown) => {
          const str = String(cell ?? '');
          return `"${str.replace(/"/g, '""')}"`;
        };
        const csv =
          '\uFEFF' +
          [headers.map(escape).join(','), ...rows.map((r: unknown[]) => r.map(escape).join(','))].join('\n');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"`);
        res.send(csv);
      } catch (error) {
        res.status(500).json({ error: error instanceof Error ? error.message : 'CSV export failed' });
      }
    }
  );

  // --------------------------------------------------------------------------
  // 7. Hardened reset-demo Protection & Migration Parity Report
  // --------------------------------------------------------------------------
  app.post(
    '/api/admin/reset-demo',
    requireAuth,
    requireRole('super_admin'),
    requireTenantScope,
    async (req: AuthenticatedRequest, res) => {
      if (process.env.NODE_ENV === 'production') {
        res.status(403).json({ error: 'Forbidden: reset-demo is permanently disabled in production.' });
        return;
      }
      if (process.env.ALLOW_DEMO_RESET !== 'true') {
        res.status(403).json({
          error: 'Forbidden: ALLOW_DEMO_RESET=true must be explicitly enabled to reset a demo workspace.',
        });
        return;
      }
      if (req.body?.confirmPhrase !== 'RESET_DEMO_DATA') {
        res.status(400).json({
          error: 'Invalid confirmation phrase. Provide confirmPhrase: "RESET_DEMO_DATA".',
        });
        return;
      }

      try {
        const prisma = await resolvePrisma();
        const company = await prisma.company.findUnique({
          where: { id: req.tenantScope!.companyId },
        });
        if (!company || !company.isDemo) {
          res.status(403).json({
            error: 'Forbidden: Target company is not marked as a demo company (isDemo=true).',
          });
          return;
        }

        await prisma.auditLog.create({
          data: {
            id: `aud-reset-${Date.now()}`,
            companyId: company.id,
            actorUid: req.authUser!.uid,
            actorName: req.authUser!.email,
            actorRole: req.authUser!.roleCode,
            action: 'reset_demo_authorized',
            entityType: 'company',
            entityId: company.id,
            summary: `تنفيذ إعادة ضبط مرخصة لبيئة التجربة (${company.name})`,
          },
        });

        res.json({
          ok: true,
          companyId: company.id,
          message: 'Authorized demo reset validated and logged.',
        });
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.post(
    '/api/migration/parity',
    requireAuth,
    requireTenantScope,
    requirePermission('sync.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const report = await computeMigrationParityReport(
          prisma,
          req.tenantScope!.companyId,
          (req.body?.firestoreCounts as Record<string, number>) ?? {}
        );
        res.json(report);
      } catch (error) {
        handleDomainError(res, error);
      }
    }
  );

  app.use('/api', createCommercialRouter(resolvePrisma));

  return app;
}
