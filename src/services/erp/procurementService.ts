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
  GoodsReceiptRecord,
  PurchaseInvoiceRecord,
  PurchaseOrderRecord,
  PurchaseRequestRecord,
  PurchaseReturnRecord,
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
  syncItemOwnedAggregatesTx,
} from './commercialHelpers';

function mapPurchaseRequest(r: any): PurchaseRequestRecord {
  return {
    id: r.id,
    companyId: r.companyId,
    branchId: r.branchId,
    requestNo: r.requestNo,
    date: r.date,
    neededDate: r.neededDate ?? undefined,
    warehouseId: r.warehouseId ?? undefined,
    department: r.department,
    status: r.status,
    notes: r.notes,
    createdBy: r.createdBy ?? undefined,
    approvedBy: r.approvedBy ?? undefined,
    lines: (r.lines ?? []).map((l: any) => ({
      id: l.id,
      itemId: l.itemId,
      itemName: l.itemName,
      unitName: l.unitName,
      qty: toNumeric(l.qty),
      conversionFactor: toNumeric(l.conversionFactor, 1),
      baseQty: toNumeric(l.baseQty),
      estimatedPrice: toNumeric(l.estimatedPrice),
      orderedQty: toNumeric(l.orderedQty),
      notes: l.notes,
    })),
  };
}

function mapPurchaseOrder(o: any): PurchaseOrderRecord {
  return {
    id: o.id,
    companyId: o.companyId,
    branchId: o.branchId,
    orderNo: o.orderNo,
    date: o.date,
    expectedDate: o.expectedDate ?? undefined,
    supplierId: o.supplierId,
    supplierName: o.supplierName,
    warehouseId: o.warehouseId,
    requestId: o.requestId ?? undefined,
    currencyCode: o.currencyCode,
    exchangeRate: toNumeric(o.exchangeRate, 1),
    paymentTerms: o.paymentTerms,
    status: o.status,
    subtotal: toNumeric(o.subtotal),
    discountTotal: toNumeric(o.discountTotal),
    taxTotal: toNumeric(o.taxTotal),
    netTotal: toNumeric(o.netTotal),
    notes: o.notes,
    createdBy: o.createdBy ?? undefined,
    approvedBy: o.approvedBy ?? undefined,
    lines: (o.lines ?? []).map((l: any) => ({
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
      receivedBaseQty: toNumeric(l.receivedBaseQty),
      invoicedBaseQty: toNumeric(l.invoicedBaseQty),
      notes: l.notes,
    })),
  };
}

function mapGoodsReceipt(g: any): GoodsReceiptRecord {
  return {
    id: g.id,
    companyId: g.companyId,
    branchId: g.branchId,
    receiptNo: g.receiptNo,
    date: g.date,
    supplierId: g.supplierId,
    supplierName: g.supplierName,
    warehouseId: g.warehouseId,
    purchaseOrderId: g.purchaseOrderId ?? undefined,
    deliveryNoteNo: g.deliveryNoteNo,
    status: g.status,
    totalAcceptedCost: toNumeric(g.totalAcceptedCost),
    journalEntryId: g.journalEntryId ?? undefined,
    notes: g.notes,
    createdBy: g.createdBy ?? undefined,
    postedBy: g.postedBy ?? undefined,
    lines: (g.lines ?? []).map((l: any) => ({
      id: l.id,
      purchaseOrderLineId: l.purchaseOrderLineId ?? undefined,
      itemId: l.itemId,
      itemName: l.itemName,
      locationId: l.locationId ?? undefined,
      unitName: l.unitName,
      orderedQty: toNumeric(l.orderedQty),
      receivedQty: toNumeric(l.receivedQty),
      acceptedQty: toNumeric(l.acceptedQty),
      rejectedQty: toNumeric(l.rejectedQty),
      conversionFactor: toNumeric(l.conversionFactor, 1),
      acceptedBaseQty: toNumeric(l.acceptedBaseQty),
      unitCost: toNumeric(l.unitCost),
      lineTotalCost: toNumeric(l.lineTotalCost),
      qcStatus: l.qcStatus,
      batchNo: l.batchNo ?? undefined,
      expiryDate: l.expiryDate ?? undefined,
      invoicedBaseQty: toNumeric(l.invoicedBaseQty),
      notes: l.notes,
    })),
  };
}

function mapPurchaseInvoice(pi: any): PurchaseInvoiceRecord {
  return {
    id: pi.id,
    companyId: pi.companyId,
    branchId: pi.branchId,
    invoiceNo: pi.invoiceNo,
    vendorInvoiceNo: pi.vendorInvoiceNo,
    date: pi.date,
    dueDate: pi.dueDate ?? undefined,
    supplierId: pi.supplierId,
    supplierName: pi.supplierName,
    warehouseId: pi.warehouseId,
    purchaseOrderId: pi.purchaseOrderId ?? undefined,
    goodsReceiptId: pi.goodsReceiptId ?? undefined,
    paymentType: pi.paymentType as PurchaseInvoiceRecord['paymentType'],
    cashboxId: pi.cashboxId ?? undefined,
    currencyCode: pi.currencyCode,
    exchangeRate: toNumeric(pi.exchangeRate, 1),
    subtotal: toNumeric(pi.subtotal),
    discountTotal: toNumeric(pi.discountTotal),
    taxTotal: toNumeric(pi.taxTotal),
    landedCostTotal: toNumeric(pi.landedCostTotal),
    netTotal: toNumeric(pi.netTotal),
    paidAmount: toNumeric(pi.paidAmount),
    remainingAmount: toNumeric(pi.remainingAmount),
    status: pi.status,
    isPosted: pi.isPosted,
    journalEntryId: pi.journalEntryId ?? undefined,
    notes: pi.notes,
    createdBy: pi.createdBy ?? undefined,
    postedBy: pi.postedBy ?? undefined,
    lines: (pi.lines ?? []).map((l: any) => ({
      id: l.id,
      itemId: l.itemId,
      itemName: l.itemName,
      locationId: l.locationId ?? undefined,
      goodsReceiptLineId: l.goodsReceiptLineId ?? undefined,
      unitName: l.unitName,
      qty: toNumeric(l.qty),
      conversionFactor: toNumeric(l.conversionFactor, 1),
      baseQty: toNumeric(l.baseQty),
      unitPrice: toNumeric(l.unitPrice),
      discountAmount: toNumeric(l.discountAmount),
      taxAmount: toNumeric(l.taxAmount),
      allocatedExpense: toNumeric(l.allocatedExpense),
      effectiveUnitCost: toNumeric(l.effectiveUnitCost),
      lineTotal: toNumeric(l.lineTotal),
      batchNo: l.batchNo ?? undefined,
      expiryDate: l.expiryDate ?? undefined,
      returnedBaseQty: toNumeric(l.returnedBaseQty),
    })),
    expenseAllocations: (pi.expenseAllocations ?? []).map((e: any) => ({
      id: e.id,
      expenseType: e.expenseType,
      description: e.description,
      amount: toNumeric(e.amount),
      allocationMethod: e.allocationMethod as 'value' | 'qty' | 'weight' | 'manual',
      capitalizeToInventory: e.capitalizeToInventory,
      creditAccountId: e.creditAccountId ?? undefined,
      cashboxId: e.cashboxId ?? undefined,
    })),
  };
}

