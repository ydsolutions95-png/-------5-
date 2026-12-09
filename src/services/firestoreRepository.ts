import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebaseClient';
import { AuditLogRecord, ErpUserProfile, RoleCode } from '../types/accounting';

function sanitizeId(raw: string, fallback = 'rec_default'): string {
  const cleaned = (raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned.length > 0 ? cleaned : fallback;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(',')}}`;
}

function toFirestoreMap(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const serialized = JSON.parse(JSON.stringify(value)) as unknown;
  if (serialized && typeof serialized === 'object' && !Array.isArray(serialized)) {
    return serialized as Record<string, unknown>;
  }
  return { value: serialized };
}

export async function bootstrapAuthenticatedUser(
  firebaseUser: User,
  companyId = 'comp-main'
): Promise<ErpUserProfile> {
  const uid = firebaseUser.uid;
  const email = firebaseUser.email || '';

  // Strictly check persisted /admins/{uid} without any hardcoded static email auto-promotion
  let isPersistedAdmin = false;
  try {
    const adminSnap = await getDoc(doc(db, 'admins', uid));
    isPersistedAdmin = adminSnap.exists();
  } catch {
    isPersistedAdmin = false;
  }

  const userPath = `users/${uid}`;
  let roleCode: RoleCode = isPersistedAdmin ? 'super_admin' : 'sales_entry';
  let displayName = firebaseUser.displayName || email.split('@')[0] || 'مستخدم النظام';
  let activeCompanyId = sanitizeId(companyId, 'comp-main');
  let branchId = 'br-main';
  let centerId = 'ctr-1';
  let isActive = true;
  let code = `USR-${uid.slice(0, 5).toUpperCase()}`;

  try {
    const userSnap = await getDoc(doc(db, 'users', uid));
    if (!userSnap.exists()) {
      // If default comp-main is already owned by another account, provision a tenant-isolated company for this user
      if (!isPersistedAdmin) {
        try {
          const probeSnap = await getDoc(doc(db, 'companies', activeCompanyId));
          if (probeSnap.exists() && probeSnap.data()?.ownerId !== uid) {
            activeCompanyId = sanitizeId(`comp-${uid.slice(0, 12)}`, `comp-${uid.slice(0, 8)}`);
          }
        } catch {
          activeCompanyId = sanitizeId(`comp-${uid.slice(0, 12)}`, `comp-${uid.slice(0, 8)}`);
        }
      }

      await setDoc(doc(db, 'users', uid), {
        uid,
        displayName: displayName.slice(0, 120) || 'مستخدم النظام',
        code: code.slice(0, 32),
        roleCode,
        companyId: activeCompanyId,
        branchId,
        centerId,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const data = userSnap.data();
      roleCode = (data.roleCode as RoleCode) || roleCode;
      displayName = (data.displayName as string) || displayName;
      activeCompanyId = sanitizeId((data.companyId as string) || activeCompanyId, activeCompanyId);
      branchId = (data.branchId as string) || branchId;
      centerId = (data.centerId as string) || centerId;
      isActive = data.isActive !== false;
      code = (data.code as string) || code;
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, userPath);
  }

  const privatePath = `users/${uid}/private/info`;
  try {
    const privSnap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
    if (!privSnap.exists()) {
      await setDoc(doc(db, 'users', uid, 'private', 'info'), {
        uid,
        email: (email || `${uid}@local.user`).slice(0, 160),
        phone: (firebaseUser.phoneNumber || '').slice(0, 32),
        lastLoginAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'users', uid, 'private', 'info'), {
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, privatePath);
  }

  // Ensure root company exists for this user/admin
  const compPath = `companies/${activeCompanyId}`;
  try {
    const compSnap = await getDoc(doc(db, 'companies', activeCompanyId));
    if (!compSnap.exists()) {
      await setDoc(doc(db, 'companies', activeCompanyId), {
        id: activeCompanyId,
        ownerId: uid,
        code: 'FT-01',
        name: 'وكالة أبوبشير الطيري وهيثم أبو راس لتسويق المنتجات الزراعية',
        baseCurrencyCode: 'YER',
        operatingMode: 'consignment_only',
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, compPath);
  }

  return {
    uid,
    code,
    displayName,
    email,
    phone: firebaseUser.phoneNumber || '',
    roleCode,
    companyId: activeCompanyId,
    branchId,
    centerId,
    isActive,
    lastLoginAt: new Date().toISOString(),
  };
}

export async function saveWorkspaceCollection<T extends { id: string }>(
  companyId: string,
  collectionName: string,
  entityType: string,
  items: T[],
  ownerId: string,
  actorUid: string
): Promise<void> {
  if (!items.length) return;
  const cleanCompanyId = sanitizeId(companyId, 'comp-main');
  const colPath = `companies/${cleanCompanyId}/${collectionName}`;
  try {
    const colRef = collection(db, 'companies', cleanCompanyId, collectionName);
    // List existing owner-scoped records so updates preserve createdAt/createdBy/ownerId
    // and never trigger immutable-field or terminal-status rule violations.
    const existingSnap = await getDocs(query(colRef, where('ownerId', '==', ownerId)));
    const existingMeta = new Map<
      string,
      { version: number; status: string; isDeleted: boolean; payloadSig: string }
    >();
    existingSnap.forEach((docSnap) => {
      const data = docSnap.data();
      existingMeta.set(docSnap.id, {
        version: typeof data.version === 'number' && Number.isFinite(data.version) ? Math.trunc(data.version) : 1,
        status: typeof data.status === 'string' ? data.status : 'active',
        isDeleted: Boolean(data.isDeleted),
        payloadSig: stableStringify(data.payload ?? {}),
      });
    });

    const deduped = new Map<string, T>();
    for (const item of items) {
      const cleanId = sanitizeId(item.id);
      deduped.set(cleanId, item);
    }

    type WriteOp =
      | { kind: 'create'; cleanId: string; data: Record<string, unknown> }
      | { kind: 'update'; cleanId: string; data: Record<string, unknown> };

    const ops: WriteOp[] = [];
    for (const [cleanId, item] of deduped.entries()) {
      const rec = item as unknown as Record<string, unknown>;
      const cleanPayload = JSON.parse(JSON.stringify(item)) as Record<string, unknown>;
      const payloadSig = stableStringify(cleanPayload);
      const rawStatus =
        typeof rec.lifecycleStatus === 'string'
          ? rec.lifecycleStatus
          : typeof rec.status === 'string'
          ? rec.status
          : 'active';
      const cleanStatus = (rawStatus.trim() || 'active').slice(0, 48);
      const cleanIsDeleted = Boolean(rec.isDeleted);
      const rawVer =
        typeof rec.version === 'number' && Number.isFinite(rec.version) ? Math.trunc(rec.version) : 1;
      const itemVersion = Math.max(1, rawVer);

      const prev = existingMeta.get(cleanId);
      if (prev) {
        // Respect terminal state locking in firestore.rules (reversed / cancelled)
        if (prev.status === 'reversed' || prev.status === 'cancelled') {
          continue;
        }
        // Skip redundant writes when nothing changed
        if (
          prev.payloadSig === payloadSig &&
          prev.status === cleanStatus &&
          prev.isDeleted === cleanIsDeleted
        ) {
          continue;
        }
        ops.push({
          kind: 'update',
          cleanId,
          data: {
            status: cleanStatus,
            payload: cleanPayload,
            isDeleted: cleanIsDeleted,
            version: Math.max(1, prev.version, itemVersion),
            updatedBy: actorUid,
            updatedAt: serverTimestamp(),
          },
        });
      } else {
        ops.push({
          kind: 'create',
          cleanId,
          data: {
            id: cleanId,
            ownerId,
            companyId: cleanCompanyId,
            entityType,
            status: cleanStatus,
            payload: cleanPayload,
            isDeleted: cleanIsDeleted,
            version: itemVersion,
            createdBy: actorUid,
            updatedBy: actorUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
      }
    }

    if (!ops.length) return;

    // Batch up to 400 operations per Firestore WriteBatch
    const chunkSize = 400;
    for (let i = 0; i < ops.length; i += chunkSize) {
      const chunk = ops.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, 'companies', cleanCompanyId, collectionName, op.cleanId);
        if (op.kind === 'create') {
          batch.set(ref, op.data);
        } else {
          batch.update(ref, op.data);
        }
      }
      await batch.commit();
    }
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, colPath);
  }
}

export const WORKSPACE_SYNC_COLLECTIONS = [
  'invoices',
  'suppliers',
  'customers',
  'vouchers',
  'journalEntries',
  'settlements',
] as const;

export type WorkspaceSyncCollectionName = (typeof WORKSPACE_SYNC_COLLECTIONS)[number];

export interface WorkspaceCollectionSyncStatus {
  collectionName: WorkspaceSyncCollectionName;
  cloudCount: number;
  activeCloudCount: number;
  deletedCloudCount: number;
  lastUpdatedAt: string | null;
}

function extractIsoTimestamp(raw: unknown): string | null {
  if (!raw) return null;
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'object' && raw !== null && 'toDate' in raw && typeof (raw as { toDate: () => Date }).toDate === 'function') {
    try {
      return (raw as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

export async function inspectWorkspaceCollectionStatus(
  companyId: string,
  collectionName: WorkspaceSyncCollectionName,
  ownerId: string
): Promise<WorkspaceCollectionSyncStatus> {
  const cleanCompanyId = sanitizeId(companyId, 'comp-main');
  const colPath = `companies/${cleanCompanyId}/${collectionName}`;
  try {
    const colRef = collection(db, 'companies', cleanCompanyId, collectionName);
    // Strictly enforce ownerId filter matching firestore.rules allow list
    const q = query(colRef, where('ownerId', '==', ownerId));
    const snap = await getDocs(q);
    let activeCloudCount = 0;
    let deletedCloudCount = 0;
    let lastUpdatedAt: string | null = null;

    snap.forEach((docSnap) => {
      const data = docSnap.data();
      if (data?.isDeleted) {
        deletedCloudCount += 1;
      } else {
        activeCloudCount += 1;
      }
      const ts = extractIsoTimestamp(data?.updatedAt) || extractIsoTimestamp(data?.createdAt);
      if (ts && (!lastUpdatedAt || ts > lastUpdatedAt)) {
        lastUpdatedAt = ts;
      }
    });

    return {
      collectionName,
      cloudCount: snap.size,
      activeCloudCount,
      deletedCloudCount,
      lastUpdatedAt,
    };
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, colPath);
  }
}

export async function inspectAllWorkspaceSyncStatus(
  companyId: string,
  ownerId: string
): Promise<Record<WorkspaceSyncCollectionName, WorkspaceCollectionSyncStatus>> {
  const results = await Promise.all(
    WORKSPACE_SYNC_COLLECTIONS.map((colName) =>
      inspectWorkspaceCollectionStatus(companyId, colName, ownerId)
    )
  );
  const out = {} as Record<WorkspaceSyncCollectionName, WorkspaceCollectionSyncStatus>;
  for (const r of results) {
    out[r.collectionName] = r;
  }
  return out;
}

export async function loadWorkspaceCollection<T>(
  companyId: string,
  collectionName: string,
  ownerId: string,
  _isVerifiedAdmin = false
): Promise<T[] | null> {
  const cleanCompanyId = sanitizeId(companyId, 'comp-main');
  const colPath = `companies/${cleanCompanyId}/${collectionName}`;
  try {
    const colRef = collection(db, 'companies', cleanCompanyId, collectionName);
    // Always enforce ownerId filter so queries match firestore.rules allow list
    const q = query(colRef, where('ownerId', '==', ownerId));
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const out: T[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      if (data && data.payload) {
        out.push(data.payload as T);
      }
    });
    return out;
  } catch (e) {
    handleFirestoreError(e, OperationType.LIST, colPath);
  }
}

export async function appendAuditLogToFirestore(
  companyId: string,
  ownerId: string,
  entry: AuditLogRecord
): Promise<void> {
  const cleanCompanyId = sanitizeId(companyId, 'comp-main');
  const cleanId = sanitizeId(entry.id);
  const path = `companies/${cleanCompanyId}/auditLogs/${cleanId}`;
  try {
    const beforeMap = toFirestoreMap(entry.beforeSnapshot);
    const afterMap = toFirestoreMap(entry.afterSnapshot);
    await setDoc(doc(db, 'companies', cleanCompanyId, 'auditLogs', cleanId), {
      id: cleanId,
      ownerId,
      companyId: cleanCompanyId,
      actorUid: entry.actorUid,
      actorName: (entry.actorName || 'مستخدم النظام').slice(0, 120),
      action: (entry.action || 'action').slice(0, 64),
      entityType: (entry.entityType || 'system').slice(0, 64),
      entityId: sanitizeId(entry.entityId),
      summary: (entry.summary || 'عملية نظام').slice(0, 500),
      ...(beforeMap ? { beforeJson: beforeMap } : {}),
      ...(afterMap ? { afterJson: afterMap } : {}),
      createdAt: serverTimestamp(),
    });
  } catch (e) {
    handleFirestoreError(e, OperationType.CREATE, path);
  }
}
