import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Building2,
  Calculator,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Coins,
  DatabaseBackup,
  FilePlus2,
  FileSpreadsheet,
  FolderTree,
  GitBranch,
  Handshake,
  History,
  Landmark,
  LayoutDashboard,
  Lock,
  LogOut,
  MapPin,
  Package,
  RefreshCw,
  Scale,
  ScrollText,
  Search,
  Settings,
  Shield,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  Truck,
  UserCheck,
  Users,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';
import { AppTab, Branch, Company, ErpUserProfile } from '../types/accounting';
import { useShortcutAction } from '../utils/shortcuts';
import { AutocompleteSelect } from './ui/AutocompleteSelect';

export interface NavItemConfig {
  id: AppTab;
  label: string;
  shortcut?: string;
  icon: React.ComponentType<{ className?: string }>;
}

export interface NavSectionConfig {
  id: string;
  title: string;
  collapsible?: boolean;
  items: NavItemConfig[];
}

export const SIDEBAR_SECTIONS: NavSectionConfig[] = [
  {
    id: 'operations',
    title: 'العمليات اليومية',
    items: [
      { id: 'dashboard', label: 'لوحة القيادة', shortcut: 'Alt+D', icon: LayoutDashboard },
      { id: 'invoice', label: 'فاتورة المبيعات', shortcut: 'Alt+1', icon: FileSpreadsheet },
      { id: 'invoiceExpenses', label: 'مصروفات الفاتورة', icon: Calculator },
      { id: 'vouchers', label: 'السندات والصندوق', shortcut: 'Alt+V', icon: Wallet },
      { id: 'settlements', label: 'تسويات المزارعين', shortcut: 'Alt+T', icon: Handshake },
      { id: 'inventory', label: 'المخزون والأمانات والسلف', shortcut: 'Alt+I', icon: Warehouse },
    ],
  },
  {
    id: 'commercial',
    title: 'النشاط التجاري والمستودعات',
    items: [
      { id: 'warehousesLocations', label: 'المستودعات والمواقع والحجوزات', icon: MapPin },
      { id: 'procurement', label: 'دورة المشتريات التجارية', icon: ShoppingBag },
      { id: 'commercialSales', label: 'المبيعات التجارية ونقطة البيع', icon: ShoppingCart },
      { id: 'stockCounts', label: 'الجرد المخزني (مملوك / أمانات)', icon: ClipboardCheck },
      { id: 'ownershipTransfers', label: 'تحويلات الملكية (شراء أمانة)', icon: ArrowLeftRight },
      { id: 'commercialReports', label: 'تقارير التجارة والمطابقة', icon: BarChart3 },
    ],
  },
  {
    id: 'master',
    title: 'الدليل والتأسيس',
    items: [
      { id: 'directory', label: 'العملاء والدلالون', shortcut: 'Alt+2', icon: Users },
      { id: 'items', label: 'الأصناف', shortcut: 'Alt+3', icon: Package },
      { id: 'units', label: 'الوحدات', shortcut: 'Alt+4', icon: Scale },
      { id: 'currencies', label: 'العملات', shortcut: 'Alt+5', icon: Coins },
    ],
  },
  {
    id: 'groups',
    title: 'المجموعات والتصنيفات',
    collapsible: true,
    items: [
      { id: 'accountGroups', label: 'مجموعات الحسابات', shortcut: 'Alt+6', icon: FolderTree },
      { id: 'customerGroups', label: 'مجموعات العملاء', shortcut: 'Alt+7', icon: UserCheck },
      { id: 'supplierGroups', label: 'مجموعات الموردين', shortcut: 'Alt+8', icon: Truck },
    ],
  },
  {
    id: 'accounting',
    title: 'المحاسبة والقيود',
    items: [
      { id: 'coa', label: 'دليل الحسابات', shortcut: 'Alt+9', icon: GitBranch },
      { id: 'customerBalances', label: 'أرصدة العملاء', shortcut: 'Alt+Shift+C', icon: Users },
      { id: 'supplierBalances', label: 'أرصدة الموردين', shortcut: 'Alt+Shift+S', icon: Truck },
      { id: 'ledger', label: 'كشوفات الحساب', shortcut: 'Alt+0', icon: BookOpen },
      { id: 'journalEntry', label: 'شاشة إدخال القيود', shortcut: 'Alt+J', icon: FilePlus2 },
      { id: 'journalReport', label: 'تقرير القيود', shortcut: 'Alt+K', icon: ScrollText },
    ],
  },
  {
    id: 'reports',
    title: 'التقارير والقوائم',
    items: [
      { id: 'reports', label: 'التقارير', shortcut: 'Alt+R', icon: BarChart3 },
      { id: 'financialStatements', label: 'القوائم المالية', shortcut: 'Alt+F', icon: Landmark },
    ],
  },
  {
    id: 'admin',
    title: 'الإدارة والحوكمة',
    collapsible: true,
    items: [
      { id: 'orgSettings', label: 'الشركات والفروع والفترات', icon: Building2 },
      { id: 'usersRoles', label: 'المستخدمون والصلاحيات', icon: Shield },
      { id: 'auditCenter', label: 'سجل المراجعة والنسخ', icon: History },
      { id: 'recycleBin', label: 'سلة المحذوفات', icon: Trash2 },
      { id: 'backups', label: 'النسخ الاحتياطي والاستعادة', icon: DatabaseBackup },
      { id: 'syncCenter', label: 'إدارة المزامنة السحابية', shortcut: 'Alt+Y', icon: RefreshCw },
      { id: 'systemSettings', label: 'إعدادات النظام المالي', icon: Settings },
    ],
  },
];

