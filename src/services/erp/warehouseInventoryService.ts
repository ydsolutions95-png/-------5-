import { PrismaClient } from '@prisma/client';
import { addDec, dec, mulDec, roundMoney, subDec, toNullableNumeric, toNumeric } from '../../core/decimalMath';
import {
  assertTenantScope,
  ConsignmentIsolationError,
  InventoryInvariantError,
  withDbTransaction,
} from '../../db/transactions';
import type { RepositoryContext } from '../../repositories/contracts';
import type {
  InventoryReservationRecord,
  InventoryWarehouse,
  OwnershipTransferRecord,
  ProductUnitConversion,
  StockCountRecord,
  WarehouseLocation,
} from '../../types/accounting';
import {
  applyOwnedStockInTx,
  applyOwnedStockOutTx,
  assertMakerCheckerIfEnabledTx,
  assertUserWarehouseAccessTx,
  ensureCommercialChartAccountsTx,
  makeId,
  nextSequenceNoTx,
  postCommercialJournalTx,
  resolveUnitConversionTx,
} from './commercialHelpers';

export class WarehouseInventoryService {
  constructor(private readonly prisma: PrismaClient) {}

  // --------------------------------------------------------------------------
  // 1. PRODUCT UNIT CONVERSIONS
  // --------------------------------------------------------------------------
  async listUnitConversions(ctx: RepositoryContext, itemId?: string): Promise<ProductUnitConversion[]> {
    const rows = await this.prisma.productUnitConversion.findMany({
      where: { companyId: ctx.companyId, ...(itemId ? { itemId } : {}) },
      orderBy: [{ itemId: 'asc' }, { conversionFactor: 'asc' }],
    });
    return rows.map((r) => ({
      id: r.id,
      companyId: r.companyId,
      itemId: r.itemId,
      unitId: r.unitId ?? undefined,
      unitName: r.unitName,
      conversionFactor: toNumeric(r.conversionFactor, 1),
      barcode: r.barcode,
      defaultPurchasePrice: toNullableNumeric(r.defaultPurchasePrice),
      defaultSalePrice: toNullableNumeric(r.defaultSalePrice),
      isDefaultPurchase: r.isDefaultPurchase,
      isDefaultSale: r.isDefaultSale,
      isActive: r.isActive,
    }));
  }

  async upsertUnitConversion(
    ctx: RepositoryContext,
    input: {
      id?: string;
      itemId: string;
      unitId?: string;
      unitName: string;
      conversionFactor: number;
      barcode?: string;
      defaultPurchasePrice?: number | null;
      defaultSalePrice?: number | null;
      isDefaultPurchase?: boolean;
      isDefaultSale?: boolean;
      isActive?: boolean;
    }
  ): Promise<ProductUnitConversion> {
    if (input.conversionFactor <= 0) {
      throw new InventoryInvariantError('معامل التحويل يجب أن يكون أكبر من صفر.');
    }
    return withDbTransaction(this.prisma, async (tx) => {
      const item = await tx.produceItem.findUnique({ where: { id: input.itemId } });
      if (!item || item.isDeleted) throw new InventoryInvariantError('الصنف غير موجود.');
      assertTenantScope(ctx.companyId, item.companyId);

      const id = input.id || makeId('puc');
      const saved = await tx.productUnitConversion.upsert({
        where: {
          companyId_itemId_unitName: {
            companyId: ctx.companyId,
            itemId: input.itemId,
            unitName: input.unitName.trim(),
          },
        },
        update: {
          unitId: input.unitId ?? null,
          conversionFactor: input.conversionFactor,
          barcode: input.barcode ?? '',
          defaultPurchasePrice: input.defaultPurchasePrice ?? null,
          defaultSalePrice: input.defaultSalePrice ?? null,
          isDefaultPurchase: Boolean(input.isDefaultPurchase),
          isDefaultSale: Boolean(input.isDefaultSale),
          isActive: input.isActive !== false,
        },
        create: {
          id,
          companyId: ctx.companyId,
          itemId: input.itemId,
          unitId: input.unitId ?? null,
          unitName: input.unitName.trim(),
          conversionFactor: input.conversionFactor,
          barcode: input.barcode ?? '',
          defaultPurchasePrice: input.defaultPurchasePrice ?? null,
          defaultSalePrice: input.defaultSalePrice ?? null,
          isDefaultPurchase: Boolean(input.isDefaultPurchase),
          isDefaultSale: Boolean(input.isDefaultSale),
          isActive: input.isActive !== false,
        },
      });
      return {
        id: saved.id,
        companyId: saved.companyId,
        itemId: saved.itemId,
        unitId: saved.unitId ?? undefined,
        unitName: saved.unitName,
        conversionFactor: toNumeric(saved.conversionFactor, 1),
        barcode: saved.barcode,
        defaultPurchasePrice: toNullableNumeric(saved.defaultPurchasePrice),
        defaultSalePrice: toNullableNumeric(saved.defaultSalePrice),
        isDefaultPurchase: saved.isDefaultPurchase,
        isDefaultSale: saved.isDefaultSale,
        isActive: saved.isActive,
      };
    });
  }

