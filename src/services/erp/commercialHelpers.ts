import { Prisma } from '@prisma/client';
import { addDec, dec, Decimal, mulDec, roundMoney, subDec, toNumeric } from '../../core/decimalMath';
import {
  AccountingInvariantError,
  assertJournalBalanced,
  assertPeriodOpenInDb,
  assertTenantScope,
  ConsignmentIsolationError,
  InventoryInvariantError,
} from '../../db/transactions';
import type { RepositoryContext } from '../../repositories/contracts';
import { mapJournalRowToDomain } from '../../repositories/prismaSeedAndMappers';
import type { JournalEntry } from '../../types/accounting';

export type PrismaTx = Prisma.TransactionClient;

export function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export async function nextSequenceNoTx(
  tx: PrismaTx,
  companyId: string,
  docType: string,
  prefix: string,
  isoDate?: string
): Promise<string> {
  const fiscalYear = (isoDate && /^\d{4}/.test(isoDate) ? isoDate.slice(0, 4) : String(new Date().getFullYear()));
  const seqId = `${companyId}-seq-${docType}-${fiscalYear}`;

  // Ensure row exists first, then lock with FOR UPDATE
  await tx.$executeRaw`
    INSERT INTO "document_sequences" ("id", "companyId", "docType", "prefix", "fiscalYear", "nextNo", "updatedAt")
    VALUES (${seqId}, ${companyId}, ${docType}, ${prefix}, ${fiscalYear}, 1, CURRENT_TIMESTAMP)
    ON CONFLICT ("companyId", "docType", "fiscalYear") DO NOTHING
  `;

  await tx.$queryRaw`
    SELECT "id" FROM "document_sequences"
    WHERE "companyId" = ${companyId} AND "docType" = ${docType} AND "fiscalYear" = ${fiscalYear}
    FOR UPDATE
  `;

  const current = await tx.documentSequence.findUniqueOrThrow({ where: { id: seqId } });
  const allocated = current.nextNo;
  await tx.documentSequence.update({
    where: { id: seqId },
    data: { nextNo: allocated + 1 },
  });
  return `${prefix}-${fiscalYear}-${String(allocated).padStart(4, '0')}`;
}

export interface CommercialCoaMap {
  inventoryAcc: { id: string; code: string; name: string };
  grniAcc: { id: string; code: string; name: string };
  damagedInvAcc: { id: string; code: string; name: string };
  arCustomersAcc: { id: string; code: string; name: string };
  apSuppliersAcc: { id: string; code: string; name: string };
  commercialRevenueAcc: { id: string; code: string; name: string };
  salesReturnContraAcc: { id: string; code: string; name: string };
  cogsAcc: { id: string; code: string; name: string };
  inventoryVarianceExpenseAcc: { id: string; code: string; name: string };
  inventorySurplusRevenueAcc: { id: string; code: string; name: string };
  cashAcc: { id: string; code: string; name: string };
  expenseClearingAcc: { id: string; code: string; name: string };
}

