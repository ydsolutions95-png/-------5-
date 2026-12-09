import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Eye,
  Keyboard,
  Menu,
  Monitor,
  Moon,
  Palette,
  Plus,
  Sun,
} from 'lucide-react';
import { AppTab, Branch, Company } from '../types/accounting';
import { useShortcutAction } from '../utils/shortcuts';
import {
  ColorMode,
  DEFAULT_THEME_PREFS,
  ERP_THEMES,
  ThemeId,
  ThemePreferences,
} from '../utils/themes';
import { PWAInstallButton } from './PWAControls';
import { getActiveTabMeta } from './SidebarNav';
import { AutocompleteSelect } from './ui/AutocompleteSelect';

interface TopNavProps {
  activeTab: AppTab;
  onOpenMobileMenu: () => void;
  onNewInvoice: () => void;
  onOpenShortcuts: () => void;
  companies?: Company[];
  branches?: Branch[];
  activeCompanyId?: string;
  activeBranchId?: string;
  onSelectCompany?: (id: string) => void;
  onSelectBranch?: (id: string) => void;
  canAccessTab?: (tab: AppTab) => boolean;
  themePrefs?: ThemePreferences;
  isDarkMode?: boolean;
  onUpdateThemePrefs?: (next: ThemePreferences) => void;
  onToggleColorMode?: () => void;
}

