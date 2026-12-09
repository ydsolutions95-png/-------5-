import crypto from 'crypto';
import { PrismaClient } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { getApps, initializeApp } from 'firebase-admin/app';
import { DecodedIdToken, getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { DEFAULT_ROLES } from '../core/rbac';
import { getPrismaClient } from '../db/prisma';
import { PermissionKey, RoleCode } from '../types/accounting';

if (!getApps().length) {
  initializeApp({
    projectId: firebaseConfig.projectId,
  });
}

const adminAuth = getAuth();

export const SESSION_COOKIE_NAME = 'erp_session';

let ephemeralSigningKey: string | null = null;

function getTokenSigningSecret(): string {
  const configured = process.env.AUTH_TOKEN_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'FATAL SECURITY ERROR: AUTH_TOKEN_SECRET (>=16 chars) must be configured in production.'
    );
  }
  if (!ephemeralSigningKey) {
    ephemeralSigningKey = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralSigningKey;
}

export interface ServerTokenPayload {
  uid: string;
  email: string;
  displayName?: string;
  code?: string;
  roleCode: RoleCode;
  companyId: string;
  branchId: string;
  centerId?: string;
  authProvider: 'server_session' | 'firebase';
  jti?: string;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  authUser?: ServerTokenPayload;
  authSource?: 'bearer' | 'cookie';
  tenantScope?: {
    companyId: string;
    branchId?: string;
    centerId?: string;
  };
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function signServerToken(
  payload: Omit<ServerTokenPayload, 'exp'>,
  ttlSeconds = 60 * 60 * 8
): string {
  const full: ServerTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const bodyB64 = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getTokenSigningSecret())
    .update(bodyB64)
    .digest('base64url');
  return `${bodyB64}.${sig}`;
}

export function verifyServerToken(token: string): ServerTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [bodyB64, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getTokenSigningSecret())
    .update(bodyB64)
    .digest('base64url');

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8')) as ServerTokenPayload;
    if (!decoded.uid || !decoded.companyId || decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string') {
    const first = forwardedProto.split(',')[0].trim().toLowerCase();
    if (first === 'https') return true;
  }
  return false;
}

export function setSessionCookie(
  req: Request,
  res: Response,
  token: string,
  ttlSeconds = 60 * 60 * 8
): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    `Max-Age=${Math.max(60, Math.floor(ttlSeconds))}`,
    'Path=/',
    'HttpOnly',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    parts.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'Path=/',
    'HttpOnly',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    parts.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export async function createPersistedServerSession(
  prisma: PrismaClient,
  req: Request,
  payload: Omit<ServerTokenPayload, 'exp' | 'jti'>,
  ttlSeconds = 60 * 60 * 8
): Promise<{ token: string; sessionId: string; expiresAt: Date }> {
  const sessionId = `sess-${crypto.randomBytes(12).toString('hex')}`;
  const token = signServerToken({ ...payload, jti: sessionId }, ttlSeconds);
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
  const ipAddress =
    (typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0].trim()
      : req.ip) || undefined;
  const userAgent = req.get('user-agent')?.slice(0, 250) || undefined;

  await prisma.serverSession.create({
    data: {
      id: sessionId,
      tokenHash: hashSessionToken(token),
      uid: payload.uid,
      email: payload.email,
      roleCode: payload.roleCode,
      companyId: payload.companyId,
      branchId: payload.branchId,
      authProvider: payload.authProvider,
      expiresAt,
      userAgent: userAgent ?? '',
      ipAddress: ipAddress ?? '',
      lastSeenAt: new Date(),
    },
  });

  return { token, sessionId, expiresAt };
}

export async function revokeServerSession(
  prisma: PrismaClient,
  params: { jti?: string; rawToken?: string }
): Promise<void> {
  const now = new Date();
  if (params.jti) {
    await prisma.serverSession
      .updateMany({
        where: { id: params.jti, revokedAt: null },
        data: { revokedAt: now },
      })
      .catch(() => {});
  }
  if (params.rawToken) {
    await prisma.serverSession
      .updateMany({
        where: { tokenHash: hashSessionToken(params.rawToken), revokedAt: null },
        data: { revokedAt: now },
      })
      .catch(() => {});
  }
}

export function extractRequestToken(req: Request): {
  token: string | null;
  source: 'bearer' | 'cookie' | null;
} {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim();
    if (token) return { token, source: 'bearer' };
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME]?.trim();
  if (cookieToken) return { token: cookieToken, source: 'cookie' };
  return { token: null, source: null };
}

export async function verifyFirebaseIdToken(idToken: string): Promise<DecodedIdToken> {
  return adminAuth.verifyIdToken(idToken);
}

