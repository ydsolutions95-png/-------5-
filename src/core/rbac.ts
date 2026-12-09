import { ErpUserProfile, PermissionKey, RoleCode, RoleDefinition, SystemSettings } from '../types/accounting';

export const ALL_PERMISSIONS: { key: PermissionKey; label: string; group: string }[] = [
  { key: 'dashboard.view', label: 'عرض لوحة القيادة التنفيذية', group: 'لوحة القيادة' },
  { key: 'invoice.view', label: 'عرض فواتير المبيعات (الأمانات)', group: 'فواتير الأمانات' },
  { key: 'invoice.create', label: 'إنشاء وتعديل مسودات فواتير الأمانات', group: 'فواتير الأمانات' },
  { key: 'invoice.edit', label: 'تعديل فواتير الأمانات المعتمدة غير المرحلة', group: 'فواتير الأمانات' },
  { key: 'invoice.review', label: 'مراجعة فواتير الأمانات', group: 'فواتير الأمانات' },
  { key: 'invoice.approve', label: 'اعتماد فواتير الأمانات', group: 'فواتير الأمانات' },
  { key: 'invoice.post', label: 'ترحيل فواتير الأمانات وتوليد قيودها', group: 'فواتير الأمانات' },
  { key: 'invoice.reverse', label: 'عكس ترحيل فواتير الأمانات (قيد عكسي)', group: 'فواتير الأمانات' },
  { key: 'invoice.delete', label: 'نقل الفواتير لسلة المحذوفات', group: 'فواتير الأمانات' },

  { key: 'purchases.view', label: 'عرض المشتريات وطلبات الشراء والاستلام', group: 'المشتريات التجارية' },
  { key: 'purchases.create', label: 'إنشاء طلبات وأوامر الشراء وفواتير الشراء', group: 'المشتريات التجارية' },
  { key: 'purchases.approve', label: 'اعتماد أوامر الشراء والفواتير', group: 'المشتريات التجارية' },
  { key: 'purchases.post', label: 'ترحيل الاستلام المخزني وفواتير المشتريات', group: 'المشتريات التجارية' },
  { key: 'purchases.return', label: 'إنشاء وترحيل مرتجعات المشتريات', group: 'المشتريات التجارية' },

  { key: 'sales.view', label: 'عرض المبيعات التجارية والعروض والطلبات', group: 'المبيعات التجارية' },
  { key: 'sales.create', label: 'إنشاء عروض وطلبات وفواتير المبيعات التجارية', group: 'المبيعات التجارية' },
  { key: 'sales.discount.approve', label: 'اعتماد الخصومات التجارية الإضافية', group: 'المبيعات التجارية' },
  { key: 'sales.post', label: 'ترحيل التسليم وفواتير المبيعات التجارية', group: 'المبيعات التجارية' },
  { key: 'sales.return', label: 'إنشاء وترحيل مرتجعات المبيعات التجارية', group: 'المبيعات التجارية' },

  { key: 'settlement.view', label: 'عرض تسويات المزارعين', group: 'تسويات المزارعين' },
  { key: 'settlement.create', label: 'إنشاء مسودة تسوية مزارع', group: 'تسويات المزارعين' },
  { key: 'settlement.review', label: 'مراجعة تسويات المزارعين', group: 'تسويات المزارعين' },
  { key: 'settlement.approve', label: 'اعتماد تسويات المزارعين', group: 'تسويات المزارعين' },
  { key: 'settlement.post', label: 'ترحيل تسوية وصرف المستحق', group: 'تسويات المزارعين' },
  { key: 'settlement.reverse', label: 'عكس تسوية مزارع', group: 'تسويات المزارعين' },

  { key: 'voucher.view', label: 'عرض السندات والصناديق', group: 'السندات والصندوق' },
  { key: 'voucher.create', label: 'إصدار سندات قبض وصرف', group: 'السندات والصندوق' },
  { key: 'voucher.post', label: 'ترحيل السندات', group: 'السندات والصندوق' },
  { key: 'voucher.reverse', label: 'عكس السندات', group: 'السندات والصندوق' },
  { key: 'voucher.delete', label: 'حذف سندات (حذف منطقي)', group: 'السندات والصندوق' },
  { key: 'cashbox.manage_sessions', label: 'فتح وإغلاق وجرد الصناديق', group: 'السندات والصندوق' },
  { key: 'cashbox.transfer', label: 'التحويل النقدي بين الصناديق', group: 'السندات والصندوق' },

  { key: 'journal.view', label: 'عرض القيود وتقارير القيود', group: 'المحاسبة والقيود' },
  { key: 'journal.create', label: 'إنشاء وتعديل القيود اليدوية', group: 'المحاسبة والقيود' },
  { key: 'journal.review', label: 'مراجعة القيود المحاسبية', group: 'المحاسبة والقيود' },
  { key: 'journal.approve', label: 'اعتماد القيود المحاسبية', group: 'المحاسبة والقيود' },
  { key: 'journal.post', label: 'ترحيل القيود المحاسبية', group: 'المحاسبة والقيود' },
  { key: 'journal.reverse', label: 'عكس القيود المرحلة', group: 'المحاسبة والقيود' },
  { key: 'coa.manage', label: 'إدارة شجرة الحسابات والقوالب', group: 'المحاسبة والقيود' },

  { key: 'parties.manage', label: 'إدارة المزارعين والعملاء والدلالين', group: 'البيانات الأساسية' },
  { key: 'masterdata.manage', label: 'إدارة الأصناف والوحدات والعملات والمجموعات', group: 'البيانات الأساسية' },

  { key: 'inventory.view', label: 'عرض المخزون المملوك وأمانات المزارعين', group: 'المخزون والمستودعات' },
  { key: 'inventory.manage', label: 'إدارة المستودعات والمواقع ولوتات الأمانات', group: 'المخزون والمستودعات' },
  { key: 'inventory.create', label: 'إنشاء الجرد وطلبات التحويل', group: 'المخزون والمستودعات' },
  { key: 'inventory.adjust', label: 'تسجيل تسويات الجرد والفروقات', group: 'المخزون والمستودعات' },
  { key: 'inventory.transfer', label: 'التحويل بين المستودعات ونقل الملكية', group: 'المخزون والمستودعات' },
  { key: 'inventory.post', label: 'اعتماد وترحيل الجرد والتحويلات ونقل الملكية', group: 'المخزون والمستودعات' },
  { key: 'inventory.valuation.view', label: 'الاطلاع على تكلفة وتقييم المخزون (FIFO/MWAC)', group: 'المخزون والمستودعات' },

  { key: 'reports.view', label: 'عرض تقارير الوكالة وكشوفات الحساب', group: 'التقارير والقوائم' },
  { key: 'reports.profit.view', label: 'عرض تقارير الأرباح وهوامش الربح (COGS/Margin)', group: 'التقارير والقوائم' },
  { key: 'reports.financial_statements', label: 'عرض القوائم المالية الختامية وتصديرها', group: 'التقارير والقوائم' },

  { key: 'org.manage', label: 'إدارة الشركات والفروع والمراكز والفترات', group: 'الإدارة والحوكمة' },
  { key: 'users.manage', label: 'إدارة المستخدمين والأدوار والصلاحيات', group: 'الإدارة والحوكمة' },
  { key: 'audit.view', label: 'الاطلاع على سجل المراجعة وتاريخ النسخ', group: 'الإدارة والحوكمة' },
  { key: 'recycle.manage', label: 'استعادة المحذوفات وإدارة السلة', group: 'الإدارة والحوكمة' },
  { key: 'backup.manage', label: 'النسخ الاحتياطي والاستعادة', group: 'الإدارة والحوكمة' },
  { key: 'sync.manage', label: 'إدارة المزامنة السحابية ومطابقة البيانات', group: 'الإدارة والحوكمة' },
  { key: 'settings.manage', label: 'تعديل إعدادات وسياسات النظام', group: 'الإدارة والحوكمة' },

  { key: 'override.overpay', label: 'صلاحية استثنائية: تجاوز صافي مستحق المزارع', group: 'الاستثناءات الرقابية' },
  { key: 'override.negative_cashbox', label: 'صلاحية استثنائية: الصرف برصيد صندوق سالب', group: 'الاستثناءات الرقابية' },
  { key: 'override.negative_stock', label: 'صلاحية استثنائية: الصرف برصيد مخزون سالب', group: 'الاستثناءات الرقابية' },
  { key: 'override.closed_period', label: 'صلاحية استثنائية: التعديل بفترة مقفلة', group: 'الاستثناءات الرقابية' },
  { key: 'hard_delete', label: 'الحذف النهائي الدائم (غير المرحلة فقط)', group: 'الاستثناءات الرقابية' },
];

