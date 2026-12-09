import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  Building2,
  Check,
  CheckCircle2,
  DatabaseBackup,
  Download,
  Eye,
  History,
  KeyRound,
  Lock,
  Monitor,
  Moon,
  Palette,
  Plus,
  RotateCcw,
  Settings,
  Shield,
  Sun,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import {
  AccountingPeriod,
  AuditLogRecord,
  BackupSnapshot,
  Branch,
  ChartAccount,
  Company,
  ErpUserProfile,
  FiscalYear,
  MarketingCenter,
  PermissionKey,
  RecordVersionSnapshot,
  RecycleBinItem,
  RoleCode,
  RoleDefinition,
  SystemSettings,
} from '../types/accounting';
import { ALL_PERMISSIONS } from '../core/rbac';
import { formatDateSlash, formatNum } from '../utils/format';
import {
  ColorMode,
  DEFAULT_THEME_PREFS,
  ERP_THEMES,
  resolveEffectiveDarkMode,
  ThemePreferences,
} from '../utils/themes';
import { AutocompleteSelect } from './ui/AutocompleteSelect';

// 1. Organization, Branches, Marketing Centers & Fiscal Periods
interface OrgManagementScreenProps {
  companies: Company[];
  branches: Branch[];
  centers: MarketingCenter[];
  fiscalYears: FiscalYear[];
  periods: AccountingPeriod[];
  activeCompanyId: string;
  activeBranchId: string;
  onSelectCompany: (id: string) => void;
  onSelectBranch: (id: string) => void;
  onAddBranch: (branch: Omit<Branch, 'id'>) => void;
  onAddCenter: (center: Omit<MarketingCenter, 'id'>) => void;
  onTogglePeriodStatus: (periodId: string, nextStatus: AccountingPeriod['status']) => void;
  onToggleCompanyOperatingMode: (companyId: string, mode: Company['operatingMode']) => void;
}

