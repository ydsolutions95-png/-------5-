import { z } from 'zod';
import { Decimal, dec } from './decimalMath';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
export const e164PhoneRegex = /^\+[1-9]\d{6,14}$/;

export function normalizeInternationalPhone(raw: string | undefined | null): string {
  if (!raw) return '';
  return String(raw).replace(/[\s\-()]/g, '').trim();
}

export function isValidInternationalPhone(raw: string | undefined | null): boolean {
  return e164PhoneRegex.test(normalizeInternationalPhone(raw));
}

export const invoiceExpensesSchema = z.object({
  bags: z.number().min(0),
  labor: z.number().min(0),
  gate: z.number().min(0),
  cashAdvance: z.number().min(0),
  guard: z.number().min(0),
});

export const cashSaleLineSchema = z.object({
  id: z.string().min(1),
  item: z.string().optional().default(''),
  repName: z.string().optional().default(''),
  qty: z.number().nonnegative(),
  price: z.number().nonnegative(),
  fees: z.number().min(0).optional(),
  currencyCode: z.string().optional(),
  exchangeRate: z.number().positive().optional(),
  date: z.string().regex(isoDateRegex).optional(),
  order: z.number().int().optional(),
}).passthrough();

export const creditSaleLineSchema = z.object({
  id: z.string().min(1),
  item: z.string().optional().default(''),
  customerId: z.string().min(1),
  customerName: z.string().min(1),
  qty: z.number().nonnegative(),
  price: z.number().nonnegative(),
  fees: z.number().min(0).optional().default(0),
  currencyCode: z.string().optional(),
  exchangeRate: z.number().positive().optional(),
  date: z.string().regex(isoDateRegex).optional(),
  order: z.number().int().optional(),
}).passthrough();

export const invoiceValidationSchema = z
  .object({
    id: z.string().min(1),
    refNo: z.number().int().positive(),
    entryNo: z.number().int().positive().optional(),
    date: z.string().regex(isoDateRegex, 'تاريخ الفاتورة غير صالح'),
    supplierId: z.string().min(1, 'المورد مطلوب'),
    commissionRate: z.number().min(0).max(100),
    expenses: invoiceExpensesSchema,
    discounts: z.number().min(0),
    paid: z.number().min(0),
    exchangeRate: z.number().positive().optional(),
    cashSales: z.array(cashSaleLineSchema).optional(),
    creditSales: z.array(creditSaleLineSchema).optional(),
    version: z.number().int().positive().optional(),
  })
  .passthrough();

export const voucherLineValidationSchema = z.object({
  id: z.string().min(1).optional(),
  voucherNo: z.number().int().positive().optional(),
  batchId: z.string().optional(),
  type: z.enum(['receipt', 'payment']),
  partyKind: z.enum(['customer', 'supplier', 'broker']).optional(),
  date: z.string().regex(isoDateRegex, 'تاريخ السند غير صالح'),
  partyId: z.string().min(1, 'الطرف مطلوب'),
  partyName: z.string().min(1).optional(),
  amount: z.number().positive('المبلغ يجب أن يكون أكبر من صفر'),
  currencyCode: z.string().optional(),
  exchangeRate: z.number().positive('سعر الصرف يجب أن يكون موجباً').default(1),
  cashboxId: z.string().min(1, 'الصندوق مطلوب'),
  notes: z.string().optional().default(''),
}).passthrough();

export const voucherBatchValidationSchema = z.object({
  lines: z.array(voucherLineValidationSchema).min(1, 'يجب إدخال سطر سند واحد على الأقل'),
});