export const DEFAULT_ROLES: RoleDefinition[] = [
  {
    id: 'role-super-admin',
    code: 'super_admin',
    nameAr: 'مدير النظام العام (Super Admin)',
    description: 'صلاحيات شاملة على جميع الشركات، الفروع، المستودعات، المستخدمين، الصلاحيات، والنسخ الاحتياطي.',
    permissions: ALL_PERMISSIONS.map((p) => p.key),
    isSystem: true,
  },
  {
    id: 'role-agency-manager',
    code: 'agency_manager',
    nameAr: 'مدير الوكالة',
    description: 'الاعتماد المالي والترحيل والعكس وإدارة العمليات التجارية والأمانات والمخازن والتقارير.',
    permissions: [
      'dashboard.view',
      'invoice.view', 'invoice.create', 'invoice.edit', 'invoice.review', 'invoice.approve', 'invoice.post', 'invoice.reverse', 'invoice.delete',
      'purchases.view', 'purchases.create', 'purchases.approve', 'purchases.post', 'purchases.return',
      'sales.view', 'sales.create', 'sales.discount.approve', 'sales.post', 'sales.return',
      'settlement.view', 'settlement.create', 'settlement.review', 'settlement.approve', 'settlement.post', 'settlement.reverse',
      'voucher.view', 'voucher.create', 'voucher.post', 'voucher.reverse', 'voucher.delete',
      'cashbox.manage_sessions', 'cashbox.transfer',
      'journal.view', 'journal.create', 'journal.review', 'journal.approve', 'journal.post', 'journal.reverse', 'coa.manage',
      'parties.manage', 'masterdata.manage',
      'inventory.view', 'inventory.manage', 'inventory.create', 'inventory.adjust', 'inventory.transfer', 'inventory.post', 'inventory.valuation.view',
      'reports.view', 'reports.profit.view', 'reports.financial_statements',
      'org.manage', 'audit.view', 'recycle.manage', 'backup.manage', 'sync.manage', 'override.overpay',
    ],
    isSystem: true,
  },
  {
    id: 'role-company-manager',
    code: 'company_manager',
    nameAr: 'مدير الشركة',
    description: 'إدارة كافة الفروع والمشتريات والمبيعات التجارية والمخازن واعتماد المستندات والأرباح.',
    permissions: [
      'dashboard.view',
      'invoice.view', 'invoice.approve', 'invoice.post',
      'purchases.view', 'purchases.create', 'purchases.approve', 'purchases.post', 'purchases.return',
      'sales.view', 'sales.create', 'sales.discount.approve', 'sales.post', 'sales.return',
      'settlement.view', 'settlement.approve', 'settlement.post',
      'voucher.view', 'voucher.create', 'voucher.post', 'cashbox.transfer',
      'journal.view', 'journal.approve', 'journal.post',
      'parties.manage', 'masterdata.manage',
      'inventory.view', 'inventory.manage', 'inventory.create', 'inventory.adjust', 'inventory.transfer', 'inventory.post', 'inventory.valuation.view',
      'reports.view', 'reports.profit.view', 'reports.financial_statements',
      'org.manage', 'audit.view', 'override.overpay',
    ],
    isSystem: true,
  },
  {
    id: 'role-branch-manager',
    code: 'branch_manager',
    nameAr: 'مدير الفرع',
    description: 'إدارة عمليات الفرع من مشتريات ومبيعات ومخازن واعتماد مستندات الفرع.',
    permissions: [
      'dashboard.view',
      'invoice.view', 'invoice.create', 'invoice.review', 'invoice.approve', 'invoice.post',
      'purchases.view', 'purchases.create', 'purchases.approve', 'purchases.post', 'purchases.return',
      'sales.view', 'sales.create', 'sales.discount.approve', 'sales.post', 'sales.return',
      'settlement.view', 'settlement.create', 'settlement.approve',
      'voucher.view', 'voucher.create', 'voucher.post', 'cashbox.manage_sessions',
      'parties.manage', 'masterdata.manage',
      'inventory.view', 'inventory.manage', 'inventory.create', 'inventory.transfer', 'inventory.post', 'inventory.valuation.view',
      'reports.view', 'reports.profit.view',
    ],
    isSystem: true,
  },
  {
    id: 'role-senior-accountant',
    code: 'senior_accountant',
    nameAr: 'كبير المحاسبين',
    description: 'مراجعة واعتماد وترحيل الفواتير والتسويات والقيود والقوائم المالية وتقييم المخزون والأرباح.',
    permissions: [
      'dashboard.view',
      'invoice.view', 'invoice.create', 'invoice.edit', 'invoice.review', 'invoice.approve', 'invoice.post', 'invoice.reverse',
      'purchases.view', 'purchases.create', 'purchases.approve', 'purchases.post', 'purchases.return',
      'sales.view', 'sales.create', 'sales.discount.approve', 'sales.post', 'sales.return',
      'settlement.view', 'settlement.create', 'settlement.review', 'settlement.approve', 'settlement.post', 'settlement.reverse',
      'voucher.view', 'voucher.create', 'voucher.post', 'voucher.reverse',
      'cashbox.manage_sessions', 'cashbox.transfer',
      'journal.view', 'journal.create', 'journal.review', 'journal.approve', 'journal.post', 'journal.reverse', 'coa.manage',
      'parties.manage', 'masterdata.manage',
      'inventory.view', 'inventory.manage', 'inventory.create', 'inventory.adjust', 'inventory.transfer', 'inventory.post', 'inventory.valuation.view',
      'reports.view', 'reports.profit.view', 'reports.financial_statements',
      'audit.view', 'recycle.manage', 'sync.manage',
    ],
    isSystem: true,
  },
  {
    id: 'role-accountant',
    code: 'accountant',
    nameAr: 'محاسب',
    description: 'إدخال ومراجعة الفواتير والسندات والقيود ومراقبة حسابات المشتريات والمبيعات والتسويات.',
    permissions: [
      'dashboard.view',
      'invoice.view', 'invoice.create', 'invoice.review',
      'purchases.view', 'purchases.create', 'purchases.post',
      'sales.view', 'sales.create', 'sales.post',
      'settlement.view', 'settlement.create', 'settlement.review',
      'voucher.view', 'voucher.create', 'voucher.post',
      'journal.view', 'journal.create', 'journal.review', 'journal.post',
      'parties.manage',
      'inventory.view', 'inventory.valuation.view',
      'reports.view', 'reports.profit.view', 'reports.financial_statements',
    ],
    isSystem: true,
  },
  {
    id: 'role-financial-reviewer',
    code: 'financial_reviewer',
    nameAr: 'مراجع مالي',
    description: 'مراجعة واعتماد المستندات والقيود وفحص التقارير والربحية دون إنشاء مسودات.',
    permissions: [
      'dashboard.view',
      'invoice.view', 'invoice.review', 'invoice.approve',
      'purchases.view', 'purchases.approve',
      'sales.view', 'sales.discount.approve',
      'settlement.view', 'settlement.review', 'settlement.approve',
      'voucher.view',
      'journal.view', 'journal.review', 'journal.approve',
      'inventory.view', 'inventory.valuation.view',
      'reports.view', 'reports.profit.view', 'reports.financial_statements', 'audit.view',
    ],
    isSystem: true,
  },
  {
    id: 'role-purchase-manager',
    code: 'purchase_manager',
    nameAr: 'مدير مشتريات',
    description: 'إدارة واعتماد طلبات وأوامر الشراء وفواتير ومرتجعات المشتريات دون البيع المباشر أو القيود.',
    permissions: [
      'dashboard.view',
      'purchases.view', 'purchases.create', 'purchases.approve', 'purchases.post', 'purchases.return',
      'parties.manage', 'masterdata.manage',
      'inventory.view', 'inventory.valuation.view',
      'reports.view',
    ],
    isSystem: true,
  },
  {
    id: 'role-purchase-officer',
    code: 'purchase_officer',
    nameAr: 'موظف مشتريات',
    description: 'إنشاء طلبات وأوامر الشراء ومتابعة عروض الموردين وفواتير المشتريات المسودة.',
    permissions: [
      'dashboard.view',
      'purchases.view', 'purchases.create',
      'parties.manage',
      'inventory.view',
      'reports.view',
    ],
    isSystem: true,
  },
  {
    id: 'role-sales-manager',
    code: 'sales_manager',
    nameAr: 'مدير مبيعات',
    description: 'إدارة المبيعات التجارية واعتماد الخصومات وترحيل الفواتير والمرتجعات ومراقبة الأرباح.',
    permissions: [
      'dashboard.view',
      'invoice.view', 'invoice.create', 'invoice.review', 'invoice.approve',
      'sales.view', 'sales.create', 'sales.discount.approve', 'sales.post', 'sales.return',
      'parties.manage',
      'inventory.view',
      'reports.view', 'reports.profit.view',
    ],
    isSystem: true,
  },
  {
    id: 'role-sales-officer',
    code: 'sales_officer',
    nameAr: 'موظف مبيعات',
    description: 'إصدار عروض الأسعار وطلبات البيع وفواتير المبيعات التجارية ضمن حدود الخصم المسموحة.',
    permissions: [
      'dashboard.view',
      'sales.view', 'sales.create',
      'parties.manage',
      'inventory.view',
      'reports.view',
    ],
    isSystem: true,
  },
  {
    id: 'role-warehouse-keeper',
    code: 'warehouse_keeper',
    nameAr: 'أمين مخزن',
    description: 'إدارة الاستلام المخزني والصرف والتحويلات والجرد الفعلي للمستودعات المخصصة.',
    permissions: [
      'dashboard.view',
      'purchases.view',
      'sales.view',
      'inventory.view', 'inventory.manage', 'inventory.create', 'inventory.transfer', 'inventory.post',
      'reports.view',
    ],
    isSystem: true,
  },
  {
    id: 'role-inventory-controller',
    code: 'inventory_controller',
    nameAr: 'مراقب مخزون',
    description: 'تنفيذ ومراجعة الجرد الفعلي والتسويات المخزنية والرقابة على تكاليف المخزون والأمانات.',
    permissions: [
      'dashboard.view',
      'inventory.view', 'inventory.manage', 'inventory.create', 'inventory.adjust', 'inventory.transfer', 'inventory.post', 'inventory.valuation.view',
      'reports.view',
    ],
    isSystem: true,
  },
  {
    id: 'role-cashier',
    code: 'cashier',
    nameAr: 'أمين الصندوق',
    description: 'إصدار سندات القبض والصرف، فتح/إغلاق/جرد الصناديق، والتحويلات بين الصناديق.',
    permissions: [
      'dashboard.view',
      'invoice.view',
      'sales.view',
      'settlement.view',
      'voucher.view', 'voucher.create', 'voucher.post',
      'cashbox.manage_sessions', 'cashbox.transfer',
      'reports.view',
    ],
    isSystem: true,
  },
  {
    id: 'role-sales-entry',
    code: 'sales_entry',
    nameAr: 'مدخل بيانات المبيعات',
    description: 'إدخال مسودات فواتير البيع وتعديلها وإضافة المزارعين والعملاء الجدد دون صلاحية ترحيل أو حذف.',
    permissions: [
      'dashboard.view',
      'invoice.view', 'invoice.create', 'invoice.edit',
      'sales.view', 'sales.create',
      'parties.manage', 'inventory.view',
      'reports.view',
    ],
    isSystem: true,
  },
  {
    id: 'role-auditor',
    code: 'auditor',
    nameAr: 'مراقب / مدقق (قراءة فقط)',
    description: 'صلاحية اطلاع وتدقيق كاملة على التقارير والقيود والمخزون وسجل المراجعة دون أي تعديل.',
    permissions: [
      'dashboard.view',
      'invoice.view',
      'purchases.view',
      'sales.view',
      'settlement.view',
      'voucher.view',
      'journal.view',
      'inventory.view', 'inventory.valuation.view',
      'reports.view', 'reports.profit.view', 'reports.financial_statements',
      'audit.view',
    ],
    isSystem: true,
  },
];

export function hasPermission(
  user: ErpUserProfile | null | undefined,
  roles: RoleDefinition[],
  permission: PermissionKey
): boolean {
  if (!user || !user.isActive) return false;
  if (user.roleCode === 'super_admin') return true;
  const role = roles.find((r) => r.code === user.roleCode);
  return Boolean(role?.permissions.includes(permission));
}

export interface SodCheckResult {
  allowed: boolean;
  reason?: string;
}

export function checkSeparationOfDuties(
  actionName: string,
  creatorUid: string | undefined,
  currentUser: ErpUserProfile,
  settings: Pick<SystemSettings, 'enforceMakerChecker'>
): SodCheckResult {
  if (!settings.enforceMakerChecker) return { allowed: true };
  if (!creatorUid || creatorUid !== currentUser.uid) return { allowed: true };
  if (currentUser.roleCode === 'super_admin') {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: `سياسة فصل المهام (SoD): لا يُسمح لمنشئ السجل بتنفيذ "${actionName}" على نفس المستند. يجب مراجعته واعتماده من مستخدم آخر.`,
  };
}
