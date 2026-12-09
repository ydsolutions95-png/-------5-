import { openDB, IDBPDatabase } from 'idb';
import { SyncQueueItem } from '../types/accounting';

const DB_NAME = 'farmer_trust_erp_offline';
const DB_VERSION = 1;

interface ErpOfflineDb {
  stateStore: {
    key: string;
    value: unknown;
  };
  syncQueue: {
    key: string;
    value: SyncQueueItem;
    indexes: { 'by-status': string };
  };
}

let dbPromise: Promise<IDBPDatabase<ErpOfflineDb>> | null = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB<ErpOfflineDb>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('stateStore')) {
          db.createObjectStore('stateStore');
        }
        if (!db.objectStoreNames.contains('syncQueue')) {
          const store = db.createObjectStore('syncQueue', { keyPath: 'id' });
          store.createIndex('by-status', 'status');
        }
      },
    });
  }
  return dbPromise;
}

export async function saveOfflineSnapshot<T>(key: string, data: T): Promise<void> {
  try {
    const db = await getDb();
    await db.put('stateStore', data, key);
  } catch {
    // Fallback gracefully
  }
}

export async function loadOfflineSnapshot<T>(key: string): Promise<T | null> {
  try {
    const db = await getDb();
    const val = await db.get('stateStore', key);
    return (val as T) ?? null;
  } catch {
    return null;
  }
}

export async function enqueueOfflineOperation(item: SyncQueueItem): Promise<void> {
  try {
    const db = await getDb();
    await db.put('syncQueue', item);
  } catch {
    // Ignore IDB failure
  }
}

export async function getOfflineQueue(): Promise<SyncQueueItem[]> {
  try {
    const db = await getDb();
    return await db.getAll('syncQueue');
  } catch {
    return [];
  }
}

export async function updateOfflineQueueItem(item: SyncQueueItem): Promise<void> {
  try {
    const db = await getDb();
    await db.put('syncQueue', item);
  } catch {
    // Ignore
  }
}

export async function clearSyncedQueueItems(): Promise<void> {
  return clearOfflineQueue('synced');
}

export async function deleteOfflineQueueItem(id: string): Promise<void> {
  try {
    const db = await getDb();
    await db.delete('syncQueue', id);
  } catch {
    // Ignore IDB failure
  }
}

export async function clearOfflineQueue(mode: 'synced' | 'all' = 'synced'): Promise<void> {
  try {
    const db = await getDb();
    if (mode === 'all') {
      await db.clear('syncQueue');
      return;
    }
    const all = await db.getAll('syncQueue');
    const tx = db.transaction('syncQueue', 'readwrite');
    for (const item of all) {
      if (item.status === 'synced') {
        await tx.store.delete(item.id);
      }
    }
    await tx.done;
  } catch {
    // Ignore
  }
}

export function computeRetryBackoffMs(retryCount: number): number {
  const base = 2000;
  const capped = Math.min(Math.max(retryCount, 0), 6);
  return base * Math.pow(2, capped);
}

export async function markOfflineOperationRetry(
  id: string,
  errorMessage: string,
  opts?: { isConflict?: boolean; serverVersion?: number }
): Promise<SyncQueueItem | null> {
  try {
    const db = await getDb();
    const existing = await db.get('syncQueue', id);
    if (!existing) return null;
    const retryCount = (existing.retryCount ?? 0) + 1;
    const isConflict = Boolean(opts?.isConflict);
    const updated: SyncQueueItem = {
      ...existing,
      retryCount,
      status: isConflict ? 'conflict' : 'failed',
      lastError: errorMessage,
      conflictReason: isConflict ? errorMessage : existing.conflictReason,
      serverVersion: opts?.serverVersion ?? existing.serverVersion,
      nextRetryAt: isConflict
        ? undefined
        : new Date(Date.now() + computeRetryBackoffMs(retryCount)).toISOString(),
    };
    await db.put('syncQueue', updated);
    return updated;
  } catch {
    return null;
  }
}

export async function resolveOfflineConflict(
  id: string,
  strategy: 'accept_server' | 'rebase_local'
): Promise<SyncQueueItem | null> {
  try {
    const db = await getDb();
    const existing = await db.get('syncQueue', id);
    if (!existing) return null;
    if (strategy === 'accept_server') {
      await db.delete('syncQueue', id);
      return null;
    }
    const nextVersion = existing.serverVersion ?? existing.expectedVersion;
    const updated: SyncQueueItem = {
      ...existing,
      status: 'pending',
      expectedVersion: nextVersion,
      payload:
        typeof nextVersion === 'number'
          ? { ...existing.payload, version: nextVersion }
          : existing.payload,
      nextRetryAt: new Date().toISOString(),
      lastError: undefined,
      conflictReason: undefined,
      resolvedByStrategy: 'rebase_local',
    };
    await db.put('syncQueue', updated);
    return updated;
  } catch {
    return null;
  }
}

export async function estimateOfflineSnapshotBytes(key: string): Promise<number> {
  try {
    const db = await getDb();
    const val = await db.get('stateStore', key);
    if (!val) return 0;
    const raw = JSON.stringify(val);
    if (typeof Blob !== 'undefined') {
      return new Blob([raw]).size;
    }
    return raw.length;
  } catch {
    return 0;
  }
}