export const journalEntryValidationSchema = z
  .object({
    id: z.string().min(1),
    entryNo: z.number().int().positive(),
    date: z.string().regex(isoDateRegex, 'تاريخ القيد غير صالح'),
    currencyCode: z.string().min(1).optional(),
    exchangeRate: z.number().positive().optional(),
    description: z.string().optional().default(''),
    postImmediately: z.boolean().optional(),
    version: z.number().int().positive().optional(),
    lines: z
      .array(
        z.object({
          id: z.string().optional(),
          accountId: z.string().min(1),
          accountCode: z.string().optional(),
          accountName: z.string().optional(),
          debit: z.number().min(0),
          credit: z.number().min(0),
          exchangeRate: z.number().positive().optional(),
        }).refine((l) => !(l.debit > 0 && l.credit > 0), {
          message: 'لا يمكن إدخال مبلغ مدين ودائن معاً في نفس السطر',
        })
      )
      .min(2, 'القيد يجب أن يحتوي على سطرين على الأقل'),
  })
  .passthrough()
  .refine(
    (entry) => {
      let dr = new Decimal(0);
      let cr = new Decimal(0);
      for (const l of entry.lines) {
        const rate = dec(l.exchangeRate ?? 1, 1);
        dr = dr.plus(dec(l.debit).times(rate));
        cr = cr.plus(dec(l.credit).times(rate));
      }
      return dr.gt(0) && dr.minus(cr).abs().lte(new Decimal('0.005'));
    },
    { message: 'القيد المحاسبي غير متوازن (إجمالي المدين لا يساوي إجمالي الدائن)' }
  );

export const settlementValidationSchema = z
  .object({
    id: z.string().optional(),
    supplierId: z.string().min(1, 'المزارع مطلوب'),
    supplierName: z.string().optional(),
    date: z.string().regex(isoDateRegex, 'تاريخ التسوية غير صالح'),
    cashboxId: z.string().min(1, 'الصندوق مطلوب'),
    paymentMethod: z.enum(['cash', 'transfer', 'offset']).optional().default('cash'),
    paidAmount: z.number().positive('مبلغ التسوية يجب أن يكون أكبر من صفر'),
    currencyCode: z.string().optional().default('YER'),
    exchangeRate: z.number().positive().optional().default(1),
    allocations: z
      .array(
        z.object({
          invoiceId: z.string().min(1),
          allocateAmount: z.number().min(0),
        }).passthrough()
      )
      .min(1, 'يجب ربط فاتورة واحدة على الأقل بالتسوية'),
    advanceIdsToOffset: z.array(z.string().min(1)).optional(),
  })
  .passthrough();

export const cashboxTransferValidationSchema = z
  .object({
    fromCashboxId: z.string().min(1),
    toCashboxId: z.string().min(1),
    amount: z.number().positive('مبلغ التحويل يجب أن يكون أكبر من صفر'),
    date: z.string().regex(isoDateRegex),
    currencyCode: z.string().optional(),
    exchangeRate: z.number().positive().optional(),
    notes: z.string().optional(),
  })
  .refine((d) => d.fromCashboxId !== d.toCashboxId, {
    message: 'لا يمكن التحويل من وإلى نفس الصندوق',
  });

export const cashboxSessionOpenSchema = z.object({
  cashboxId: z.string().min(1),
  date: z.string().regex(isoDateRegex).optional(),
  openingBalance: z.number().min(0).optional(),
  notes: z.string().optional(),
}).passthrough();

export const cashboxSessionCloseSchema = z.object({
  countedBalance: z.number().min(0),
  notes: z.string().optional(),
}).passthrough();

export const supplierUpsertSchema = z
  .object({
    id: z.string().min(1),
    code: z.string().min(1),
    name: z.string().min(1, 'اسم المورد مطلوب'),
    phone: z.string().optional().default(''),
    openingBalance: z.number(),
    isCustomer: z.boolean().optional(),
    subjectToFees: z.boolean().optional(),
    feeAmount: z.number().min(0).nullable().optional(),
    commissionRate: z.number().min(0).max(100).nullable().optional(),
    enableSms: z.boolean().optional().default(false),
    enableWhatsApp: z.boolean().optional().default(false),
  })
  .passthrough()
  .superRefine((data, ctx) => {
    if ((data.enableSms || data.enableWhatsApp) && !isValidInternationalPhone(data.phone)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['phone'],
        message: 'عند تفعيل SMS أو واتساب يجب إدخال رقم هاتف دولي صحيح يبدأ بـ + (مثال: +967771234567).',
      });
    }
  });

