import React, { useEffect, useState } from 'react';
import { CloudOff, Download, RefreshCw, Share, Wifi } from 'lucide-react';
import { SyncQueueItem } from '../types/accounting';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const userAgent = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(userAgent));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return { isInstallable: !!deferredPrompt, isInstalled, isIOS, install };
}

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        title="تثبيت التطبيق على الجهاز (PWA)"
        className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded cursor-pointer whitespace-nowrap"
      >
        <Download className="w-3.5 h-3.5" />
        <span>تثبيت التطبيق</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="flex items-center gap-1.5 h-9 px-2.5 text-xs font-medium text-[var(--erp-brand-text)] bg-[var(--erp-brand-soft)] hover:bg-[var(--erp-surface-3)] border border-[var(--erp-brand-border)] rounded cursor-pointer whitespace-nowrap"
        >
          <Share className="w-3.5 h-3.5" />
          <span>تثبيت على iOS</span>
        </button>
        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4" dir="rtl">
            <div className="w-full max-w-sm bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-5 shadow-xl text-[var(--erp-text)] space-y-3">
              <h3 className="text-sm font-bold text-[var(--erp-brand-text)]">تثبيت FARMER TRUST ERP على الآيفون / الآيباد</h3>
              <p className="text-xs text-[var(--erp-text-muted)] leading-relaxed">
                1. اضغط على زر <strong>المشاركة (Share)</strong> في شريط Safari.<br />
                2. مرر للأسفل واختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] py-2 text-xs font-semibold cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

interface OfflineIndicatorProps {
  pendingQueue: SyncQueueItem[];
  onRetrySync?: () => void;
  onOpenSyncCenter?: () => void;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  pendingQueue,
  onRetrySync,
  onOpenSyncCenter,
}) => {
  const isOnline = useOnlineStatus();
  const pendingCount = pendingQueue.filter((q) => q.status === 'pending' || q.status === 'failed').length;

  if (isOnline && pendingCount === 0) return null;

  return (
    <div
      className={`no-print fixed bottom-4 left-4 z-50 flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-white shadow-lg border ${
        !isOnline
          ? 'bg-amber-600 border-amber-700'
          : 'bg-[var(--erp-brand)] border-[var(--erp-brand-border)]'
      }`}
      dir="rtl"
    >
      {!isOnline ? (
        <>
          <CloudOff className="w-4 h-4 shrink-0" />
          <span>وضع عدم الاتصال — يتم حفظ المسودات محلياً (يُمنع الترحيل المالي النهائي حتى عودة الشبكة)</span>
        </>
      ) : (
        <>
          <Wifi className="w-4 h-4 text-emerald-300 shrink-0" />
          <span>يوجد {pendingCount} عمليات معلقة بانتظار المزامنة</span>
          {onRetrySync && (
            <button
              type="button"
              onClick={onRetrySync}
              className="flex items-center gap-1 bg-emerald-600 hover:bg-emerald-700 px-2 py-0.5 text-[11px] cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>مزامنة الآن</span>
            </button>
          )}
          {onOpenSyncCenter && (
            <button
              type="button"
              onClick={onOpenSyncCenter}
              className="bg-white/15 hover:bg-white/25 px-2 py-0.5 text-[11px] cursor-pointer"
            >
              إدارة المزامنة
            </button>
          )}
        </>
      )}
    </div>
  );
};