  // --------------------------------------------------------------------------
  // 2. WAREHOUSES & LOCATIONS
  // --------------------------------------------------------------------------
  async listWarehousesAndLocations(ctx: RepositoryContext): Promise<{
    warehouses: InventoryWarehouse[];
    locations: WarehouseLocation[];
    locationBalances: Array<{
      id: string;
      warehouseId: string;
      locationId: string;
      itemId: string;
      qtyOnHand: number;
      reservedQty: number;
      damagedQty: number;
    }>;
  }> {
    const [whRows, locRows, locBalRows] = await Promise.all([
      this.prisma.inventoryWarehouse.findMany({
        where: { companyId: ctx.companyId },
        orderBy: { code: 'asc' },
      }),
      this.prisma.warehouseLocation.findMany({
        where: { companyId: ctx.companyId },
        orderBy: [{ warehouseId: 'asc' }, { code: 'asc' }],
      }),
      this.prisma.ownedLocationBalance.findMany({
        where: { companyId: ctx.companyId },
      }),
    ]);

    return {
      warehouses: whRows.map((w) => ({
        id: w.id,
        companyId: w.companyId,
        branchId: w.branchId,
        code: w.code,
        name: w.name,
        managerName: w.managerName,
        address: w.address,
        warehouseType: w.warehouseType as InventoryWarehouse['warehouseType'],
        allowReceipt: w.allowReceipt,
        allowIssue: w.allowIssue,
        allowTransfer: w.allowTransfer,
        allowNegativeStock: w.allowNegativeStock,
        isActive: w.isActive,
      })),
      locations: locRows.map((l) => ({
        id: l.id,
        companyId: l.companyId,
        warehouseId: l.warehouseId,
        code: l.code,
        name: l.name,
        zoneType: l.zoneType as WarehouseLocation['zoneType'],
        isActive: l.isActive,
      })),
      locationBalances: locBalRows.map((b) => ({
        id: b.id,
        warehouseId: b.warehouseId,
        locationId: b.locationId,
        itemId: b.itemId,
        qtyOnHand: toNumeric(b.qtyOnHand),
        reservedQty: toNumeric(b.reservedQty),
        damagedQty: toNumeric(b.damagedQty),
      })),
    };
  }

  async upsertWarehouse(
    ctx: RepositoryContext,
    input: {
      id?: string;
      branchId: string;
      code: string;
      name: string;
      managerName?: string;
      address?: string;
      warehouseType?: InventoryWarehouse['warehouseType'];
      allowReceipt?: boolean;
      allowIssue?: boolean;
      allowTransfer?: boolean;
      allowNegativeStock?: boolean;
      isActive?: boolean;
    }
  ): Promise<InventoryWarehouse> {
    return withDbTransaction(this.prisma, async (tx) => {
      const branch = await tx.branch.findUnique({ where: { id: input.branchId } });
      if (!branch) throw new InventoryInvariantError('الفرع غير موجود.');
      assertTenantScope(ctx.companyId, branch.companyId);

      const id = input.id || makeId('wh');
      const saved = await tx.inventoryWarehouse.upsert({
        where: { id },
        update: {
          branchId: input.branchId,
          code: input.code.trim(),
          name: input.name.trim(),
          managerName: input.managerName ?? '',
          address: input.address ?? '',
          warehouseType: input.warehouseType ?? 'main',
          allowReceipt: input.allowReceipt !== false,
          allowIssue: input.allowIssue !== false,
          allowTransfer: input.allowTransfer !== false,
          allowNegativeStock: Boolean(input.allowNegativeStock),
          isActive: input.isActive !== false,
        },
        create: {
          id,
          companyId: ctx.companyId,
          branchId: input.branchId,
          code: input.code.trim(),
          name: input.name.trim(),
          managerName: input.managerName ?? '',
          address: input.address ?? '',
          warehouseType: input.warehouseType ?? 'main',
          allowReceipt: input.allowReceipt !== false,
          allowIssue: input.allowIssue !== false,
          allowTransfer: input.allowTransfer !== false,
          allowNegativeStock: Boolean(input.allowNegativeStock),
          isActive: input.isActive !== false,
        },
      });

      // Seed default storage & damaged locations if warehouse has none
      const locCount = await tx.warehouseLocation.count({ where: { warehouseId: saved.id } });
      if (locCount === 0) {
        await tx.warehouseLocation.createMany({
          data: [
            {
              id: makeId('loc'),
              companyId: ctx.companyId,
              warehouseId: saved.id,
              code: 'LOC-MAIN',
              name: 'منطقة التخزين الرئيسية',
              zoneType: 'storage',
              isActive: true,
            },
            {
              id: makeId('loc'),
              companyId: ctx.companyId,
              warehouseId: saved.id,
              code: 'LOC-DMG',
              name: 'منطقة التالف والمرتجعات التالفة',
              zoneType: 'damaged',
              isActive: true,
            },
          ],
        });
      }

      return {
        id: saved.id,
        companyId: saved.companyId,
        branchId: saved.branchId,
        code: saved.code,
        name: saved.name,
        managerName: saved.managerName,
        address: saved.address,
        warehouseType: saved.warehouseType as InventoryWarehouse['warehouseType'],
        allowReceipt: saved.allowReceipt,
        allowIssue: saved.allowIssue,
        allowTransfer: saved.allowTransfer,
        allowNegativeStock: saved.allowNegativeStock,
        isActive: saved.isActive,
      };
    });
  }