export const customerUpsertSchema = z
  .object({
    id: z.string().min(1),
    code: z.string().min(1),
    name: z.string().min(1, 'اسم العميل مطلوب'),
    phone: z.string().optional().default(''),
    openingBalance: z.number(),
    subjectToFees: z.boolean().optional(),
    feeAmount: z.number().min(0).nullable().optional(),
    enableSms: z.boolean().optional().default(false),
    enableWhatsApp: z.boolean().optional().default(false),
  })
  .passthrough()
  .superRefine((data, ctx) => {
    if ((data.enableSms || data.enableWhatsApp) && !isValidInternationalPhone(data.phone)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['phone'],
        message: 'عند تفعيل SMS أو واتساب يجب إدخال رقم هاتف دولي صحيح يبدأ بـ + (مثال: +967771234567).',
      });
    }
  });

export const brokerUpsertSchema = z
  .object({
    id: z.string().min(1),
    code: z.string().min(1),
    name: z.string().min(1, 'اسم الدلال مطلوب'),
    role: z.string().min(1),
    phone: z.string().optional().default(''),
    commissionShare: z.number().min(0).max(100),
    openingBalance: z.number(),
    enableSms: z.boolean().optional().default(false),
    enableWhatsApp: z.boolean().optional().default(false),
  })
  .passthrough()
  .superRefine((data, ctx) => {
    if ((data.enableSms || data.enableWhatsApp) && !isValidInternationalPhone(data.phone)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['phone'],
        message: 'عند تفعيل SMS أو واتساب يجب إدخال رقم هاتف دولي صحيح يبدأ بـ + (مثال: +967771234567).',
      });
    }
  });

export const ownedMovementSchema = z.object({
  warehouseId: z.string().min(1),
  itemId: z.string().min(1),
  movementType: z.enum([
    'PURCHASE_IN',
    'OWNED_SALE_OUT',
    'SALE_RETURN',
    'PURCHASE_RETURN',
    'TRANSFER_IN',
    'TRANSFER_OUT',
    'ADJUSTMENT',
    'STOCKTAKE_ADJUSTMENT',
  ]),
  direction: z.enum(['IN', 'OUT']).optional(),
  qty: z.number().positive('الكمية يجب أن تكون أكبر من صفر'),
  unitCost: z.number().min(0).optional(),
  salePrice: z.number().min(0).optional(),
  stocktakeDirection: z.enum(['IN', 'OUT']).optional(),
  date: z.string().regex(isoDateRegex).optional(),
  idempotencyKey: z.string().min(3),
  referenceNo: z.string().optional(),
  notes: z.string().optional(),
  inventoryScope: z.string().optional(),
  consignmentLotId: z.string().optional(),
  postJournal: z.boolean().optional(),
}).passthrough();

export const ownedTransferSchema = z
  .object({
    fromWarehouseId: z.string().min(1),
    toWarehouseId: z.string().min(1),
    itemId: z.string().min(1),
    qty: z.number().positive(),
    date: z.string().regex(isoDateRegex).optional(),
    idempotencyKey: z.string().min(3),
    notes: z.string().optional(),
  })
  .refine((d) => d.fromWarehouseId !== d.toWarehouseId, {
    message: 'لا يمكن التحويل المخزني من وإلى نفس المستودع',
  });

export const consignmentLotCreateSchema = z.object({
  warehouseId: z.string().min(1),
  supplierId: z.string().min(1),
  itemId: z.string().min(1),
  invoiceId: z.string().optional(),
  lotCode: z.string().min(1),
  receivedDate: z.string().regex(isoDateRegex),
  receivedQty: z.number().positive(),
  commissionRate: z.number().min(0).max(100),
});

export const consignmentSaleSchema = z.object({
  lotId: z.string().min(1),
  qty: z.number().positive(),
  salePrice: z.number().positive(),
  idempotencyKey: z.string().min(3),
  notes: z.string().optional(),
});

export const consignmentReturnSchema = z.object({
  lotId: z.string().min(1),
  qty: z.number().positive(),
  idempotencyKey: z.string().min(3),
  notes: z.string().optional(),
});

export const consignmentDamageSchema = z.object({
  lotId: z.string().min(1),
  qty: z.number().positive(),
  idempotencyKey: z.string().min(3),
  reason: z.string().min(2, 'سبب التلف/الفاقد مطلوب'),
});