export function createAuthRateLimiter(options?: { windowMs?: number; maxAttempts?: number }) {
  const windowMs = options?.windowMs ?? 5 * 60 * 1000;
  const maxAttempts = options?.maxAttempts ?? 40;
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const ip =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : req.ip) || 'unknown';
    const key = `${ip}:${req.path}`;
    const current = buckets.get(key);
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      if (buckets.size > 500) {
        for (const [k, v] of buckets.entries()) {
          if (v.resetAt <= now) buckets.delete(k);
        }
      }
      next();
      return;
    }
    if (current.count >= maxAttempts) {
      res.status(429).json({
        error: 'تم تجاوز الحد الأقصى لمحاولات الدخول مؤقتاً. يرجى المحاولة بعد قليل.',
      });
      return;
    }
    current.count += 1;
    next();
  };
}

async function resolveRequestPrisma(req: Request) {
  const resolver = req.app?.locals?.resolvePrisma as
    | (() => Promise<PrismaClient>)
    | undefined;
  return resolver ? resolver() : getPrismaClient();
}

function isSameOriginCookieMutationAllowed(req: Request): boolean {
  if (req.header('x-requested-with') === 'XMLHttpRequest') return true;
  const origin = req.get('origin');
  const host = req.get('host');
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const { token, source } = extractRequestToken(req);
  if (!token || !source) {
    res.status(401).json({ error: 'Unauthorized: Valid session or Bearer token required.' });
    return;
  }

  // CSRF check for state-changing requests authenticated via cookies
  if (
    source === 'cookie' &&
    !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase()) &&
    !isSameOriginCookieMutationAllowed(req)
  ) {
    res.status(403).json({ error: 'Forbidden: Cross-site request blocked by CSRF protection.' });
    return;
  }

  req.authSource = source;

  // 1. Verify HMAC-signed server session token
  try {
    const session = verifyServerToken(token);
    if (session) {
      const prisma = await resolveRequestPrisma(req);
      if (session.jti) {
        const persisted = await prisma.serverSession.findUnique({
          where: { id: session.jti },
        });
        if (
          !persisted ||
          persisted.revokedAt !== null ||
          persisted.expiresAt.getTime() < Date.now()
        ) {
          res.status(401).json({ error: 'Unauthorized: Session revoked or expired.' });
          return;
        }
        // Throttled touch of lastSeenAt (every 60s)
        if (
          !persisted.lastSeenAt ||
          Date.now() - persisted.lastSeenAt.getTime() > 60_000
        ) {
          void prisma.serverSession
            .update({
              where: { id: session.jti },
              data: { lastSeenAt: new Date() },
            })
            .catch(() => {});
        }
      }

      const userRow = await prisma.erpUser.findUnique({ where: { uid: session.uid } });
      if (userRow && !userRow.isActive) {
        res.status(403).json({ error: 'Forbidden: User account is disabled.' });
        return;
      }
      if (!userRow && session.uid !== 'env-admin') {
        res.status(401).json({ error: 'Unauthorized: User profile no longer exists.' });
        return;
      }

      req.authUser = {
        ...session,
        roleCode: (userRow?.roleCode as RoleCode | undefined) ?? session.roleCode,
        companyId: userRow?.companyId ?? session.companyId,
        branchId: userRow?.branchId ?? session.branchId,
        displayName: userRow?.displayName ?? session.displayName,
        code: userRow?.code ?? session.code,
        centerId: userRow?.centerId ?? session.centerId,
      };
      next();
      return;
    }
  } catch {
    res.status(500).json({ error: 'Authentication verification failed.' });
    return;
  }

  // 2. Verify Firebase ID Token (verifyIdToken requires no IAM privileges)
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email_verified) {
      res.status(403).json({ error: 'Forbidden: Verified email required.' });
      return;
    }
    const prisma = await resolveRequestPrisma(req);
    const userRow = await prisma.erpUser.findUnique({ where: { uid: decoded.uid } });
    // Strictly read role from persisted DB user row; never auto-grant super_admin from static emails
    const roleCode = (userRow?.roleCode as RoleCode | undefined) ?? 'sales_entry';
    const companyId = userRow?.companyId ?? 'comp-main';
    const branchId = userRow?.branchId ?? 'br-main';
    if (userRow && !userRow.isActive) {
      res.status(403).json({ error: 'Forbidden: User account is disabled.' });
      return;
    }
    req.authUser = {
      uid: decoded.uid,
      email: decoded.email ?? '',
      displayName: userRow?.displayName ?? decoded.name ?? decoded.email ?? '',
      code: userRow?.code ?? undefined,
      roleCode,
      companyId,
      branchId,
      centerId: userRow?.centerId ?? undefined,
      authProvider: 'firebase',
      exp: decoded.exp ?? Math.floor(Date.now() / 1000) + 3600,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Unauthorized: Invalid or expired authentication token.' });
  }
}

export function requireRole(...allowedRoles: RoleCode[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.roleCode)) {
      res.status(403).json({
        error: `Forbidden: Role "${req.authUser.roleCode}" lacks permission for this action.`,
      });
      return;
    }
    next();
  };
}