export const OrgManagementScreen: React.FC<OrgManagementScreenProps> = ({
  companies,
  branches,
  centers,
  fiscalYears,
  periods,
  activeCompanyId,
  activeBranchId,
  onSelectCompany,
  onSelectBranch,
  onAddBranch,
  onAddCenter,
  onTogglePeriodStatus,
  onToggleCompanyOperatingMode,
}) => {
  const [branchName, setBranchName] = useState('');
  const [branchCity, setBranchCity] = useState('');
  const [centerName, setCenterName] = useState('');
  const [centerComm, setCenterComm] = useState('5');

  const activeCompany = companies.find((c) => c.id === activeCompanyId) ?? companies[0];

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-[var(--erp-brand-text)] flex items-center gap-2">
            <Building2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span>الهيكل التنظيمي: الشركات والفروع ومراكز التسويق والفترات المحاسبية</span>
          </h1>
          <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
            إدارة نطاقات العمل، أسلوب التشغيل (أمانات مزارعين / مختلط)، وإغلاق أو فتح الفترات المحاسبية الشهرية
          </p>
        </div>

        {activeCompany && (
          <div className="flex items-center gap-2 text-xs bg-[var(--erp-surface-2)] border border-[var(--erp-border)] px-3 py-2">
            <span className="font-semibold text-[var(--erp-text-muted)]">أسلوب تشغيل الشركة:</span>
            <button
              type="button"
              onClick={() => onToggleCompanyOperatingMode(activeCompany.id, 'consignment_only')}
              className={`px-3 py-1 font-semibold cursor-pointer ${
                activeCompany.operatingMode === 'consignment_only'
                  ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                  : 'bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] text-[var(--erp-text)]'
              }`}
            >
              وكالة أمانات مزارعين فقط
            </button>
            <button
              type="button"
              onClick={() => onToggleCompanyOperatingMode(activeCompany.id, 'hybrid_inventory')}
              className={`px-3 py-1 font-semibold cursor-pointer ${
                activeCompany.operatingMode === 'hybrid_inventory'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] text-[var(--erp-text)]'
              }`}
            >
              أمانات + مخزون مملوك (هجين)
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Companies & Branches */}
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)]">
          <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2.5 text-xs font-bold">
            الشركات والفروع النشطة
          </div>
          <div className="p-3 space-y-3 text-xs">
            <div className="space-y-2">
              {companies.map((c) => (
                <div
                  key={c.id}
                  onClick={() => onSelectCompany(c.id)}
                  className={`p-3 border cursor-pointer flex items-center justify-between ${
                    c.id === activeCompanyId
                      ? 'border-[var(--erp-brand-border)] bg-[var(--erp-brand-soft)]'
                      : 'border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]'
                  }`}
                >
                  <div>
                    <div className="font-bold text-[var(--erp-brand-text)]">{c.name}</div>
                    <div className="text-[var(--erp-text-soft)] text-[11px] font-num">
                      كود: {c.code} · العملة: {c.baseCurrencyCode} · {c.address}
                    </div>
                  </div>
                  {c.id === activeCompanyId && (
                    <span className="px-2 py-0.5 bg-emerald-600 text-white font-semibold">الشركة النشطة</span>
                  )}
                </div>
              ))}
            </div>

            <div className="border-t border-[var(--erp-border)] pt-3">
              <div className="font-bold text-[var(--erp-text-muted)] mb-2">الفروع ({branches.length})</div>
              <div className="flex flex-wrap gap-2 mb-3">
                <input
                  type="text"
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                  placeholder="اسم الفرع الجديد..."
                  className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 flex-1"
                />
                <input
                  type="text"
                  value={branchCity}
                  onChange={(e) => setBranchCity(e.target.value)}
                  placeholder="المدينة..."
                  className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 w-28"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!branchName.trim()) return;
                    onAddBranch({
                      companyId: activeCompanyId,
                      code: `BR-${String(branches.length + 1).padStart(2, '0')}`,
                      name: branchName.trim(),
                      city: branchCity.trim() || 'صنعاء',
                      phone: '',
                      isActive: true,
                    });
                    setBranchName('');
                    setBranchCity('');
                  }}
                  className="bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-3 py-1.5 font-semibold cursor-pointer flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة فرع</span>
                </button>
              </div>
              <table className="w-full border-collapse">
                <thead className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)]">
                  <tr>
                    <th className="px-2 py-1.5 text-right">الكود</th>
                    <th className="px-2 py-1.5 text-right">الفرع</th>
                    <th className="px-2 py-1.5 text-right">المدينة</th>
                    <th className="px-2 py-1.5 text-center">تفعيل</th>
                  </tr>
                </thead>
                <tbody>
                  {branches.map((br) => (
                    <tr key={br.id} className="border-b border-[var(--erp-border)]">
                      <td className="px-2 py-1.5 font-num font-bold text-[var(--erp-brand-text)]">{br.code}</td>
                      <td className="px-2 py-1.5 font-medium">{br.name}</td>
                      <td className="px-2 py-1.5 text-[var(--erp-text-muted)]">{br.city}</td>
                      <td className="px-2 py-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => onSelectBranch(br.id)}
                          className={`px-2 py-0.5 cursor-pointer ${
                            br.id === activeBranchId
                              ? 'bg-emerald-600 text-white'
                              : 'bg-[var(--erp-surface-3)] text-[var(--erp-text)] hover:bg-[var(--erp-brand-soft)]'
                          }`}
                        >
                          {br.id === activeBranchId ? 'نشط' : 'تبديل'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Marketing Centers */}
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)]">
          <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2.5 text-xs font-bold">
            مراكز التسويق ونقاط البيع
          </div>
          <div className="p-3 space-y-3 text-xs">
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={centerName}
                onChange={(e) => setCenterName(e.target.value)}
                placeholder="اسم مركز التسويق..."
                className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 flex-1"
              />
              <input
                type="number"
                value={centerComm}
                onChange={(e) => setCenterComm(e.target.value)}
                placeholder="عمولة%"
                className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-2.5 py-1.5 w-20 font-num text-center"
              />
              <button
                type="button"
                onClick={() => {
                  if (!centerName.trim()) return;
                  onAddCenter({
                    companyId: activeCompanyId,
                    branchId: activeBranchId,
                    code: `CTR-${String(centers.length + 1).padStart(2, '0')}`,
                    name: centerName.trim(),
                    commissionRateDefault: Number(centerComm) || 5,
                    isActive: true,
                  });
                  setCenterName('');
                }}
                className="bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-3 py-1.5 font-semibold cursor-pointer flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة مركز</span>
              </button>
            </div>
            <table className="w-full border-collapse">
              <thead className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)]">
                <tr>
                  <th className="px-2 py-1.5 text-right">الكود</th>
                  <th className="px-2 py-1.5 text-right">المركز</th>
                  <th className="px-2 py-1.5 text-center">العمولة الافتراضية</th>
                </tr>
              </thead>
              <tbody>
                {centers.map((ctr) => (
                  <tr key={ctr.id} className="border-b border-[var(--erp-border)]">
                    <td className="px-2 py-1.5 font-num font-bold text-[var(--erp-brand-text)]">{ctr.code}</td>
                    <td className="px-2 py-1.5 font-medium">{ctr.name}</td>
                    <td className="px-2 py-1.5 text-center font-num font-bold text-emerald-700 dark:text-emerald-400">
                      {ctr.commissionRateDefault}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Fiscal Years & Accounting Periods */}
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)]">
        <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2.5 text-xs font-bold flex items-center justify-between">
          <span>الفترات المحاسبية ({fiscalYears[0]?.name ?? 'FY-2026'})</span>
          <span className="text-emerald-300 text-[11px]">
            يُمنع ترحيل أي فاتورة أو سند أو قيد في فترة مقفلة أو مغلقة
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)]">
              <tr>
                <th className="px-3 py-2 text-right">رمز الفترة</th>
                <th className="px-3 py-2 text-right">الفترة</th>
                <th className="px-3 py-2 text-center">من</th>
                <th className="px-3 py-2 text-center">إلى</th>
                <th className="px-3 py-2 text-center">الحالة</th>
                <th className="px-3 py-2 text-center">إجراء الإقفال / الفتح</th>
              </tr>
            </thead>
            <tbody>
              {periods.map((p) => (
                <tr key={p.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                  <td className="px-3 py-2 font-num font-bold text-[var(--erp-brand-text)]">{p.code}</td>
                  <td className="px-3 py-2 font-semibold">{p.name}</td>
                  <td className="px-3 py-2 text-center font-num">{formatDateSlash(p.startDate)}</td>
                  <td className="px-3 py-2 text-center font-num">{formatDateSlash(p.endDate)}</td>
                  <td className="px-3 py-2 text-center">
                    <span
                      className={`px-2 py-0.5 font-semibold border ${
                        p.status === 'open'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          : p.status === 'locked'
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                          : 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800'
                      }`}
                    >
                      {p.status === 'open' ? 'مفتوحة' : p.status === 'locked' ? 'مقفلة مؤقتاً' : 'مغلقة'}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-center">
                    <div className="flex items-center justify-center gap-1.5">
                      {p.status !== 'open' && (
                        <button
                          type="button"
                          onClick={() => onTogglePeriodStatus(p.id, 'open')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 text-white cursor-pointer"
                        >
                          <Unlock className="w-3 h-3" />
                          <span>فتح</span>
                        </button>
                      )}
                      {p.status === 'open' && (
                        <>
                          <button
                            type="button"
                            onClick={() => onTogglePeriodStatus(p.id, 'locked')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-600 text-white cursor-pointer"
                          >
                            <Lock className="w-3 h-3" />
                            <span>قفل مؤقت</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onTogglePeriodStatus(p.id, 'closed')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-600 text-white cursor-pointer"
                          >
                            <Lock className="w-3 h-3" />
                            <span>إغلاق نهائي</span>
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// 2. Users, Roles & RBAC Matrix
interface UsersRolesScreenProps {
  users: ErpUserProfile[];
  currentUser: ErpUserProfile;
  roles: RoleDefinition[];
  companies: Company[];
  branches: Branch[];
  onSwitchActiveLocalUser?: (uid: string) => void;
  onUpdateUserRole: (uid: string, roleCode: RoleCode) => void;
  onToggleUserActive: (uid: string) => void;
  onToggleRolePermission: (roleCode: RoleCode, permission: PermissionKey) => void;
  onAddLocalUser: (user: Omit<ErpUserProfile, 'uid'> & { username?: string; password?: string }) => void;
  onResetUserPassword?: (uid: string, newPassword: string) => Promise<{ ok: boolean; message?: string }>;
}

export const UsersRolesScreen: React.FC<UsersRolesScreenProps> = ({
  users,
  currentUser,
  roles,
  branches,
  onSwitchActiveLocalUser,
  onUpdateUserRole,
  onToggleUserActive,
  onToggleRolePermission,
  onAddLocalUser,
  onResetUserPassword,
}) => {
  const [selectedRole, setSelectedRole] = useState<RoleCode>('agency_manager');
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<RoleCode>('cashier');
  const [resetTarget, setResetTarget] = useState<ErpUserProfile | null>(null);
  const [resetPassValue, setResetPassValue] = useState('');
  const [resetPassConfirm, setResetPassConfirm] = useState('');
  const [resetFeedback, setResetFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [resetBusy, setResetBusy] = useState(false);

  const activeRoleObj = roles.find((r) => r.code === selectedRole) ?? roles[0];

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-[var(--erp-brand-text)] flex items-center gap-2">
            <Shield className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span>إدارة المستخدمين والأدوار ومصفوفة الصلاحيات (RBAC)</span>
          </h1>
          <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
            تحديد الصلاحيات الدقيقة لكل دور وظيفي مع تطبيق سياسة فصل المهام (Maker-Checker) وعزل النطاق
          </p>
        </div>
        <div className="text-xs bg-[var(--erp-surface-2)] border border-[var(--erp-border)] px-3 py-2">
          <span>المستخدم الحالي: </span>
          <strong className="text-[var(--erp-brand-text)]">{currentUser.displayName}</strong>
          <span className="text-[var(--erp-text-soft)]"> · </span>
          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
            {roles.find((r) => r.code === currentUser.roleCode)?.nameAr}
          </span>
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)]">
        <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2.5 text-xs font-bold flex flex-wrap items-center justify-between gap-2">
          <span>قائمة المستخدمين ({users.length})</span>
          <div className="flex flex-wrap items-center gap-2 text-[var(--erp-text)]">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="الاسم الكامل..."
              className="bg-[var(--erp-input-bg)] border border-[var(--erp-border)] text-[var(--erp-text)] px-2.5 py-1 text-xs w-32"
            />
            <input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="البريد الإلكتروني..."
              className="bg-[var(--erp-input-bg)] border border-[var(--erp-border)] text-[var(--erp-text)] px-2.5 py-1 text-xs w-40"
            />
            <input
              type="text"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="اسم المستخدم..."
              className="bg-[var(--erp-input-bg)] border border-[var(--erp-border)] text-[var(--erp-text)] px-2.5 py-1 text-xs w-28 font-num"
            />
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="كلمة المرور..."
              className="bg-[var(--erp-input-bg)] border border-[var(--erp-border)] text-[var(--erp-text)] px-2.5 py-1 text-xs w-28"
            />
            <div className="w-40">
              <AutocompleteSelect
                size="xs"
                value={newRole}
                onChange={(v) => setNewRole(v as RoleCode)}
                options={roles.map((r) => ({ value: r.code, label: r.nameAr, keywords: r.code }))}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                if (!newName.trim() || !newEmail.trim()) return;
                onAddLocalUser({
                  code: `USR-${String(users.length + 1).padStart(3, '0')}`,
                  displayName: newName.trim(),
                  email: newEmail.trim(),
                  phone: '',
                  roleCode: newRole,
                  companyId: currentUser.companyId,
                  branchId: branches[0]?.id ?? 'br-main',
                  centerId: 'ctr-1',
                  isActive: true,
                  username: newUsername.trim() || undefined,
                  password: newPassword.trim() || undefined,
                });
                setNewName('');
                setNewEmail('');
                setNewUsername('');
                setNewPassword('');
              }}
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1 font-semibold cursor-pointer"
            >
              + إضافة مستخدم
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[var(--erp-table-head)] text-[var(--erp-table-head-text)]">
              <tr>
                <th className="px-3 py-2 text-right">الكود</th>
                <th className="px-3 py-2 text-right">الاسم</th>
                <th className="px-3 py-2 text-right">البريد الإلكتروني</th>
                <th className="px-3 py-2 text-center">الدور الوظيفي</th>
                <th className="px-3 py-2 text-center">الحالة</th>
                <th className="px-3 py-2 text-center">إجراءات الأمان</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.uid} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                  <td className="px-3 py-2 font-num font-bold text-[var(--erp-brand-text)]">{u.code}</td>
                  <td className="px-3 py-2 font-semibold">{u.displayName}</td>
                  <td className="px-3 py-2 font-num text-[var(--erp-text-muted)]">{u.email}</td>
                  <td className="px-3 py-2 text-center">
                    <div className="w-40 mx-auto">
                      <AutocompleteSelect
                        size="xs"
                        value={u.roleCode}
                        disabled={u.uid === currentUser.uid && currentUser.roleCode === 'super_admin'}
                        onChange={(v) => onUpdateUserRole(u.uid, v as RoleCode)}
                        options={roles.map((r) => ({ value: r.code, label: r.nameAr, keywords: r.code }))}
                      />
                    </div>
                  </td>
                  <td className="px-3 py-2 text-center">
                    <button
                      type="button"
                      disabled={u.uid === currentUser.uid}
                      onClick={() => onToggleUserActive(u.uid)}
                      className={`px-2 py-0.5 font-semibold cursor-pointer ${
                        u.isActive
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                          : 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                      }`}
                    >
                      {u.isActive ? 'نشط' : 'موقوف'}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-center">
                    <div className="flex items-center justify-center gap-1.5">
                      {onResetUserPassword && (
                        <button
                          type="button"
                          onClick={() => {
                            setResetTarget(u);
                            setResetPassValue('');
                            setResetPassConfirm('');
                            setResetFeedback(null);
                          }}
                          title="إعادة تعيين كلمة المرور للمستخدم وإنهاء جلساته النشطة"
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer"
                        >
                          <KeyRound className="w-3 h-3" />
                          <span>كلمة المرور</span>
                        </button>
                      )}
                      {onSwitchActiveLocalUser && (
                        <button
                          type="button"
                          disabled={u.uid === currentUser.uid || !u.isActive}
                          onClick={() => onSwitchActiveLocalUser(u.uid)}
                          className="px-2.5 py-1 bg-[var(--erp-surface-3)] hover:bg-[var(--erp-brand)] hover:text-[var(--erp-brand-fg)] disabled:opacity-40 cursor-pointer"
                        >
                          {u.uid === currentUser.uid ? 'الجلسة الحالية' : 'تبديل للمستخدم'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {resetFeedback && !resetTarget && (
        <div
          className={`px-4 py-2.5 text-xs font-semibold border ${
            resetFeedback.kind === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800 text-red-900 dark:text-red-200'
          }`}
        >
          {resetFeedback.text}
        </div>
      )}

      {resetTarget && onResetUserPassword && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          dir="rtl"
          onClick={() => !resetBusy && setResetTarget(null)}
        >
          <div
            className="bg-[var(--erp-surface)] text-[var(--erp-text)] border border-[var(--erp-border-strong)] w-full max-w-md shadow-2xl p-5 space-y-3 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 font-bold text-sm text-[var(--erp-heading-text)]">
              <KeyRound className="w-4 h-4 text-amber-600" />
              <span>إعادة تعيين كلمة المرور — {resetTarget.displayName}</span>
            </div>
            <p className="text-[var(--erp-text-soft)]">
              سيتم تشفير كلمة المرور الجديدة وإبطال جميع جلسات الدخول النشطة لهذا المستخدم فوراً.
            </p>
            <div>
              <label className="block font-bold mb-1">كلمة المرور الجديدة (8 أحرف على الأقل)</label>
              <input
                type="password"
                minLength={8}
                value={resetPassValue}
                onChange={(e) => setResetPassValue(e.target.value)}
                placeholder="أدخل كلمة المرور الجديدة..."
                className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">تأكيد كلمة المرور الجديدة</label>
              <input
                type="password"
                minLength={8}
                value={resetPassConfirm}
                onChange={(e) => setResetPassConfirm(e.target.value)}
                placeholder="أعد إدخال كلمة المرور..."
                className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-3 py-2"
              />
            </div>
            {resetFeedback && (
              <div className="text-red-600 dark:text-red-400 font-semibold">{resetFeedback.text}</div>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--erp-border)]">
              <button
                type="button"
                disabled={resetBusy}
                onClick={() => setResetTarget(null)}
                className="px-4 py-1.5 border border-[var(--erp-border-strong)] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={resetBusy}
                onClick={async () => {
                  if (resetPassValue.trim().length < 8) {
                    setResetFeedback({ kind: 'err', text: 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.' });
                    return;
                  }
                  if (resetPassValue !== resetPassConfirm) {
                    setResetFeedback({ kind: 'err', text: 'كلمتا المرور غير متطابقتين.' });
                    return;
                  }
                  setResetBusy(true);
                  try {
                    const res = await onResetUserPassword(resetTarget.uid, resetPassValue);
                    if (res.ok) {
                      setResetFeedback({
                        kind: 'ok',
                        text: res.message || `تمت إعادة تعيين كلمة مرور "${resetTarget.displayName}" بنجاح.`,
                      });
                      setResetTarget(null);
                    } else {
                      setResetFeedback({ kind: 'err', text: res.message || 'تعذر إعادة تعيين كلمة المرور.' });
                    }
                  } finally {
                    setResetBusy(false);
                  }
                }}
                className="px-4 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer"
              >
                {resetBusy ? 'جاري التحديث...' : 'حفظ وتعيين كلمة المرور'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Role Permission Matrix */}
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)]">
        <div className="bg-[var(--erp-table-head)] border-b border-[var(--erp-border-strong)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-[var(--erp-brand-text)]">مصفوفة الصلاحيات التفصيلية للدور:</span>
          <div className="flex flex-wrap gap-1">
            {roles.map((r) => (
              <button
                key={r.code}
                type="button"
                onClick={() => setSelectedRole(r.code)}
                className={`px-3 py-1.5 font-semibold cursor-pointer ${
                  selectedRole === r.code
                    ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                    : 'bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] text-[var(--erp-text)]'
                }`}
              >
                {r.nameAr}
              </button>
            ))}
          </div>
        </div>

        <div className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {ALL_PERMISSIONS.map((perm) => {
            const checked = activeRoleObj.permissions.includes(perm.key);
            const isLockedAdmin = selectedRole === 'super_admin';
            return (
              <label
                key={perm.key}
                className={`flex items-start gap-2.5 p-2.5 border cursor-pointer ${
                  checked
                    ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/30'
                    : 'border-[var(--erp-border)] bg-[var(--erp-surface)]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={isLockedAdmin}
                  onChange={() => onToggleRolePermission(selectedRole, perm.key)}
                  className="mt-0.5 accent-[var(--erp-brand)]"
                />
                <div>
                  <div className="font-semibold text-[var(--erp-text)]">{perm.label}</div>
                  <div className="text-[11px] text-[var(--erp-text-soft)] font-num">{perm.group} · {perm.key}</div>
                </div>
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
};

// 3. Audit Log & Record Version History
interface AuditAndVersionsScreenProps {
  auditLogs: AuditLogRecord[];
  versions: RecordVersionSnapshot[];
}

export const AuditAndVersionsScreen: React.FC<AuditAndVersionsScreenProps> = ({
  auditLogs,
  versions,
}) => {
  const [tab, setTab] = useState<'audit' | 'versions'>('audit');
  const [search, setSearch] = useState('');

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return auditLogs.filter(
      (a) =>
        !q ||
        a.actorName.toLowerCase().includes(q) ||
        a.action.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        a.entityType.toLowerCase().includes(q)
    );
  }, [auditLogs, search]);

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-[var(--erp-brand-text)] flex items-center gap-2">
            <History className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span>سجل المراجعة غير القابل للتعديل (Audit Log) وتاريخ النسخ</span>
          </h1>
          <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
            توثيق زمني لكل عملية إنشاء، تعديل، اعتماد، ترحيل، عكس قيد، حذف منطقي، أو استعادة نسخة
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="تصفية بالمستخدم أو الإجراء أو المستند..."
            className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-1.5 w-64"
          />
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`px-3 py-1.5 font-semibold cursor-pointer ${
              tab === 'audit'
                ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                : 'border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] text-[var(--erp-text)]'
            }`}
          >
            سجل المراجعة ({auditLogs.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('versions')}
            className={`px-3 py-1.5 font-semibold cursor-pointer ${
              tab === 'versions'
                ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]'
                : 'border border-[var(--erp-border-strong)] bg-[var(--erp-surface)] text-[var(--erp-text)]'
            }`}
          >
            لقطات النسخ ({versions.length})
          </button>
        </div>
      </div>

      {tab === 'audit' ? (
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
              <tr>
                <th className="px-3 py-2 text-right">التاريخ والوقت</th>
                <th className="px-3 py-2 text-right">المنفذ</th>
                <th className="px-3 py-2 text-center">الدور</th>
                <th className="px-3 py-2 text-center">الإجراء</th>
                <th className="px-3 py-2 text-center">الكيان</th>
                <th className="px-3 py-2 text-right">التفاصيل والملخص</th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.map((log) => (
                <tr key={log.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                  <td className="px-3 py-2 font-num text-[var(--erp-text-muted)] whitespace-nowrap">
                    {log.createdAt.replace('T', ' ').slice(0, 19)}
                  </td>
                  <td className="px-3 py-2 font-semibold text-[var(--erp-brand-text)]">{log.actorName}</td>
                  <td className="px-3 py-2 text-center font-num text-[var(--erp-text-soft)]">{log.actorRole}</td>
                  <td className="px-3 py-2 text-center font-num font-bold text-emerald-700 dark:text-emerald-400">{log.action}</td>
                  <td className="px-3 py-2 text-center font-num">{log.entityType}</td>
                  <td className="px-3 py-2 text-[var(--erp-text)]">{log.summary}</td>
                </tr>
              ))}
              {filteredLogs.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[var(--erp-text-soft)]">
                    لا توجد سجلات مراجعة مطابقة بعد
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
              <tr>
                <th className="px-3 py-2 text-right">الوقت</th>
                <th className="px-3 py-2 text-center">الكيان</th>
                <th className="px-3 py-2 text-center">الإصدار</th>
                <th className="px-3 py-2 text-right">المنفذ</th>
                <th className="px-3 py-2 text-right">الملخص</th>
              </tr>
            </thead>
            <tbody>
              {versions.map((v) => (
                <tr key={v.id} className="border-b border-[var(--erp-border)]">
                  <td className="px-3 py-2 font-num text-[var(--erp-text-soft)]">{v.createdAt.replace('T', ' ').slice(0, 19)}</td>
                  <td className="px-3 py-2 text-center font-num">{v.entityType} ({v.entityId})</td>
                  <td className="px-3 py-2 text-center font-num font-bold">v{v.version}</td>
                  <td className="px-3 py-2">{v.createdBy}</td>
                  <td className="px-3 py-2">{v.summary}</td>
                </tr>
              ))}
              {versions.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[var(--erp-text-soft)]">لا توجد لقطات تاريخية محفوظة بعد</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

// 4. Recycle Bin Screen (Soft Delete + Restore + Guarded Hard Delete)
interface RecycleBinScreenProps {
  items: RecycleBinItem[];
  canHardDelete: boolean;
  onRestoreItem: (recycleId: string) => void;
  onHardDeleteItem: (recycleId: string) => { ok: boolean; message?: string };
}

export const RecycleBinScreen: React.FC<RecycleBinScreenProps> = ({
  items,
  canHardDelete,
  onRestoreItem,
  onHardDeleteItem,
}) => {
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-[var(--erp-brand-text)] flex items-center gap-2">
            <ArchiveRestore className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            <span>سلة المحذوفات المركزية (Soft Delete & Recovery)</span>
          </h1>
          <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
            تُحفظ هنا السجلات المحذوفة منطقياً مع إمكانية الاستعادة الفورية. السجلات المالية المرحلة محمية من الحذف النهائي الدائم.
          </p>
        </div>
        <span className="text-xs font-num font-bold bg-[var(--erp-surface-2)] border border-[var(--erp-border-strong)] px-3 py-1.5">
          العناصر المحذوفة: {items.length}
        </span>
      </div>

      {notice && (
        <div className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] px-4 py-2 text-xs font-semibold flex justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">×</button>
        </div>
      )}

      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
            <tr>
              <th className="px-3 py-2 text-right">تاريخ الحذف</th>
              <th className="px-3 py-2 text-center">النوع</th>
              <th className="px-3 py-2 text-right">البيان / المعرف</th>
              <th className="px-3 py-2 text-right">بواسطة</th>
              <th className="px-3 py-2 text-right">السبب</th>
              <th className="px-3 py-2 text-center">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} className="border-b border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]">
                <td className="px-3 py-2 font-num text-[var(--erp-text-soft)]">{item.deletedAt.replace('T', ' ').slice(0, 16)}</td>
                <td className="px-3 py-2 text-center font-semibold">{item.entityType}</td>
                <td className="px-3 py-2 font-bold text-[var(--erp-brand-text)]">{item.displayName}</td>
                <td className="px-3 py-2">{item.deletedBy}</td>
                <td className="px-3 py-2 text-[var(--erp-text-muted)]">{item.reason}</td>
                <td className="px-3 py-2 text-center">
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onRestoreItem(item.id);
                        setNotice(`تمت استعادة "${item.displayName}" بنجاح.`);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 text-white cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>استعادة</span>
                    </button>
                    {canHardDelete && (
                      <button
                        type="button"
                        onClick={() => {
                          const res = onHardDeleteItem(item.id);
                          setNotice(res.message ?? (res.ok ? 'تم الحذف النهائي.' : 'تعذر الحذف'));
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-600 text-white cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>حذف نهائي</span>
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={6} className="py-10 text-center text-[var(--erp-text-soft)]">
                  سلة المحذوفات فارغة حالياً
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// 5. Backups & Restore Screen
interface BackupsScreenProps {
  backups: BackupSnapshot[];
  autoBackupEnabled?: boolean;
  autoBackupIntervalHours?: number;
  autoBackupTime?: string;
  autoBackupRetentionCount?: number;
  lastAutoBackupAt?: string | null;
  onCreateAndDownloadBackup: (passphrase?: string) => Promise<BackupSnapshot>;
  onRunScheduledBackup?: () => Promise<{ ok: boolean; ran?: boolean; message?: string }>;
  onDownloadBackupSnapshot?: (snapshotId: string) => Promise<void>;
  onVerifyAndRestoreJson: (
    rawJson: string,
    passphrase?: string
  ) => Promise<{
    ok: boolean;
    message: string;
    safetyBackupId?: string;
    verification?: {
      trialBalanceBalanced: boolean;
      totalDebit?: number;
      totalCredit?: number;
    };
  }>;
}

export const BackupsScreen: React.FC<BackupsScreenProps> = ({
  backups,
  autoBackupEnabled = false,
  autoBackupIntervalHours = 24,
  autoBackupTime = '02:00',
  autoBackupRetentionCount = 7,
  lastAutoBackupAt = null,
  onCreateAndDownloadBackup,
  onRunScheduledBackup,
  onDownloadBackupSnapshot,
  onVerifyAndRestoreJson,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [pendingJson, setPendingJson] = useState<string | null>(null);
  const [pendingSummary, setPendingSummary] = useState<string | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [restoreVerification, setRestoreVerification] = useState<{
    safetyBackupId?: string;
    trialBalanceBalanced?: boolean;
    totalDebit?: number;
    totalCredit?: number;
  } | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const txt = String(reader.result || '');
      try {
        const parsed = JSON.parse(txt) as { counts?: Record<string, number>; checksum?: string };
        setPendingJson(txt);
        setPendingSummary(
          `ملف: ${file.name} (${Math.round(file.size / 1024)} KB) — يحتوي على ${parsed.counts?.invoices ?? '?'} فاتورة و ${parsed.counts?.journalEntries ?? '?'} قيد محاسبي.`
        );
      } catch {
        setStatus({ kind: 'err', text: 'الملف المحدد ليس بصيغة JSON صالحة.' });
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="max-w-[1600px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-[var(--erp-brand-text)] flex items-center gap-2">
            <DatabaseBackup className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span>مركز النسخ الاحتياطي والاستعادة والتحقق من السلامة (Backup & Restore)</span>
          </h1>
          <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
            تصدير نسخة احتياطية كاملة مباشرة من PostgreSQL مشفرة AES-256-GCM ببصمة SHA-256، مع النسخ الآلي المجدول وأخذ نسخة أمان قبل الاستعادة
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder="عبارة تشفير مخصصة (اختياري)..."
            className="border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 w-48"
          />
          <button
            type="button"
            onClick={async () => {
              const snap = await onCreateAndDownloadBackup(passphrase.trim() || undefined);
              setStatus({ kind: 'ok', text: `تم إنشاء وتنزيل النسخة الاحتياطية ${snap.name} ببصمة SHA-256.` });
            }}
            className="flex items-center gap-1.5 bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-4 py-2 font-semibold cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>إنشاء وتنزيل نسخة احتياطية الآن</span>
          </button>
          {onRunScheduledBackup && (
            <button
              type="button"
              onClick={async () => {
                const res = await onRunScheduledBackup();
                setStatus({
                  kind: res.ok ? 'ok' : 'err',
                  text: res.message || (res.ok ? 'تم تنفيذ النسخة الآلية المجدولة بنجاح.' : 'تعذر تنفيذ النسخ الآلي.'),
                });
              }}
              className="flex items-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 font-semibold cursor-pointer"
            >
              <DatabaseBackup className="w-4 h-4" />
              <span>تشغيل النسخ الآلي الآن</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 font-semibold cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>استيراد واستعادة من ملف</span>
          </button>
          <input ref={fileRef} type="file" accept=".json,application/json" onChange={handleFileChange} className="hidden" />
        </div>
      </div>

      {/* #25 Automated Scheduled Backup Summary */}
      <div className="bg-[var(--erp-surface-2)] border border-[var(--erp-border-strong)] px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <span>
            حالة النسخ الآلي المجدول:{' '}
            <strong className={autoBackupEnabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-[var(--erp-text-muted)]'}>
              {autoBackupEnabled ? 'مُفعّل تلقائياً' : 'متوقف'}
            </strong>
          </span>
          <span className="font-num text-[var(--erp-text-muted)]">
            التكرار: كل <strong>{autoBackupIntervalHours}</strong> ساعة · وقت البدء: <strong>{autoBackupTime}</strong>
          </span>
          <span className="font-num text-[var(--erp-text-muted)]">
            الاحتفاظ التلقائي: آخر <strong>{autoBackupRetentionCount}</strong> نسخ آلية
          </span>
        </div>
        <span className="font-num text-[var(--erp-text-soft)]">
          آخر نسخة آلية: <strong>{lastAutoBackupAt ? lastAutoBackupAt.replace('T', ' ').slice(0, 19) : 'لم تُنفذ بعد'}</strong>
        </span>
      </div>

      {status && (
        <div
          className={`px-4 py-2.5 text-xs font-semibold border ${
            status.kind === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800 text-red-900 dark:text-red-200'
          }`}
        >
          {status.text}
        </div>
      )}

      {restoreVerification && (
        <div className="bg-[var(--erp-surface-2)] border border-[var(--erp-border-strong)] px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="font-bold text-[var(--erp-brand-text)]">نتيجة التحقق المحاسبي بعد الاستعادة: </span>
            <span className={restoreVerification.trialBalanceBalanced ? 'text-emerald-700 dark:text-emerald-400 font-bold' : 'text-red-600 font-bold'}>
              {restoreVerification.trialBalanceBalanced ? 'ميزان المراجعة متوازن ✓' : 'يوجد فرق في ميزان المراجعة!'}
            </span>
            {typeof restoreVerification.totalDebit === 'number' && (
              <span className="font-num text-[var(--erp-text-muted)] mr-3">
                (المدين: {formatNum(restoreVerification.totalDebit)} | الدائن: {formatNum(restoreVerification.totalCredit ?? 0)})
              </span>
            )}
          </div>
          {restoreVerification.safetyBackupId && (
            <span className="font-num text-[var(--erp-text-soft)]">
              نسخة الأمان السابقة للاستعادة: <strong>{restoreVerification.safetyBackupId}</strong>
            </span>
          )}
        </div>
      )}

      {pendingJson && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-400 dark:border-amber-700 p-4 space-y-3 text-xs">
          <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4" />
            <span>معاينة وتأكيد الاستعادة (سيتم أخذ نسخة أمان تلقائية في قاعدة البيانات قبل الاستبدال)</span>
          </div>
          <p className="text-amber-900 dark:text-amber-100">{pendingSummary}</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={async () => {
                const res = await onVerifyAndRestoreJson(pendingJson, passphrase.trim() || undefined);
                setStatus({ kind: res.ok ? 'ok' : 'err', text: res.message });
                if (res.ok && (res.safetyBackupId || res.verification)) {
                  setRestoreVerification({
                    safetyBackupId: res.safetyBackupId,
                    trialBalanceBalanced: res.verification?.trialBalanceBalanced,
                    totalDebit: res.verification?.totalDebit,
                    totalCredit: res.verification?.totalCredit,
                  });
                }
                setPendingJson(null);
              }}
              className="bg-red-600 hover:bg-red-700 text-white px-4 py-1.5 font-semibold cursor-pointer"
            >
              تأكيد الاستعادة الآن
            </button>
            <button
              type="button"
              onClick={() => setPendingJson(null)}
              className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] text-[var(--erp-text)] px-4 py-1.5 cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}

      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead className="bg-[var(--erp-brand)] text-[var(--erp-brand-fg)]">
            <tr>
              <th className="px-3 py-2 text-right">اسم النسخة</th>
              <th className="px-3 py-2 text-right">تاريخ الإنشاء</th>
              <th className="px-3 py-2 text-right">بواسطة</th>
              <th className="px-3 py-2 text-center">الحجم</th>
              <th className="px-3 py-2 text-center">الفواتير / القيود</th>
              <th className="px-3 py-2 text-left">بصمة التحقق (SHA-256)</th>
              <th className="px-3 py-2 text-center">تنزيل</th>
            </tr>
          </thead>
          <tbody>
            {backups.map((b) => (
              <tr key={b.id} className="border-b border-[var(--erp-border)]">
                <td className="px-3 py-2 font-bold text-[var(--erp-brand-text)]">{b.name}</td>
                <td className="px-3 py-2 font-num">{b.createdAt.replace('T', ' ').slice(0, 19)}</td>
                <td className="px-3 py-2">{b.createdBy}</td>
                <td className="px-3 py-2 text-center font-num">{formatNum(Math.round(b.sizeBytes / 1024))} KB</td>
                <td className="px-3 py-2 text-center font-num">
                  {b.counts.invoices} فاتورة · {b.counts.journalEntries} قيد
                </td>
                <td className="px-3 py-2 text-left font-num text-[11px] text-[var(--erp-text-soft)]">
                  {b.checksum.slice(0, 24)}...
                </td>
                <td className="px-3 py-2 text-center">
                  {onDownloadBackupSnapshot && (
                    <button
                      type="button"
                      onClick={() => onDownloadBackupSnapshot(b.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-[var(--erp-surface-2)] hover:bg-[var(--erp-brand)] hover:text-[var(--erp-brand-fg)] border border-[var(--erp-border-strong)] cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>تنزيل</span>
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {backups.length === 0 && (
              <tr>
                <td colSpan={7} className="py-10 text-center text-[var(--erp-text-soft)]">
                  لم يتم إنشاء نسخ احتياطية مسجلة في هذه الجلسة بعد — اضغط الزر أعلاه لتصدير نسخة كاملة
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// 6. System Settings Screen + Healthy Themes & Light/Dark Mode Manager
interface SystemSettingsScreenProps {
  settings: SystemSettings;
  chartAccounts?: ChartAccount[];
  themePrefs?: ThemePreferences;
  onUpdateThemePrefs?: (next: ThemePreferences) => void;
  onUpdateSettings: (next: SystemSettings) => void;
}

export const SystemSettingsScreen: React.FC<SystemSettingsScreenProps> = ({
  settings,
  chartAccounts = [],
  themePrefs = DEFAULT_THEME_PREFS,
  onUpdateThemePrefs,
  onUpdateSettings,
}) => {
  const [form, setForm] = useState<SystemSettings>(settings);
  const [saved, setSaved] = useState(false);

  React.useEffect(() => {
    setForm(settings);
  }, [settings]);

  const isEffectiveDark = resolveEffectiveDarkMode(themePrefs.colorMode);

  const updateTheme = (patch: Partial<ThemePreferences>) => {
    const nextPrefs: ThemePreferences = { ...themePrefs, ...patch };
    onUpdateThemePrefs?.(nextPrefs);
    setForm((prev) => ({
      ...prev,
      themeId: nextPrefs.themeId,
      colorMode: nextPrefs.colorMode,
      eyeComfortFilter: nextPrefs.eyeComfortFilter,
    }));
  };

  return (
    <div className="max-w-[1200px] mx-auto px-4 lg:px-6 py-4 space-y-4">
      <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-4 flex items-center justify-between">
        <div>
          <h1 className="text-base font-bold text-[var(--erp-brand-text)] flex items-center gap-2">
            <Settings className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span>إعدادات وسياسات النظام المالي والمظهر العام (System Settings)</span>
          </h1>
          <p className="text-xs text-[var(--erp-text-soft)] mt-0.5">
            تتحكم هذه الإعدادات في هوية المطبوعات، سياسة التقريب، الضوابط الرقابية، والثيمات الصحية والوضع الليلي والنهاري
          </p>
        </div>
        {saved && (
          <span className="flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3 py-1.5">
            <CheckCircle2 className="w-4 h-4" />
            تم حفظ وتفعيل الإعدادات فوراً
          </span>
        )}
      </div>

      {/* Healthy Themes & Light/Dark Mode Selector Card */}
      {onUpdateThemePrefs && (
        <div className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--erp-border)] pb-3">
            <div>
              <h2 className="text-sm font-bold text-[var(--erp-brand-text)] flex items-center gap-2">
                <Palette className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>الثيمات العصرية والصحية والوضع الليلي / النهاري</span>
              </h2>
              <p className="text-[11px] text-[var(--erp-text-soft)] mt-0.5">
                ألوان مدروسة لتقليل إجهاد العين أثناء الجرد والمحاسبة الطويلة — مع بقاء قوالب الطباعة الورقية A4 بخلفية بيضاء ناصعة
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {([
                { id: 'light', label: 'نهاري', icon: Sun },
                { id: 'dark', label: 'ليلي', icon: Moon },
                { id: 'system', label: 'حسب النظام', icon: Monitor },
              ] as { id: ColorMode; label: string; icon: typeof Sun }[]).map((mode) => {
                const Icon = mode.icon;
                const active = themePrefs.colorMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => updateTheme({ colorMode: mode.id })}
                    className={`flex items-center gap-1.5 px-3 py-1.5 border font-semibold cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--erp-brand)] text-[var(--erp-brand-fg)] border-[var(--erp-brand)]'
                        : 'bg-[var(--erp-surface-2)] border-[var(--erp-border-strong)] text-[var(--erp-text)] hover:bg-[var(--erp-row-hover)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{mode.label}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => updateTheme({ eyeComfortFilter: !themePrefs.eyeComfortFilter })}
                className={`flex items-center gap-1.5 px-3 py-1.5 border font-semibold cursor-pointer transition-colors ${
                  themePrefs.eyeComfortFilter
                    ? 'bg-amber-600 text-white border-amber-700'
                    : 'bg-[var(--erp-surface-2)] border-[var(--erp-border-strong)] text-[var(--erp-text)] hover:bg-[var(--erp-row-hover)]'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>حماية العين: {themePrefs.eyeComfortFilter ? 'مُفعّل' : 'متوقف'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {ERP_THEMES.map((theme) => {
              const selected = themePrefs.themeId === theme.id;
              const sw = isEffectiveDark ? theme.darkSwatches : theme.lightSwatches;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => updateTheme({ themeId: theme.id })}
                  className={`text-right p-3 border cursor-pointer transition-all flex flex-col justify-between gap-2.5 ${
                    selected
                      ? 'bg-[var(--erp-brand-soft)] border-[var(--erp-brand-border)] ring-1 ring-[var(--erp-brand-border)]'
                      : 'bg-[var(--erp-surface-2)] border-[var(--erp-border)] hover:bg-[var(--erp-row-hover)]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-[var(--erp-text)] text-xs">{theme.nameAr}</span>
                      {selected && <Check className="w-4 h-4 text-[var(--erp-brand-text)] shrink-0" />}
                    </div>
                    <div className="text-[11px] font-semibold text-[var(--erp-brand-text)] mt-0.5">
                      {theme.subtitleAr}
                    </div>
                    <p className="text-[11px] text-[var(--erp-text-soft)] mt-1 leading-relaxed">
                      {theme.healthNoteAr}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 pt-2 border-t border-[var(--erp-border)]">
                    <span
                      className="h-5 flex-1 border border-black/15 dark:border-white/20"
                      style={{ backgroundColor: sw.canvas }}
                      title="خلفية التطبيق"
                    />
                    <span
                      className="h-5 flex-1 border border-black/15 dark:border-white/20"
                      style={{ backgroundColor: sw.surface }}
                      title="البطاقات والجداول"
                    />
                    <span
                      className="h-5 flex-1 border border-black/15 dark:border-white/20"
                      style={{ backgroundColor: sw.brand }}
                      title="اللون المؤسسي"
                    />
                    <span
                      className="h-5 flex-1 border border-black/15 dark:border-white/20"
                      style={{ backgroundColor: sw.accent }}
                      title="لون التمييز الصحي"
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          onUpdateSettings(form);
          setSaved(true);
          setTimeout(() => setSaved(false), 3000);
        }}
        className="bg-[var(--erp-surface)] border border-[var(--erp-border-strong)] p-5 space-y-5 text-xs"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block font-bold text-[var(--erp-text-muted)] mb-1">اسم الوكالة / المؤسسة (يظهر بالترويسة)</label>
            <input
              type="text"
              value={form.agencyName}
              onChange={(e) => setForm({ ...form, agencyName: e.target.value })}
              className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-bold text-[var(--erp-text-muted)] mb-1">الوصف التخصصي للترويسة</label>
            <input
              type="text"
              value={form.agencySubtitle}
              onChange={(e) => setForm({ ...form, agencySubtitle: e.target.value })}
              className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-bold text-[var(--erp-text-muted)] mb-1">أرقام التواصل</label>
            <input
              type="text"
              value={form.agencyPhone}
              onChange={(e) => setForm({ ...form, agencyPhone: e.target.value })}
              className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num"
            />
          </div>
          <div>
            <label className="block font-bold text-[var(--erp-text-muted)] mb-1">العنوان</label>
            <input
              type="text"
              value={form.agencyAddress}
              onChange={(e) => setForm({ ...form, agencyAddress: e.target.value })}
              className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 border-t border-[var(--erp-border)] pt-4">
          <div>
            <label className="block font-bold text-[var(--erp-text-muted)] mb-1">نسبة العمولة الافتراضية (%)</label>
            <input
              type="number"
              min={0}
              max={100}
              step="0.5"
              value={form.defaultCommissionRate}
              onChange={(e) => setForm({ ...form, defaultCommissionRate: Number(e.target.value) || 0 })}
              className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num font-bold"
            />
          </div>
          <div>
            <label className="block font-bold text-[var(--erp-text-muted)] mb-1">سياسة تقريب العمولة</label>
            <AutocompleteSelect
              size="sm"
              value={form.commissionRounding}
              onChange={(v) =>
                setForm({ ...form, commissionRounding: v as SystemSettings['commissionRounding'] })
              }
              options={[
                { value: 'round', label: 'أقرب عدد صحيح (قياسي)' },
                { value: 'floor', label: 'تقريب للأسفل' },
                { value: 'ceil', label: 'تقريب للأعلى' },
                { value: 'none', label: 'بدون تقريب (كسور عشرية)' },
              ]}
            />
          </div>
          <div>
            <label className="block font-bold text-[var(--erp-text-muted)] mb-1">نمط الطباعة الافتراضي</label>
            <AutocompleteSelect
              size="sm"
              value={form.defaultPrintMode}
              onChange={(v) =>
                setForm({ ...form, defaultPrintMode: v as SystemSettings['defaultPrintMode'] })
              }
              options={[
                { value: 'invoice-photo', label: 'فاتورة المبيعات المعتمدة' },
                { value: 'sheet-all', label: 'تقرير فواتير الموردين' },
                { value: 'detailed', label: 'بيان التفصيل الكامل' },
              ]}
            />
          </div>
          <div>
            <label className="block font-bold text-[var(--erp-text-muted)] mb-1">أسلوب إدارة المخزون</label>
            <AutocompleteSelect
              size="sm"
              value={form.operatingMode}
              onChange={(v) =>
                setForm({ ...form, operatingMode: v as SystemSettings['operatingMode'] })
              }
              options={[
                { value: 'consignment_only', label: 'أمانات المزارعين فقط' },
                { value: 'hybrid_inventory', label: 'هجين (أمانات + مخزون مملوك)' },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 border-t border-[var(--erp-border)] pt-4">
          <label className="flex items-center gap-2 p-2.5 border border-[var(--erp-border)] bg-[var(--erp-surface-2)] cursor-pointer">
            <input
              type="checkbox"
              checked={form.enforceClosedPeriod}
              onChange={(e) => setForm({ ...form, enforceClosedPeriod: e.target.checked })}
              className="accent-[var(--erp-brand)]"
            />
            <span className="font-semibold">منع الترحيل والتعديل في الفترات المحاسبية المقفلة</span>
          </label>
          <label className="flex items-center gap-2 p-2.5 border border-[var(--erp-border)] bg-[var(--erp-surface-2)] cursor-pointer">
            <input
              type="checkbox"
              checked={form.enforceCashboxBalance}
              onChange={(e) => setForm({ ...form, enforceCashboxBalance: e.target.checked })}
              className="accent-[var(--erp-brand)]"
            />
            <span className="font-semibold">منع السحب أو الصرف بأكثر من رصيد الصندوق الفعلي</span>
          </label>
          <label className="flex items-center gap-2 p-2.5 border border-[var(--erp-border)] bg-[var(--erp-surface-2)] cursor-pointer">
            <input
              type="checkbox"
              checked={form.enforceMakerChecker}
              onChange={(e) => setForm({ ...form, enforceMakerChecker: e.target.checked })}
              className="accent-[var(--erp-brand)]"
            />
            <span className="font-semibold">تطبيق فصل المهام (Maker-Checker) على الاعتماد والترحيل</span>
          </label>
          <label className="flex items-center gap-2 p-2.5 border border-[var(--erp-border)] bg-[var(--erp-surface-2)] cursor-pointer">
            <input
              type="checkbox"
              checked={form.allowOfflineDrafts}
              onChange={(e) => setForm({ ...form, allowOfflineDrafts: e.target.checked })}
              className="accent-[var(--erp-brand)]"
            />
            <span className="font-semibold">السماح بحفظ المسودات في IndexedDB عند انقطاع الاتصال</span>
          </label>
        </div>

        {/* Sales Invoice Grid & Fees Configuration */}
        <div className="border-t border-[var(--erp-border)] pt-4 space-y-3">
          <div className="text-xs font-bold text-[var(--erp-brand-text)]">
            إعدادات الرسوم وأعمدة شبكة البيع في فواتير المبيعات
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="flex items-center gap-2 p-2.5 border border-[var(--erp-border)] bg-[var(--erp-surface-2)] cursor-pointer">
              <input
                type="checkbox"
                checked={form.useFeesInSalesInvoice ?? true}
                onChange={(e) => setForm({ ...form, useFeesInSalesInvoice: e.target.checked })}
                className="accent-[var(--erp-brand)]"
              />
              <div>
                <div className="font-semibold text-[var(--erp-text)]">استخدام الرسوم في فواتير المبيعات</div>
                <div className="text-[11px] text-[var(--erp-text-soft)]">
                  عند التفعيل يظهر عمود الرسوم في شبكة البيع بفواتير المبيعات، وعند الإلغاء يكون مخفياً
                </div>
              </div>
            </label>

            <label className="flex items-center gap-2 p-2.5 border border-[var(--erp-border)] bg-[var(--erp-surface-2)] cursor-pointer">
              <input
                type="checkbox"
                checked={form.allowEditFeesInInvoice ?? true}
                onChange={(e) => setForm({ ...form, allowEditFeesInInvoice: e.target.checked })}
                className="accent-[var(--erp-brand)]"
              />
              <div>
                <div className="font-semibold text-[var(--erp-text)]">السماح بتعديل الرسوم في شاشة الفاتورة</div>
                <div className="text-[11px] text-[var(--erp-text-soft)]">
                  عند التفعيل يُمكن تعديل مبلغ الرسوم يدوياً في سطور الشبكة؛ وعند الإلغاء تُقفل الخانة وتُحسب تلقائياً
                </div>
              </div>
            </label>

            <label className="flex items-center gap-2 p-2.5 border border-[var(--erp-border)] bg-[var(--erp-surface-2)] cursor-pointer">
              <input
                type="checkbox"
                checked={form.showDateColumnInSalesGrid ?? true}
                onChange={(e) => setForm({ ...form, showDateColumnInSalesGrid: e.target.checked })}
                className="accent-[var(--erp-brand)]"
              />
              <div>
                <div className="font-semibold text-[var(--erp-text)]">إظهار عمود التاريخ في سطور الشبكة</div>
                <div className="text-[11px] text-[var(--erp-text-soft)]">
                  التحكم بإظهار أو إخفاء عمود التاريخ في سطور شبكة البيع بفاتورة المبيعات
                </div>
              </div>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-bold text-[var(--erp-text-muted)] mb-1">
                مبلغ الرسوم الافتراضي
              </label>
              <input
                type="number"
                min={0}
                step="1"
                value={form.defaultFeeAmount ?? 100}
                onChange={(e) =>
                  setForm({
                    ...form,
                    defaultFeeAmount: e.target.value === '' ? 0 : Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] text-[var(--erp-text)] px-3 py-2 font-num font-bold"
              />
              <span className="block text-[11px] text-[var(--erp-text-soft)] mt-1">
                القيمة الافتراضية 100 وتُطبق عندما لا يُحدد مبلغ رسوم خاص للعميل الخاضع للرسوم
              </span>
            </div>

            <div>
              <label className="block font-bold text-[var(--erp-text-muted)] mb-1">
                طريقة احتساب الرسوم على سطر العميل
              </label>
              <AutocompleteSelect
                size="sm"
                value={form.feeCalculationMode ?? 'per_line'}
                onChange={(v) =>
                  setForm({
                    ...form,
                    feeCalculationMode: v as 'per_line' | 'per_unit',
                  })
                }
                options={[
                  { value: 'per_line', label: 'قيمة مباشرة في سطر الشبكة (مبلغ الرسوم كما هو)' },
                  { value: 'per_unit', label: 'احتساب لكل وحدة (الكمية × مبلغ الرسوم)' },
                ]}
              />
            </div>
          </div>
        </div>

        {/* #8, #11, #15 Invoice Withdrawals, Collectors & Cashbox Accounting Accounts */}
        <div className="border-t border-[var(--erp-border)] pt-4 space-y-3">
          <div className="text-xs font-bold text-[var(--erp-brand-text)]">
            إعدادات الترحيل المالي والصناديق والمتحصلين
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="flex items-start gap-2 p-2.5 border border-[var(--erp-border)] bg-[var(--erp-surface-2)] cursor-pointer">
              <input
                type="checkbox"
                checked={form.postInvoiceWithdrawalsAsTotal ?? false}
                onChange={(e) => setForm({ ...form, postInvoiceWithdrawalsAsTotal: e.target.checked })}
                className="accent-[var(--erp-brand)] mt-0.5"
              />
              <div>
                <div className="font-semibold text-[var(--erp-text)]">
                  ترحيل مسحوبات الفاتورة مبلغ إجمالي (أكياس + عمال + بوابة + نقد + حراسة)
                </div>
                <div className="text-[11px] text-[var(--erp-text-soft)]">
                  عند التفعيل يُرحل إجمالي المصروفات الخمسة بسطر دائن واحد إلى حساب الدلال؛ وعند الإلغاء يُرحل كل بند بمفرده
                </div>
              </div>
            </label>

            <label className="flex items-start gap-2 p-2.5 border border-[var(--erp-border)] bg-[var(--erp-surface-2)] cursor-pointer">
              <input
                type="checkbox"
                checked={form.showCollectorsInCashboxList ?? false}
                onChange={(e) => setForm({ ...form, showCollectorsInCashboxList: e.target.checked })}
                className="accent-[var(--erp-brand)] mt-0.5"
              />
              <div>
                <div className="font-semibold text-[var(--erp-text)]">
                  إظهار المتحصلين ضمن قائمة الصناديق النقدية
                </div>
                <div className="text-[11px] text-[var(--erp-text-soft)]">
                  عند التفعيل يظهر المتحصلون/الدلالون ضمن قائمة الصندوق في فاتورة المبيعات وسندات القبض والصرف
                </div>
              </div>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
            <div>
              <label className="block font-bold text-[var(--erp-text-muted)] mb-1">
                حساب الصندوق الرئيسي
              </label>
              <AutocompleteSelect
                size="sm"
                allowClear
                value={form.mainCashboxAccountId || ''}
                onChange={(v) => setForm({ ...form, mainCashboxAccountId: v || null })}
                placeholder="اختر حساب الصندوق الرئيسي..."
                options={chartAccounts
                  .filter((a) => !a.isGroup)
                  .map((a) => ({
                    value: a.id,
                    label: `${a.code} — ${a.name}`,
                    sublabel: a.category,
                    keywords: `${a.code} ${a.name}`,
                  }))}
              />
            </div>

            <div>
              <label className="block font-bold text-[var(--erp-text-muted)] mb-1">
                حساب عجز النقدية
              </label>
              <AutocompleteSelect
                size="sm"
                allowClear
                value={form.cashShortageAccountId || ''}
                onChange={(v) => setForm({ ...form, cashShortageAccountId: v || null })}
                placeholder="اختر حساب عجز النقدية (مثال 5201)..."
                options={chartAccounts
                  .filter((a) => !a.isGroup)
                  .map((a) => ({
                    value: a.id,
                    label: `${a.code} — ${a.name}`,
                    sublabel: a.category,
                    keywords: `${a.code} ${a.name}`,
                  }))}
              />
            </div>

            <div>
              <label className="block font-bold text-[var(--erp-text-muted)] mb-1">
                حساب فائض النقدية
              </label>
              <AutocompleteSelect
                size="sm"
                allowClear
                value={form.cashSurplusAccountId || ''}
                onChange={(v) => setForm({ ...form, cashSurplusAccountId: v || null })}
                placeholder="اختر حساب فائض النقدية (مثال 4201)..."
                options={chartAccounts
                  .filter((a) => !a.isGroup)
                  .map((a) => ({
                    value: a.id,
                    label: `${a.code} — ${a.name}`,
                    sublabel: a.category,
                    keywords: `${a.code} ${a.name}`,
                  }))}
              />
            </div>
          </div>
          {/* #2, #3, #25 Automation, Enter-Navigation, Auto-Posting & Scheduled Backups */}
          <div className="border-t border-[var(--erp-border)] pt-4 space-y-3">
            <div className="text-xs font-bold text-[var(--erp-heading-text)]">
              إعدادات الأتمتة والتنقل والترحيل التلقائي والنسخ الاحتياطي المجدول
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="flex items-start gap-2 p-2.5 border border-[var(--erp-border)] bg-[var(--erp-surface-2)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.enterKeyNavigation ?? false}
                  onChange={(e) => setForm({ ...form, enterKeyNavigation: e.target.checked })}
                  className="accent-[var(--erp-brand)] mt-0.5"
                />
                <div>
                  <div className="font-semibold text-[var(--erp-text)]">استخدام زر Enter للانتقال بين أدوات التحكم</div>
                  <div className="text-[11px] text-[var(--erp-text-soft)]">
                    ينتقل المؤشر من عنصر تحكم إلى التالي تلقائياً عند الضغط على مفتاح Enter
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2 p-2.5 border border-[var(--erp-border)] bg-[var(--erp-surface-2)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.autoPostOperations ?? false}
                  onChange={(e) => setForm({ ...form, autoPostOperations: e.target.checked })}
                  className="accent-[var(--erp-brand)] mt-0.5"
                />
                <div>
                  <div className="font-semibold text-[var(--erp-text)]">الترحيل التلقائي للقيود المحاسبية عند الحفظ</div>
                  <div className="text-[11px] text-[var(--erp-text-soft)]">
                    عند التفعيل تُرحّل الفواتير والتسويات والقيود تلقائياً وتُنشأ قيودها المحاسبية مباشرة
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2 p-2.5 border border-[var(--erp-border)] bg-[var(--erp-surface-2)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.autoBackupEnabled ?? false}
                  onChange={(e) => setForm({ ...form, autoBackupEnabled: e.target.checked })}
                  className="accent-[var(--erp-brand)] mt-0.5"
                />
                <div>
                  <div className="font-semibold text-[var(--erp-text)]">تفعيل النسخ الاحتياطي الآلي والمجدول</div>
                  <div className="text-[11px] text-[var(--erp-text-soft)]">
                    إنشاء نسخ احتياطية مشفرة تلقائياً في قاعدة البيانات وفق الجدول المحدد
                  </div>
                </div>
              </label>
            </div>

            {form.autoBackupEnabled && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1 bg-[var(--erp-surface-2)] border border-[var(--erp-border)] p-3">
                <div>
                  <label className="block font-bold mb-1">وقت النسخ اليومي (HH:mm)</label>
                  <input
                    type="time"
                    value={form.autoBackupTime ?? '02:00'}
                    onChange={(e) => setForm({ ...form, autoBackupTime: e.target.value || '02:00' })}
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-3 py-2 font-num"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">الفترة الزمنية بين النسخ (بالساعات)</label>
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={form.autoBackupIntervalHours ?? 24}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        autoBackupIntervalHours: Math.max(1, Math.min(720, Number(e.target.value) || 24)),
                      })
                    }
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-3 py-2 font-num font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">عدد النسخ الآلية المحتفظ بها</label>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={form.autoBackupRetentionCount ?? 7}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        autoBackupRetentionCount: Math.max(1, Math.min(90, Number(e.target.value) || 7)),
                      })
                    }
                    className="w-full border border-[var(--erp-border-strong)] bg-[var(--erp-input-bg)] px-3 py-2 font-num font-bold"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end pt-3 border-t border-[var(--erp-border)]">
          <button
            type="submit"
            className="bg-[var(--erp-brand)] hover:bg-[var(--erp-brand-hover)] text-[var(--erp-brand-fg)] px-6 py-2.5 font-bold cursor-pointer"
          >
            حفظ وتطبيق إعدادات النظام
          </button>
        </div>
      </form>
    </div>
  );
};