export const farmerAdvanceCreateSchema = z.object({
  supplierId: z.string().min(1),
  advanceKind: z.enum(['cash', 'in_kind']),
  date: z.string().regex(isoDateRegex),
  warehouseId: z.string().optional(),
  itemId: z.string().optional(),
  qty: z.number().positive().optional(),
  unitCost: z.number().nonnegative().optional(),
  amount: z.number().positive(),
  currencyCode: z.string().optional().default('YER'),
  exchangeRate: z.number().positive().optional().default(1),
  cashboxId: z.string().optional(),
  notes: z.string().optional().default(''),
}).passthrough();

export const createUserSchema = z.object({
  code: z.string().min(1).optional(),
  displayName: z.string().min(2),
  email: z.string().email(),
  phone: z.string().optional(),
  roleCode: z.enum([
    'super_admin',
    'agency_manager',
    'company_manager',
    'branch_manager',
    'senior_accountant',
    'accountant',
    'financial_reviewer',
    'purchase_manager',
    'purchase_officer',
    'sales_manager',
    'sales_officer',
    'warehouse_keeper',
    'inventory_controller',
    'cashier',
    'sales_entry',
    'auditor',
  ]),
  branchId: z.string().optional(),
  centerId: z.string().optional(),
  username: z.string().min(3).optional(),
  password: z.string().min(8).optional(),
});

export const syncReplaySchema = z.object({
  operations: z
    .array(
      z.object({
        id: z.string().min(1),
        idempotencyKey: z.string().min(3),
        actionType: z.enum(['upsert', 'soft_delete']),
        entityType: z.enum(['invoice', 'supplier', 'customer', 'broker', 'item', 'unit']),
        entityId: z.string().min(1),
        expectedVersion: z.number().int().positive().optional(),
        forceRebase: z.boolean().optional(),
        summary: z.string().optional(),
        payload: z.record(z.string(), z.unknown()),
      })
    )
    .min(1),
});

export const invoiceExpenseTierSchema = z.object({
  id: z.string().min(1),
  minVal: z.number().min(0),
  maxVal: z.number().min(0).nullable(),
  amount: z.number().min(0),
});

export const invoiceExpenseConfigSchema = z.object({
  key: z.enum(['bags', 'labor', 'gate', 'cashAdvance', 'guard']),
  defaultLabel: z.string().min(1),
  name: z.string().min(1, 'اسم المصروف مطلوب'),
  calcMode: z.enum(['manual', 'percent_of_invoice', 'per_unit', 'tiered']),
  value: z.number().min(0),
  tierBasis: z.enum(['qty', 'grossTotal']).optional(),
  tiers: z.array(invoiceExpenseTierSchema).optional(),
});

export const itemUpsertSchema = z
  .object({
    id: z.string().min(1),
    code: z.string().min(1),
    name: z.string().min(1, 'اسم الصنف مطلوب'),
    category: z.string().optional().default('خضروات'),
    defaultUnit: z.string().optional().default('سلة'),
    defaultPrice: z.number().min(0).optional().default(0),
    subjectToFees: z.boolean().optional().default(false),
    notes: z.string().optional(),
    isActive: z.boolean().optional().default(true),
  })
  .passthrough();

export const systemSettingsUpdateSchema = z
  .object({
    agencyName: z.string().min(1),
    allowEditFeesInInvoice: z.boolean().optional(),
    postInvoiceWithdrawalsAsTotal: z.boolean().optional(),
    showCollectorsInCashboxList: z.boolean().optional(),
    mainCashboxAccountId: z.string().nullable().optional(),
    cashShortageAccountId: z.string().nullable().optional(),
    cashSurplusAccountId: z.string().nullable().optional(),
    invoiceExpenseConfigs: z.array(invoiceExpenseConfigSchema).optional(),
    autoBackupEnabled: z.boolean().optional(),
    autoBackupIntervalHours: z.number().int().min(1).max(720).optional(),
    autoBackupTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    autoBackupRetentionCount: z.number().int().min(1).max(100).optional(),
    enterKeyNavigation: z.boolean().optional(),
    autoPostOperations: z.boolean().optional(),
  })
  .passthrough();

