import { PrismaClient } from '@prisma/client';
import { addDec, dec, mulDec, roundMoney, subDec, toNumeric } from '../../core/decimalMath';
import {
  AccountingInvariantError,
  assertTenantScope,
  InventoryInvariantError,
  withDbTransaction,
} from '../../db/transactions';
import type { RepositoryContext } from '../../repositories/contracts';
import type {
  CommercialSalesInvoiceRecord,
  SalesDeliveryRecord,
  SalesOrderRecord,
  SalesQuotationRecord,
  SalesReturnRecord,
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
  resolveCashboxChartAccountTx,
  resolveUnitConversionTx,
} from './commercialHelpers';

function mapQuotation(q: any): SalesQuotationRecord {
  return {
    id: q.id,
    companyId: q.companyId,
    branchId: q.branchId,
    quotationNo: q.quotationNo,
    date: q.date,
    validUntil: q.validUntil ?? undefined,
    customerId: q.customerId,
    customerName: q.customerName,
    warehouseId: q.warehouseId,
    currencyCode: q.currencyCode,
    exchangeRate: toNumeric(q.exchangeRate, 1),
    subtotal: toNumeric(q.subtotal),
    discountTotal: toNumeric(q.discountTotal),
    taxTotal: toNumeric(q.taxTotal),
    netTotal: toNumeric(q.netTotal),
    status: q.status,
    notes: q.notes,
    lines: (q.lines ?? []).map((l: any) => ({
      id: l.id,
      itemId: l.itemId,
      itemName: l.itemName,
      unitName: l.unitName,
      qty: toNumeric(l.qty),
      conversionFactor: toNumeric(l.conversionFactor, 1),
      baseQty: toNumeric(l.baseQty),
      unitPrice: toNumeric(l.unitPrice),
      discountAmount: toNumeric(l.discountAmount),
      taxAmount: toNumeric(l.taxAmount),
      lineTotal: toNumeric(l.lineTotal),
    })),
  };
}

function mapSalesOrder(o: any): SalesOrderRecord {
  return {
    id: o.id,
    companyId: o.companyId,
    branchId: o.branchId,
    orderNo: o.orderNo,
    date: o.date,
    deliveryDate: o.deliveryDate ?? undefined,
    customerId: o.customerId,
    customerName: o.customerName,
    warehouseId: o.warehouseId,
    quotationId: o.quotationId ?? undefined,
    currencyCode: o.currencyCode,
    exchangeRate: toNumeric(o.exchangeRate, 1),
    paymentTerms: o.paymentTerms,
    subtotal: toNumeric(o.subtotal),
    discountTotal: toNumeric(o.discountTotal),
    taxTotal: toNumeric(o.taxTotal),
    netTotal: toNumeric(o.netTotal),
    status: o.status,
    notes: o.notes,
    lines: (o.lines ?? []).map((l: any) => ({
      id: l.id,
      itemId: l.itemId,
      itemName: l.itemName,
      locationId: l.locationId ?? undefined,
      unitName: l.unitName,
      qty: toNumeric(l.qty),
      conversionFactor: toNumeric(l.conversionFactor, 1),
      baseQty: toNumeric(l.baseQty),
      unitPrice: toNumeric(l.unitPrice),
      discountAmount: toNumeric(l.discountAmount),
      taxAmount: toNumeric(l.taxAmount),
      lineTotal: toNumeric(l.lineTotal),
      reservedBaseQty: toNumeric(l.reservedBaseQty),
      deliveredBaseQty: toNumeric(l.deliveredBaseQty),
      invoicedBaseQty: toNumeric(l.invoicedBaseQty),
    })),
  };
}

function mapDelivery(d: any): SalesDeliveryRecord {
  return {
    id: d.id,
    companyId: d.companyId,
    branchId: d.branchId,
    deliveryNo: d.deliveryNo,
    date: d.date,
    customerId: d.customerId,
    customerName: d.customerName,
    warehouseId: d.warehouseId,
    salesOrderId: d.salesOrderId ?? undefined,
    driverName: d.driverName,
    status: d.status,
    isPosted: d.isPosted,
    totalCogs: toNumeric(d.totalCogs),
    journalEntryId: d.journalEntryId ?? undefined,
    notes: d.notes,
    lines: (d.lines ?? []).map((l: any) => ({
      id: l.id,
      salesOrderLineId: l.salesOrderLineId ?? undefined,
      itemId: l.itemId,
      itemName: l.itemName,
      locationId: l.locationId ?? undefined,
      unitName: l.unitName,
      qty: toNumeric(l.qty),
      conversionFactor: toNumeric(l.conversionFactor, 1),
      baseQty: toNumeric(l.baseQty),
      unitCogs: toNumeric(l.unitCogs),
      lineCogsTotal: toNumeric(l.lineCogsTotal),
      batchNo: l.batchNo ?? undefined,
      expiryDate: l.expiryDate ?? undefined,
    })),
  };
}

function mapCommercialInvoice(inv: any): CommercialSalesInvoiceRecord {
  return {
    id: inv.id,
    companyId: inv.companyId,
    branchId: inv.branchId,
    invoiceNo: inv.invoiceNo,
    date: inv.date,
    dueDate: inv.dueDate ?? undefined,
    customerId: inv.customerId,
    customerName: inv.customerName,
    warehouseId: inv.warehouseId,
    salesOrderId: inv.salesOrderId ?? undefined,
    salesDeliveryId: inv.salesDeliveryId ?? undefined,
    paymentType: inv.paymentType as CommercialSalesInvoiceRecord['paymentType'],
    cashboxId: inv.cashboxId ?? undefined,
    currencyCode: inv.currencyCode,
    exchangeRate: toNumeric(inv.exchangeRate, 1),
    subtotal: toNumeric(inv.subtotal),
    discountTotal: toNumeric(inv.discountTotal),
    taxTotal: toNumeric(inv.taxTotal),
    commercialExpenses: toNumeric(inv.commercialExpenses),
    netTotal: toNumeric(inv.netTotal),
    cogsTotal: toNumeric(inv.cogsTotal),
    grossProfit: toNumeric(inv.grossProfit),
    paidAmount: toNumeric(inv.paidAmount),
    remainingAmount: toNumeric(inv.remainingAmount),
    status: inv.status,
    isPosted: inv.isPosted,
    journalEntryId: inv.journalEntryId ?? undefined,
    notes: inv.notes,
    createdBy: inv.createdBy ?? undefined,
    postedBy: inv.postedBy ?? undefined,
    lines: (inv.lines ?? []).map((l: any) => ({
      id: l.id,
      itemId: l.itemId,
      itemName: l.itemName,
      locationId: l.locationId ?? undefined,
      unitName: l.unitName,
      qty: toNumeric(l.qty),
      conversionFactor: toNumeric(l.conversionFactor, 1),
      baseQty: toNumeric(l.baseQty),
      unitPrice: toNumeric(l.unitPrice),
      discountPercent: toNumeric(l.discountPercent),
      discountAmount: toNumeric(l.discountAmount),
      taxAmount: toNumeric(l.taxAmount),
      lineTotal: toNumeric(l.lineTotal),
      unitCogs: toNumeric(l.unitCogs),
      lineCogsTotal: toNumeric(l.lineCogsTotal),
      lineProfit: toNumeric(l.lineProfit),
      returnedBaseQty: toNumeric(l.returnedBaseQty),
    })),
  };
}

