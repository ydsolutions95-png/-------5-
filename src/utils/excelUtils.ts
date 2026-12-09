import * as XLSX from 'xlsx';
import {
  BrokerEmployee,
  CreditCustomer,
  CustomerGroup,
  FarmerSupplier,
  ProduceItem,
  SupplierGroup,
} from '../types/accounting';
import {
  isValidInternationalPhone,
  normalizeInternationalPhone,
} from '../core/validationSchemas';

export const EXCEL_MAX_FILE_BYTES = 5 * 1024 * 1024; // 5MB
export const EXCEL_MAX_ROWS = 5000;

/**
 * Prevents spreadsheet formula injection (CSV/Excel Injection) when exporting string values.
 */
export function sanitizeSpreadsheetCell(value: unknown): string | number | boolean {
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Strips leading apostrophe injected for formula neutralization when re-importing exported workbooks.
 */
function cleanImportedString(value: unknown): string {
  if (value === null || value === undefined) return '';
  const s = String(value).trim();
  if (s.startsWith("'") && /^[=+\-@\t\r]/.test(s.slice(1))) {
    return s.slice(1).trim();
  }
  return s;
}

function parseBoolCell(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  const s = cleanImportedString(value).toLowerCase();
  if (!s) return fallback;
  return ['نعم', '1', 'true', 'yes', 'y', 'مفعل', 'فعال'].includes(s);
}

function parseNumCell(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const s = cleanImportedString(value).replace(/,/g, '');
  if (!s) return fallback;
  const n = Number(s);
  return Number.isFinite(n) ? n : fallback;
}

function parseNullableNumCell(value: unknown): number | null {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const s = cleanImportedString(value).replace(/,/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function downloadWorkbook(rows: Record<string, unknown>[], sheetName: string, fileName: string): void {
  const safeRows = rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      out[k] = sanitizeSpreadsheetCell(v);
    }
    return out;
  });
  const ws = XLSX.utils.json_to_sheet(safeRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  XLSX.writeFile(wb, fileName);
}

export async function readSpreadsheetRows(file: File): Promise<Record<string, unknown>[]> {
  if (file.size > EXCEL_MAX_FILE_BYTES) {
    throw new Error('حجم ملف الإكسل يتجاوز الحد الأقصى المسموح به (5 ميجابايت).');
  }
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellFormula: false, cellHTML: false });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('ملف الإكسل فارغ ولا يحتوي على أوراق عمل.');
  }
  const ws = wb.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
    defval: '',
    raw: false,
  });
  if (rows.length === 0) {
    throw new Error('لا توجد صفوف بيانات صالحة في الملف.');
  }
  if (rows.length > EXCEL_MAX_ROWS) {
    throw new Error(`عدد الصفوف (${rows.length}) يتجاوز الحد الأقصى (${EXCEL_MAX_ROWS} صف لكل عملية استيراد).`);
  }
  return rows;
}

function pickCell(row: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(row, k) && row[k] !== '') {
      return row[k];
    }
  }
  // Case-insensitive & trimmed fallback
  const normalizedMap = new Map<string, unknown>();
  for (const [rk, rv] of Object.entries(row)) {
    normalizedMap.set(rk.trim().toLowerCase(), rv);
  }
  for (const k of keys) {
    const hit = normalizedMap.get(k.trim().toLowerCase());
    if (hit !== undefined && hit !== '') return hit;
  }
  return '';
}

// ---------- Suppliers Export / Import ----------