export async function ensureCommercialChartAccountsTx(
  tx: PrismaTx,
  companyId: string
): Promise<CommercialCoaMap> {
  const accounts = await tx.chartAccount.findMany({ where: { companyId } });
  const findOrCreate = async (
    code: string,
    name: string,
    category: string,
    nature: string,
    parentCode?: string
  ) => {
    const found = accounts.find((a) => a.code === code && !a.isGroup);
    if (found) return { id: found.id, code: found.code, name: found.name };
    const parent = parentCode ? accounts.find((a) => a.code === parentCode) : undefined;
    const created = await tx.chartAccount.create({
      data: {
        id: `${companyId}-coa-${code}`,
        companyId,
        code,
        name,
        parentId: parent?.id ?? null,
        category,
        nature,
        isGroup: false,
        isSystem: true,
        openingBalance: 0,
      },
    });
    accounts.push(created);
    return { id: created.id, code: created.code, name: created.name };
  };

  const inventoryAcc = await findOrCreate('110401', 'المخزون المملوك للوكالة', 'أصول', 'مدين', '11');
  const grniAcc = await findOrCreate('110402', 'بضاعة مستلمة غير مفوترة (GRNI)', 'التزامات', 'دائن', '21');
  const damagedInvAcc = await findOrCreate('110403', 'مخزون تالف وغير صالح للبيع', 'أصول', 'مدين', '11');

  const arRow =
    accounts.find((a) => a.linkedEntity === 'customers' && !a.isGroup) ??
    accounts.find((a) => a.code === '110201' && !a.isGroup);
  const arCustomersAcc = arRow
    ? { id: arRow.id, code: arRow.code, name: arRow.name }
    : await findOrCreate('110201', 'ذمم العملاء التجارية', 'أصول', 'مدين', '11');

  const apRow =
    accounts.find((a) => a.linkedEntity === 'suppliers' && !a.isGroup) ??
    accounts.find((a) => a.code === '210101' && !a.isGroup) ??
    accounts.find((a) => a.code === '210201' && !a.isGroup);
  const apSuppliersAcc = apRow
    ? { id: apRow.id, code: apRow.code, name: apRow.name }
    : await findOrCreate('210201', 'ذمم الموردين والمشتريات التجارية', 'التزامات', 'دائن', '21');

  const commercialRevenueAcc = await findOrCreate('4103', 'إيرادات مبيعات المخزون المملوك', 'إيرادات', 'دائن', '4');
  const salesReturnContraAcc = await findOrCreate('4104', 'مردودات ومسموحات المبيعات التجارية', 'إيرادات', 'مدين', '4');
  const inventorySurplusRevenueAcc = await findOrCreate('4202', 'فائض جرد المخزون المملوك', 'إيرادات', 'دائن', '4');
  const cogsAcc = await findOrCreate('5103', 'تكلفة البضاعة المباعة - المخزون المملوك', 'مصروفات', 'مدين', '5');
  const inventoryVarianceExpenseAcc = await findOrCreate('5104', 'عجز وتلف وفروقات المخزون', 'مصروفات', 'مدين', '5');
  const expenseClearingAcc = await findOrCreate('210205', 'مصروفات شراء ومناولة مستحقة', 'التزامات', 'دائن', '21');

  const cashRow =
    accounts.find((a) => a.code === '110101' && !a.isGroup) ??
    accounts.find((a) => a.linkedEntity === 'cashboxes' && !a.isGroup);
  const cashAcc = cashRow
    ? { id: cashRow.id, code: cashRow.code, name: cashRow.name }
    : await findOrCreate('110101', 'الصندوق الرئيسي للوكالة', 'أصول', 'مدين', '11');

  return {
    inventoryAcc,
    grniAcc,
    damagedInvAcc,
    arCustomersAcc,
    apSuppliersAcc,
    commercialRevenueAcc,
    salesReturnContraAcc,
    cogsAcc,
    inventoryVarianceExpenseAcc,
    inventorySurplusRevenueAcc,
    cashAcc,
    expenseClearingAcc,
  };
}

export async function resolveCashboxChartAccountTx(
  tx: PrismaTx,
  companyId: string,
  cashboxId?: string | null,
  fallbackCashAcc?: { id: string; code: string; name: string }
): Promise<{ id: string; code: string; name: string }> {
  if (cashboxId) {
    const cb = await tx.cashbox.findUnique({ where: { id: cashboxId } });
    if (cb) {
      assertTenantScope(companyId, cb.companyId);
      if (cb.chartAccountId) {
        const acc = await tx.chartAccount.findUnique({ where: { id: cb.chartAccountId } });
        if (acc && !acc.isGroup) {
          return { id: acc.id, code: acc.code, name: acc.name };
        }
      }
    }
  }
  if (fallbackCashAcc) return fallbackCashAcc;
  const coa = await ensureCommercialChartAccountsTx(tx, companyId);
  return coa.cashAcc;
}

