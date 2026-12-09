import { Prisma, PrismaClient } from '@prisma/client';
import { dec, Decimal, DecimalLike } from '../core/decimalMath';

export type PrismaTx = Prisma.TransactionClient;

export class TenantIsolationError extends Error {
  readonly statusCode = 403;
  constructor(message = 'مرفوض: محاولة وصول أو تعديل عبر شركة أو فرع غير مصرح به.') {
    super(message);
    this.name = 'TenantIsolationError';
  }
}

export class AccountingInvariantError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 422) {
    super(message);
    this.name = 'AccountingInvariantError';
    this.statusCode = statusCode;
  }
}

export class InventoryInvariantError extends Error {
  readonly statusCode = 422;
  constructor(message: string) {
    super(message);
    this.name = 'InventoryInvariantError';
  }
}

export class ConsignmentIsolationError extends Error {
  readonly statusCode = 422;
  constructor(message: string) {
    super(message);
    this.name = 'ConsignmentIsolationError';
  }
}

/**
 * Wraps database mutations inside an ACID PostgreSQL transaction.
 * Any thrown error automatically triggers ROLLBACK.
 */
export async function withDbTransaction<T>(
  prisma: PrismaClient,
  fn: (tx: PrismaTx) => Promise<T>
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      return fn(tx);
    },
    {
      maxWait: 5000,
      timeout: 15000,
    }
  );
}

/**
 * Enforces tenant (companyId / branchId) isolation before returning or mutating a record.
 */
export function assertTenantScope(
  expectedCompanyId: string,
  actualCompanyId: string | null | undefined,
  expectedBranchId?: string | null,
  actualBranchId?: string | null
): void {
  if (!expectedCompanyId || !actualCompanyId || expectedCompanyId !== actualCompanyId) {
    throw new TenantIsolationError(
      `مرفوض: عزل الشركات يمنع الوصول إلى سجل يتبع شركة (${actualCompanyId ?? 'unknown'}) من نطاق الشركة (${expectedCompanyId}).`
    );
  }
  if (expectedBranchId && actualBranchId && expectedBranchId !== actualBranchId) {
    throw new TenantIsolationError(
      `مرفوض: عزل الفروع يمنع الوصول إلى سجل يتبع فرع (${actualBranchId}) من نطاق الفرع (${expectedBranchId}).`
    );
  }
}

/**
 * Validates double-entry balance in base currency before persisting or posting using exact Decimal math.
 */
export function assertJournalBalanced(
  lines: Array<{ debit: DecimalLike; credit: DecimalLike; exchangeRate?: DecimalLike }>
): { totalDebit: number; totalCredit: number } {
  if (lines.length < 2) {
    throw new AccountingInvariantError('القيد المحاسبي يجب أن يحتوي على سطرين على الأقل.');
  }
  let totalDebit = new Decimal(0);
  let totalCredit = new Decimal(0);
  for (const line of lines) {
    const rate = line.exchangeRate !== undefined && line.exchangeRate !== null ? dec(line.exchangeRate, 1) : new Decimal(1);
    const dr = dec(line.debit, 0);
    const cr = dec(line.credit, 0);
    if (dr.lt(0) || cr.lt(0)) {
      throw new AccountingInvariantError('لا يُسمح بقيم سالبة في المدين أو الدائن.');
    }
    if (dr.gt(0) && cr.gt(0)) {
      throw new AccountingInvariantError('لا يمكن للسطر الواحد أن يحمل قيمة مدينة ودائنة معاً.');
    }
    if (rate.lte(0)) {
      throw new AccountingInvariantError('سعر الصرف يجب أن يكون أكبر من صفر.');
    }
    totalDebit = totalDebit.plus(dr.times(rate));
    totalCredit = totalCredit.plus(cr.times(rate));
  }
  const diff = totalDebit.minus(totalCredit).abs();
  if (totalDebit.lte(0) || diff.gt(new Decimal('0.05'))) {
    throw new AccountingInvariantError(
      `القيد غير متوازن: إجمالي المدين (${totalDebit.toFixed(2)}) لا يساوي إجمالي الدائن (${totalCredit.toFixed(2)}).`
    );
  }
  return {
    totalDebit: totalDebit.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
    totalCredit: totalCredit.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
  };
}

/**
 * Verifies transaction date is inside an open accounting period & open fiscal year in PostgreSQL.
 */
export async function assertPeriodOpenInDb(
  tx: PrismaTx | PrismaClient,
  companyId: string,
  isoDate: string,
  allowOverride = false
): Promise<void> {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    throw new AccountingInvariantError('صيغة تاريخ المستند غير صالحة (YYYY-MM-DD).');
  }
  const period = await tx.accountingPeriod.findFirst({
    where: {
      companyId,
      startDate: { lte: isoDate },
      endDate: { gte: isoDate },
    },
    include: { fiscalYear: true },
  });
  if (!period) return;
  if (period.fiscalYear?.status === 'closed' && !allowOverride) {
    throw new AccountingInvariantError(
      `السنة المالية "${period.fiscalYear.name}" مقفلة بالكامل ولا يُسمح بالترحيل ضمنها.`
    );
  }
  if (period.status !== 'open' && !allowOverride) {
    throw new AccountingInvariantError(
      `الفترة المحاسبية "${period.name}" (${period.code}) بحالة "${period.status}" ولا يُسمح بالترحيل ضمنها.`
    );
  }
}