  async upsertLocation(
    ctx: RepositoryContext,
    input: {
      id?: string;
      warehouseId: string;
      code: string;
      name: string;
      zoneType: WarehouseLocation['zoneType'];
      isActive?: boolean;
    }
  ): Promise<WarehouseLocation> {
    return withDbTransaction(this.prisma, async (tx) => {
      const wh = await tx.inventoryWarehouse.findUnique({ where: { id: input.warehouseId } });
      if (!wh) throw new InventoryInvariantError('المستودع غير موجود.');
      assertTenantScope(ctx.companyId, wh.companyId);

      const id = input.id || makeId('loc');
      const saved = await tx.warehouseLocation.upsert({
        where: { id },
        update: {
          code: input.code.trim(),
          name: input.name.trim(),
          zoneType: input.zoneType,
          isActive: input.isActive !== false,
        },
        create: {
          id,
          companyId: ctx.companyId,
          warehouseId: input.warehouseId,
          code: input.code.trim(),
          name: input.name.trim(),
          zoneType: input.zoneType,
          isActive: input.isActive !== false,
        },
      });
      return {
        id: saved.id,
        companyId: saved.companyId,
        warehouseId: saved.warehouseId,
        code: saved.code,
        name: saved.name,
        zoneType: saved.zoneType as WarehouseLocation['zoneType'],
        isActive: saved.isActive,
      };
    });
  }