export const resetUserPasswordSchema = z.object({
  newPassword: z.string().min(8, 'كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل'),
});

export const updateShortcutsSchema = z.object({
  shortcutOverrides: z.record(z.string(), z.string().max(40)),
});

export const productUnitConversionSchema = z.object({
  id: z.string().optional(),
  itemId: z.string().min(1),
  unitId: z.string().optional(),
  unitName: z.string().min(1),
  conversionFactor: z.number().positive('معامل التحويل يجب أن يكون أكبر من صفر'),
  barcode: z.string().optional().default(''),
  defaultPurchasePrice: z.number().min(0).nullable().optional(),
  defaultSalePrice: z.number().min(0).nullable().optional(),
  isDefaultPurchase: z.boolean().optional().default(false),
  isDefaultSale: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
});

export const warehouseUpsertSchema = z.object({
  id: z.string().optional(),
  branchId: z.string().min(1),
  code: z.string().min(1),
  name: z.string().min(1),
  managerName: z.string().optional().default(''),
  address: z.string().optional().default(''),
  warehouseType: z.enum(['main', 'branch', 'cold', 'consignment', 'virtual']).optional().default('main'),
  allowReceipt: z.boolean().optional().default(true),
  allowIssue: z.boolean().optional().default(true),
  allowTransfer: z.boolean().optional().default(true),
  allowNegativeStock: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
});

export const warehouseLocationSchema = z.object({
  id: z.string().optional(),
  warehouseId: z.string().min(1),
  code: z.string().min(1),
  name: z.string().min(1),
  zoneType: z.enum(['receiving', 'sorting', 'storage', 'picking', 'returns', 'damaged', 'virtual']).default('storage'),
  isActive: z.boolean().optional().default(true),
});

export const ownershipTransferCreateSchema = z.object({
  date: z.string().regex(isoDateRegex),
  direction: z.enum(['CONSIGNMENT_TO_OWNED', 'OWNED_TO_CONSIGNMENT']),
  warehouseId: z.string().min(1),
  supplierId: z.string().optional(),
  lotId: z.string().optional(),
  notes: z.string().optional().default(''),
  lines: z.array(z.object({
    itemId: z.string().min(1),
    unitName: z.string().optional(),
    qty: z.number().positive(),
    unitCost: z.number().min(0),
    lotId: z.string().optional(),
    notes: z.string().optional().default(''),
  })).min(1),
});

export const stockCountCreateSchema = z.object({
  date: z.string().regex(isoDateRegex),
  warehouseId: z.string().min(1),
  ownershipScope: z.enum(['AGENCY_OWNED', 'FARMER_CONSIGNMENT']),
  countMode: z.enum(['full', 'partial', 'cycle', 'surprise', 'periodic']).optional().default('periodic'),
  notes: z.string().optional().default(''),
  itemIds: z.array(z.string()).optional(),
});

export const stockCountLinesUpdateSchema = z.object({
  lines: z.array(z.object({
    id: z.string().min(1),
    countedQty: z.number().min(0),
    reason: z.string().optional().default(''),
  })).min(1),
});

export const purchaseOrderSchema = z.object({
  id: z.string().optional(),
  date: z.string().regex(isoDateRegex),
  expectedDate: z.string().optional(),
  supplierId: z.string().min(1),
  warehouseId: z.string().min(1),
  requestId: z.string().optional(),
  currencyCode: z.string().optional().default('YER'),
  exchangeRate: z.number().positive().optional().default(1),
  paymentTerms: z.string().optional().default('credit'),
  notes: z.string().optional().default(''),
  lines: z.array(z.object({
    itemId: z.string().min(1),
    unitName: z.string().optional(),
    qty: z.number().positive(),
    unitPrice: z.number().min(0),
    discountAmount: z.number().min(0).optional().default(0),
    taxAmount: z.number().min(0).optional().default(0),
    notes: z.string().optional().default(''),
  })).min(1),
});

