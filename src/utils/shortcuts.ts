import { useEffect, useRef } from 'react';
import { AppTab } from '../types/accounting';

export type ShortcutAction =
  | 'new'
  | 'search'
  | 'post'
  | 'focusGrid'
  | 'browse'
  | 'print'
  | 'save'
  | 'balance'
  | 'undo'
  | 'delete'
  | 'exportCsv'
  | 'first'
  | 'prev'
  | 'next'
  | 'last'
  | 'closeModal'
  | 'quickCustomer'
  | 'quickSupplier'
  | 'switchSubTabNext'
  | 'switchSubTabPrev';

const EVENT_NAME = 'app:shortcut';

export function dispatchShortcutAction(action: ShortcutAction) {
  window.dispatchEvent(new CustomEvent<{ action: ShortcutAction }>(EVENT_NAME, { detail: { action } }));
}

export function useShortcutAction(
  handlers: Partial<Record<ShortcutAction, () => void>>,
  enabled = true
) {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (!enabled) return;
    const onEvent = (e: Event) => {
      const custom = e as CustomEvent<{ action: ShortcutAction }>;
      const fn = handlersRef.current[custom.detail?.action];
      if (fn) {
        fn();
      }
    };
    window.addEventListener(EVENT_NAME, onEvent);
    return () => window.removeEventListener(EVENT_NAME, onEvent);
  }, [enabled]);
}

export type ShortcutGroupCategory = 'navigation' | 'operations' | 'records';

export interface ShortcutDefinition {
  id: string;
  group: ShortcutGroupCategory;
  label: string;
  defaultCombo: string;
  altDefaultCombo?: string;
  customizable: boolean;
  tabTarget?: AppTab;
  actionTarget?: ShortcutAction;
  uiAction?: 'newInvoiceGlobal' | 'toggleDark' | 'toggleHelp' | 'tabBalances';
}