export function exportSuppliersToExcel(
  suppliers: FarmerSupplier[],
  supplierGroups: SupplierGroup[] = []
): void {
  const groupNameById = new Map(supplierGroups.map((g) => [g.id, g.name]));
  const rows = suppliers.map((s) => ({
    'الكود': s.code,
    'الاسم': s.name,
    'رقم الهاتف الدولي': s.phone || '',
    'المنطقة': s.region || '',
    'المجموعة': s.groupId ? groupNameById.get(s.groupId) || s.groupId : '',
    'الرصيد الافتتاحي': s.openingBalance,
    'نسبة العمولة %': s.commissionRate ?? '',
    'مورد عميل': s.isCustomer ? 'نعم' : 'لا',
    'خاضع للرسوم': s.subjectToFees ? 'نعم' : 'لا',
    'مبلغ الرسوم': s.feeAmount ?? '',
    'تفعيل SMS': s.enableSms ? 'نعم' : 'لا',
    'تفعيل واتساب': s.enableWhatsApp ? 'نعم' : 'لا',
    'المرجع الإضافي': s.externalRef || '',
  }));
  downloadWorkbook(rows, 'الموردين', `suppliers_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function downloadSuppliersTemplate(): void {
  const rows = [
    {
      'الكود': 'SUP-01',
      'الاسم': 'مزارع الخير النموذجي',
      'رقم الهاتف الدولي': '+967771234567',
      'المنطقة': 'ذمار',
      'المجموعة': '',
      'الرصيد الافتتاحي': 0,
      'نسبة العمولة %': 7,
      'مورد عميل': 'لا',
      'خاضع للرسوم': 'لا',
      'مبلغ الرسوم': '',
      'تفعيل SMS': 'نعم',
      'تفعيل واتساب': 'نعم',
      'المرجع الإضافي': '',
    },
  ];
  downloadWorkbook(rows, 'قالب_الموردين', 'suppliers_template.xlsx');
}

export function parseSuppliersFromRows(
  rows: Record<string, unknown>[],
  existingSuppliers: FarmerSupplier[],
  supplierGroups: SupplierGroup[]
): { items: FarmerSupplier[]; errors: string[] } {
  const byCode = new Map(existingSuppliers.map((s) => [s.code.trim().toLowerCase(), s]));
  const byName = new Map(existingSuppliers.map((s) => [s.name.trim().toLowerCase(), s]));
  const groupByNameOrId = new Map<string, string>();
  for (const g of supplierGroups) {
    groupByNameOrId.set(g.id.toLowerCase(), g.id);
    groupByNameOrId.set(g.name.trim().toLowerCase(), g.id);
  }

  const items: FarmerSupplier[] = [];
  const errors: string[] = [];

  rows.forEach((row, index) => {
    const rowNo = index + 2;
    const name = cleanImportedString(pickCell(row, ['الاسم', 'name', 'اسم المورد']));
    if (!name) {
      errors.push(`صف ${rowNo}: اسم المورد مفقود.`);
      return;
    }
    const rawCode = cleanImportedString(pickCell(row, ['الكود', 'code', 'رمز المورد']));
    const existing =
      (rawCode && byCode.get(rawCode.toLowerCase())) || byName.get(name.toLowerCase());
    const code = rawCode || existing?.code || `SUP-${String(existingSuppliers.length + index + 1).padStart(3, '0')}`;

    const enableSms = parseBoolCell(pickCell(row, ['تفعيل SMS', 'enableSms', 'sms']), existing?.enableSms ?? false);
    const enableWhatsApp = parseBoolCell(
      pickCell(row, ['تفعيل واتساب', 'تفعيل واتس اب', 'enableWhatsApp', 'whatsapp']),
      existing?.enableWhatsApp ?? false
    );
    const rawPhone = cleanImportedString(pickCell(row, ['رقم الهاتف الدولي', 'الهاتف', 'phone']));
    const phone = (enableSms || enableWhatsApp) ? normalizeInternationalPhone(rawPhone || existing?.phone) : rawPhone || existing?.phone || '';

    if ((enableSms || enableWhatsApp) && !isValidInternationalPhone(phone)) {
      errors.push(`صف ${rowNo} (${name}): تفعيل SMS/واتساب يتطلب رقم هاتف دولي صحيح يبدأ بـ +. `);
      return;
    }

    const groupRaw = cleanImportedString(pickCell(row, ['المجموعة', 'groupId', 'group']));
    const groupId = groupRaw ? groupByNameOrId.get(groupRaw.toLowerCase()) || existing?.groupId : existing?.groupId;

    const commissionRate = parseNullableNumCell(pickCell(row, ['نسبة العمولة %', 'نسبة العمولة', 'commissionRate']));
    if (commissionRate !== null && (commissionRate < 0 || commissionRate > 100)) {
      errors.push(`صف ${rowNo} (${name}): نسبة العمولة يجب أن تكون بين 0 و 100.`);
      return;
    }

    items.push({
      id: existing?.id || `sup-${Date.now()}-${index}`,
      code,
      externalRef:
        cleanImportedString(pickCell(row, ['المرجع الإضافي', 'externalRef'])) || existing?.externalRef || '',
      name,
      phone,
      region: cleanImportedString(pickCell(row, ['المنطقة', 'region'])) || existing?.region || '',
      groupId,
      openingBalance: parseNumCell(
        pickCell(row, ['الرصيد الافتتاحي', 'openingBalance']),
        existing?.openingBalance ?? 0
      ),
      isCustomer: parseBoolCell(
        pickCell(row, ['مورد عميل', 'isCustomer']),
        existing?.isCustomer ?? false
      ),
      subjectToFees: parseBoolCell(
        pickCell(row, ['خاضع للرسوم', 'subjectToFees']),
        existing?.subjectToFees ?? false
      ),
      feeAmount: parseNullableNumCell(pickCell(row, ['مبلغ الرسوم', 'feeAmount'])),
      commissionRate,
      enableSms,
      enableWhatsApp,
    });
  });

  return { items, errors };
}

// ---------- Customers Export / Import ----------

export function exportCustomersToExcel(
  customers: CreditCustomer[],
  customerGroups: CustomerGroup[] = []
): void {
  const groupNameById = new Map(customerGroups.map((g) => [g.id, g.name]));
  const rows = customers.map((c) => ({
    'الكود': c.code,
    'الاسم': c.name,
    'رقم الهاتف الدولي': c.phone || '',
    'المجموعة': c.groupId ? groupNameById.get(c.groupId) || c.groupId : '',
    'حد الائتمان': c.creditLimit ?? 0,
    'الرصيد الافتتاحي': c.openingBalance,
    'خاضع للرسوم': c.subjectToFees ? 'نعم' : 'لا',
    'مبلغ الرسوم': c.feeAmount ?? '',
    'تفعيل SMS': c.enableSms ? 'نعم' : 'لا',
    'تفعيل واتساب': c.enableWhatsApp ? 'نعم' : 'لا',
  }));
  downloadWorkbook(rows, 'العملاء', `customers_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function downloadCustomersTemplate(): void {
  const rows = [
    {
      'الكود': 'CUS-01',
      'الاسم': 'مؤسسة التاجر للخضار',
      'رقم الهاتف الدولي': '+967771234568',
      'المجموعة': '',
      'حد الائتمان': 500000,
      'الرصيد الافتتاحي': 0,
      'خاضع للرسوم': 'نعم',
      'مبلغ الرسوم': 100,
      'تفعيل SMS': 'نعم',
      'تفعيل واتساب': 'لا',
    },
  ];
  downloadWorkbook(rows, 'قالب_العملاء', 'customers_template.xlsx');
}

export function parseCustomersFromRows(
  rows: Record<string, unknown>[],
  existingCustomers: CreditCustomer[],
  customerGroups: CustomerGroup[]
): { items: CreditCustomer[]; errors: string[] } {
  const byCode = new Map(existingCustomers.map((c) => [c.code.trim().toLowerCase(), c]));
  const byName = new Map(existingCustomers.map((c) => [c.name.trim().toLowerCase(), c]));
  const groupByNameOrId = new Map<string, string>();
  for (const g of customerGroups) {
    groupByNameOrId.set(g.id.toLowerCase(), g.id);
    groupByNameOrId.set(g.name.trim().toLowerCase(), g.id);
  }

  const items: CreditCustomer[] = [];
  const errors: string[] = [];

  rows.forEach((row, index) => {
    const rowNo = index + 2;
    const name = cleanImportedString(pickCell(row, ['الاسم', 'name', 'اسم العميل']));
    if (!name) {
      errors.push(`صف ${rowNo}: اسم العميل مفقود.`);
      return;
    }
    const rawCode = cleanImportedString(pickCell(row, ['الكود', 'code']));
    const existing =
      (rawCode && byCode.get(rawCode.toLowerCase())) || byName.get(name.toLowerCase());
    const code = rawCode || existing?.code || `CUS-${String(existingCustomers.length + index + 1).padStart(3, '0')}`;

    const enableSms = parseBoolCell(pickCell(row, ['تفعيل SMS', 'enableSms']), existing?.enableSms ?? false);
    const enableWhatsApp = parseBoolCell(
      pickCell(row, ['تفعيل واتساب', 'تفعيل واتس اب', 'enableWhatsApp']),
      existing?.enableWhatsApp ?? false
    );
    const rawPhone = cleanImportedString(pickCell(row, ['رقم الهاتف الدولي', 'الهاتف', 'phone']));
    const phone = (enableSms || enableWhatsApp) ? normalizeInternationalPhone(rawPhone || existing?.phone) : rawPhone || existing?.phone || '';

    if ((enableSms || enableWhatsApp) && !isValidInternationalPhone(phone)) {
      errors.push(`صف ${rowNo} (${name}): تفعيل SMS/واتساب يتطلب رقم هاتف دولي صحيح يبدأ بـ +. `);
      return;
    }

    const groupRaw = cleanImportedString(pickCell(row, ['المجموعة', 'groupId', 'group']));
    const groupId = groupRaw ? groupByNameOrId.get(groupRaw.toLowerCase()) || existing?.groupId : existing?.groupId;

    items.push({
      id: existing?.id || `cus-${Date.now()}-${index}`,
      code,
      name,
      phone,
      groupId,
      creditLimit: parseNumCell(pickCell(row, ['حد الائتمان', 'creditLimit']), existing?.creditLimit ?? 500000),
      openingBalance: parseNumCell(
        pickCell(row, ['الرصيد الافتتاحي', 'openingBalance']),
        existing?.openingBalance ?? 0
      ),
      subjectToFees: parseBoolCell(
        pickCell(row, ['خاضع للرسوم', 'subjectToFees']),
        existing?.subjectToFees ?? false
      ),
      feeAmount: parseNullableNumCell(pickCell(row, ['مبلغ الرسوم', 'feeAmount'])),
      enableSms,
      enableWhatsApp,
      linkedSupplierId: existing?.linkedSupplierId,
    });
  });

  return { items, errors };
}

// ---------- Brokers Export / Import ----------

const ALLOWED_BROKER_ROLES: BrokerEmployee['role'][] = [
  'دلال / مندوب',
  'محاسب',
  'أمين صندوق',
  'مشرف بوابة',
];

export function exportBrokersToExcel(brokers: BrokerEmployee[]): void {
  const rows = brokers.map((b) => ({
    'الكود': b.code,
    'الاسم': b.name,
    'الدور الوظيفي': b.role,
    'رقم الهاتف الدولي': b.phone || '',
    'نسبة الحصة %': b.commissionShare,
    'الرصيد الافتتاحي': b.openingBalance,
    'تفعيل SMS': b.enableSms ? 'نعم' : 'لا',
    'تفعيل واتساب': b.enableWhatsApp ? 'نعم' : 'لا',
  }));
  downloadWorkbook(rows, 'الدلالين_والموظفين', `brokers_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function downloadBrokersTemplate(): void {
  const rows = [
    {
      'الكود': 'EMP-01',
      'الاسم': 'أحمد المندوب',
      'الدور الوظيفي': 'دلال / مندوب',
      'رقم الهاتف الدولي': '+967771234569',
      'نسبة الحصة %': 20,
      'الرصيد الافتتاحي': 0,
      'تفعيل SMS': 'نعم',
      'تفعيل واتساب': 'نعم',
    },
  ];
  downloadWorkbook(rows, 'قالب_الموظفين', 'brokers_template.xlsx');
}

export function parseBrokersFromRows(
  rows: Record<string, unknown>[],
  existingBrokers: BrokerEmployee[]
): { items: BrokerEmployee[]; errors: string[] } {
  const byCode = new Map(existingBrokers.map((b) => [b.code.trim().toLowerCase(), b]));
  const byName = new Map(existingBrokers.map((b) => [b.name.trim().toLowerCase(), b]));

  const items: BrokerEmployee[] = [];
  const errors: string[] = [];

  rows.forEach((row, index) => {
    const rowNo = index + 2;
    const name = cleanImportedString(pickCell(row, ['الاسم', 'name', 'اسم الدلال']));
    if (!name) {
      errors.push(`صف ${rowNo}: اسم الموظف/الدلال مفقود.`);
      return;
    }
    const rawCode = cleanImportedString(pickCell(row, ['الكود', 'code']));
    const existing =
      (rawCode && byCode.get(rawCode.toLowerCase())) || byName.get(name.toLowerCase());
    const code = rawCode || existing?.code || `EMP-${String(existingBrokers.length + index + 1).padStart(3, '0')}`;

    const roleRaw = cleanImportedString(pickCell(row, ['الدور الوظيفي', 'role']));
    const role: BrokerEmployee['role'] = (ALLOWED_BROKER_ROLES as string[]).includes(roleRaw)
      ? (roleRaw as BrokerEmployee['role'])
      : existing?.role || 'دلال / مندوب';

    const enableSms = parseBoolCell(pickCell(row, ['تفعيل SMS', 'enableSms']), existing?.enableSms ?? false);
    const enableWhatsApp = parseBoolCell(
      pickCell(row, ['تفعيل واتساب', 'تفعيل واتس اب', 'enableWhatsApp']),
      existing?.enableWhatsApp ?? false
    );
    const rawPhone = cleanImportedString(pickCell(row, ['رقم الهاتف الدولي', 'الهاتف', 'phone']));
    const phone = (enableSms || enableWhatsApp) ? normalizeInternationalPhone(rawPhone || existing?.phone) : rawPhone || existing?.phone || '';

    if ((enableSms || enableWhatsApp) && !isValidInternationalPhone(phone)) {
      errors.push(`صف ${rowNo} (${name}): تفعيل SMS/واتساب يتطلب رقم هاتف دولي صحيح يبدأ بـ +. `);
      return;
    }

    items.push({
      id: existing?.id || `brk-${Date.now()}-${index}`,
      code,
      name,
      role,
      phone,
      commissionShare: parseNumCell(
        pickCell(row, ['نسبة الحصة %', 'commissionShare']),
        existing?.commissionShare ?? 0
      ),
      openingBalance: parseNumCell(
        pickCell(row, ['الرصيد الافتتاحي', 'openingBalance']),
        existing?.openingBalance ?? 0
      ),
      enableSms,
      enableWhatsApp,
    });
  });

  return { items, errors };
}

// ---------- Produce Items Export / Import ----------

const ALLOWED_ITEM_CATEGORIES: ProduceItem['category'][] = [
  'خضروات',
  'فواكه',
  'ورقيات',
  'حبوب وبقوليات',
];

export function exportItemsToExcel(items: ProduceItem[]): void {
  const rows = items.map((i) => ({
    'الكود': i.code,
    'اسم الصنف': i.name,
    'التصنيف': i.category,
    'الوحدة الافتراضية': i.defaultUnit,
    'السعر الاسترشادي': i.defaultPrice,
    'خاضع للرسوم': i.subjectToFees ? 'نعم' : 'لا',
    'نشط': i.isActive ? 'نعم' : 'لا',
    'ملاحظات': i.notes || '',
  }));
  downloadWorkbook(rows, 'الأصناف', `items_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function downloadItemsTemplate(): void {
  const rows = [
    {
      'الكود': 'ITM-01',
      'اسم الصنف': 'بطاط حرضي',
      'التصنيف': 'خضروات',
      'الوحدة الافتراضية': 'سلة',
      'السعر الاسترشادي': 3500,
      'خاضع للرسوم': 'نعم',
      'نشط': 'نعم',
      'ملاحظات': '',
    },
  ];
  downloadWorkbook(rows, 'قالب_الأصناف', 'items_template.xlsx');
}

export function parseProduceItemsFromRows(
  rows: Record<string, unknown>[],
  existingItems: ProduceItem[]
): { items: ProduceItem[]; errors: string[] } {
  const byCode = new Map(existingItems.map((i) => [i.code.trim().toLowerCase(), i]));
  const byName = new Map(existingItems.map((i) => [i.name.trim().toLowerCase(), i]));

  const items: ProduceItem[] = [];
  const errors: string[] = [];

  rows.forEach((row, index) => {
    const rowNo = index + 2;
    const name = cleanImportedString(pickCell(row, ['اسم الصنف', 'الاسم', 'name']));
    if (!name) {
      errors.push(`صف ${rowNo}: اسم الصنف مفقود.`);
      return;
    }
    const rawCode = cleanImportedString(pickCell(row, ['الكود', 'code']));
    const existing =
      (rawCode && byCode.get(rawCode.toLowerCase())) || byName.get(name.toLowerCase());
    const code = rawCode || existing?.code || `ITM-${String(existingItems.length + index + 1).padStart(3, '0')}`;

    const catRaw = cleanImportedString(pickCell(row, ['التصنيف', 'category']));
    const category: ProduceItem['category'] = (ALLOWED_ITEM_CATEGORIES as string[]).includes(catRaw)
      ? (catRaw as ProduceItem['category'])
      : existing?.category || 'خضروات';

    items.push({
      id: existing?.id || `itm-${Date.now()}-${index}`,
      code,
      name,
      category,
      defaultUnit:
        cleanImportedString(pickCell(row, ['الوحدة الافتراضية', 'defaultUnit', 'الوحدة'])) ||
        existing?.defaultUnit ||
        'سلة',
      defaultPrice: parseNumCell(
        pickCell(row, ['السعر الاسترشادي', 'defaultPrice', 'السعر']),
        existing?.defaultPrice ?? 0
      ),
      subjectToFees: parseBoolCell(
        pickCell(row, ['خاضع للرسوم', 'subjectToFees']),
        existing?.subjectToFees ?? false
      ),
      isActive: parseBoolCell(pickCell(row, ['نشط', 'isActive']), existing?.isActive ?? true),
      notes: cleanImportedString(pickCell(row, ['ملاحظات', 'notes'])) || existing?.notes || '',
    });
  });

  return { items, errors };
}
