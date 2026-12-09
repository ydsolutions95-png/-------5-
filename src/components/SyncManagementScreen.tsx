import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Clock,
  Cloud,
  CloudOff,
  Database,
  HardDrive,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Trash2,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { erpApiClient } from '../services/erpApiClient';
import { testFirestoreConnection } from '../services/firebaseClient';
import {
  inspectAllWorkspaceSyncStatus,
  WORKSPACE_SYNC_COLLECTIONS,
  WorkspaceCollectionSyncStatus,
  WorkspaceSyncCollectionName,
} from '../services/firestoreRepository';
import { estimateOfflineSnapshotBytes } from '../services/offlineDb';
import { MigrationParityReport } from '../repositories/contracts';
import { SyncAuditLogRecord, SyncQueueItem, SyncSessionLogEntry } from '../types/accounting';

const COLLECTION_LABELS: Record<WorkspaceSyncCollectionName, { title: string; subtitle: string }> = {
  invoices: { title: 'فواتير المبيعات', subtitle: 'فواتير الأمانات والبيع النقدي والآجل' },
  suppliers: { title: 'الموردون (المزارعون)', subtitle: 'بيانات المزارعين وأرصدة الافتتاح' },
  customers: { title: 'العملاء الآجلون', subtitle: 'حسابات العملاء وحدود الائتمان' },
  vouchers: { title: 'السندات والصندوق', subtitle: 'سندات القبض والصرف النقدية' },
  journalEntries: { title: 'قيود اليومية', subtitle: 'القيود التلقائية واليدوية والعكسية' },
  settlements: { title: 'تسويات المزارعين', subtitle: 'كشوفات التسوية وتوزيع المستحقات' },
};

interface ServerHealthState {
  checkedAt: string;
  ok: boolean;
  dataBackendMode: string;
  postgresOk: boolean;
  postgresMode: string;
  postgresLatencyMs: number;
  error?: string;
}

interface FirestoreProbeState {
  checkedAt: string;
  ok: boolean;
  latencyMs: number;
}

export interface SyncCollectionLocalCounts {
  active: number;
  deleted: number;
  total: number;
}