function mapPurchaseReturn(pr: any): PurchaseReturnRecord {
  return {
    id: pr.id,
    companyId: pr.companyId,
    branchId: pr.branchId,
    returnNo: pr.returnNo,
    date: pr.date,
    supplierId: pr.supplierId,
    supplierName: pr.supplierName,
    warehouseId: pr.warehouseId,
    purchaseInvoiceId: pr.purchaseInvoiceId ?? undefined,
    settlementMode: pr.settlementMode as PurchaseReturnRecord['settlementMode'],
    cashboxId: pr.cashboxId ?? undefined,
    totalAmount: toNumeric(pr.totalAmount),
    status: pr.status,
    isPosted: pr.isPosted,
    journalEntryId: pr.journalEntryId ?? undefined,
    notes: pr.notes,
    lines: (pr.lines ?? []).map((l: any) => ({
      id: l.id,
      itemId: l.itemId,
      itemName: l.itemName,
      locationId: l.locationId ?? undefined,
      unitName: l.unitName,
      qty: toNumeric(l.qty),
      conversionFactor: toNumeric(l.conversionFactor, 1),
      baseQty: toNumeric(l.baseQty),
      unitCost: toNumeric(l.unitCost),
      lineTotal: toNumeric(l.lineTotal),
      reason: l.reason,
    })),
  };
}

export class ProcurementService {
  constructor(private readonly prisma: PrismaClient) {}