function mapSalesReturn(sr: any): SalesReturnRecord {
  return {
    id: sr.id,
    companyId: sr.companyId,
    branchId: sr.branchId,
    returnNo: sr.returnNo,
    date: sr.date,
    customerId: sr.customerId,
    customerName: sr.customerName,
    warehouseId: sr.warehouseId,
    commercialInvoiceId: sr.commercialInvoiceId ?? undefined,
    settlementMode: sr.settlementMode as SalesReturnRecord['settlementMode'],
    cashboxId: sr.cashboxId ?? undefined,
    totalAmount: toNumeric(sr.totalAmount),
    totalCogsRestored: toNumeric(sr.totalCogsRestored),
    status: sr.status,
    isPosted: sr.isPosted,
    journalEntryId: sr.journalEntryId ?? undefined,
    notes: sr.notes,
    lines: (sr.lines ?? []).map((l: any) => ({
      id: l.id,
      itemId: l.itemId,
      itemName: l.itemName,
      locationId: l.locationId ?? undefined,
      condition: l.condition as 'good' | 'damaged',
      unitName: l.unitName,
      qty: toNumeric(l.qty),
      conversionFactor: toNumeric(l.conversionFactor, 1),
      baseQty: toNumeric(l.baseQty),
      unitPrice: toNumeric(l.unitPrice),
      unitCogs: toNumeric(l.unitCogs),
      lineTotal: toNumeric(l.lineTotal),
      lineCogsTotal: toNumeric(l.lineCogsTotal),
      reason: l.reason,
    })),
  };
}

export class CommercialSalesService {
  constructor(private readonly prisma: PrismaClient) {}

  private async computeCustomerOutstandingTx(tx: any, companyId: string, customerId: string): Promise<number> {
    const cust = await tx.creditCustomer.findUnique({ where: { id: customerId } });
    if (!cust) return 0;
    const coa = await ensureCommercialChartAccountsTx(tx, companyId);
    const agg = await tx.journalEntryLine.aggregate({
      where: {
        companyId,
        partyKind: 'customer',
        partyId: customerId,
        accountId: coa.arCustomersAcc.id,
        journalEntry: { isPosted: true },
      },
      _sum: { debit: true, credit: true },
    });
    return roundMoney(
      dec(toNumeric(cust.openingBalance))
        .plus(toNumeric(agg._sum.debit))
        .minus(toNumeric(agg._sum.credit)),
      2
    );
  }

