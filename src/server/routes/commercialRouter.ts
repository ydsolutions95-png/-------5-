import express, { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import {
  commercialSalesInvoiceSchema,
  commercialSalesOrderSchema,
  goodsReceiptSchema,
  ownershipTransferCreateSchema,
  productUnitConversionSchema,
  purchaseInvoiceSchema,
  purchaseOrderSchema,
  purchaseRequestSchema,
  purchaseReturnSchema,
  salesDeliverySchema,
  salesQuotationSchema,
  salesReturnSchema,
  stockCountCreateSchema,
  stockCountLinesUpdateSchema,
  warehouseLocationSchema,
  warehouseUpsertSchema,
} from '../../core/validationSchemas';
import {
  AccountingInvariantError,
  ConsignmentIsolationError,
  InventoryInvariantError,
  TenantIsolationError,
} from '../../db/transactions';
import type { RepositoryContext } from '../../repositories/contracts';
import { CommercialReportsService } from '../../services/erp/commercialReportsService';
import { CommercialSalesService } from '../../services/erp/commercialSalesService';
import { ProcurementService } from '../../services/erp/procurementService';
import { WarehouseInventoryService } from '../../services/erp/warehouseInventoryService';
import {
  AuthenticatedRequest,
  getEffectivePermissions,
  requireAuth,
  requirePermission,
  requireTenantScope,
} from '../authMiddleware';

function handleCommercialError(res: express.Response, error: unknown): void {
  if (
    error instanceof TenantIsolationError ||
    error instanceof AccountingInvariantError ||
    error instanceof InventoryInvariantError ||
    error instanceof ConsignmentIsolationError
  ) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }
  const msg = error instanceof Error ? error.message : 'Internal server error';
  res.status(500).json({ error: msg });
}

function parseBody<T>(schema: z.ZodType<T>, body: unknown, res: express.Response): T | null {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('؛ ');
    res.status(400).json({ error: `بيانات غير صالحة: ${details}`, issues: parsed.error.issues });
    return null;
  }
  return parsed.data;
}

async function buildCtx(req: AuthenticatedRequest, prisma: PrismaClient): Promise<RepositoryContext> {
  const companyId = req.tenantScope!.companyId;
  const roleCode = req.authUser!.roleCode;
  const permissions = await getEffectivePermissions(prisma, companyId, roleCode);
  return {
    companyId,
    branchId: req.tenantScope!.branchId,
    centerId: req.tenantScope!.centerId,
    actorUid: req.authUser!.uid,
    actorName: req.authUser!.displayName || req.authUser!.email,
    actorRole: roleCode,
    permissions,
  };
}