export const TopNav: React.FC<TopNavProps> = ({
  activeTab,
  onOpenMobileMenu,
  onNewInvoice,
  onOpenShortcuts,
  companies = [],
  branches = [],
  activeCompanyId,
  activeBranchId,
  onSelectCompany,
  onSelectBranch,
  canAccessTab,
  themePrefs = DEFAULT_THEME_PREFS,
  isDarkMode = false,
  onUpdateThemePrefs,
  onToggleColorMode,
}) => {
  const [themeOpen, setThemeOpen] = useState(false);
  const themeDropdownRef = useRef<HTMLDivElement>(null);

  const allow = (tab: AppTab) => (canAccessTab ? canAccessTab(tab) : true);
  const activeMeta = getActiveTabMeta(activeTab);

  useShortcutAction({
    closeModal: () => {
      setThemeOpen(false);
    },
  });

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (themeDropdownRef.current && !themeDropdownRef.current.contains(e.target as Node)) {
        setThemeOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const setMode = (colorMode: ColorMode) => {
    onUpdateThemePrefs?.({ ...themePrefs, colorMode });
  };

  const setTheme = (themeId: ThemeId) => {
    onUpdateThemePrefs?.({ ...themePrefs, themeId });
  };

  const toggleEyeComfort = () => {
    onUpdateThemePrefs?.({ ...themePrefs, eyeComfortFilter: !themePrefs.eyeComfortFilter });
  };

  return (
    <header className="no-print sticky top-0 z-20 h-14 bg-[var(--erp-header-bg)] text-[var(--erp-text)] border-b border-[var(--erp-header-border)] px-3 md:px-5 flex items-center justify-between gap-3">
      {/* Start Zone: Mobile Menu Trigger + Contextual Breadcrumb */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="فتح القائمة الجانبية"
          className="lg:hidden w-10 h-10 -mr-1 flex items-center justify-center rounded border border-[var(--erp-border)] bg-[var(--erp-surface-2)] hover:bg-[var(--erp-row-hover)] text-[var(--erp-text)] transition-colors shrink-0 cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="min-w-0 flex items-center gap-2">
          <span className="hidden sm:inline text-xs text-[var(--erp-text-soft)] whitespace-nowrap">
            {activeMeta.sectionTitle}
          </span>
          <span className="hidden sm:inline text-xs text-[var(--erp-text-soft)]" aria-hidden="true">
            /
          </span>
          <h1 className="text-sm md:text-base font-bold text-[var(--erp-text)] truncate">
            {activeMeta.label}
          </h1>
          {activeMeta.shortcut && (
            <kbd
              dir="ltr"
              className="hidden xl:inline text-[10px] font-num text-[var(--erp-text-soft)]"
            >
              {activeMeta.shortcut}
            </kbd>
          )}
        </div>
      </div>

      {/* Center Zone: Desktop/Tablet Company & Branch Switcher */}
      {(companies.length > 0 || branches.length > 0) && (
        <div className="hidden md:flex items-center gap-2 min-w-0">
          {companies.length > 0 && onSelectCompany && (
            <div className="w-[210px]">
              <AutocompleteSelect
                size="sm"
                value={activeCompanyId || ''}
                onChange={onSelectCompany}
                ariaLabel="الشركة النشطة"
                placeholder="اختر الشركة..."
                options={companies.map((c) => ({ value: c.id, label: c.name, keywords: c.code }))}
              />
            </div>
          )}
          {branches.length > 0 && onSelectBranch && (
            <div className="w-[170px]">
              <AutocompleteSelect
                size="sm"
                value={activeBranchId || ''}
                onChange={onSelectBranch}
                ariaLabel="الفرع النشط"
                placeholder="اختر الفرع..."
                options={branches
                  .filter((b) => !activeCompanyId || b.companyId === activeCompanyId)
                  .map((b) => ({ value: b.id, label: b.name, keywords: b.code }))}
              />
            </div>
          )}
        </div>
      )}

      {/* End Zone: Theme, Shortcuts & Primary CTA */}
      <div className="flex items-center gap-1.5 shrink-0">
        <PWAInstallButton />

        {onToggleColorMode && (
          <button
            type="button"
            onClick={onToggleColorMode}
            title={
              isDarkMode
                ? 'التبديل إلى الوضع النهاري (Alt+Shift+L)'
                : 'التبديل إلى الوضع الليلي (Alt+Shift+L)'
            }
            aria-label={isDarkMode ? 'تفعيل الوضع النهاري' : 'تفعيل الوضع الليلي'}
            className="flex items-center justify-center w-9 h-9 text-xs font-medium text-[var(--erp-text)] bg-[var(--erp-surface-2)] hover:bg-[var(--erp-row-hover)] border border-[var(--erp-border)] rounded transition-colors shrink-0 cursor-pointer"
          >
            {isDarkMode ? (
              <Sun className="w-4 h-4 text-amber-500" />
            ) : (
              <Moon className="w-4 h-4 text-[var(--erp-brand-text)]" />
            )}
          </button>
        )}

        {onUpdateThemePrefs && (
          <div className="relative shrink-0" ref={themeDropdownRef}>
            <button
              type="button"
              onClick={() => setThemeOpen((prev) => !prev)}
              title="اختيار الثيم الصحي ووضع الإضاءة"
              className="flex items-center gap-1.5 h-9 px-2.5 text-xs font-medium text-[var(--erp-text)] bg-[var(--erp-surface-2)] hover:bg-[var(--erp-row-hover)] border border-[var(--erp-border)] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Palette className="w-3.5 h-3.5 text-[var(--erp-brand-text)]" />
              <span className="hidden sm:inline">المظهر</span>
              <ChevronDown className="w-3 h-3 opacity-75" />
            </button>

            {themeOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-80 max-w-[calc(100vw-1.5rem)] bg-[var(--erp-surface)] text-[var(--erp-text)] border border-[var(--erp-border-strong)] shadow-2xl z-50 p-3 space-y-3 rounded-md">
                <div className="flex items-center justify-between border-b border-[var(--erp-border)] pb-2">
                  <span className="text-xs font-bold text-[var(--erp-brand-text)]">
                    وضع العرض والإضاءة
                  </span>
                  <kbd dir="ltr" className="text-[10px] font-num text-[var(--erp-text-soft)]">
                    Alt+Shift+L
                  </kbd>
                </div>

                <div className="grid grid-cols-3 gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setMode('light')}
                    className={`flex items-center justify-center gap-1.5 py-1.5 px-2 border rounded cursor-pointer font-semibold transition-colors ${
                      themePrefs.colorMode === 'light'
                        ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] border-[var(--erp-brand)]'
                        : 'bg-[var(--erp-surface-2)] border-[var(--erp-border)] text-[var(--erp-text)] hover:bg-[var(--erp-row-hover)]'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" />
                    <span>نهاري</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('dark')}
                    className={`flex items-center justify-center gap-1.5 py-1.5 px-2 border rounded cursor-pointer font-semibold transition-colors ${
                      themePrefs.colorMode === 'dark'
                        ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] border-[var(--erp-brand)]'
                        : 'bg-[var(--erp-surface-2)] border-[var(--erp-border)] text-[var(--erp-text)] hover:bg-[var(--erp-row-hover)]'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" />
                    <span>ليلي</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('system')}
                    className={`flex items-center justify-center gap-1.5 py-1.5 px-2 border rounded cursor-pointer font-semibold transition-colors ${
                      themePrefs.colorMode === 'system'
                        ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] border-[var(--erp-brand)]'
                        : 'bg-[var(--erp-surface-2)] border-[var(--erp-border)] text-[var(--erp-text)] hover:bg-[var(--erp-row-hover)]'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    <span>تلقائي</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={toggleEyeComfort}
                  className={`w-full flex items-center justify-between px-2.5 py-2 border rounded text-xs cursor-pointer transition-colors ${
                    themePrefs.eyeComfortFilter
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200 font-bold'
                      : 'bg-[var(--erp-surface-2)] border-[var(--erp-border)] text-[var(--erp-text)] hover:bg-[var(--erp-row-hover)]'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    <span>وضع حماية العين (تقليل الوهج الأزرق)</span>
                  </span>
                  <span className="font-num text-[11px]">
                    {themePrefs.eyeComfortFilter ? 'مُفعّل' : 'متوقف'}
                  </span>
                </button>

                <div className="space-y-1.5 pt-1 border-t border-[var(--erp-border)]">
                  <div className="text-[11px] font-bold text-[var(--erp-text-muted)]">
                    الثيمات العصرية والصحية ({ERP_THEMES.length})
                  </div>
                  <div className="space-y-1 max-h-60 overflow-y-auto">
                    {ERP_THEMES.map((t) => {
                      const selected = themePrefs.themeId === t.id;
                      const sw = isDarkMode ? t.darkSwatches : t.lightSwatches;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setTheme(t.id)}
                          className={`w-full text-right p-2 border rounded cursor-pointer transition-colors flex items-center justify-between gap-2 ${
                            selected
                              ? 'bg-[var(--erp-brand-soft)] border-[var(--erp-brand-border)]'
                              : 'bg-[var(--erp-surface)] border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[var(--erp-text)] flex items-center gap-1.5">
                              <span>{t.nameAr}</span>
                              {selected && (
                                <Check className="w-3.5 h-3.5 text-[var(--erp-brand-text)] shrink-0" />
                              )}
                            </div>
                            <div className="text-[10px] text-[var(--erp-text-soft)] truncate">
                              {t.subtitleAr}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
                            <span
                              className="w-4 h-4 border border-black/15 dark:border-white/20"
                              style={{ backgroundColor: sw.canvas }}
                            />
                            <span
                              className="w-4 h-4 border border-black/15 dark:border-white/20"
                              style={{ backgroundColor: sw.brand }}
                            />
                            <span
                              className="w-4 h-4 border border-black/15 dark:border-white/20"
                              style={{ backgroundColor: sw.accent }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onOpenShortcuts}
          title="دليل اختصارات لوحة المفاتيح (F1 أو Ctrl+/)"
          className="hidden sm:flex items-center gap-1.5 h-9 px-2.5 text-xs font-medium text-[var(--erp-text)] bg-[var(--erp-surface-2)] hover:bg-[var(--erp-row-hover)] border border-[var(--erp-border)] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Keyboard className="w-3.5 h-3.5 text-[var(--erp-brand-text)]" />
          <span>اختصارات</span>
          <kbd dir="ltr" className="text-[10px] font-num text-[var(--erp-text-soft)]">
            F1
          </kbd>
        </button>

        {allow('invoice') && (
          <button
            type="button"
            onClick={onNewInvoice}
            title="إنشاء فاتورة مبيعات جديدة (Alt+N)"
            className="flex items-center gap-1.5 h-9 px-3 text-xs font-semibold bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] hover:bg-[var(--erp-brand-hover)] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>فاتورة جديدة</span>
          </button>
        )}
      </div>
    </header>
  );
};