export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  // Navigation
  { id: 'tab:dashboard', group: 'navigation', label: 'لوحة القيادة التنفيذية', defaultCombo: 'Alt+KeyD', customizable: true, tabTarget: 'dashboard' },
  { id: 'tab:invoice', group: 'navigation', label: 'فاتورة المبيعات', defaultCombo: 'Alt+Digit1', customizable: true, tabTarget: 'invoice' },
  { id: 'tab:settlements', group: 'navigation', label: 'تسويات المزارعين', defaultCombo: 'Alt+KeyT', customizable: true, tabTarget: 'settlements' },
  { id: 'tab:customers', group: 'navigation', label: 'العملاء والدلالون', defaultCombo: 'Alt+Digit2', customizable: true, tabTarget: 'directory' },
  { id: 'tab:items', group: 'navigation', label: 'الأصناف', defaultCombo: 'Alt+Digit3', customizable: true, tabTarget: 'items' },
  { id: 'tab:units', group: 'navigation', label: 'الوحدات', defaultCombo: 'Alt+Digit4', customizable: true, tabTarget: 'units' },
  { id: 'tab:currencies', group: 'navigation', label: 'العملات', defaultCombo: 'Alt+Digit5', customizable: true, tabTarget: 'currencies' },
  { id: 'tab:accountGroups', group: 'navigation', label: 'مجموعات الحسابات', defaultCombo: 'Alt+Digit6', customizable: true, tabTarget: 'accountGroups' },
  { id: 'tab:customerGroups', group: 'navigation', label: 'مجموعات العملاء', defaultCombo: 'Alt+Digit7', customizable: true, tabTarget: 'customerGroups' },
  { id: 'tab:supplierGroups', group: 'navigation', label: 'مجموعات الموردين', defaultCombo: 'Alt+Digit8', customizable: true, tabTarget: 'supplierGroups' },
  { id: 'tab:chartAccounts', group: 'navigation', label: 'دليل الحسابات', defaultCombo: 'Alt+Digit9', customizable: true, tabTarget: 'coa' },
  { id: 'tab:balances', group: 'navigation', label: 'كشوفات الحساب', defaultCombo: 'Alt+Digit0', customizable: true, tabTarget: 'ledger' },
  { id: 'tab:customerBalances', group: 'navigation', label: 'أرصدة العملاء', defaultCombo: 'Alt+Shift+KeyC', customizable: true, tabTarget: 'customerBalances' },
  { id: 'tab:supplierBalances', group: 'navigation', label: 'أرصدة الموردين', defaultCombo: 'Alt+Shift+KeyS', customizable: true, tabTarget: 'supplierBalances' },
  { id: 'tab:vouchers', group: 'navigation', label: 'السندات والصندوق', defaultCombo: 'Alt+KeyV', customizable: true, tabTarget: 'vouchers' },
  { id: 'tab:journalEntry', group: 'navigation', label: 'شاشة إدخال القيود', defaultCombo: 'Alt+KeyJ', customizable: true, tabTarget: 'journalEntry' },
  { id: 'tab:journalReport', group: 'navigation', label: 'تقرير القيود', defaultCombo: 'Alt+KeyK', customizable: true, tabTarget: 'journalReport' },
  { id: 'tab:reports', group: 'navigation', label: 'التقارير', defaultCombo: 'Alt+KeyR', customizable: true, tabTarget: 'reports' },
  { id: 'tab:financialStatements', group: 'navigation', label: 'القوائم المالية الختامية', defaultCombo: 'Alt+KeyF', customizable: true, tabTarget: 'financialStatements' },
  { id: 'tab:sync', group: 'navigation', label: 'إدارة المزامنة السحابية', defaultCombo: 'Alt+KeyY', customizable: true, tabTarget: 'syncCenter' },
  { id: 'ui:newInvoiceGlobal', group: 'navigation', label: 'إنشاء فاتورة جديدة من أي شاشة', defaultCombo: 'Alt+KeyN', customizable: true, uiAction: 'newInvoiceGlobal' },

  // Operations
  { id: 'action:new', group: 'operations', label: 'جديد / إضافة سجل أو عنصر في الشاشة الحالية', defaultCombo: 'F2', customizable: true, actionTarget: 'new' },
  { id: 'action:search', group: 'operations', label: 'التركيز على شريط البحث', defaultCombo: 'F3', altDefaultCombo: 'Ctrl+KeyF', customizable: true, actionTarget: 'search' },
  { id: 'action:post', group: 'operations', label: 'ترحيل / إلغاء ترحيل (أو تبديل نوع السند)', defaultCombo: 'F4', customizable: true, actionTarget: 'post' },
  { id: 'action:focusGrid', group: 'operations', label: 'تحرير / الانتقال لسطر الإدخال الجديد في الشبكة', defaultCombo: 'F6', customizable: true, actionTarget: 'focusGrid' },
  { id: 'action:browse', group: 'operations', label: 'تصفح الفواتير / الانتقال برقم السند أو القيد', defaultCombo: 'F7', customizable: true, actionTarget: 'browse' },
  { id: 'action:print', group: 'operations', label: 'طباعة أو فتح معاينة الطباعة', defaultCombo: 'F8', altDefaultCombo: 'Ctrl+KeyP', customizable: true, actionTarget: 'print' },
  { id: 'action:save', group: 'operations', label: 'حفظ المستند أو السند أو النموذج المفتوح', defaultCombo: 'F9', altDefaultCombo: 'Ctrl+KeyS', customizable: true, actionTarget: 'save' },
  { id: 'action:balance', group: 'operations', label: 'موازنة فرق القيد تلقائياً', defaultCombo: 'F10', customizable: true, actionTarget: 'balance' },
  { id: 'action:undo', group: 'operations', label: 'تراجع عن التعديلات غير المحفوظة', defaultCombo: 'Alt+KeyZ', customizable: true, actionTarget: 'undo' },
  { id: 'action:delete', group: 'operations', label: 'حذف السجل الحالي (مع تأكيد)', defaultCombo: 'Shift+Delete', altDefaultCombo: 'Alt+Delete', customizable: true, actionTarget: 'delete' },
  { id: 'action:exportCsv', group: 'operations', label: 'تصدير CSV في شاشات التقارير', defaultCombo: 'Alt+KeyE', customizable: true, actionTarget: 'exportCsv' },
  { id: 'action:closeModal', group: 'operations', label: 'إغلاق النافذة المنبثقة أو القائمة المفتوحة', defaultCombo: 'Escape', customizable: false, actionTarget: 'closeModal' },

  // Records & Quick Actions
  { id: 'action:first', group: 'records', label: 'الانتقال إلى السجل الأول', defaultCombo: 'Alt+Home', customizable: true, actionTarget: 'first' },
  { id: 'action:prev', group: 'records', label: 'السجل السابق', defaultCombo: 'Alt+ArrowRight', customizable: true, actionTarget: 'prev' },
  { id: 'action:next', group: 'records', label: 'السجل التالي', defaultCombo: 'Alt+ArrowLeft', customizable: true, actionTarget: 'next' },
  { id: 'action:last', group: 'records', label: 'الانتقال إلى السجل الأخير', defaultCombo: 'Alt+End', customizable: true, actionTarget: 'last' },
  { id: 'action:switchSubTabNext', group: 'records', label: 'التبويب الفرعي التالي داخل الشاشة', defaultCombo: 'Alt+PageDown', customizable: true, actionTarget: 'switchSubTabNext' },
  { id: 'action:switchSubTabPrev', group: 'records', label: 'التبويب الفرعي السابق داخل الشاشة', defaultCombo: 'Alt+PageUp', customizable: true, actionTarget: 'switchSubTabPrev' },
  { id: 'action:quickCustomer', group: 'records', label: 'إضافة عميل آجل جديد سريع (في الفاتورة)', defaultCombo: 'Alt+KeyC', customizable: true, actionTarget: 'quickCustomer' },
  { id: 'action:quickSupplier', group: 'records', label: 'إضافة مورد جديد سريع (في الفاتورة)', defaultCombo: 'Alt+KeyM', customizable: true, actionTarget: 'quickSupplier' },
  { id: 'ui:toggleDark', group: 'records', label: 'التبديل السريع بين الوضع النهاري والليلي', defaultCombo: 'Alt+Shift+KeyL', customizable: true, uiAction: 'toggleDark' },
  { id: 'ui:toggleHelp', group: 'records', label: 'فتح أو إغلاق دليل الاختصارات', defaultCombo: 'F1', altDefaultCombo: 'Ctrl+Slash', customizable: true, uiAction: 'toggleHelp' },
];