export async function postCommercialJournalTx(
  tx: PrismaTx,
  ctx: RepositoryContext,
  params: {
    idPrefix: string;
    date: string;
    type: string;
    reference: string;
    description: string;
    sourceType: string;
    sourceId: string;
    sourceRefKey: string;
    currencyCode?: string;
    exchangeRate?: number;
    lines: Array<{
      accountId: string;
      accountCode: string;
      accountName: string;
      partyKind?: string;
      partyId?: string | null;
      partyName?: string | null;
      debit: number;
      credit: number;
      description: string;
    }>;
  }
): Promise<JournalEntry> {
  const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
  const allowClosedOverride = Boolean(ctx.permissions?.includes('override.closed_period'));
  if (settings?.enforceClosedPeriod !== false) {
    await assertPeriodOpenInDb(tx, ctx.companyId, params.date, allowClosedOverride);
  }

  const cleanLines = params.lines.filter((l) => roundMoney(l.debit, 2) > 0 || roundMoney(l.credit, 2) > 0);
  assertJournalBalanced(cleanLines);

  const maxRow = await tx.journalEntry.aggregate({
    where: { companyId: ctx.companyId },
    _max: { entryNo: true },
  });
  const entryNo = (maxRow._max.entryNo ?? 1000) + 1;
  const jeId = makeId(params.idPrefix);
  const nowIso = new Date().toISOString();
  const rate = params.exchangeRate && params.exchangeRate > 0 ? params.exchangeRate : 1;

  const created = await tx.journalEntry.create({
    data: {
      id: jeId,
      companyId: ctx.companyId,
      branchId: ctx.branchId ?? null,
      centerId: ctx.centerId ?? null,
      entryNo,
      date: params.date,
      type: params.type,
      currencyCode: params.currencyCode || 'YER',
      exchangeRate: rate,
      reference: params.reference,
      description: params.description,
      isPosted: true,
      lifecycleStatus: 'posted',
      sourceType: params.sourceType,
      sourceId: params.sourceId,
      sourceRefKey: params.sourceRefKey,
      createdBy: ctx.actorUid,
      reviewedBy: ctx.actorName,
      reviewedAt: nowIso,
      approvedBy: ctx.actorName,
      approvedAt: nowIso,
      postedBy: ctx.actorUid,
      postedAt: nowIso,
      lines: {
        create: cleanLines.map((l, idx) => ({
          id: `${jeId}-l-${idx + 1}`,
          companyId: ctx.companyId,
          accountId: l.accountId,
          accountCode: l.accountCode,
          accountName: l.accountName,
          partyKind: l.partyKind ?? 'none',
          partyId: l.partyId ?? null,
          partyName: l.partyName ?? null,
          currencyCode: params.currencyCode || 'YER',
          exchangeRate: rate,
          debit: roundMoney(l.debit, 2),
          credit: roundMoney(l.credit, 2),
          description: l.description,
        })),
      },
    },
    include: { lines: true },
  });

  return mapJournalRowToDomain(created);
}

export async function assertMakerCheckerIfEnabledTx(
  tx: PrismaTx,
  ctx: RepositoryContext,
  actionLabel: string,
  creatorUid?: string | null
): Promise<void> {
  if (!creatorUid || creatorUid !== ctx.actorUid) return;
  if (ctx.actorRole === 'super_admin') return;
  const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
  if (settings?.enforceMakerChecker) {
    throw new AccountingInvariantError(
      `سياسة فصل المهام (SoD): لا يُسمح لمنشئ المستند تنفيذ "${actionLabel}" على نفس المستند.`,
      403
    );
  }
}

export async function assertUserWarehouseAccessTx(
  tx: PrismaTx,
  ctx: RepositoryContext,
  warehouseId: string
): Promise<void> {
  if (ctx.actorRole === 'super_admin' || ctx.actorRole === 'agency_manager' || ctx.actorRole === 'company_manager') {
    return;
  }
  const user = await tx.erpUser.findUnique({ where: { uid: ctx.actorUid } });
  if (!user || !Array.isArray(user.allowedWarehouseIds) || user.allowedWarehouseIds.length === 0) {
    return;
  }
  const allowed = user.allowedWarehouseIds.map((id) => String(id));
  if (!allowed.includes(warehouseId)) {
    throw new AccountingInvariantError(
      `مرفوض: المستخدم غير مخول للوصول إلى هذا المستودع (${warehouseId}).`,
      403
    );
  }
}