  // --------------------------------------------------------------------------
  // 3. RESERVATIONS (FOR SALES ORDERS — OWNED ONLY)
  // --------------------------------------------------------------------------
  async listReservations(ctx: RepositoryContext): Promise<InventoryReservationRecord[]> {
    const rows = await this.prisma.inventoryReservation.findMany({
      where: { companyId: ctx.companyId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      id: r.id,
      companyId: r.companyId,
      branchId: r.branchId,
      warehouseId: r.warehouseId,
      locationId: r.locationId ?? undefined,
      itemId: r.itemId,
      ownershipType: 'AGENCY_OWNED',
      salesOrderId: r.salesOrderId,
      salesOrderLineId: r.salesOrderLineId ?? undefined,
      qty: toNumeric(r.qty),
      fulfilledQty: toNumeric(r.fulfilledQty),
      status: r.status as InventoryReservationRecord['status'],
      expiresAt: r.expiresAt ?? undefined,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  // --------------------------------------------------------------------------
  // 4. PHYSICAL STOCK COUNTS & VARIANCE POSTING (OWNED vs CONSIGNMENT SEPARATED)
  // --------------------------------------------------------------------------
  async listStockCounts(ctx: RepositoryContext): Promise<StockCountRecord[]> {
    const rows = await this.prisma.stockCount.findMany({
      where: { companyId: ctx.companyId, isDeleted: false },
      include: { lines: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((c) => ({
      id: c.id,
      companyId: c.companyId,
      branchId: c.branchId,
      countNo: c.countNo,
      date: c.date,
      warehouseId: c.warehouseId,
      ownershipScope: c.ownershipScope as StockCountRecord['ownershipScope'],
      countMode: c.countMode as StockCountRecord['countMode'],
      status: c.status,
      notes: c.notes,
      journalEntryId: c.journalEntryId ?? undefined,
      createdBy: c.createdBy ?? undefined,
      approvedBy: c.approvedBy ?? undefined,
      postedBy: c.postedBy ?? undefined,
      postedAt: c.postedAt ?? undefined,
      lines: c.lines.map((l) => ({
        id: l.id,
        itemId: l.itemId,
        itemName: l.itemName,
        locationId: l.locationId ?? undefined,
        lotId: l.lotId ?? undefined,
        ownershipScope: l.ownershipScope as StockCountRecord['ownershipScope'],
        bookQty: toNumeric(l.bookQty),
        countedQty: toNullableNumeric(l.countedQty),
        varianceQty: toNumeric(l.varianceQty),
        unitCost: toNumeric(l.unitCost),
        varianceValue: toNumeric(l.varianceValue),
        reason: l.reason,
      })),
    }));
  }

  async createStockCount(
    ctx: RepositoryContext,
    input: {
      date: string;
      warehouseId: string;
      ownershipScope: 'AGENCY_OWNED' | 'FARMER_CONSIGNMENT';
      countMode?: 'full' | 'partial' | 'cycle' | 'surprise' | 'periodic';
      notes?: string;
      itemIds?: string[];
    }
  ): Promise<StockCountRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      const wh = await tx.inventoryWarehouse.findUnique({ where: { id: input.warehouseId } });
      if (!wh) throw new InventoryInvariantError('المستودع غير موجود.');
      assertTenantScope(ctx.companyId, wh.companyId, ctx.branchId, wh.branchId);
      await assertUserWarehouseAccessTx(tx, ctx, wh.id);

      const countNo = await nextSequenceNoTx(tx, ctx.companyId, 'STOCK_COUNT', 'SC', input.date);
      const countId = makeId('sc');
      const lineCreates: Array<{
        id: string;
        companyId: string;
        itemId: string;
        itemName: string;
        lotId: string | null;
        ownershipScope: string;
        bookQty: number;
        unitCost: number;
      }> = [];

      if (input.ownershipScope === 'AGENCY_OWNED') {
        const items = await tx.produceItem.findMany({
          where: {
            companyId: ctx.companyId,
            isDeleted: false,
            ...(input.itemIds?.length ? { id: { in: input.itemIds } } : {}),
          },
        });
        const balances = await tx.ownedInventoryBalance.findMany({
          where: { companyId: ctx.companyId, warehouseId: wh.id },
        });
        const balByItem = new Map(balances.map((b) => [b.itemId, b]));
        for (const it of items) {
          const b = balByItem.get(it.id);
          const bookQty = toNumeric(b?.qtyOnHand);
          if (!input.itemIds?.length && bookQty === 0) continue;
          lineCreates.push({
            id: makeId('scl'),
            companyId: ctx.companyId,
            itemId: it.id,
            itemName: it.name,
            lotId: null,
            ownershipScope: 'AGENCY_OWNED',
            bookQty,
            unitCost: toNumeric(b?.avgCost),
          });
        }
      } else {
        const lots = await tx.consignmentStockLot.findMany({
          where: {
            companyId: ctx.companyId,
            warehouseId: wh.id,
            status: 'open',
            ...(input.itemIds?.length ? { itemId: { in: input.itemIds } } : {}),
          },
          include: { item: true, supplier: true },
        });
        for (const lot of lots) {
          lineCreates.push({
            id: makeId('scl'),
            companyId: ctx.companyId,
            itemId: lot.itemId,
            itemName: `${lot.item.name} — أمانة ${lot.supplier.name} (${lot.lotCode})`,
            lotId: lot.id,
            ownershipScope: 'FARMER_CONSIGNMENT',
            bookQty: toNumeric(lot.remainingQty),
            unitCost: 0,
          });
        }
      }

      if (lineCreates.length === 0) {
        throw new InventoryInvariantError('لا توجد أرصدة مطابقة لإنشاء جلسة جرد لها في هذا المستودع.');
      }

      const created = await tx.stockCount.create({
        data: {
          id: countId,
          companyId: ctx.companyId,
          branchId: wh.branchId,
          countNo,
          date: input.date,
          warehouseId: wh.id,
          ownershipScope: input.ownershipScope,
          countMode: input.countMode ?? 'periodic',
          status: 'counting',
          notes: input.notes ?? '',
          createdBy: ctx.actorUid,
          lines: { create: lineCreates },
        },
        include: { lines: true },
      });

      return {
        id: created.id,
        companyId: created.companyId,
        branchId: created.branchId,
        countNo: created.countNo,
        date: created.date,
        warehouseId: created.warehouseId,
        ownershipScope: created.ownershipScope as StockCountRecord['ownershipScope'],
        countMode: created.countMode as StockCountRecord['countMode'],
        status: created.status,
        notes: created.notes,
        createdBy: created.createdBy ?? undefined,
        lines: created.lines.map((l) => ({
          id: l.id,
          itemId: l.itemId,
          itemName: l.itemName,
          lotId: l.lotId ?? undefined,
          ownershipScope: l.ownershipScope as StockCountRecord['ownershipScope'],
          bookQty: toNumeric(l.bookQty),
          countedQty: toNullableNumeric(l.countedQty),
          varianceQty: toNumeric(l.varianceQty),
          unitCost: toNumeric(l.unitCost),
          varianceValue: toNumeric(l.varianceValue),
          reason: l.reason,
        })),
      };
    });
  }

  async updateStockCountLines(
    ctx: RepositoryContext,
    countId: string,
    lines: Array<{ id: string; countedQty: number; reason?: string }>
  ): Promise<StockCountRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      const count = await tx.stockCount.findUnique({ where: { id: countId }, include: { lines: true } });
      if (!count || count.isDeleted) throw new InventoryInvariantError('جلسة الجرد غير موجودة.');
      assertTenantScope(ctx.companyId, count.companyId);
      if (count.status === 'posted') {
        throw new InventoryInvariantError('لا يمكن تعديل جلسة جرد مرحلة.');
      }

      const byId = new Map(lines.map((l) => [l.id, l]));
      for (const existing of count.lines) {
        const upd = byId.get(existing.id);
        if (!upd) continue;
        const varianceQty = roundMoney(subDec(upd.countedQty, toNumeric(existing.bookQty)), 4);
        const varianceValue = roundMoney(mulDec(varianceQty, toNumeric(existing.unitCost)), 2);
        await tx.stockCountLine.update({
          where: { id: existing.id },
          data: {
            countedQty: upd.countedQty,
            varianceQty,
            varianceValue,
            reason: upd.reason ?? existing.reason,
          },
        });
      }
      await tx.stockCount.update({ where: { id: countId }, data: { status: 'review' } });
      const list = await this.listStockCounts(ctx);
      return list.find((c) => c.id === countId)!;
    });
  }

  async approveAndPostStockCount(ctx: RepositoryContext, countId: string): Promise<StockCountRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      const count = await tx.stockCount.findUnique({ where: { id: countId }, include: { lines: true } });
      if (!count || count.isDeleted) throw new InventoryInvariantError('جلسة الجرد غير موجودة.');
      assertTenantScope(ctx.companyId, count.companyId);
      if (count.status === 'posted') {
        throw new InventoryInvariantError('جلسة الجرد مرحلة مسبقاً.');
      }
      await assertMakerCheckerIfEnabledTx(tx, ctx, 'اعتماد وترحيل الجرد الفعلي', count.createdBy);

      const uncounted = count.lines.filter((l) => l.countedQty === null);
      if (uncounted.length > 0) {
        throw new InventoryInvariantError('يجب إدخال الكمية الفعلية المعدودة لجميع السطور قبل الترحيل.');
      }

      let journalEntryId: string | null = null;
      if (count.ownershipScope === 'AGENCY_OWNED') {
        const coa = await ensureCommercialChartAccountsTx(tx, ctx.companyId);
        const jeLines: Array<{
          accountId: string;
          accountCode: string;
          accountName: string;
          debit: number;
          credit: number;
          description: string;
        }> = [];

        for (const l of count.lines) {
          const varianceQty = toNumeric(l.varianceQty);
          if (Math.abs(varianceQty) < 0.0001) continue;
          const unitCost = toNumeric(l.unitCost);
          if (varianceQty > 0) {
            const res = await applyOwnedStockInTx(tx, ctx, {
              warehouseId: count.warehouseId,
              itemId: l.itemId,
              movementType: 'STOCKTAKE_ADJUSTMENT',
              baseQty: varianceQty,
              unitCost,
              date: count.date,
              idempotencyKey: `sc:${count.id}:${l.id}:in`,
              referenceNo: count.countNo,
              sourceDocType: 'stock_count',
              sourceDocId: count.id,
              notes: l.reason || `فائض جرد ${count.countNo}`,
            });
            if (res.totalCost > 0) {
              jeLines.push({
                accountId: coa.inventoryAcc.id,
                accountCode: coa.inventoryAcc.code,
                accountName: coa.inventoryAcc.name,
                debit: res.totalCost,
                credit: 0,
                description: `فائض جرد: ${l.itemName} (+${varianceQty})`,
              });
              jeLines.push({
                accountId: coa.inventorySurplusRevenueAcc.id,
                accountCode: coa.inventorySurplusRevenueAcc.code,
                accountName: coa.inventorySurplusRevenueAcc.name,
                debit: 0,
                credit: res.totalCost,
                description: `إيراد فائض جرد: ${l.itemName}`,
              });
            }
          } else {
            const shortageQty = Math.abs(varianceQty);
            const res = await applyOwnedStockOutTx(tx, ctx, {
              warehouseId: count.warehouseId,
              itemId: l.itemId,
              movementType: 'STOCKTAKE_ADJUSTMENT',
              baseQty: shortageQty,
              date: count.date,
              idempotencyKey: `sc:${count.id}:${l.id}:out`,
              referenceNo: count.countNo,
              sourceDocType: 'stock_count',
              sourceDocId: count.id,
              notes: l.reason || `عجز جرد ${count.countNo}`,
              ignoreReservations: true,
            });
            if (res.valuationCostTotal > 0) {
              jeLines.push({
                accountId: coa.inventoryVarianceExpenseAcc.id,
                accountCode: coa.inventoryVarianceExpenseAcc.code,
                accountName: coa.inventoryVarianceExpenseAcc.name,
                debit: res.valuationCostTotal,
                credit: 0,
                description: `عجز جرد: ${l.itemName} (-${shortageQty})`,
              });
              jeLines.push({
                accountId: coa.inventoryAcc.id,
                accountCode: coa.inventoryAcc.code,
                accountName: coa.inventoryAcc.name,
                debit: 0,
                credit: res.valuationCostTotal,
                description: `تخفيض مخزون - عجز جرد: ${l.itemName}`,
              });
            }
          }
        }

        if (jeLines.length >= 2) {
          const je = await postCommercialJournalTx(tx, ctx, {
            idPrefix: 'je-sc',
            date: count.date,
            type: 'قيد تسوية',
            reference: count.countNo,
            description: `تسوية جرد فعلي مخزون مملوك (${count.countNo})`,
            sourceType: 'inventory',
            sourceId: count.id,
            sourceRefKey: `stock_count:${count.id}`,
            lines: jeLines,
          });
          journalEntryId = je.id;
        }
      } else {
        // FARMER_CONSIGNMENT stock count: adjusts consignment lot remaining/damaged qty ONLY; NO agency GL inventory asset!
        for (const l of count.lines) {
          const varianceQty = toNumeric(l.varianceQty);
          if (Math.abs(varianceQty) < 0.0001 || !l.lotId) continue;
          const lot = await tx.consignmentStockLot.findUnique({ where: { id: l.lotId } });
          if (!lot) continue;
          if (varianceQty < 0) {
            const shortage = Math.abs(varianceQty);
            const newDmg = roundMoney(addDec(toNumeric(lot.damagedQty), shortage), 4);
            const newRem = roundMoney(subDec(toNumeric(lot.remainingQty), shortage), 4);
            if (newRem < 0) throw new ConsignmentIsolationError('عجز الجرد يتجاوز الكمية المتبقية في لوت الأمانة.');
            await tx.consignmentStockLot.update({
              where: { id: lot.id },
              data: {
                damagedQty: newDmg,
                remainingQty: newRem,
                status: newRem === 0 ? 'closed' : lot.status,
              },
            });
            await tx.consignmentStockMovement.create({
              data: {
                id: makeId('csm'),
                companyId: ctx.companyId,
                branchId: count.branchId,
                lotId: lot.id,
                warehouseId: count.warehouseId,
                supplierId: lot.supplierId,
                itemId: lot.itemId,
                inventoryScope: 'CONSIGNMENT',
                movementType: 'CONSIGNMENT_DAMAGE',
                qty: shortage,
                remainingAfter: newRem,
                idempotencyKey: `sc-csm:${count.id}:${l.id}`,
                notes: l.reason || `عجز جرد أمانات (${count.countNo})`,
                createdBy: ctx.actorUid,
              },
            });
          } else {
            // Positive consignment physical count increase adjusts receivedQty & remainingQty evenly
            const newRec = roundMoney(addDec(toNumeric(lot.receivedQty), varianceQty), 4);
            const newRem = roundMoney(addDec(toNumeric(lot.remainingQty), varianceQty), 4);
            await tx.consignmentStockLot.update({
              where: { id: lot.id },
              data: { receivedQty: newRec, remainingQty: newRem },
            });
            await tx.consignmentStockMovement.create({
              data: {
                id: makeId('csm'),
                companyId: ctx.companyId,
                branchId: count.branchId,
                lotId: lot.id,
                warehouseId: count.warehouseId,
                supplierId: lot.supplierId,
                itemId: lot.itemId,
                inventoryScope: 'CONSIGNMENT',
                movementType: 'CONSIGNMENT_RECEIPT',
                qty: varianceQty,
                remainingAfter: newRem,
                idempotencyKey: `sc-csm:${count.id}:${l.id}`,
                notes: l.reason || `زيادة جرد أمانات (${count.countNo})`,
                createdBy: ctx.actorUid,
              },
            });
          }
        }
      }

      await tx.stockCount.update({
        where: { id: countId },
        data: {
          status: 'posted',
          approvedBy: ctx.actorUid,
          postedBy: ctx.actorUid,
          postedAt: new Date().toISOString(),
          journalEntryId,
          version: { increment: 1 },
        },
      });
      const all = await this.listStockCounts(ctx);
      return all.find((c) => c.id === countId)!;
    });
  }

  // --------------------------------------------------------------------------
  // 5. FORMAL OWNERSHIP TRANSFER DOCUMENTS (CONSIGNMENT <-> OWNED ONLY VIA DOCUMENT)
  // --------------------------------------------------------------------------
  async listOwnershipTransfers(ctx: RepositoryContext): Promise<OwnershipTransferRecord[]> {
    const rows = await this.prisma.ownershipTransfer.findMany({
      where: { companyId: ctx.companyId, isDeleted: false },
      include: { lines: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((t) => ({
      id: t.id,
      companyId: t.companyId,
      branchId: t.branchId,
      transferNo: t.transferNo,
      date: t.date,
      direction: t.direction as OwnershipTransferRecord['direction'],
      warehouseId: t.warehouseId,
      supplierId: t.supplierId ?? undefined,
      supplierName: t.supplierName ?? undefined,
      lotId: t.lotId ?? undefined,
      status: t.status,
      totalAmount: toNumeric(t.totalAmount),
      notes: t.notes,
      journalEntryId: t.journalEntryId ?? undefined,
      createdBy: t.createdBy ?? undefined,
      approvedBy: t.approvedBy ?? undefined,
      postedBy: t.postedBy ?? undefined,
      postedAt: t.postedAt ?? undefined,
      lines: t.lines.map((l) => ({
        id: l.id,
        itemId: l.itemId,
        itemName: l.itemName,
        unitName: l.unitName,
        originalQty: toNumeric(l.originalQty),
        conversionFactor: toNumeric(l.conversionFactor, 1),
        baseQty: toNumeric(l.baseQty),
        unitCost: toNumeric(l.unitCost),
        lineTotal: toNumeric(l.lineTotal),
        lotId: l.lotId ?? undefined,
        notes: l.notes,
      })),
    }));
  }

  async createOwnershipTransfer(
    ctx: RepositoryContext,
    input: {
      date: string;
      direction: 'CONSIGNMENT_TO_OWNED' | 'OWNED_TO_CONSIGNMENT';
      warehouseId: string;
      supplierId?: string;
      lotId?: string;
      notes?: string;
      lines: Array<{
        itemId: string;
        unitName?: string;
        qty: number;
        unitCost: number;
        lotId?: string;
        notes?: string;
      }>;
    }
  ): Promise<OwnershipTransferRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      const wh = await tx.inventoryWarehouse.findUnique({ where: { id: input.warehouseId } });
      if (!wh) throw new InventoryInvariantError('المستودع غير موجود.');
      assertTenantScope(ctx.companyId, wh.companyId, ctx.branchId, wh.branchId);

      let supplierName: string | null = null;
      if (input.supplierId) {
        const sup = await tx.farmerSupplier.findUnique({ where: { id: input.supplierId } });
        if (!sup || sup.isDeleted) throw new InventoryInvariantError('المورد / المزارع غير موجود.');
        assertTenantScope(ctx.companyId, sup.companyId);
        supplierName = sup.name;
      } else if (input.direction === 'CONSIGNMENT_TO_OWNED') {
        throw new ConsignmentIsolationError('يجب تحديد المزارع المالك للأمانة عند نقل ملكيتها للوكالة.');
      }

      const transferNo = await nextSequenceNoTx(tx, ctx.companyId, 'OWNERSHIP_TRANSFER', 'OT', input.date);
      let totalAmount = dec(0);
      const lineCreates = [];
      for (const l of input.lines) {
        const resolved = await resolveUnitConversionTx(tx, ctx.companyId, l.itemId, l.unitName);
        const baseQty = roundMoney(mulDec(l.qty, resolved.conversionFactor), 4);
        const lineTotal = roundMoney(mulDec(baseQty, l.unitCost), 2);
        totalAmount = totalAmount.plus(lineTotal);
        lineCreates.push({
          id: makeId('otl'),
          companyId: ctx.companyId,
          itemId: resolved.item.id,
          itemName: resolved.item.name,
          unitName: resolved.unitName,
          originalQty: l.qty,
          conversionFactor: resolved.conversionFactor,
          baseQty,
          unitCost: l.unitCost,
          lineTotal,
          lotId: l.lotId ?? input.lotId ?? null,
          notes: l.notes ?? '',
        });
      }

      const created = await tx.ownershipTransfer.create({
        data: {
          id: makeId('ot'),
          companyId: ctx.companyId,
          branchId: wh.branchId,
          transferNo,
          date: input.date,
          direction: input.direction,
          warehouseId: wh.id,
          supplierId: input.supplierId ?? null,
          supplierName,
          lotId: input.lotId ?? null,
          status: 'draft',
          totalAmount: roundMoney(totalAmount, 2),
          notes: input.notes ?? '',
          createdBy: ctx.actorUid,
          lines: { create: lineCreates },
        },
        include: { lines: true },
      });

      const list = await this.listOwnershipTransfers(ctx);
      return list.find((t) => t.id === created.id)!;
    });
  }

  async approveAndPostOwnershipTransfer(
    ctx: RepositoryContext,
    transferId: string
  ): Promise<OwnershipTransferRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      const transfer = await tx.ownershipTransfer.findUnique({
        where: { id: transferId },
        include: { lines: true },
      });
      if (!transfer || transfer.isDeleted) {
        throw new InventoryInvariantError('مستند نقل الملكية غير موجود.');
      }
      assertTenantScope(ctx.companyId, transfer.companyId);
      if (transfer.status === 'posted') {
        throw new InventoryInvariantError('مستند نقل الملكية مرحّل مسبقاً.');
      }
      await assertMakerCheckerIfEnabledTx(tx, ctx, 'اعتماد وترحيل نقل الملكية', transfer.createdBy);

      const coa = await ensureCommercialChartAccountsTx(tx, ctx.companyId);
      const jeLines: Array<{
        accountId: string;
        accountCode: string;
        accountName: string;
        partyKind?: string;
        partyId?: string | null;
        partyName?: string | null;
        debit: number;
        credit: number;
        description: string;
      }> = [];

      if (transfer.direction === 'CONSIGNMENT_TO_OWNED') {
        for (const l of transfer.lines) {
          const lotId = l.lotId || transfer.lotId;
          if (!lotId) {
            throw new ConsignmentIsolationError(`يجب تحديد لوت الأمانة للصنف "${l.itemName}" قبل الترحيل.`);
          }
          await tx.$queryRaw`SELECT id FROM "consignment_stock_lots" WHERE "id" = ${lotId} FOR UPDATE`;
          const lot = await tx.consignmentStockLot.findUnique({ where: { id: lotId } });
          if (!lot) throw new ConsignmentIsolationError('لوت الأمانة غير موجود.');
          assertTenantScope(ctx.companyId, lot.companyId);
          const baseQty = toNumeric(l.baseQty);
          const rem = toNumeric(lot.remainingQty);
          if (rem < baseQty) {
            throw new ConsignmentIsolationError(`الكمية المتبقية في لوت الأمانة (${rem}) لا تكفي لنقل ملكية (${baseQty}).`);
          }
          const lineTotal = toNumeric(l.lineTotal);
          const nextRem = roundMoney(subDec(rem, baseQty), 4);
          const nextSold = roundMoney(addDec(toNumeric(lot.soldQty), baseQty), 4);
          await tx.consignmentStockLot.update({
            where: { id: lot.id },
            data: {
              soldQty: nextSold,
              remainingQty: nextRem,
              grossSalesAmount: roundMoney(addDec(toNumeric(lot.grossSalesAmount), lineTotal), 2),
              farmerNetPayable: roundMoney(addDec(toNumeric(lot.farmerNetPayable), lineTotal), 2),
              status: nextRem === 0 ? 'closed' : lot.status,
            },
          });
          await tx.consignmentStockMovement.create({
            data: {
              id: makeId('csm'),
              companyId: ctx.companyId,
              branchId: transfer.branchId,
              lotId: lot.id,
              warehouseId: transfer.warehouseId,
              supplierId: lot.supplierId,
              itemId: l.itemId,
              inventoryScope: 'CONSIGNMENT',
              movementType: 'CONSIGNMENT_RETURN',
              qty: baseQty,
              salePrice: toNumeric(l.unitCost),
              grossAmount: lineTotal,
              farmerNetDelta: lineTotal,
              remainingAfter: nextRem,
              idempotencyKey: `ot-out:${transfer.id}:${l.id}`,
              notes: `تحويل ملكية إلى المخزون المملوك للوكالة (${transfer.transferNo})`,
              createdBy: ctx.actorUid,
            },
          });

          await applyOwnedStockInTx(tx, ctx, {
            warehouseId: transfer.warehouseId,
            itemId: l.itemId,
            movementType: 'OWNERSHIP_IN',
            baseQty,
            originalQty: toNumeric(l.originalQty),
            unitName: l.unitName,
            conversionFactor: toNumeric(l.conversionFactor, 1),
            unitCost: toNumeric(l.unitCost),
            date: transfer.date,
            idempotencyKey: `ot-in:${transfer.id}:${l.id}`,
            referenceNo: transfer.transferNo,
            sourceDocType: 'ownership_transfer',
            sourceDocId: transfer.id,
            notes: `تملك بضاعة من أمانة المزارع (${transfer.transferNo})`,
          });

          if (lineTotal > 0) {
            jeLines.push({
              accountId: coa.inventoryAcc.id,
              accountCode: coa.inventoryAcc.code,
              accountName: coa.inventoryAcc.name,
              debit: lineTotal,
              credit: 0,
              description: `إثبات تملك مخزون (${l.itemName} × ${baseQty}) - ${transfer.transferNo}`,
            });
            jeLines.push({
              accountId: coa.apSuppliersAcc.id,
              accountCode: coa.apSuppliersAcc.code,
              accountName: coa.apSuppliersAcc.name,
              partyKind: 'supplier',
              partyId: transfer.supplierId ?? lot.supplierId,
              partyName: transfer.supplierName ?? '',
              debit: 0,
              credit: lineTotal,
              description: `استحقاق المزارع مقابل نقل ملكية بضاعة (${transfer.transferNo})`,
            });
          }
        }
      } else {
        // OWNED_TO_CONSIGNMENT
        if (!transfer.supplierId) {
          throw new ConsignmentIsolationError('يجب تحديد المزارع عند التحويل إلى أمانات المزارعين.');
        }
        for (const l of transfer.lines) {
          const baseQty = toNumeric(l.baseQty);
          const out = await applyOwnedStockOutTx(tx, ctx, {
            warehouseId: transfer.warehouseId,
            itemId: l.itemId,
            movementType: 'OWNERSHIP_OUT',
            baseQty,
            originalQty: toNumeric(l.originalQty),
            unitName: l.unitName,
            conversionFactor: toNumeric(l.conversionFactor, 1),
            date: transfer.date,
            idempotencyKey: `ot-owned-out:${transfer.id}:${l.id}`,
            referenceNo: transfer.transferNo,
            sourceDocType: 'ownership_transfer',
            sourceDocId: transfer.id,
            notes: `تحويل من المخزون المملوك إلى أمانات (${transfer.transferNo})`,
          });
          await tx.consignmentStockLot.create({
            data: {
              id: makeId('cslot'),
              companyId: ctx.companyId,
              branchId: transfer.branchId,
              warehouseId: transfer.warehouseId,
              supplierId: transfer.supplierId,
              itemId: l.itemId,
              inventoryScope: 'CONSIGNMENT',
              lotCode: `${transfer.transferNo}-${l.itemId.slice(-4)}`,
              receivedDate: transfer.date,
              receivedQty: baseQty,
              remainingQty: baseQty,
              commissionRate: 5,
              status: 'open',
              createdBy: ctx.actorUid,
            },
          });
          if (out.valuationCostTotal > 0) {
            jeLines.push({
              accountId: coa.apSuppliersAcc.id,
              accountCode: coa.apSuppliersAcc.code,
              accountName: coa.apSuppliersAcc.name,
              partyKind: 'supplier',
              partyId: transfer.supplierId,
              partyName: transfer.supplierName ?? '',
              debit: out.valuationCostTotal,
              credit: 0,
              description: `تسوية نقل ملكية إلى أمانة المزارع (${transfer.transferNo})`,
            });
            jeLines.push({
              accountId: coa.inventoryAcc.id,
              accountCode: coa.inventoryAcc.code,
              accountName: coa.inventoryAcc.name,
              debit: 0,
              credit: out.valuationCostTotal,
              description: `صرف مخزون مملوك - نقل ملكية (${l.itemName})`,
            });
          }
        }
      }

      let journalEntryId: string | null = null;
      if (jeLines.length >= 2) {
        const je = await postCommercialJournalTx(tx, ctx, {
          idPrefix: 'je-ot',
          date: transfer.date,
          type: 'قيد تسوية',
          reference: transfer.transferNo,
          description: `ترحيل مستند نقل ملكية مخزنية (${transfer.transferNo})`,
          sourceType: 'inventory',
          sourceId: transfer.id,
          sourceRefKey: `ownership_transfer:${transfer.id}`,
          lines: jeLines,
        });
        journalEntryId = je.id;
      }

      await tx.ownershipTransfer.update({
        where: { id: transfer.id },
        data: {
          status: 'posted',
          approvedBy: ctx.actorUid,
          postedBy: ctx.actorUid,
          postedAt: new Date().toISOString(),
          journalEntryId,
          version: { increment: 1 },
        },
      });
      const all = await this.listOwnershipTransfers(ctx);
      return all.find((t) => t.id === transfer.id)!;
    });
  }
}