export function createCommercialRouter(resolvePrisma: () => Promise<PrismaClient>): Router {
  const router = express.Router();

  // --------------------------------------------------------------------------
  // 1. PRODUCT UNIT CONVERSIONS
  // --------------------------------------------------------------------------
  router.get(
    '/products/conversions',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.view', 'purchases.view', 'sales.view', 'masterdata.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new WarehouseInventoryService(prisma);
        const itemId = typeof req.query.itemId === 'string' ? req.query.itemId : undefined;
        const conversions = await svc.listUnitConversions(await buildCtx(req, prisma), itemId);
        res.json({ conversions });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/products/conversions',
    requireAuth,
    requireTenantScope,
    requirePermission('masterdata.manage', 'inventory.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(productUnitConversionSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const svc = new WarehouseInventoryService(prisma);
        const conversion = await svc.upsertUnitConversion(await buildCtx(req, prisma), validated);
        res.status(201).json({ conversion });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  // --------------------------------------------------------------------------
  // 2. WAREHOUSES, LOCATIONS & RESERVATIONS
  // --------------------------------------------------------------------------
  router.get(
    '/warehouses',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.view', 'purchases.view', 'sales.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new WarehouseInventoryService(prisma);
        const data = await svc.listWarehousesAndLocations(await buildCtx(req, prisma));
        res.json(data);
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/warehouses',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.manage', 'org.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(warehouseUpsertSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const svc = new WarehouseInventoryService(prisma);
        const warehouse = await svc.upsertWarehouse(await buildCtx(req, prisma), validated);
        res.status(201).json({ warehouse });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/warehouse-locations',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.manage', 'org.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(warehouseLocationSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const svc = new WarehouseInventoryService(prisma);
        const location = await svc.upsertLocation(await buildCtx(req, prisma), validated);
        res.status(201).json({ location });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.get(
    '/inventory/reservations',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.view', 'sales.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new WarehouseInventoryService(prisma);
        const reservations = await svc.listReservations(await buildCtx(req, prisma));
        res.json({ reservations });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  // --------------------------------------------------------------------------
  // 3. PHYSICAL STOCK COUNTS & OWNERSHIP TRANSFERS
  // --------------------------------------------------------------------------
  router.get(
    '/inventory/counts',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new WarehouseInventoryService(prisma);
        const stockCounts = await svc.listStockCounts(await buildCtx(req, prisma));
        res.json({ stockCounts });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/inventory/counts',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.create', 'inventory.adjust', 'inventory.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(stockCountCreateSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const svc = new WarehouseInventoryService(prisma);
        const stockCount = await svc.createStockCount(await buildCtx(req, prisma), validated);
        res.status(201).json({ stockCount });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.put(
    '/inventory/counts/:id/lines',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.adjust', 'inventory.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(stockCountLinesUpdateSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const svc = new WarehouseInventoryService(prisma);
        const stockCount = await svc.updateStockCountLines(
          await buildCtx(req, prisma),
          String(req.params.id),
          validated.lines
        );
        res.json({ stockCount });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/inventory/counts/:id/post',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.post', 'inventory.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new WarehouseInventoryService(prisma);
        const stockCount = await svc.approveAndPostStockCount(
          await buildCtx(req, prisma),
          String(req.params.id)
        );
        res.json({ stockCount });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.get(
    '/inventory/ownership-transfers',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new WarehouseInventoryService(prisma);
        const transfers = await svc.listOwnershipTransfers(await buildCtx(req, prisma));
        res.json({ transfers });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/inventory/ownership-transfers',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.transfer', 'inventory.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(ownershipTransferCreateSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const svc = new WarehouseInventoryService(prisma);
        const transfer = await svc.createOwnershipTransfer(await buildCtx(req, prisma), validated);
        res.status(201).json({ transfer });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/inventory/ownership-transfers/:id/post',
    requireAuth,
    requireTenantScope,
    requirePermission('inventory.post', 'inventory.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new WarehouseInventoryService(prisma);
        const transfer = await svc.approveAndPostOwnershipTransfer(
          await buildCtx(req, prisma),
          String(req.params.id)
        );
        res.json({ transfer });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  // --------------------------------------------------------------------------
  // 4. PROCUREMENT CYCLE (PR -> PO -> GRN -> PI -> RETURN)
  // --------------------------------------------------------------------------
  router.get(
    '/purchases/requests',
    requireAuth,
    requireTenantScope,
    requirePermission('purchases.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new ProcurementService(prisma);
        const purchaseRequests = await svc.listPurchaseRequests(await buildCtx(req, prisma));
        res.json({ purchaseRequests });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/purchases/requests',
    requireAuth,
    requireTenantScope,
    requirePermission('purchases.create'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(purchaseRequestSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const svc = new ProcurementService(prisma);
        const purchaseRequest = await svc.createPurchaseRequest(await buildCtx(req, prisma), validated);
        res.status(201).json({ purchaseRequest });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/purchases/requests/:id/status',
    requireAuth,
    requireTenantScope,
    requirePermission('purchases.approve', 'purchases.create'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const nextStatus = req.body?.status;
        if (!['submitted', 'approved', 'rejected'].includes(nextStatus)) {
          res.status(400).json({ error: 'حالة غير صالحة لطلب الشراء.' });
          return;
        }
        const prisma = await resolvePrisma();
        const ctx = await buildCtx(req, prisma);
        if (nextStatus === 'approved' && ctx.actorRole !== 'super_admin' && !ctx.permissions?.includes('purchases.approve')) {
          res.status(403).json({ error: 'مرفوض: يتطلب صلاحية اعتماد المشتريات.' });
          return;
        }
        const svc = new ProcurementService(prisma);
        const purchaseRequest = await svc.transitionPurchaseRequest(ctx, String(req.params.id), nextStatus);
        res.json({ purchaseRequest });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.get(
    '/purchases/orders',
    requireAuth,
    requireTenantScope,
    requirePermission('purchases.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new ProcurementService(prisma);
        const purchaseOrders = await svc.listPurchaseOrders(await buildCtx(req, prisma));
        res.json({ purchaseOrders });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/purchases/orders',
    requireAuth,
    requireTenantScope,
    requirePermission('purchases.create'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(purchaseOrderSchema.passthrough(), req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const ctx = await buildCtx(req, prisma);
        const approveImmediately = Boolean((req.body as any)?.approveImmediately);
        if (approveImmediately && ctx.actorRole !== 'super_admin' && !ctx.permissions?.includes('purchases.approve')) {
          res.status(403).json({ error: 'مرفوض: يتطلب صلاحية اعتماد أوامر الشراء.' });
          return;
        }
        const svc = new ProcurementService(prisma);
        const purchaseOrder = await svc.createPurchaseOrder(ctx, { ...validated, approveImmediately });
        res.status(201).json({ purchaseOrder });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/purchases/orders/:id/approve',
    requireAuth,
    requireTenantScope,
    requirePermission('purchases.approve'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new ProcurementService(prisma);
        const purchaseOrder = await svc.approvePurchaseOrder(await buildCtx(req, prisma), String(req.params.id));
        res.json({ purchaseOrder });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.get(
    '/purchases/receipts',
    requireAuth,
    requireTenantScope,
    requirePermission('purchases.view', 'inventory.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new ProcurementService(prisma);
        const goodsReceipts = await svc.listGoodsReceipts(await buildCtx(req, prisma));
        res.json({ goodsReceipts });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/purchases/receipts',
    requireAuth,
    requireTenantScope,
    requirePermission('purchases.create', 'inventory.create', 'inventory.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(goodsReceiptSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const ctx = await buildCtx(req, prisma);
        if (
          validated.postImmediately &&
          ctx.actorRole !== 'super_admin' &&
          !ctx.permissions?.includes('purchases.post') &&
          !ctx.permissions?.includes('inventory.post')
        ) {
          res.status(403).json({ error: 'مرفوض: يتطلب صلاحية ترحيل استلام المخزون.' });
          return;
        }
        const svc = new ProcurementService(prisma);
        const goodsReceipt = await svc.createGoodsReceipt(ctx, validated);
        res.status(201).json({ goodsReceipt });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/purchases/receipts/:id/post',
    requireAuth,
    requireTenantScope,
    requirePermission('purchases.post', 'inventory.post', 'inventory.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new ProcurementService(prisma);
        const goodsReceipt = await svc.postGoodsReceipt(await buildCtx(req, prisma), String(req.params.id));
        res.json({ goodsReceipt });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.get(
    '/purchases/invoices',
    requireAuth,
    requireTenantScope,
    requirePermission('purchases.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new ProcurementService(prisma);
        const purchaseInvoices = await svc.listPurchaseInvoices(await buildCtx(req, prisma));
        res.json({ purchaseInvoices });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/purchases/invoices',
    requireAuth,
    requireTenantScope,
    requirePermission('purchases.create'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(purchaseInvoiceSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const ctx = await buildCtx(req, prisma);
        if (validated.postImmediately && ctx.actorRole !== 'super_admin' && !ctx.permissions?.includes('purchases.post')) {
          res.status(403).json({ error: 'مرفوض: يتطلب صلاحية ترحيل فواتير المشتريات.' });
          return;
        }
        const svc = new ProcurementService(prisma);
        const purchaseInvoice = await svc.createPurchaseInvoice(ctx, validated);
        res.status(201).json({ purchaseInvoice });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/purchases/invoices/:id/post',
    requireAuth,
    requireTenantScope,
    requirePermission('purchases.post'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new ProcurementService(prisma);
        const purchaseInvoice = await svc.postPurchaseInvoice(await buildCtx(req, prisma), String(req.params.id));
        res.json({ purchaseInvoice });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.get(
    '/purchases/returns',
    requireAuth,
    requireTenantScope,
    requirePermission('purchases.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new ProcurementService(prisma);
        const purchaseReturns = await svc.listPurchaseReturns(await buildCtx(req, prisma));
        res.json({ purchaseReturns });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/purchases/returns',
    requireAuth,
    requireTenantScope,
    requirePermission('purchases.return', 'purchases.post'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(purchaseReturnSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const svc = new ProcurementService(prisma);
        const purchaseReturn = await svc.createAndPostPurchaseReturn(await buildCtx(req, prisma), validated);
        res.status(201).json({ purchaseReturn });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  // --------------------------------------------------------------------------
  // 5. COMMERCIAL SALES CYCLE (SQ -> SO -> SD -> CSI -> RETURN)
  // --------------------------------------------------------------------------
  router.get(
    '/sales/quotations',
    requireAuth,
    requireTenantScope,
    requirePermission('sales.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new CommercialSalesService(prisma);
        const quotations = await svc.listQuotations(await buildCtx(req, prisma));
        res.json({ quotations });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/sales/quotations',
    requireAuth,
    requireTenantScope,
    requirePermission('sales.create'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(salesQuotationSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const svc = new CommercialSalesService(prisma);
        const quotation = await svc.createQuotation(await buildCtx(req, prisma), validated);
        res.status(201).json({ quotation });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/sales/quotations/:id/approve',
    requireAuth,
    requireTenantScope,
    requirePermission('sales.post', 'sales.create'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new CommercialSalesService(prisma);
        const quotation = await svc.approveQuotation(await buildCtx(req, prisma), String(req.params.id));
        res.json({ quotation });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.get(
    '/sales/orders',
    requireAuth,
    requireTenantScope,
    requirePermission('sales.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new CommercialSalesService(prisma);
        const salesOrders = await svc.listSalesOrders(await buildCtx(req, prisma));
        res.json({ salesOrders });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/sales/orders',
    requireAuth,
    requireTenantScope,
    requirePermission('sales.create'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(commercialSalesOrderSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const svc = new CommercialSalesService(prisma);
        const salesOrder = await svc.createSalesOrder(await buildCtx(req, prisma), validated);
        res.status(201).json({ salesOrder });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/sales/orders/:id/cancel',
    requireAuth,
    requireTenantScope,
    requirePermission('sales.create', 'sales.post'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new CommercialSalesService(prisma);
        const salesOrder = await svc.cancelSalesOrder(await buildCtx(req, prisma), String(req.params.id));
        res.json({ salesOrder });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.get(
    '/sales/deliveries',
    requireAuth,
    requireTenantScope,
    requirePermission('sales.view', 'inventory.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new CommercialSalesService(prisma);
        const deliveries = await svc.listDeliveries(await buildCtx(req, prisma));
        res.json({ deliveries });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/sales/deliveries',
    requireAuth,
    requireTenantScope,
    requirePermission('sales.post', 'inventory.post', 'inventory.manage'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(salesDeliverySchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const svc = new CommercialSalesService(prisma);
        const delivery = await svc.createAndPostDelivery(await buildCtx(req, prisma), validated);
        res.status(201).json({ delivery });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.get(
    '/sales/invoices',
    requireAuth,
    requireTenantScope,
    requirePermission('sales.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new CommercialSalesService(prisma);
        const commercialInvoices = await svc.listCommercialInvoices(await buildCtx(req, prisma));
        res.json({ commercialInvoices });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/sales/invoices',
    requireAuth,
    requireTenantScope,
    requirePermission('sales.create'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(commercialSalesInvoiceSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const ctx = await buildCtx(req, prisma);
        if (validated.postImmediately && ctx.actorRole !== 'super_admin' && !ctx.permissions?.includes('sales.post')) {
          res.status(403).json({ error: 'مرفوض: يتطلب صلاحية ترحيل فواتير المبيعات التجارية.' });
          return;
        }
        const svc = new CommercialSalesService(prisma);
        const commercialInvoice = await svc.createCommercialInvoice(ctx, validated);
        res.status(201).json({ commercialInvoice });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/sales/invoices/:id/post',
    requireAuth,
    requireTenantScope,
    requirePermission('sales.post'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new CommercialSalesService(prisma);
        const commercialInvoice = await svc.postCommercialInvoice(await buildCtx(req, prisma), String(req.params.id));
        res.json({ commercialInvoice });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.get(
    '/sales/returns',
    requireAuth,
    requireTenantScope,
    requirePermission('sales.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new CommercialSalesService(prisma);
        const salesReturns = await svc.listSalesReturns(await buildCtx(req, prisma));
        res.json({ salesReturns });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  router.post(
    '/sales/returns',
    requireAuth,
    requireTenantScope,
    requirePermission('sales.return', 'sales.post'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const validated = parseBody(salesReturnSchema, req.body, res);
        if (!validated) return;
        const prisma = await resolvePrisma();
        const svc = new CommercialSalesService(prisma);
        const salesReturn = await svc.createAndPostSalesReturn(await buildCtx(req, prisma), validated);
        res.status(201).json({ salesReturn });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  // --------------------------------------------------------------------------
  // 6. COMMERCIAL REPORTS, VALUATION, CARDEX & GL RECONCILIATION
  // --------------------------------------------------------------------------
  router.get(
    '/reports/commercial',
    requireAuth,
    requireTenantScope,
    requirePermission('reports.view', 'inventory.view', 'purchases.view', 'sales.view'),
    async (req: AuthenticatedRequest, res) => {
      try {
        const prisma = await resolvePrisma();
        const svc = new CommercialReportsService(prisma);
        const report = await svc.getFullCommercialReportBundle(await buildCtx(req, prisma), {
          fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
          toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
          warehouseId: typeof req.query.warehouseId === 'string' ? req.query.warehouseId : undefined,
          itemId: typeof req.query.itemId === 'string' ? req.query.itemId : undefined,
        });
        res.json({ report });
      } catch (e) {
        handleCommercialError(res, e);
      }
    }
  );

  return router;
}