export const goodsReceiptSchema = z.object({
  id: z.string().optional(),
  date: z.string().regex(isoDateRegex),
  supplierId: z.string().min(1),
  warehouseId: z.string().min(1),
  purchaseOrderId: z.string().optional(),
  deliveryNoteNo: z.string().optional().default(''),
  notes: z.string().optional().default(''),
  postImmediately: z.boolean().optional().default(false),
  idempotencyKey: z.string().optional(),
  lines: z.array(z.object({
    purchaseOrderLineId: z.string().optional(),
    itemId: z.string().min(1),
    locationId: z.string().optional(),
    unitName: z.string().optional(),
    receivedQty: z.number().positive(),
    acceptedQty: z.number().min(0),
    rejectedQty: z.number().min(0).optional().default(0),
    unitCost: z.number().min(0),
    batchNo: z.string().optional(),
    expiryDate: z.string().optional(),
    notes: z.string().optional().default(''),
  })).min(1),
});

export const purchaseInvoiceSchema = z.object({
  id: z.string().optional(),
  date: z.string().regex(isoDateRegex),
  dueDate: z.string().optional(),
  vendorInvoiceNo: z.string().optional().default(''),
  supplierId: z.string().min(1),
  warehouseId: z.string().min(1),
  purchaseOrderId: z.string().optional(),
  goodsReceiptId: z.string().optional(),
  paymentType: z.enum(['cash', 'credit', 'mixed']).default('credit'),
  cashboxId: z.string().optional(),
  paidAmount: z.number().min(0).optional(),
  currencyCode: z.string().optional().default('YER'),
  exchangeRate: z.number().positive().optional().default(1),
  notes: z.string().optional().default(''),
  postImmediately: z.boolean().optional().default(false),
  idempotencyKey: z.string().optional(),
  lines: z.array(z.object({
    itemId: z.string().min(1),
    locationId: z.string().optional(),
    goodsReceiptLineId: z.string().optional(),
    unitName: z.string().optional(),
    qty: z.number().positive(),
    unitPrice: z.number().min(0),
    discountAmount: z.number().min(0).optional().default(0),
    taxAmount: z.number().min(0).optional().default(0),
    allocatedExpense: z.number().min(0).optional().default(0),
    batchNo: z.string().optional(),
    expiryDate: z.string().optional(),
  })).min(1),
  expenseAllocations: z.array(z.object({
    expenseType: z.string().min(1),
    description: z.string().optional().default(''),
    amount: z.number().min(0),
    allocationMethod: z.enum(['value', 'qty', 'weight', 'manual']).default('value'),
    capitalizeToInventory: z.boolean().default(true),
    creditAccountId: z.string().optional(),
    cashboxId: z.string().optional(),
  })).optional().default([]),
});

export const commercialSalesOrderSchema = z.object({
  id: z.string().optional(),
  date: z.string().regex(isoDateRegex),
  deliveryDate: z.string().optional(),
  customerId: z.string().min(1),
  warehouseId: z.string().min(1),
  quotationId: z.string().optional(),
  currencyCode: z.string().optional().default('YER'),
  exchangeRate: z.number().positive().optional().default(1),
  paymentTerms: z.string().optional().default('cash'),
  reserveStock: z.boolean().optional().default(true),
  notes: z.string().optional().default(''),
  lines: z.array(z.object({
    itemId: z.string().min(1),
    locationId: z.string().optional(),
    unitName: z.string().optional(),
    qty: z.number().positive(),
    unitPrice: z.number().min(0),
    discountAmount: z.number().min(0).optional().default(0),
    taxAmount: z.number().min(0).optional().default(0),
  })).min(1),
});

