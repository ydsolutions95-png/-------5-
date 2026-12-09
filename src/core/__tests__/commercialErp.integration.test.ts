import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { createIsolatedTestPrismaClient } from '../../db/prisma';
import { createServerApp } from '../../server/app';
import { signServerToken } from '../../server/authMiddleware';
import type { RoleCode } from '../../types/accounting';

describe('Commercial Trading, Procurement, Multi-Warehouse Inventory & Consignment Isolation Integration Suite', () => {
  let prisma: PrismaClient;
  let closeDb: () => Promise<void>;
  let app: ReturnType<typeof createServerApp>;

  let seq = 0;
  let COMP = 'comp-comm-1';
  let BR = 'br-comm-1';
  let WH_1 = 'wh-comm-1';
  let SUP_1 = 'sup-comm-1';
  let CUS_1 = 'cus-comm-1';
  let ITEM_1 = 'itm-comm-potato';
  let CB_1 = 'cb-comm-main';

  function authHeader(uid: string, email: string, roleCode: RoleCode) {
    const token = signServerToken({
      uid: `${uid}-${seq}`,
      email,
      displayName: uid,
      roleCode,
      companyId: COMP,
      branchId: BR,
      centerId: 'ctr-1',
      authProvider: 'server_session',
    });
    return { Authorization: `Bearer ${token}` };
  }

  beforeAll(async () => {
    const isolated = await createIsolatedTestPrismaClient();
    prisma = isolated.prisma;
    closeDb = isolated.close;
    app = createServerApp({ prismaClient: prisma });
  }, 30000);

  afterAll(async () => {
    await closeDb();
  });

  beforeEach(async () => {
    seq += 1;
    COMP = `comp-comm-${seq}`;
    BR = `br-comm-${seq}`;
    WH_1 = `wh-comm-${seq}`;
    SUP_1 = `sup-comm-${seq}`;
    CUS_1 = `cus-comm-${seq}`;
    ITEM_1 = `itm-comm-${seq}`;
    CB_1 = `cb-comm-${seq}`;

    await prisma.company.create({
      data: { id: COMP, code: `CMP-C${seq}`, name: `شركة النخبة ${seq}`, ownerUid: `u-admin-${seq}`, operatingMode: 'hybrid', isDemo: false },
    });

    await prisma.branch.create({
      data: { id: BR, companyId: COMP, code: 'BR-1', name: 'المركز الرئيسي' },
    });

    await prisma.systemSetting.create({
      data: {
        companyId: COMP,
        agencyName: `شركة النخبة ${seq}`,
        enforceClosedPeriod: true,
        enforceMakerChecker: false,
        allowDuplicateVendorInvoice: false,
        allowOverReceiptPercent: 0,
        defaultValuationPolicy: 'FIFO',
        allowNegativeCommercialStock: false,
        creditLimitAction: 'block',
      },
    });

    const fyId = `fy-comm-${seq}`;
    await prisma.fiscalYear.create({
      data: { id: fyId, companyId: COMP, code: 'FY-2026', name: '2026', startDate: '2026-01-01', endDate: '2026-12-31', status: 'open' },
    });

    await prisma.accountingPeriod.create({
      data: {
        id: `per-comm-${seq}`,
        companyId: COMP,
        fiscalYearId: fyId,
        code: '2026-06',
        name: 'يونيو 2026',
        monthIndex: 6,
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'open',
      },
    });

    const cashAccId = `acc-cash-${seq}`;
    for (const acc of [
      { id: cashAccId, companyId: COMP, code: '1101', name: 'الصندوق الرئيسي', category: 'أصول', nature: 'مدين', isGroup: false, isSystem: true, linkedEntity: 'cashboxes' },
      { id: `acc-cust-${seq}`, companyId: COMP, code: '1201', name: 'ذمم العملاء', category: 'أصول', nature: 'مدين', isGroup: false, isSystem: true, linkedEntity: 'customers' },
      { id: `acc-sup-${seq}`, companyId: COMP, code: '2101', name: 'ذمم المزارعين والموردين', category: 'التزامات', nature: 'دائن', isGroup: false, isSystem: true, linkedEntity: 'suppliers' },
    ]) {
      await prisma.chartAccount.create({ data: acc });
    }

    await prisma.cashbox.create({
      data: { id: CB_1, companyId: COMP, branchId: BR, name: 'الصندوق الرئيسي', currencyCode: 'YER', chartAccountId: cashAccId, openingBalance: 100000 },
    });

    await prisma.farmerSupplier.create({
      data: { id: SUP_1, companyId: COMP, branchId: BR, code: `SUP-C${seq}`, name: 'مورد الخضروات المركزي' },
    });

    await prisma.creditCustomer.create({
      data: { id: CUS_1, companyId: COMP, branchId: BR, code: `CUS-C${seq}`, name: 'أسواق الخير التجارية', creditLimit: 50000 },
    });

    await prisma.produceItem.create({
      data: {
        id: ITEM_1,
        companyId: COMP,
        code: `ITM-C${seq}`,
        name: 'بطاطس تجارية درجة أولى',
        category: 'خضروات',
        defaultUnit: 'سلة',
        defaultPrice: 120,
        valuationPolicy: 'FIFO',
        allowFractional: true,
      },
    });

    await prisma.inventoryWarehouse.create({
      data: { id: WH_1, companyId: COMP, branchId: BR, code: `WH-C${seq}`, name: 'المستودع التجاري الرئيسي', warehouseType: 'main', allowNegativeStock: false },
    });

    for (const u of [
      { uid: 'u-admin', email: 'admin@comm.local', displayName: 'المدير العام', roleCode: 'super_admin', maxDiscountPercent: 100 },
      { uid: 'u-purch-mgr', email: 'pm@comm.local', displayName: 'مدير المشتريات', roleCode: 'purchase_manager', maxDiscountPercent: 0 },
      { uid: 'u-sales-off', email: 'so@comm.local', displayName: 'موظف مبيعات', roleCode: 'sales_officer', maxDiscountPercent: 5 },
      { uid: 'u-sales-mgr', email: 'sm@comm.local', displayName: 'مدير مبيعات', roleCode: 'sales_manager', maxDiscountPercent: 50 },
      { uid: 'u-wh-keeper', email: 'wh@comm.local', displayName: 'أمين مستودع', roleCode: 'warehouse_keeper', maxDiscountPercent: 0 },
      { uid: 'u-acct', email: 'acct@comm.local', displayName: 'محاسب', roleCode: 'senior_accountant', maxDiscountPercent: 20 },
    ]) {
      await prisma.erpUser.create({
        data: {
          uid: `${u.uid}-${seq}`,
          companyId: COMP,
          branchId: BR,
          code: `${u.uid.toUpperCase()}-${seq}`,
          displayName: u.displayName,
          email: `${seq}-${u.email}`,
          roleCode: u.roleCode,
          maxDiscountPercent: u.maxDiscountPercent,
          isActive: true,
        },
      });
    }
  });

  it('1. Full Procurement Cycle with Unit Conversion, Partial GRN+QC, Over-Receipt Guard, Duplicate Vendor Invoice Guard & Landed Cost Capitalization + GL Match', async () => {
    const adminHdr = authHeader('u-admin', 'admin@comm.local', 'super_admin');
    const pmHdr = authHeader('u-purch-mgr', 'pm@comm.local', 'purchase_manager');

    // Add unit conversion: 1 طن = 20 سلة
    const convRes = await request(app).post('/api/products/conversions').set(adminHdr).send({
      itemId: ITEM_1,
      unitName: 'طن',
      conversionFactor: 20,
      defaultPurchasePrice: 2000,
      defaultSalePrice: 2400,
      isDefaultPurchase: false,
      isDefaultSale: false,
      isActive: true,
    });
    expect(convRes.status).toBe(201);

    // 1. Purchase Request (1 طن = 20 سلة)
    const prRes = await request(app).post('/api/purchases/requests').set(pmHdr).send({
      date: '2026-06-10',
      warehouseId: WH_1,
      submitImmediately: true,
      lines: [{ itemId: ITEM_1, unitName: 'طن', qty: 1, estimatedPrice: 2000 }],
    });
    expect(prRes.status).toBe(201);
    const prId = prRes.body.purchaseRequest.id;

    const prApprove = await request(app).post(`/api/purchases/requests/${prId}/status`).set(pmHdr).send({ status: 'approved' });
    expect(prApprove.status).toBe(200);

    // 2. Purchase Order (10 سلة @ 100 = 1000)
    const poRes = await request(app).post('/api/purchases/orders').set(pmHdr).send({
      date: '2026-06-11',
      supplierId: SUP_1,
      warehouseId: WH_1,
      requestId: prId,
      approveImmediately: true,
      lines: [{ itemId: ITEM_1, unitName: 'سلة', qty: 10, unitPrice: 100 }],
    });
    expect(poRes.status).toBe(201);
    const po = poRes.body.purchaseOrder;
    const poLineId = po.lines[0].id;

    // 3. Partial GRN + QC: received 6, accepted 5, rejected 1 (unitCost 100 -> totalAccepted = 500)
    const grn1 = await request(app).post('/api/purchases/receipts').set(adminHdr).send({
      date: '2026-06-12',
      supplierId: SUP_1,
      warehouseId: WH_1,
      purchaseOrderId: po.id,
      postImmediately: true,
      lines: [{ purchaseOrderLineId: poLineId, itemId: ITEM_1, unitName: 'سلة', receivedQty: 6, acceptedQty: 5, rejectedQty: 1, unitCost: 100 }],
    });
    expect(grn1.status).toBe(201);
    expect(grn1.body.goodsReceipt.totalAcceptedCost).toBe(500);
    const grnLineId = grn1.body.goodsReceipt.lines[0].id;

    // 4. Over-receipt beyond PO remaining (10 ordered - 5 accepted = 5 remaining; try receiving 7 -> 422)
    const overGrn = await request(app).post('/api/purchases/receipts').set(adminHdr).send({
      date: '2026-06-12',
      supplierId: SUP_1,
      warehouseId: WH_1,
      purchaseOrderId: po.id,
      postImmediately: true,
      lines: [{ purchaseOrderLineId: poLineId, itemId: ITEM_1, unitName: 'سلة', receivedQty: 7, acceptedQty: 7, rejectedQty: 0, unitCost: 100 }],
    });
    expect(overGrn.status).toBe(422);

    // 5. Purchase Invoice linked to GRN + Landed Freight 100 capitalized by qty -> effective unitCost becomes (500 + 100) / 5 = 120!
    const piRes = await request(app).post('/api/purchases/invoices').set(adminHdr).send({
      date: '2026-06-13',
      vendorInvoiceNo: 'VINV-9001',
      supplierId: SUP_1,
      warehouseId: WH_1,
      purchaseOrderId: po.id,
      goodsReceiptId: grn1.body.goodsReceipt.id,
      paymentType: 'credit',
      postImmediately: true,
      lines: [{ goodsReceiptLineId: grnLineId, itemId: ITEM_1, unitName: 'سلة', qty: 5, unitPrice: 100 }],
      expenseAllocations: [
        {
          expenseType: 'نقل وشحن',
          amount: 100,
          allocationMethod: 'qty',
          capitalizeToInventory: true,
          cashboxId: CB_1,
        },
      ],
    });
    expect(piRes.status).toBe(201);
    expect(piRes.body.purchaseInvoice.landedCostTotal).toBe(100);
    expect(piRes.body.purchaseInvoice.lines[0].effectiveUnitCost).toBe(120);

    // 6. Duplicate vendorInvoiceNo for same supplier blocked (422)
    const dupPi = await request(app).post('/api/purchases/invoices').set(adminHdr).send({
      date: '2026-06-13',
      vendorInvoiceNo: 'VINV-9001',
      supplierId: SUP_1,
      warehouseId: WH_1,
      paymentType: 'credit',
      postImmediately: false,
      lines: [{ itemId: ITEM_1, unitName: 'سلة', qty: 1, unitPrice: 100 }],
    });
    expect(dupPi.status).toBe(422);

    // 7. Verify Inventory Valuation & GL Reconciliation (5 * 120 = 600, GRNI 110402 = 0, variance = 0)
    const repRes = await request(app).get('/api/reports/commercial').set(adminHdr);
    expect(repRes.status).toBe(200);
    expect(repRes.body.report.reconciliation.ownedBalanceValue).toBe(600);
    expect(repRes.body.report.reconciliation.glTotalInventoryBalance).toBe(600);
    expect(repRes.body.report.reconciliation.glGrniBalance).toBe(0);
    expect(repRes.body.report.reconciliation.isReconciled).toBe(true);
  });

  it('2. Commercial Sales Cycle: Quotation -> SO Reservation -> Discount Limit RBAC -> FIFO COGS & Profit -> Sales Return (Good vs Damaged)', async () => {
    const adminHdr = authHeader('u-admin', 'admin@comm.local', 'super_admin');
    const soHdr = authHeader('u-sales-off', 'so@comm.local', 'sales_officer');
    const smHdr = authHeader('u-sales-mgr', 'sm@comm.local', 'sales_manager');

    // Seed owned stock: Batch 1 (4 units @ 50), Batch 2 (4 units @ 80) -> total 8 units = 520
    await request(app).post('/api/purchases/invoices').set(adminHdr).send({
      date: '2026-06-05',
      supplierId: SUP_1,
      warehouseId: WH_1,
      paymentType: 'credit',
      postImmediately: true,
      lines: [{ itemId: ITEM_1, unitName: 'سلة', qty: 4, unitPrice: 50 }],
    });
    await request(app).post('/api/purchases/invoices').set(adminHdr).send({
      date: '2026-06-06',
      supplierId: SUP_1,
      warehouseId: WH_1,
      paymentType: 'credit',
      postImmediately: true,
      lines: [{ itemId: ITEM_1, unitName: 'سلة', qty: 4, unitPrice: 80 }],
    });

    // Sales Quotation -> Approve
    const qRes = await request(app).post('/api/sales/quotations').set(soHdr).send({
      date: '2026-06-10',
      customerId: CUS_1,
      warehouseId: WH_1,
      lines: [{ itemId: ITEM_1, unitName: 'سلة', qty: 5, unitPrice: 120 }],
    });
    expect(qRes.status).toBe(201);
    const qId = qRes.body.quotation.id;
    await request(app).post(`/api/sales/quotations/${qId}/approve`).set(smHdr).send({});

    // Sales Order reserving 5 units
    const soRes = await request(app).post('/api/sales/orders').set(soHdr).send({
      date: '2026-06-11',
      customerId: CUS_1,
      warehouseId: WH_1,
      quotationId: qId,
      reserveStock: true,
      lines: [{ itemId: ITEM_1, unitName: 'سلة', qty: 5, unitPrice: 120 }],
    });
    expect(soRes.status).toBe(201);
    const salesOrderId = soRes.body.salesOrder.id;

    const balMid = await prisma.ownedInventoryBalance.findUnique({ where: { companyId_warehouseId_itemId: { companyId: COMP, warehouseId: WH_1, itemId: ITEM_1 } } });
    expect(Number(balMid?.qtyOnHand)).toBe(8);
    expect(Number(balMid?.reservedQty)).toBe(5);

    // Discount RBAC: sales_officer (max 5%) trying 20% discount -> 403
    const badDisc = await request(app).post('/api/sales/invoices').set(soHdr).send({
      date: '2026-06-12',
      customerId: CUS_1,
      warehouseId: WH_1,
      salesOrderId,
      paymentType: 'cash',
      cashboxId: CB_1,
      postImmediately: false,
      lines: [{ itemId: ITEM_1, unitName: 'سلة', qty: 5, unitPrice: 120, discountPercent: 20 }],
    });
    expect(badDisc.status).toBe(403);

    // sales_manager posts Commercial Invoice for 5 units @ 120 (0% discount) -> Revenue 600, FIFO COGS = 4*50 + 1*80 = 280, Gross Profit = 320!
    const invRes = await request(app).post('/api/sales/invoices').set(smHdr).send({
      date: '2026-06-12',
      customerId: CUS_1,
      warehouseId: WH_1,
      salesOrderId,
      paymentType: 'cash',
      cashboxId: CB_1,
      postImmediately: true,
      lines: [{ itemId: ITEM_1, unitName: 'سلة', qty: 5, unitPrice: 120, discountPercent: 0 }],
    });
    expect(invRes.status).toBe(201);
    expect(invRes.body.commercialInvoice.netTotal).toBe(600);
    expect(invRes.body.commercialInvoice.cogsTotal).toBe(280);
    expect(invRes.body.commercialInvoice.grossProfit).toBe(320);

    // Sales Return: 1 good + 1 damaged
    const retRes = await request(app).post('/api/sales/returns').set(smHdr).send({
      date: '2026-06-14',
      customerId: CUS_1,
      warehouseId: WH_1,
      commercialInvoiceId: invRes.body.commercialInvoice.id,
      settlementMode: 'credit_note',
      lines: [
        { itemId: ITEM_1, condition: 'good', unitName: 'سلة', qty: 1, unitPrice: 120, unitCogs: 60 },
        { itemId: ITEM_1, condition: 'damaged', unitName: 'سلة', qty: 1, unitPrice: 120, unitCogs: 60 },
      ],
    });
    expect(retRes.status).toBe(201);

    const balAfter = await prisma.ownedInventoryBalance.findUnique({ where: { companyId_warehouseId_itemId: { companyId: COMP, warehouseId: WH_1, itemId: ITEM_1 } } });
    // Before return: 3 good onHand (3*80=240). After return: +1 good (60) => 4 sellable, +1 damaged (60) => 1 damaged => 5 total onHand. Total value = 360.
    expect(Number(balAfter?.qtyOnHand)).toBe(5);
    expect(Number(balAfter?.damagedQty)).toBe(1);
    expect(Number(balAfter?.reservedQty)).toBe(0);

    const repRes = await request(app).get('/api/reports/commercial').set(adminHdr);
    expect(repRes.body.report.ownedValuationRows[0].availableQty).toBe(4);
    expect(repRes.body.report.reconciliation.isReconciled).toBe(true);
    expect(repRes.body.report.reconciliation.varianceDiff).toBe(0);
  });

  it('3. Strict Consignment Isolation & Formal Ownership Transfer (CONSIGNMENT_TO_OWNED)', async () => {
    const adminHdr = authHeader('u-admin', 'admin@comm.local', 'super_admin');

    // Create Consignment Stock Lot (10 units) ONLY (0 owned stock)
    const lotRes = await request(app).post('/api/consignment/lots').set(adminHdr).send({
      warehouseId: WH_1,
      supplierId: SUP_1,
      itemId: ITEM_1,
      lotCode: 'LOT-FARM-01',
      receivedDate: '2026-06-10',
      receivedQty: 10,
      commissionRate: 8,
    });
    expect(lotRes.status).toBe(201);
    const lotId = lotRes.body.id;

    // Commercial Sale MUST NOT consume Farmer Consignment stock!
    const blockedSale = await request(app).post('/api/sales/invoices').set(adminHdr).send({
      date: '2026-06-11',
      customerId: CUS_1,
      warehouseId: WH_1,
      paymentType: 'cash',
      cashboxId: CB_1,
      postImmediately: true,
      lines: [{ itemId: ITEM_1, unitName: 'سلة', qty: 2, unitPrice: 120 }],
    });
    expect(blockedSale.status).toBe(422);

    // Formal Ownership Transfer: Buy 4 units from consignment lot into Owned Inventory @ 75
    const otCreate = await request(app).post('/api/inventory/ownership-transfers').set(adminHdr).send({
      date: '2026-06-12',
      direction: 'CONSIGNMENT_TO_OWNED',
      warehouseId: WH_1,
      supplierId: SUP_1,
      lotId,
      lines: [{ itemId: ITEM_1, qty: 4, unitCost: 75, lotId }],
    });
    expect(otCreate.status).toBe(201);

    const otPost = await request(app).post(`/api/inventory/ownership-transfers/${otCreate.body.transfer.id}/post`).set(adminHdr).send({});
    expect(otPost.status).toBe(200);
    expect(otPost.body.transfer.status).toBe('posted');

    const lotAfter = await prisma.consignmentStockLot.findUnique({ where: { id: lotId } });
    const ownedAfter = await prisma.ownedInventoryBalance.findUnique({ where: { companyId_warehouseId_itemId: { companyId: COMP, warehouseId: WH_1, itemId: ITEM_1 } } });
    expect(Number(lotAfter?.remainingQty)).toBe(6);
    expect(Number(ownedAfter?.qtyOnHand)).toBe(4);
    expect(Number(ownedAfter?.totalCostValue)).toBe(300);

    // Now commercial sale of 3 units succeeds from owned inventory!
    const okSale = await request(app).post('/api/sales/invoices').set(adminHdr).send({
      date: '2026-06-13',
      customerId: CUS_1,
      warehouseId: WH_1,
      paymentType: 'cash',
      cashboxId: CB_1,
      postImmediately: true,
      lines: [{ itemId: ITEM_1, unitName: 'سلة', qty: 3, unitPrice: 120 }],
    });
    expect(okSale.status).toBe(201);
    expect(okSale.body.commercialInvoice.cogsTotal).toBe(225);

    const repRes = await request(app).get('/api/reports/commercial').set(adminHdr);
    expect(repRes.body.report.reconciliation.isReconciled).toBe(true);
  });

  it('4. Concurrency / Anti-Oversell Protection under Parallel Commercial Sales', async () => {
    const adminHdr = authHeader('u-admin', 'admin@comm.local', 'super_admin');

    // Seed 5 units
    await request(app).post('/api/purchases/invoices').set(adminHdr).send({
      date: '2026-06-10',
      supplierId: SUP_1,
      warehouseId: WH_1,
      paymentType: 'cash',
      cashboxId: CB_1,
      postImmediately: true,
      lines: [{ itemId: ITEM_1, unitName: 'سلة', qty: 5, unitPrice: 100 }],
    });

    // Two concurrent commercial sales each trying to sell 4 units out of 5 available
    const payload = {
      date: '2026-06-11',
      customerId: CUS_1,
      warehouseId: WH_1,
      paymentType: 'cash',
      cashboxId: CB_1,
      postImmediately: true,
      lines: [{ itemId: ITEM_1, unitName: 'سلة', qty: 4, unitPrice: 130 }],
    };

    const [r1, r2] = await Promise.all([
      request(app).post('/api/sales/invoices').set(adminHdr).send(payload),
      request(app).post('/api/sales/invoices').set(adminHdr).send(payload),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 422]);

    const bal = await prisma.ownedInventoryBalance.findUnique({ where: { companyId_warehouseId_itemId: { companyId: COMP, warehouseId: WH_1, itemId: ITEM_1 } } });
    expect(Number(bal?.qtyOnHand)).toBe(1);
  });

  it('5. Maker-Checker SoD, RBAC Guards, Stock Count (Owned vs Consignment) & Report Confidentiality', async () => {
    const adminHdr = authHeader('u-admin', 'admin@comm.local', 'super_admin');
    const soHdr = authHeader('u-sales-off', 'so@comm.local', 'sales_officer');
    const whHdr = authHeader('u-wh-keeper', 'wh@comm.local', 'warehouse_keeper');

    // 401 Unauthenticated
    const unauth = await request(app).get('/api/purchases/orders');
    expect(unauth.status).toBe(401);

    // 403 RBAC: sales_officer cannot create Purchase Order
    const forbiddenPo = await request(app).post('/api/purchases/orders').set(soHdr).send({
      date: '2026-06-10',
      supplierId: SUP_1,
      warehouseId: WH_1,
      lines: [{ itemId: ITEM_1, qty: 1, unitPrice: 100 }],
    });
    expect(forbiddenPo.status).toBe(403);

    // Warehouse keeper lacks reports.profit.view & inventory.valuation.view -> commercial report hides sensitive fields
    const whReport = await request(app).get('/api/reports/commercial').set(whHdr);
    expect(whReport.status).toBe(200);
    expect(whReport.body.report.permissions.canViewProfit).toBe(false);
    expect(whReport.body.report.kpis.totalGrossProfit).toBeNull();

    // Seed 10 units owned stock
    await request(app).post('/api/purchases/invoices').set(adminHdr).send({
      date: '2026-06-10',
      supplierId: SUP_1,
      warehouseId: WH_1,
      paymentType: 'credit',
      postImmediately: true,
      lines: [{ itemId: ITEM_1, unitName: 'سلة', qty: 10, unitPrice: 90 }],
    });

    // Enable Maker-Checker SoD
    await prisma.systemSetting.update({ where: { companyId: COMP }, data: { enforceMakerChecker: true } });

    // Accountant creates draft Purchase Invoice -> same accountant blocked (403) when posting due to Maker-Checker; admin can post!
    const acctHdr = authHeader('u-acct', 'acct@comm.local', 'senior_accountant');
    const draftPi = await request(app).post('/api/purchases/invoices').set(acctHdr).send({
      date: '2026-06-11',
      supplierId: SUP_1,
      warehouseId: WH_1,
      paymentType: 'credit',
      postImmediately: false,
      lines: [{ itemId: ITEM_1, unitName: 'سلة', qty: 2, unitPrice: 90 }],
    });
    expect(draftPi.status).toBe(201);
    const sameUserPost = await request(app).post(`/api/purchases/invoices/${draftPi.body.purchaseInvoice.id}/post`).set(acctHdr).send({});
    expect(sameUserPost.status).toBe(403);

    const diffUserPost = await request(app).post(`/api/purchases/invoices/${draftPi.body.purchaseInvoice.id}/post`).set(adminHdr).send({});
    expect(diffUserPost.status).toBe(200);

    // Stock Count (AGENCY_OWNED): 12 system qty -> counted 11 (shortage -1 @ 90)
    const scCreate = await request(app).post('/api/inventory/counts').set(whHdr).send({
      date: '2026-06-15',
      warehouseId: WH_1,
      ownershipScope: 'AGENCY_OWNED',
      countMode: 'periodic',
    });
    expect(scCreate.status).toBe(201);
    const sc = scCreate.body.stockCount;
    expect(sc.lines[0].bookQty).toBe(12);

    await request(app).put(`/api/inventory/counts/${sc.id}/lines`).set(whHdr).send({
      lines: [{ id: sc.lines[0].id, countedQty: 11, reason: 'تبخر وفرز' }],
    });

    // Maker-Checker: whHdr created count so adminHdr posts it
    const scPost = await request(app).post(`/api/inventory/counts/${sc.id}/post`).set(adminHdr).send({});
    expect(scPost.status).toBe(200);
    expect(scPost.body.stockCount.status).toBe('posted');

    const repRes = await request(app).get('/api/reports/commercial').set(adminHdr);
    expect(repRes.body.report.reconciliation.ownedBalanceValue).toBe(990);
    expect(repRes.body.report.reconciliation.glTotalInventoryBalance).toBe(990);
    expect(repRes.body.report.reconciliation.isReconciled).toBe(true);
  });
});