interface SyncManagementScreenProps {
  authMode: 'cloud' | 'server' | 'offlineDemo';
  isOnline: boolean;
  activeCompanyId: string;
  activeCompanyName: string;
  activeBranchName: string;
  firebaseUid?: string | null;
  autoCloudSync: boolean;
  onToggleAutoCloudSync: (enabled: boolean) => void;
  isSyncing: boolean;
  lastSyncAt: string | null;
  syncQueue: SyncQueueItem[];
  syncLogs: SyncSessionLogEntry[];
  collectionCounts: Record<WorkspaceSyncCollectionName, SyncCollectionLocalCounts>;
  storageKey: string;
  onPushAllToCloud: () => Promise<void>;
  onPullAllFromCloud: () => Promise<void>;
  onPushCollection: (col: WorkspaceSyncCollectionName) => Promise<void>;
  onPullCollection: (col: WorkspaceSyncCollectionName) => Promise<void>;
  onRetryQueueItem: (item: SyncQueueItem) => Promise<void>;
  onResolveConflict?: (item: SyncQueueItem, strategy: 'accept_server' | 'rebase_local') => Promise<void>;
  onRetryAllQueue: () => Promise<void>;
  onDeleteQueueItem: (id: string) => Promise<void>;
  onClearQueue: (mode: 'synced' | 'all') => Promise<void>;
  onResolveAuthBearer: () => Promise<string | null>;
  onAppendSyncLog: (entry: Omit<SyncSessionLogEntry, 'id' | 'timestamp'>) => void;
  onNotify: (text: string, kind?: 'ok' | 'err') => void;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('ar-EG', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatBytesKb(bytes: number): string {
  if (!bytes || bytes <= 0) return '0.0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export const SyncManagementScreen: React.FC<SyncManagementScreenProps> = ({
  authMode,
  isOnline,
  activeCompanyId,
  activeCompanyName,
  activeBranchName,
  firebaseUid,
  autoCloudSync,
  onToggleAutoCloudSync,
  isSyncing,
  lastSyncAt,
  syncQueue,
  syncLogs,
  collectionCounts,
  storageKey,
  onPushAllToCloud,
  onPullAllFromCloud,
  onPushCollection,
  onPullCollection,
  onRetryQueueItem,
  onResolveConflict,
  onRetryAllQueue,
  onDeleteQueueItem,
  onClearQueue,
  onResolveAuthBearer,
  onAppendSyncLog,
  onNotify,
}) => {
  const [cloudInspectMap, setCloudInspectMap] = useState<
    Record<WorkspaceSyncCollectionName, WorkspaceCollectionSyncStatus> | null
  >(null);
  const [firestoreProbe, setFirestoreProbe] = useState<FirestoreProbeState | null>(null);
  const [serverHealth, setServerHealth] = useState<ServerHealthState | null>(null);
  const [parityReport, setParityReport] = useState<MigrationParityReport | null>(null);
  const [persistentAuditLogs, setPersistentAuditLogs] = useState<SyncAuditLogRecord[]>([]);
  const [idbBytes, setIdbBytes] = useState<number>(0);

  const [isInspecting, setIsInspecting] = useState(false);
  const [busyCollection, setBusyCollection] = useState<WorkspaceSyncCollectionName | null>(null);
  const [isCheckingParity, setIsCheckingParity] = useState(false);
  const [confirmPullAll, setConfirmPullAll] = useState(false);
  const [confirmClearAllQueue, setConfirmClearAllQueue] = useState(false);

  const [queueFilter, setQueueFilter] = useState<'all' | 'pending' | 'failed' | 'synced'>('all');
  const [queueSearch, setQueueSearch] = useState('');

  const refreshLocalBytes = useCallback(async () => {
    const bytes = await estimateOfflineSnapshotBytes(storageKey);
    setIdbBytes(bytes);
  }, [storageKey]);

  useEffect(() => {
    void refreshLocalBytes();
  }, [refreshLocalBytes, collectionCounts]);

  const checkServerHealth = useCallback(async (): Promise<ServerHealthState> => {
    const start = performance.now();
    try {
      const resp = await fetch('/api/health');
      const latencyFallback = Math.round(performance.now() - start);
      if (!resp.ok) {
        const res: ServerHealthState = {
          checkedAt: new Date().toISOString(),
          ok: false,
          dataBackendMode: 'unavailable',
          postgresOk: false,
          postgresMode: 'unavailable',
          postgresLatencyMs: latencyFallback,
          error: `HTTP ${resp.status}`,
        };
        setServerHealth(res);
        return res;
      }
      const json = (await resp.json()) as {
        status?: string;
        dataBackendMode?: string;
        postgres?: { ok?: boolean; mode?: string; latencyMs?: number };
      };
      const res: ServerHealthState = {
        checkedAt: new Date().toISOString(),
        ok: json.status === 'ok',
        dataBackendMode: json.dataBackendMode || 'dual_shadow',
        postgresOk: Boolean(json.postgres?.ok),
        postgresMode: json.postgres?.mode || 'unknown',
        postgresLatencyMs:
          typeof json.postgres?.latencyMs === 'number' ? json.postgres.latencyMs : latencyFallback,
      };
      setServerHealth(res);
      return res;
    } catch (err) {
      const res: ServerHealthState = {
        checkedAt: new Date().toISOString(),
        ok: false,
        dataBackendMode: 'offline',
        postgresOk: false,
        postgresMode: 'offline',
        postgresLatencyMs: Math.round(performance.now() - start),
        error: err instanceof Error ? err.message : 'تعذر الاتصال بالخادم المحلي',
      };
      setServerHealth(res);
      return res;
    }
  }, []);

  const runFullInspection = useCallback(
    async (silent = false) => {
      setIsInspecting(true);
      const start = performance.now();
      let latestCloud: Record<WorkspaceSyncCollectionName, WorkspaceCollectionSyncStatus> | null =
        null;

      try {
        await refreshLocalBytes();
        const healthPromise = isOnline ? checkServerHealth() : Promise.resolve(null);

        let fsOk = false;
        let fsLatency = 0;
        if (isOnline && authMode === 'cloud' && firebaseUid) {
          const fsStart = performance.now();
          fsOk = await testFirestoreConnection();
          fsLatency = Math.round(performance.now() - fsStart);
          setFirestoreProbe({
            checkedAt: new Date().toISOString(),
            ok: fsOk,
            latencyMs: fsLatency,
          });
          if (fsOk) {
            latestCloud = await inspectAllWorkspaceSyncStatus(activeCompanyId, firebaseUid).catch(
              () => null
            );
            setCloudInspectMap(latestCloud);
          }
        } else {
          setFirestoreProbe(null);
        }

        const healthRes = await healthPromise;

        // Check PostgreSQL counts parity + fetch persistent SyncAuditLog via authenticated session
        if (isOnline && authMode !== 'offlineDemo' && healthRes?.ok) {
          const firestoreCounts: Record<string, number> = {};
          for (const col of WORKSPACE_SYNC_COLLECTIONS) {
            firestoreCounts[col] = latestCloud
              ? latestCloud[col].activeCloudCount
              : collectionCounts[col].active;
          }
          const [report, pgLogsRes] = await Promise.all([
            erpApiClient.checkMigrationParity(firestoreCounts).catch(() => null),
            erpApiClient.listSyncAuditLogs().catch(() => null),
          ]);
          if (report) {
            setParityReport(report);
          }
          if (pgLogsRes?.logs) {
            setPersistentAuditLogs(pgLogsRes.logs);
          }
        }

        const durationMs = Math.round(performance.now() - start);
        if (!silent) {
          onAppendSyncLog({
            direction: 'inspect',
            scope: 'فحص شامل (PostgreSQL والتخزين المحلي)',
            durationMs,
            outcome: 'success',
            details:
              authMode === 'cloud' && latestCloud
                ? `تم فحص PostgreSQL ومقارنة Firestore التشخيصية (${fsLatency}ms)`
                : `تم فحص PostgreSQL (${healthRes?.postgresLatencyMs ?? 0}ms) والتخزين المحلي`,
          });
          onNotify('تم تحديث تشخيص الاتصال بـ PostgreSQL ومقارنة السجلات بنجاح.');
        }
      } catch (err) {
        const durationMs = Math.round(performance.now() - start);
        const msg = err instanceof Error ? err.message : 'فشل فحص الاتصال';
        if (!silent) {
          onAppendSyncLog({
            direction: 'inspect',
            scope: 'فحص الاتصال والتطابق',
            durationMs,
            outcome: 'error',
            details: msg,
          });
          onNotify(msg, 'err');
        }
      } finally {
        setIsInspecting(false);
      }
    },
    [
      activeCompanyId,
      authMode,
      checkServerHealth,
      collectionCounts,
      firebaseUid,
      isOnline,
      onAppendSyncLog,
      onNotify,
      refreshLocalBytes,
    ]
  );

  // Initial lightweight probe on screen open
  useEffect(() => {
    void runFullInspection(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCompanyId, authMode, firebaseUid]);

  const handleRunParityOnly = async () => {
    if (!isOnline || authMode === 'offlineDemo') {
      onNotify('يلزم الاتصال بالخادم وجلسة مصادقة لفحص تطابق PostgreSQL.', 'err');
      return;
    }
    setIsCheckingParity(true);
    const start = performance.now();
    try {
      const firestoreCounts: Record<string, number> = {};
      for (const col of WORKSPACE_SYNC_COLLECTIONS) {
        firestoreCounts[col] = cloudInspectMap
          ? cloudInspectMap[col].activeCloudCount
          : collectionCounts[col].active;
      }
      const report = await erpApiClient.checkMigrationParity(firestoreCounts);
      setParityReport(report);
      onAppendSyncLog({
        direction: 'inspect',
        scope: 'تقرير تطابق PostgreSQL',
        durationMs: Math.round(performance.now() - start),
        outcome: report.allMatched ? 'success' : 'partial',
        details: report.allMatched
          ? 'جميع السجلات متطابقة مع قاعدة بيانات PostgreSQL الرئيسية'
          : 'يوجد تباين في أعداد بعض الجداول مقارنة بالنسخة المحلية',
      });
      onNotify(
        report.allMatched
          ? 'تطابق تام (6/6) مع قاعدة بيانات PostgreSQL الرئيسية.'
          : 'تم توليد تقرير التطابق — توجد فروقات بين الجلسة الحالية و PostgreSQL.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر فحص التطابق مع PostgreSQL';
      onNotify(msg, 'err');
    } finally {
      setIsCheckingParity(false);
    }
  };

  const handlePushAll = async () => {
    await onPushAllToCloud();
    await runFullInspection(true);
  };

  const handlePullAll = async () => {
    setConfirmPullAll(false);
    await onPullAllFromCloud();
    await runFullInspection(true);
  };

  const handleSinglePush = async (col: WorkspaceSyncCollectionName) => {
    setBusyCollection(col);
    try {
      await onPushCollection(col);
      if (authMode === 'cloud' && firebaseUid && isOnline) {
        const updated = await inspectAllWorkspaceSyncStatus(activeCompanyId, firebaseUid).catch(
          () => null
        );
        if (updated) setCloudInspectMap(updated);
      }
    } finally {
      setBusyCollection(null);
    }
  };

  const handleSinglePull = async (col: WorkspaceSyncCollectionName) => {
    setBusyCollection(col);
    try {
      await onPullCollection(col);
      if (authMode === 'cloud' && firebaseUid && isOnline) {
        const updated = await inspectAllWorkspaceSyncStatus(activeCompanyId, firebaseUid).catch(
          () => null
        );
        if (updated) setCloudInspectMap(updated);
      }
    } finally {
      setBusyCollection(null);
    }
  };

  const totalLocalRecords = useMemo(
    () =>
      WORKSPACE_SYNC_COLLECTIONS.reduce(
        (acc, col) => acc + (collectionCounts[col]?.total ?? 0),
        0
      ),
    [collectionCounts]
  );

  const totalLocalActive = useMemo(
    () =>
      WORKSPACE_SYNC_COLLECTIONS.reduce(
        (acc, col) => acc + (collectionCounts[col]?.active ?? 0),
        0
      ),
    [collectionCounts]
  );

  const queueStats = useMemo(() => {
    let pending = 0;
    let failed = 0;
    let synced = 0;
    for (const q of syncQueue) {
      if (q.status === 'pending' || q.status === 'syncing') pending += 1;
      else if (q.status === 'failed' || q.status === 'conflict') failed += 1;
      else if (q.status === 'synced') synced += 1;
    }
    return { total: syncQueue.length, pending, failed, synced };
  }, [syncQueue]);

  const parityMatchSummary = useMemo(() => {
    if (cloudInspectMap) {
      let matched = 0;
      for (const col of WORKSPACE_SYNC_COLLECTIONS) {
        if (cloudInspectMap[col].cloudCount === collectionCounts[col].total) {
          matched += 1;
        }
      }
      return { checked: true, matched, total: WORKSPACE_SYNC_COLLECTIONS.length };
    }
    return { checked: false, matched: 0, total: WORKSPACE_SYNC_COLLECTIONS.length };
  }, [cloudInspectMap, collectionCounts]);

  const filteredQueue = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    return syncQueue.filter((item) => {
      if (queueFilter === 'pending' && item.status !== 'pending' && item.status !== 'syncing') {
        return false;
      }
      if (queueFilter === 'failed' && item.status !== 'failed' && item.status !== 'conflict') {
        return false;
      }
      if (queueFilter === 'synced' && item.status !== 'synced') {
        return false;
      }
      if (!q) return true;
      return (
        item.summary.toLowerCase().includes(q) ||
        item.entityType.toLowerCase().includes(q) ||
        item.entityId.toLowerCase().includes(q) ||
        (item.lastError || '').toLowerCase().includes(q)
      );
    });
  }, [queueFilter, queueSearch, syncQueue]);

  const serverOpsEnabled = (authMode === 'server' || authMode === 'cloud') && isOnline;
  const cloudOpsEnabled = authMode === 'cloud' && Boolean(firebaseUid) && isOnline;

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4" dir="rtl">
      {/* Header Strip */}
      <section className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <RefreshCw className="w-5 h-5 text-[var(--erp-brand-text)] shrink-0" />
            <h1 className="text-base lg:text-lg font-bold text-[var(--erp-text)]">
              إدارة المزامنة وقاعدة البيانات الرئيسية (PostgreSQL)
            </h1>
          </div>
          <p className="text-xs text-[var(--erp-text-soft)] flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{activeCompanyName}</span>
            <span aria-hidden="true">·</span>
            <span>{activeBranchName}</span>
            <span aria-hidden="true">·</span>
            <span>
              المصدر الرئيسي:{' '}
              {authMode === 'offlineDemo'
                ? 'عرض محلي مقيد (IndexedDB)'
                : authMode === 'cloud'
                ? 'PostgreSQL (هوية Google موثقة)'
                : 'PostgreSQL الرئيسي (Server Session)'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-num">آخر تحديث: {formatDateTime(lastSyncAt)}</span>
          </p>
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="flex items-center gap-2 px-3 py-2 text-xs font-medium bg-[var(--erp-surface-2)] border border-[var(--erp-border)] rounded cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoCloudSync}
              onChange={(e) => onToggleAutoCloudSync(e.target.checked)}
              className="accent-[var(--erp-brand)] w-3.5 h-3.5 cursor-pointer"
            />
            <span className="text-[var(--erp-text)]">إعادة إرسال الطابور تلقائياً</span>
          </label>

          <button
            type="button"
            onClick={() => void runFullInspection(false)}
            disabled={isInspecting}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded border border-[var(--erp-border-strong)] bg-[var(--erp-surface-2)] hover:bg-[var(--erp-row-hover)] text-[var(--erp-text)] disabled:opacity-50 cursor-pointer transition-colors"
          >
            <Activity className={`w-3.5 h-3.5 ${isInspecting ? 'animate-spin' : ''}`} />
            <span>{isInspecting ? 'جاري الفحص...' : 'فحص PostgreSQL والتطابق'}</span>
          </button>

          {confirmPullAll ? (
            <div className="flex items-center gap-1.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-400 dark:border-amber-700 px-2.5 py-1.5 rounded">
              <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                تحديث الجلسة من PostgreSQL؟
              </span>
              <button
                type="button"
                onClick={() => void handlePullAll()}
                disabled={!serverOpsEnabled || isSyncing}
                className="px-2 py-1 text-[11px] font-bold bg-amber-600 hover:bg-amber-700 text-white rounded cursor-pointer"
              >
                تأكيد التحديث
              </button>
              <button
                type="button"
                onClick={() => setConfirmPullAll(false)}
                className="px-2 py-1 text-[11px] font-medium border border-[var(--erp-border)] bg-[var(--erp-surface)] text-[var(--erp-text)] rounded cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmPullAll(true)}
              disabled={!serverOpsEnabled || isSyncing}
              title={
                !serverOpsEnabled
                  ? 'يتطلب جلسة خادم موثقة واتصالاً نشطاً'
                  : 'إعادة تحميل كافة السجلات المعتمدة من PostgreSQL'
              }
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] text-[var(--erp-text)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              <span>تحديث من PostgreSQL</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handlePushAll()}
            disabled={!serverOpsEnabled || isSyncing}
            title={
              !serverOpsEnabled
                ? 'يتطلب جلسة خادم موثقة واتصالاً نشطاً'
                : 'مزامنة وإرسال العمليات المعلقة إلى PostgreSQL'
            }
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            <ArrowUpFromLine className={`w-3.5 h-3.5 ${isSyncing ? 'animate-bounce' : ''}`} />
            <span>{isSyncing ? 'جاري المزامنة...' : 'مزامنة الطابور للخادم'}</span>
          </button>
        </div>
      </section>

      {/* Offline preview banner */}
      {authMode === 'offlineDemo' && (
        <div className="bg-[var(--erp-surface-2)] border border-[var(--erp-border-strong)] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-[var(--erp-text-muted)]">
            <CloudOff className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              أنت تعمل حالياً في <strong>وضع العرض المحلي المحدود (IndexedDB)</strong>. للترحيل والاعتماد الرسمي على قاعدة بيانات PostgreSQL الرئيسية يلزم تسجيل الدخول بحساب الخادم أو Google.
            </span>
          </div>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {/* KPI 1: Network & Engine */}
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--erp-text-soft)]">
            <span className="font-semibold">حالة الاتصال والشبكة</span>
            {isOnline ? (
              <Wifi className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            )}
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-lg font-bold text-[var(--erp-text)]">
              {isOnline ? 'متصل بالشبكة' : 'وضع عدم الاتصال'}
            </span>
            {firestoreProbe && (
              <span className="text-xs font-num text-[var(--erp-text-muted)]">
                {firestoreProbe.latencyMs} ms
              </span>
            )}
          </div>
          <p className="text-[11px] text-[var(--erp-text-soft)]">
            {autoCloudSync
              ? 'المزامنة التلقائية السحابية مفعّلة (1.8 ثانية)'
              : 'المزامنة التلقائية متوقفة مؤقتاً — يدوي فقط'}
          </p>
        </div>

        {/* KPI 2: Local Records & Storage */}
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--erp-text-soft)]">
            <span className="font-semibold">المستودع المحلي (IndexedDB)</span>
            <HardDrive className="w-4 h-4 text-[var(--erp-brand-text)]" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-lg font-bold font-num text-[var(--erp-text)]">
              {totalLocalActive.toLocaleString('en-US')} سجل نشط
            </span>
            <span className="text-xs font-num text-[var(--erp-text-muted)]">
              {formatBytesKb(idbBytes)}
            </span>
          </div>
          <p className="text-[11px] text-[var(--erp-text-soft)] font-num">
            الإجمالي شاملاً المحذوف منطقياً: {totalLocalRecords.toLocaleString('en-US')} سجل
          </p>
        </div>

        {/* KPI 3: Offline Queue */}
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--erp-text-soft)]">
            <span className="font-semibold">طابور العمليات المعلقة</span>
            {queueStats.failed > 0 ? (
              <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400" />
            ) : (
              <Clock className="w-4 h-4 text-[var(--erp-brand-text)]" />
            )}
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-lg font-bold font-num text-[var(--erp-text)]">
              {(queueStats.pending + queueStats.failed).toLocaleString('en-US')} عملية
            </span>
            <span className="text-xs font-num text-[var(--erp-text-muted)]">
              فشل: {queueStats.failed}
            </span>
          </div>
          <p className="text-[11px] text-[var(--erp-text-soft)]">
            {queueStats.pending + queueStats.failed === 0
              ? 'الطابور صافٍ — لا توجد عمليات بانتظار الإرسال'
              : 'تُرسل العمليات تلقائياً عند توفر الاتصال السحابي'}
          </p>
        </div>

        {/* KPI 4: Primary DB & Parity */}
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--erp-text-soft)]">
            <span className="font-semibold">قاعدة البيانات الرئيسية (PostgreSQL)</span>
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-lg font-bold font-num text-[var(--erp-text)]">
              {parityReport
                ? parityReport.allMatched
                  ? 'تطابق تام (6/6)'
                  : 'فروقات محلية'
                : parityMatchSummary.checked
                ? `${parityMatchSummary.matched} / ${parityMatchSummary.total} متطابق`
                : serverHealth?.postgresOk
                ? 'متصل ومستقر'
                : 'بانتظار الفحص'}
            </span>
            {serverHealth && (
              <span className="text-[11px] font-num text-[var(--erp-text-muted)]">
                {serverHealth.postgresOk ? `${serverHealth.postgresLatencyMs} ms` : 'غير متاح'}
              </span>
            )}
          </div>
          <p className="text-[11px] text-[var(--erp-text-soft)]">
            الشركة النشطة: {activeCompanyId} · سجل المزامنة الدائم: {persistentAuditLogs.length}
          </p>
        </div>
      </section>

      {/* 6-Collection Cloud Sync Matrix */}
      <section className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--erp-border)] bg-[var(--erp-surface-2)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[var(--erp-text)]">
              مصفوفة مزامنة الكيانات المحاسبية (6 مجموعات سحابية)
            </h2>
            <p className="text-[11px] text-[var(--erp-text-soft)]">
              مقارنة حية بين النسخة المحلية و Firestore (مقيّدة بعزل المالك للشركة النشطة) وقاعدة PostgreSQL
            </p>
          </div>
          <span className="text-[11px] font-num text-[var(--erp-text-soft)]">
            المعرّف: {activeCompanyId}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right border-collapse">
            <thead>
              <tr className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)] border-b border-[var(--erp-border)]">
                <th className="py-2.5 px-3 font-bold">الكيان المحاسبي</th>
                <th className="py-2.5 px-3 font-bold text-center">محلي (نشط / محذوف)</th>
                <th className="py-2.5 px-3 font-bold text-center">السحابة (Firestore)</th>
                <th className="py-2.5 px-3 font-bold text-center">خادم PostgreSQL</th>
                <th className="py-2.5 px-3 font-bold">حالة التطابق</th>
                <th className="py-2.5 px-3 font-bold">آخر تحديث سحابي</th>
                <th className="py-2.5 px-3 font-bold text-center">تحكم فردي</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--erp-border)]">
              {WORKSPACE_SYNC_COLLECTIONS.map((colName) => {
                const meta = COLLECTION_LABELS[colName];
                const local = collectionCounts[colName] ?? { active: 0, deleted: 0, total: 0 };
                const cloud = cloudInspectMap?.[colName];
                const pgRow = parityReport?.collections.find((c) => c.collectionName === colName);
                const isRowBusy = busyCollection === colName || isSyncing;

                const diff = cloud ? local.total - cloud.cloudCount : null;
                const isMatched = diff === 0;

                return (
                  <tr key={colName} className="hover:bg-[var(--erp-row-hover)] transition-colors">
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-[var(--erp-text)]">{meta.title}</div>
                      <div className="text-[11px] text-[var(--erp-text-soft)]">{meta.subtitle}</div>
                    </td>
                    <td className="py-2.5 px-3 text-center font-num">
                      <span className="font-bold text-[var(--erp-text)]">{local.active}</span>
                      <span className="text-[var(--erp-text-soft)] mx-1">/</span>
                      <span className="text-[var(--erp-text-soft)]">{local.deleted}</span>
                    </td>
                    <td className="py-2.5 px-3 text-center font-num">
                      {cloud ? (
                        <span>
                          <span className="font-bold text-[var(--erp-text)]">{cloud.activeCloudCount}</span>
                          {cloud.deletedCloudCount > 0 && (
                            <span className="text-[var(--erp-text-soft)]">
                              {' '}
                              (+{cloud.deletedCloudCount} محذوف)
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-[var(--erp-text-soft)]">
                          {authMode === 'cloud' ? 'بانتظار الفحص' : '—'}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center font-num">
                      {pgRow ? (
                        <span
                          className={
                            pgRow.matched
                              ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                              : 'font-semibold text-amber-700 dark:text-amber-400'
                          }
                        >
                          {pgRow.postgresCount}
                        </span>
                      ) : (
                        <span className="text-[var(--erp-text-soft)]">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      {cloud ? (
                        isMatched ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>متطابق</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-semibold">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span className="font-num">
                              فرق ({diff! > 0 ? `+${diff} محلي` : `${diff} سحابي`})
                            </span>
                          </span>
                        )
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[var(--erp-text-soft)]">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>{authMode === 'cloud' ? 'غير مفحوص' : 'محلي فقط'}</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-num text-[11px] text-[var(--erp-text-muted)]">
                      {formatDateTime(cloud?.lastUpdatedAt)}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleSinglePush(colName)}
                          disabled={!cloudOpsEnabled || isRowBusy}
                          title="رفع هذا الكيان فقط إلى Firestore"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded bg-[var(--erp-brand-soft)] hover:bg-[var(--erp-surface-3)] text-[var(--erp-brand-text)] border border-[var(--erp-brand-border)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <ArrowUpFromLine className="w-3 h-3" />
                          <span>رفع</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSinglePull(colName)}
                          disabled={!cloudOpsEnabled || isRowBusy}
                          title="سحب هذا الكيان فقط من Firestore"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded bg-[var(--erp-surface-2)] hover:bg-[var(--erp-row-hover)] text-[var(--erp-text)] border border-[var(--erp-border-strong)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <ArrowDownToLine className="w-3 h-3" />
                          <span>سحب</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Diagnostics + Sync Queue Inspector Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left / Diagnostics & PostgreSQL Parity */}
        <section className="lg:col-span-5 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] flex flex-col">
          <div className="px-4 py-3 border-b border-[var(--erp-border)] bg-[var(--erp-surface-2)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-[var(--erp-brand-text)]" />
              <h2 className="text-sm font-bold text-[var(--erp-text)]">تشخيص المحركات والتطابق (PostgreSQL / Cloud)</h2>
            </div>
          </div>

          <div className="p-4 space-y-3 text-xs flex-1">
            {/* Firestore probe row */}
            <div className="p-3 bg-[var(--erp-surface-2)] border border-[var(--erp-border)] space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[var(--erp-text)] flex items-center gap-1.5">
                  <Cloud className="w-3.5 h-3.5 text-[var(--erp-brand-text)]" />
                  محرك Firebase Firestore
                </span>
                {firestoreProbe ? (
                  firestoreProbe.ok ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>متاح ({firestoreProbe.latencyMs} ms)</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-semibold">
                      <XCircle className="w-3.5 h-3.5" />
                      <span>غير متصل</span>
                    </span>
                  )
                ) : (
                  <span className="text-[var(--erp-text-soft)]">
                    {authMode === 'cloud' ? 'بانتظار الفحص' : 'معطل (وضع غير سحابي)'}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[var(--erp-text-soft)] font-num">
                المسار: companies/{activeCompanyId}/* · قواعد العزل بالمُعرّف مفعّلة
              </p>
            </div>

            {/* Express + PostgreSQL health row */}
            <div className="p-3 bg-[var(--erp-surface-2)] border border-[var(--erp-border)] space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[var(--erp-text)] flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-[var(--erp-brand-text)]" />
                  خادم التطبيق و PostgreSQL
                </span>
                {serverHealth ? (
                  serverHealth.postgresOk ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span className="font-num">نشط ({serverHealth.postgresLatencyMs} ms)</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>{serverHealth.error || 'غير متصل'}</span>
                    </span>
                  )
                ) : (
                  <span className="text-[var(--erp-text-soft)]">جاري التحقق...</span>
                )}
              </div>
              {serverHealth && (
                <div className="text-[11px] text-[var(--erp-text-soft)] flex flex-wrap gap-x-3 gap-y-1">
                  <span>وضع التوجيه: <strong className="font-num text-[var(--erp-text)]">{serverHealth.dataBackendMode}</strong></span>
                  <span>المحرك: <strong className="font-num text-[var(--erp-text)]">{serverHealth.postgresMode}</strong></span>
                </div>
              )}
            </div>

            {/* Parity check action & summary */}
            <div className="p-3 bg-[var(--erp-surface-2)] border border-[var(--erp-border)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-[var(--erp-text)]">تقرير مطابقة الترحيل (Parity Check)</div>
                  <div className="text-[11px] text-[var(--erp-text-soft)]">
                    مقارنة أعداد السجلات بين Firestore و PostgreSQL عبر /api/migration/parity
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRunParityOnly()}
                  disabled={isCheckingParity || !isOnline}
                  className="shrink-0 px-2.5 py-1.5 text-[11px] font-semibold rounded bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] disabled:opacity-45 cursor-pointer"
                >
                  {isCheckingParity ? 'جاري الفحص...' : 'تشغيل الفحص'}
                </button>
              </div>

              {parityReport && (
                <div className="pt-2 border-t border-[var(--erp-border)] space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[var(--erp-text)]">
                      النتيجة الإجمالية:{' '}
                      {parityReport.allMatched ? (
                        <span className="text-emerald-700 dark:text-emerald-400">تطابق كامل</span>
                      ) : (
                        <span className="text-amber-700 dark:text-amber-400">يوجد تباين في الأعداد</span>
                      )}
                    </span>
                    <span className="font-num text-[var(--erp-text-soft)]">
                      {formatDateTime(parityReport.checkedAt)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    {parityReport.collections.map((c) => (
                      <div
                        key={c.collectionName}
                        className="flex items-center justify-between px-2 py-1 bg-[var(--erp-surface)] border border-[var(--erp-border)] rounded"
                      >
                        <span className="truncate text-[var(--erp-text-muted)]">
                          {COLLECTION_LABELS[c.collectionName as WorkspaceSyncCollectionName]?.title ??
                            c.collectionName}
                        </span>
                        <span
                          className={`font-num font-bold shrink-0 ${
                            c.matched
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {c.firestoreCount}/{c.postgresCount}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Right / Sync Queue Inspector */}
        <section className="lg:col-span-7 bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] flex flex-col">
          <div className="px-4 py-3 border-b border-[var(--erp-border)] bg-[var(--erp-surface-2)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[var(--erp-text)]">
                طابور المزامنة المعلق وسجل الأخطاء (IndexedDB Queue)
              </h2>
              <p className="text-[11px] text-[var(--erp-text-soft)] font-num">
                الإجمالي: {queueStats.total} · معلق: {queueStats.pending} · فشل: {queueStats.failed} · مكتمل: {queueStats.synced}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void onRetryAllQueue()}
                disabled={!serverOpsEnabled || queueStats.pending + queueStats.failed === 0 || isSyncing}
                className="px-2.5 py-1.5 text-[11px] font-semibold rounded bg-[var(--erp-brand-soft)] hover:bg-[var(--erp-surface-3)] text-[var(--erp-brand-text)] border border-[var(--erp-brand-border)] disabled:opacity-40 cursor-pointer"
              >
                إعادة محاولة المعلق
              </button>
              <button
                type="button"
                onClick={() => void onClearQueue('synced')}
                disabled={queueStats.synced === 0}
                className="px-2.5 py-1.5 text-[11px] font-medium rounded border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] text-[var(--erp-text)] disabled:opacity-40 cursor-pointer"
              >
                تنظيف المكتمل
              </button>
              {confirmClearAllQueue ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmClearAllQueue(false);
                      void onClearQueue('all');
                    }}
                    className="px-2 py-1 text-[11px] font-bold bg-red-600 hover:bg-red-700 text-white rounded cursor-pointer"
                  >
                    تأكيد التفريغ
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAllQueue(false)}
                    className="px-2 py-1 text-[11px] border border-[var(--erp-border)] bg-[var(--erp-surface)] text-[var(--erp-text)] rounded cursor-pointer"
                  >
                    إلغاء
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAllQueue(true)}
                  disabled={queueStats.total === 0}
                  className="px-2.5 py-1.5 text-[11px] font-medium rounded border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-40 cursor-pointer"
                >
                  تفريغ الكل
                </button>
              )}
            </div>
          </div>

          {/* Filter Tabs & Search */}
          <div className="px-4 py-2.5 border-b border-[var(--erp-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-1 flex-wrap" role="tablist" aria-label="تصفية طابور المزامنة">
              {(
                [
                  { id: 'all', label: `الكل (${queueStats.total})` },
                  { id: 'pending', label: `معلق (${queueStats.pending})` },
                  { id: 'failed', label: `فشل (${queueStats.failed})` },
                  { id: 'synced', label: `مكتمل (${queueStats.synced})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={queueFilter === tab.id}
                  onClick={() => setQueueFilter(tab.id)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded border transition-colors cursor-pointer ${
                    queueFilter === tab.id
                      ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] border-[var(--erp-brand)]'
                      : 'bg-[var(--erp-surface-2)] text-[var(--erp-text-muted)] border-[var(--erp-border)] hover:text-[var(--erp-text)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative flex items-center w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-[var(--erp-text-soft)] absolute right-2.5 pointer-events-none" />
              <input
                type="text"
                value={queueSearch}
                onChange={(e) => setQueueSearch(e.target.value)}
                placeholder="بحث في الطابور..."
                aria-label="بحث في طابور المزامنة"
                className="w-full pr-8 pl-2.5 py-1 text-xs bg-[var(--erp-input-bg)] text-[var(--erp-text)] border border-[var(--erp-border)] rounded focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
            </div>
          </div>

          {/* Queue Body */}
          <div className="flex-1 overflow-x-auto">
            {filteredQueue.length === 0 ? (
              <div className="py-10 px-4 text-center space-y-2.5">
                <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-600 dark:text-emerald-400 opacity-80" />
                <div className="text-xs font-bold text-[var(--erp-text)]">
                  {syncQueue.length === 0
                    ? 'طابور المزامنة فارغ — جميع التغييرات المحلية مستقرة'
                    : 'لا توجد عناصر مطابقة للفلتر أو البحث الحالي'}
                </div>
                <p className="text-[11px] text-[var(--erp-text-soft)] max-w-md mx-auto">
                  عند حدوث انقطاع أثناء الحفظ في الوضع السحابي، يتم تسجيل العمليات هنا تلقائياً لإعادة إرسالها دون فقدان أي قيد أو فاتورة.
                </p>
                {syncQueue.length === 0 && (
                  <button
                    type="button"
                    onClick={() => void runFullInspection(false)}
                    disabled={isInspecting}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-[var(--erp-brand-soft)] hover:bg-[var(--erp-surface-3)] text-[var(--erp-brand-text)] border border-[var(--erp-brand-border)] cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>تنفيذ فحص الاتصال الآن</span>
                  </button>
                )}
              </div>
            ) : (
              <table className="w-full text-xs text-right border-collapse">
                <thead>
                  <tr className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)] border-b border-[var(--erp-border)]">
                    <th className="py-2 px-3 font-bold">العملية والكيان</th>
                    <th className="py-2 px-3 font-bold">الحالة</th>
                    <th className="py-2 px-3 font-bold">التوقيت</th>
                    <th className="py-2 px-3 font-bold text-center">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--erp-border)]">
                  {filteredQueue.map((item) => (
                    <tr key={item.id} className="hover:bg-[var(--erp-row-hover)]">
                      <td className="py-2 px-3">
                        <div className="font-semibold text-[var(--erp-text)]">{item.summary}</div>
                        <div className="text-[11px] text-[var(--erp-text-soft)] font-num">
                          {item.entityType} · {item.entityId}
                          {item.retryCount ? ` · محاولة #${item.retryCount}` : ''}
                        </div>
                        {(item.conflictReason || item.lastError) && (
                          <div className="text-[11px] text-red-600 dark:text-red-400 mt-0.5">
                            {item.conflictReason || item.lastError}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        {item.status === 'synced' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>متزامن</span>
                          </span>
                        ) : item.status === 'failed' || item.status === 'conflict' ? (
                          <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-semibold">
                            <XCircle className="w-3.5 h-3.5" />
                            <span>{item.status === 'conflict' ? 'تعارض إصدار (409)' : 'فشل'}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-semibold">
                            <Clock className="w-3.5 h-3.5" />
                            <span>معلق</span>
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 font-num text-[11px] text-[var(--erp-text-muted)] whitespace-nowrap">
                        <div>{formatDateTime(item.createdAt)}</div>
                        {item.nextRetryAt && item.status !== 'synced' && (
                          <div className="text-[10px] text-[var(--erp-text-soft)]">
                            إعادة: {formatDateTime(item.nextRetryAt)}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-3">
                        <div className="flex items-center justify-center gap-1 flex-wrap">
                          {item.status === 'conflict' && onResolveConflict && (
                            <>
                              <button
                                type="button"
                                onClick={() => void onResolveConflict(item, 'rebase_local')}
                                disabled={!serverOpsEnabled || isSyncing}
                                className="px-2 py-1 text-[10px] font-bold rounded bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-40 cursor-pointer"
                              >
                                إعادة إرسال بأحدث نسخة
                              </button>
                              <button
                                type="button"
                                onClick={() => void onResolveConflict(item, 'accept_server')}
                                disabled={!serverOpsEnabled || isSyncing}
                                className="px-2 py-1 text-[10px] font-semibold rounded border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] text-[var(--erp-text)] disabled:opacity-40 cursor-pointer"
                              >
                                اعتماد الخادم
                              </button>
                            </>
                          )}
                          {item.status !== 'synced' && item.status !== 'conflict' && (
                            <button
                              type="button"
                              onClick={() => void onRetryQueueItem(item)}
                              disabled={!serverOpsEnabled || isSyncing}
                              title="إعادة محاولة الإرسال"
                              className="p-1.5 rounded border border-[var(--erp-border)] bg-[var(--erp-surface-2)] hover:bg-[var(--erp-row-hover)] text-[var(--erp-brand-text)] disabled:opacity-40 cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void onDeleteQueueItem(item.id)}
                            title="حذف من الطابور"
                            aria-label="حذف العنصر من الطابور"
                            className="p-1.5 rounded border border-[var(--erp-border)] bg-[var(--erp-surface-2)] hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 dark:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>

      {/* Session Sync History Log */}
      <section className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--erp-border)] bg-[var(--erp-surface-2)] flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[var(--erp-text)]">
            سجل عمليات المزامنة لهذه الجلسة
          </h2>
          <span className="text-[11px] font-num text-[var(--erp-text-soft)]">
            {syncLogs.length} عملية مسجلة
          </span>
        </div>

        {syncLogs.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--erp-text-soft)]">
            لم يتم تسجيل عمليات مزامنة يدوية في هذه الجلسة بعد.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right border-collapse">
              <thead>
                <tr className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)] border-b border-[var(--erp-border)]">
                  <th className="py-2 px-3 font-bold">التوقيت</th>
                  <th className="py-2 px-3 font-bold">الاتجاه / النوع</th>
                  <th className="py-2 px-3 font-bold">النطاق</th>
                  <th className="py-2 px-3 font-bold text-center">المدة</th>
                  <th className="py-2 px-3 font-bold">النتيجة</th>
                  <th className="py-2 px-3 font-bold">التفاصيل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--erp-border)]">
                {syncLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[var(--erp-row-hover)]">
                    <td className="py-2 px-3 font-num text-[11px] text-[var(--erp-text-muted)] whitespace-nowrap">
                      {formatDateTime(log.timestamp)}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap font-semibold text-[var(--erp-text)]">
                      {log.direction === 'push'
                        ? 'رفع للسحابة'
                        : log.direction === 'pull'
                        ? 'سحب من السحابة'
                        : log.direction === 'queue_retry'
                        ? 'معالجة الطابور'
                        : 'فحص تشخيصي'}
                    </td>
                    <td className="py-2 px-3 text-[var(--erp-text)]">{log.scope}</td>
                    <td className="py-2 px-3 text-center font-num text-[var(--erp-text-muted)]">
                      {log.durationMs} ms
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      {log.outcome === 'success' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>ناجحة</span>
                        </span>
                      ) : log.outcome === 'partial' ? (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-semibold">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>جزئية</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-semibold">
                          <XCircle className="w-3.5 h-3.5" />
                          <span>فشلت</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-[var(--erp-text-muted)]">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Persistent PostgreSQL Sync Audit Log */}
      <section className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--erp-border)] bg-[var(--erp-surface-2)] flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[var(--erp-text)]">
            سجل تدقيق المزامنة الدائم في PostgreSQL (SyncAuditLog)
          </h2>
          <span className="text-[11px] font-num text-[var(--erp-text-soft)]">
            {persistentAuditLogs.length} سجل محفوظ
          </span>
        </div>

        {persistentAuditLogs.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--erp-text-soft)]">
            لا توجد سجلات مزامنة محفوظة في قاعدة البيانات بعد (يُسجل كل إرسال طابور أو حل تعارض هنا تلقائياً).
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right border-collapse">
              <thead>
                <tr className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)] border-b border-[var(--erp-border)]">
                  <th className="py-2 px-3 font-bold">التوقيت</th>
                  <th className="py-2 px-3 font-bold">الكيان</th>
                  <th className="py-2 px-3 font-bold">الإجراء</th>
                  <th className="py-2 px-3 font-bold text-center">الحالة</th>
                  <th className="py-2 px-3 font-bold text-center">الإصدار (متوقع / خادم)</th>
                  <th className="py-2 px-3 font-bold">التفاصيل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--erp-border)]">
                {persistentAuditLogs.map((row) => (
                  <tr key={row.id} className="hover:bg-[var(--erp-row-hover)]">
                    <td className="py-2 px-3 font-num text-[11px] text-[var(--erp-text-muted)] whitespace-nowrap">
                      {formatDateTime(row.createdAt)}
                    </td>
                    <td className="py-2 px-3 font-num text-[var(--erp-text)]">
                      {row.entityType} · {row.entityId}
                    </td>
                    <td className="py-2 px-3 font-num">{row.actionType}</td>
                    <td className="py-2 px-3 text-center font-semibold">
                      <span
                        className={
                          row.status === 'synced' || row.status === 'resolved'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : row.status === 'conflict'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-red-600 dark:text-red-400'
                        }
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-center font-num text-[var(--erp-text-muted)]">
                      {row.expectedVersion ?? '—'} / {row.serverVersion ?? '—'}
                    </td>
                    <td className="py-2 px-3 text-[var(--erp-text-muted)]">{row.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