export async function getEffectivePermissions(
  prisma: PrismaClient,
  companyId: string,
  roleCode: RoleCode
): Promise<PermissionKey[]> {
  if (roleCode === 'super_admin') {
    const allDefault = DEFAULT_ROLES.find((r) => r.code === 'super_admin');
    return allDefault?.permissions ?? [];
  }
  const dbRole = await prisma.roleDefinition.findFirst({
    where: { companyId, code: roleCode },
  });
  if (dbRole?.permissions) {
    try {
      const rawPerms =
        typeof dbRole.permissions === 'string'
          ? JSON.parse(dbRole.permissions)
          : dbRole.permissions;
      if (Array.isArray(rawPerms)) return rawPerms as PermissionKey[];
    } catch {
      // Fallback to default role definition
    }
  }
  return DEFAULT_ROLES.find((r) => r.code === roleCode)?.permissions ?? [];
}

/**
 * Granular server-side RBAC enforcement backed by company RoleDefinition rows in PostgreSQL.
 * User passes if they hold AT LEAST ONE of the listed permissions (or `super_admin`).
 */
export function requirePermission(...requiredPermissions: PermissionKey[]) {
  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (req.authUser.roleCode === 'super_admin') {
      next();
      return;
    }
    try {
      const prisma = await resolveRequestPrisma(req);
      const companyId = req.tenantScope?.companyId ?? req.authUser.companyId;
      const perms = await getEffectivePermissions(prisma, companyId, req.authUser.roleCode);
      const allowed = requiredPermissions.some((p) => perms.includes(p));
      if (!allowed) {
        res.status(403).json({
          error: `Forbidden: الصلاحيات المطلوبة (${requiredPermissions.join(', ')}) غير متوفرة لدور "${req.authUser.roleCode}".`,
        });
        return;
      }
      next();
    } catch {
      res.status(500).json({ error: 'RBAC permission resolution failed.' });
    }
  };
}

/**
 * Enforces strict server-side company and branch isolation on every request.
 * Prevents cross-tenant access (403 Forbidden).
 */
export async function requireTenantScope(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!req.authUser) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const headerCompany = req.header('x-company-id')?.trim();
  const queryCompany = typeof req.query.companyId === 'string' ? req.query.companyId.trim() : undefined;
  const bodyCompany =
    req.body && typeof req.body.companyId === 'string' ? req.body.companyId.trim() : undefined;
  const requestedCompanyId = headerCompany || queryCompany || bodyCompany || req.authUser.companyId;

  if (requestedCompanyId !== req.authUser.companyId) {
    if (req.authUser.roleCode === 'super_admin') {
      try {
        const prisma = await resolveRequestPrisma(req);
        const targetCompany = await prisma.company.findUnique({ where: { id: requestedCompanyId } });
        if (!targetCompany || targetCompany.ownerUid !== req.authUser.uid) {
          res.status(403).json({
            error: `Forbidden: Cross-company access denied (${requestedCompanyId}).`,
          });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Forbidden: Cross-company access denied.' });
        return;
      }
    } else {
      res.status(403).json({
        error: `Forbidden: User scoped to company "${req.authUser.companyId}" cannot access "${requestedCompanyId}".`,
      });
      return;
    }
  }

  const headerBranch = req.header('x-branch-id')?.trim();
  const queryBranch = typeof req.query.branchId === 'string' ? req.query.branchId.trim() : undefined;
  const bodyBranch =
    req.body && typeof req.body.branchId === 'string' ? req.body.branchId.trim() : undefined;
  const requestedBranchId = headerBranch || queryBranch || bodyBranch;

  if (
    requestedBranchId &&
    req.authUser.branchId &&
    requestedBranchId !== req.authUser.branchId &&
    req.authUser.roleCode !== 'super_admin' &&
    req.authUser.roleCode !== 'agency_manager'
  ) {
    res.status(403).json({
      error: `Forbidden: User scoped to branch "${req.authUser.branchId}" cannot access "${requestedBranchId}".`,
    });
    return;
  }

  const headerCenter = req.header('x-center-id')?.trim();
  const queryCenter = typeof req.query.centerId === 'string' ? req.query.centerId.trim() : undefined;
  const bodyCenter =
    req.body && typeof req.body.centerId === 'string' ? req.body.centerId.trim() : undefined;
  const requestedCenterId = headerCenter || queryCenter || bodyCenter;

  if (
    requestedCenterId &&
    req.authUser.centerId &&
    requestedCenterId !== req.authUser.centerId &&
    req.authUser.roleCode !== 'super_admin' &&
    req.authUser.roleCode !== 'agency_manager'
  ) {
    res.status(403).json({
      error: `Forbidden: User scoped to center "${req.authUser.centerId}" cannot access "${requestedCenterId}".`,
    });
    return;
  }

  req.tenantScope = {
    companyId: requestedCompanyId,
    branchId: requestedBranchId || req.authUser.branchId || undefined,
    centerId: requestedCenterId || req.authUser.centerId || undefined,
  };
  next();
}