export const commercialSalesInvoiceSchema = z.object({
  id: z.string().optional(),
  date: z.string().regex(isoDateRegex),
  dueDate: z.string().optional(),
  customerId: z.string().min(1),
  warehouseId: z.string().min(1),
  salesOrderId: z.string().optional(),
  salesDeliveryId: z.string().optional(),
  paymentType: z.enum(['cash', 'credit', 'mixed']).default('cash'),
  cashboxId: z.string().optional(),
  paidAmount: z.number().min(0).optional(),
  commercialExpenses: z.number().min(0).optional().default(0),
  currencyCode: z.string().optional().default('YER'),
  exchangeRate: z.number().positive().optional().default(1),
  notes: z.string().optional().default(''),
  postImmediately: z.boolean().optional().default(false),
  idempotencyKey: z.string().optional(),
  lines: z.array(z.object({
    itemId: z.string().min(1),
    locationId: z.string().optional(),
    unitName: z.string().optional(),
    qty: z.number().positive(),
    unitPrice: z.number().min(0),
    discountPercent: z.number().min(0).max(100).optional().default(0),
    discountAmount: z.number().min(0).optional().default(0),
    taxAmount: z.number().min(0).optional().default(0),
  })).min(1),
});

export const salesReturnSchema = z.object({
  date: z.string().regex(isoDateRegex),
  customerId: z.string().min(1),
  warehouseId: z.string().min(1),
  commercialInvoiceId: z.string().optional(),
  settlementMode: z.enum(['credit_note', 'cash_refund']).default('credit_note'),
  cashboxId: z.string().optional(),
  notes: z.string().optional().default(''),
  postImmediately: z.boolean().optional().default(false),
  idempotencyKey: z.string().optional(),
  lines: z.array(z.object({
    itemId: z.string().min(1),
    locationId: z.string().optional(),
    condition: z.enum(['good', 'damaged']).default('good'),
    unitName: z.string().optional(),
    qty: z.number().positive(),
    unitPrice: z.number().min(0),
    unitCogs: z.number().min(0).optional(),
    reason: z.string().optional().default(''),
  })).min(1),
});

export const purchaseRequestSchema = z.object({
  date: z.string().regex(isoDateRegex),
  neededDate: z.string().optional(),
  warehouseId: z.string().optional(),
  department: z.string().optional().default('المشتريات'),
  notes: z.string().optional().default(''),
  submitImmediately: z.boolean().optional().default(false),
  lines: z.array(z.object({
    itemId: z.string().min(1),
    unitName: z.string().optional(),
    qty: z.number().positive(),
    estimatedPrice: z.number().min(0).optional().default(0),
    notes: z.string().optional().default(''),
  })).min(1),
});

export const purchaseReturnSchema = z.object({
  date: z.string().regex(isoDateRegex),
  supplierId: z.string().min(1),
  warehouseId: z.string().min(1),
  purchaseInvoiceId: z.string().optional(),
  settlementMode: z.enum(['credit_note', 'cash_refund']).default('credit_note'),
  cashboxId: z.string().optional(),
  notes: z.string().optional().default(''),
  lines: z.array(z.object({
    itemId: z.string().min(1),
    locationId: z.string().optional(),
    unitName: z.string().optional(),
    qty: z.number().positive(),
    unitCost: z.number().min(0),
    reason: z.string().optional().default(''),
  })).min(1),
});

export const salesQuotationSchema = z.object({
  date: z.string().regex(isoDateRegex),
  validUntil: z.string().optional(),
  customerId: z.string().min(1),
  warehouseId: z.string().min(1),
  currencyCode: z.string().optional().default('YER'),
  exchangeRate: z.number().positive().optional().default(1),
  notes: z.string().optional().default(''),
  lines: z.array(z.object({
    itemId: z.string().min(1),
    unitName: z.string().optional(),
    qty: z.number().positive(),
    unitPrice: z.number().min(0),
    discountAmount: z.number().min(0).optional().default(0),
    taxAmount: z.number().min(0).optional().default(0),
  })).min(1),
});

export const salesDeliverySchema = z.object({
  date: z.string().regex(isoDateRegex),
  customerId: z.string().min(1),
  warehouseId: z.string().min(1),
  salesOrderId: z.string().optional(),
  driverName: z.string().optional().default(''),
  notes: z.string().optional().default(''),
  lines: z.array(z.object({
    salesOrderLineId: z.string().optional(),
    itemId: z.string().min(1),
    locationId: z.string().optional(),
    unitName: z.string().optional(),
    qty: z.number().positive(),
    batchNo: z.string().optional(),
    expiryDate: z.string().optional(),
  })).min(1),
});