export async function resolveUnitConversionTx(
  tx: PrismaTx,
  companyId: string,
  itemId: string,
  requestedUnitName?: string
): Promise<{ unitName: string; conversionFactor: number; item: { id: string; name: string; defaultUnit: string; valuationPolicy: string } }> {
  const item = await tx.produceItem.findUnique({
    where: { id: itemId },
    include: { unitConversions: true },
  });
  if (!item || item.isDeleted) {
    throw new InventoryInvariantError(`الصنف (${itemId}) غير موجود أو محذوف.`);
  }
  assertTenantScope(companyId, item.companyId);

  const unitName = (requestedUnitName || item.defaultUnit || 'وحدة').trim();
  if (unitName === item.defaultUnit) {
    return {
      unitName,
      conversionFactor: 1,
      item: {
        id: item.id,
        name: item.name,
        defaultUnit: item.defaultUnit,
        valuationPolicy: item.valuationPolicy || 'FIFO',
      },
    };
  }

  const matchedConv = item.unitConversions.find(
    (u) => u.isActive && u.unitName.trim().toLowerCase() === unitName.toLowerCase()
  );
  if (matchedConv) {
    const factor = toNumeric(matchedConv.conversionFactor, 1);
    if (factor <= 0) {
      throw new InventoryInvariantError(`معامل التحويل للوحدة "${unitName}" غير صالح.`);
    }
    return {
      unitName: matchedConv.unitName,
      conversionFactor: factor,
      item: {
        id: item.id,
        name: item.name,
        defaultUnit: item.defaultUnit,
        valuationPolicy: item.valuationPolicy || 'FIFO',
      },
    };
  }

  // Fallback to conversionFactor = 1 if unit matches measure_units directly as default equivalent
  return {
    unitName,
    conversionFactor: 1,
    item: {
      id: item.id,
      name: item.name,
      defaultUnit: item.defaultUnit,
      valuationPolicy: item.valuationPolicy || 'FIFO',
    },
  };
}

export async function syncItemOwnedAggregatesTx(
  tx: PrismaTx,
  companyId: string,
  itemId: string
): Promise<void> {
  const allBals = await tx.ownedInventoryBalance.findMany({
    where: { companyId, itemId },
  });
  let sumQty = dec(0);
  let sumVal = dec(0);
  for (const b of allBals) {
    sumQty = sumQty.plus(dec(b.qtyOnHand));
    sumVal = sumVal.plus(dec(b.totalCostValue));
  }
  const qtyNum = roundMoney(sumQty, 4);
  const avgNum = qtyNum > 0 ? roundMoney(sumVal.dividedBy(sumQty), 4) : 0;
  await tx.produceItem.update({
    where: { id: itemId },
    data: {
      ownedStockQty: qtyNum,
      ownedAvgCost: avgNum,
    },
  });
}