  // --------------------------------------------------------------------------
  // 1. SALES QUOTATIONS
  // --------------------------------------------------------------------------
  async listQuotations(ctx: RepositoryContext): Promise<SalesQuotationRecord[]> {
    const rows = await this.prisma.salesQuotation.findMany({
      where: { companyId: ctx.companyId, isDeleted: false },
      include: { lines: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapQuotation);
  }

  async createQuotation(
    ctx: RepositoryContext,
    input: {
      date: string;
      validUntil?: string;
      customerId: string;
      warehouseId: string;
      currencyCode?: string;
      exchangeRate?: number;
      notes?: string;
      lines: Array<{
        itemId: string;
        unitName?: string;
        qty: number;
        unitPrice: number;
        discountAmount?: number;
        taxAmount?: number;
      }>;
    }
  ): Promise<SalesQuotationRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      const [cust, wh] = await Promise.all([
        tx.creditCustomer.findUnique({ where: { id: input.customerId } }),
        tx.inventoryWarehouse.findUnique({ where: { id: input.warehouseId } }),
      ]);
      if (!cust || cust.isDeleted) throw new InventoryInvariantError('العميل غير موجود.');
      assertTenantScope(ctx.companyId, cust.companyId);
      if (!wh || !wh.isActive) throw new InventoryInvariantError('المستودع غير موجود.');
      assertTenantScope(ctx.companyId, wh.companyId, ctx.branchId, wh.branchId);

      const quotationNo = await nextSequenceNoTx(tx, ctx.companyId, 'SALES_QUOTATION', 'SQ', input.date);
      let subtotal = dec(0);
      let discountTotal = dec(0);
      let taxTotal = dec(0);
      const lineCreates = [];
      for (const l of input.lines) {
        const resolved = await resolveUnitConversionTx(tx, ctx.companyId, l.itemId, l.unitName);
        const baseQty = roundMoney(mulDec(l.qty, resolved.conversionFactor), 4);
        const gross = mulDec(l.qty, l.unitPrice);
        const disc = roundMoney(l.discountAmount ?? 0, 2);
        const tax = roundMoney(l.taxAmount ?? 0, 2);
        const lineTotal = roundMoney(gross.minus(disc).plus(tax), 2);
        subtotal = subtotal.plus(gross);
        discountTotal = discountTotal.plus(disc);
        taxTotal = taxTotal.plus(tax);
        lineCreates.push({
          id: makeId('sql'),
          companyId: ctx.companyId,
          itemId: resolved.item.id,
          itemName: resolved.item.name,
          unitName: resolved.unitName,
          qty: l.qty,
          conversionFactor: resolved.conversionFactor,
          baseQty,
          unitPrice: l.unitPrice,
          discountAmount: disc,
          taxAmount: tax,
          lineTotal,
        });
      }

      const netTotal = roundMoney(subtotal.minus(discountTotal).plus(taxTotal), 2);
      const created = await tx.salesQuotation.create({
        data: {
          id: makeId('sq'),
          companyId: ctx.companyId,
          branchId: wh.branchId,
          quotationNo,
          date: input.date,
          validUntil: input.validUntil ?? null,
          customerId: cust.id,
          customerName: cust.name,
          warehouseId: wh.id,
          currencyCode: input.currencyCode ?? 'YER',
          exchangeRate: input.exchangeRate ?? 1,
          subtotal: roundMoney(subtotal, 2),
          discountTotal: roundMoney(discountTotal, 2),
          taxTotal: roundMoney(taxTotal, 2),
          netTotal,
          status: 'draft',
          notes: input.notes ?? '',
          createdBy: ctx.actorUid,
          lines: { create: lineCreates },
        },
        include: { lines: true },
      });
      return mapQuotation(created);
    });
  }

  async approveQuotation(ctx: RepositoryContext, id: string): Promise<SalesQuotationRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      const q = await tx.salesQuotation.findUnique({ where: { id }, include: { lines: true } });
      if (!q || q.isDeleted) throw new InventoryInvariantError('عرض السعر غير موجود.');
      assertTenantScope(ctx.companyId, q.companyId);
      const updated = await tx.salesQuotation.update({
        where: { id },
        data: { status: 'approved', approvedBy: ctx.actorUid, version: { increment: 1 } },
        include: { lines: true },
      });
      return mapQuotation(updated);
    });
  }

  // --------------------------------------------------------------------------
  // 2. SALES ORDERS (+ ATOMIC OWNED STOCK RESERVATIONS)
  // --------------------------------------------------------------------------
  async listSalesOrders(ctx: RepositoryContext): Promise<SalesOrderRecord[]> {
    const rows = await this.prisma.salesOrder.findMany({
      where: { companyId: ctx.companyId, isDeleted: false },
      include: { lines: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapSalesOrder);
  }

  async createSalesOrder(
    ctx: RepositoryContext,
    input: {
      date: string;
      deliveryDate?: string;
      customerId: string;
      warehouseId: string;
      quotationId?: string;
      currencyCode?: string;
      exchangeRate?: number;
      paymentTerms?: string;
      reserveStock?: boolean;
      notes?: string;
      lines: Array<{
        itemId: string;
        locationId?: string;
        unitName?: string;
        qty: number;
        unitPrice: number;
        discountAmount?: number;
        taxAmount?: number;
      }>;
    }
  ): Promise<SalesOrderRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      const [cust, wh] = await Promise.all([
        tx.creditCustomer.findUnique({ where: { id: input.customerId } }),
        tx.inventoryWarehouse.findUnique({ where: { id: input.warehouseId } }),
      ]);
      if (!cust || cust.isDeleted) throw new InventoryInvariantError('العميل غير موجود.');
      assertTenantScope(ctx.companyId, cust.companyId);
      if (!wh || !wh.isActive) throw new InventoryInvariantError('المستودع غير موجود.');
      assertTenantScope(ctx.companyId, wh.companyId, ctx.branchId, wh.branchId);
      await assertUserWarehouseAccessTx(tx, ctx, wh.id);

      const orderId = makeId('so');
      const orderNo = await nextSequenceNoTx(tx, ctx.companyId, 'SALES_ORDER', 'SO', input.date);
      let subtotal = dec(0);
      let discountTotal = dec(0);
      let taxTotal = dec(0);
      const lineCreates = [];
      const reservationsToCreate = [];

      for (const l of input.lines) {
        const resolved = await resolveUnitConversionTx(tx, ctx.companyId, l.itemId, l.unitName);
        const baseQty = roundMoney(mulDec(l.qty, resolved.conversionFactor), 4);
        const gross = mulDec(l.qty, l.unitPrice);
        const disc = roundMoney(l.discountAmount ?? 0, 2);
        const tax = roundMoney(l.taxAmount ?? 0, 2);
        const lineTotal = roundMoney(gross.minus(disc).plus(tax), 2);
        subtotal = subtotal.plus(gross);
        discountTotal = discountTotal.plus(disc);
        taxTotal = taxTotal.plus(tax);

        const lineId = makeId('sol');
        let reservedBaseQty = 0;

        if (input.reserveStock !== false) {
          await tx.$queryRaw`
            SELECT id FROM "owned_inventory_balances"
            WHERE "companyId" = ${ctx.companyId} AND "warehouseId" = ${wh.id} AND "itemId" = ${resolved.item.id}
            FOR UPDATE
          `;
          const bal = await tx.ownedInventoryBalance.findUnique({
            where: {
              companyId_warehouseId_itemId: {
                companyId: ctx.companyId,
                warehouseId: wh.id,
                itemId: resolved.item.id,
              },
            },
          });
          const onHand = toNumeric(bal?.qtyOnHand);
          const reserved = toNumeric(bal?.reservedQty);
          const damaged = toNumeric(bal?.damagedQty);
          const nonSellable = toNumeric(bal?.nonSellableQty);
          const available = Math.max(0, roundMoney(dec(onHand).minus(reserved).minus(damaged).minus(nonSellable), 4));
          if (available < baseQty) {
            throw new InventoryInvariantError(
              `الكمية المتاحة للحجز من المخزون المملوك للصنف "${resolved.item.name}" (${available}) أقل من المطلوب (${baseQty}).`
            );
          }
          await tx.ownedInventoryBalance.update({
            where: { id: bal!.id },
            data: { reservedQty: roundMoney(addDec(reserved, baseQty), 4) },
          });
          reservedBaseQty = baseQty;
          reservationsToCreate.push({
            id: makeId('res'),
            companyId: ctx.companyId,
            branchId: wh.branchId,
            warehouseId: wh.id,
            locationId: l.locationId ?? null,
            itemId: resolved.item.id,
            ownershipType: 'AGENCY_OWNED',
            salesOrderId: orderId,
            salesOrderLineId: lineId,
            qty: baseQty,
            status: 'active',
            createdBy: ctx.actorUid,
          });
        }

        lineCreates.push({
          id: lineId,
          companyId: ctx.companyId,
          itemId: resolved.item.id,
          itemName: resolved.item.name,
          locationId: l.locationId ?? null,
          unitName: resolved.unitName,
          qty: l.qty,
          conversionFactor: resolved.conversionFactor,
          baseQty,
          unitPrice: l.unitPrice,
          discountAmount: disc,
          taxAmount: tax,
          lineTotal,
          reservedBaseQty,
        });
      }

      const netTotal = roundMoney(subtotal.minus(discountTotal).plus(taxTotal), 2);
      const created = await tx.salesOrder.create({
        data: {
          id: orderId,
          companyId: ctx.companyId,
          branchId: wh.branchId,
          orderNo,
          date: input.date,
          deliveryDate: input.deliveryDate ?? null,
          customerId: cust.id,
          customerName: cust.name,
          warehouseId: wh.id,
          quotationId: input.quotationId ?? null,
          currencyCode: input.currencyCode ?? 'YER',
          exchangeRate: input.exchangeRate ?? 1,
          paymentTerms: input.paymentTerms ?? 'cash',
          subtotal: roundMoney(subtotal, 2),
          discountTotal: roundMoney(discountTotal, 2),
          taxTotal: roundMoney(taxTotal, 2),
          netTotal,
          status: 'approved',
          notes: input.notes ?? '',
          createdBy: ctx.actorUid,
          approvedBy: ctx.actorUid,
          lines: { create: lineCreates },
        },
        include: { lines: true },
      });

      if (reservationsToCreate.length) {
        await tx.inventoryReservation.createMany({ data: reservationsToCreate });
      }
      if (input.quotationId) {
        await tx.salesQuotation.update({ where: { id: input.quotationId }, data: { status: 'approved' } }).catch(() => {});
      }
      return mapSalesOrder(created);
    });
  }

  async cancelSalesOrder(ctx: RepositoryContext, orderId: string): Promise<SalesOrderRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      const so = await tx.salesOrder.findUnique({ where: { id: orderId }, include: { lines: true } });
      if (!so || so.isDeleted) throw new InventoryInvariantError('أمر البيع غير موجود.');
      assertTenantScope(ctx.companyId, so.companyId);
      if (so.status === 'delivered' || so.status === 'invoiced') {
        throw new InventoryInvariantError('لا يمكن إلغاء أمر بيع تم تسليمه أو فوترته.');
      }

      const activeRes = await tx.inventoryReservation.findMany({
        where: { companyId: ctx.companyId, salesOrderId: orderId, status: 'active' },
      });
      for (const r of activeRes) {
        const unfulfilled = Math.max(0, subDec(toNumeric(r.qty), toNumeric(r.fulfilledQty)).toNumber());
        if (unfulfilled > 0) {
          const bal = await tx.ownedInventoryBalance.findUnique({
            where: {
              companyId_warehouseId_itemId: {
                companyId: ctx.companyId,
                warehouseId: r.warehouseId,
                itemId: r.itemId,
              },
            },
          });
          if (bal) {
            await tx.ownedInventoryBalance.update({
              where: { id: bal.id },
              data: { reservedQty: roundMoney(Math.max(0, subDec(toNumeric(bal.reservedQty), unfulfilled).toNumber()), 4) },
            });
          }
        }
        await tx.inventoryReservation.update({ where: { id: r.id }, data: { status: 'released' } });
      }

      const updated = await tx.salesOrder.update({
        where: { id: orderId },
        data: { status: 'cancelled', version: { increment: 1 } },
        include: { lines: true },
      });
      return mapSalesOrder(updated);
    });
  }

  // --------------------------------------------------------------------------
  // 3. SALES DELIVERIES (OWNED GOODS ISSUE + COGS RECOGNITION)
  // --------------------------------------------------------------------------
  async listDeliveries(ctx: RepositoryContext): Promise<SalesDeliveryRecord[]> {
    const rows = await this.prisma.salesDelivery.findMany({
      where: { companyId: ctx.companyId, isDeleted: false },
      include: { lines: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapDelivery);
  }

  async createAndPostDelivery(
    ctx: RepositoryContext,
    input: {
      date: string;
      customerId: string;
      warehouseId: string;
      salesOrderId?: string;
      driverName?: string;
      notes?: string;
      lines: Array<{
        salesOrderLineId?: string;
        itemId: string;
        locationId?: string;
        unitName?: string;
        qty: number;
        batchNo?: string;
        expiryDate?: string;
      }>;
    }
  ): Promise<SalesDeliveryRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      const [cust, wh] = await Promise.all([
        tx.creditCustomer.findUnique({ where: { id: input.customerId } }),
        tx.inventoryWarehouse.findUnique({ where: { id: input.warehouseId } }),
      ]);
      if (!cust || cust.isDeleted) throw new InventoryInvariantError('العميل غير موجود.');
      assertTenantScope(ctx.companyId, cust.companyId);
      if (!wh || !wh.isActive) throw new InventoryInvariantError('المستودع غير موجود.');
      assertTenantScope(ctx.companyId, wh.companyId, ctx.branchId, wh.branchId);
      await assertUserWarehouseAccessTx(tx, ctx, wh.id);

      const deliveryId = makeId('sd');
      const deliveryNo = await nextSequenceNoTx(tx, ctx.companyId, 'SALES_DELIVERY', 'SD', input.date);
      const coa = await ensureCommercialChartAccountsTx(tx, ctx.companyId);
      let totalCogs = dec(0);
      const lineCreates = [];

      for (const l of input.lines) {
        const resolved = await resolveUnitConversionTx(tx, ctx.companyId, l.itemId, l.unitName);
        const baseQty = roundMoney(mulDec(l.qty, resolved.conversionFactor), 4);
        let consumeResId: string | undefined;
        if (input.salesOrderId) {
          const resRow = await tx.inventoryReservation.findFirst({
            where: {
              companyId: ctx.companyId,
              salesOrderId: input.salesOrderId,
              itemId: resolved.item.id,
              status: 'active',
            },
          });
          consumeResId = resRow?.id;
        }

        const out = await applyOwnedStockOutTx(tx, ctx, {
          warehouseId: wh.id,
          locationId: l.locationId,
          itemId: resolved.item.id,
          movementType: 'OWNED_SALE_OUT',
          baseQty,
          originalQty: l.qty,
          unitName: resolved.unitName,
          conversionFactor: resolved.conversionFactor,
          date: input.date,
          idempotencyKey: `sd:${deliveryId}:${resolved.item.id}:${lineCreates.length}`,
          referenceNo: deliveryNo,
          sourceDocType: 'sales_delivery',
          sourceDocId: deliveryId,
          consumeReservationId: consumeResId,
          notes: `صرف تسليم مبيعات (${deliveryNo}) — ${cust.name}`,
        });

        totalCogs = totalCogs.plus(out.valuationCostTotal);
        lineCreates.push({
          id: makeId('sdl'),
          companyId: ctx.companyId,
          salesOrderLineId: l.salesOrderLineId ?? null,
          itemId: resolved.item.id,
          itemName: resolved.item.name,
          locationId: l.locationId ?? null,
          unitName: resolved.unitName,
          qty: l.qty,
          conversionFactor: resolved.conversionFactor,
          baseQty,
          unitCogs: out.unitCogs,
          lineCogsTotal: out.valuationCostTotal,
          batchNo: l.batchNo ?? null,
          expiryDate: l.expiryDate ?? null,
        });

        if (l.salesOrderLineId) {
          const sol = await tx.salesOrderLine.findUnique({ where: { id: l.salesOrderLineId } });
          if (sol) {
            await tx.salesOrderLine.update({
              where: { id: sol.id },
              data: { deliveredBaseQty: roundMoney(addDec(toNumeric(sol.deliveredBaseQty), baseQty), 4) },
            });
          }
        }
      }

      if (input.salesOrderId) {
        const so = await tx.salesOrder.findUnique({ where: { id: input.salesOrderId }, include: { lines: true } });
        if (so) {
          const allDelivered = so.lines.every((sl: any) => toNumeric(sl.deliveredBaseQty) >= toNumeric(sl.baseQty) - 0.001);
          await tx.salesOrder.update({
            where: { id: so.id },
            data: { status: allDelivered ? 'delivered' : 'partial_delivered' },
          });
        }
      }

      const cogsNum = roundMoney(totalCogs, 2);
      let journalEntryId: string | null = null;
      if (cogsNum > 0) {
        const je = await postCommercialJournalTx(tx, ctx, {
          idPrefix: 'je-sd',
          date: input.date,
          type: 'قيد تسليم مبيعات',
          reference: deliveryNo,
          description: `إثبات تكلفة بضاعة منصرفة — إذن تسليم ${deliveryNo} للعميل ${cust.name}`,
          sourceType: 'sales_delivery',
          sourceId: deliveryId,
          sourceRefKey: `sales_delivery:${deliveryId}`,
          lines: [
            {
              accountId: coa.cogsAcc.id,
              accountCode: coa.cogsAcc.code,
              accountName: coa.cogsAcc.name,
              debit: cogsNum,
              credit: 0,
              description: `تكلفة مبيعات مخزون مملوك — تسليم ${deliveryNo}`,
            },
            {
              accountId: coa.inventoryAcc.id,
              accountCode: coa.inventoryAcc.code,
              accountName: coa.inventoryAcc.name,
              debit: 0,
              credit: cogsNum,
              description: `صرف مخزون مملوك — تسليم ${deliveryNo}`,
            },
          ],
        });
        journalEntryId = je.id;
      }

      const created = await tx.salesDelivery.create({
        data: {
          id: deliveryId,
          companyId: ctx.companyId,
          branchId: wh.branchId,
          deliveryNo,
          date: input.date,
          customerId: cust.id,
          customerName: cust.name,
          warehouseId: wh.id,
          salesOrderId: input.salesOrderId ?? null,
          driverName: input.driverName ?? '',
          status: 'posted',
          isPosted: true,
          totalCogs: cogsNum,
          journalEntryId,
          notes: input.notes ?? '',
          createdBy: ctx.actorUid,
          approvedBy: ctx.actorUid,
          postedBy: ctx.actorUid,
          postedAt: new Date().toISOString(),
          lines: { create: lineCreates },
        },
        include: { lines: true },
      });
      return mapDelivery(created);
    });
  }

  // --------------------------------------------------------------------------
  // 4. COMMERCIAL SALES INVOICES (DIRECT / POS OR ORDER-LINKED)
  // --------------------------------------------------------------------------
  async listCommercialInvoices(ctx: RepositoryContext): Promise<CommercialSalesInvoiceRecord[]> {
    const rows = await this.prisma.commercialSalesInvoice.findMany({
      where: { companyId: ctx.companyId, isDeleted: false },
      include: { lines: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapCommercialInvoice);
  }

  async createCommercialInvoice(
    ctx: RepositoryContext,
    input: {
      date: string;
      dueDate?: string;
      customerId: string;
      warehouseId: string;
      salesOrderId?: string;
      salesDeliveryId?: string;
      paymentType: 'cash' | 'credit' | 'mixed';
      cashboxId?: string;
      paidAmount?: number;
      commercialExpenses?: number;
      currencyCode?: string;
      exchangeRate?: number;
      notes?: string;
      postImmediately?: boolean;
      lines: Array<{
        itemId: string;
        locationId?: string;
        unitName?: string;
        qty: number;
        unitPrice: number;
        discountPercent?: number;
        discountAmount?: number;
        taxAmount?: number;
      }>;
    }
  ): Promise<CommercialSalesInvoiceRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      const [cust, wh, userRow, settings] = await Promise.all([
        tx.creditCustomer.findUnique({ where: { id: input.customerId } }),
        tx.inventoryWarehouse.findUnique({ where: { id: input.warehouseId } }),
        tx.erpUser.findUnique({ where: { uid: ctx.actorUid } }),
        tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } }),
      ]);
      if (!cust || cust.isDeleted) throw new InventoryInvariantError('العميل غير موجود.');
      assertTenantScope(ctx.companyId, cust.companyId);
      if (!wh || !wh.isActive) throw new InventoryInvariantError('المستودع غير موجود.');
      assertTenantScope(ctx.companyId, wh.companyId, ctx.branchId, wh.branchId);
      await assertUserWarehouseAccessTx(tx, ctx, wh.id);

      const canApproveDiscount =
        ctx.actorRole === 'super_admin' || Boolean(ctx.permissions?.includes('sales.discount.approve'));
      const maxDiscountPct = toNumeric(userRow?.maxDiscountPercent, 100);

      const invoiceNo = await nextSequenceNoTx(tx, ctx.companyId, 'COMMERCIAL_SALES_INVOICE', 'CSI', input.date);
      let subtotal = dec(0);
      let discountTotal = dec(0);
      let taxTotal = dec(0);
      const lineCreates = [];

      for (const l of input.lines) {
        const resolved = await resolveUnitConversionTx(tx, ctx.companyId, l.itemId, l.unitName);
        const baseQty = roundMoney(mulDec(l.qty, resolved.conversionFactor), 4);
        const gross = mulDec(l.qty, l.unitPrice);
        const discPct =
          l.discountPercent && l.discountPercent > 0
            ? l.discountPercent
            : gross.gt(0) && l.discountAmount
            ? roundMoney(dec(l.discountAmount).dividedBy(gross).times(100), 2)
            : 0;

        if (!canApproveDiscount && discPct > maxDiscountPct) {
          throw new AccountingInvariantError(
            `نسبة الخصم (${discPct}%) تتجاوز الحد الأقصى المسموح للمستخدم (${maxDiscountPct}%) بدون اعتماد صلاحية الخصم.`,
            403
          );
        }

        const discAmt =
          l.discountAmount && l.discountAmount > 0
            ? roundMoney(l.discountAmount, 2)
            : roundMoney(gross.times(discPct).dividedBy(100), 2);
        const taxAmt = roundMoney(l.taxAmount ?? 0, 2);
        const lineTotal = roundMoney(gross.minus(discAmt).plus(taxAmt), 2);

        subtotal = subtotal.plus(gross);
        discountTotal = discountTotal.plus(discAmt);
        taxTotal = taxTotal.plus(taxAmt);

        lineCreates.push({
          id: makeId('csil'),
          companyId: ctx.companyId,
          itemId: resolved.item.id,
          itemName: resolved.item.name,
          locationId: l.locationId ?? null,
          unitName: resolved.unitName,
          qty: l.qty,
          conversionFactor: resolved.conversionFactor,
          baseQty,
          unitPrice: l.unitPrice,
          discountPercent: discPct,
          discountAmount: discAmt,
          taxAmount: taxAmt,
          lineTotal,
        });
      }

      const netTotal = roundMoney(subtotal.minus(discountTotal).plus(taxTotal), 2);
      const paidAmount =
        input.paymentType === 'cash'
          ? netTotal
          : input.paymentType === 'credit'
          ? 0
          : Math.min(netTotal, roundMoney(input.paidAmount ?? 0, 2));
      const remainingAmount = roundMoney(subDec(netTotal, paidAmount), 2);

      const creditLimit = toNumeric(cust.creditLimit);
      if (remainingAmount > 0 && creditLimit > 0 && (settings?.creditLimitAction ?? 'block') === 'block') {
        const currentBal = await this.computeCustomerOutstandingTx(tx, ctx.companyId, cust.id);
        if (addDec(currentBal, remainingAmount).toNumber() > creditLimit + 0.01) {
          throw new AccountingInvariantError(
            `تجاوز حد الائتمان للعميل "${cust.name}": الرصيد الحالي (${currentBal}) + الآجل الجديد (${remainingAmount}) > الحد (${creditLimit}).`
          );
        }
      }

      const created = await tx.commercialSalesInvoice.create({
        data: {
          id: makeId('csi'),
          companyId: ctx.companyId,
          branchId: wh.branchId,
          invoiceNo,
          date: input.date,
          dueDate: input.dueDate ?? null,
          customerId: cust.id,
          customerName: cust.name,
          warehouseId: wh.id,
          salesOrderId: input.salesOrderId ?? null,
          salesDeliveryId: input.salesDeliveryId ?? null,
          paymentType: input.paymentType,
          cashboxId: input.cashboxId ?? null,
          currencyCode: input.currencyCode ?? 'YER',
          exchangeRate: input.exchangeRate ?? 1,
          subtotal: roundMoney(subtotal, 2),
          discountTotal: roundMoney(discountTotal, 2),
          taxTotal: roundMoney(taxTotal, 2),
          commercialExpenses: roundMoney(input.commercialExpenses ?? 0, 2),
          netTotal,
          paidAmount,
          remainingAmount,
          status: 'draft',
          isPosted: false,
          notes: input.notes ?? '',
          createdBy: ctx.actorUid,
          lines: { create: lineCreates },
        },
        include: { lines: true },
      });

      if (input.postImmediately) {
        return this.postCommercialInvoiceTx(tx, ctx, created.id, true);
      }
      return mapCommercialInvoice(created);
    });
  }

  async postCommercialInvoice(ctx: RepositoryContext, invoiceId: string): Promise<CommercialSalesInvoiceRecord> {
    return withDbTransaction(this.prisma, async (tx) => this.postCommercialInvoiceTx(tx, ctx, invoiceId, false));
  }

  private async postCommercialInvoiceTx(
    tx: any,
    ctx: RepositoryContext,
    invoiceId: string,
    bypassMakerChecker: boolean
  ): Promise<CommercialSalesInvoiceRecord> {
    const inv = await tx.commercialSalesInvoice.findUnique({ where: { id: invoiceId }, include: { lines: true } });
    if (!inv || inv.isDeleted) throw new InventoryInvariantError('فاتورة البيع التجاري غير موجودة.');
    assertTenantScope(ctx.companyId, inv.companyId);
    if (inv.isPosted) throw new InventoryInvariantError('فاتورة البيع التجاري مرحلة مسبقاً.');
    if (!bypassMakerChecker) {
      await assertMakerCheckerIfEnabledTx(tx, ctx, 'اعتماد وترحيل فاتورة المبيعات التجارية', inv.createdBy);
    }

    const coa = await ensureCommercialChartAccountsTx(tx, ctx.companyId);
    let cogsTotal = dec(0);
    let linkedDeliveryPosted = false;
    let deliveryLinesByItem = new Map<string, any>();

    if (inv.salesDeliveryId) {
      const del = await tx.salesDelivery.findUnique({
        where: { id: inv.salesDeliveryId },
        include: { lines: true },
      });
      if (del && del.isPosted) {
        linkedDeliveryPosted = true;
        deliveryLinesByItem = new Map(del.lines.map((dl: any) => [dl.itemId, dl]));
      }
    }

    for (const line of inv.lines) {
      const baseQty = toNumeric(line.baseQty);
      let lineCogsTotal = 0;
      let unitCogs = 0;

      if (linkedDeliveryPosted) {
        const dl = deliveryLinesByItem.get(line.itemId);
        unitCogs = toNumeric(dl?.unitCogs);
        lineCogsTotal = roundMoney(mulDec(baseQty, unitCogs), 2);
      } else {
        let consumeResId: string | undefined;
        if (inv.salesOrderId) {
          const resRow = await tx.inventoryReservation.findFirst({
            where: {
              companyId: ctx.companyId,
              salesOrderId: inv.salesOrderId,
              itemId: line.itemId,
              status: 'active',
            },
          });
          consumeResId = resRow?.id;
        }

        const out = await applyOwnedStockOutTx(tx, ctx, {
          warehouseId: inv.warehouseId,
          locationId: line.locationId,
          itemId: line.itemId,
          movementType: 'OWNED_SALE_OUT',
          baseQty,
          originalQty: toNumeric(line.qty),
          unitName: line.unitName,
          conversionFactor: toNumeric(line.conversionFactor, 1),
          date: inv.date,
          idempotencyKey: `csi:${inv.id}:${line.id}`,
          referenceNo: inv.invoiceNo,
          sourceDocType: 'commercial_sales_invoice',
          sourceDocId: inv.id,
          consumeReservationId: consumeResId,
          notes: `مبيعات تجارية من المخزون المملوك (${inv.invoiceNo}) — ${inv.customerName}`,
        });
        unitCogs = out.unitCogs;
        lineCogsTotal = out.valuationCostTotal;
      }

      cogsTotal = cogsTotal.plus(lineCogsTotal);
      const lineProfit = roundMoney(subDec(toNumeric(line.lineTotal), lineCogsTotal), 2);
      await tx.commercialSalesInvoiceLine.update({
        where: { id: line.id },
        data: { unitCogs, lineCogsTotal, lineProfit },
      });
    }

    if (inv.salesOrderId) {
      const so = await tx.salesOrder.findUnique({ where: { id: inv.salesOrderId }, include: { lines: true } });
      if (so) {
        for (const l of inv.lines) {
          const sol = so.lines.find((s: any) => s.itemId === l.itemId);
          if (sol) {
            await tx.salesOrderLine.update({
              where: { id: sol.id },
              data: { invoicedBaseQty: roundMoney(addDec(toNumeric(sol.invoicedBaseQty), toNumeric(l.baseQty)), 4) },
            });
          }
        }
        await tx.salesOrder.update({ where: { id: so.id }, data: { status: 'invoiced' } });
      }
    }

    const netTotal = toNumeric(inv.netTotal);
    const commExp = toNumeric(inv.commercialExpenses);
    const cogsNum = roundMoney(cogsTotal, 2);
    const grossProfit = roundMoney(dec(netTotal).minus(commExp).minus(cogsNum), 2);
    const paidNum = toNumeric(inv.paidAmount);
    const remNum = toNumeric(inv.remainingAmount);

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

    if (paidNum > 0) {
      const cashAcc = await resolveCashboxChartAccountTx(tx, ctx.companyId, inv.cashboxId, coa.cashAcc);
      jeLines.push({
        accountId: cashAcc.id,
        accountCode: cashAcc.code,
        accountName: cashAcc.name,
        debit: paidNum,
        credit: 0,
        description: `تحصيل نقدي فاتورة بيع تجاري ${inv.invoiceNo} — ${inv.customerName}`,
      });
    }
    if (remNum > 0) {
      jeLines.push({
        accountId: coa.arCustomersAcc.id,
        accountCode: coa.arCustomersAcc.code,
        accountName: coa.arCustomersAcc.name,
        partyKind: 'customer',
        partyId: inv.customerId,
        partyName: inv.customerName,
        debit: remNum,
        credit: 0,
        description: `ذمة عميل — فاتورة بيع تجاري ${inv.invoiceNo}`,
      });
    }
    jeLines.push({
      accountId: coa.commercialRevenueAcc.id,
      accountCode: coa.commercialRevenueAcc.code,
      accountName: coa.commercialRevenueAcc.name,
      debit: 0,
      credit: netTotal,
      description: `إيراد مبيعات المخزون المملوك — ${inv.invoiceNo}`,
    });

    if (!linkedDeliveryPosted && cogsNum > 0) {
      jeLines.push({
        accountId: coa.cogsAcc.id,
        accountCode: coa.cogsAcc.code,
        accountName: coa.cogsAcc.name,
        debit: cogsNum,
        credit: 0,
        description: `تكلفة البضاعة المباعة (COGS) — ${inv.invoiceNo}`,
      });
      jeLines.push({
        accountId: coa.inventoryAcc.id,
        accountCode: coa.inventoryAcc.code,
        accountName: coa.inventoryAcc.name,
        debit: 0,
        credit: cogsNum,
        description: `تخفيض المخزون المملوك للوكالة — ${inv.invoiceNo}`,
      });
    }

    if (commExp > 0) {
      const cashAcc = await resolveCashboxChartAccountTx(tx, ctx.companyId, inv.cashboxId, coa.cashAcc);
      jeLines.push({
        accountId: coa.inventoryVarianceExpenseAcc.id,
        accountCode: coa.inventoryVarianceExpenseAcc.code,
        accountName: coa.inventoryVarianceExpenseAcc.name,
        debit: commExp,
        credit: 0,
        description: `مصروفات شحن/مبيعات تجارية — ${inv.invoiceNo}`,
      });
      jeLines.push({
        accountId: cashAcc.id,
        accountCode: cashAcc.code,
        accountName: cashAcc.name,
        debit: 0,
        credit: commExp,
        description: `سداد مصروفات بيع تجاري — ${inv.invoiceNo}`,
      });
    }

    const je = await postCommercialJournalTx(tx, ctx, {
      idPrefix: 'je-csi',
      date: inv.date,
      type: 'قيد مبيعات تجارية',
      reference: inv.invoiceNo,
      description: `ترحيل فاتورة بيع تجاري (${inv.invoiceNo}) للعميل ${inv.customerName} — إثبات الإيراد و COGS`,
      sourceType: 'commercial_sales_invoice',
      sourceId: inv.id,
      sourceRefKey: `commercial_sales_invoice:${inv.id}`,
      currencyCode: inv.currencyCode,
      exchangeRate: toNumeric(inv.exchangeRate, 1),
      lines: jeLines,
    });

    const updated = await tx.commercialSalesInvoice.update({
      where: { id: inv.id },
      data: {
        status: 'posted',
        isPosted: true,
        cogsTotal: cogsNum,
        grossProfit,
        approvedBy: ctx.actorUid,
        postedBy: ctx.actorUid,
        postedAt: new Date().toISOString(),
        journalEntryId: je.id,
        version: { increment: 1 },
      },
      include: { lines: true },
    });
    return mapCommercialInvoice(updated);
  }

  // --------------------------------------------------------------------------
  // 5. SALES RETURNS (GOOD STOCK RESTORED vs DAMAGED STOCK ROUTED)
  // --------------------------------------------------------------------------
  async listSalesReturns(ctx: RepositoryContext): Promise<SalesReturnRecord[]> {
    const rows = await this.prisma.salesReturn.findMany({
      where: { companyId: ctx.companyId, isDeleted: false },
      include: { lines: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapSalesReturn);
  }

  async createAndPostSalesReturn(
    ctx: RepositoryContext,
    input: {
      date: string;
      customerId: string;
      warehouseId: string;
      commercialInvoiceId?: string;
      settlementMode: 'credit_note' | 'cash_refund';
      cashboxId?: string;
      notes?: string;
      lines: Array<{
        itemId: string;
        locationId?: string;
        condition: 'good' | 'damaged';
        unitName?: string;
        qty: number;
        unitPrice: number;
        unitCogs?: number;
        reason?: string;
      }>;
    }
  ): Promise<SalesReturnRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      const [cust, wh] = await Promise.all([
        tx.creditCustomer.findUnique({ where: { id: input.customerId } }),
        tx.inventoryWarehouse.findUnique({ where: { id: input.warehouseId }, include: { locations: true } }),
      ]);
      if (!cust || cust.isDeleted) throw new InventoryInvariantError('العميل غير موجود.');
      assertTenantScope(ctx.companyId, cust.companyId);
      if (!wh || !wh.isActive) throw new InventoryInvariantError('المستودع غير موجود.');
      assertTenantScope(ctx.companyId, wh.companyId, ctx.branchId, wh.branchId);
      await assertUserWarehouseAccessTx(tx, ctx, wh.id);

      let origLinesByItem = new Map<string, any>();
      if (input.commercialInvoiceId) {
        const origInv = await tx.commercialSalesInvoice.findUnique({
          where: { id: input.commercialInvoiceId },
          include: { lines: true },
        });
        if (!origInv || !origInv.isPosted) {
          throw new InventoryInvariantError('فاتورة البيع الأصلية غير موجودة أو غير مرحلة.');
        }
        assertTenantScope(ctx.companyId, origInv.companyId);
        origLinesByItem = new Map(origInv.lines.map((l) => [l.itemId, l]));
      }

      const defaultDamagedLoc = wh.locations.find((loc: any) => loc.zoneType === 'damaged' && loc.isActive);
      const returnId = makeId('sr');
      const returnNo = await nextSequenceNoTx(tx, ctx.companyId, 'SALES_RETURN', 'SRN', input.date);
      const coa = await ensureCommercialChartAccountsTx(tx, ctx.companyId);

      let totalAmount = dec(0);
      let goodCogsRestored = dec(0);
      let damagedCogsRestored = dec(0);
      const lineCreates = [];

      for (const l of input.lines) {
        const resolved = await resolveUnitConversionTx(tx, ctx.companyId, l.itemId, l.unitName);
        const baseQty = roundMoney(mulDec(l.qty, resolved.conversionFactor), 4);
        const origLine = origLinesByItem.get(resolved.item.id);
        let effUnitCogs = l.unitCogs ?? 0;

        if (origLine) {
          const returnable = roundMoney(subDec(toNumeric(origLine.baseQty), toNumeric(origLine.returnedBaseQty)), 4);
          if (baseQty > returnable + 0.001) {
            throw new InventoryInvariantError(
              `الكمية المرتجعة للصنف "${resolved.item.name}" (${baseQty}) تتجاوز المباع المتاح للإرجاع (${returnable}).`
            );
          }
          if (!effUnitCogs || effUnitCogs <= 0) {
            effUnitCogs = toNumeric(origLine.unitCogs);
          }
          await tx.commercialSalesInvoiceLine.update({
            where: { id: origLine.id },
            data: { returnedBaseQty: roundMoney(addDec(toNumeric(origLine.returnedBaseQty), baseQty), 4) },
          });
        } else if (!effUnitCogs || effUnitCogs <= 0) {
          const bal = await tx.ownedInventoryBalance.findUnique({
            where: {
              companyId_warehouseId_itemId: {
                companyId: ctx.companyId,
                warehouseId: wh.id,
                itemId: resolved.item.id,
              },
            },
          });
          effUnitCogs = toNumeric(bal?.avgCost);
        }

        const isDamaged = l.condition === 'damaged';
        const targetLocId = l.locationId ?? (isDamaged ? defaultDamagedLoc?.id : undefined);

        const stockIn = await applyOwnedStockInTx(tx, ctx, {
          warehouseId: wh.id,
          locationId: targetLocId,
          itemId: resolved.item.id,
          movementType: isDamaged ? 'DAMAGED' : 'SALE_RETURN',
          baseQty,
          originalQty: l.qty,
          unitName: resolved.unitName,
          conversionFactor: resolved.conversionFactor,
          unitCost: effUnitCogs,
          date: input.date,
          idempotencyKey: `srn:${returnId}:${resolved.item.id}:${lineCreates.length}`,
          referenceNo: returnNo,
          sourceDocType: 'sales_return',
          sourceDocId: returnId,
          isDamagedLocation: isDamaged,
          notes: `${isDamaged ? 'مرتجع مبيعات تالف' : 'مرتجع مبيعات سليم'} (${returnNo})`,
        });

        if (isDamaged) {
          damagedCogsRestored = damagedCogsRestored.plus(stockIn.totalCost);
        } else {
          goodCogsRestored = goodCogsRestored.plus(stockIn.totalCost);
        }

        const lineTotal = roundMoney(mulDec(l.qty, l.unitPrice), 2);
        totalAmount = totalAmount.plus(lineTotal);
        lineCreates.push({
          id: makeId('srnl'),
          companyId: ctx.companyId,
          itemId: resolved.item.id,
          itemName: resolved.item.name,
          locationId: targetLocId ?? null,
          condition: l.condition,
          unitName: resolved.unitName,
          qty: l.qty,
          conversionFactor: resolved.conversionFactor,
          baseQty,
          unitPrice: l.unitPrice,
          unitCogs: effUnitCogs,
          lineTotal,
          lineCogsTotal: stockIn.totalCost,
          reason: l.reason ?? '',
        });
      }

      const totalAmtNum = roundMoney(totalAmount, 2);
      const goodCogsNum = roundMoney(goodCogsRestored, 2);
      const dmgCogsNum = roundMoney(damagedCogsRestored, 2);
      const totalCogsRestored = roundMoney(addDec(goodCogsNum, dmgCogsNum), 2);

      const creditAcc =
        input.settlementMode === 'cash_refund'
          ? await resolveCashboxChartAccountTx(tx, ctx.companyId, input.cashboxId, coa.cashAcc)
          : coa.arCustomersAcc;

      const jeLines = [
        {
          accountId: coa.salesReturnContraAcc.id,
          accountCode: coa.salesReturnContraAcc.code,
          accountName: coa.salesReturnContraAcc.name,
          partyKind: 'none',
          partyId: null,
          partyName: null,
          debit: totalAmtNum,
          credit: 0,
          description: `مردودات مبيعات تجارية (${returnNo}) — ${cust.name}`,
        },
        {
          accountId: creditAcc.id,
          accountCode: creditAcc.code,
          accountName: creditAcc.name,
          partyKind: input.settlementMode === 'credit_note' ? 'customer' : 'none',
          partyId: input.settlementMode === 'credit_note' ? cust.id : null,
          partyName: input.settlementMode === 'credit_note' ? cust.name : null,
          debit: 0,
          credit: totalAmtNum,
          description: `تسوية مرتجع مبيعات للعميل ${cust.name} — ${returnNo}`,
        },
      ];

      if (goodCogsNum > 0) {
        jeLines.push({
          accountId: coa.inventoryAcc.id,
          accountCode: coa.inventoryAcc.code,
          accountName: coa.inventoryAcc.name,
          partyKind: 'none',
          partyId: null,
          partyName: null,
          debit: goodCogsNum,
          credit: 0,
          description: `إعادة مخزون سليم من مرتجع مبيعات ${returnNo}`,
        });
        jeLines.push({
          accountId: coa.cogsAcc.id,
          accountCode: coa.cogsAcc.code,
          accountName: coa.cogsAcc.name,
          partyKind: 'none',
          partyId: null,
          partyName: null,
          debit: 0,
          credit: goodCogsNum,
          description: `عكس تكلفة البضاعة المباعة (مرتجع سليم) ${returnNo}`,
        });
      }

      if (dmgCogsNum > 0) {
        jeLines.push({
          accountId: coa.damagedInvAcc.id,
          accountCode: coa.damagedInvAcc.code,
          accountName: coa.damagedInvAcc.name,
          partyKind: 'none',
          partyId: null,
          partyName: null,
          debit: dmgCogsNum,
          credit: 0,
          description: `إثبات مخزون تالف من مرتجع مبيعات ${returnNo}`,
        });
        jeLines.push({
          accountId: coa.cogsAcc.id,
          accountCode: coa.cogsAcc.code,
          accountName: coa.cogsAcc.name,
          partyKind: 'none',
          partyId: null,
          partyName: null,
          debit: 0,
          credit: dmgCogsNum,
          description: `عكس تكلفة بضاعة مرتجعة تالفة ${returnNo}`,
        });
      }

      const je = await postCommercialJournalTx(tx, ctx, {
        idPrefix: 'je-srn',
        date: input.date,
        type: 'قيد مرتجع مبيعات',
        reference: returnNo,
        description: `ترحيل مرتجع مبيعات تجارية (${returnNo}) للعميل ${cust.name}`,
        sourceType: 'sales_return',
        sourceId: returnId,
        sourceRefKey: `sales_return:${returnId}`,
        lines: jeLines,
      });

      const created = await tx.salesReturn.create({
        data: {
          id: returnId,
          companyId: ctx.companyId,
          branchId: wh.branchId,
          returnNo,
          date: input.date,
          customerId: cust.id,
          customerName: cust.name,
          warehouseId: wh.id,
          commercialInvoiceId: input.commercialInvoiceId ?? null,
          settlementMode: input.settlementMode,
          cashboxId: input.cashboxId ?? null,
          totalAmount: totalAmtNum,
          totalCogsRestored,
          status: 'posted',
          isPosted: true,
          journalEntryId: je.id,
          notes: input.notes ?? '',
          createdBy: ctx.actorUid,
          approvedBy: ctx.actorUid,
          postedBy: ctx.actorUid,
          postedAt: new Date().toISOString(),
          lines: { create: lineCreates },
        },
        include: { lines: true },
      });
      return mapSalesReturn(created);
    });
  }
}
