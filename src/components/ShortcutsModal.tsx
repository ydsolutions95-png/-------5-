import React, { useEffect, useMemo, useState } from 'react';
import { Check, Keyboard, RotateCcw, Save, X } from 'lucide-react';
import {
  formatComboDisplay,
  formatKeyboardEventToCombo,
  normalizeShortcutOverrides,
  resolveShortcutMap,
  SHORTCUT_DEFINITIONS,
  ShortcutGroupCategory,
} from '../utils/shortcuts';

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
  shortcutOverrides?: Record<string, string>;
  onSaveShortcuts?: (nextOverrides: Record<string, string>) => Promise<void> | void;
  userDisplayName?: string;
}

const GROUP_TITLES: Record<ShortcutGroupCategory, string> = {
  navigation: 'التنقل بين النوافذ والشاشات',
  operations: 'العمليات والأزرار الرئيسية',
  records: 'التنقل في السجلات والإضافة السريعة',
};

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({
  isOpen,
  onClose,
  shortcutOverrides = {},
  onSaveShortcuts,
  userDisplayName,
}) => {
  const [draftOverrides, setDraftOverrides] = useState<Record<string, string>>(() =>
    normalizeShortcutOverrides(shortcutOverrides)
  );
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDraftOverrides(normalizeShortcutOverrides(shortcutOverrides));
      setRecordingId(null);
      setConflictMsg(null);
      setSavedNotice(false);
    }
  }, [isOpen, shortcutOverrides]);

  const resolvedMap = useMemo(() => resolveShortcutMap(draftOverrides), [draftOverrides]);

  useEffect(() => {
    if (!isOpen || !recordingId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        setRecordingId(null);
        setConflictMsg(null);
        return;
      }

      const combo = formatKeyboardEventToCombo(e);
      if (!combo) return;

      // Reject bare printable keys without modifiers (must be F1-F12 or have Ctrl/Alt/Shift+special)
      const isFunctionKey = /^F\d{1,2}$/.test(e.code);
      const hasModifier = e.ctrlKey || e.metaKey || e.altKey;
      if (!isFunctionKey && !hasModifier) {
        setConflictMsg('يرجى استخدام مفتاح وظيفي (F1–F12) أو دمج Ctrl / Alt لتجنب تعارض الكتابة.');
        return;
      }

      // Check conflict against other shortcuts
      const duplicateDef = SHORTCUT_DEFINITIONS.find(
        (d) => d.id !== recordingId && (resolvedMap[d.id] || d.defaultCombo) === combo
      );
      if (duplicateDef) {
        setConflictMsg(`الاختصار (${formatComboDisplay(combo)}) مستخدم حالياً لأمر "${duplicateDef.label}".`);
        return;
      }

      const targetDef = SHORTCUT_DEFINITIONS.find((d) => d.id === recordingId);
      setDraftOverrides((prev) => {
        const next = { ...prev };
        if (targetDef && combo === targetDef.defaultCombo) {
          delete next[recordingId];
        } else {
          next[recordingId] = combo;
        }
        return next;
      });
      setRecordingId(null);
      setConflictMsg(null);
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, recordingId, resolvedMap]);

  if (!isOpen) return null;

  const groups: ShortcutGroupCategory[] = ['navigation', 'operations', 'records'];
  const customCount = Object.keys(draftOverrides).length;

  const handleSave = async () => {
    if (!onSaveShortcuts) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      await onSaveShortcuts(normalizeShortcutOverrides(draftOverrides));
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4 no-print"
      dir="rtl"
      onClick={() => {
        if (!recordingId) onClose();
      }}
    >
      <div
        className="bg-[var(--erp-surface)] text-[var(--erp-text)] border border-[var(--erp-border-strong)] w-full max-w-6xl max-h-[90vh] flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-emerald-300" />
            <div>
              <h2 className="text-sm font-bold">
                دليل وتخصيص اختصارات لوحة المفاتيح{userDisplayName ? ` — ${userDisplayName}` : ''}
              </h2>
              <p className="text-[11px] opacity-80">
                انقر على زر التخصيص بجانب أي أمر واضغط التركيبة الجديدة لحفظها لحسابك
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {customCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setDraftOverrides({});
                  setConflictMsg(null);
                  setRecordingId(null);
                }}
                className="flex items-center gap-1 text-xs bg-white/15 hover:bg-white/25 px-2.5 py-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>استعادة جميع الافتراضيات ({customCount})</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="opacity-80 hover:opacity-100 p-1 cursor-pointer flex items-center gap-1 text-xs"
            >
              <span className="font-num text-[11px] bg-white/15 px-1.5 py-0.5">Esc</span>
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {(conflictMsg || savedNotice) && (
          <div
            className={`px-4 py-2 text-xs font-semibold border-b ${
              conflictMsg
                ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
            }`}
          >
            {conflictMsg || 'تم حفظ اختصارات لوحة المفاتيح الخاصة بحسابك بنجاح ✓'}
          </div>
        )}

        <div className="p-4 overflow-auto grid grid-cols-1 lg:grid-cols-3 gap-4 bg-[var(--erp-surface-2)]">
          {groups.map((grp) => {
            const defs = SHORTCUT_DEFINITIONS.filter((d) => d.group === grp);
            return (
              <div
                key={grp}
                className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] flex flex-col"
              >
                <div className="bg-[var(--erp-table-head)] border-b border-[var(--erp-border-strong)] px-3 py-2 text-xs font-bold text-[var(--erp-brand-text)]">
                  {GROUP_TITLES[grp]}
                </div>
                <div className="divide-y divide-[var(--erp-border)] text-xs">
                  {defs.map((def) => {
                    const activeCombo = resolvedMap[def.id] || def.defaultCombo;
                    const isModified = Boolean(draftOverrides[def.id]);
                    const isRecording = recordingId === def.id;
                    return (
                      <div
                        key={def.id}
                        className="px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <span className="text-[var(--erp-text)] font-medium leading-tight">
                          {def.label}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {isRecording ? (
                            <span className="bg-amber-100 dark:bg-amber-950/60 border border-amber-400 text-amber-900 dark:text-amber-200 px-2 py-0.5 font-semibold text-[11px] animate-pulse">
                              اضغط الاختصار...
                            </span>
                          ) : (
                            <kbd
                              dir="ltr"
                              className={`border px-2 py-0.5 font-num font-bold text-[11px] whitespace-nowrap ${
                                isModified
                                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-800 dark:text-emerald-300'
                                  : 'bg-[var(--erp-surface-2)] border-[var(--erp-border-strong)] text-[var(--erp-brand-text)]'
                              }`}
                            >
                              {formatComboDisplay(activeCombo)}
                            </kbd>
                          )}

                          {def.customizable && onSaveShortcuts && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setConflictMsg(null);
                                  setRecordingId(isRecording ? null : def.id);
                                }}
                                title="اضغط لتغيير الاختصار"
                                className={`px-1.5 py-0.5 text-[10px] border cursor-pointer ${
                                  isRecording
                                    ? 'bg-amber-600 text-white border-amber-700'
                                    : 'bg-[var(--erp-surface-2)] hover:bg-[var(--erp-brand-soft)] border-[var(--erp-border-strong)] text-[var(--erp-text-muted)]'
                                }`}
                              >
                                {isRecording ? 'إلغاء' : 'تخصيص'}
                              </button>
                              {isModified && !isRecording && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraftOverrides((prev) => {
                                      const next = { ...prev };
                                      delete next[def.id];
                                      return next;
                                    })
                                  }
                                  title="استعادة الافتراضي"
                                  className="p-0.5 text-[var(--erp-text-soft)] hover:text-[var(--erp-text)] cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="bg-[var(--erp-surface)] border-t border-[var(--erp-border-strong)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--erp-text-muted)]">
          <span>
            تعمل جميع الاختصارات مباشرة سواء كانت لوحة المفاتيح بالعربية أو الإنجليزية.
          </span>
          <div className="flex items-center gap-2">
            {onSaveShortcuts && (
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-4 py-1.5 font-semibold cursor-pointer"
              >
                {savedNotice ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                <span>{saving ? 'جاري الحفظ...' : 'حفظ التخصيص'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-4 py-1.5 font-semibold cursor-pointer"
            >
              إغلاق (Esc)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