export async function applyOwnedStockInTx(
  tx: PrismaTx,
  ctx: RepositoryContext,
  input: {
    warehouseId: string;
    locationId?: string | null;
    itemId: string;
    movementType: string;
    baseQty: number;
    originalQty?: number;
    unitName?: string;
    conversionFactor?: number;
    unitCost: number;
    date: string;
    idempotencyKey: string;
    referenceNo?: string;
    sourceDocType?: string;
    sourceDocId?: string;
    purchaseInvoiceId?: string;
    batchNo?: string | null;
    expiryDate?: string | null;
    journalEntryId?: string | null;
    notes?: string;
    isDamagedLocation?: boolean;
  }
): Promise<{ movementId: string; totalCost: number; balanceQtyAfter: number; avgCostAfter: number; costLayerId: string }> {
  if (input.baseQty <= 0) {
    throw new InventoryInvariantError('الكمية الواردة للمخزون المملوك يجب أن تكون أكبر من صفر.');
  }
  const warehouse = await tx.inventoryWarehouse.findUnique({ where: { id: input.warehouseId } });
  if (!warehouse || !warehouse.isActive) {
    throw new InventoryInvariantError('المستودع غير موجود أو متوقف.');
  }
  assertTenantScope(ctx.companyId, warehouse.companyId, ctx.branchId, warehouse.branchId);
  if (!warehouse.allowReceipt) {
    throw new InventoryInvariantError(`المستودع "${warehouse.name}" لا يسمح باستلام بضائع.`);
  }

  const dup = await tx.ownedInventoryMovement.findUnique({
    where: { companyId_idempotencyKey: { companyId: ctx.companyId, idempotencyKey: input.idempotencyKey } },
  });
  if (dup) {
    return {
      movementId: dup.id,
      totalCost: toNumeric(dup.totalCost),
      balanceQtyAfter: toNumeric(dup.balanceQtyAfter),
      avgCostAfter: toNumeric(dup.avgCostAfter),
      costLayerId: `oicl-${dup.id}`,
    };
  }

  await tx.$queryRaw`
    SELECT id FROM "owned_inventory_balances"
    WHERE "companyId" = ${ctx.companyId} AND "warehouseId" = ${input.warehouseId} AND "itemId" = ${input.itemId}
    FOR UPDATE
  `;

  const bal = await tx.ownedInventoryBalance.findUnique({
    where: { companyId_warehouseId_itemId: { companyId: ctx.companyId, warehouseId: input.warehouseId, itemId: input.itemId } },
  });

  const currentQty = toNumeric(bal?.qtyOnHand);
  const currentVal = toNumeric(bal?.totalCostValue);
  const currentDamaged = toNumeric(bal?.damagedQty);
  const currentAvg = toNumeric(bal?.avgCost);
  const effCost = input.unitCost >= 0 ? input.unitCost : currentAvg;
  const moveTotalCost = roundMoney(mulDec(input.baseQty, effCost), 2);
  const nextQty = roundMoney(addDec(currentQty, input.baseQty), 4);
  const nextVal = roundMoney(addDec(currentVal, moveTotalCost), 2);
  const nextAvg = nextQty > 0 ? roundMoney(dec(nextVal).dividedBy(nextQty), 4) : 0;
  const nextDamaged = input.isDamagedLocation ? roundMoney(addDec(currentDamaged, input.baseQty), 4) : currentDamaged;

  await tx.ownedInventoryBalance.upsert({
    where: { companyId_warehouseId_itemId: { companyId: ctx.companyId, warehouseId: input.warehouseId, itemId: input.itemId } },
    update: {
      qtyOnHand: nextQty,
      damagedQty: nextDamaged,
      avgCost: nextAvg,
      totalCostValue: nextVal,
    },
    create: {
      id: `oib-${input.warehouseId}-${input.itemId}`,
      companyId: ctx.companyId,
      warehouseId: input.warehouseId,
      itemId: input.itemId,
      inventoryScope: 'OWNED',
      qtyOnHand: nextQty,
      damagedQty: nextDamaged,
      avgCost: nextAvg,
      totalCostValue: nextVal,
    },
  });

  if (input.locationId) {
    const loc = await tx.warehouseLocation.findUnique({ where: { id: input.locationId } });
    if (!loc || loc.warehouseId !== input.warehouseId) {
      throw new InventoryInvariantError('موقع التخزين المحدد لا يتبع المستودع المختار.');
    }
    const existingLocBal = await tx.ownedLocationBalance.findUnique({
      where: {
        companyId_warehouseId_locationId_itemId: {
          companyId: ctx.companyId,
          warehouseId: input.warehouseId,
          locationId: input.locationId,
          itemId: input.itemId,
        },
      },
    });
    const locDamagedDelta = input.isDamagedLocation || loc.zoneType === 'damaged' ? input.baseQty : 0;
    await tx.ownedLocationBalance.upsert({
      where: {
        companyId_warehouseId_locationId_itemId: {
          companyId: ctx.companyId,
          warehouseId: input.warehouseId,
          locationId: input.locationId,
          itemId: input.itemId,
        },
      },
      update: {
        qtyOnHand: roundMoney(addDec(existingLocBal?.qtyOnHand ?? 0, input.baseQty), 4),
        damagedQty: roundMoney(addDec(existingLocBal?.damagedQty ?? 0, locDamagedDelta), 4),
      },
      create: {
        id: makeId('olb'),
        companyId: ctx.companyId,
        warehouseId: input.warehouseId,
        locationId: input.locationId,
        itemId: input.itemId,
        qtyOnHand: input.baseQty,
        damagedQty: locDamagedDelta,
      },
    });
  }

  const moveId = makeId('oim');
  const layerId = `oicl-${moveId}`;
  if (!input.isDamagedLocation) {
    await tx.ownedInventoryCostLayer.create({
      data: {
        id: layerId,
        companyId: ctx.companyId,
        warehouseId: input.warehouseId,
        locationId: input.locationId ?? null,
        itemId: input.itemId,
        receiptMovementId: moveId,
        purchaseInvoiceId: input.purchaseInvoiceId ?? null,
        batchNo: input.batchNo ?? null,
        expiryDate: input.expiryDate ?? null,
        receivedDate: input.date,
        unitCost: effCost,
        originalQty: input.baseQty,
        remainingQty: input.baseQty,
      },
    });
  }

  await tx.ownedInventoryMovement.create({
    data: {
      id: moveId,
      companyId: ctx.companyId,
      branchId: warehouse.branchId,
      warehouseId: input.warehouseId,
      locationId: input.locationId ?? null,
      itemId: input.itemId,
      inventoryScope: 'OWNED',
      ownershipType: 'AGENCY_OWNED',
      movementType: input.movementType,
      direction: 'IN',
      qty: input.baseQty,
      unitName: input.unitName ?? null,
      originalQty: input.originalQty ?? input.baseQty,
      conversionFactor: input.conversionFactor ?? 1,
      unitCost: effCost,
      totalCost: moveTotalCost,
      fifoCostTotal: moveTotalCost,
      valuationMethod: 'MWAC+FIFO',
      balanceQtyAfter: nextQty,
      avgCostAfter: nextAvg,
      idempotencyKey: input.idempotencyKey,
      referenceNo: input.referenceNo ?? '',
      sourceDocType: input.sourceDocType ?? null,
      sourceDocId: input.sourceDocId ?? null,
      batchNo: input.batchNo ?? null,
      expiryDate: input.expiryDate ?? null,
      journalEntryId: input.journalEntryId ?? null,
      notes: input.notes ?? '',
      createdBy: ctx.actorUid,
    },
  });

  await syncItemOwnedAggregatesTx(tx, ctx.companyId, input.itemId);
  return { movementId: moveId, totalCost: moveTotalCost, balanceQtyAfter: nextQty, avgCostAfter: nextAvg, costLayerId: layerId };
}