  // --------------------------------------------------------------------------
  // 1. PURCHASE REQUESTS
  // --------------------------------------------------------------------------
  async listPurchaseRequests(ctx: RepositoryContext): Promise<PurchaseRequestRecord[]> {
    const rows = await this.prisma.purchaseRequest.findMany({
      where: { companyId: ctx.companyId, isDeleted: false },
      include: { lines: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapPurchaseRequest);
  }

  async createPurchaseRequest(
    ctx: RepositoryContext,
    input: {
      date: string;
      neededDate?: string;
      warehouseId?: string;
      department?: string;
      notes?: string;
      submitImmediately?: boolean;
      lines: Array<{
        itemId: string;
        unitName?: string;
        qty: number;
        estimatedPrice?: number;
        notes?: string;
      }>;
    }
  ): Promise<PurchaseRequestRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      let branchId = ctx.branchId ?? 'br-main';
      if (input.warehouseId) {
        const wh = await tx.inventoryWarehouse.findUnique({ where: { id: input.warehouseId } });
        if (!wh) throw new InventoryInvariantError('المستودع غير موجود.');
        assertTenantScope(ctx.companyId, wh.companyId, ctx.branchId, wh.branchId);
        await assertUserWarehouseAccessTx(tx, ctx, wh.id);
        branchId = wh.branchId;
      }

      const requestNo = await nextSequenceNoTx(tx, ctx.companyId, 'PURCHASE_REQUEST', 'PR', input.date);
      const lineCreates = [];
      for (const l of input.lines) {
        const resolved = await resolveUnitConversionTx(tx, ctx.companyId, l.itemId, l.unitName);
        const baseQty = roundMoney(mulDec(l.qty, resolved.conversionFactor), 4);
        lineCreates.push({
          id: makeId('prl'),
          companyId: ctx.companyId,
          itemId: resolved.item.id,
          itemName: resolved.item.name,
          unitName: resolved.unitName,
          qty: l.qty,
          conversionFactor: resolved.conversionFactor,
          baseQty,
          estimatedPrice: l.estimatedPrice ?? 0,
          notes: l.notes ?? '',
        });
      }

      const created = await tx.purchaseRequest.create({
        data: {
          id: makeId('pr'),
          companyId: ctx.companyId,
          branchId,
          requestNo,
          date: input.date,
          neededDate: input.neededDate ?? null,
          warehouseId: input.warehouseId ?? null,
          department: input.department ?? 'المشتريات',
          status: input.submitImmediately ? 'submitted' : 'draft',
          notes: input.notes ?? '',
          createdBy: ctx.actorUid,
          lines: { create: lineCreates },
        },
        include: { lines: true },
      });
      return mapPurchaseRequest(created);
    });
  }

  async transitionPurchaseRequest(
    ctx: RepositoryContext,
    id: string,
    nextStatus: 'submitted' | 'approved' | 'rejected'
  ): Promise<PurchaseRequestRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      const pr = await tx.purchaseRequest.findUnique({ where: { id }, include: { lines: true } });
      if (!pr || pr.isDeleted) throw new InventoryInvariantError('طلب الشراء غير موجود.');
      assertTenantScope(ctx.companyId, pr.companyId);

      if (nextStatus === 'approved') {
        await assertMakerCheckerIfEnabledTx(tx, ctx, 'اعتماد طلب الشراء', pr.createdBy);
      }

      const updated = await tx.purchaseRequest.update({
        where: { id },
        data: {
          status: nextStatus,
          ...(nextStatus === 'approved' ? { approvedBy: ctx.actorUid } : {}),
          version: { increment: 1 },
        },
        include: { lines: true },
      });
      return mapPurchaseRequest(updated);
    });
  }

  // --------------------------------------------------------------------------
  // 2. PURCHASE ORDERS
  // --------------------------------------------------------------------------
  async listPurchaseOrders(ctx: RepositoryContext): Promise<PurchaseOrderRecord[]> {
    const rows = await this.prisma.purchaseOrder.findMany({
      where: { companyId: ctx.companyId, isDeleted: false },
      include: { lines: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapPurchaseOrder);
  }

  async createPurchaseOrder(
    ctx: RepositoryContext,
    input: {
      date: string;
      expectedDate?: string;
      supplierId: string;
      warehouseId: string;
      requestId?: string;
      currencyCode?: string;
      exchangeRate?: number;
      paymentTerms?: string;
      notes?: string;
      approveImmediately?: boolean;
      lines: Array<{
        itemId: string;
        unitName?: string;
        qty: number;
        unitPrice: number;
        discountAmount?: number;
        taxAmount?: number;
        notes?: string;
      }>;
    }
  ): Promise<PurchaseOrderRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      const [sup, wh] = await Promise.all([
        tx.farmerSupplier.findUnique({ where: { id: input.supplierId } }),
        tx.inventoryWarehouse.findUnique({ where: { id: input.warehouseId } }),
      ]);
      if (!sup || sup.isDeleted) throw new InventoryInvariantError('المورد غير موجود.');
      assertTenantScope(ctx.companyId, sup.companyId);
      if (!wh || !wh.isActive) throw new InventoryInvariantError('المستودع غير موجود أو متوقف.');
      assertTenantScope(ctx.companyId, wh.companyId, ctx.branchId, wh.branchId);
      await assertUserWarehouseAccessTx(tx, ctx, wh.id);

      const orderNo = await nextSequenceNoTx(tx, ctx.companyId, 'PURCHASE_ORDER', 'PO', input.date);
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
          id: makeId('pol'),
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
          notes: l.notes ?? '',
        });
      }

      const netTotal = roundMoney(subtotal.minus(discountTotal).plus(taxTotal), 2);
      const created = await tx.purchaseOrder.create({
        data: {
          id: makeId('po'),
          companyId: ctx.companyId,
          branchId: wh.branchId,
          orderNo,
          date: input.date,
          expectedDate: input.expectedDate ?? null,
          supplierId: sup.id,
          supplierName: sup.name,
          warehouseId: wh.id,
          requestId: input.requestId ?? null,
          currencyCode: input.currencyCode ?? 'YER',
          exchangeRate: input.exchangeRate ?? 1,
          paymentTerms: input.paymentTerms ?? 'credit',
          status: input.approveImmediately ? 'approved' : 'draft',
          subtotal: roundMoney(subtotal, 2),
          discountTotal: roundMoney(discountTotal, 2),
          taxTotal: roundMoney(taxTotal, 2),
          netTotal,
          notes: input.notes ?? '',
          createdBy: ctx.actorUid,
          ...(input.approveImmediately ? { approvedBy: ctx.actorUid } : {}),
          lines: { create: lineCreates },
        },
        include: { lines: true },
      });

      if (input.requestId) {
        const pr = await tx.purchaseRequest.findUnique({
          where: { id: input.requestId },
          include: { lines: true },
        });
        if (pr && pr.companyId === ctx.companyId) {
          for (const prLine of pr.lines) {
            const matched = lineCreates.find((ol) => ol.itemId === prLine.itemId);
            if (matched) {
              await tx.purchaseRequestLine.update({
                where: { id: prLine.id },
                data: { orderedQty: roundMoney(addDec(toNumeric(prLine.orderedQty), matched.baseQty), 4) },
              });
            }
          }
          await tx.purchaseRequest.update({
            where: { id: pr.id },
            data: { status: 'approved' },
          });
        }
      }

      return mapPurchaseOrder(created);
    });
  }

  async approvePurchaseOrder(ctx: RepositoryContext, orderId: string): Promise<PurchaseOrderRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      const po = await tx.purchaseOrder.findUnique({ where: { id: orderId }, include: { lines: true } });
      if (!po || po.isDeleted) throw new InventoryInvariantError('أمر الشراء غير موجود.');
      assertTenantScope(ctx.companyId, po.companyId);
      if (po.status === 'cancelled' || po.status === 'rejected') {
        throw new InventoryInvariantError('لا يمكن اعتماد أمر شراء ملغى أو مرفوض.');
      }
      await assertMakerCheckerIfEnabledTx(tx, ctx, 'اعتماد أمر الشراء', po.createdBy);

      if (ctx.actorRole !== 'super_admin') {
        const user = await tx.erpUser.findUnique({ where: { uid: ctx.actorUid } });
        if (user?.maxApprovalAmount !== null && user?.maxApprovalAmount !== undefined) {
          const limit = toNumeric(user.maxApprovalAmount);
          if (limit > 0 && toNumeric(po.netTotal) > limit) {
            throw new AccountingInvariantError(
              `تجاوز حد الاعتماد المسموح به للمستخدم (${limit}) لإجمالي أمر الشراء (${toNumeric(po.netTotal)}).`,
              403
            );
          }
        }
      }

      const updated = await tx.purchaseOrder.update({
        where: { id: orderId },
        data: { status: 'approved', approvedBy: ctx.actorUid, version: { increment: 1 } },
        include: { lines: true },
      });
      return mapPurchaseOrder(updated);
    });
  }

  // --------------------------------------------------------------------------
  // 3. GOODS RECEIPTS (GRN + QC + GRNI)
  // --------------------------------------------------------------------------
  async listGoodsReceipts(ctx: RepositoryContext): Promise<GoodsReceiptRecord[]> {
    const rows = await this.prisma.goodsReceipt.findMany({
      where: { companyId: ctx.companyId, isDeleted: false },
      include: { lines: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapGoodsReceipt);
  }

  async createGoodsReceipt(
    ctx: RepositoryContext,
    input: {
      date: string;
      supplierId: string;
      warehouseId: string;
      purchaseOrderId?: string;
      deliveryNoteNo?: string;
      notes?: string;
      postImmediately?: boolean;
      lines: Array<{
        purchaseOrderLineId?: string;
        itemId: string;
        locationId?: string;
        unitName?: string;
        orderedQty?: number;
        receivedQty: number;
        acceptedQty: number;
        rejectedQty?: number;
        unitCost: number;
        qcStatus?: 'accepted' | 'partial' | 'rejected';
        batchNo?: string;
        expiryDate?: string;
        notes?: string;
      }>;
    }
  ): Promise<GoodsReceiptRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      const [sup, wh, settings] = await Promise.all([
        tx.farmerSupplier.findUnique({ where: { id: input.supplierId } }),
        tx.inventoryWarehouse.findUnique({ where: { id: input.warehouseId } }),
        tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } }),
      ]);
      if (!sup || sup.isDeleted) throw new InventoryInvariantError('المورد غير موجود.');
      assertTenantScope(ctx.companyId, sup.companyId);
      if (!wh || !wh.isActive) throw new InventoryInvariantError('المستودع غير موجود أو متوقف.');
      assertTenantScope(ctx.companyId, wh.companyId, ctx.branchId, wh.branchId);
      await assertUserWarehouseAccessTx(tx, ctx, wh.id);

      let poLinesById = new Map<string, any>();
      if (input.purchaseOrderId) {
        const po = await tx.purchaseOrder.findUnique({
          where: { id: input.purchaseOrderId },
          include: { lines: true },
        });
        if (!po || po.isDeleted) throw new InventoryInvariantError('أمر الشراء المرتبط غير موجود.');
        assertTenantScope(ctx.companyId, po.companyId);
        if (!['approved', 'partial_received'].includes(po.status)) {
          throw new InventoryInvariantError('يجب اعتماد أمر الشراء قبل استلام البضاعة عليه.');
        }
        poLinesById = new Map(po.lines.map((l) => [l.id, l]));
      }

      const overTolerancePct = toNumeric(settings?.allowOverReceiptPercent, 0);
      const receiptNo = await nextSequenceNoTx(tx, ctx.companyId, 'GOODS_RECEIPT', 'GRN', input.date);
      let totalAcceptedCost = dec(0);
      const lineCreates = [];

      for (const l of input.lines) {
        const rejected = l.rejectedQty ?? Math.max(0, subDec(l.receivedQty, l.acceptedQty).toNumber());
        if (roundMoney(addDec(l.acceptedQty, rejected), 4) > roundMoney(l.receivedQty + 0.001, 4)) {
          throw new InventoryInvariantError('مجموع الكمية المقبولة والمرفوضة يتجاوز الكمية المستلمة.');
        }
        const resolved = await resolveUnitConversionTx(tx, ctx.companyId, l.itemId, l.unitName);
        const acceptedBaseQty = roundMoney(mulDec(l.acceptedQty, resolved.conversionFactor), 4);

        if (l.purchaseOrderLineId) {
          const poLine = poLinesById.get(l.purchaseOrderLineId);
          if (!poLine) throw new InventoryInvariantError('سطر أمر الشراء غير مطابق.');
          const maxAllowed = mulDec(toNumeric(poLine.baseQty), 1 + overTolerancePct / 100).toNumber();
          const newReceived = roundMoney(addDec(toNumeric(poLine.receivedBaseQty), acceptedBaseQty), 4);
          if (newReceived > maxAllowed + 0.0001) {
            throw new InventoryInvariantError(
              `تجاوز استلام الصنف "${resolved.item.name}" الكمية المعتمدة في أمر الشراء (المسموح حتى ${maxAllowed}، المطلوب تراكمياً ${newReceived}).`
            );
          }
        }

        const lineTotalCost = roundMoney(mulDec(acceptedBaseQty, l.unitCost), 2);
        totalAcceptedCost = totalAcceptedCost.plus(lineTotalCost);
        const effectiveUnitBaseCost = acceptedBaseQty > 0 ? roundMoney(dec(lineTotalCost).dividedBy(acceptedBaseQty), 4) : l.unitCost;

        lineCreates.push({
          id: makeId('grnl'),
          companyId: ctx.companyId,
          purchaseOrderLineId: l.purchaseOrderLineId ?? null,
          itemId: resolved.item.id,
          itemName: resolved.item.name,
          locationId: l.locationId ?? null,
          unitName: resolved.unitName,
          orderedQty: l.orderedQty ?? 0,
          receivedQty: l.receivedQty,
          acceptedQty: l.acceptedQty,
          rejectedQty: rejected,
          conversionFactor: resolved.conversionFactor,
          acceptedBaseQty,
          unitCost: effectiveUnitBaseCost,
          lineTotalCost,
          qcStatus: l.qcStatus ?? (rejected > 0 && l.acceptedQty > 0 ? 'partial' : l.acceptedQty === 0 ? 'rejected' : 'accepted'),
          batchNo: l.batchNo ?? null,
          expiryDate: l.expiryDate ?? null,
          notes: l.notes ?? '',
        });
      }

      const created = await tx.goodsReceipt.create({
        data: {
          id: makeId('grn'),
          companyId: ctx.companyId,
          branchId: wh.branchId,
          receiptNo,
          date: input.date,
          supplierId: sup.id,
          supplierName: sup.name,
          warehouseId: wh.id,
          purchaseOrderId: input.purchaseOrderId ?? null,
          deliveryNoteNo: input.deliveryNoteNo ?? '',
          status: 'draft',
          totalAcceptedCost: roundMoney(totalAcceptedCost, 2),
          notes: input.notes ?? '',
          createdBy: ctx.actorUid,
          lines: { create: lineCreates },
        },
        include: { lines: true },
      });

      if (input.postImmediately) {
        return this.postGoodsReceiptTx(tx, ctx, created.id, true);
      }
      return mapGoodsReceipt(created);
    });
  }

  async postGoodsReceipt(ctx: RepositoryContext, receiptId: string): Promise<GoodsReceiptRecord> {
    return withDbTransaction(this.prisma, async (tx) => this.postGoodsReceiptTx(tx, ctx, receiptId, false));
  }

  private async postGoodsReceiptTx(
    tx: any,
    ctx: RepositoryContext,
    receiptId: string,
    bypassMakerChecker: boolean
  ): Promise<GoodsReceiptRecord> {
    const grn = await tx.goodsReceipt.findUnique({ where: { id: receiptId }, include: { lines: true } });
    if (!grn || grn.isDeleted) throw new InventoryInvariantError('إشعار الاستلام غير موجود.');
    assertTenantScope(ctx.companyId, grn.companyId);
    if (grn.status === 'posted' || grn.status === 'invoiced') {
      throw new InventoryInvariantError('إشعار الاستلام مرحّل مسبقاً.');
    }
    if (!bypassMakerChecker) {
      await assertMakerCheckerIfEnabledTx(tx, ctx, 'اعتماد وترحيل استلام بضاعة', grn.createdBy);
    }

    const coa = await ensureCommercialChartAccountsTx(tx, ctx.companyId);
    let totalCostPosted = dec(0);

    for (const line of grn.lines) {
      const acceptedBase = toNumeric(line.acceptedBaseQty);
      if (acceptedBase > 0) {
        const stockIn = await applyOwnedStockInTx(tx, ctx, {
          warehouseId: grn.warehouseId,
          locationId: line.locationId,
          itemId: line.itemId,
          movementType: 'PURCHASE_IN',
          baseQty: acceptedBase,
          originalQty: toNumeric(line.acceptedQty),
          unitName: line.unitName,
          conversionFactor: toNumeric(line.conversionFactor, 1),
          unitCost: toNumeric(line.unitCost),
          date: grn.date,
          idempotencyKey: `grn:${grn.id}:${line.id}`,
          referenceNo: grn.receiptNo,
          sourceDocType: 'goods_receipt',
          sourceDocId: grn.id,
          batchNo: line.batchNo,
          expiryDate: line.expiryDate,
          notes: `استلام مخزني (${grn.receiptNo}) — ${grn.supplierName}`,
        });
        totalCostPosted = totalCostPosted.plus(stockIn.totalCost);
      }

      if (line.purchaseOrderLineId && acceptedBase > 0) {
        const poLine = await tx.purchaseOrderLine.findUnique({ where: { id: line.purchaseOrderLineId } });
        if (poLine) {
          await tx.purchaseOrderLine.update({
            where: { id: poLine.id },
            data: { receivedBaseQty: roundMoney(addDec(toNumeric(poLine.receivedBaseQty), acceptedBase), 4) },
          });
        }
      }
    }

    if (grn.purchaseOrderId) {
      const po = await tx.purchaseOrder.findUnique({
        where: { id: grn.purchaseOrderId },
        include: { lines: true },
      });
      if (po) {
        const allReceived = po.lines.every((pl: any) => toNumeric(pl.receivedBaseQty) >= toNumeric(pl.baseQty) - 0.001);
        await tx.purchaseOrder.update({
          where: { id: po.id },
          data: { status: allReceived ? 'received' : 'partial_received' },
        });
      }
    }

    const totalNum = roundMoney(totalCostPosted, 2);
    let journalEntryId: string | null = null;
    if (totalNum > 0) {
      const je = await postCommercialJournalTx(tx, ctx, {
        idPrefix: 'je-grn',
        date: grn.date,
        type: 'قيد استلام مخزني',
        reference: grn.receiptNo,
        description: `إثبات استلام بضاعة مملوكة للوكالة (${grn.receiptNo}) من المورد ${grn.supplierName}`,
        sourceType: 'procurement_grn',
        sourceId: grn.id,
        sourceRefKey: `goods_receipt:${grn.id}`,
        lines: [
          {
            accountId: coa.inventoryAcc.id,
            accountCode: coa.inventoryAcc.code,
            accountName: coa.inventoryAcc.name,
            debit: totalNum,
            credit: 0,
            description: `دخول مخزون مملوك — إشعار ${grn.receiptNo}`,
          },
          {
            accountId: coa.grniAcc.id,
            accountCode: coa.grniAcc.code,
            accountName: coa.grniAcc.name,
            partyKind: 'supplier',
            partyId: grn.supplierId,
            partyName: grn.supplierName,
            debit: 0,
            credit: totalNum,
            description: `بضاعة مستلمة غير مفوترة (GRNI) — ${grn.supplierName}`,
          },
        ],
      });
      journalEntryId = je.id;
    }

    const updated = await tx.goodsReceipt.update({
      where: { id: grn.id },
      data: {
        status: 'posted',
        approvedBy: ctx.actorUid,
        postedBy: ctx.actorUid,
        postedAt: new Date().toISOString(),
        journalEntryId,
        version: { increment: 1 },
      },
      include: { lines: true },
    });
    return mapGoodsReceipt(updated);
  }

  // --------------------------------------------------------------------------
  // 4. PURCHASE INVOICES (+ LANDED COST ALLOCATOR)
  // --------------------------------------------------------------------------
  async listPurchaseInvoices(ctx: RepositoryContext): Promise<PurchaseInvoiceRecord[]> {
    const rows = await this.prisma.purchaseInvoice.findMany({
      where: { companyId: ctx.companyId, isDeleted: false },
      include: { lines: true, expenseAllocations: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapPurchaseInvoice);
  }

  async createPurchaseInvoice(
    ctx: RepositoryContext,
    input: {
      vendorInvoiceNo?: string;
      date: string;
      dueDate?: string;
      supplierId: string;
      warehouseId: string;
      purchaseOrderId?: string;
      goodsReceiptId?: string;
      paymentType: 'cash' | 'credit' | 'mixed';
      cashboxId?: string;
      paidAmount?: number;
      currencyCode?: string;
      exchangeRate?: number;
      notes?: string;
      postImmediately?: boolean;
      lines: Array<{
        itemId: string;
        locationId?: string;
        goodsReceiptLineId?: string;
        unitName?: string;
        qty: number;
        unitPrice: number;
        discountAmount?: number;
        taxAmount?: number;
        allocatedExpense?: number;
        batchNo?: string;
        expiryDate?: string;
      }>;
      expenseAllocations?: Array<{
        expenseType: string;
        description?: string;
        amount: number;
        allocationMethod: 'value' | 'qty' | 'weight' | 'manual';
        capitalizeToInventory: boolean;
        creditAccountId?: string;
        cashboxId?: string;
      }>;
    }
  ): Promise<PurchaseInvoiceRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      const [sup, wh, settings] = await Promise.all([
        tx.farmerSupplier.findUnique({ where: { id: input.supplierId } }),
        tx.inventoryWarehouse.findUnique({ where: { id: input.warehouseId } }),
        tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } }),
      ]);
      if (!sup || sup.isDeleted) throw new InventoryInvariantError('المورد غير موجود.');
      assertTenantScope(ctx.companyId, sup.companyId);
      if (!wh || !wh.isActive) throw new InventoryInvariantError('المستودع غير موجود أو متوقف.');
      assertTenantScope(ctx.companyId, wh.companyId, ctx.branchId, wh.branchId);
      await assertUserWarehouseAccessTx(tx, ctx, wh.id);

      const vendorInvNo = (input.vendorInvoiceNo ?? '').trim();
      if (vendorInvNo && !settings?.allowDuplicateVendorInvoice) {
        const dup = await tx.purchaseInvoice.findFirst({
          where: {
            companyId: ctx.companyId,
            supplierId: sup.id,
            vendorInvoiceNo: vendorInvNo,
            isDeleted: false,
            status: { not: 'reversed' },
          },
        });
        if (dup) {
          throw new InventoryInvariantError(
            `رقم فاتورة المورد (${vendorInvNo}) مسجل مسبقاً لهذا المورد في الفاتورة (${dup.invoiceNo}).`
          );
        }
      }

      const invoiceNo = await nextSequenceNoTx(tx, ctx.companyId, 'PURCHASE_INVOICE', 'PI', input.date);
      let subtotal = dec(0);
      let discountTotal = dec(0);
      let taxTotal = dec(0);

      const resolvedLines: Array<{
        id: string;
        itemId: string;
        itemName: string;
        locationId: string | null;
        goodsReceiptLineId: string | null;
        unitName: string;
        qty: number;
        conversionFactor: number;
        baseQty: number;
        unitPrice: number;
        discountAmount: number;
        taxAmount: number;
        lineTotal: number;
        allocatedExpense: number;
        batchNo: string | null;
        expiryDate: string | null;
      }> = [];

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
        resolvedLines.push({
          id: makeId('pil'),
          itemId: resolved.item.id,
          itemName: resolved.item.name,
          locationId: l.locationId ?? null,
          goodsReceiptLineId: l.goodsReceiptLineId ?? null,
          unitName: resolved.unitName,
          qty: l.qty,
          conversionFactor: resolved.conversionFactor,
          baseQty,
          unitPrice: l.unitPrice,
          discountAmount: disc,
          taxAmount: tax,
          lineTotal,
          allocatedExpense: roundMoney(l.allocatedExpense ?? 0, 2),
          batchNo: l.batchNo ?? null,
          expiryDate: l.expiryDate ?? null,
        });
      }

      // Allocate capitalized landed-cost expenses across lines
      const expenseCreates = (input.expenseAllocations ?? []).map((e) => ({
        id: makeId('pea'),
        companyId: ctx.companyId,
        expenseType: e.expenseType,
        description: e.description ?? '',
        amount: roundMoney(e.amount, 2),
        allocationMethod: e.allocationMethod,
        capitalizeToInventory: e.capitalizeToInventory,
        creditAccountId: e.creditAccountId ?? null,
        cashboxId: e.cashboxId ?? null,
      }));

      let totalCapitalizedExpense = dec(0);
      const nonManualAllocations = expenseCreates.filter((e) => e.capitalizeToInventory && e.amount > 0);
      const manualOverridesPresent = resolvedLines.some((l) => l.allocatedExpense > 0);
      if (!manualOverridesPresent) {
        for (const l of resolvedLines) l.allocatedExpense = 0;
      }

      for (const exp of nonManualAllocations) {
        totalCapitalizedExpense = totalCapitalizedExpense.plus(exp.amount);
        if (exp.allocationMethod === 'manual') continue;
        const totalBasis = resolvedLines.reduce((acc, l) => {
          if (exp.allocationMethod === 'qty' || exp.allocationMethod === 'weight') return acc.plus(l.baseQty);
          return acc.plus(l.lineTotal);
        }, dec(0));

        let remainingToDistribute = dec(exp.amount);
        resolvedLines.forEach((l, idx) => {
          const isLast = idx === resolvedLines.length - 1;
          let share = 0;
          if (isLast) {
            share = roundMoney(remainingToDistribute, 2);
          } else if (totalBasis.gt(0)) {
            const basis = exp.allocationMethod === 'qty' || exp.allocationMethod === 'weight' ? dec(l.baseQty) : dec(l.lineTotal);
            share = roundMoney(dec(exp.amount).times(basis).dividedBy(totalBasis), 2);
            remainingToDistribute = remainingToDistribute.minus(share);
          }
          l.allocatedExpense = roundMoney(addDec(l.allocatedExpense, share), 2);
        });
      }

      if (manualOverridesPresent && nonManualAllocations.every((e) => e.allocationMethod === 'manual')) {
        totalCapitalizedExpense = resolvedLines.reduce((acc, l) => acc.plus(l.allocatedExpense), dec(0));
      }

      const landedCostTotal = roundMoney(totalCapitalizedExpense, 2);
      const netTotal = roundMoney(subtotal.minus(discountTotal).plus(taxTotal), 2);
      const paidAmount =
        input.paymentType === 'cash'
          ? netTotal
          : input.paymentType === 'credit'
          ? 0
          : Math.min(netTotal, roundMoney(input.paidAmount ?? 0, 2));
      const remainingAmount = roundMoney(subDec(netTotal, paidAmount), 2);

      const created = await tx.purchaseInvoice.create({
        data: {
          id: makeId('pi'),
          companyId: ctx.companyId,
          branchId: wh.branchId,
          invoiceNo,
          vendorInvoiceNo: vendorInvNo,
          date: input.date,
          dueDate: input.dueDate ?? null,
          supplierId: sup.id,
          supplierName: sup.name,
          warehouseId: wh.id,
          purchaseOrderId: input.purchaseOrderId ?? null,
          goodsReceiptId: input.goodsReceiptId ?? null,
          paymentType: input.paymentType,
          cashboxId: input.cashboxId ?? null,
          currencyCode: input.currencyCode ?? 'YER',
          exchangeRate: input.exchangeRate ?? 1,
          subtotal: roundMoney(subtotal, 2),
          discountTotal: roundMoney(discountTotal, 2),
          taxTotal: roundMoney(taxTotal, 2),
          landedCostTotal,
          netTotal,
          paidAmount,
          remainingAmount,
          status: 'draft',
          isPosted: false,
          notes: input.notes ?? '',
          createdBy: ctx.actorUid,
          lines: {
            create: resolvedLines.map((l) => {
              const totalCapitalizedForLine = addDec(l.lineTotal, l.allocatedExpense);
              const effUnitCost = l.baseQty > 0 ? roundMoney(dec(totalCapitalizedForLine).dividedBy(l.baseQty), 4) : l.unitPrice;
              return {
                id: l.id,
                companyId: ctx.companyId,
                itemId: l.itemId,
                itemName: l.itemName,
                locationId: l.locationId,
                goodsReceiptLineId: l.goodsReceiptLineId,
                unitName: l.unitName,
                qty: l.qty,
                conversionFactor: l.conversionFactor,
                baseQty: l.baseQty,
                unitPrice: l.unitPrice,
                discountAmount: l.discountAmount,
                taxAmount: l.taxAmount,
                allocatedExpense: l.allocatedExpense,
                effectiveUnitCost: effUnitCost,
                lineTotal: l.lineTotal,
                batchNo: l.batchNo,
                expiryDate: l.expiryDate,
              };
            }),
          },
          ...(expenseCreates.length ? { expenseAllocations: { create: expenseCreates } } : {}),
        },
        include: { lines: true, expenseAllocations: true },
      });

      if (input.postImmediately) {
        return this.postPurchaseInvoiceTx(tx, ctx, created.id, true);
      }
      return mapPurchaseInvoice(created);
    });
  }

  async postPurchaseInvoice(ctx: RepositoryContext, invoiceId: string): Promise<PurchaseInvoiceRecord> {
    return withDbTransaction(this.prisma, async (tx) => this.postPurchaseInvoiceTx(tx, ctx, invoiceId, false));
  }

  private async postPurchaseInvoiceTx(
    tx: any,
    ctx: RepositoryContext,
    invoiceId: string,
    bypassMakerChecker: boolean
  ): Promise<PurchaseInvoiceRecord> {
    const pi = await tx.purchaseInvoice.findUnique({
      where: { id: invoiceId },
      include: { lines: true, expenseAllocations: true },
    });
    if (!pi || pi.isDeleted) throw new InventoryInvariantError('فاتورة الشراء غير موجودة.');
    assertTenantScope(ctx.companyId, pi.companyId);
    if (pi.isPosted) throw new InventoryInvariantError('فاتورة الشراء مرحلة مسبقاً.');
    if (!bypassMakerChecker) {
      await assertMakerCheckerIfEnabledTx(tx, ctx, 'اعتماد وترحيل فاتورة الشراء', pi.createdBy);
    }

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

    let totalInventoryDr = dec(0);
    let totalGrniDr = dec(0);
    let totalVarianceCrOrDr = dec(0);

    for (const line of pi.lines) {
      const baseQty = toNumeric(line.baseQty);
      const effCost = toNumeric(line.effectiveUnitCost);
      const lineMerchNet = toNumeric(line.lineTotal);
      const lineAllocatedExp = toNumeric(line.allocatedExpense);
      const totalLineStockCost = roundMoney(addDec(lineMerchNet, lineAllocatedExp), 2);

      if (line.goodsReceiptLineId) {
        const grnLine = await tx.goodsReceiptLine.findUnique({ where: { id: line.goodsReceiptLineId } });
        if (!grnLine) throw new InventoryInvariantError('سطر الاستلام المرتبط غير موجود.');
        const grnUnitCost = toNumeric(grnLine.unitCost);
        const grnMatchedCost = roundMoney(mulDec(baseQty, grnUnitCost), 2);
        totalGrniDr = totalGrniDr.plus(grnMatchedCost);

        await tx.goodsReceiptLine.update({
          where: { id: grnLine.id },
          data: { invoicedBaseQty: roundMoney(addDec(toNumeric(grnLine.invoicedBaseQty), baseQty), 4) },
        });

        const diff = roundMoney(subDec(totalLineStockCost, grnMatchedCost), 2);
        if (Math.abs(diff) >= 0.01) {
          // Adjust existing FIFO layer + OwnedInventoryBalance proportional to unconsumed qty
          const layer = await tx.ownedInventoryCostLayer.findFirst({
            where: {
              companyId: ctx.companyId,
              warehouseId: pi.warehouseId,
              itemId: line.itemId,
              receiptMovementId: {
                in: (
                  await tx.ownedInventoryMovement.findMany({
                    where: {
                      companyId: ctx.companyId,
                      sourceDocType: 'goods_receipt',
                      sourceDocId: grnLine.receiptId,
                      itemId: line.itemId,
                    },
                    select: { id: true },
                  })
                ).map((m: any) => m.id),
              },
            },
          });

          const totalDiffPerUnit = baseQty > 0 ? dec(diff).dividedBy(baseQty) : dec(0);
          let invAdjAmt = diff;
          if (layer) {
            const remLayerQty = toNumeric(layer.remainingQty);
            const origLayerQty = toNumeric(layer.originalQty);
            const unconsumedRatio = origLayerQty > 0 ? Math.min(1, remLayerQty / origLayerQty) : 1;
            const layerValueAdj = roundMoney(dec(diff).times(unconsumedRatio), 2);
            const consumedAdj = roundMoney(subDec(diff, layerValueAdj), 2);

            await tx.ownedInventoryCostLayer.update({
              where: { id: layer.id },
              data: {
                unitCost: roundMoney(dec(layer.unitCost).plus(totalDiffPerUnit), 4),
                landedCostAdded: roundMoney(addDec(toNumeric(layer.landedCostAdded), lineAllocatedExp), 2),
                purchaseInvoiceId: pi.id,
              },
            });

            if (Math.abs(layerValueAdj) >= 0.01) {
              const bal = await tx.ownedInventoryBalance.findUnique({
                where: {
                  companyId_warehouseId_itemId: {
                    companyId: ctx.companyId,
                    warehouseId: pi.warehouseId,
                    itemId: line.itemId,
                  },
                },
              });
              if (bal) {
                const nextVal = roundMoney(addDec(toNumeric(bal.totalCostValue), layerValueAdj), 2);
                const qtyOnHand = toNumeric(bal.qtyOnHand);
                await tx.ownedInventoryBalance.update({
                  where: { id: bal.id },
                  data: {
                    totalCostValue: nextVal,
                    avgCost: qtyOnHand > 0 ? roundMoney(dec(nextVal).dividedBy(qtyOnHand), 4) : 0,
                  },
                });
                await syncItemOwnedAggregatesTx(tx, ctx.companyId, line.itemId);
              }
            }
            invAdjAmt = layerValueAdj;
            totalVarianceCrOrDr = totalVarianceCrOrDr.plus(consumedAdj);
          } else {
            // No layer found — fallback to COGS/variance adjustment so GL & stock stay in sync
            totalVarianceCrOrDr = totalVarianceCrOrDr.plus(diff);
            invAdjAmt = 0;
          }
          totalInventoryDr = totalInventoryDr.plus(invAdjAmt);
        }
      } else {
        // Direct Purchase Invoice: adds stock straight into Owned Inventory at effectiveUnitCost (includes landed costs)
        const stockIn = await applyOwnedStockInTx(tx, ctx, {
          warehouseId: pi.warehouseId,
          locationId: line.locationId,
          itemId: line.itemId,
          movementType: 'PURCHASE_IN',
          baseQty,
          originalQty: toNumeric(line.qty),
          unitName: line.unitName,
          conversionFactor: toNumeric(line.conversionFactor, 1),
          unitCost: effCost,
          date: pi.date,
          idempotencyKey: `pi:${pi.id}:${line.id}`,
          referenceNo: pi.invoiceNo,
          sourceDocType: 'purchase_invoice',
          sourceDocId: pi.id,
          purchaseInvoiceId: pi.id,
          batchNo: line.batchNo,
          expiryDate: line.expiryDate,
          notes: `فاتورة مشتريات تجارية (${pi.invoiceNo}) — ${pi.supplierName}`,
        });
        totalInventoryDr = totalInventoryDr.plus(stockIn.totalCost);
        // Any tiny 0.01 rounding between effCost*qty and totalLineStockCost goes to variance
        const roundingDiff = roundMoney(subDec(totalLineStockCost, stockIn.totalCost), 2);
        if (Math.abs(roundingDiff) >= 0.01) {
          totalVarianceCrOrDr = totalVarianceCrOrDr.plus(roundingDiff);
        }
      }
    }

    // Update PurchaseOrder invoiced quantities & GRN status if linked
    if (pi.goodsReceiptId) {
      const grn = await tx.goodsReceipt.findUnique({ where: { id: pi.goodsReceiptId }, include: { lines: true } });
      if (grn) {
        const allInvoiced = grn.lines.every((gl: any) => toNumeric(gl.invoicedBaseQty) >= toNumeric(gl.acceptedBaseQty) - 0.001);
        if (allInvoiced) {
          await tx.goodsReceipt.update({ where: { id: grn.id }, data: { status: 'invoiced' } });
        }
      }
    }
    if (pi.purchaseOrderId) {
      const po = await tx.purchaseOrder.findUnique({ where: { id: pi.purchaseOrderId }, include: { lines: true } });
      if (po) {
        for (const l of pi.lines) {
          const poLine = po.lines.find((pl: any) => pl.itemId === l.itemId);
          if (poLine) {
            await tx.purchaseOrderLine.update({
              where: { id: poLine.id },
              data: { invoicedBaseQty: roundMoney(addDec(toNumeric(poLine.invoicedBaseQty), toNumeric(l.baseQty)), 4) },
            });
          }
        }
      }
    }

    // Build GL lines: Debit side (Inventory, GRNI, Variance/Consumed Landed Diff)
    const invDr = roundMoney(totalInventoryDr, 2);
    if (invDr > 0) {
      jeLines.push({
        accountId: coa.inventoryAcc.id,
        accountCode: coa.inventoryAcc.code,
        accountName: coa.inventoryAcc.name,
        debit: invDr,
        credit: 0,
        description: `إثبات تكلفة مخزون مملوك — فاتورة شراء ${pi.invoiceNo}`,
      });
    } else if (invDr < 0) {
      jeLines.push({
        accountId: coa.inventoryAcc.id,
        accountCode: coa.inventoryAcc.code,
        accountName: coa.inventoryAcc.name,
        debit: 0,
        credit: Math.abs(invDr),
        description: `تخفيض فرق سعر فاتورة شراء عن الاستلام ${pi.invoiceNo}`,
      });
    }

    const grniDr = roundMoney(totalGrniDr, 2);
    if (grniDr > 0) {
      jeLines.push({
        accountId: coa.grniAcc.id,
        accountCode: coa.grniAcc.code,
        accountName: coa.grniAcc.name,
        partyKind: 'supplier',
        partyId: pi.supplierId,
        partyName: pi.supplierName,
        debit: grniDr,
        credit: 0,
        description: `إقفال حساب بضاعة مستلمة غير مفوترة — ${pi.invoiceNo}`,
      });
    }

    // Non-capitalized expenses go straight to expense account
    let nonCapTotal = dec(0);
    const expenseCreditLines: typeof jeLines = [];
    for (const exp of pi.expenseAllocations ?? []) {
      const amt = toNumeric(exp.amount);
      if (amt <= 0) continue;
      if (!exp.capitalizeToInventory) {
        nonCapTotal = nonCapTotal.plus(amt);
        jeLines.push({
          accountId: coa.inventoryVarianceExpenseAcc.id,
          accountCode: coa.inventoryVarianceExpenseAcc.code,
          accountName: coa.inventoryVarianceExpenseAcc.name,
          debit: amt,
          credit: 0,
          description: `مصروف شراء غير مرسمل (${exp.expenseType}) — ${pi.invoiceNo}`,
        });
      }
      let creditAcc = coa.expenseClearingAcc;
      if (exp.cashboxId) {
        creditAcc = await resolveCashboxChartAccountTx(tx, ctx.companyId, exp.cashboxId, coa.cashAcc);
      } else if (exp.creditAccountId) {
        const customAcc = await tx.chartAccount.findUnique({ where: { id: exp.creditAccountId } });
        if (customAcc && !customAcc.isGroup) {
          creditAcc = { id: customAcc.id, code: customAcc.code, name: customAcc.name };
        }
      }
      expenseCreditLines.push({
        accountId: creditAcc.id,
        accountCode: creditAcc.code,
        accountName: creditAcc.name,
        debit: 0,
        credit: amt,
        description: `استحقاق/سداد مصروف شراء (${exp.expenseType}) — ${pi.invoiceNo}`,
      });
    }

    const varianceAmt = roundMoney(totalVarianceCrOrDr, 2);
    if (varianceAmt > 0) {
      jeLines.push({
        accountId: coa.cogsAcc.id,
        accountCode: coa.cogsAcc.code,
        accountName: coa.cogsAcc.name,
        debit: varianceAmt,
        credit: 0,
        description: `فروق تسعير/رسملة كميات منصرفة — ${pi.invoiceNo}`,
      });
    } else if (varianceAmt < 0) {
      jeLines.push({
        accountId: coa.cogsAcc.id,
        accountCode: coa.cogsAcc.code,
        accountName: coa.cogsAcc.name,
        debit: 0,
        credit: Math.abs(varianceAmt),
        description: `وفر تسعير كميات منصرفة — ${pi.invoiceNo}`,
      });
    }

    // Credit side: Cashbox for paidAmount + AP Supplier for remainingAmount + Expense Credits
    const paidNum = toNumeric(pi.paidAmount);
    const remNum = toNumeric(pi.remainingAmount);
    if (paidNum > 0) {
      const cashAcc = await resolveCashboxChartAccountTx(tx, ctx.companyId, pi.cashboxId, coa.cashAcc);
      jeLines.push({
        accountId: cashAcc.id,
        accountCode: cashAcc.code,
        accountName: cashAcc.name,
        debit: 0,
        credit: paidNum,
        description: `سداد نقدي فاتورة شراء ${pi.invoiceNo} — ${pi.supplierName}`,
      });
    }
    if (remNum > 0) {
      jeLines.push({
        accountId: coa.apSuppliersAcc.id,
        accountCode: coa.apSuppliersAcc.code,
        accountName: coa.apSuppliersAcc.name,
        partyKind: 'supplier',
        partyId: pi.supplierId,
        partyName: pi.supplierName,
        debit: 0,
        credit: remNum,
        description: `استحقاق آجل للمورد ${pi.supplierName} — فاتورة ${pi.invoiceNo}`,
      });
    }
    jeLines.push(...expenseCreditLines);

    const je = await postCommercialJournalTx(tx, ctx, {
      idPrefix: 'je-pi',
      date: pi.date,
      type: 'قيد مشتريات',
      reference: pi.invoiceNo,
      description: `ترحيل فاتورة مشتريات تجارية (${pi.invoiceNo}) من ${pi.supplierName}`,
      sourceType: 'purchase_invoice',
      sourceId: pi.id,
      sourceRefKey: `purchase_invoice:${pi.id}`,
      currencyCode: pi.currencyCode,
      exchangeRate: toNumeric(pi.exchangeRate, 1),
      lines: jeLines,
    });

    const updated = await tx.purchaseInvoice.update({
      where: { id: pi.id },
      data: {
        status: 'posted',
        isPosted: true,
        approvedBy: ctx.actorUid,
        postedBy: ctx.actorUid,
        postedAt: new Date().toISOString(),
        journalEntryId: je.id,
        version: { increment: 1 },
      },
      include: { lines: true, expenseAllocations: true },
    });
    return mapPurchaseInvoice(updated);
  }

  // --------------------------------------------------------------------------
  // 5. PURCHASE RETURNS
  // --------------------------------------------------------------------------
  async listPurchaseReturns(ctx: RepositoryContext): Promise<PurchaseReturnRecord[]> {
    const rows = await this.prisma.purchaseReturn.findMany({
      where: { companyId: ctx.companyId, isDeleted: false },
      include: { lines: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapPurchaseReturn);
  }

  async createAndPostPurchaseReturn(
    ctx: RepositoryContext,
    input: {
      date: string;
      supplierId: string;
      warehouseId: string;
      purchaseInvoiceId?: string;
      settlementMode: 'credit_note' | 'cash_refund';
      cashboxId?: string;
      notes?: string;
      lines: Array<{
        itemId: string;
        locationId?: string;
        unitName?: string;
        qty: number;
        unitCost: number;
        reason?: string;
      }>;
    }
  ): Promise<PurchaseReturnRecord> {
    return withDbTransaction(this.prisma, async (tx) => {
      const [sup, wh] = await Promise.all([
        tx.farmerSupplier.findUnique({ where: { id: input.supplierId } }),
        tx.inventoryWarehouse.findUnique({ where: { id: input.warehouseId } }),
      ]);
      if (!sup || sup.isDeleted) throw new InventoryInvariantError('المورد غير موجود.');
      assertTenantScope(ctx.companyId, sup.companyId);
      if (!wh || !wh.isActive) throw new InventoryInvariantError('المستودع غير موجود.');
      assertTenantScope(ctx.companyId, wh.companyId, ctx.branchId, wh.branchId);
      await assertUserWarehouseAccessTx(tx, ctx, wh.id);

      let piLinesByItem = new Map<string, any>();
      if (input.purchaseInvoiceId) {
        const pi = await tx.purchaseInvoice.findUnique({
          where: { id: input.purchaseInvoiceId },
          include: { lines: true },
        });
        if (!pi || !pi.isPosted) throw new InventoryInvariantError('فاتورة الشراء الأصلية غير موجودة أو غير مرحلة.');
        assertTenantScope(ctx.companyId, pi.companyId);
        piLinesByItem = new Map(pi.lines.map((l) => [l.itemId, l]));
      }

      const returnNo = await nextSequenceNoTx(tx, ctx.companyId, 'PURCHASE_RETURN', 'PRN', input.date);
      const coa = await ensureCommercialChartAccountsTx(tx, ctx.companyId);
      const returnId = makeId('prn');
      let totalReturnAmount = dec(0);
      let totalInvCredited = dec(0);
      const lineCreates = [];

      for (const l of input.lines) {
        const resolved = await resolveUnitConversionTx(tx, ctx.companyId, l.itemId, l.unitName);
        const baseQty = roundMoney(mulDec(l.qty, resolved.conversionFactor), 4);
        const piLine = piLinesByItem.get(resolved.item.id);
        if (piLine) {
          const returnable = roundMoney(subDec(toNumeric(piLine.baseQty), toNumeric(piLine.returnedBaseQty)), 4);
          if (baseQty > returnable + 0.001) {
            throw new InventoryInvariantError(
              `الكمية المرتجعة للصنف "${resolved.item.name}" (${baseQty}) تتجاوز الكمية المتاحة للإرجاع في الفاتورة (${returnable}).`
            );
          }
          await tx.purchaseInvoiceLine.update({
            where: { id: piLine.id },
            data: { returnedBaseQty: roundMoney(addDec(toNumeric(piLine.returnedBaseQty), baseQty), 4) },
          });
        }

        const out = await applyOwnedStockOutTx(tx, ctx, {
          warehouseId: wh.id,
          locationId: l.locationId,
          itemId: resolved.item.id,
          movementType: 'PURCHASE_RETURN',
          baseQty,
          originalQty: l.qty,
          unitName: resolved.unitName,
          conversionFactor: resolved.conversionFactor,
          date: input.date,
          idempotencyKey: `prn:${returnId}:${resolved.item.id}:${lineCreates.length}`,
          referenceNo: returnNo,
          sourceDocType: 'purchase_return',
          sourceDocId: returnId,
          notes: l.reason || `مرتجع مشتريات (${returnNo})`,
        });

        const lineTotal = roundMoney(mulDec(baseQty, l.unitCost), 2);
        totalReturnAmount = totalReturnAmount.plus(lineTotal);
        totalInvCredited = totalInvCredited.plus(out.valuationCostTotal);

        lineCreates.push({
          id: makeId('prnl'),
          companyId: ctx.companyId,
          itemId: resolved.item.id,
          itemName: resolved.item.name,
          locationId: l.locationId ?? null,
          unitName: resolved.unitName,
          qty: l.qty,
          conversionFactor: resolved.conversionFactor,
          baseQty,
          unitCost: l.unitCost,
          lineTotal,
          reason: l.reason ?? '',
        });
      }

      const retAmtNum = roundMoney(totalReturnAmount, 2);
      const invCrNum = roundMoney(totalInvCredited, 2);
      const debitAcc =
        input.settlementMode === 'cash_refund'
          ? await resolveCashboxChartAccountTx(tx, ctx.companyId, input.cashboxId, coa.cashAcc)
          : coa.apSuppliersAcc;

      const jeLines = [
        {
          accountId: debitAcc.id,
          accountCode: debitAcc.code,
          accountName: debitAcc.name,
          partyKind: input.settlementMode === 'credit_note' ? 'supplier' : 'none',
          partyId: input.settlementMode === 'credit_note' ? sup.id : null,
          partyName: input.settlementMode === 'credit_note' ? sup.name : null,
          debit: retAmtNum,
          credit: 0,
          description: `مرتجع مشتريات للمورد ${sup.name} — ${returnNo}`,
        },
        {
          accountId: coa.inventoryAcc.id,
          accountCode: coa.inventoryAcc.code,
          accountName: coa.inventoryAcc.name,
          debit: 0,
          credit: invCrNum,
          description: `صرف مخزون مملوك — مرتجع مشتريات ${returnNo}`,
        },
      ];

      const diff = roundMoney(subDec(retAmtNum, invCrNum), 2);
      if (diff > 0.01) {
        jeLines.push({
          accountId: coa.cogsAcc.id,
          accountCode: coa.cogsAcc.code,
          accountName: coa.cogsAcc.name,
          partyKind: 'none',
          partyId: null,
          partyName: null,
          debit: 0,
          credit: diff,
          description: `فرق تكلفة مرتجع مشتريات ${returnNo}`,
        });
      } else if (diff < -0.01) {
        jeLines.push({
          accountId: coa.cogsAcc.id,
          accountCode: coa.cogsAcc.code,
          accountName: coa.cogsAcc.name,
          partyKind: 'none',
          partyId: null,
          partyName: null,
          debit: Math.abs(diff),
          credit: 0,
          description: `فرق تكلفة مرتجع مشتريات ${returnNo}`,
        });
      }

      const je = await postCommercialJournalTx(tx, ctx, {
        idPrefix: 'je-prn',
        date: input.date,
        type: 'قيد مرتجع مشتريات',
        reference: returnNo,
        description: `ترحيل مرتجع مشتريات (${returnNo}) للمورد ${sup.name}`,
        sourceType: 'purchase_return',
        sourceId: returnId,
        sourceRefKey: `purchase_return:${returnId}`,
        lines: jeLines,
      });

      const created = await tx.purchaseReturn.create({
        data: {
          id: returnId,
          companyId: ctx.companyId,
          branchId: wh.branchId,
          returnNo,
          date: input.date,
          supplierId: sup.id,
          supplierName: sup.name,
          warehouseId: wh.id,
          purchaseInvoiceId: input.purchaseInvoiceId ?? null,
          settlementMode: input.settlementMode,
          cashboxId: input.cashboxId ?? null,
          totalAmount: retAmtNum,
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
      return mapPurchaseReturn(created);
    });
  }
}