export function getActiveTabMeta(tab: AppTab): { sectionTitle: string; label: string; shortcut?: string } {
  for (const section of SIDEBAR_SECTIONS) {
    const found = section.items.find((item) => item.id === tab);
    if (found) {
      return {
        sectionTitle: section.title,
        label: found.label,
        shortcut: found.shortcut,
      };
    }
  }
  return { sectionTitle: 'النظام', label: 'وكالة أمانات المزارعين' };
}

interface SidebarNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  canAccessTab?: (tab: AppTab) => boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  companies?: Company[];
  branches?: Branch[];
  activeCompanyId?: string;
  activeBranchId?: string;
  onSelectCompany?: (id: string) => void;
  onSelectBranch?: (id: string) => void;
  currentUser?: ErpUserProfile | null;
  roleLabel?: string;
  authMode?: 'cloud' | 'server' | 'offlineDemo' | null;
  onSignOut?: () => void;
}

export const SidebarNav: React.FC<SidebarNavProps> = ({
  activeTab,
  onSelectTab,
  canAccessTab,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  companies = [],
  branches = [],
  activeCompanyId,
  activeBranchId,
  onSelectCompany,
  onSelectBranch,
  currentUser,
  roleLabel,
  authMode,
  onSignOut,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    groups: true,
    admin: true,
  });

  const allow = (tab: AppTab) => (canAccessTab ? canAccessTab(tab) : true);

  // Auto-open collapsible section if activeTab belongs to it
  useEffect(() => {
    for (const sec of SIDEBAR_SECTIONS) {
      if (sec.collapsible && sec.items.some((i) => i.id === activeTab)) {
        setOpenSections((prev) => (prev[sec.id] ? prev : { ...prev, [sec.id]: true }));
      }
    }
  }, [activeTab]);

  // Close mobile drawer on Escape
  useShortcutAction({
    closeModal: () => {
      if (mobileOpen) onCloseMobile();
    },
  });

  // Lock body scroll while mobile drawer is open
  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileOpen]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredSections = useMemo(() => {
    return SIDEBAR_SECTIONS.map((sec) => {
      const matchedItems = normalizedQuery
        ? sec.items.filter(
            (item) =>
              item.label.toLowerCase().includes(normalizedQuery) ||
              (item.shortcut && item.shortcut.toLowerCase().includes(normalizedQuery)) ||
              sec.title.toLowerCase().includes(normalizedQuery)
          )
        : sec.items;
      return {
        ...sec,
        items: matchedItems,
      };
    }).filter((sec) => sec.items.length > 0);
  }, [normalizedQuery]);

  const handleSelect = (tab: AppTab) => {
    onSelectTab(tab);
    if (mobileOpen) {
      onCloseMobile();
    }
  };

  const toggleSection = (secId: string) => {
    setOpenSections((prev) => ({ ...prev, [secId]: !prev[secId] }));
  };

  const renderSidebarBody = (isMobileDrawer: boolean) => {
    const isIconOnly = !isMobileDrawer && collapsed;

    return (
      <div className="flex flex-col h-full bg-[var(--erp-surface)] text-[var(--erp-text)] border-l border-[var(--erp-border)] select-none">
        {/* Brand Header */}
        <div
          className={`h-14 shrink-0 flex items-center border-b border-[var(--erp-border)] bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] dark:bg-[var(--erp-header-bg)] dark:text-[var(--erp-text)] ${
            isIconOnly ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <button
            type="button"
            onClick={() => handleSelect('dashboard')}
            title="لوحة القيادة الرئيسية"
            className="flex items-center gap-2.5 min-w-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded"
          >
            <span className="w-8 h-8 shrink-0 flex items-center justify-center rounded bg-white/15 dark:bg-[var(--erp-brand-soft)] text-emerald-300 dark:text-[var(--erp-brand-text)]">
              <Building2 className="w-4 h-4" />
            </span>
            {!isIconOnly && (
              <span className="text-sm font-bold tracking-tight whitespace-nowrap truncate">
                وكالة أمانات المزارعين
              </span>
            )}
          </button>

          {isMobileDrawer ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="إغلاق القائمة الجانبية"
              className="w-10 h-10 flex items-center justify-center rounded text-white/90 dark:text-[var(--erp-text)] hover:bg-white/15 dark:hover:bg-[var(--erp-surface-2)] transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          ) : (
            !isIconOnly && (
              <button
                type="button"
                onClick={onToggleCollapse}
                title="طي القائمة الجانبية"
                aria-label="طي القائمة الجانبية"
                className="w-7 h-7 flex items-center justify-center rounded text-white/80 dark:text-[var(--erp-text-muted)] hover:bg-white/15 dark:hover:bg-[var(--erp-surface-2)] transition-colors cursor-pointer shrink-0"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            )
          )}
        </div>

        {/* Expand button when collapsed on desktop */}
        {isIconOnly && (
          <div className="px-2 pt-2 pb-1 border-b border-[var(--erp-border)] flex justify-center">
            <button
              type="button"
              onClick={onToggleCollapse}
              title="توسيع القائمة الجانبية"
              aria-label="توسيع القائمة الجانبية"
              className="w-10 h-9 flex items-center justify-center rounded bg-[var(--erp-surface-2)] hover:bg-[var(--erp-row-hover)] border border-[var(--erp-border)] text-[var(--erp-text-muted)] hover:text-[var(--erp-text)] transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Quick Navigation Search (expanded mode only) */}
        {!isIconOnly && (
          <div className="p-3 border-b border-[var(--erp-border)] shrink-0">
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-[var(--erp-text-soft)] absolute right-2.5 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث سريع في الشاشات..."
                aria-label="بحث سريع في الشاشات"
                className="w-full pr-8 pl-7 py-1.5 text-xs bg-[var(--erp-input-bg)] text-[var(--erp-text)] placeholder:text-[var(--erp-text-soft)] border border-[var(--erp-border)] rounded focus:outline-none focus:border-[var(--erp-brand-border)]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="مسح البحث"
                  className="absolute left-2 text-[var(--erp-text-soft)] hover:text-[var(--erp-text)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Mobile Company & Branch Switcher */}
        {isMobileDrawer && (companies.length > 0 || branches.length > 0) && (
          <div className="px-3 py-2.5 border-b border-[var(--erp-border)] bg-[var(--erp-surface-2)] space-y-2 md:hidden shrink-0">
            {companies.length > 0 && onSelectCompany && (
              <AutocompleteSelect
                size="sm"
                value={activeCompanyId || ''}
                onChange={onSelectCompany}
                ariaLabel="اختيار الشركة"
                placeholder="اختر الشركة..."
                options={companies.map((c) => ({ value: c.id, label: c.name, keywords: c.code }))}
              />
            )}
            {branches.length > 0 && onSelectBranch && (
              <AutocompleteSelect
                size="sm"
                value={activeBranchId || ''}
                onChange={onSelectBranch}
                ariaLabel="اختيار الفرع"
                placeholder="اختر الفرع..."
                options={branches
                  .filter((b) => !activeCompanyId || b.companyId === activeCompanyId)
                  .map((b) => ({ value: b.id, label: b.name, keywords: b.code }))}
              />
            )}
          </div>
        )}

        {/* Categorized Navigation Links */}
        <nav
          aria-label="القائمة الرئيسية الجانبية"
          className="flex-1 min-h-0 overflow-y-auto px-2.5 py-3 space-y-3"
        >
          {filteredSections.length === 0 && !isIconOnly && (
            <div className="px-3 py-6 text-center text-xs text-[var(--erp-text-soft)]">
              لا توجد شاشات مطابقة للبحث &quot;{searchQuery}&quot;
            </div>
          )}

          {filteredSections.map((section, idx) => {
            const isCollapsible = Boolean(section.collapsible) && !normalizedQuery && !isIconOnly;
            const isExpanded = !isCollapsible || Boolean(openSections[section.id]);

            return (
              <div
                key={section.id}
                className={idx > 0 ? 'pt-2.5 border-t border-[var(--erp-border)]' : ''}
              >
                {!isIconOnly && (
                  isCollapsible ? (
                    <button
                      type="button"
                      onClick={() => toggleSection(section.id)}
                      aria-expanded={isExpanded}
                      className="w-full flex items-center justify-between px-2 py-1 text-[11px] font-bold text-[var(--erp-text-soft)] hover:text-[var(--erp-text)] transition-colors cursor-pointer"
                    >
                      <span className="truncate">{section.title}</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-150 ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  ) : (
                    <div className="px-2 pb-1 text-[11px] font-bold text-[var(--erp-text-soft)] truncate">
                      {section.title}
                    </div>
                  )
                )}

                {isExpanded && (
                  <ul className="space-y-0.5 mt-0.5">
                    {section.items.map((item) => {
                      const Icon = item.icon;
                      const isActive = activeTab === item.id;
                      const isAllowed = allow(item.id);
                      const baseTitle = item.shortcut
                        ? `${item.label} (${item.shortcut})`
                        : item.label;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => handleSelect(item.id)}
                            aria-current={isActive ? 'page' : undefined}
                            aria-disabled={!isAllowed}
                            title={
                              isAllowed
                                ? baseTitle
                                : `${baseTitle} — غير متاح لصلاحية دورك الحالي`
                            }
                            className={`w-full flex items-center rounded transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--erp-brand-border)] ${
                              isIconOnly
                                ? 'justify-center h-10 px-0'
                                : 'justify-between gap-2 px-2.5 py-2 min-h-[40px]'
                            } ${
                              isActive
                                ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] font-semibold'
                                : isAllowed
                                ? 'text-[var(--erp-text-muted)] hover:bg-[var(--erp-row-hover)] hover:text-[var(--erp-text)] font-medium'
                                : 'text-[var(--erp-text-soft)] opacity-60 hover:opacity-85 hover:bg-[var(--erp-row-hover)] font-medium'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <Icon
                                className={`w-4 h-4 shrink-0 ${
                                  isActive
                                    ? 'text-[var(--erp-brand-fg)]'
                                    : 'text-[var(--erp-text-soft)]'
                                }`}
                              />
                              {!isIconOnly && (
                                <span className="text-xs whitespace-nowrap truncate">
                                  {item.label}
                                </span>
                              )}
                            </span>
                            {!isIconOnly && (
                              !isAllowed ? (
                                <Lock
                                  className="w-3.5 h-3.5 shrink-0 text-[var(--erp-text-soft)]"
                                  aria-label="مقيد بالصلاحيات"
                                />
                              ) : item.shortcut ? (
                                <kbd
                                  dir="ltr"
                                  className={`text-[10px] font-num shrink-0 ${
                                    isActive
                                      ? 'text-[var(--erp-brand-fg)]/80'
                                      : 'text-[var(--erp-text-soft)]'
                                  }`}
                                >
                                  {item.shortcut}
                                </kbd>
                              ) : null
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>

        {/* User Account Footer */}
        {(currentUser || onSignOut) && (
          <div className="shrink-0 border-t border-[var(--erp-border)] bg-[var(--erp-surface-2)] p-2.5">
            {isIconOnly ? (
              <div className="flex flex-col items-center gap-2">
                {onSignOut && (
                  <button
                    type="button"
                    onClick={onSignOut}
                    title="تسجيل الخروج"
                    aria-label="تسجيل الخروج"
                    className="w-10 h-10 flex items-center justify-center rounded border border-[var(--erp-border)] bg-[var(--erp-surface)] hover:bg-red-50 hover:text-red-700 hover:border-red-300 dark:hover:bg-red-950/40 dark:hover:text-red-300 text-[var(--erp-text-muted)] transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                {currentUser && (
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[var(--erp-text)] truncate">
                      {currentUser.displayName}
                    </div>
                    <div className="text-[11px] text-[var(--erp-text-soft)] truncate flex items-center gap-1">
                      {roleLabel && <span>{roleLabel}</span>}
                      {roleLabel && <span aria-hidden="true">·</span>}
                      <span>
                        {authMode === 'cloud'
                          ? 'سحابي'
                          : authMode === 'server'
                          ? 'خادم PostgreSQL'
                          : 'وضع محلي'}
                      </span>
                    </div>
                  </div>
                )}
                {onSignOut && (
                  <button
                    type="button"
                    onClick={onSignOut}
                    title="تسجيل الخروج / تبديل وضع الدخول"
                    className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--erp-border)] bg-[var(--erp-surface)] hover:bg-red-50 hover:text-red-700 hover:border-red-300 dark:hover:bg-red-950/40 dark:hover:text-red-300 text-[var(--erp-text-muted)] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>خروج</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Desktop Sticky Sidebar */}
      <aside
        aria-label="الشريط الجانبي للتنقل"
        className={`no-print hidden lg:block shrink-0 sticky top-0 h-screen z-30 ${
          collapsed ? 'w-[72px]' : 'w-[264px]'
        }`}
      >
        {renderSidebarBody(false)}
      </aside>

      {/* Mobile / Tablet Slide-over Drawer (RTL right-anchored) */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex justify-start" role="dialog" aria-modal="true" aria-label="القائمة الرئيسية">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[280px] max-w-[85vw] h-full shadow-2xl">
            {renderSidebarBody(true)}
          </aside>
        </div>
      )}
    </>
  );
};