export async function applyOwnedStockOutTx(
  tx: PrismaTx,
  ctx: RepositoryContext,
  input: {
    warehouseId: string;
    locationId?: string | null;
    itemId: string;
    movementType: string;
    baseQty: number;
    originalQty?: number;
    unitName?: string;
    conversionFactor?: number;
    date: string;
    idempotencyKey: string;
    referenceNo?: string;
    sourceDocType?: string;
    sourceDocId?: string;
    journalEntryId?: string | null;
    notes?: string;
    consumeReservationId?: string;
    ignoreReservations?: boolean;
    ownershipScope?: string;
  }
): Promise<{ movementId: string; fifoCostTotal: number; mwacCostTotal: number; valuationCostTotal: number; unitCogs: number; balanceQtyAfter: number }> {
  if (input.ownershipScope === 'CONSIGNMENT' || input.ownershipScope === 'FARMER_CONSIGNMENT') {
    throw new ConsignmentIsolationError('مرفوض: لا يجوز صرف بضاعة من مخزون الأمانات ضمن عمليات المخزون المملوك للوكالة.');
  }
  if (input.baseQty <= 0) {
    throw new InventoryInvariantError('الكمية المنصرفة يجب أن تكون أكبر من صفر.');
  }

  const warehouse = await tx.inventoryWarehouse.findUnique({ where: { id: input.warehouseId } });
  if (!warehouse || !warehouse.isActive) {
    throw new InventoryInvariantError('المستودع غير موجود أو متوقف.');
  }
  assertTenantScope(ctx.companyId, warehouse.companyId, ctx.branchId, warehouse.branchId);
  if (!warehouse.allowIssue) {
    throw new InventoryInvariantError(`المستودع "${warehouse.name}" لا يسمح بصرف بضائع.`);
  }

  const item = await tx.produceItem.findUnique({ where: { id: input.itemId } });
  if (!item || item.isDeleted) {
    throw new InventoryInvariantError('الصنف غير موجود.');
  }

  const dup = await tx.ownedInventoryMovement.findUnique({
    where: { companyId_idempotencyKey: { companyId: ctx.companyId, idempotencyKey: input.idempotencyKey } },
  });
  if (dup) {
    const qty = toNumeric(dup.qty);
    const valCost = toNumeric(dup.fifoCostTotal) > 0 ? toNumeric(dup.fifoCostTotal) : toNumeric(dup.totalCost);
    return {
      movementId: dup.id,
      fifoCostTotal: toNumeric(dup.fifoCostTotal),
      mwacCostTotal: toNumeric(dup.totalCost),
      valuationCostTotal: valCost,
      unitCogs: qty > 0 ? roundMoney(dec(valCost).dividedBy(qty), 4) : 0,
      balanceQtyAfter: toNumeric(dup.balanceQtyAfter),
    };
  }

  await tx.$queryRaw`
    SELECT id FROM "owned_inventory_balances"
    WHERE "companyId" = ${ctx.companyId} AND "warehouseId" = ${input.warehouseId} AND "itemId" = ${input.itemId}
    FOR UPDATE
  `;
  await tx.$queryRaw`
    SELECT id FROM "owned_inventory_cost_layers"
    WHERE "companyId" = ${ctx.companyId} AND "warehouseId" = ${input.warehouseId} AND "itemId" = ${input.itemId} AND "remainingQty" > 0
    FOR UPDATE
  `;

  const bal = await tx.ownedInventoryBalance.findUnique({
    where: { companyId_warehouseId_itemId: { companyId: ctx.companyId, warehouseId: input.warehouseId, itemId: input.itemId } },
  });

  const qtyOnHand = toNumeric(bal?.qtyOnHand);
  const reservedQty = toNumeric(bal?.reservedQty);
  const damagedQty = toNumeric(bal?.damagedQty);
  const nonSellableQty = toNumeric(bal?.nonSellableQty);
  const currentAvg = toNumeric(bal?.avgCost);
  const currentVal = toNumeric(bal?.totalCostValue);

  let releaseFromReserved = 0;
  if (input.consumeReservationId) {
    const resRow = await tx.inventoryReservation.findUnique({ where: { id: input.consumeReservationId } });
    if (resRow && resRow.status === 'active') {
      const remRes = Math.max(0, subDec(toNumeric(resRow.qty), toNumeric(resRow.fulfilledQty)).toNumber());
      releaseFromReserved = Math.min(input.baseQty, remRes);
      const newFulfilled = roundMoney(addDec(toNumeric(resRow.fulfilledQty), releaseFromReserved), 4);
      await tx.inventoryReservation.update({
        where: { id: resRow.id },
        data: {
          fulfilledQty: newFulfilled,
          status: newFulfilled >= toNumeric(resRow.qty) ? 'fulfilled' : 'active',
        },
      });
    }
  }

  const sellablePool = Math.max(
    0,
    roundMoney(dec(qtyOnHand).minus(damagedQty).minus(nonSellableQty).minus(Math.max(0, reservedQty - releaseFromReserved)), 4)
  );

  const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
  const userRow = await tx.erpUser.findUnique({ where: { uid: ctx.actorUid } });
  const canNegative =
    warehouse.allowNegativeStock ||
    (Boolean(settings?.allowNegativeCommercialStock) && Boolean(userRow?.allowNegativeStockOverride));

  if (!canNegative && (qtyOnHand < input.baseQty || (!input.ignoreReservations && sellablePool < input.baseQty))) {
    throw new InventoryInvariantError(
      `الرصيد المتاح للصرف من الصنف "${item.name}" في مستودع "${warehouse.name}" (${sellablePool}) أقل من المطلوب (${input.baseQty}). الرصيد الفعلي: ${qtyOnHand}، المحجوز: ${reservedQty}.`
    );
  }

  // Deplete FIFO layers oldest-first
  const layers = await tx.ownedInventoryCostLayer.findMany({
    where: {
      companyId: ctx.companyId,
      warehouseId: input.warehouseId,
      itemId: input.itemId,
      remainingQty: { gt: 0 },
    },
    orderBy: [{ receivedDate: 'asc' }, { createdAt: 'asc' }],
  });

  let qtyLeft = dec(input.baseQty);
  let fifoDec = dec(0);
  for (const layer of layers) {
    if (qtyLeft.lte(0)) break;
    const avail = dec(layer.remainingQty);
    const take = Decimal.min(qtyLeft, avail);
    fifoDec = fifoDec.plus(take.times(dec(layer.unitCost)));
    await tx.ownedInventoryCostLayer.update({
      where: { id: layer.id },
      data: { remainingQty: avail.minus(take).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toNumber() },
    });
    qtyLeft = qtyLeft.minus(take);
  }
  if (qtyLeft.gt(0)) {
    fifoDec = fifoDec.plus(qtyLeft.times(dec(currentAvg)));
  }

  const fifoCostTotal = roundMoney(fifoDec, 2);
  const mwacCostTotal = roundMoney(mulDec(input.baseQty, currentAvg), 2);
  const policy = item.valuationPolicy === 'MWAC' ? 'MWAC' : 'FIFO';
  const valuationCostTotal = policy === 'MWAC' ? mwacCostTotal : (fifoCostTotal > 0 ? fifoCostTotal : mwacCostTotal);
  const unitCogs = input.baseQty > 0 ? roundMoney(dec(valuationCostTotal).dividedBy(input.baseQty), 4) : currentAvg;

  const nextQty = roundMoney(subDec(qtyOnHand, input.baseQty), 4);
  const nextReserved = roundMoney(Math.max(0, subDec(reservedQty, releaseFromReserved).toNumber()), 4);
  const nextVal = roundMoney(Decimal.max(0, subDec(currentVal, valuationCostTotal)), 2);
  const nextAvg = nextQty > 0 ? roundMoney(dec(nextVal).dividedBy(nextQty), 4) : 0;

  await tx.ownedInventoryBalance.upsert({
    where: { companyId_warehouseId_itemId: { companyId: ctx.companyId, warehouseId: input.warehouseId, itemId: input.itemId } },
    update: {
      qtyOnHand: nextQty,
      reservedQty: nextReserved,
      avgCost: nextAvg,
      totalCostValue: nextVal,
    },
    create: {
      id: `oib-${input.warehouseId}-${input.itemId}`,
      companyId: ctx.companyId,
      warehouseId: input.warehouseId,
      itemId: input.itemId,
      inventoryScope: 'OWNED',
      qtyOnHand: nextQty,
      reservedQty: nextReserved,
      avgCost: nextAvg,
      totalCostValue: nextVal,
    },
  });

  if (input.locationId) {
    const locBal = await tx.ownedLocationBalance.findUnique({
      where: {
        companyId_warehouseId_locationId_itemId: {
          companyId: ctx.companyId,
          warehouseId: input.warehouseId,
          locationId: input.locationId,
          itemId: input.itemId,
        },
      },
    });
    if (locBal) {
      await tx.ownedLocationBalance.update({
        where: { id: locBal.id },
        data: { qtyOnHand: roundMoney(Math.max(0, subDec(toNumeric(locBal.qtyOnHand), input.baseQty).toNumber()), 4) },
      });
    }
  }

  const moveId = makeId('oim');
  await tx.ownedInventoryMovement.create({
    data: {
      id: moveId,
      companyId: ctx.companyId,
      branchId: warehouse.branchId,
      warehouseId: input.warehouseId,
      locationId: input.locationId ?? null,
      itemId: input.itemId,
      inventoryScope: 'OWNED',
      ownershipType: 'AGENCY_OWNED',
      movementType: input.movementType,
      direction: 'OUT',
      qty: input.baseQty,
      unitName: input.unitName ?? null,
      originalQty: input.originalQty ?? input.baseQty,
      conversionFactor: input.conversionFactor ?? 1,
      unitCost: unitCogs,
      totalCost: mwacCostTotal,
      fifoCostTotal,
      valuationMethod: `${policy}+MWAC`,
      balanceQtyAfter: nextQty,
      avgCostAfter: nextAvg,
      idempotencyKey: input.idempotencyKey,
      referenceNo: input.referenceNo ?? '',
      sourceDocType: input.sourceDocType ?? null,
      sourceDocId: input.sourceDocId ?? null,
      journalEntryId: input.journalEntryId ?? null,
      notes: input.notes ?? '',
      createdBy: ctx.actorUid,
    },
  });

  await syncItemOwnedAggregatesTx(tx, ctx.companyId, input.itemId);
  return { movementId: moveId, fifoCostTotal, mwacCostTotal, valuationCostTotal, unitCogs, balanceQtyAfter: nextQty };
}