const STANDALONE_MODIFIERS = new Set([
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'ShiftLeft',
  'ShiftRight',
  'MetaLeft',
  'MetaRight',
]);

export function formatKeyboardEventToCombo(e: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'code' | 'key'>): string | null {
  if (!e.code || STANDALONE_MODIFIERS.has(e.code)) return null;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(e.code);
  return parts.join('+');
}

export function normalizeComboString(combo: string): string {
  const tokens = combo
    .split('+')
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return '';
  const mods: string[] = [];
  let keyCode = '';
  for (const t of tokens) {
    const low = t.toLowerCase();
    if (low === 'ctrl' || low === 'control' || low === 'cmd' || low === 'meta') {
      if (!mods.includes('Ctrl')) mods.push('Ctrl');
    } else if (low === 'alt') {
      if (!mods.includes('Alt')) mods.push('Alt');
    } else if (low === 'shift') {
      if (!mods.includes('Shift')) mods.push('Shift');
    } else {
      keyCode = t;
    }
  }
  const orderedMods = ['Ctrl', 'Alt', 'Shift'].filter((m) => mods.includes(m));
  return keyCode ? [...orderedMods, keyCode].join('+') : '';
}

export function formatComboDisplay(combo: string): string {
  const norm = normalizeComboString(combo);
  if (!norm) return '—';
  return norm
    .split('+')
    .map((part) => {
      if (part.startsWith('Key')) return part.slice(3);
      if (part.startsWith('Digit')) return part.slice(5);
      if (part === 'ArrowRight') return '→';
      if (part === 'ArrowLeft') return '←';
      if (part === 'ArrowUp') return '↑';
      if (part === 'ArrowDown') return '↓';
      if (part === 'Delete') return 'Del';
      if (part === 'Escape') return 'Esc';
      if (part === 'PageDown') return 'PgDn';
      if (part === 'PageUp') return 'PgUp';
      if (part === 'Slash') return '/';
      return part;
    })
    .join(' + ');
}

