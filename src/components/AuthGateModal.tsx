import React, { useEffect, useState } from 'react';
import { KeyRound, LogIn, ShieldCheck, Sprout, UserPlus, WifiOff } from 'lucide-react';

interface AuthGateModalProps {
  loading: boolean;
  error: string | null;
  onGoogleLogin: () => void;
  onServerBootstrapAdmin: (input: {
    username: string;
    password: string;
    displayName?: string;
  }) => Promise<void>;
  onServerLogin: (input: { username: string; password: string }) => Promise<void>;
  onContinueOfflineMode: () => void;
}

export const AuthGateModal: React.FC<AuthGateModalProps> = ({
  loading,
  error,
  onGoogleLogin,
  onServerBootstrapAdmin,
  onServerLogin,
  onContinueOfflineMode,
}) => {
  const [requiresFirstRunSetup, setRequiresFirstRunSetup] = useState<boolean>(false);
  const [statusLoaded, setStatusLoaded] = useState(false);
  const [showServerForm, setShowServerForm] = useState(true);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/status', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { requiresFirstRunSetup?: boolean } | null) => {
        if (active && data) {
          setRequiresFirstRunSetup(Boolean(data.requiresFirstRunSetup));
          setStatusLoaded(true);
        }
      })
      .catch(() => {
        if (active) setStatusLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleServerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (requiresFirstRunSetup) {
        await onServerBootstrapAdmin({ username, password, displayName });
      } else {
        await onServerLogin({ username, password });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-[var(--erp-brand)] dark:bg-[var(--erp-bg)] flex items-center justify-center p-4"
      dir="rtl"
    >
      <div className="bg-[var(--erp-surface)] text-[var(--erp-text)] border border-[var(--erp-border-strong)] w-full max-w-lg shadow-2xl overflow-hidden">
        <div className="bg-black/20 bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] dark:bg-[var(--erp-header-bg)] dark:text-[var(--erp-text)] px-6 py-5 border-b border-white/10 dark:border-[var(--erp-border)] flex items-center gap-3">
          <div className="w-11 h-11 bg-emerald-600 flex items-center justify-center shrink-0">
            <Sprout className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight">FARMER TRUST ERP</h1>
            <p className="text-xs opacity-85 mt-0.5">
              نظام وكالة أمانات المزارعين والتسويق الزراعي والمحاسبة المتكاملة
            </p>
          </div>
        </div>

        <div className="p-6 space-y-5 text-xs">
          <div className="bg-[var(--erp-surface-2)] border border-[var(--erp-border)] p-4 space-y-2">
            <div className="flex items-center gap-2 font-bold text-[var(--erp-brand-text)] text-sm">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>بوابة الدخول الموثقة (PostgreSQL Primary)</span>
            </div>
            <p className="text-[var(--erp-text-muted)] leading-relaxed">
              جميع البيانات المحاسبية والمخزنية والقيود تُحفظ مباشرة في PostgreSQL عبر جلسات خادم محمية بصلاحيات الأدوار RBAC.
            </p>
          </div>

          {error && (
            <div className="bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-red-800 dark:text-red-200 px-3 py-2.5 font-medium">
              {error}
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              onClick={() => setShowServerForm((v) => !v)}
              className="w-full flex items-center justify-center gap-2 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] py-3 px-4 text-sm font-bold cursor-pointer transition-colors"
            >
              {requiresFirstRunSetup ? (
                <UserPlus className="w-4 h-4 text-emerald-300" />
              ) : (
                <KeyRound className="w-4 h-4 text-emerald-300" />
              )}
              <span>
                {statusLoaded && requiresFirstRunSetup
                  ? 'تهيئة مدير الخادم لأول مرة (PostgreSQL Admin Setup)'
                  : 'تسجيل الدخول بحساب الخادم (PostgreSQL Auth)'}
              </span>
            </button>

            {showServerForm && (
              <form
                onSubmit={handleServerSubmit}
                className="border border-[var(--erp-border-strong)] bg-[var(--erp-surface-2)] p-4 space-y-3"
              >
                <div className="font-bold text-[var(--erp-brand-text)]">
                  {requiresFirstRunSetup
                    ? 'إنشاء حساب المدير العام الوحيد (مرة واحدة عند التأسيس)'
                    : 'دخول موثق بقاعدة بيانات الخادم'}
                </div>
                <div>
                  <label className="block text-[var(--erp-text-muted)] font-semibold mb-1">اسم المستخدم / البريد</label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="admin-user"
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 text-xs"
                  />
                </div>
                {requiresFirstRunSetup && (
                  <div>
                    <label className="block text-[var(--erp-text-muted)] font-semibold mb-1">الاسم الظاهر</label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="مدير النظام"
                      className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 text-xs"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[var(--erp-text-muted)] font-semibold mb-1">كلمة المرور (8 أحرف فأكثر)</label>
                  <input
                    type="password"
                    required
                    minLength={requiresFirstRunSetup ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 text-xs font-num"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting || loading}
                  className="w-full bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white py-2.5 font-bold cursor-pointer"
                >
                  {submitting
                    ? 'جاري التحقق وتأسيس الجلسة...'
                    : requiresFirstRunSetup
                    ? 'اعتماد تأسيس المدير والدخول'
                    : 'دخول للنظام'}
                </button>
              </form>
            )}

            <button
              type="button"
              disabled={loading || submitting}
              onClick={onGoogleLogin}
              className="w-full flex items-center justify-center gap-2 border border-[var(--erp-brand-border)] bg-[var(--erp-surface-2)] hover:bg-[var(--erp-row-hover)] disabled:opacity-60 text-[var(--erp-brand-text)] py-2.5 px-4 text-xs font-bold cursor-pointer transition-colors"
            >
              <LogIn className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span>
                {loading
                  ? 'جاري التحقق من الحساب...'
                  : statusLoaded && requiresFirstRunSetup
                  ? 'تسجيل الدخول عبر Google (المدير المؤسس لأول مرة)'
                  : 'تسجيل الدخول عبر Google (ربط الهوية بالخادم)'}
              </span>
            </button>

            <button
              type="button"
              onClick={onContinueOfflineMode}
              className="w-full flex items-center justify-center gap-2 border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] hover:bg-[var(--erp-row-hover)] text-[var(--erp-text)] py-2.5 px-4 text-xs font-semibold cursor-pointer transition-colors"
            >
              <WifiOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>الدخول بوضع العرض المحلي المحدود (صلاحية مدخل بيانات فقط — IndexedDB)</span>
            </button>
          </div>

          <div className="border-t border-[var(--erp-border)] pt-3 text-[11px] text-[var(--erp-text-soft)] flex flex-wrap items-center justify-between gap-2">
            <span>PostgreSQL + Prisma · دقة عشرية Decimal · AES-256-GCM</span>
            <span className="font-num font-semibold text-[var(--erp-brand-text)]">v3.0 ERP</span>
          </div>
        </div>
      </div>
    </div>
  );
};
