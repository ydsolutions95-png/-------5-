import { PrismaClient } from '@prisma/client';
import { addDec, dec, mulDec, roundMoney, subDec, toNumeric } from '../../core/decimalMath';
import type { RepositoryContext } from '../../repositories/contracts';

export class CommercialReportsService {
  constructor(private readonly prisma: PrismaClient) {}

  private canViewProfit(ctx: RepositoryContext): boolean {
    if (ctx.actorRole === 'super_admin') return true;
    return Boolean(ctx.permissions?.includes('reports.profit.view'));
  }

  private canViewValuation(ctx: RepositoryContext): boolean {
    if (ctx.actorRole === 'super_admin') return true;
    return Boolean(
      ctx.permissions?.includes('inventory.valuation.view') || ctx.permissions?.includes('reports.profit.view')
    );
  }

  async getFullCommercialReportBundle(
    ctx: RepositoryContext,
    filters?: { fromDate?: string; toDate?: string; warehouseId?: string; itemId?: string }
  ) {
    const canProfit = this.canViewProfit(ctx);
    const canVal = this.canViewValuation(ctx);
    const fromDate = filters?.fromDate;
    const toDate = filters?.toDate;
    const warehouseId = filters?.warehouseId;
    const itemId = filters?.itemId;

    const [
      items,
      warehouses,
      ownedBalances,
      costLayers,
      movements,
      consignmentLots,
      purchaseOrders,
      goodsReceipts,
      purchaseInvoices,
      purchaseReturns,
      salesInvoices,
      salesReturns,
      coaAccounts,
    ] = await Promise.all([
      this.prisma.produceItem.findMany({ where: { companyId: ctx.companyId, isDeleted: false } }),
      this.prisma.inventoryWarehouse.findMany({ where: { companyId: ctx.companyId } }),
      this.prisma.ownedInventoryBalance.findMany({
        where: {
          companyId: ctx.companyId,
          ...(warehouseId ? { warehouseId } : {}),
          ...(itemId ? { itemId } : {}),
        },
      }),
      this.prisma.ownedInventoryCostLayer.findMany({
        where: {
          companyId: ctx.companyId,
          remainingQty: { gt: 0 },
          ...(warehouseId ? { warehouseId } : {}),
          ...(itemId ? { itemId } : {}),
        },
        orderBy: [{ receivedDate: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.ownedInventoryMovement.findMany({
        where: {
          companyId: ctx.companyId,
          ...(warehouseId ? { warehouseId } : {}),
          ...(itemId ? { itemId } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 400,
      }),
      this.prisma.consignmentStockLot.findMany({
        where: {
          companyId: ctx.companyId,
          ...(warehouseId ? { warehouseId } : {}),
          ...(itemId ? { itemId } : {}),
        },
        include: { supplier: true, item: true, warehouse: true },
      }),
      this.prisma.purchaseOrder.findMany({
        where: { companyId: ctx.companyId, isDeleted: false },
        include: { lines: true },
      }),
      this.prisma.goodsReceipt.findMany({
        where: { companyId: ctx.companyId, isDeleted: false },
        include: { lines: true },
      }),
      this.prisma.purchaseInvoice.findMany({
        where: {
          companyId: ctx.companyId,
          isDeleted: false,
          ...(fromDate || toDate
            ? { date: { ...(fromDate ? { gte: fromDate } : {}), ...(toDate ? { lte: toDate } : {}) } }
            : {}),
        },
        include: { lines: true, expenseAllocations: true },
      }),
      this.prisma.purchaseReturn.findMany({
        where: { companyId: ctx.companyId, isDeleted: false, isPosted: true },
      }),
      this.prisma.commercialSalesInvoice.findMany({
        where: {
          companyId: ctx.companyId,
          isDeleted: false,
          ...(fromDate || toDate
            ? { date: { ...(fromDate ? { gte: fromDate } : {}), ...(toDate ? { lte: toDate } : {}) } }
            : {}),
        },
        include: { lines: true },
      }),
      this.prisma.salesReturn.findMany({
        where: { companyId: ctx.companyId, isDeleted: false, isPosted: true },
        include: { lines: true },
      }),
      this.prisma.chartAccount.findMany({ where: { companyId: ctx.companyId } }),
    ]);

    const itemMap = new Map(items.map((i) => [i.id, i]));
    const whMap = new Map(warehouses.map((w) => [w.id, w]));

    // 1. Owned Inventory Valuation vs Consignment Custody
    let ownedTotalQty = dec(0);
    let ownedReservedQty = dec(0);
    let ownedDamagedQty = dec(0);
    let ownedTotalVal = dec(0);

    const ownedValuationRows = ownedBalances.map((b) => {
      const qtyOnHand = toNumeric(b.qtyOnHand);
      const reservedQty = toNumeric(b.reservedQty);
      const damagedQty = toNumeric(b.damagedQty);
      const nonSellableQty = toNumeric(b.nonSellableQty);
      const availableQty = Math.max(0, roundMoney(qtyOnHand - reservedQty - damagedQty - nonSellableQty, 4));
      const val = toNumeric(b.totalCostValue);
      ownedTotalQty = ownedTotalQty.plus(qtyOnHand);
      ownedReservedQty = ownedReservedQty.plus(reservedQty);
      ownedDamagedQty = ownedDamagedQty.plus(damagedQty);
      ownedTotalVal = ownedTotalVal.plus(val);

      const itemLayers = costLayers.filter((l) => l.warehouseId === b.warehouseId && l.itemId === b.itemId);
      const fifoVal = roundMoney(
        itemLayers.reduce((acc, l) => acc.plus(mulDec(toNumeric(l.remainingQty), toNumeric(l.unitCost))), dec(0)),
        2
      );

      return {
        id: b.id,
        warehouseId: b.warehouseId,
        warehouseName: whMap.get(b.warehouseId)?.name ?? b.warehouseId,
        itemId: b.itemId,
        itemCode: itemMap.get(b.itemId)?.code ?? '',
        itemName: itemMap.get(b.itemId)?.name ?? b.itemId,
        defaultUnit: itemMap.get(b.itemId)?.defaultUnit ?? 'وحدة',
        valuationPolicy: itemMap.get(b.itemId)?.valuationPolicy ?? 'FIFO',
        qtyOnHand,
        reservedQty,
        damagedQty,
        availableQty,
        avgCost: canVal ? toNumeric(b.avgCost) : null,
        totalCostValue: canVal ? val : null,
        fifoValue: canVal ? fifoVal : null,
        activeLayersCount: itemLayers.length,
      };
    });

    const consignmentSummaryRows = consignmentLots.map((lot) => ({
      id: lot.id,
      lotCode: lot.lotCode,
      warehouseName: lot.warehouse?.name ?? lot.warehouseId,
      supplierName: lot.supplier?.name ?? lot.supplierId,
      itemName: lot.item?.name ?? lot.itemId,
      receivedDate: lot.receivedDate,
      receivedQty: toNumeric(lot.receivedQty),
      soldQty: toNumeric(lot.soldQty),
      returnedQty: toNumeric(lot.returnedQty),
      damagedQty: toNumeric(lot.damagedQty),
      remainingQty: toNumeric(lot.remainingQty),
      farmerNetPayable: toNumeric(lot.farmerNetPayable),
      status: lot.status,
    }));

    // 2. Cardex / Movements
    const cardex = movements.map((m) => ({
      id: m.id,
      createdAt: m.createdAt.toISOString(),
      warehouseId: m.warehouseId,
      warehouseName: whMap.get(m.warehouseId)?.name ?? m.warehouseId,
      itemId: m.itemId,
      itemName: itemMap.get(m.itemId)?.name ?? m.itemId,
      ownershipType: m.ownershipType,
      movementType: m.movementType,
      direction: m.direction,
      qty: toNumeric(m.qty),
      unitName: m.unitName ?? itemMap.get(m.itemId)?.defaultUnit ?? 'وحدة',
      originalQty: toNumeric(m.originalQty ?? m.qty),
      conversionFactor: toNumeric(m.conversionFactor, 1),
      unitCost: canVal ? toNumeric(m.unitCost) : null,
      totalCost: canVal ? toNumeric(m.totalCost) : null,
      fifoCostTotal: canVal ? toNumeric(m.fifoCostTotal) : null,
      balanceQtyAfter: toNumeric(m.balanceQtyAfter),
      referenceNo: m.referenceNo,
      sourceDocType: m.sourceDocType,
      batchNo: m.batchNo,
      expiryDate: m.expiryDate,
      notes: m.notes,
    }));

    // 3. Low Stock, Slow Moving & Expiring Batches
    const ownedByItem = new Map<string, number>();
    for (const b of ownedBalances) {
      ownedByItem.set(b.itemId, roundMoney(addDec(ownedByItem.get(b.itemId) ?? 0, toNumeric(b.qtyOnHand)), 4));
    }
    const lowStockAlerts = items
      .filter((it) => {
        const reorder = toNumeric(it.reorderPoint);
        const minStk = toNumeric(it.minStockQty);
        const threshold = Math.max(reorder, minStk);
        if (threshold <= 0) return false;
        const curQty = ownedByItem.get(it.id) ?? 0;
        return curQty <= threshold;
      })
      .map((it) => ({
        itemId: it.id,
        code: it.code,
        name: it.name,
        currentQty: ownedByItem.get(it.id) ?? 0,
        minStockQty: toNumeric(it.minStockQty),
        reorderPoint: toNumeric(it.reorderPoint),
      }));

    const todayStr = new Date().toISOString().slice(0, 10);
    const in30Days = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
    const expiringBatches = costLayers
      .filter((l) => l.expiryDate && l.expiryDate <= in30Days)
      .map((l) => ({
        layerId: l.id,
        itemId: l.itemId,
        itemName: itemMap.get(l.itemId)?.name ?? l.itemId,
        warehouseName: whMap.get(l.warehouseId)?.name ?? l.warehouseId,
        batchNo: l.batchNo ?? '-',
        expiryDate: l.expiryDate!,
        isExpired: l.expiryDate! < todayStr,
        remainingQty: toNumeric(l.remainingQty),
      }));

    // 4. Inventory-to-GL Reconciliation (GL 110401 + 110403 vs OwnedInventoryBalance)
    const invGoodAcc = coaAccounts.find((a) => a.code === '110401');
    const invDamagedAcc = coaAccounts.find((a) => a.code === '110403');
    const grniAcc = coaAccounts.find((a) => a.code === '110402');

    let glGoodInventory = 0;
    let glDamagedInventory = 0;
    let glGrniBalance = 0;
    if (invGoodAcc || invDamagedAcc || grniAcc) {
      const targetAccIds = [invGoodAcc?.id, invDamagedAcc?.id, grniAcc?.id].filter(Boolean) as string[];
      const jlSums = await this.prisma.journalEntryLine.groupBy({
        by: ['accountId'],
        where: {
          companyId: ctx.companyId,
          accountId: { in: targetAccIds },
          journalEntry: { isPosted: true },
        },
        _sum: { debit: true, credit: true },
      });
      const sumByAcc = new Map(jlSums.map((s) => [s.accountId, { dr: toNumeric(s._sum.debit), cr: toNumeric(s._sum.credit) }]));
      if (invGoodAcc) {
        const s = sumByAcc.get(invGoodAcc.id);
        glGoodInventory = roundMoney(dec(toNumeric(invGoodAcc.openingBalance)).plus(s?.dr ?? 0).minus(s?.cr ?? 0), 2);
      }
      if (invDamagedAcc) {
        const s = sumByAcc.get(invDamagedAcc.id);
        glDamagedInventory = roundMoney(dec(toNumeric(invDamagedAcc.openingBalance)).plus(s?.dr ?? 0).minus(s?.cr ?? 0), 2);
      }
      if (grniAcc) {
        const s = sumByAcc.get(grniAcc.id);
        glGrniBalance = roundMoney(dec(toNumeric(grniAcc.openingBalance)).plus(s?.cr ?? 0).minus(s?.dr ?? 0), 2);
      }
    }

    const totalStockValue = roundMoney(ownedTotalVal, 2);
    const totalGlInventory = roundMoney(addDec(glGoodInventory, glDamagedInventory), 2);
    const fifoLayerValueTotal = roundMoney(
      costLayers.reduce((acc, l) => acc.plus(mulDec(toNumeric(l.remainingQty), toNumeric(l.unitCost))), dec(0)),
      2
    );
    const reconciliationDiff = roundMoney(subDec(totalStockValue, totalGlInventory), 2);

    // 5. Procurement Summary
    const postedPI = purchaseInvoices.filter((p) => p.isPosted);
    const totalPurchasesNet = roundMoney(
      postedPI.reduce((acc, p) => acc.plus(toNumeric(p.netTotal)), dec(0)),
      2
    );
    const totalLandedCosts = roundMoney(
      postedPI.reduce((acc, p) => acc.plus(toNumeric(p.landedCostTotal)), dec(0)),
      2
    );
    const totalPurchaseReturns = roundMoney(
      purchaseReturns.reduce((acc, r) => acc.plus(toNumeric(r.totalAmount)), dec(0)),
      2
    );

    const bySupplierMap = new Map<string, { supplierId: string; supplierName: string; invoiceCount: number; netTotal: number; landedTotal: number }>();
    for (const p of postedPI) {
      const cur = bySupplierMap.get(p.supplierId) ?? {
        supplierId: p.supplierId,
        supplierName: p.supplierName,
        invoiceCount: 0,
        netTotal: 0,
        landedTotal: 0,
      };
      cur.invoiceCount += 1;
      cur.netTotal = roundMoney(addDec(cur.netTotal, toNumeric(p.netTotal)), 2);
      cur.landedTotal = roundMoney(addDec(cur.landedTotal, toNumeric(p.landedCostTotal)), 2);
      bySupplierMap.set(p.supplierId, cur);
    }

    const openPoSummary = purchaseOrders
      .filter((po) => !['received', 'cancelled', 'rejected'].includes(po.status))
      .map((po) => ({
        id: po.id,
        orderNo: po.orderNo,
        date: po.date,
        supplierName: po.supplierName,
        status: po.status,
        netTotal: toNumeric(po.netTotal),
        orderedQty: roundMoney(po.lines.reduce((s, l) => addDec(s, toNumeric(l.baseQty)), dec(0)), 4),
        receivedQty: roundMoney(po.lines.reduce((s, l) => addDec(s, toNumeric(l.receivedBaseQty)), dec(0)), 4),
      }));

    // 6. Commercial Sales & Profit Analytics (Gated by reports.profit.view)
    const postedSales = salesInvoices.filter((s) => s.isPosted);
    const grossCommercialSales = roundMoney(
      postedSales.reduce((acc, s) => acc.plus(toNumeric(s.netTotal)), dec(0)),
      2
    );
    const commercialSalesReturnsTotal = roundMoney(
      salesReturns.reduce((acc, r) => acc.plus(toNumeric(r.totalAmount)), dec(0)),
      2
    );
    const netCommercialSales = roundMoney(subDec(grossCommercialSales, commercialSalesReturnsTotal), 2);
    const totalCogs = roundMoney(
      postedSales.reduce((acc, s) => acc.plus(toNumeric(s.cogsTotal)), dec(0))
        .minus(salesReturns.reduce((acc, r) => acc.plus(toNumeric(r.totalCogsRestored)), dec(0))),
      2
    );
    const totalGrossProfit = roundMoney(
      postedSales.reduce((acc, s) => acc.plus(toNumeric(s.grossProfit)), dec(0))
        .minus(salesReturns.reduce((acc, r) => acc.plus(subDec(toNumeric(r.totalAmount), toNumeric(r.totalCogsRestored))), dec(0))),
      2
    );
    const grossMarginPct = netCommercialSales > 0 ? roundMoney((totalGrossProfit / netCommercialSales) * 100, 2) : 0;

    const profitByItemMap = new Map<string, { itemId: string; itemName: string; qtySold: number; revenue: number; cogs: number; profit: number }>();
    const profitByCustomerMap = new Map<string, { customerId: string; customerName: string; invoiceCount: number; revenue: number; cogs: number; profit: number }>();

    for (const inv of postedSales) {
      const custAgg = profitByCustomerMap.get(inv.customerId) ?? {
        customerId: inv.customerId,
        customerName: inv.customerName,
        invoiceCount: 0,
        revenue: 0,
        cogs: 0,
        profit: 0,
      };
      custAgg.invoiceCount += 1;
      custAgg.revenue = roundMoney(addDec(custAgg.revenue, toNumeric(inv.netTotal)), 2);
      custAgg.cogs = roundMoney(addDec(custAgg.cogs, toNumeric(inv.cogsTotal)), 2);
      custAgg.profit = roundMoney(addDec(custAgg.profit, toNumeric(inv.grossProfit)), 2);
      profitByCustomerMap.set(inv.customerId, custAgg);

      for (const l of inv.lines) {
        const itAgg = profitByItemMap.get(l.itemId) ?? {
          itemId: l.itemId,
          itemName: l.itemName,
          qtySold: 0,
          revenue: 0,
          cogs: 0,
          profit: 0,
        };
        itAgg.qtySold = roundMoney(addDec(itAgg.qtySold, toNumeric(l.baseQty)), 4);
        itAgg.revenue = roundMoney(addDec(itAgg.revenue, toNumeric(l.lineTotal)), 2);
        itAgg.cogs = roundMoney(addDec(itAgg.cogs, toNumeric(l.lineCogsTotal)), 2);
        itAgg.profit = roundMoney(addDec(itAgg.profit, toNumeric(l.lineProfit)), 2);
        profitByItemMap.set(l.itemId, itAgg);
      }
    }

    return {
      permissions: { canViewProfit: canProfit, canViewValuation: canVal },
      kpis: {
        ownedStockQty: roundMoney(ownedTotalQty, 4),
        ownedReservedQty: roundMoney(ownedReservedQty, 4),
        ownedDamagedQty: roundMoney(ownedDamagedQty, 4),
        ownedStockValue: canVal ? totalStockValue : null,
        consignmentOpenLots: consignmentLots.filter((l) => l.status === 'open').length,
        consignmentRemainingQty: roundMoney(
          consignmentLots.reduce((acc, l) => acc.plus(toNumeric(l.remainingQty)), dec(0)),
          4
        ),
        totalPurchasesNet,
        totalLandedCosts,
        totalPurchaseReturns,
        openPoCount: openPoSummary.length,
        postedGrnCount: goodsReceipts.filter((g) => g.status === 'posted' || g.status === 'invoiced').length,
        grossCommercialSales,
        commercialSalesReturnsTotal,
        netCommercialSales,
        totalCogs: canProfit ? totalCogs : null,
        totalGrossProfit: canProfit ? totalGrossProfit : null,
        grossMarginPct: canProfit ? grossMarginPct : null,
        lowStockCount: lowStockAlerts.length,
        expiringBatchesCount: expiringBatches.length,
      },
      ownedValuationRows,
      consignmentSummaryRows,
      cardex,
      lowStockAlerts,
      expiringBatches,
      reconciliation: canVal
        ? {
            ownedBalanceValue: totalStockValue,
            fifoLayersRemainingValue: fifoLayerValueTotal,
            glGoodInventoryBalance: glGoodInventory,
            glDamagedInventoryBalance: glDamagedInventory,
            glTotalInventoryBalance: totalGlInventory,
            glGrniBalance,
            varianceDiff: reconciliationDiff,
            isReconciled: Math.abs(reconciliationDiff) <= 0.05,
          }
        : null,
      procurementBySupplier: Array.from(bySupplierMap.values()),
      openPoSummary,
      profitByItem: Array.from(profitByItemMap.values()).map((r) => ({
        itemId: r.itemId,
        itemName: r.itemName,
        qtySold: r.qtySold,
        revenue: r.revenue,
        cogs: canProfit ? r.cogs : null,
        profit: canProfit ? r.profit : null,
        marginPct: canProfit && r.revenue > 0 ? roundMoney((r.profit / r.revenue) * 100, 2) : null,
      })),
      profitByCustomer: Array.from(profitByCustomerMap.values()).map((r) => ({
        customerId: r.customerId,
        customerName: r.customerName,
        invoiceCount: r.invoiceCount,
        revenue: r.revenue,
        cogs: canProfit ? r.cogs : null,
        profit: canProfit ? r.profit : null,
        marginPct: canProfit && r.revenue > 0 ? roundMoney((r.profit / r.revenue) * 100, 2) : null,
      })),
    };
  }
}