export function resolveShortcutMap(
  overrides?: Record<string, string> | null
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const def of SHORTCUT_DEFINITIONS) {
    const custom = overrides?.[def.id];
    const normalizedCustom = custom ? normalizeComboString(custom) : '';
    map[def.id] = normalizedCustom || def.defaultCombo;
  }
  return map;
}

export function normalizeShortcutOverrides(
  overrides?: Record<string, string> | null
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!overrides) return out;
  const known = new Map(SHORTCUT_DEFINITIONS.map((d) => [d.id, d]));
  for (const [id, raw] of Object.entries(overrides)) {
    const def = known.get(id);
    if (!def || !def.customizable || typeof raw !== 'string') continue;
    const norm = normalizeComboString(raw);
    if (norm && norm !== def.defaultCombo) {
      out[id] = norm;
    }
  }
  return out;
}

export function matchesShortcutCombo(
  eventCombo: string | null,
  def: ShortcutDefinition,
  resolvedMap: Record<string, string>
): boolean {
  if (!eventCombo) return false;
  const primary = resolvedMap[def.id] || def.defaultCombo;
  if (eventCombo === primary) return true;
  // Secondary default alias remains active only if user has not overridden primary
  const isOverridden = primary !== def.defaultCombo;
  if (!isOverridden && def.altDefaultCombo && eventCombo === def.altDefaultCombo) {
    return true;
  }
  return false;
}

export interface ShortcutHelpItem {
  keys: string;
  label: string;
}

export interface ShortcutHelpGroup {
  title: string;
  items: ShortcutHelpItem[];
}

export const SHORTCUT_HELP_GROUPS: ShortcutHelpGroup[] = [
  {
    title: 'التنقل بين النوافذ والشاشات',
    items: SHORTCUT_DEFINITIONS.filter((d) => d.group === 'navigation').map((d) => ({
      keys: formatComboDisplay(d.defaultCombo),
      label: d.label,
    })),
  },
  {
    title: 'العمليات والأزرار الرئيسية',
    items: SHORTCUT_DEFINITIONS.filter((d) => d.group === 'operations').map((d) => ({
      keys: d.altDefaultCombo
        ? `${formatComboDisplay(d.defaultCombo)} / ${formatComboDisplay(d.altDefaultCombo)}`
        : formatComboDisplay(d.defaultCombo),
      label: d.label,
    })),
  },
  {
    title: 'التنقل في السجلات والشبكة والإضافة السريعة',
    items: [
      ...SHORTCUT_DEFINITIONS.filter((d) => d.group === 'records').map((d) => ({
        keys: d.altDefaultCombo
          ? `${formatComboDisplay(d.defaultCombo)} / ${formatComboDisplay(d.altDefaultCombo)}`
          : formatComboDisplay(d.defaultCombo),
        label: d.label,
      })),
      { keys: 'Enter', label: 'الانتقال بين عناصر التحكم والسطور (حسب إعداد التنقل)' },
    ],
  },
];
