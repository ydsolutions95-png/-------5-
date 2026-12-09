import crypto from 'crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import {
  calculateCashboxBalances,
  calculateInvoiceTotals,
  generateCashboxTransferJournalEntry,
  generateInvoiceJournalEntry,
  generateReversalJournalEntry,
  generateSettlementJournalEntry,
  resolveCashboxChartAccount,
} from '../core/accountingEngine';
import { computeSha256HexServer, encryptPayloadAes256Gcm, hashPasswordScrypt } from '../core/cryptoService';
import { normalizeInternationalPhone } from '../core/validationSchemas';
import {
  Decimal,
  addDec,
  dec,
  mulDec,
  roundMoney,
  roundMoneyDec,
  subDec,
  toNumeric,
} from '../core/decimalMath';
import {
  AccountingInvariantError,
  ConsignmentIsolationError,
  InventoryInvariantError,
  TenantIsolationError,
  assertJournalBalanced,
  assertPeriodOpenInDb,
  assertTenantScope,
  withDbTransaction,
} from '../db/transactions';
import type {
  AccountGroup,
  AccountingPeriod,
  Branch,
  BrokerEmployee,
  CashboxSession,
  CashboxTransfer,
  ChartAccount,
  Company,
  ConsignmentInvoice,
  CreditCustomer,
  Currency,
  CustomerGroup,
  ErpUserProfile,
  FarmerAdvance,
  FarmerSettlement,
  FarmerSupplier,
  JournalEntry,
  MarketingCenter,
  MeasureUnit,
  PermissionKey,
  ProduceItem,
  RecordVersionSnapshot,
  RecycleBinItem,
  RoleCode,
  RoleDefinition,
  SupplierGroup,
  SyncAuditLogRecord,
  SystemSettings,
  Voucher,
  BackupSnapshot,
} from '../types/accounting';
import type {
  ConsignmentDamageInput,
  ConsignmentLotCreateInput,
  ConsignmentReturnInput,
  ConsignmentSaleInput,
  CreateJournalEntryInput,
  FarmerAdvanceInput,
  IErpRepository,
  InventoryAndConsignmentState,
  OwnedStockMovementInput,
  OwnedStockTransferInput,
  RepositoryContext,
  SyncReplayOperationInput,
  SyncReplayResultItem,
  WorkspaceSnapshot,
} from './contracts';
import {
  ensureCompanySeededTx,
  mapAccountGroupRow,
  mapAuditLogRow,
  mapBackupRow,
  mapBranchRow,
  mapBrokerRow,
  mapCashboxRow,
  mapCashboxSessionRow,
  mapCashboxTransferRow,
  mapCenterRow,
  mapChartAccountRow,
  mapCompanyRow,
  mapConsignmentLotRow,
  mapConsignmentMovementRow,
  mapCurrencyRow,
  mapCustomerGroupRow,
  mapCustomerRow,
  mapFarmerAdvanceRow,
  mapFiscalYearRow,
  mapInvoiceRowToDomain,
  mapItemRow,
  mapJournalRowToDomain,
  mapOwnedBalanceRow,
  mapOwnedCostLayerRow,
  mapOwnedMovementRow,
  mapPeriodRow,
  mapPostingTemplateRow,
  mapRecordVersionRow,
  mapRecycleBinRow,
  mapRoleRow,
  mapSettlementRow,
  mapSupplierGroupRow,
  mapSupplierRow,
  mapSyncAuditLogRow,
  mapSystemSettingRow,
  mapUnitRow,
  mapUserRow,
  mapVoucherRow,
  mapWarehouseRow,
  normalizeExpenseConfigs,
  sid,
} from './prismaSeedAndMappers';

export class PrismaErpRepository implements IErpRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private hasPermission(ctx: RepositoryContext, perm: PermissionKey): boolean {
    if (ctx.actorRole === 'super_admin') return true;
    return Boolean(ctx.permissions?.includes(perm));
  }

  private assertSod(
    ctx: RepositoryContext,
    actionLabel: string,
    creatorUid: string | null | undefined,
    enforceMakerChecker: boolean
  ): void {
    if (!enforceMakerChecker) return;
    if (!creatorUid || creatorUid !== ctx.actorUid) return;
    if (ctx.actorRole === 'super_admin') return;
    throw new TenantIsolationError(
      `سياسة فصل المهام (SoD): لا يُسمح لمنشئ السجل بتنفيذ "${actionLabel}" على نفس المستند.`
    );
  }

  private async ensureCollectorCashboxTx(
    tx: Prisma.TransactionClient,
    ctx: RepositoryContext,
    cashboxId: string
  ) {
    const existing = await tx.cashbox.findUnique({ where: { id: cashboxId } });
    if (existing) {
      assertTenantScope(ctx.companyId, existing.companyId);
      return existing;
    }
    if (!cashboxId.startsWith('collector:')) {
      return null;
    }
    const brokerId = cashboxId.slice('collector:'.length);
    const broker = await tx.brokerEmployee.findUnique({ where: { id: brokerId } });
    if (!broker || broker.companyId !== ctx.companyId || broker.isDeleted) {
      throw new AccountingInvariantError('المتحصل / الدلال المحدد غير موجود أو لا ينتمي لهذه الشركة.');
    }
    const brokerCoa = await tx.chartAccount.findFirst({
      where: {
        companyId: ctx.companyId,
        OR: [{ linkedEntity: 'brokers' }, { code: '1103' }],
      },
    });
    return tx.cashbox.create({
      data: {
        id: cashboxId,
        companyId: ctx.companyId,
        branchId: ctx.branchId ?? null,
        name: `متحصل: ${broker.name} (${broker.role})`,
        currencyCode: 'YER',
        openingBalance: 0,
        chartAccountId: brokerCoa?.id ?? sid(ctx.companyId, 'coa-1103'),
        isActive: true,
      },
    });
  }

  private async getCashboxBalanceInTx(
    tx: Prisma.TransactionClient,
    companyId: string,
    cashboxId: string
  ): Promise<number> {
    const [cashboxRows, voucherRows, transferRows, settlementRows, jeRows, invoiceRows] = await Promise.all([
      tx.cashbox.findMany({ where: { companyId } }),
      tx.voucher.findMany({ where: { companyId, isDeleted: false } }),
      tx.cashboxTransfer.findMany({ where: { companyId } }),
      tx.farmerSettlement.findMany({ where: { companyId, isDeleted: false }, include: { allocations: true } }),
      tx.journalEntry.findMany({ where: { companyId, isDeleted: false }, include: { lines: true } }),
      tx.consignmentInvoice.findMany({ where: { companyId, isDeleted: false } }),
    ]);

    const balances = calculateCashboxBalances(
      cashboxRows.map(mapCashboxRow),
      voucherRows.map(mapVoucherRow),
      transferRows.map(mapCashboxTransferRow),
      settlementRows.map(mapSettlementRow),
      jeRows.map(mapJournalRowToDomain),
      invoiceRows.map(mapInvoiceRowToDomain)
    );
    return balances.get(cashboxId)?.balance ?? 0;
  }

  private async reverseJournalInTx(
    tx: Prisma.TransactionClient,
    ctx: RepositoryContext,
    origRow: NonNullable<Awaited<ReturnType<PrismaClient['journalEntry']['findUnique']>>> & {
      lines: NonNullable<Awaited<ReturnType<PrismaClient['journalEntryLine']['findMany']>>>;
    },
    reason: string,
    reversalDate = new Date().toISOString().slice(0, 10),
    enforcePeriod = true
  ) {
    assertTenantScope(ctx.companyId, origRow.companyId, ctx.branchId, origRow.branchId);
    if (!origRow.isPosted) {
      throw new AccountingInvariantError('لا يُعكس قيد غير مرحّل.');
    }
    if (origRow.isReversed) {
      throw new AccountingInvariantError('تم عكس هذا القيد مسبقاً.');
    }
    if (enforcePeriod) {
      await assertPeriodOpenInDb(
        tx,
        ctx.companyId,
        reversalDate,
        this.hasPermission(ctx, 'override.closed_period')
      );
    }

    const maxRow = await tx.journalEntry.aggregate({
      where: { companyId: ctx.companyId },
      _max: { entryNo: true },
    });
    const nextEntryNo = (maxRow._max.entryNo ?? 100) + 1;

    const domainOrig = mapJournalRowToDomain(origRow);
    const revDraft = generateReversalJournalEntry(
      domainOrig,
      nextEntryNo,
      reason,
      ctx.actorUid,
      reversalDate
    );

    const createdRev = await tx.journalEntry.create({
      data: {
        id: revDraft.id,
        companyId: ctx.companyId,
        branchId: origRow.branchId,
        centerId: origRow.centerId,
        entryNo: revDraft.entryNo,
        date: revDraft.date,
        type: revDraft.type,
        currencyCode: revDraft.currencyCode,
        exchangeRate: revDraft.exchangeRate,
        reference: revDraft.reference,
        description: revDraft.description,
        isPosted: true,
        sourceType: 'reversal',
        sourceId: origRow.id,
        sourceRefKey: `reversal:${origRow.id}`,
        reversalOfEntryId: origRow.id,
        createdBy: ctx.actorUid,
        postedBy: ctx.actorUid,
        postedAt: new Date().toISOString(),
        lines: {
          create: revDraft.lines.map((l) => ({
            id: l.id,
            companyId: ctx.companyId,
            accountId: l.accountId,
            accountCode: l.accountCode,
            accountName: l.accountName,
            partyKind: l.partyKind ?? 'none',
            partyId: l.partyId ?? null,
            partyName: l.partyName ?? null,
            currencyCode: l.currencyCode ?? revDraft.currencyCode,
            exchangeRate: l.exchangeRate ?? revDraft.exchangeRate,
            debit: l.debit,
            credit: l.credit,
            description: l.description,
          })),
        },
      },
      include: { lines: true },
    });

    const updatedOrig = await tx.journalEntry.update({
      where: { id: origRow.id },
      data: {
        isReversed: true,
        reversalEntryId: createdRev.id,
      },
      include: { lines: true },
    });

    await tx.auditLog.create({
      data: {
        id: `aud-rev-${origRow.id}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        companyId: ctx.companyId,
        actorUid: ctx.actorUid,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'reverse',
        entityType: 'journalEntry',
        entityId: origRow.id,
        summary: `عكس قيد #${origRow.entryNo} بقيد عكسي #${createdRev.entryNo}: ${reason}`,
      },
    });

    return {
      original: mapJournalRowToDomain(updatedOrig),
      reversal: mapJournalRowToDomain(createdRev),
    };
  }

  // ============================================================================
  // WORKSPACE BOOTSTRAP & HYDRATION
  // ============================================================================

  async ensureCompanySeededInDb(ctx: RepositoryContext): Promise<void> {
    await withDbTransaction(this.prisma, async (tx) => {
      await ensureCompanySeededTx(tx, ctx);
    });
  }

  async getWorkspaceSnapshot(ctx: RepositoryContext): Promise<WorkspaceSnapshot> {
    await this.ensureCompanySeededInDb(ctx);
    const cid = ctx.companyId;
    const branchFilter =
      ctx.branchId && ctx.actorRole !== 'super_admin' && ctx.actorRole !== 'agency_manager'
        ? { branchId: ctx.branchId }
        : {};

    const [
      companyRows,
      branchRows,
      centerRows,
      fyRows,
      periodRows,
      roleRows,
      userRows,
      cashboxRows,
      currencyRows,
      accountGroupRows,
      customerGroupRows,
      supplierGroupRows,
      chartAccountRows,
      produceItemRows,
      measureUnitRows,
      brokerRows,
      supplierRows,
      customerRows,
      invoiceRows,
      voucherRows,
      jeRows,
      sessionRows,
      transferRows,
      settlementRows,
      postingTemplateRows,
      warehouseRows,
      ownedBalanceRows,
      ownedLayerRows,
      consignmentLotRows,
      farmerAdvanceRows,
      auditLogRows,
      versionRows,
      recycleRows,
      backupRows,
      settingRow,
    ] = await Promise.all([
      this.prisma.company.findMany({ where: { id: cid } }),
      this.prisma.branch.findMany({ where: { companyId: cid }, orderBy: { code: 'asc' } }),
      this.prisma.marketingCenter.findMany({ where: { companyId: cid }, orderBy: { code: 'asc' } }),
      this.prisma.fiscalYear.findMany({ where: { companyId: cid }, orderBy: { startDate: 'asc' } }),
      this.prisma.accountingPeriod.findMany({
        where: { companyId: cid },
        orderBy: { monthIndex: 'asc' },
      }),
      this.prisma.roleDefinition.findMany({ where: { companyId: cid } }),
      this.prisma.erpUser.findMany({ where: { companyId: cid }, orderBy: { code: 'asc' } }),
      this.prisma.cashbox.findMany({ where: { companyId: cid }, orderBy: { id: 'asc' } }),
      this.prisma.currency.findMany({ where: { companyId: cid }, orderBy: { id: 'asc' } }),
      this.prisma.accountGroup.findMany({
        where: { companyId: cid, isDeleted: false },
        orderBy: { code: 'asc' },
      }),
      this.prisma.customerGroup.findMany({
        where: { companyId: cid, isDeleted: false },
        orderBy: { code: 'asc' },
      }),
      this.prisma.supplierGroup.findMany({
        where: { companyId: cid, isDeleted: false },
        orderBy: { code: 'asc' },
      }),
      this.prisma.chartAccount.findMany({ where: { companyId: cid }, orderBy: { code: 'asc' } }),
      this.prisma.produceItem.findMany({
        where: { companyId: cid, isDeleted: false },
        include: { unitConversions: true },
        orderBy: { code: 'asc' },
      }),
      this.prisma.measureUnit.findMany({
        where: { companyId: cid, isDeleted: false },
        orderBy: { code: 'asc' },
      }),
      this.prisma.brokerEmployee.findMany({
        where: { companyId: cid, isDeleted: false },
        orderBy: { code: 'asc' },
      }),
      this.prisma.farmerSupplier.findMany({
        where: { companyId: cid, ...branchFilter, isDeleted: false },
        orderBy: { code: 'asc' },
      }),
      this.prisma.creditCustomer.findMany({
        where: { companyId: cid, ...branchFilter, isDeleted: false },
        orderBy: { code: 'asc' },
      }),
      this.prisma.consignmentInvoice.findMany({
        where: { companyId: cid, ...branchFilter, isDeleted: false },
        include: {
          cashSales: { orderBy: { lineOrder: 'asc' } },
          creditSales: { orderBy: { lineOrder: 'asc' } },
        },
        orderBy: { refNo: 'asc' },
      }),
      this.prisma.voucher.findMany({
        where: { companyId: cid, ...branchFilter, isDeleted: false },
        orderBy: { voucherNo: 'asc' },
      }),
      this.prisma.journalEntry.findMany({
        where: { companyId: cid, isDeleted: false },
        include: { lines: true },
        orderBy: { entryNo: 'asc' },
      }),
      this.prisma.cashboxSession.findMany({
        where: { companyId: cid },
        orderBy: { sessionNo: 'desc' },
      }),
      this.prisma.cashboxTransfer.findMany({
        where: { companyId: cid },
        orderBy: { transferNo: 'desc' },
      }),
      this.prisma.farmerSettlement.findMany({
        where: { companyId: cid, isDeleted: false },
        include: { allocations: true },
        orderBy: { settlementNo: 'desc' },
      }),
      this.prisma.postingTemplate.findMany({
        where: { companyId: cid },
        orderBy: { code: 'asc' },
      }),
      this.prisma.inventoryWarehouse.findMany({
        where: { companyId: cid },
        orderBy: { code: 'asc' },
      }),
      this.prisma.ownedInventoryBalance.findMany({
        where: { companyId: cid },
      }),
      this.prisma.ownedInventoryCostLayer.findMany({
        where: { companyId: cid, remainingQty: { gt: 0 } },
        orderBy: { receivedDate: 'asc' },
      }),
      this.prisma.consignmentStockLot.findMany({
        where: { companyId: cid },
        orderBy: { receivedDate: 'desc' },
      }),
      this.prisma.farmerAdvance.findMany({
        where: { companyId: cid, isDeleted: false },
        orderBy: { advanceNo: 'desc' },
      }),
      this.prisma.auditLog.findMany({
        where: { companyId: cid },
        orderBy: { createdAt: 'desc' },
        take: 300,
      }),
      this.prisma.recordVersionSnapshot.findMany({
        where: { companyId: cid },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      this.prisma.recycleBinItem.findMany({
        where: { companyId: cid },
        orderBy: { deletedAt: 'desc' },
      }),
      this.prisma.backupSnapshot.findMany({
        where: { companyId: cid },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.systemSetting.findUnique({ where: { companyId: cid } }),
    ]);

    return {
      companyId: cid,
      companies: companyRows.map(mapCompanyRow),
      branches: branchRows.map(mapBranchRow),
      centers: centerRows.map(mapCenterRow),
      fiscalYears: fyRows.map(mapFiscalYearRow),
      periods: periodRows.map(mapPeriodRow),
      roles: roleRows.map(mapRoleRow),
      users: userRows.map(mapUserRow),
      cashboxes: cashboxRows.map(mapCashboxRow),
      currencies: currencyRows.map(mapCurrencyRow),
      accountGroups: accountGroupRows.map(mapAccountGroupRow),
      customerGroups: customerGroupRows.map(mapCustomerGroupRow),
      supplierGroups: supplierGroupRows.map(mapSupplierGroupRow),
      chartAccounts: chartAccountRows.map(mapChartAccountRow),
      produceItems: produceItemRows.map(mapItemRow),
      measureUnits: measureUnitRows.map(mapUnitRow),
      brokers: brokerRows.map(mapBrokerRow),
      suppliers: supplierRows.map(mapSupplierRow),
      customers: customerRows.map(mapCustomerRow),
      invoices: invoiceRows.map(mapInvoiceRowToDomain),
      vouchers: voucherRows.map(mapVoucherRow),
      journalEntries: jeRows.map(mapJournalRowToDomain),
      cashboxSessions: sessionRows.map(mapCashboxSessionRow),
      cashboxTransfers: transferRows.map(mapCashboxTransferRow),
      settlements: settlementRows.map(mapSettlementRow),
      postingTemplates: postingTemplateRows.map(mapPostingTemplateRow),
      warehouses: warehouseRows.map(mapWarehouseRow),
      ownedBalances: ownedBalanceRows.map(mapOwnedBalanceRow),
      ownedCostLayers: ownedLayerRows.map(mapOwnedCostLayerRow),
      consignmentLots: consignmentLotRows.map(mapConsignmentLotRow),
      farmerAdvances: farmerAdvanceRows.map(mapFarmerAdvanceRow),
      auditLogs: auditLogRows.map(mapAuditLogRow),
      recordVersions: versionRows.map(mapRecordVersionRow),
      recycleBin: recycleRows.map(mapRecycleBinRow),
      backups: backupRows.map(mapBackupRow),
      settings: settingRow
        ? mapSystemSettingRow(settingRow)
        : (await this.getSettings(ctx))!,
    };
  }

  async listInvoices(ctx: RepositoryContext): Promise<ConsignmentInvoice[]> {
    const rows = await this.prisma.consignmentInvoice.findMany({
      where: {
        companyId: ctx.companyId,
        ...(ctx.branchId ? { branchId: ctx.branchId } : {}),
        isDeleted: false,
      },
      include: {
        cashSales: { orderBy: { lineOrder: 'asc' } },
        creditSales: { orderBy: { lineOrder: 'asc' } },
      },
      orderBy: { refNo: 'asc' },
    });
    return rows.map(mapInvoiceRowToDomain);
  }

  async getInvoiceById(ctx: RepositoryContext, invoiceId: string): Promise<ConsignmentInvoice | null> {
    const row = await this.prisma.consignmentInvoice.findUnique({
      where: { id: invoiceId },
      include: {
        cashSales: { orderBy: { lineOrder: 'asc' } },
        creditSales: { orderBy: { lineOrder: 'asc' } },
      },
    });
    if (!row) return null;
    assertTenantScope(ctx.companyId, row.companyId, ctx.branchId, row.branchId);
    return mapInvoiceRowToDomain(row);
  }

  async listSuppliers(ctx: RepositoryContext): Promise<FarmerSupplier[]> {
    const rows = await this.prisma.farmerSupplier.findMany({
      where: {
        companyId: ctx.companyId,
        ...(ctx.branchId ? { branchId: ctx.branchId } : {}),
        isDeleted: false,
      },
      orderBy: { code: 'asc' },
    });
    return rows.map(mapSupplierRow);
  }

  async listCustomers(ctx: RepositoryContext): Promise<CreditCustomer[]> {
    const rows = await this.prisma.creditCustomer.findMany({
      where: {
        companyId: ctx.companyId,
        ...(ctx.branchId ? { branchId: ctx.branchId } : {}),
        isDeleted: false,
      },
      orderBy: { code: 'asc' },
    });
    return rows.map(mapCustomerRow);
  }

  async listJournalEntries(ctx: RepositoryContext): Promise<JournalEntry[]> {
    const rows = await this.prisma.journalEntry.findMany({
      where: {
        companyId: ctx.companyId,
        isDeleted: false,
      },
      include: { lines: true },
      orderBy: { entryNo: 'asc' },
    });
    return rows.map(mapJournalRowToDomain);
  }

  async getSettings(ctx: RepositoryContext): Promise<SystemSettings | null> {
    const row = await this.prisma.systemSetting.findUnique({
      where: { companyId: ctx.companyId },
    });
    if (!row) return null;
    return mapSystemSettingRow(row);
  }

  // ============================================================================
  // CONSIGNMENT INVOICE LIFECYCLE
  // ============================================================================

  async saveInvoice(
    ctx: RepositoryContext,
    invoice: ConsignmentInvoice
  ): Promise<{ invoice: ConsignmentInvoice; versionSnapshot?: RecordVersionSnapshot; autoPostedJournalEntry?: JournalEntry }> {
    let shouldAutoPost = false;
    const savedResult = await withDbTransaction(this.prisma, async (tx) => {
      const existing = await tx.consignmentInvoice.findUnique({
        where: { id: invoice.id },
        include: { cashSales: true, creditSales: true },
      });

      if (existing) {
        assertTenantScope(ctx.companyId, existing.companyId, ctx.branchId, existing.branchId);
        if (existing.isPosted || existing.lifecycleStatus === 'reversed') {
          throw new AccountingInvariantError(
            'لا يمكن تعديل فاتورة مرحّلة أو معكوسة. استخدم خيار إلغاء الترحيل أو القيد العكسي أولاً.'
          );
        }
        if (invoice.version !== undefined && invoice.version !== existing.version) {
          throw new AccountingInvariantError(
            `تعارض إصدار (Conflict): تم تعديل الفاتورة مسبقاً على الخادم إلى الإصدار v${existing.version}.`,
            409
          );
        }
      }

      const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
      if (settings?.enforceClosedPeriod !== false) {
        await assertPeriodOpenInDb(
          tx,
          ctx.companyId,
          invoice.date,
          this.hasPermission(ctx, 'override.closed_period')
        );
      }

      const supplier = await tx.farmerSupplier.findUnique({ where: { id: invoice.supplierId } });
      if (!supplier || supplier.companyId !== ctx.companyId) {
        throw new AccountingInvariantError('المزارع / المورد المحدد غير صالح لهذه الشركة.');
      }
      const cashbox = await this.ensureCollectorCashboxTx(tx, ctx, invoice.cashboxId);
      if (!cashbox || cashbox.companyId !== ctx.companyId) {
        throw new AccountingInvariantError('الصندوق المحدد غير صالح لهذه الشركة.');
      }

      const creditIds = Array.from(new Set(invoice.creditSales.map((c) => c.customerId).filter(Boolean)));
      if (creditIds.length > 0) {
        const foundCustomers = await tx.creditCustomer.findMany({
          where: { id: { in: creditIds }, companyId: ctx.companyId },
        });
        if (foundCustomers.length !== creditIds.length) {
          throw new AccountingInvariantError('أحد عملاء الآجل في سطور الفاتورة غير مسجل في الشركة.');
        }
      }

      const nextVersion = existing ? existing.version + 1 : 1;
      let refNo = invoice.refNo;
      if (!existing && (!refNo || refNo <= 0)) {
        const agg = await tx.consignmentInvoice.aggregate({
          where: { companyId: ctx.companyId },
          _max: { refNo: true },
        });
        refNo = (agg._max.refNo ?? 22785) + 1;
      }

      // #12 Allow repeating refNo ONLY for the same supplier; block duplicates across different suppliers
      if (refNo && refNo > 0) {
        const conflictingOtherSupplierInv = await tx.consignmentInvoice.findFirst({
          where: {
            companyId: ctx.companyId,
            isDeleted: false,
            refNo,
            id: { not: invoice.id },
            supplierId: { not: supplier.id },
          },
        });
        if (conflictingOtherSupplierInv) {
          throw new AccountingInvariantError(
            `رقم المرجع #${refNo} مسجل مسبقاً لمورد آخر (${conflictingOtherSupplierInv.supplierName})؛ يُسمح بتكرار رقم الفاتورة لنفس المورد فقط.`,
            409
          );
        }
      }

      const lifecycleStatus = 'draft';

      const commonData = {
        branchId: invoice.branchId ?? ctx.branchId ?? existing?.branchId ?? null,
        centerId: invoice.centerId ?? existing?.centerId ?? null,
        fiscalYearId: invoice.fiscalYearId ?? existing?.fiscalYearId ?? null,
        periodId: invoice.periodId ?? existing?.periodId ?? null,
        refNo,
        entryNo: invoice.entryNo || refNo,
        date: invoice.date,
        center: invoice.center || 'الوكالة',
        saleType: invoice.saleType,
        accountNo: invoice.accountNo ?? supplier.code,
        externalRef: invoice.externalRef ?? supplier.externalRef,
        supplierId: supplier.id,
        supplierName: invoice.supplierName || supplier.name,
        repName: invoice.repName ?? '',
        defaultItem: invoice.defaultItem ?? '',
        unit: invoice.unit ?? '',
        isPending: invoice.isPending,
        isPosted: false,
        lockItem: invoice.lockItem,
        commissionRate: invoice.commissionRate,
        applyCommission: invoice.applyCommission,
        manualCommission: invoice.manualCommission ?? null,
        expenseBags: invoice.expenses?.bags ?? 0,
        expenseLabor: invoice.expenses?.labor ?? 0,
        expenseGate: invoice.expenses?.gate ?? 0,
        expenseCashAdvance: invoice.expenses?.cashAdvance ?? 0,
        expenseGuard: invoice.expenses?.guard ?? 0,
        discounts: invoice.discounts ?? 0,
        paid: invoice.paid ?? 0,
        driver: invoice.driver ?? '',
        notes: invoice.notes ?? '',
        cashboxId: cashbox.id,
        currencyCode: invoice.currencyCode ?? 'YER',
        exchangeRate: invoice.exchangeRate ?? 1,
        lifecycleStatus,
        inventoryMode: invoice.inventoryMode ?? 'consignment',
        updatedBy: ctx.actorUid,
        version: nextVersion,
      };

      if (existing) {
        await tx.cashSaleLine.deleteMany({ where: { invoiceId: existing.id } });
        await tx.creditSaleLine.deleteMany({ where: { invoiceId: existing.id } });
        await tx.consignmentInvoice.update({
          where: { id: existing.id },
          data: {
            ...commonData,
            cashSales: {
              create: invoice.cashSales.map((c, idx) => ({
                id: c.id || `c-${existing.id}-${idx}-${Date.now()}`,
                companyId: ctx.companyId,
                item: c.item ?? invoice.defaultItem ?? '',
                repName: c.repName ?? invoice.repName ?? '',
                qty: c.qty,
                price: c.price,
                currencyCode: c.currencyCode ?? invoice.currencyCode ?? 'YER',
                exchangeRate: c.exchangeRate ?? invoice.exchangeRate ?? 1,
                date: c.date || invoice.date,
                lineOrder: c.order ?? idx,
              })),
            },
            creditSales: {
              create: invoice.creditSales.map((c, idx) => ({
                id: c.id || `cr-${existing.id}-${idx}-${Date.now()}`,
                companyId: ctx.companyId,
                item: c.item ?? invoice.defaultItem ?? '',
                customerId: c.customerId,
                customerName: c.customerName ?? '',
                qty: c.qty,
                price: c.price,
                fees: c.fees ?? 0,
                currencyCode: c.currencyCode ?? invoice.currencyCode ?? 'YER',
                exchangeRate: c.exchangeRate ?? invoice.exchangeRate ?? 1,
                date: c.date || invoice.date,
                lineOrder: c.order ?? idx,
              })),
            },
          },
        });
      } else {
        await tx.consignmentInvoice.create({
          data: {
            id: invoice.id,
            companyId: ctx.companyId,
            createdBy: ctx.actorUid,
            settledAmount: 0,
            ...commonData,
            cashSales: {
              create: invoice.cashSales.map((c, idx) => ({
                id: c.id || `c-${invoice.id}-${idx}-${Date.now()}`,
                companyId: ctx.companyId,
                item: c.item ?? invoice.defaultItem ?? '',
                repName: c.repName ?? invoice.repName ?? '',
                qty: c.qty,
                price: c.price,
                currencyCode: c.currencyCode ?? invoice.currencyCode ?? 'YER',
                exchangeRate: c.exchangeRate ?? invoice.exchangeRate ?? 1,
                date: c.date || invoice.date,
                lineOrder: c.order ?? idx,
              })),
            },
            creditSales: {
              create: invoice.creditSales.map((c, idx) => ({
                id: c.id || `cr-${invoice.id}-${idx}-${Date.now()}`,
                companyId: ctx.companyId,
                item: c.item ?? invoice.defaultItem ?? '',
                customerId: c.customerId,
                customerName: c.customerName ?? '',
                qty: c.qty,
                price: c.price,
                fees: c.fees ?? 0,
                currencyCode: c.currencyCode ?? invoice.currencyCode ?? 'YER',
                exchangeRate: c.exchangeRate ?? invoice.exchangeRate ?? 1,
                date: c.date || invoice.date,
                lineOrder: c.order ?? idx,
              })),
            },
          },
        });
      }

      const savedRow = await tx.consignmentInvoice.findUniqueOrThrow({
        where: { id: invoice.id },
        include: {
          cashSales: { orderBy: { lineOrder: 'asc' } },
          creditSales: { orderBy: { lineOrder: 'asc' } },
        },
      });
      const domainSaved = mapInvoiceRowToDomain(savedRow);

      let versionSnapshot: RecordVersionSnapshot | undefined;
      if (existing) {
        const snapRow = await tx.recordVersionSnapshot.create({
          data: {
            id: `ver-${existing.id}-${Date.now()}`,
            companyId: ctx.companyId,
            entityType: 'invoice',
            entityId: existing.id,
            version: nextVersion,
            summary: `تعديل فاتورة #${domainSaved.refNo} (${domainSaved.supplierName})`,
            snapshot: domainSaved as unknown as Prisma.InputJsonValue,
            createdBy: ctx.actorName,
          },
        });
        versionSnapshot = mapRecordVersionRow(snapRow);
      }

      await tx.auditLog.create({
        data: {
          id: `aud-inv-save-${domainSaved.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: existing ? 'update' : 'create',
          entityType: 'invoice',
          entityId: domainSaved.id,
          summary: `${existing ? 'تعديل' : 'إنشاء'} فاتورة مبيعات #${domainSaved.refNo} للمورد ${domainSaved.supplierName}`,
          afterSnapshot: domainSaved as unknown as Prisma.InputJsonValue,
        },
      });

      shouldAutoPost =
        Boolean(settings?.autoPostOperations) &&
        (domainSaved.cashSales.length > 0 || domainSaved.creditSales.length > 0);

      return { invoice: domainSaved, versionSnapshot };
    });

    if (shouldAutoPost && !savedResult.invoice.isPosted) {
      const nowIso = new Date().toISOString();
      await this.prisma.consignmentInvoice.update({
        where: { id: savedResult.invoice.id },
        data: {
          lifecycleStatus: 'approved',
          reviewedBy: 'الترحيل التلقائي',
          reviewedAt: nowIso,
          approvedBy: 'الترحيل التلقائي',
          approvedAt: nowIso,
        },
      });
      const posted = await this.postInvoiceAtomically(ctx, savedResult.invoice.id, {
        bypassSodForAutoPost: true,
      });
      return {
        invoice: posted.invoice,
        versionSnapshot: savedResult.versionSnapshot,
        autoPostedJournalEntry: posted.journalEntry,
      };
    }

    return savedResult;
  }

  async copyInvoice(ctx: RepositoryContext, sourceInvoiceId: string): Promise<ConsignmentInvoice> {
    return withDbTransaction(this.prisma, async (tx) => {
      const src = await tx.consignmentInvoice.findUnique({
        where: { id: sourceInvoiceId },
        include: {
          cashSales: { orderBy: { lineOrder: 'asc' } },
          creditSales: { orderBy: { lineOrder: 'asc' } },
        },
      });
      if (!src || src.isDeleted) throw new AccountingInvariantError('الفاتورة المصدر غير موجودة.');
      assertTenantScope(ctx.companyId, src.companyId, ctx.branchId, src.branchId);

      const agg = await tx.consignmentInvoice.aggregate({
        where: { companyId: ctx.companyId },
        _max: { refNo: true },
      });
      const nextRef = (agg._max.refNo ?? 22785) + 1;
      const newId = `inv-${nextRef}-${Date.now()}`;
      const today = new Date().toISOString().slice(0, 10);

      const created = await tx.consignmentInvoice.create({
        data: {
          id: newId,
          companyId: ctx.companyId,
          branchId: src.branchId ?? ctx.branchId ?? null,
          centerId: src.centerId,
          fiscalYearId: src.fiscalYearId,
          periodId: src.periodId,
          refNo: nextRef,
          entryNo: nextRef,
          date: today,
          center: src.center,
          saleType: src.saleType,
          accountNo: src.accountNo,
          externalRef: src.externalRef,
          supplierId: src.supplierId,
          supplierName: src.supplierName,
          repName: src.repName,
          defaultItem: src.defaultItem,
          unit: src.unit,
          isPending: true,
          isPosted: false,
          lockItem: src.lockItem,
          commissionRate: src.commissionRate,
          applyCommission: src.applyCommission,
          manualCommission: null,
          expenseBags: 0,
          expenseLabor: 0,
          expenseGate: 0,
          expenseCashAdvance: 0,
          expenseGuard: 0,
          discounts: 0,
          paid: 0,
          driver: src.driver,
          notes: `نسخة من فاتورة #${src.refNo}`,
          cashboxId: src.cashboxId,
          currencyCode: src.currencyCode,
          exchangeRate: src.exchangeRate,
          lifecycleStatus: 'draft',
          inventoryMode: src.inventoryMode,
          settledAmount: 0,
          createdBy: ctx.actorUid,
          cashSales: {
            create: src.cashSales.map((c, idx) => ({
              id: `c-${newId}-${idx}`,
              companyId: ctx.companyId,
              item: c.item,
              repName: c.repName,
              qty: c.qty,
              price: c.price,
              currencyCode: c.currencyCode,
              exchangeRate: c.exchangeRate,
              date: today,
              lineOrder: c.lineOrder,
            })),
          },
          creditSales: {
            create: src.creditSales.map((c, idx) => ({
              id: `cr-${newId}-${idx}`,
              companyId: ctx.companyId,
              item: c.item,
              customerId: c.customerId,
              customerName: c.customerName,
              qty: c.qty,
              price: c.price,
              fees: c.fees,
              currencyCode: c.currencyCode,
              exchangeRate: c.exchangeRate,
              date: today,
              lineOrder: c.lineOrder,
            })),
          },
        },
        include: {
          cashSales: { orderBy: { lineOrder: 'asc' } },
          creditSales: { orderBy: { lineOrder: 'asc' } },
        },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-inv-copy-${created.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'copy',
          entityType: 'invoice',
          entityId: created.id,
          summary: `نسخ فاتورة #${src.refNo} إلى فاتورة جديدة #${created.refNo}`,
        },
      });

      return mapInvoiceRowToDomain(created);
    });
  }

  async reviewInvoice(ctx: RepositoryContext, invoiceId: string): Promise<ConsignmentInvoice> {
    return withDbTransaction(this.prisma, async (tx) => {
      const inv = await tx.consignmentInvoice.findUnique({
        where: { id: invoiceId },
        include: { cashSales: true, creditSales: true },
      });
      if (!inv || inv.isDeleted) throw new AccountingInvariantError('الفاتورة غير موجودة.');
      assertTenantScope(ctx.companyId, inv.companyId, ctx.branchId, inv.branchId);
      if (inv.isPosted || inv.lifecycleStatus === 'reversed') {
        throw new AccountingInvariantError('الفاتورة مرحّلة أو معكوسة بالفعل.');
      }
      if (!['draft', 'pending'].includes(inv.lifecycleStatus)) {
        throw new AccountingInvariantError('لا يمكن تحويل هذه الفاتورة للمراجعة إلا من حالة المسودة.');
      }

      const updated = await tx.consignmentInvoice.update({
        where: { id: inv.id },
        data: {
          lifecycleStatus: 'review',
          isPending: false,
          reviewedBy: ctx.actorName,
          reviewedAt: new Date().toISOString(),
          version: inv.version + 1,
        },
        include: {
          cashSales: { orderBy: { lineOrder: 'asc' } },
          creditSales: { orderBy: { lineOrder: 'asc' } },
        },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-inv-revw-${inv.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'review',
          entityType: 'invoice',
          entityId: inv.id,
          summary: `مراجعة فاتورة مبيعات #${inv.refNo} تمهيداً للاعتماد`,
        },
      });

      return mapInvoiceRowToDomain(updated);
    });
  }

  async approveInvoice(ctx: RepositoryContext, invoiceId: string): Promise<ConsignmentInvoice> {
    return withDbTransaction(this.prisma, async (tx) => {
      const inv = await tx.consignmentInvoice.findUnique({
        where: { id: invoiceId },
        include: { cashSales: true, creditSales: true },
      });
      if (!inv || inv.isDeleted) throw new AccountingInvariantError('الفاتورة غير موجودة.');
      assertTenantScope(ctx.companyId, inv.companyId, ctx.branchId, inv.branchId);
      if (inv.isPosted || inv.lifecycleStatus === 'reversed') {
        throw new AccountingInvariantError('الفاتورة مرحّلة أو معكوسة بالفعل.');
      }
      if (inv.lifecycleStatus !== 'review') {
        throw new AccountingInvariantError(
          'سير العمل الإلزامي: يجب تمرير الفاتورة بمرحلة المراجعة (review) قبل اعتمادها.'
        );
      }

      const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
      this.assertSod(ctx, 'اعتماد فاتورة', inv.createdBy, settings?.enforceMakerChecker ?? false);

      const updated = await tx.consignmentInvoice.update({
        where: { id: inv.id },
        data: {
          lifecycleStatus: 'approved',
          approvedBy: ctx.actorName,
          approvedAt: new Date().toISOString(),
          version: inv.version + 1,
        },
        include: {
          cashSales: { orderBy: { lineOrder: 'asc' } },
          creditSales: { orderBy: { lineOrder: 'asc' } },
        },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-inv-app-${inv.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'approve',
          entityType: 'invoice',
          entityId: inv.id,
          summary: `اعتماد فاتورة مبيعات #${inv.refNo}`,
        },
      });

      return mapInvoiceRowToDomain(updated);
    });
  }

  async postInvoiceAtomically(
    ctx: RepositoryContext,
    invoiceId: string,
    internalOpts?: { bypassSodForAutoPost?: boolean }
  ): Promise<{ invoiceId: string; invoice: ConsignmentInvoice; journalEntry: JournalEntry }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const invRow = await tx.consignmentInvoice.findUnique({
        where: { id: invoiceId },
        include: {
          cashSales: { orderBy: { lineOrder: 'asc' } },
          creditSales: { orderBy: { lineOrder: 'asc' } },
        },
      });
      if (!invRow) throw new AccountingInvariantError('الفاتورة غير موجودة.');
      assertTenantScope(ctx.companyId, invRow.companyId, ctx.branchId, invRow.branchId);
      if (invRow.isDeleted || invRow.lifecycleStatus === 'reversed') {
        throw new AccountingInvariantError('لا يمكن ترحيل فاتورة محذوفة أو معكوسة.');
      }
      if (!invRow.isPosted && invRow.lifecycleStatus !== 'approved') {
        throw new AccountingInvariantError(
          'سير العمل الإلزامي: لا يمكن ترحيل الفاتورة قبل المراجعة والاعتماد (Draft -> Review -> Approved -> Posted).'
        );
      }

      const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
      if (settings?.enforceClosedPeriod !== false) {
        await assertPeriodOpenInDb(
          tx,
          ctx.companyId,
          invRow.date,
          this.hasPermission(ctx, 'override.closed_period')
        );
      }

      const enforceSod =
        (settings?.enforceMakerChecker ?? false) &&
        !(internalOpts?.bypassSodForAutoPost && settings?.autoPostOperations);
      this.assertSod(ctx, 'ترحيل فاتورة', invRow.createdBy, enforceSod);

      const sourceRefKey = `invoice:${invRow.id}`;
      const existingJe = await tx.journalEntry.findFirst({
        where: {
          companyId: ctx.companyId,
          sourceRefKey,
          isDeleted: false,
          isReversed: false,
        },
        include: { lines: true },
      });
      if (existingJe) {
        return {
          invoiceId: invRow.id,
          invoice: mapInvoiceRowToDomain(invRow),
          journalEntry: mapJournalRowToDomain(existingJe),
        };
      }

      let chartAccounts = await tx.chartAccount.findMany({ where: { companyId: ctx.companyId } });
      const ensureInvCoa = async (
        code: string,
        name: string,
        category: string,
        nature: string,
        linkedEntity: string | null
      ) => {
        const exists =
          chartAccounts.find((a) => a.code === code) ??
          (linkedEntity ? chartAccounts.find((a) => a.linkedEntity === linkedEntity) : undefined);
        if (exists) return;
        const created = await tx.chartAccount.create({
          data: {
            id: `${ctx.companyId}-coa-${code}`,
            companyId: ctx.companyId,
            code,
            name,
            category,
            nature,
            isGroup: false,
            isSystem: true,
            openingBalance: 0,
            linkedEntity,
          },
        });
        chartAccounts = [...chartAccounts, created];
      };
      await ensureInvCoa('1103', 'سلف وعهد الدلالين والموظفين', 'أصول', 'مدين', 'brokers');
      await ensureInvCoa('1102', 'ذمم العملاء (البيع الآجل)', 'أصول', 'مدين', 'customers');
      await ensureInvCoa('2101', 'ذمم الموردين (أمانات المزارعين)', 'التزامات', 'دائن', 'suppliers');
      await ensureInvCoa('4101', 'إيرادات عمولة التسويق (الوكالة)', 'إيرادات', 'دائن', 'commission');
      await ensureInvCoa('210201', 'مستحقات الحمالة والأكياس والبوابة', 'التزامات', 'دائن', null);

      const [maxRow, cashboxRows] = await Promise.all([
        tx.journalEntry.aggregate({
          where: { companyId: ctx.companyId },
          _max: { entryNo: true },
        }),
        tx.cashbox.findMany({ where: { companyId: ctx.companyId } }),
      ]);
      const nextEntryNo = (maxRow._max.entryNo ?? 100) + 1;

      const domainInv = mapInvoiceRowToDomain(invRow);
      const jeDraft = generateInvoiceJournalEntry(domainInv, nextEntryNo, {
        chartAccounts: chartAccounts.map(mapChartAccountRow),
        cashboxes: cashboxRows.map(mapCashboxRow),
        settings: settings ? mapSystemSettingRow(settings) : undefined,
        actorUid: ctx.actorUid,
      });

      assertJournalBalanced(jeDraft.lines);

      const createdJe = await tx.journalEntry.create({
        data: {
          id: jeDraft.id,
          companyId: ctx.companyId,
          branchId: invRow.branchId,
          centerId: invRow.centerId,
          periodId: invRow.periodId,
          entryNo: jeDraft.entryNo,
          date: jeDraft.date,
          type: jeDraft.type,
          currencyCode: jeDraft.currencyCode,
          exchangeRate: jeDraft.exchangeRate,
          reference: jeDraft.reference,
          description: jeDraft.description,
          isPosted: true,
          lifecycleStatus: 'posted',
          reviewedBy: invRow.reviewedBy,
          reviewedAt: invRow.reviewedAt,
          approvedBy: invRow.approvedBy,
          approvedAt: invRow.approvedAt,
          sourceType: 'invoice',
          sourceId: invRow.id,
          sourceRefKey,
          createdBy: ctx.actorUid,
          postedBy: ctx.actorUid,
          postedAt: new Date().toISOString(),
          lines: {
            create: jeDraft.lines.map((l) => ({
              id: l.id,
              companyId: ctx.companyId,
              accountId: l.accountId,
              accountCode: l.accountCode,
              accountName: l.accountName,
              partyKind: l.partyKind ?? 'none',
              partyId: l.partyId ?? null,
              partyName: l.partyName ?? null,
              currencyCode: l.currencyCode ?? jeDraft.currencyCode,
              exchangeRate: l.exchangeRate ?? jeDraft.exchangeRate,
              debit: l.debit,
              credit: l.credit,
              description: l.description,
            })),
          },
        },
        include: { lines: true },
      });

      const updatedInv = await tx.consignmentInvoice.update({
        where: { id: invRow.id },
        data: {
          isPosted: true,
          isPending: false,
          lifecycleStatus: 'posted',
          postedBy: ctx.actorUid,
          postedAt: new Date().toISOString(),
          postedJournalEntryId: createdJe.id,
          sourceRefKey,
          version: invRow.version + 1,
        },
        include: {
          cashSales: { orderBy: { lineOrder: 'asc' } },
          creditSales: { orderBy: { lineOrder: 'asc' } },
        },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-inv-post-${invRow.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'post',
          entityType: 'invoice',
          entityId: invRow.id,
          summary: `ترحيل فاتورة #${invRow.refNo} وتوليد القيد #${createdJe.entryNo}`,
        },
      });

      return {
        invoiceId: invRow.id,
        invoice: mapInvoiceRowToDomain(updatedInv),
        journalEntry: mapJournalRowToDomain(createdJe),
      };
    });
  }

  async unpostInvoice(
    ctx: RepositoryContext,
    invoiceId: string,
    reason = 'إلغاء ترحيل الفاتورة لإتاحة التعديل'
  ): Promise<{ invoice: ConsignmentInvoice; reversalJournalEntry?: JournalEntry }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const inv = await tx.consignmentInvoice.findUnique({ where: { id: invoiceId } });
      if (!inv || inv.isDeleted) throw new AccountingInvariantError('الفاتورة غير موجودة.');
      assertTenantScope(ctx.companyId, inv.companyId, ctx.branchId, inv.branchId);
      if (!inv.isPosted) {
        throw new AccountingInvariantError('الفاتورة غير مرحّلة.');
      }
      if (toNumeric(inv.settledAmount) > 0) {
        throw new AccountingInvariantError('لا يمكن إلغاء ترحيل فاتورة مرتبطة بتسويات مالية.');
      }

      const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
      if (settings?.enforceClosedPeriod !== false) {
        await assertPeriodOpenInDb(
          tx,
          ctx.companyId,
          inv.date,
          this.hasPermission(ctx, 'override.closed_period')
        );
      }

      let revEntry: JournalEntry | undefined;
      const linkedJe = inv.postedJournalEntryId
        ? await tx.journalEntry.findUnique({
            where: { id: inv.postedJournalEntryId },
            include: { lines: true },
          })
        : await tx.journalEntry.findFirst({
            where: {
              companyId: ctx.companyId,
              sourceRefKey: `invoice:${inv.id}`,
              isPosted: true,
              isReversed: false,
            },
            include: { lines: true },
          });

      if (linkedJe && !linkedJe.isReversed) {
        const res = await this.reverseJournalInTx(
          tx,
          ctx,
          linkedJe,
          reason,
          new Date().toISOString().slice(0, 10),
          settings?.enforceClosedPeriod !== false
        );
        revEntry = res.reversal;
      }

      const updated = await tx.consignmentInvoice.update({
        where: { id: inv.id },
        data: {
          isPosted: false,
          isPending: true,
          lifecycleStatus: 'draft',
          postedJournalEntryId: null,
          reversalJournalEntryId: revEntry?.id ?? inv.reversalJournalEntryId,
          updatedBy: ctx.actorUid,
        },
        include: {
          cashSales: { orderBy: { lineOrder: 'asc' } },
          creditSales: { orderBy: { lineOrder: 'asc' } },
        },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-inv-unpost-${inv.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'unpost',
          entityType: 'invoice',
          entityId: inv.id,
          summary: `إلغاء ترحيل الفاتورة #${inv.refNo}${revEntry ? ` بعكس القيد #${revEntry.entryNo}` : ''}`,
        },
      });

      return { invoice: mapInvoiceRowToDomain(updated), reversalJournalEntry: revEntry };
    });
  }

  async reverseInvoice(
    ctx: RepositoryContext,
    invoiceId: string,
    reason: string
  ): Promise<{ invoice: ConsignmentInvoice; reversalJournalEntry?: JournalEntry }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const inv = await tx.consignmentInvoice.findUnique({ where: { id: invoiceId } });
      if (!inv || inv.isDeleted) throw new AccountingInvariantError('الفاتورة غير موجودة.');
      assertTenantScope(ctx.companyId, inv.companyId, ctx.branchId, inv.branchId);
      if (inv.lifecycleStatus === 'reversed') {
        throw new AccountingInvariantError('تم عكس الفاتورة مسبقاً.');
      }

      const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
      const today = new Date().toISOString().slice(0, 10);
      if (settings?.enforceClosedPeriod !== false) {
        await assertPeriodOpenInDb(
          tx,
          ctx.companyId,
          today,
          this.hasPermission(ctx, 'override.closed_period')
        );
      }

      let revEntry: JournalEntry | undefined;
      const linkedJe = inv.postedJournalEntryId
        ? await tx.journalEntry.findUnique({
            where: { id: inv.postedJournalEntryId },
            include: { lines: true },
          })
        : await tx.journalEntry.findFirst({
            where: {
              companyId: ctx.companyId,
              sourceRefKey: `invoice:${inv.id}`,
              isPosted: true,
              isReversed: false,
            },
            include: { lines: true },
          });

      if (linkedJe && !linkedJe.isReversed) {
        const res = await this.reverseJournalInTx(
          tx,
          ctx,
          linkedJe,
          reason,
          today,
          settings?.enforceClosedPeriod !== false
        );
        revEntry = res.reversal;
      }

      const updated = await tx.consignmentInvoice.update({
        where: { id: inv.id },
        data: {
          isPosted: false,
          isPending: false,
          lifecycleStatus: 'reversed',
          reversedBy: ctx.actorName,
          reversedAt: new Date().toISOString(),
          reversalReason: reason,
          reversalJournalEntryId: revEntry?.id ?? null,
        },
        include: {
          cashSales: { orderBy: { lineOrder: 'asc' } },
          creditSales: { orderBy: { lineOrder: 'asc' } },
        },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-inv-rev-${inv.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'reverse',
          entityType: 'invoice',
          entityId: inv.id,
          summary: `عكس فاتورة #${inv.refNo}: ${reason}`,
        },
      });

      return { invoice: mapInvoiceRowToDomain(updated), reversalJournalEntry: revEntry };
    });
  }

  async softDeleteInvoice(
    ctx: RepositoryContext,
    invoiceId: string,
    reason = 'نقل لسلة المحذوفات'
  ): Promise<{ recycleItem: RecycleBinItem }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const inv = await tx.consignmentInvoice.findUnique({
        where: { id: invoiceId },
        include: { cashSales: true, creditSales: true },
      });
      if (!inv || inv.isDeleted) throw new AccountingInvariantError('الفاتورة غير موجودة.');
      assertTenantScope(ctx.companyId, inv.companyId, ctx.branchId, inv.branchId);
      if (inv.isPosted) {
        throw new AccountingInvariantError('لا يمكن حذف فاتورة مرحّلة مباشرة — قم بعكس ترحيلها أولاً.');
      }

      const nowIso = new Date().toISOString();
      const updated = await tx.consignmentInvoice.update({
        where: { id: inv.id },
        data: {
          isDeleted: true,
          deletedAt: nowIso,
          deletedBy: ctx.actorName,
        },
        include: { cashSales: true, creditSales: true },
      });

      const rb = await tx.recycleBinItem.create({
        data: {
          id: `rb-inv-${inv.id}-${Date.now()}`,
          companyId: ctx.companyId,
          entityType: 'invoice',
          entityId: inv.id,
          displayName: `فاتورة مبيعات #${inv.refNo} (${inv.supplierName})`,
          deletedAt: nowIso,
          deletedBy: ctx.actorName,
          reason,
          snapshot: mapInvoiceRowToDomain(updated) as unknown as Prisma.InputJsonValue,
        },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-inv-del-${inv.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'soft_delete',
          entityType: 'invoice',
          entityId: inv.id,
          summary: `نقل فاتورة #${inv.refNo} لسلة المحذوفات`,
        },
      });

      return { recycleItem: mapRecycleBinRow(rb) };
    });
  }

  // ============================================================================
  // VOUCHERS & CASHBOXES
  // ============================================================================

  async saveVoucherBatch(ctx: RepositoryContext, lines: Voucher[]): Promise<{ vouchers: Voucher[] }> {
    if (!Array.isArray(lines) || lines.length === 0) {
      throw new AccountingInvariantError('يجب إدخال سطر واحد على الأقل في دفعة السندات.');
    }

    return withDbTransaction(this.prisma, async (tx) => {
      const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
      const canOverrideClosed = this.hasPermission(ctx, 'override.closed_period');
      const canOverrideNegativeCashbox = this.hasPermission(ctx, 'override.negative_cashbox');

      for (const l of lines) {
        if (!Number.isFinite(l.amount) || l.amount <= 0) {
          throw new AccountingInvariantError('مبلغ السند يجب أن يكون أكبر من صفر.');
        }
        const cb = await this.ensureCollectorCashboxTx(tx, ctx, l.cashboxId);
        if (!cb || cb.companyId !== ctx.companyId) {
          throw new AccountingInvariantError('الصندوق أو المتحصل المحدد غير موجود.');
        }
        if (settings?.enforceClosedPeriod !== false) {
          await assertPeriodOpenInDb(tx, ctx.companyId, l.date, canOverrideClosed);
        }
      }

      if (settings?.enforceCashboxBalance !== false && !canOverrideNegativeCashbox) {
        const paymentTotalsByCashbox = new Map<string, Decimal>();
        for (const l of lines) {
          if (l.type === 'payment') {
            const base = mulDec(l.amount, l.exchangeRate || 1);
            paymentTotalsByCashbox.set(
              l.cashboxId,
              addDec(paymentTotalsByCashbox.get(l.cashboxId) ?? 0, base)
            );
          }
        }
        for (const [cbId, outDec] of paymentTotalsByCashbox.entries()) {
          const bal = await this.getCashboxBalanceInTx(tx, ctx.companyId, cbId);
          if (outDec.gt(bal)) {
            throw new AccountingInvariantError(
              `رصيد الصندوق (${bal.toLocaleString()}) لا يكفي لصرف (${roundMoney(outDec, 2).toLocaleString()}).`
            );
          }
        }
      }

      const maxAgg = await tx.voucher.aggregate({
        where: { companyId: ctx.companyId },
        _max: { voucherNo: true },
      });
      let nextNo = (maxAgg._max.voucherNo ?? 500) + 1;

      const batchIds = Array.from(
        new Set(lines.map((l) => l.batchId).filter((b): b is string => Boolean(b)))
      );
      if (batchIds.length > 0) {
        const keepIds = lines.map((l) => l.id);
        const postedInBatch = await tx.voucher.count({
          where: {
            companyId: ctx.companyId,
            batchId: { in: batchIds },
            id: { notIn: keepIds },
            isPosted: true,
          },
        });
        if (postedInBatch > 0) {
          throw new AccountingInvariantError('لا يمكن حذف أو تعديل سندات مرحّلة ضمن هذه الدفعة.');
        }
        await tx.voucher.deleteMany({
          where: {
            companyId: ctx.companyId,
            batchId: { in: batchIds },
            id: { notIn: keepIds },
            isPosted: false,
          },
        });
      }

      const saved: Voucher[] = [];

      for (const line of lines) {
        const existing = await tx.voucher.findUnique({ where: { id: line.id } });
        if (existing) {
          assertTenantScope(ctx.companyId, existing.companyId, ctx.branchId, existing.branchId);
          if (existing.isPosted) {
            throw new AccountingInvariantError(
              `السند المرحّل #${existing.voucherNo} غير قابل للتعديل المباشر.`
            );
          }
        }
        const autoPosted =
          settings?.autoPostVouchers !== false || Boolean(settings?.autoPostOperations);
        const vNo = existing ? existing.voucherNo : line.voucherNo > 0 ? line.voucherNo : nextNo++;

        const row = await tx.voucher.upsert({
          where: { id: line.id },
          update: {
            type: line.type,
            partyKind: line.partyKind ?? null,
            date: line.date,
            partyId: line.partyId,
            partyName: line.partyName,
            amount: line.amount,
            currencyCode: line.currencyCode ?? 'YER',
            exchangeRate: line.exchangeRate ?? 1,
            cashboxId: line.cashboxId,
            notes: line.notes ?? '',
            refInvoiceNo: line.refInvoiceNo ?? null,
            batchId: line.batchId ?? existing?.batchId ?? null,
            status: autoPosted ? 'posted' : line.status ?? 'draft',
            isPosted: autoPosted,
            postedBy: autoPosted ? ctx.actorUid : null,
          },
          create: {
            id: line.id,
            companyId: ctx.companyId,
            branchId: line.branchId ?? ctx.branchId ?? null,
            centerId: line.centerId ?? null,
            voucherNo: vNo,
            batchId: line.batchId ?? null,
            type: line.type,
            partyKind: line.partyKind ?? null,
            date: line.date,
            partyId: line.partyId,
            partyName: line.partyName,
            amount: line.amount,
            currencyCode: line.currencyCode ?? 'YER',
            exchangeRate: line.exchangeRate ?? 1,
            cashboxId: line.cashboxId,
            notes: line.notes ?? '',
            refInvoiceNo: line.refInvoiceNo ?? null,
            settlementId: line.settlementId ?? null,
            status: autoPosted ? 'posted' : line.status ?? 'draft',
            isPosted: autoPosted,
            createdBy: ctx.actorUid,
            postedBy: autoPosted ? ctx.actorUid : null,
          },
        });
        saved.push(mapVoucherRow(row));
      }

      await tx.auditLog.create({
        data: {
          id: `aud-vch-batch-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'create',
          entityType: 'voucher',
          entityId: saved[0].batchId ?? saved[0].id,
          summary: `حفظ دفعة سندات (${saved.length} سند — أول رقم #${saved[0].voucherNo})`,
        },
      });

      return { vouchers: saved };
    });
  }

  async softDeleteVoucher(
    ctx: RepositoryContext,
    voucherId: string,
    reason = 'حذف سند'
  ): Promise<{ recycleItem: RecycleBinItem }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const v = await tx.voucher.findUnique({ where: { id: voucherId } });
      if (!v || v.isDeleted) throw new AccountingInvariantError('السند غير موجود.');
      assertTenantScope(ctx.companyId, v.companyId, ctx.branchId, v.branchId);
      if (v.settlementId) {
        throw new AccountingInvariantError('لا يمكن حذف سند مرتبط بتسوية مزارع مباشرة — اعكس التسوية أولاً.');
      }
      if (v.isPosted) {
        throw new AccountingInvariantError('لا يمكن حذف سند مرحّل مباشرة — السندات المرحّلة محمية ضد الحذف.');
      }

      const updated = await tx.voucher.update({
        where: { id: v.id },
        data: { isDeleted: true },
      });
      const rb = await tx.recycleBinItem.create({
        data: {
          id: `rb-vch-${v.id}-${Date.now()}`,
          companyId: ctx.companyId,
          entityType: 'voucher',
          entityId: v.id,
          displayName: `${v.type === 'receipt' ? 'سند قبض' : 'سند صرف'} #${v.voucherNo} (${v.partyName})`,
          deletedAt: new Date().toISOString(),
          deletedBy: ctx.actorName,
          reason,
          snapshot: mapVoucherRow(updated) as unknown as Prisma.InputJsonValue,
        },
      });
      await tx.auditLog.create({
        data: {
          id: `aud-vch-del-${v.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'soft_delete',
          entityType: 'voucher',
          entityId: v.id,
          summary: `نقل السند #${v.voucherNo} لسلة المحذوفات`,
        },
      });
      return { recycleItem: mapRecycleBinRow(rb) };
    });
  }

  async softDeleteVoucherBatch(
    ctx: RepositoryContext,
    batchId: string,
    reason = 'حذف دفعة سندات'
  ): Promise<{ recycleItems: RecycleBinItem[] }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const rows = await tx.voucher.findMany({
        where: { companyId: ctx.companyId, batchId, isDeleted: false },
      });
      if (rows.length === 0) throw new AccountingInvariantError('الدفعة غير موجودة.');
      const recycleItems: RecycleBinItem[] = [];
      for (const v of rows) {
        if (v.settlementId) {
          throw new AccountingInvariantError('أحد سندات الدفعة مرتبط بتسوية مزارع.');
        }
        if (v.isPosted) {
          throw new AccountingInvariantError('تحتوي الدفعة على سند مرحّل لا يمكن حذفه مباشرة.');
        }
        const updated = await tx.voucher.update({
          where: { id: v.id },
          data: { isDeleted: true },
        });
        const rb = await tx.recycleBinItem.create({
          data: {
            id: `rb-vch-${v.id}-${Date.now()}-${Math.random().toString(36).slice(2, 4)}`,
            companyId: ctx.companyId,
            entityType: 'voucher',
            entityId: v.id,
            displayName: `سند #${v.voucherNo} (${v.partyName})`,
            deletedAt: new Date().toISOString(),
            deletedBy: ctx.actorName,
            reason,
            snapshot: mapVoucherRow(updated) as unknown as Prisma.InputJsonValue,
          },
        });
        recycleItems.push(mapRecycleBinRow(rb));
      }
      await tx.auditLog.create({
        data: {
          id: `aud-vchb-del-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'soft_delete',
          entityType: 'voucher',
          entityId: batchId,
          summary: `نقل دفعة السندات (${rows.length} سند) لسلة المحذوفات`,
        },
      });
      return { recycleItems };
    });
  }

  async openCashboxSession(
    ctx: RepositoryContext,
    input: { cashboxId: string; notes?: string }
  ): Promise<CashboxSession> {
    return withDbTransaction(this.prisma, async (tx) => {
      const cb = await this.ensureCollectorCashboxTx(tx, ctx, input.cashboxId);
      if (!cb) throw new AccountingInvariantError('الصندوق غير موجود.');
      assertTenantScope(ctx.companyId, cb.companyId);

      const alreadyOpen = await tx.cashboxSession.findFirst({
        where: { companyId: ctx.companyId, cashboxId: cb.id, status: 'open' },
      });
      if (alreadyOpen) {
        throw new AccountingInvariantError(`توجد جلسة مفتوحة حالياً لهذا الصندوق (#${alreadyOpen.sessionNo}).`);
      }

      const bal = await this.getCashboxBalanceInTx(tx, ctx.companyId, cb.id);
      const maxRow = await tx.cashboxSession.aggregate({
        where: { companyId: ctx.companyId },
        _max: { sessionNo: true },
      });
      const nextNo = (maxRow._max.sessionNo ?? 100) + 1;
      const nowIso = new Date().toISOString();

      const created = await tx.cashboxSession.create({
        data: {
          id: `cbs-${Date.now()}`,
          companyId: ctx.companyId,
          branchId: cb.branchId ?? ctx.branchId ?? null,
          sessionNo: nextNo,
          cashboxId: cb.id,
          cashboxName: cb.name,
          date: nowIso.slice(0, 10),
          openedAt: nowIso,
          openedBy: ctx.actorName,
          openingBalance: bal,
          expectedIn: 0,
          expectedOut: 0,
          expectedBalance: bal,
          countedBalance: null,
          variance: 0,
          status: 'open',
          notes: input.notes ?? '',
        },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-cbs-open-${created.id}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'create',
          entityType: 'cashboxSession',
          entityId: created.id,
          summary: `فتح وردية صندوق #${created.sessionNo} (${cb.name}) برصيد افتتاحي ${bal}`,
        },
      });

      return mapCashboxSessionRow(created);
    });
  }

  async closeCashboxSession(
    ctx: RepositoryContext,
    sessionId: string,
    input: { countedBalance: number; notes?: string }
  ): Promise<CashboxSession> {
    return withDbTransaction(this.prisma, async (tx) => {
      const ses = await tx.cashboxSession.findUnique({ where: { id: sessionId } });
      if (!ses) throw new AccountingInvariantError('جلسة الصندوق غير موجودة.');
      assertTenantScope(ctx.companyId, ses.companyId);
      if (ses.status === 'closed') throw new AccountingInvariantError('الجلسة مغلقة مسبقاً.');

      const expected = await this.getCashboxBalanceInTx(tx, ctx.companyId, ses.cashboxId);
      const counted = roundMoney(input.countedBalance, 2);
      const variance = roundMoney(subDec(counted, expected), 2);
      const nowIso = new Date().toISOString();

      let varianceJournalEntryId: string | null = ses.varianceJournalEntryId ?? null;
      if (Math.abs(variance) >= 0.01) {
        const [settings, cashboxes, chartAccounts, maxJeAgg] = await Promise.all([
          tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } }),
          tx.cashbox.findMany({ where: { companyId: ctx.companyId } }),
          tx.chartAccount.findMany({ where: { companyId: ctx.companyId } }),
          tx.journalEntry.aggregate({ where: { companyId: ctx.companyId }, _max: { entryNo: true } }),
        ]);

        const mappedCoa = chartAccounts.map(mapChartAccountRow);
        const mappedCbs = cashboxes.map(mapCashboxRow);
        const mappedSettings = settings ? mapSystemSettingRow(settings) : undefined;

        const cbAcc =
          resolveCashboxChartAccount(ses.cashboxId, mappedCbs, mappedCoa) ??
          (mappedSettings?.mainCashboxAccountId
            ? mappedCoa.find((a) => a.id === mappedSettings.mainCashboxAccountId)
            : undefined) ??
          mappedCoa.find((a) => a.code === '110101') ?? {
            id: sid(ctx.companyId, 'coa-110101'),
            code: '110101',
            name: ses.cashboxName || 'الصندوق الرئيسي للوكالة',
          };

        const absVar = roundMoney(Math.abs(variance), 2);
        const isShortage = variance < 0;
        const varianceAcc = isShortage
          ? (mappedSettings?.cashShortageAccountId
              ? mappedCoa.find((a) => a.id === mappedSettings.cashShortageAccountId)
              : undefined) ??
            mappedCoa.find((a) => a.code === '5201') ?? {
              id: sid(ctx.companyId, 'coa-5201'),
              code: '5201',
              name: 'عجز النقدية والصندوق',
            }
          : (mappedSettings?.cashSurplusAccountId
              ? mappedCoa.find((a) => a.id === mappedSettings.cashSurplusAccountId)
              : undefined) ??
            mappedCoa.find((a) => a.code === '4201') ?? {
              id: sid(ctx.companyId, 'coa-4201'),
              code: '4201',
              name: 'فائض النقدية والصندوق',
            };

        const nextJeNo = (maxJeAgg._max.entryNo ?? 100) + 1;
        const jeId = `je-cbs-${ses.id}-${Date.now()}`;
        const linesData = isShortage
          ? [
              {
                id: `jel-${jeId}-1`,
                companyId: ctx.companyId,
                accountId: varianceAcc.id,
                accountCode: varianceAcc.code,
                accountName: varianceAcc.name,
                partyKind: 'none',
                currencyCode: 'YER',
                exchangeRate: 1,
                debit: absVar,
                credit: 0,
                description: `إثبات عجز نقدية وردية #${ses.sessionNo} (${ses.cashboxName})`,
              },
              {
                id: `jel-${jeId}-2`,
                companyId: ctx.companyId,
                accountId: cbAcc.id,
                accountCode: cbAcc.code,
                accountName: cbAcc.name,
                partyKind: 'none',
                currencyCode: 'YER',
                exchangeRate: 1,
                debit: 0,
                credit: absVar,
                description: `تسوية عجز جرد الصندوق #${ses.sessionNo}`,
              },
            ]
          : [
              {
                id: `jel-${jeId}-1`,
                companyId: ctx.companyId,
                accountId: cbAcc.id,
                accountCode: cbAcc.code,
                accountName: cbAcc.name,
                partyKind: 'none',
                currencyCode: 'YER',
                exchangeRate: 1,
                debit: absVar,
                credit: 0,
                description: `تسوية فائض جرد الصندوق #${ses.sessionNo}`,
              },
              {
                id: `jel-${jeId}-2`,
                companyId: ctx.companyId,
                accountId: varianceAcc.id,
                accountCode: varianceAcc.code,
                accountName: varianceAcc.name,
                partyKind: 'none',
                currencyCode: 'YER',
                exchangeRate: 1,
                debit: 0,
                credit: absVar,
                description: `إثبات فائض نقدية وردية #${ses.sessionNo} (${ses.cashboxName})`,
              },
            ];

        assertJournalBalanced(linesData);

        const createdVarJe = await tx.journalEntry.create({
          data: {
            id: jeId,
            companyId: ctx.companyId,
            branchId: ses.branchId ?? ctx.branchId ?? null,
            entryNo: nextJeNo,
            date: nowIso.slice(0, 10),
            type: 'قيد تسوية',
            currencyCode: 'YER',
            exchangeRate: 1,
            reference: `CBS-${ses.sessionNo}`,
            description: `قيد تسوية فارق جرد صندوق ${ses.cashboxName} (#${ses.sessionNo}): ${isShortage ? 'عجز' : 'فائض'} ${absVar}`,
            isPosted: true,
            lifecycleStatus: 'posted',
            sourceType: 'cashbox_session',
            sourceId: ses.id,
            sourceRefKey: `cashbox_session:${ses.id}`,
            createdBy: ctx.actorUid,
            postedBy: ctx.actorUid,
            postedAt: nowIso,
            lines: { create: linesData },
          },
        });
        varianceJournalEntryId = createdVarJe.id;
      }

      const updated = await tx.cashboxSession.update({
        where: { id: ses.id },
        data: {
          closedAt: nowIso,
          closedBy: ctx.actorName,
          expectedBalance: expected,
          countedBalance: counted,
          variance,
          varianceJournalEntryId,
          status: 'closed',
          notes: input.notes ?? ses.notes,
        },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-cbs-close-${ses.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'close',
          entityType: 'cashboxSession',
          entityId: ses.id,
          summary: `إغلاق وجرد جلسة الصندوق #${ses.sessionNo} (الفعلي: ${counted}، الفارق: ${variance})`,
        },
      });

      return mapCashboxSessionRow(updated);
    });
  }

  async createCashboxTransfer(
    ctx: RepositoryContext,
    input: {
      fromCashboxId: string;
      toCashboxId: string;
      amount: number;
      currencyCode: string;
      date: string;
      notes?: string;
    }
  ): Promise<{ transfer: CashboxTransfer; journalEntry: JournalEntry }> {
    if (input.fromCashboxId === input.toCashboxId) {
      throw new AccountingInvariantError('لا يمكن التحويل من وإلى نفس الصندوق.');
    }
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new AccountingInvariantError('مبلغ التحويل يجب أن يكون أكبر من صفر.');
    }

    return withDbTransaction(this.prisma, async (tx) => {
      const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
      if (settings?.enforceClosedPeriod !== false) {
        await assertPeriodOpenInDb(
          tx,
          ctx.companyId,
          input.date,
          this.hasPermission(ctx, 'override.closed_period')
        );
      }

      const ensuredFrom = await this.ensureCollectorCashboxTx(tx, ctx, input.fromCashboxId);
      const ensuredTo = await this.ensureCollectorCashboxTx(tx, ctx, input.toCashboxId);
      const [curRow, cashboxes, chartAccounts] = await Promise.all([
        tx.currency.findUnique({
          where: { companyId_code: { companyId: ctx.companyId, code: input.currencyCode || 'YER' } },
        }),
        tx.cashbox.findMany({ where: { companyId: ctx.companyId } }),
        tx.chartAccount.findMany({ where: { companyId: ctx.companyId } }),
      ]);
      const fromCb = ensuredFrom;
      const toCb = ensuredTo;
      if (!fromCb || !toCb) throw new AccountingInvariantError('أحد الصندوقين غير موجود.');
      assertTenantScope(ctx.companyId, fromCb.companyId);
      assertTenantScope(ctx.companyId, toCb.companyId);

      const rate = curRow ? toNumeric(curRow.exchangeRate, 1) : 1;
      const baseAmount = roundMoney(mulDec(input.amount, rate), 2);

      if (
        settings?.enforceCashboxBalance !== false &&
        !this.hasPermission(ctx, 'override.negative_cashbox')
      ) {
        const fromBalance = await this.getCashboxBalanceInTx(tx, ctx.companyId, fromCb.id);
        if (fromBalance < baseAmount) {
          throw new AccountingInvariantError(
            `رصيد الصندوق المصدر "${fromCb.name}" (${fromBalance.toLocaleString()}) غير كافٍ للتحويل (${baseAmount.toLocaleString()}).`
          );
        }
      }

      const [maxTr, maxJe] = await Promise.all([
        tx.cashboxTransfer.aggregate({ where: { companyId: ctx.companyId }, _max: { transferNo: true } }),
        tx.journalEntry.aggregate({ where: { companyId: ctx.companyId }, _max: { entryNo: true } }),
      ]);
      const transferNo = (maxTr._max.transferNo ?? 200) + 1;
      const nextEntryNo = (maxJe._max.entryNo ?? 100) + 1;
      const trId = `trf-${Date.now()}`;

      const domainTr: CashboxTransfer = {
        id: trId,
        transferNo,
        date: input.date,
        fromCashboxId: fromCb.id,
        fromCashboxName: fromCb.name,
        toCashboxId: toCb.id,
        toCashboxName: toCb.name,
        amount: roundMoney(input.amount, 2),
        currencyCode: input.currencyCode || 'YER',
        exchangeRate: rate,
        baseAmount,
        status: 'posted',
        notes: input.notes ?? '',
        companyId: ctx.companyId,
        branchId: ctx.branchId,
        createdBy: ctx.actorUid,
        postedBy: ctx.actorUid,
      };

      const jeDraft = generateCashboxTransferJournalEntry(
        domainTr,
        nextEntryNo,
        cashboxes.map(mapCashboxRow),
        chartAccounts.map(mapChartAccountRow),
        ctx.actorUid
      );
      assertJournalBalanced(jeDraft.lines);

      const createdJe = await tx.journalEntry.create({
        data: {
          id: jeDraft.id,
          companyId: ctx.companyId,
          branchId: ctx.branchId ?? null,
          entryNo: jeDraft.entryNo,
          date: jeDraft.date,
          type: jeDraft.type,
          currencyCode: jeDraft.currencyCode,
          exchangeRate: jeDraft.exchangeRate,
          reference: jeDraft.reference,
          description: jeDraft.description,
          isPosted: true,
          sourceType: 'cashbox_transfer',
          sourceId: trId,
          sourceRefKey: `transfer:${trId}`,
          createdBy: ctx.actorUid,
          postedBy: ctx.actorUid,
          postedAt: new Date().toISOString(),
          lines: {
            create: jeDraft.lines.map((l) => ({
              id: l.id,
              companyId: ctx.companyId,
              accountId: l.accountId,
              accountCode: l.accountCode,
              accountName: l.accountName,
              partyKind: l.partyKind ?? 'none',
              currencyCode: l.currencyCode ?? jeDraft.currencyCode,
              exchangeRate: l.exchangeRate ?? jeDraft.exchangeRate,
              debit: l.debit,
              credit: l.credit,
              description: l.description,
            })),
          },
        },
        include: { lines: true },
      });

      const createdTr = await tx.cashboxTransfer.create({
        data: {
          id: trId,
          companyId: ctx.companyId,
          branchId: ctx.branchId ?? null,
          transferNo,
          date: domainTr.date,
          fromCashboxId: fromCb.id,
          fromCashboxName: fromCb.name,
          toCashboxId: toCb.id,
          toCashboxName: toCb.name,
          amount: domainTr.amount,
          currencyCode: domainTr.currencyCode,
          exchangeRate: rate,
          baseAmount,
          status: 'posted',
          journalEntryId: createdJe.id,
          notes: domainTr.notes,
          createdBy: ctx.actorUid,
          postedBy: ctx.actorUid,
        },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-trf-${trId}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'post',
          entityType: 'cashboxTransfer',
          entityId: trId,
          summary: `تحويل نقدي #${transferNo} من ${fromCb.name} إلى ${toCb.name} بمبلغ ${baseAmount}`,
        },
      });

      return {
        transfer: mapCashboxTransferRow(createdTr),
        journalEntry: mapJournalRowToDomain(createdJe),
      };
    });
  }

  // ============================================================================
  // FARMER SETTLEMENTS
  // ============================================================================

  async createSettlement(
    ctx: RepositoryContext,
    input: Omit<FarmerSettlement, 'id' | 'settlementNo' | 'status'> & { advanceIdsToOffset?: string[] }
  ): Promise<FarmerSettlement> {
    if (!input.supplierId || !Array.isArray(input.allocations) || input.allocations.length === 0) {
      throw new AccountingInvariantError('يجب اختيار المزارع وربط فاتورة واحدة على الأقل.');
    }
    if (!Number.isFinite(input.paidAmount) || input.paidAmount <= 0) {
      throw new AccountingInvariantError('مبلغ التسوية يجب أن يكون أكبر من صفر.');
    }

    let shouldAutoPost = false;
    const createdSet = await withDbTransaction(this.prisma, async (tx) => {
      const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
      if (settings?.enforceClosedPeriod !== false) {
        await assertPeriodOpenInDb(
          tx,
          ctx.companyId,
          input.date,
          this.hasPermission(ctx, 'override.closed_period')
        );
      }

      const sup = await tx.farmerSupplier.findUnique({ where: { id: input.supplierId } });
      if (!sup || sup.companyId !== ctx.companyId) {
        throw new AccountingInvariantError('المزارع المحدد غير موجود.');
      }
      const cb = await this.ensureCollectorCashboxTx(tx, ctx, input.cashboxId);
      if (!cb || cb.companyId !== ctx.companyId) {
        throw new AccountingInvariantError('الصندوق المحدد غير موجود.');
      }

      const maxRow = await tx.farmerSettlement.aggregate({
        where: { companyId: ctx.companyId },
        _max: { settlementNo: true },
      });
      const settlementNo = (maxRow._max.settlementNo ?? 700) + 1;
      const id = `set-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

      const created = await tx.farmerSettlement.create({
        data: {
          id,
          companyId: ctx.companyId,
          branchId: input.branchId ?? ctx.branchId ?? null,
          centerId: input.centerId ?? null,
          settlementNo,
          supplierId: sup.id,
          supplierName: input.supplierName || sup.name,
          date: input.date,
          currencyCode: input.currencyCode || 'YER',
          exchangeRate: input.exchangeRate || 1,
          totalAllocated: input.totalAllocated,
          paidAmount: input.paidAmount,
          cashboxId: cb.id,
          paymentMethod: input.paymentMethod || 'cash',
          status: 'draft',
          overpayOverrideReason: input.overpayOverrideReason ?? null,
          notes: input.notes ?? '',
          createdBy: ctx.actorUid,
          allocations: {
            create: input.allocations.map((a, idx) => ({
              id: `setal-${id}-${idx}`,
              companyId: ctx.companyId,
              invoiceId: a.invoiceId,
              refNo: a.refNo,
              date: a.date,
              invoiceNet: a.invoiceNet,
              previouslySettled: a.previouslySettled,
              remainingBefore: a.remainingBefore,
              allocateAmount: a.allocateAmount,
            })),
          },
        },
        include: { allocations: true },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-set-crt-${id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'create',
          entityType: 'settlement',
          entityId: id,
          summary: `إنشاء مسودة تسوية مزارع #${settlementNo} للمورد ${sup.name} بمبلغ ${input.paidAmount}`,
        },
      });

      shouldAutoPost = Boolean(settings?.autoPostOperations);
      return mapSettlementRow(created);
    });

    if (shouldAutoPost) {
      const nowIso = new Date().toISOString();
      await this.prisma.farmerSettlement.update({
        where: { id: createdSet.id },
        data: {
          status: 'approved',
          reviewedBy: 'الترحيل التلقائي',
          reviewedAt: nowIso,
          approvedBy: 'الترحيل التلقائي',
          approvedAt: nowIso,
        },
      });
      const posted = await this.postSettlement(ctx, createdSet.id, input.advanceIdsToOffset, {
        bypassSodForAutoPost: true,
      });
      return posted.settlement;
    }

    return createdSet;
  }

  async reviewSettlement(ctx: RepositoryContext, settlementId: string): Promise<FarmerSettlement> {
    return withDbTransaction(this.prisma, async (tx) => {
      const set = await tx.farmerSettlement.findUnique({
        where: { id: settlementId },
        include: { allocations: true },
      });
      if (!set || set.isDeleted) throw new AccountingInvariantError('التسوية غير موجودة.');
      assertTenantScope(ctx.companyId, set.companyId);
      if (set.status !== 'draft') throw new AccountingInvariantError('يمكن مراجعة مسودات التسوية فقط.');

      const updated = await tx.farmerSettlement.update({
        where: { id: set.id },
        data: {
          status: 'review',
          reviewedBy: ctx.actorName,
          reviewedAt: new Date().toISOString(),
          version: set.version + 1,
        },
        include: { allocations: true },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-set-revw-${set.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'review',
          entityType: 'settlement',
          entityId: set.id,
          summary: `مراجعة تسوية مزارع #${set.settlementNo} تمهيداً للاعتماد`,
        },
      });

      return mapSettlementRow(updated);
    });
  }

  async approveSettlement(ctx: RepositoryContext, settlementId: string): Promise<FarmerSettlement> {
    return withDbTransaction(this.prisma, async (tx) => {
      const set = await tx.farmerSettlement.findUnique({
        where: { id: settlementId },
        include: { allocations: true },
      });
      if (!set || set.isDeleted) throw new AccountingInvariantError('التسوية غير موجودة.');
      assertTenantScope(ctx.companyId, set.companyId);
      if (set.status !== 'review') {
        throw new AccountingInvariantError(
          'سير العمل الإلزامي: يجب تمرير التسوية بمرحلة المراجعة (review) قبل اعتمادها.'
        );
      }

      const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
      this.assertSod(ctx, 'اعتماد تسوية مزارع', set.createdBy, settings?.enforceMakerChecker ?? false);

      const updated = await tx.farmerSettlement.update({
        where: { id: set.id },
        data: {
          status: 'approved',
          approvedBy: ctx.actorName,
          approvedAt: new Date().toISOString(),
          version: set.version + 1,
        },
        include: { allocations: true },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-set-app-${set.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'approve',
          entityType: 'settlement',
          entityId: set.id,
          summary: `اعتماد تسوية مزارع #${set.settlementNo} للمورد ${set.supplierName}`,
        },
      });

      return mapSettlementRow(updated);
    });
  }

  async postSettlement(
    ctx: RepositoryContext,
    settlementId: string,
    advanceIdsToOffset?: string[],
    internalOpts?: { bypassSodForAutoPost?: boolean }
  ) {
    return withDbTransaction(this.prisma, async (tx) => {
      const setRow = await tx.farmerSettlement.findUnique({
        where: { id: settlementId },
        include: { allocations: true },
      });
      if (!setRow || setRow.isDeleted) throw new AccountingInvariantError('التسوية غير موجودة.');
      assertTenantScope(ctx.companyId, setRow.companyId);
      if (setRow.status === 'posted') throw new AccountingInvariantError('التسوية مرحّلة بالفعل.');
      if (setRow.status === 'reversed') throw new AccountingInvariantError('لا يمكن ترحيل تسوية معكوسة.');
      if (setRow.status !== 'approved') {
        throw new AccountingInvariantError(
          'سير العمل الإلزامي: لا يمكن ترحيل التسوية قبل المراجعة والاعتماد.'
        );
      }

      const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
      if (settings?.enforceClosedPeriod !== false) {
        await assertPeriodOpenInDb(
          tx,
          ctx.companyId,
          setRow.date,
          this.hasPermission(ctx, 'override.closed_period')
        );
      }

      const enforceSod =
        (settings?.enforceMakerChecker ?? false) &&
        !(internalOpts?.bypassSodForAutoPost && settings?.autoPostOperations);
      this.assertSod(ctx, 'ترحيل تسوية مزارع', setRow.createdBy, enforceSod);

      const baseOut = roundMoney(mulDec(setRow.paidAmount, setRow.exchangeRate), 2);
      if (
        setRow.paymentMethod !== 'offset' &&
        settings?.enforceCashboxBalance !== false &&
        !this.hasPermission(ctx, 'override.negative_cashbox')
      ) {
        const cbBalance = await this.getCashboxBalanceInTx(tx, ctx.companyId, setRow.cashboxId);
        if (cbBalance < baseOut) {
          throw new AccountingInvariantError(
            `رصيد الصندوق (${cbBalance.toLocaleString()}) لا يكفي لصرف التسوية (${baseOut.toLocaleString()}).`
          );
        }
      }

      const [cashboxes, chartAccounts, maxJeAgg, maxVchAgg] = await Promise.all([
        tx.cashbox.findMany({ where: { companyId: ctx.companyId } }),
        tx.chartAccount.findMany({ where: { companyId: ctx.companyId } }),
        tx.journalEntry.aggregate({ where: { companyId: ctx.companyId }, _max: { entryNo: true } }),
        tx.voucher.aggregate({ where: { companyId: ctx.companyId }, _max: { voucherNo: true } }),
      ]);

      const domainSet = mapSettlementRow(setRow);
      const nextJeNo = (maxJeAgg._max.entryNo ?? 100) + 1;
      const jeDraft = generateSettlementJournalEntry(
        domainSet,
        nextJeNo,
        cashboxes.map(mapCashboxRow),
        chartAccounts.map(mapChartAccountRow),
        ctx.actorUid
      );
      assertJournalBalanced(jeDraft.lines);

      const createdJe = await tx.journalEntry.create({
        data: {
          id: jeDraft.id,
          companyId: ctx.companyId,
          branchId: setRow.branchId,
          centerId: setRow.centerId,
          entryNo: jeDraft.entryNo,
          date: jeDraft.date,
          type: jeDraft.type,
          currencyCode: jeDraft.currencyCode,
          exchangeRate: jeDraft.exchangeRate,
          reference: jeDraft.reference,
          description: jeDraft.description,
          isPosted: true,
          sourceType: 'settlement',
          sourceId: setRow.id,
          sourceRefKey: `settlement:${setRow.id}`,
          createdBy: ctx.actorUid,
          postedBy: ctx.actorUid,
          postedAt: new Date().toISOString(),
          lines: {
            create: jeDraft.lines.map((l) => ({
              id: l.id,
              companyId: ctx.companyId,
              accountId: l.accountId,
              accountCode: l.accountCode,
              accountName: l.accountName,
              partyKind: l.partyKind ?? 'none',
              partyId: l.partyId ?? null,
              partyName: l.partyName ?? null,
              currencyCode: l.currencyCode ?? jeDraft.currencyCode,
              exchangeRate: l.exchangeRate ?? jeDraft.exchangeRate,
              debit: l.debit,
              credit: l.credit,
              description: l.description,
            })),
          },
        },
        include: { lines: true },
      });

      let createdVoucher: Voucher | undefined;
      if (setRow.paymentMethod !== 'offset') {
        const vNo = (maxVchAgg._max.voucherNo ?? 500) + 1;
        const vRow = await tx.voucher.create({
          data: {
            id: `v-set-${setRow.id}-${Date.now()}`,
            companyId: ctx.companyId,
            branchId: setRow.branchId,
            centerId: setRow.centerId,
            voucherNo: vNo,
            type: 'payment',
            partyKind: 'supplier',
            date: setRow.date,
            partyId: setRow.supplierId,
            partyName: setRow.supplierName,
            amount: setRow.paidAmount,
            currencyCode: setRow.currencyCode,
            exchangeRate: setRow.exchangeRate,
            cashboxId: setRow.cashboxId,
            notes: `صرف تسوية #${setRow.settlementNo} لفواتير (${setRow.allocations.map((a) => `#${a.refNo}`).join(', ')})`,
            settlementId: setRow.id,
            status: 'posted',
            isPosted: true,
            createdBy: ctx.actorUid,
            postedBy: ctx.actorUid,
          },
        });
        createdVoucher = mapVoucherRow(vRow);
      }

      const updatedInvoices: ConsignmentInvoice[] = [];
      for (const al of setRow.allocations) {
        const inv = await tx.consignmentInvoice.findUnique({
          where: { id: al.invoiceId },
          include: {
            cashSales: { orderBy: { lineOrder: 'asc' } },
            creditSales: { orderBy: { lineOrder: 'asc' } },
          },
        });
        if (!inv) continue;
        const totals = calculateInvoiceTotals(
          mapInvoiceRowToDomain(inv),
          (settings?.commissionRounding as SystemSettings['commissionRounding']) ?? 'round'
        );
        const nextSettled = roundMoney(addDec(inv.settledAmount, al.allocateAmount), 2);
        const remaining = subDec(totals.netPayable, nextSettled);
        if (remaining.lt(new Decimal('-0.05')) && !this.hasPermission(ctx, 'override.overpay')) {
          throw new AccountingInvariantError(
            `مبلغ التخصيص للفاتورة #${inv.refNo} يتجاوز المتبقي المستحق للمزارع بدون صلاحية override.overpay.`
          );
        }
        const nextStatus = remaining.lte(new Decimal('0.01'))
          ? 'settled'
          : nextSettled > 0
          ? 'partially_settled'
          : inv.lifecycleStatus;
        const updatedInv = await tx.consignmentInvoice.update({
          where: { id: inv.id },
          data: {
            settledAmount: nextSettled,
            lifecycleStatus: nextStatus,
          },
          include: {
            cashSales: { orderBy: { lineOrder: 'asc' } },
            creditSales: { orderBy: { lineOrder: 'asc' } },
          },
        });
        updatedInvoices.push(mapInvoiceRowToDomain(updatedInv));
      }

      if (Array.isArray(advanceIdsToOffset) && advanceIdsToOffset.length > 0) {
        const advRows = await tx.farmerAdvance.findMany({
          where: {
            id: { in: advanceIdsToOffset },
            companyId: ctx.companyId,
            supplierId: setRow.supplierId,
            status: 'posted',
            isDeleted: false,
          },
        });
        for (const adv of advRows) {
          await tx.farmerAdvance.update({
            where: { id: adv.id },
            data: {
              settledAmount: adv.amount,
              status: 'settled',
              settlementId: setRow.id,
            },
          });
        }
      }

      const updatedSet = await tx.farmerSettlement.update({
        where: { id: setRow.id },
        data: {
          status: 'posted',
          voucherId: createdVoucher?.id ?? null,
          journalEntryId: createdJe.id,
          postedBy: ctx.actorName,
          postedAt: new Date().toISOString(),
          version: setRow.version + 1,
          overpayApprovedBy: this.hasPermission(ctx, 'override.overpay') ? ctx.actorName : setRow.overpayApprovedBy,
        },
        include: { allocations: true },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-set-post-${setRow.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'post',
          entityType: 'settlement',
          entityId: setRow.id,
          summary: `ترحيل تسوية مزارع #${setRow.settlementNo} بمبلغ ${toNumeric(setRow.paidAmount)} وتوليد القيد #${createdJe.entryNo}`,
        },
      });

      return {
        settlement: mapSettlementRow(updatedSet),
        voucher: createdVoucher,
        journalEntry: mapJournalRowToDomain(createdJe),
        updatedInvoices,
      };
    });
  }

  async reverseSettlement(ctx: RepositoryContext, settlementId: string, reason: string) {
    return withDbTransaction(this.prisma, async (tx) => {
      const setRow = await tx.farmerSettlement.findUnique({
        where: { id: settlementId },
        include: { allocations: true },
      });
      if (!setRow || setRow.isDeleted) throw new AccountingInvariantError('التسوية غير موجودة.');
      assertTenantScope(ctx.companyId, setRow.companyId);
      if (setRow.status !== 'posted') throw new AccountingInvariantError('لا تُعكس إلا التسوية المرحّلة.');

      const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
      const today = new Date().toISOString().slice(0, 10);
      if (settings?.enforceClosedPeriod !== false) {
        await assertPeriodOpenInDb(
          tx,
          ctx.companyId,
          today,
          this.hasPermission(ctx, 'override.closed_period')
        );
      }

      if (setRow.journalEntryId) {
        const linkedJe = await tx.journalEntry.findUnique({
          where: { id: setRow.journalEntryId },
          include: { lines: true },
        });
        if (linkedJe && !linkedJe.isReversed) {
          await this.reverseJournalInTx(
            tx,
            ctx,
            linkedJe,
            reason,
            today,
            settings?.enforceClosedPeriod !== false
          );
        }
      }

      if (setRow.voucherId) {
        await tx.voucher.updateMany({
          where: { id: setRow.voucherId, companyId: ctx.companyId },
          data: { status: 'reversed' },
        });
      }

      const updatedInvoices: ConsignmentInvoice[] = [];
      for (const al of setRow.allocations) {
        const inv = await tx.consignmentInvoice.findUnique({ where: { id: al.invoiceId } });
        if (!inv) continue;
        const nextSettled = roundMoney(Decimal.max(0, subDec(inv.settledAmount, al.allocateAmount)), 2);
        const updatedInv = await tx.consignmentInvoice.update({
          where: { id: inv.id },
          data: {
            settledAmount: nextSettled,
            lifecycleStatus: nextSettled > 0 ? 'partially_settled' : inv.isPosted ? 'posted' : 'draft',
          },
          include: {
            cashSales: { orderBy: { lineOrder: 'asc' } },
            creditSales: { orderBy: { lineOrder: 'asc' } },
          },
        });
        updatedInvoices.push(mapInvoiceRowToDomain(updatedInv));
      }

      const updatedSet = await tx.farmerSettlement.update({
        where: { id: setRow.id },
        data: {
          status: 'reversed',
          reversedBy: ctx.actorName,
          notes: `${setRow.notes ? `${setRow.notes} — ` : ''}عكس: ${reason}`,
        },
        include: { allocations: true },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-set-rev-${setRow.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'reverse',
          entityType: 'settlement',
          entityId: setRow.id,
          summary: `عكس تسوية مزارع #${setRow.settlementNo}: ${reason}`,
        },
      });

      return {
        settlement: mapSettlementRow(updatedSet),
        updatedInvoices,
      };
    });
  }

  // ============================================================================
  // DOUBLE-ENTRY JOURNAL OPERATIONS
  // ============================================================================

  async createJournalEntry(ctx: RepositoryContext, input: CreateJournalEntryInput): Promise<JournalEntry> {
    assertJournalBalanced(input.lines);

    return withDbTransaction(this.prisma, async (tx) => {
      const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
      if (settings?.enforceClosedPeriod !== false) {
        await assertPeriodOpenInDb(
          tx,
          ctx.companyId,
          input.date,
          this.hasPermission(ctx, 'override.closed_period')
        );
      }

      const accountIds = Array.from(new Set(input.lines.map((l) => l.accountId)));
      const accounts = await tx.chartAccount.findMany({
        where: { id: { in: accountIds } },
      });
      if (accounts.length !== accountIds.length) {
        throw new AccountingInvariantError('أحد الحسابات المحاسبية المحددة غير موجود.');
      }
      for (const acc of accounts) {
        assertTenantScope(ctx.companyId, acc.companyId);
      }

      // Enforce 4-stage lifecycle: manual entries ALWAYS start as 'draft'
      const created = await tx.journalEntry.create({
        data: {
          id: input.id,
          companyId: ctx.companyId,
          branchId: ctx.branchId ?? null,
          entryNo: input.entryNo,
          date: input.date,
          type: input.type,
          currencyCode: input.currencyCode ?? 'YER',
          exchangeRate: input.exchangeRate ?? 1,
          reference: input.reference ?? '',
          description: input.description,
          isPosted: false,
          lifecycleStatus: 'draft',
          sourceType: input.sourceType ?? 'manual',
          sourceId: input.sourceId ?? null,
          sourceRefKey: input.sourceRefKey ?? null,
          createdBy: ctx.actorUid,
          lines: {
            create: input.lines.map((l, idx) => ({
              id: l.id ?? `${input.id}-l-${idx + 1}`,
              companyId: ctx.companyId,
              accountId: l.accountId,
              accountCode: l.accountCode,
              accountName: l.accountName,
              partyKind: l.partyKind ?? 'none',
              partyId: l.partyId ?? null,
              partyName: l.partyName ?? null,
              currencyCode: l.currencyCode ?? input.currencyCode ?? 'YER',
              exchangeRate: l.exchangeRate ?? input.exchangeRate ?? 1,
              debit: roundMoney(l.debit, 2),
              credit: roundMoney(l.credit, 2),
              description: l.description,
            })),
          },
        },
        include: { lines: true },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-je-${created.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'create',
          entityType: 'journalEntry',
          entityId: created.id,
          summary: `إنشاء مسودة قيد يومية #${created.entryNo}`,
        },
      });

      return mapJournalRowToDomain(created);
    });
  }

  async saveJournalEntry(ctx: RepositoryContext, entry: JournalEntry): Promise<JournalEntry> {
    assertJournalBalanced(entry.lines);

    let shouldAutoPost = false;
    const savedJe = await withDbTransaction(this.prisma, async (tx) => {
      const existing = await tx.journalEntry.findUnique({ where: { id: entry.id } });
      if (existing) {
        assertTenantScope(ctx.companyId, existing.companyId, ctx.branchId, existing.branchId);
        if (existing.isPosted) {
          throw new AccountingInvariantError('القيود المرحّلة غير قابلة للتعديل — استخدم القيد العكسي.');
        }
        if (entry.version !== undefined && entry.version !== existing.version) {
          throw new AccountingInvariantError(
            `تعارض إصدار القيد: الإصدار الحالي على الخادم هو v${existing.version}.`,
            409
          );
        }
      }

      const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
      if (settings?.enforceClosedPeriod !== false) {
        await assertPeriodOpenInDb(
          tx,
          ctx.companyId,
          entry.date,
          this.hasPermission(ctx, 'override.closed_period')
        );
      }

      const accountIds = Array.from(new Set(entry.lines.map((l) => l.accountId)));
      const accounts = await tx.chartAccount.findMany({ where: { id: { in: accountIds } } });
      if (accounts.length !== accountIds.length) {
        throw new AccountingInvariantError('أحد الحسابات المحاسبية المحددة غير موجود.');
      }
      for (const acc of accounts) {
        assertTenantScope(ctx.companyId, acc.companyId);
      }

      let entryNo = entry.entryNo;
      if (!existing && (!entryNo || entryNo <= 0)) {
        const agg = await tx.journalEntry.aggregate({
          where: { companyId: ctx.companyId },
          _max: { entryNo: true },
        });
        entryNo = (agg._max.entryNo ?? 1000) + 1;
      }

      if (existing) {
        await tx.journalEntryLine.deleteMany({ where: { journalEntryId: existing.id } });
        const updated = await tx.journalEntry.update({
          where: { id: existing.id },
          data: {
            entryNo,
            date: entry.date,
            type: entry.type || 'قيد يومية',
            currencyCode: entry.currencyCode || 'YER',
            exchangeRate: entry.exchangeRate || 1,
            reference: entry.reference || '',
            description: entry.description || '',
            isPosted: false,
            lifecycleStatus: 'draft',
            version: existing.version + 1,
            lines: {
              create: entry.lines.map((l, idx) => ({
                id: l.id || `${existing.id}-l-${idx + 1}`,
                companyId: ctx.companyId,
                accountId: l.accountId,
                accountCode: l.accountCode,
                accountName: l.accountName,
                partyKind: l.partyKind ?? 'none',
                partyId: l.partyId ?? null,
                partyName: l.partyName ?? null,
                currencyCode: l.currencyCode ?? entry.currencyCode ?? 'YER',
                exchangeRate: l.exchangeRate ?? entry.exchangeRate ?? 1,
                debit: roundMoney(l.debit, 2),
                credit: roundMoney(l.credit, 2),
                description: l.description ?? '',
              })),
            },
          },
          include: { lines: true },
        });
        await tx.auditLog.create({
          data: {
            id: `aud-je-upd-${updated.id}-${Date.now()}`,
            companyId: ctx.companyId,
            actorUid: ctx.actorUid,
            actorName: ctx.actorName,
            actorRole: ctx.actorRole,
            action: 'update',
            entityType: 'journalEntry',
            entityId: updated.id,
            summary: `حفظ مسودة قيد #${updated.entryNo}`,
          },
        });
        shouldAutoPost = Boolean(settings?.autoPostOperations);
        return mapJournalRowToDomain(updated);
      }

      const created = await tx.journalEntry.create({
        data: {
          id: entry.id,
          companyId: ctx.companyId,
          branchId: ctx.branchId ?? null,
          entryNo,
          date: entry.date,
          type: entry.type || 'قيد يومية',
          currencyCode: entry.currencyCode || 'YER',
          exchangeRate: entry.exchangeRate || 1,
          reference: entry.reference || '',
          description: entry.description || '',
          isPosted: false,
          lifecycleStatus: 'draft',
          sourceType: entry.sourceType ?? 'manual',
          createdBy: ctx.actorUid,
          lines: {
            create: entry.lines.map((l, idx) => ({
              id: l.id || `${entry.id}-l-${idx + 1}`,
              companyId: ctx.companyId,
              accountId: l.accountId,
              accountCode: l.accountCode,
              accountName: l.accountName,
              partyKind: l.partyKind ?? 'none',
              partyId: l.partyId ?? null,
              partyName: l.partyName ?? null,
              currencyCode: l.currencyCode ?? entry.currencyCode ?? 'YER',
              exchangeRate: l.exchangeRate ?? entry.exchangeRate ?? 1,
              debit: roundMoney(l.debit, 2),
              credit: roundMoney(l.credit, 2),
              description: l.description ?? '',
            })),
          },
        },
        include: { lines: true },
      });
      await tx.auditLog.create({
        data: {
          id: `aud-je-crt-${created.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'create',
          entityType: 'journalEntry',
          entityId: created.id,
          summary: `إنشاء مسودة قيد #${created.entryNo}`,
        },
      });
      shouldAutoPost = Boolean(settings?.autoPostOperations);
      return mapJournalRowToDomain(created);
    });

    if (shouldAutoPost && !savedJe.isPosted) {
      const nowIso = new Date().toISOString();
      await this.prisma.journalEntry.update({
        where: { id: savedJe.id },
        data: {
          lifecycleStatus: 'approved',
          reviewedBy: 'الترحيل التلقائي',
          reviewedAt: nowIso,
          approvedBy: 'الترحيل التلقائي',
          approvedAt: nowIso,
        },
      });
      return await this.postJournalEntry(ctx, savedJe.id, { bypassSodForAutoPost: true });
    }

    return savedJe;
  }

  async reviewJournalEntry(ctx: RepositoryContext, journalEntryId: string): Promise<JournalEntry> {
    return withDbTransaction(this.prisma, async (tx) => {
      const existing = await tx.journalEntry.findUnique({
        where: { id: journalEntryId },
        include: { lines: true },
      });
      if (!existing || existing.isDeleted) throw new AccountingInvariantError('القيد غير موجود.');
      assertTenantScope(ctx.companyId, existing.companyId, ctx.branchId, existing.branchId);
      if (existing.isPosted) throw new AccountingInvariantError('القيد مرحل بالفعل.');
      if (existing.lifecycleStatus !== 'draft') {
        throw new AccountingInvariantError('يمكن مراجعة القيود في حالة المسودة فقط.');
      }
      assertJournalBalanced(existing.lines);

      const updated = await tx.journalEntry.update({
        where: { id: existing.id },
        data: {
          lifecycleStatus: 'review',
          reviewedBy: ctx.actorName,
          reviewedAt: new Date().toISOString(),
          version: existing.version + 1,
        },
        include: { lines: true },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-je-revw-${updated.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'review',
          entityType: 'journalEntry',
          entityId: updated.id,
          summary: `مراجعة قيد يومية #${updated.entryNo}`,
        },
      });

      return mapJournalRowToDomain(updated);
    });
  }

  async approveJournalEntry(ctx: RepositoryContext, journalEntryId: string): Promise<JournalEntry> {
    return withDbTransaction(this.prisma, async (tx) => {
      const existing = await tx.journalEntry.findUnique({
        where: { id: journalEntryId },
        include: { lines: true },
      });
      if (!existing || existing.isDeleted) throw new AccountingInvariantError('القيد غير موجود.');
      assertTenantScope(ctx.companyId, existing.companyId, ctx.branchId, existing.branchId);
      if (existing.isPosted) throw new AccountingInvariantError('القيد مرحل بالفعل.');
      if (existing.lifecycleStatus !== 'review') {
        throw new AccountingInvariantError(
          'سير العمل الإلزامي: يجب مراجعة القيد قبل اعتماده (Draft -> Review -> Approved).'
        );
      }

      const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
      this.assertSod(ctx, 'اعتماد قيد يومية', existing.createdBy, settings?.enforceMakerChecker ?? false);

      const updated = await tx.journalEntry.update({
        where: { id: existing.id },
        data: {
          lifecycleStatus: 'approved',
          approvedBy: ctx.actorName,
          approvedAt: new Date().toISOString(),
          version: existing.version + 1,
        },
        include: { lines: true },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-je-app-${updated.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'approve',
          entityType: 'journalEntry',
          entityId: updated.id,
          summary: `اعتماد قيد يومية #${updated.entryNo}`,
        },
      });

      return mapJournalRowToDomain(updated);
    });
  }

  async postJournalEntry(
    ctx: RepositoryContext,
    journalEntryId: string,
    internalOpts?: { bypassSodForAutoPost?: boolean }
  ): Promise<JournalEntry> {
    return withDbTransaction(this.prisma, async (tx) => {
      const existing = await tx.journalEntry.findUnique({
        where: { id: journalEntryId },
        include: { lines: true },
      });
      if (!existing || existing.isDeleted) {
        throw new AccountingInvariantError('القيد غير موجود.');
      }
      assertTenantScope(ctx.companyId, existing.companyId, ctx.branchId, existing.branchId);
      if (existing.isPosted) {
        throw new AccountingInvariantError('القيد مرحل بالفعل.');
      }
      if (existing.lifecycleStatus !== 'approved') {
        throw new AccountingInvariantError(
          'سير العمل الإلزامي: لا يُسمح بترحيل القيد قبل المراجعة والاعتماد (Draft -> Review -> Approved -> Posted).'
        );
      }
      assertJournalBalanced(existing.lines);

      const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
      if (settings?.enforceClosedPeriod !== false) {
        await assertPeriodOpenInDb(
          tx,
          ctx.companyId,
          existing.date,
          this.hasPermission(ctx, 'override.closed_period')
        );
      }

      const enforceSod =
        (settings?.enforceMakerChecker ?? false) &&
        !(internalOpts?.bypassSodForAutoPost && settings?.autoPostOperations);
      this.assertSod(ctx, 'ترحيل قيد يومية', existing.createdBy, enforceSod);

      const updated = await tx.journalEntry.update({
        where: { id: journalEntryId },
        data: {
          isPosted: true,
          lifecycleStatus: 'posted',
          postedBy: ctx.actorUid,
          postedAt: new Date().toISOString(),
          version: existing.version + 1,
        },
        include: { lines: true },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-post-je-${updated.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'post',
          entityType: 'journalEntry',
          entityId: updated.id,
          summary: `ترحيل قيد يومية #${updated.entryNo}`,
        },
      });

      return mapJournalRowToDomain(updated);
    });
  }

  async reverseJournalEntry(
    ctx: RepositoryContext,
    journalEntryId: string,
    reason: string,
    reversalDate = new Date().toISOString().slice(0, 10)
  ): Promise<{ original: JournalEntry; reversal: JournalEntry }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const orig = await tx.journalEntry.findUnique({
        where: { id: journalEntryId },
        include: { lines: true },
      });
      if (!orig) throw new AccountingInvariantError('القيد الأصلي غير موجود.');
      const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
      return this.reverseJournalInTx(
        tx,
        ctx,
        orig,
        reason,
        reversalDate,
        settings?.enforceClosedPeriod !== false
      );
    });
  }

  async softDeleteJournalEntry(
    ctx: RepositoryContext,
    journalEntryId: string
  ): Promise<{ recycleItem: RecycleBinItem }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const je = await tx.journalEntry.findUnique({
        where: { id: journalEntryId },
        include: { lines: true },
      });
      if (!je || je.isDeleted) throw new AccountingInvariantError('القيد غير موجود.');
      assertTenantScope(ctx.companyId, je.companyId);
      if (je.isPosted) {
        throw new AccountingInvariantError('القيود المرحّلة لا تُحذف — استخدم خيار القيد العكسي.');
      }

      const updated = await tx.journalEntry.update({
        where: { id: je.id },
        data: { isDeleted: true },
        include: { lines: true },
      });
      const rb = await tx.recycleBinItem.create({
        data: {
          id: `rb-je-${je.id}-${Date.now()}`,
          companyId: ctx.companyId,
          entityType: 'journalEntry',
          entityId: je.id,
          displayName: `قيد مسودة #${je.entryNo}`,
          deletedAt: new Date().toISOString(),
          deletedBy: ctx.actorName,
          snapshot: mapJournalRowToDomain(updated) as unknown as Prisma.InputJsonValue,
        },
      });
      await tx.auditLog.create({
        data: {
          id: `aud-je-del-${je.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'soft_delete',
          entityType: 'journalEntry',
          entityId: je.id,
          summary: `نقل القيد غير المرحّل #${je.entryNo} لسلة المحذوفات`,
        },
      });
      return { recycleItem: mapRecycleBinRow(rb) };
    });
  }

  // ============================================================================
  // PARTIES & MASTER DATA
  // ============================================================================

  async upsertSupplier(
    ctx: RepositoryContext,
    supplier: FarmerSupplier
  ): Promise<{ supplier: FarmerSupplier; linkedCustomer?: CreditCustomer }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const existing = await tx.farmerSupplier.findUnique({ where: { id: supplier.id } });
      if (existing) assertTenantScope(ctx.companyId, existing.companyId);

      const normalizedPhone =
        supplier.enableSms || supplier.enableWhatsApp
          ? normalizeInternationalPhone(supplier.phone)
          : (supplier.phone ?? '').trim();

      const savedSupRow = await tx.farmerSupplier.upsert({
        where: { id: supplier.id },
        update: {
          code: supplier.code,
          externalRef: supplier.externalRef ?? '',
          name: supplier.name,
          phone: normalizedPhone,
          region: supplier.region ?? '',
          groupId: supplier.groupId ?? null,
          openingBalance: supplier.openingBalance ?? 0,
          isCustomer: Boolean(supplier.isCustomer),
          subjectToFees: Boolean(supplier.subjectToFees),
          feeAmount: supplier.feeAmount ?? null,
          commissionRate: supplier.commissionRate ?? null,
          enableSms: Boolean(supplier.enableSms),
          enableWhatsApp: Boolean(supplier.enableWhatsApp),
        },
        create: {
          id: supplier.id,
          companyId: ctx.companyId,
          branchId: supplier.branchId ?? ctx.branchId ?? null,
          code: supplier.code,
          externalRef: supplier.externalRef ?? '',
          name: supplier.name,
          phone: normalizedPhone,
          region: supplier.region ?? '',
          groupId: supplier.groupId ?? null,
          openingBalance: supplier.openingBalance ?? 0,
          isCustomer: Boolean(supplier.isCustomer),
          subjectToFees: Boolean(supplier.subjectToFees),
          feeAmount: supplier.feeAmount ?? null,
          commissionRate: supplier.commissionRate ?? null,
          enableSms: Boolean(supplier.enableSms),
          enableWhatsApp: Boolean(supplier.enableWhatsApp),
        },
      });

      const linkedCustomerId = `cus-sup-${savedSupRow.id}`;
      const existingLinkedCus = await tx.creditCustomer.findFirst({
        where: {
          companyId: ctx.companyId,
          OR: [{ linkedSupplierId: savedSupRow.id }, { id: linkedCustomerId }],
        },
      });

      let linkedCustomer: CreditCustomer | undefined;
      if (savedSupRow.isCustomer) {
        const cusRow = await tx.creditCustomer.upsert({
          where: { id: existingLinkedCus?.id ?? linkedCustomerId },
          update: {
            code: savedSupRow.code,
            name: savedSupRow.name,
            phone: savedSupRow.phone,
            subjectToFees: savedSupRow.subjectToFees,
            feeAmount: savedSupRow.feeAmount,
            enableSms: savedSupRow.enableSms,
            enableWhatsApp: savedSupRow.enableWhatsApp,
            linkedSupplierId: savedSupRow.id,
            isDeleted: false,
          },
          create: {
            id: linkedCustomerId,
            companyId: ctx.companyId,
            branchId: savedSupRow.branchId,
            code: savedSupRow.code,
            name: savedSupRow.name,
            phone: savedSupRow.phone,
            creditLimit: 0,
            openingBalance: 0,
            subjectToFees: savedSupRow.subjectToFees,
            feeAmount: savedSupRow.feeAmount,
            enableSms: savedSupRow.enableSms,
            enableWhatsApp: savedSupRow.enableWhatsApp,
            linkedSupplierId: savedSupRow.id,
            isDeleted: false,
          },
        });
        linkedCustomer = mapCustomerRow(cusRow);
      } else if (existingLinkedCus && !existingLinkedCus.isDeleted) {
        const cusRow = await tx.creditCustomer.update({
          where: { id: existingLinkedCus.id },
          data: { isDeleted: true },
        });
        linkedCustomer = mapCustomerRow(cusRow);
      }

      await tx.auditLog.create({
        data: {
          id: `aud-sup-${savedSupRow.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: existing ? 'update' : 'create',
          entityType: 'supplier',
          entityId: savedSupRow.id,
          summary: `${existing ? 'تعديل' : 'إضافة'} مورد / مزارع: ${savedSupRow.name}${savedSupRow.isCustomer ? ' (مفعّل كعميل آجل أيضاً)' : ''}`,
        },
      });

      return { supplier: mapSupplierRow(savedSupRow), linkedCustomer };
    });
  }

  async bulkUpsertSuppliers(
    ctx: RepositoryContext,
    suppliers: FarmerSupplier[]
  ): Promise<{ count: number; suppliers: FarmerSupplier[] }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const saved: FarmerSupplier[] = [];
      for (const sup of suppliers) {
        const existing = await tx.farmerSupplier.findUnique({ where: { id: sup.id } });
        if (existing) assertTenantScope(ctx.companyId, existing.companyId);
        const normalizedPhone =
          sup.enableSms || sup.enableWhatsApp ? normalizeInternationalPhone(sup.phone) : (sup.phone ?? '').trim();
        const row = await tx.farmerSupplier.upsert({
          where: { id: sup.id },
          update: {
            code: sup.code,
            externalRef: sup.externalRef ?? '',
            name: sup.name,
            phone: normalizedPhone,
            region: sup.region ?? '',
            groupId: sup.groupId ?? null,
            openingBalance: sup.openingBalance ?? 0,
            isCustomer: Boolean(sup.isCustomer),
            subjectToFees: Boolean(sup.subjectToFees),
            feeAmount: sup.feeAmount ?? null,
            commissionRate: sup.commissionRate ?? null,
            enableSms: Boolean(sup.enableSms),
            enableWhatsApp: Boolean(sup.enableWhatsApp),
            isDeleted: false,
          },
          create: {
            id: sup.id,
            companyId: ctx.companyId,
            branchId: sup.branchId ?? ctx.branchId ?? null,
            code: sup.code,
            externalRef: sup.externalRef ?? '',
            name: sup.name,
            phone: normalizedPhone,
            region: sup.region ?? '',
            groupId: sup.groupId ?? null,
            openingBalance: sup.openingBalance ?? 0,
            isCustomer: Boolean(sup.isCustomer),
            subjectToFees: Boolean(sup.subjectToFees),
            feeAmount: sup.feeAmount ?? null,
            commissionRate: sup.commissionRate ?? null,
            enableSms: Boolean(sup.enableSms),
            enableWhatsApp: Boolean(sup.enableWhatsApp),
          },
        });
        saved.push(mapSupplierRow(row));
      }
      await tx.auditLog.create({
        data: {
          id: `aud-sup-bulk-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'bulk_import',
          entityType: 'supplier',
          entityId: ctx.companyId,
          summary: `استيراد مجمع من Excel لعدد (${saved.length}) مورد / مزارع`,
        },
      });
      return { count: saved.length, suppliers: saved };
    });
  }

  async softDeleteSupplier(ctx: RepositoryContext, supplierId: string): Promise<{ recycleItem: RecycleBinItem }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const sup = await tx.farmerSupplier.findUnique({ where: { id: supplierId } });
      if (!sup || sup.isDeleted) throw new AccountingInvariantError('المورد غير موجود.');
      assertTenantScope(ctx.companyId, sup.companyId);
      const updated = await tx.farmerSupplier.update({
        where: { id: sup.id },
        data: { isDeleted: true },
      });
      const rb = await tx.recycleBinItem.create({
        data: {
          id: `rb-sup-${sup.id}-${Date.now()}`,
          companyId: ctx.companyId,
          entityType: 'supplier',
          entityId: sup.id,
          displayName: `المزارع: ${sup.name}`,
          deletedAt: new Date().toISOString(),
          deletedBy: ctx.actorName,
          snapshot: mapSupplierRow(updated) as unknown as Prisma.InputJsonValue,
        },
      });
      return { recycleItem: mapRecycleBinRow(rb) };
    });
  }

  async upsertCustomer(
    ctx: RepositoryContext,
    customer: CreditCustomer
  ): Promise<{ customer: CreditCustomer; updatedSupplier?: FarmerSupplier }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const existing = await tx.creditCustomer.findUnique({ where: { id: customer.id } });
      if (existing) assertTenantScope(ctx.companyId, existing.companyId);

      const normalizedPhone =
        customer.enableSms || customer.enableWhatsApp
          ? normalizeInternationalPhone(customer.phone)
          : (customer.phone ?? '').trim();

      const savedCus = await tx.creditCustomer.upsert({
        where: { id: customer.id },
        update: {
          code: customer.code,
          name: customer.name,
          phone: normalizedPhone,
          groupId: customer.groupId ?? null,
          creditLimit: customer.creditLimit ?? 0,
          openingBalance: customer.openingBalance ?? 0,
          subjectToFees: Boolean(customer.subjectToFees),
          feeAmount: customer.feeAmount ?? null,
          enableSms: Boolean(customer.enableSms),
          enableWhatsApp: Boolean(customer.enableWhatsApp),
        },
        create: {
          id: customer.id,
          companyId: ctx.companyId,
          branchId: customer.branchId ?? ctx.branchId ?? null,
          code: customer.code,
          name: customer.name,
          phone: normalizedPhone,
          groupId: customer.groupId ?? null,
          creditLimit: customer.creditLimit ?? 0,
          openingBalance: customer.openingBalance ?? 0,
          subjectToFees: Boolean(customer.subjectToFees),
          feeAmount: customer.feeAmount ?? null,
          enableSms: Boolean(customer.enableSms),
          enableWhatsApp: Boolean(customer.enableWhatsApp),
          linkedSupplierId: customer.linkedSupplierId ?? null,
        },
      });

      let updatedSupplier: FarmerSupplier | undefined;
      if (savedCus.linkedSupplierId) {
        const supRow = await tx.farmerSupplier.findUnique({ where: { id: savedCus.linkedSupplierId } });
        if (supRow && supRow.companyId === ctx.companyId) {
          const upd = await tx.farmerSupplier.update({
            where: { id: supRow.id },
            data: {
              subjectToFees: savedCus.subjectToFees,
              feeAmount: savedCus.feeAmount,
              enableSms: savedCus.enableSms,
              enableWhatsApp: savedCus.enableWhatsApp,
            },
          });
          updatedSupplier = mapSupplierRow(upd);
        }
      }

      await tx.auditLog.create({
        data: {
          id: `aud-cus-${savedCus.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: existing ? 'update' : 'create',
          entityType: 'customer',
          entityId: savedCus.id,
          summary: `${existing ? 'تعديل' : 'إضافة'} عميل آجل: ${savedCus.name}`,
        },
      });

      return { customer: mapCustomerRow(savedCus), updatedSupplier };
    });
  }

  async bulkUpsertCustomers(
    ctx: RepositoryContext,
    customers: CreditCustomer[]
  ): Promise<{ count: number; customers: CreditCustomer[] }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const saved: CreditCustomer[] = [];
      for (const cus of customers) {
        const existing = await tx.creditCustomer.findUnique({ where: { id: cus.id } });
        if (existing) assertTenantScope(ctx.companyId, existing.companyId);
        const normalizedPhone =
          cus.enableSms || cus.enableWhatsApp ? normalizeInternationalPhone(cus.phone) : (cus.phone ?? '').trim();
        const row = await tx.creditCustomer.upsert({
          where: { id: cus.id },
          update: {
            code: cus.code,
            name: cus.name,
            phone: normalizedPhone,
            groupId: cus.groupId ?? null,
            creditLimit: cus.creditLimit ?? 0,
            openingBalance: cus.openingBalance ?? 0,
            subjectToFees: Boolean(cus.subjectToFees),
            feeAmount: cus.feeAmount ?? null,
            enableSms: Boolean(cus.enableSms),
            enableWhatsApp: Boolean(cus.enableWhatsApp),
            isDeleted: false,
          },
          create: {
            id: cus.id,
            companyId: ctx.companyId,
            branchId: cus.branchId ?? ctx.branchId ?? null,
            code: cus.code,
            name: cus.name,
            phone: normalizedPhone,
            groupId: cus.groupId ?? null,
            creditLimit: cus.creditLimit ?? 0,
            openingBalance: cus.openingBalance ?? 0,
            subjectToFees: Boolean(cus.subjectToFees),
            feeAmount: cus.feeAmount ?? null,
            enableSms: Boolean(cus.enableSms),
            enableWhatsApp: Boolean(cus.enableWhatsApp),
            linkedSupplierId: cus.linkedSupplierId ?? null,
          },
        });
        saved.push(mapCustomerRow(row));
      }
      await tx.auditLog.create({
        data: {
          id: `aud-cus-bulk-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'bulk_import',
          entityType: 'customer',
          entityId: ctx.companyId,
          summary: `استيراد مجمع من Excel لعدد (${saved.length}) عميل آجل`,
        },
      });
      return { count: saved.length, customers: saved };
    });
  }

  async softDeleteCustomer(ctx: RepositoryContext, customerId: string): Promise<{ recycleItem: RecycleBinItem }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const cus = await tx.creditCustomer.findUnique({ where: { id: customerId } });
      if (!cus || cus.isDeleted) throw new AccountingInvariantError('العميل غير موجود.');
      assertTenantScope(ctx.companyId, cus.companyId);
      const updated = await tx.creditCustomer.update({
        where: { id: cus.id },
        data: { isDeleted: true },
      });
      const rb = await tx.recycleBinItem.create({
        data: {
          id: `rb-cus-${cus.id}-${Date.now()}`,
          companyId: ctx.companyId,
          entityType: 'customer',
          entityId: cus.id,
          displayName: `العميل: ${cus.name}`,
          deletedAt: new Date().toISOString(),
          deletedBy: ctx.actorName,
          snapshot: mapCustomerRow(updated) as unknown as Prisma.InputJsonValue,
        },
      });
      return { recycleItem: mapRecycleBinRow(rb) };
    });
  }

  async upsertBroker(ctx: RepositoryContext, broker: BrokerEmployee): Promise<BrokerEmployee> {
    return withDbTransaction(this.prisma, async (tx) => {
      const existing = await tx.brokerEmployee.findUnique({ where: { id: broker.id } });
      if (existing) assertTenantScope(ctx.companyId, existing.companyId);

      const normalizedPhone =
        broker.enableSms || broker.enableWhatsApp
          ? normalizeInternationalPhone(broker.phone)
          : (broker.phone ?? '').trim();

      const saved = await tx.brokerEmployee.upsert({
        where: { id: broker.id },
        update: {
          code: broker.code,
          name: broker.name,
          role: broker.role,
          phone: normalizedPhone,
          commissionShare: broker.commissionShare ?? 0,
          openingBalance: broker.openingBalance ?? 0,
          enableSms: Boolean(broker.enableSms),
          enableWhatsApp: Boolean(broker.enableWhatsApp),
        },
        create: {
          id: broker.id,
          companyId: ctx.companyId,
          code: broker.code,
          name: broker.name,
          role: broker.role,
          phone: normalizedPhone,
          commissionShare: broker.commissionShare ?? 0,
          openingBalance: broker.openingBalance ?? 0,
          enableSms: Boolean(broker.enableSms),
          enableWhatsApp: Boolean(broker.enableWhatsApp),
        },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-brk-${saved.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: existing ? 'update' : 'create',
          entityType: 'broker',
          entityId: saved.id,
          summary: `${existing ? 'تعديل' : 'إضافة'} دلال / موظف: ${saved.name}`,
        },
      });

      return mapBrokerRow(saved);
    });
  }

  async bulkUpsertBrokers(
    ctx: RepositoryContext,
    brokers: BrokerEmployee[]
  ): Promise<{ count: number; brokers: BrokerEmployee[] }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const saved: BrokerEmployee[] = [];
      for (const brk of brokers) {
        const existing = await tx.brokerEmployee.findUnique({ where: { id: brk.id } });
        if (existing) assertTenantScope(ctx.companyId, existing.companyId);
        const normalizedPhone =
          brk.enableSms || brk.enableWhatsApp ? normalizeInternationalPhone(brk.phone) : (brk.phone ?? '').trim();
        const row = await tx.brokerEmployee.upsert({
          where: { id: brk.id },
          update: {
            code: brk.code,
            name: brk.name,
            role: brk.role,
            phone: normalizedPhone,
            commissionShare: brk.commissionShare ?? 0,
            openingBalance: brk.openingBalance ?? 0,
            enableSms: Boolean(brk.enableSms),
            enableWhatsApp: Boolean(brk.enableWhatsApp),
            isDeleted: false,
          },
          create: {
            id: brk.id,
            companyId: ctx.companyId,
            code: brk.code,
            name: brk.name,
            role: brk.role,
            phone: normalizedPhone,
            commissionShare: brk.commissionShare ?? 0,
            openingBalance: brk.openingBalance ?? 0,
            enableSms: Boolean(brk.enableSms),
            enableWhatsApp: Boolean(brk.enableWhatsApp),
          },
        });
        saved.push(mapBrokerRow(row));
      }
      await tx.auditLog.create({
        data: {
          id: `aud-brk-bulk-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'bulk_import',
          entityType: 'broker',
          entityId: ctx.companyId,
          summary: `استيراد مجمع من Excel لعدد (${saved.length}) موظف / دلال`,
        },
      });
      return { count: saved.length, brokers: saved };
    });
  }

  async softDeleteBroker(ctx: RepositoryContext, brokerId: string): Promise<{ recycleItem: RecycleBinItem }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const brk = await tx.brokerEmployee.findUnique({ where: { id: brokerId } });
      if (!brk || brk.isDeleted) throw new AccountingInvariantError('الدلال غير موجود.');
      assertTenantScope(ctx.companyId, brk.companyId);
      const updated = await tx.brokerEmployee.update({
        where: { id: brk.id },
        data: { isDeleted: true },
      });
      const rb = await tx.recycleBinItem.create({
        data: {
          id: `rb-brk-${brk.id}-${Date.now()}`,
          companyId: ctx.companyId,
          entityType: 'broker',
          entityId: brk.id,
          displayName: `الدلال: ${brk.name}`,
          deletedAt: new Date().toISOString(),
          deletedBy: ctx.actorName,
          snapshot: mapBrokerRow(updated) as unknown as Prisma.InputJsonValue,
        },
      });
      return { recycleItem: mapRecycleBinRow(rb) };
    });
  }

  async upsertItem(ctx: RepositoryContext, item: ProduceItem): Promise<ProduceItem> {
    const existing = await this.prisma.produceItem.findUnique({ where: { id: item.id } });
    if (existing) assertTenantScope(ctx.companyId, existing.companyId);
    const saved = await this.prisma.produceItem.upsert({
      where: { id: item.id },
      update: {
        code: item.code,
        name: item.name,
        nameEn: item.nameEn ?? '',
        description: item.description ?? '',
        barcode: item.barcode ?? '',
        category: item.category ?? 'خضروات',
        defaultUnit: item.defaultUnit ?? 'سلة',
        defaultPrice: item.defaultPrice ?? 0,
        minStockQty: item.minStockQty ?? 0,
        reorderPoint: item.reorderPoint ?? 0,
        maxStockQty: item.maxStockQty ?? 0,
        valuationPolicy: item.valuationPolicy ?? 'FIFO',
        trackBatches: Boolean(item.trackBatches),
        trackExpiry: Boolean(item.trackExpiry),
        sellByWeight: Boolean(item.sellByWeight),
        allowFractional: item.allowFractional !== false,
        subjectToFees: Boolean(item.subjectToFees),
        notes: item.notes ?? '',
        isActive: item.isActive ?? true,
      },
      create: {
        id: item.id,
        companyId: ctx.companyId,
        code: item.code,
        name: item.name,
        nameEn: item.nameEn ?? '',
        description: item.description ?? '',
        barcode: item.barcode ?? '',
        category: item.category ?? 'خضروات',
        defaultUnit: item.defaultUnit ?? 'سلة',
        defaultPrice: item.defaultPrice ?? 0,
        minStockQty: item.minStockQty ?? 0,
        reorderPoint: item.reorderPoint ?? 0,
        maxStockQty: item.maxStockQty ?? 0,
        valuationPolicy: item.valuationPolicy ?? 'FIFO',
        trackBatches: Boolean(item.trackBatches),
        trackExpiry: Boolean(item.trackExpiry),
        sellByWeight: Boolean(item.sellByWeight),
        allowFractional: item.allowFractional !== false,
        subjectToFees: Boolean(item.subjectToFees),
        notes: item.notes ?? '',
        isActive: item.isActive ?? true,
      },
      include: { unitConversions: true },
    });
    return mapItemRow(saved);
  }

  async bulkUpsertItems(
    ctx: RepositoryContext,
    items: ProduceItem[]
  ): Promise<{ count: number; items: ProduceItem[] }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const saved: ProduceItem[] = [];
      for (const item of items) {
        const existing = await tx.produceItem.findUnique({ where: { id: item.id } });
        if (existing) assertTenantScope(ctx.companyId, existing.companyId);
        const row = await tx.produceItem.upsert({
          where: { id: item.id },
          update: {
            code: item.code,
            name: item.name,
            category: item.category ?? 'خضروات',
            defaultUnit: item.defaultUnit ?? 'سلة',
            defaultPrice: item.defaultPrice ?? 0,
            subjectToFees: Boolean(item.subjectToFees),
            notes: item.notes ?? '',
            isActive: item.isActive ?? true,
            isDeleted: false,
          },
          create: {
            id: item.id,
            companyId: ctx.companyId,
            code: item.code,
            name: item.name,
            category: item.category ?? 'خضروات',
            defaultUnit: item.defaultUnit ?? 'سلة',
            defaultPrice: item.defaultPrice ?? 0,
            subjectToFees: Boolean(item.subjectToFees),
            notes: item.notes ?? '',
            isActive: item.isActive ?? true,
          },
        });
        saved.push(mapItemRow(row));
      }
      await tx.auditLog.create({
        data: {
          id: `aud-itm-bulk-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'bulk_import',
          entityType: 'item',
          entityId: ctx.companyId,
          summary: `استيراد مجمع من Excel لعدد (${saved.length}) صنف زراعي`,
        },
      });
      return { count: saved.length, items: saved };
    });
  }

  async softDeleteItem(ctx: RepositoryContext, itemId: string): Promise<void> {
    const existing = await this.prisma.produceItem.findUnique({ where: { id: itemId } });
    if (!existing) return;
    assertTenantScope(ctx.companyId, existing.companyId);
    await this.prisma.produceItem.update({ where: { id: itemId }, data: { isDeleted: true } });
  }

  async upsertUnit(ctx: RepositoryContext, unit: MeasureUnit): Promise<MeasureUnit> {
    const existing = await this.prisma.measureUnit.findUnique({ where: { id: unit.id } });
    if (existing) assertTenantScope(ctx.companyId, existing.companyId);
    const saved = await this.prisma.measureUnit.upsert({
      where: { id: unit.id },
      update: {
        code: unit.code,
        name: unit.name,
        symbol: unit.symbol ?? '',
        approxWeightKg: unit.approxWeightKg ?? 1,
        notes: unit.notes ?? '',
      },
      create: {
        id: unit.id,
        companyId: ctx.companyId,
        code: unit.code,
        name: unit.name,
        symbol: unit.symbol ?? '',
        approxWeightKg: unit.approxWeightKg ?? 1,
        notes: unit.notes ?? '',
      },
    });
    return mapUnitRow(saved);
  }

  async softDeleteUnit(ctx: RepositoryContext, unitId: string): Promise<void> {
    const existing = await this.prisma.measureUnit.findUnique({ where: { id: unitId } });
    if (!existing) return;
    assertTenantScope(ctx.companyId, existing.companyId);
    await this.prisma.measureUnit.update({ where: { id: unitId }, data: { isDeleted: true } });
  }

  async upsertCurrency(
    ctx: RepositoryContext,
    currency: Currency
  ): Promise<{ currencies: Currency[]; rateChanged?: boolean }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const prev = await tx.currency.findUnique({ where: { id: currency.id } });
      if (prev) assertTenantScope(ctx.companyId, prev.companyId);

      const rateChanged = prev && toNumeric(prev.exchangeRate) !== currency.exchangeRate;
      if (rateChanged && prev) {
        await tx.exchangeRateHistory.create({
          data: {
            id: `fxh-${Date.now()}`,
            companyId: ctx.companyId,
            currencyId: currency.id,
            currencyCode: currency.code,
            previousRate: prev.exchangeRate,
            newRate: currency.exchangeRate,
            changedAt: new Date().toISOString(),
            changedBy: ctx.actorName,
            reason: 'تعديل سعر الصرف من دليل العملات',
          },
        });
      }

      if (currency.isDefault) {
        await tx.currency.updateMany({
          where: { companyId: ctx.companyId, NOT: { id: currency.id } },
          data: { isDefault: false },
        });
      }

      await tx.currency.upsert({
        where: { id: currency.id },
        update: {
          code: currency.code,
          name: currency.name,
          symbol: currency.symbol,
          fractionName: currency.fractionName ?? '',
          exchangeRate: currency.exchangeRate,
          isDefault: currency.isDefault,
          isActive: currency.isActive,
        },
        create: {
          id: currency.id,
          companyId: ctx.companyId,
          code: currency.code,
          name: currency.name,
          symbol: currency.symbol,
          fractionName: currency.fractionName ?? '',
          exchangeRate: currency.exchangeRate,
          isDefault: currency.isDefault,
          isActive: currency.isActive,
        },
      });

      const all = await tx.currency.findMany({ where: { companyId: ctx.companyId }, orderBy: { id: 'asc' } });
      return { currencies: all.map(mapCurrencyRow), rateChanged: Boolean(rateChanged) };
    });
  }

  async deleteCurrency(ctx: RepositoryContext, currencyId: string): Promise<void> {
    const cur = await this.prisma.currency.findUnique({ where: { id: currencyId } });
    if (!cur) return;
    assertTenantScope(ctx.companyId, cur.companyId);
    if (cur.isDefault) throw new AccountingInvariantError('لا يمكن حذف العملة الافتراضية للنظام.');
    await this.prisma.currency.delete({ where: { id: currencyId } });
  }

  async setDefaultCurrency(ctx: RepositoryContext, currencyId: string): Promise<{ currencies: Currency[] }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const target = await tx.currency.findUnique({ where: { id: currencyId } });
      if (!target) throw new AccountingInvariantError('العملة غير موجودة.');
      assertTenantScope(ctx.companyId, target.companyId);

      const factor = dec(target.exchangeRate || 1, 1);
      const safeFactor = factor.isZero() ? new Decimal(1) : factor;
      const all = await tx.currency.findMany({ where: { companyId: ctx.companyId } });

      for (const c of all) {
        const nextRate =
          c.id === currencyId
            ? 1
            : roundMoney(dec(c.exchangeRate).dividedBy(safeFactor), 4);
        await tx.currency.update({
          where: { id: c.id },
          data: {
            isDefault: c.id === currencyId,
            exchangeRate: nextRate,
          },
        });
      }

      const updated = await tx.currency.findMany({ where: { companyId: ctx.companyId }, orderBy: { id: 'asc' } });
      return { currencies: updated.map(mapCurrencyRow) };
    });
  }

  async upsertAccountGroup(ctx: RepositoryContext, group: AccountGroup): Promise<AccountGroup> {
    const existing = await this.prisma.accountGroup.findUnique({ where: { id: group.id } });
    if (existing) assertTenantScope(ctx.companyId, existing.companyId);
    const saved = await this.prisma.accountGroup.upsert({
      where: { id: group.id },
      update: {
        code: group.code,
        name: group.name,
        category: group.category,
        nature: group.nature,
        parentChartAccountId: group.parentChartAccountId ?? null,
        notes: group.notes ?? '',
        isActive: group.isActive,
      },
      create: {
        id: group.id,
        companyId: ctx.companyId,
        code: group.code,
        name: group.name,
        category: group.category,
        nature: group.nature,
        parentChartAccountId: group.parentChartAccountId ?? null,
        notes: group.notes ?? '',
        isActive: group.isActive,
      },
    });
    return mapAccountGroupRow(saved);
  }

  async deleteAccountGroup(ctx: RepositoryContext, groupId: string): Promise<void> {
    const existing = await this.prisma.accountGroup.findUnique({ where: { id: groupId } });
    if (!existing) return;
    assertTenantScope(ctx.companyId, existing.companyId);
    await this.prisma.accountGroup.update({ where: { id: groupId }, data: { isDeleted: true } });
  }

  async upsertCustomerGroup(ctx: RepositoryContext, group: CustomerGroup): Promise<CustomerGroup> {
    const existing = await this.prisma.customerGroup.findUnique({ where: { id: group.id } });
    if (existing) assertTenantScope(ctx.companyId, existing.companyId);
    const saved = await this.prisma.customerGroup.upsert({
      where: { id: group.id },
      update: {
        code: group.code,
        name: group.name,
        defaultCreditLimit: group.defaultCreditLimit ?? 0,
        defaultDiscountRate: group.defaultDiscountRate ?? 0,
        notes: group.notes ?? '',
        isActive: group.isActive,
      },
      create: {
        id: group.id,
        companyId: ctx.companyId,
        code: group.code,
        name: group.name,
        defaultCreditLimit: group.defaultCreditLimit ?? 0,
        defaultDiscountRate: group.defaultDiscountRate ?? 0,
        notes: group.notes ?? '',
        isActive: group.isActive,
      },
    });
    return mapCustomerGroupRow(saved);
  }

  async deleteCustomerGroup(ctx: RepositoryContext, groupId: string): Promise<void> {
    const existing = await this.prisma.customerGroup.findUnique({ where: { id: groupId } });
    if (!existing) return;
    assertTenantScope(ctx.companyId, existing.companyId);
    await this.prisma.customerGroup.update({ where: { id: groupId }, data: { isDeleted: true } });
  }

  async upsertSupplierGroup(ctx: RepositoryContext, group: SupplierGroup): Promise<SupplierGroup> {
    const existing = await this.prisma.supplierGroup.findUnique({ where: { id: group.id } });
    if (existing) assertTenantScope(ctx.companyId, existing.companyId);
    const saved = await this.prisma.supplierGroup.upsert({
      where: { id: group.id },
      update: {
        code: group.code,
        name: group.name,
        defaultCommissionRate: group.defaultCommissionRate ?? 5,
        regionHint: group.regionHint ?? '',
        notes: group.notes ?? '',
        isActive: group.isActive,
      },
      create: {
        id: group.id,
        companyId: ctx.companyId,
        code: group.code,
        name: group.name,
        defaultCommissionRate: group.defaultCommissionRate ?? 5,
        regionHint: group.regionHint ?? '',
        notes: group.notes ?? '',
        isActive: group.isActive,
      },
    });
    return mapSupplierGroupRow(saved);
  }

  async deleteSupplierGroup(ctx: RepositoryContext, groupId: string): Promise<void> {
    const existing = await this.prisma.supplierGroup.findUnique({ where: { id: groupId } });
    if (!existing) return;
    assertTenantScope(ctx.companyId, existing.companyId);
    await this.prisma.supplierGroup.update({ where: { id: groupId }, data: { isDeleted: true } });
  }

  async upsertChartAccount(ctx: RepositoryContext, account: ChartAccount): Promise<ChartAccount> {
    const existing = await this.prisma.chartAccount.findUnique({ where: { id: account.id } });
    if (existing) assertTenantScope(ctx.companyId, existing.companyId);
    const saved = await this.prisma.chartAccount.upsert({
      where: { id: account.id },
      update: {
        code: account.code,
        name: account.name,
        parentId: account.parentId ?? null,
        groupId: account.groupId ?? null,
        category: account.category,
        nature: account.nature,
        isGroup: Boolean(account.isGroup),
        openingBalance: account.openingBalance ?? 0,
        linkedEntity: account.linkedEntity ?? null,
      },
      create: {
        id: account.id,
        companyId: ctx.companyId,
        code: account.code,
        name: account.name,
        parentId: account.parentId ?? null,
        groupId: account.groupId ?? null,
        category: account.category,
        nature: account.nature,
        isGroup: Boolean(account.isGroup),
        isSystem: Boolean(account.isSystem),
        openingBalance: account.openingBalance ?? 0,
        linkedEntity: account.linkedEntity ?? null,
      },
    });
    return mapChartAccountRow(saved);
  }

  async deleteChartAccount(ctx: RepositoryContext, accountId: string): Promise<void> {
    const existing = await this.prisma.chartAccount.findUnique({ where: { id: accountId } });
    if (!existing) return;
    assertTenantScope(ctx.companyId, existing.companyId);
    if (existing.isSystem) throw new AccountingInvariantError('لا يمكن حذف حساب نظامي أساسي.');
    const usedInLines = await this.prisma.journalEntryLine.count({ where: { accountId } });
    if (usedInLines > 0) {
      throw new AccountingInvariantError('الحساب مستخدم في قيود محاسبية ولا يمكن حذفه.');
    }
    await this.prisma.chartAccount.delete({ where: { id: accountId } });
  }

  // ============================================================================
  // ORGANIZATION, GOVERNANCE, SETTINGS, USERS & RECYCLE BIN
  // ============================================================================

  async addBranch(
    ctx: RepositoryContext,
    input: { name: string; city: string; phone: string }
  ): Promise<Branch> {
    const count = await this.prisma.branch.count({ where: { companyId: ctx.companyId } });
    const created = await this.prisma.branch.create({
      data: {
        id: `br-${Date.now()}`,
        companyId: ctx.companyId,
        code: `BR-0${count + 1}`,
        name: input.name,
        city: input.city ?? '',
        phone: input.phone ?? '',
        isActive: true,
      },
    });
    return mapBranchRow(created);
  }

  async addCenter(
    ctx: RepositoryContext,
    input: { name: string; branchId: string; commissionRateDefault: number }
  ): Promise<MarketingCenter> {
    const br = await this.prisma.branch.findUnique({ where: { id: input.branchId } });
    if (!br) throw new AccountingInvariantError('الفرع المحدد غير موجود.');
    assertTenantScope(ctx.companyId, br.companyId);
    const count = await this.prisma.marketingCenter.count({ where: { companyId: ctx.companyId } });
    const created = await this.prisma.marketingCenter.create({
      data: {
        id: `ctr-${Date.now()}`,
        companyId: ctx.companyId,
        branchId: br.id,
        code: `MC-0${count + 1}`,
        name: input.name,
        commissionRateDefault: input.commissionRateDefault ?? 5,
        isActive: true,
      },
    });
    return mapCenterRow(created);
  }

  async togglePeriodStatus(ctx: RepositoryContext, periodId: string): Promise<AccountingPeriod> {
    const p = await this.prisma.accountingPeriod.findUnique({ where: { id: periodId } });
    if (!p) throw new AccountingInvariantError('الفترة المحاسبية غير موجودة.');
    assertTenantScope(ctx.companyId, p.companyId);
    const nextStatus = p.status === 'open' ? 'locked' : p.status === 'locked' ? 'closed' : 'open';
    const updated = await this.prisma.accountingPeriod.update({
      where: { id: periodId },
      data: { status: nextStatus },
    });
    await this.prisma.auditLog.create({
      data: {
        id: `aud-per-${periodId}-${Date.now()}`,
        companyId: ctx.companyId,
        actorUid: ctx.actorUid,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'update',
        entityType: 'period',
        entityId: periodId,
        summary: `تغيير حالة الفترة المحاسبية ${p.name} إلى ${nextStatus}`,
      },
    });
    return mapPeriodRow(updated);
  }

  async updateCompanyOperatingMode(
    ctx: RepositoryContext,
    mode: Company['operatingMode']
  ): Promise<{ company: Company; settings: SystemSettings }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const comp = await tx.company.update({
        where: { id: ctx.companyId },
        data: { operatingMode: mode },
      });
      const setting = await tx.systemSetting.update({
        where: { companyId: ctx.companyId },
        data: { operatingMode: mode },
      });
      return { company: mapCompanyRow(comp), settings: mapSystemSettingRow(setting) };
    });
  }

  async updateSettings(ctx: RepositoryContext, settings: SystemSettings): Promise<SystemSettings> {
    const normalizedExpenses = settings.invoiceExpenseConfigs
      ? (normalizeExpenseConfigs(settings.invoiceExpenseConfigs) as unknown as Prisma.InputJsonValue)
      : undefined;

    const saved = await this.prisma.systemSetting.upsert({
      where: { companyId: ctx.companyId },
      update: {
        agencyName: settings.agencyName,
        agencySubtitle: settings.agencySubtitle ?? '',
        agencyPhone: settings.agencyPhone ?? '',
        agencyAddress: settings.agencyAddress ?? '',
        defaultCommissionRate: settings.defaultCommissionRate ?? 5,
        commissionRounding: settings.commissionRounding ?? 'round',
        decimalPlaces: settings.decimalPlaces ?? 2,
        defaultPrintMode: settings.defaultPrintMode ?? 'invoice-photo',
        autoPostVouchers: Boolean(settings.autoPostVouchers),
        enforceClosedPeriod: Boolean(settings.enforceClosedPeriod),
        enforceCashboxBalance: Boolean(settings.enforceCashboxBalance),
        enforceMakerChecker: Boolean(settings.enforceMakerChecker),
        allowOfflineDrafts: Boolean(settings.allowOfflineDrafts),
        operatingMode: settings.operatingMode ?? 'consignment_only',
        autoBackupIntervalHours: settings.autoBackupIntervalHours ?? 24,
        invoicePrefix: settings.invoicePrefix ?? 'INV-',
        voucherPrefix: settings.voucherPrefix ?? 'VCH-',
        settlementPrefix: settings.settlementPrefix ?? 'SET-',
        useFeesInSalesInvoice: settings.useFeesInSalesInvoice !== false,
        allowEditFeesInInvoice: settings.allowEditFeesInInvoice !== false,
        defaultFeeAmount: settings.defaultFeeAmount ?? 100,
        feeCalculationMode: settings.feeCalculationMode ?? 'per_line',
        showDateColumnInSalesGrid: settings.showDateColumnInSalesGrid !== false,
        postInvoiceWithdrawalsAsTotal: Boolean(settings.postInvoiceWithdrawalsAsTotal),
        showCollectorsInCashboxList: Boolean(settings.showCollectorsInCashboxList),
        mainCashboxAccountId: settings.mainCashboxAccountId ?? sid(ctx.companyId, 'coa-110101'),
        cashShortageAccountId: settings.cashShortageAccountId ?? sid(ctx.companyId, 'coa-5201'),
        cashSurplusAccountId: settings.cashSurplusAccountId ?? sid(ctx.companyId, 'coa-4201'),
        autoBackupEnabled: Boolean(settings.autoBackupEnabled),
        autoBackupTime: settings.autoBackupTime ?? '02:00',
        autoBackupRetentionCount: settings.autoBackupRetentionCount ?? 10,
        enterKeyNavigation: Boolean(settings.enterKeyNavigation),
        autoPostOperations: Boolean(settings.autoPostOperations),
        allowDuplicateVendorInvoice: Boolean(settings.allowDuplicateVendorInvoice),
        allowOverReceiptPercent: settings.allowOverReceiptPercent ?? 0,
        defaultValuationPolicy: settings.defaultValuationPolicy ?? 'FIFO',
        allowNegativeCommercialStock: Boolean(settings.allowNegativeCommercialStock),
        creditLimitAction: settings.creditLimitAction ?? 'block',
        ...(normalizedExpenses !== undefined ? { invoiceExpenseConfigs: normalizedExpenses } : {}),
      },
      create: {
        companyId: ctx.companyId,
        agencyName: settings.agencyName,
        agencySubtitle: settings.agencySubtitle ?? '',
        agencyPhone: settings.agencyPhone ?? '',
        agencyAddress: settings.agencyAddress ?? '',
        defaultCommissionRate: settings.defaultCommissionRate ?? 5,
        commissionRounding: settings.commissionRounding ?? 'round',
        decimalPlaces: settings.decimalPlaces ?? 2,
        defaultPrintMode: settings.defaultPrintMode ?? 'invoice-photo',
        autoPostVouchers: Boolean(settings.autoPostVouchers),
        enforceClosedPeriod: Boolean(settings.enforceClosedPeriod),
        enforceCashboxBalance: Boolean(settings.enforceCashboxBalance),
        enforceMakerChecker: Boolean(settings.enforceMakerChecker),
        allowOfflineDrafts: Boolean(settings.allowOfflineDrafts),
        operatingMode: settings.operatingMode ?? 'consignment_only',
        autoBackupIntervalHours: settings.autoBackupIntervalHours ?? 24,
        invoicePrefix: settings.invoicePrefix ?? 'INV-',
        voucherPrefix: settings.voucherPrefix ?? 'VCH-',
        settlementPrefix: settings.settlementPrefix ?? 'SET-',
        useFeesInSalesInvoice: settings.useFeesInSalesInvoice !== false,
        allowEditFeesInInvoice: settings.allowEditFeesInInvoice !== false,
        defaultFeeAmount: settings.defaultFeeAmount ?? 100,
        feeCalculationMode: settings.feeCalculationMode ?? 'per_line',
        showDateColumnInSalesGrid: settings.showDateColumnInSalesGrid !== false,
        postInvoiceWithdrawalsAsTotal: Boolean(settings.postInvoiceWithdrawalsAsTotal),
        showCollectorsInCashboxList: Boolean(settings.showCollectorsInCashboxList),
        mainCashboxAccountId: settings.mainCashboxAccountId ?? sid(ctx.companyId, 'coa-110101'),
        cashShortageAccountId: settings.cashShortageAccountId ?? sid(ctx.companyId, 'coa-5201'),
        cashSurplusAccountId: settings.cashSurplusAccountId ?? sid(ctx.companyId, 'coa-4201'),
        autoBackupEnabled: Boolean(settings.autoBackupEnabled),
        autoBackupTime: settings.autoBackupTime ?? '02:00',
        autoBackupRetentionCount: settings.autoBackupRetentionCount ?? 10,
        enterKeyNavigation: Boolean(settings.enterKeyNavigation),
        autoPostOperations: Boolean(settings.autoPostOperations),
        allowDuplicateVendorInvoice: Boolean(settings.allowDuplicateVendorInvoice),
        allowOverReceiptPercent: settings.allowOverReceiptPercent ?? 0,
        defaultValuationPolicy: settings.defaultValuationPolicy ?? 'FIFO',
        allowNegativeCommercialStock: Boolean(settings.allowNegativeCommercialStock),
        creditLimitAction: settings.creditLimitAction ?? 'block',
        invoiceExpenseConfigs:
          normalizedExpenses ??
          (normalizeExpenseConfigs([]) as unknown as Prisma.InputJsonValue),
      },
    });

    await this.prisma.auditLog.create({
      data: {
        id: `aud-set-${Date.now()}`,
        companyId: ctx.companyId,
        actorUid: ctx.actorUid,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'settings_change',
        entityType: 'settings',
        entityId: ctx.companyId,
        summary: 'تحديث إعدادات النظام وسياسات التشغيل المحاسبية',
      },
    });
    return mapSystemSettingRow(saved);
  }

  async createErpUser(
    ctx: RepositoryContext,
    input: {
      displayName: string;
      email: string;
      roleCode: RoleCode;
      branchId: string;
      phone?: string;
      username?: string;
      password?: string;
    }
  ): Promise<ErpUserProfile> {
    return withDbTransaction(this.prisma, async (tx) => {
      const br = await tx.branch.findUnique({ where: { id: input.branchId } });
      if (!br || br.companyId !== ctx.companyId) {
        throw new AccountingInvariantError('الفرع المحدد غير موجود.');
      }

      const count = await tx.erpUser.count({ where: { companyId: ctx.companyId } });
      const uid = `usr-${crypto.randomBytes(6).toString('hex')}`;
      const normalizedEmail = input.email.trim().toLowerCase();

      const created = await tx.erpUser.create({
        data: {
          uid,
          companyId: ctx.companyId,
          branchId: br.id,
          code: `USR-0${count + 1}`,
          displayName: input.displayName.trim(),
          email: normalizedEmail,
          phone: input.phone ?? '',
          roleCode: input.roleCode,
          isActive: true,
        },
      });

      if (input.password && input.password.length >= 8) {
        const loginUser = (input.username?.trim() || normalizedEmail).toLowerCase();
        const { hash, salt } = hashPasswordScrypt(input.password);
        await tx.serverAuthCredential.create({
          data: {
            id: uid,
            username: loginUser,
            passwordHash: hash,
            salt,
            roleCode: input.roleCode,
            companyId: ctx.companyId,
            branchId: br.id,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          id: `aud-usr-crt-${uid}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'create',
          entityType: 'user',
          entityId: uid,
          summary: `إنشاء مستخدم جديد: ${created.displayName} (${created.roleCode})`,
        },
      });

      return mapUserRow(created);
    });
  }

  async updateUserRole(
    ctx: RepositoryContext,
    targetUid: string,
    roleCode: RoleCode
  ): Promise<ErpUserProfile> {
    return withDbTransaction(this.prisma, async (tx) => {
      const u = await tx.erpUser.findUnique({ where: { uid: targetUid } });
      if (!u) throw new AccountingInvariantError('المستخدم غير موجود.');
      assertTenantScope(ctx.companyId, u.companyId);
      if (u.uid === ctx.actorUid && roleCode !== u.roleCode) {
        throw new AccountingInvariantError('لا يمكنك تغيير دورك الشخصي لمنع فقدان صلاحية الإدارة.');
      }

      const updated = await tx.erpUser.update({
        where: { uid: targetUid },
        data: { roleCode },
      });

      await tx.serverAuthCredential
        .updateMany({
          where: { id: targetUid },
          data: { roleCode },
        })
        .catch(() => {});

      await tx.auditLog.create({
        data: {
          id: `aud-usr-role-${targetUid}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'permission_change',
          entityType: 'user',
          entityId: targetUid,
          summary: `تعديل دور المستخدم ${u.displayName} إلى ${roleCode}`,
        },
      });

      return mapUserRow(updated);
    });
  }

  async toggleUserActive(ctx: RepositoryContext, targetUid: string): Promise<ErpUserProfile> {
    return withDbTransaction(this.prisma, async (tx) => {
      const u = await tx.erpUser.findUnique({ where: { uid: targetUid } });
      if (!u) throw new AccountingInvariantError('المستخدم غير موجود.');
      assertTenantScope(ctx.companyId, u.companyId);
      if (u.uid === ctx.actorUid) {
        throw new AccountingInvariantError('لا يمكنك تعطيل حسابك النشط حالياً.');
      }

      const nextActive = !u.isActive;
      const updated = await tx.erpUser.update({
        where: { uid: targetUid },
        data: { isActive: nextActive },
      });

      if (!nextActive) {
        await tx.serverSession.updateMany({
          where: { uid: targetUid, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await tx.auditLog.create({
        data: {
          id: `aud-usr-act-${targetUid}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'update',
          entityType: 'user',
          entityId: targetUid,
          summary: `${nextActive ? 'تفعيل' : 'تعطيل'} حساب المستخدم ${u.displayName}`,
        },
      });

      return mapUserRow(updated);
    });
  }

  async resetUserPassword(
    ctx: RepositoryContext,
    targetUid: string,
    newPassword: string
  ): Promise<{ uid: string; email: string; revokedSessions: number }> {
    if (!newPassword || newPassword.length < 8) {
      throw new AccountingInvariantError('كلمة المرور الجديدة يجب أن لا تقل عن 8 أحرف.');
    }
    return withDbTransaction(this.prisma, async (tx) => {
      const u = await tx.erpUser.findUnique({ where: { uid: targetUid } });
      if (!u) throw new AccountingInvariantError('المستخدم غير موجود.');
      assertTenantScope(ctx.companyId, u.companyId);

      const { hash, salt } = hashPasswordScrypt(newPassword);
      const normalizedEmail = u.email.trim().toLowerCase();
      const existingCred = await tx.serverAuthCredential.findFirst({
        where: {
          OR: [{ id: targetUid }, { username: normalizedEmail }],
        },
      });

      if (existingCred) {
        await tx.serverAuthCredential.update({
          where: { id: existingCred.id },
          data: {
            passwordHash: hash,
            salt,
            roleCode: u.roleCode,
            companyId: u.companyId,
            branchId: u.branchId,
          },
        });
      } else {
        await tx.serverAuthCredential.create({
          data: {
            id: targetUid,
            username: normalizedEmail,
            passwordHash: hash,
            salt,
            roleCode: u.roleCode,
            companyId: u.companyId,
            branchId: u.branchId,
          },
        });
      }

      const revokedRes = await tx.serverSession.updateMany({
        where: { uid: targetUid, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-usr-pwd-${targetUid}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'password_reset',
          entityType: 'user',
          entityId: targetUid,
          summary: `إعادة تعيين كلمة المرور للمستخدم ${u.displayName} (${u.email}) وإنهاء الجلسات النشطة (${revokedRes.count})`,
        },
      });

      return { uid: u.uid, email: u.email, revokedSessions: revokedRes.count };
    });
  }

  async getUserShortcuts(ctx: RepositoryContext): Promise<Record<string, string>> {
    const u = await this.prisma.erpUser.findUnique({ where: { uid: ctx.actorUid } });
    if (!u || u.companyId !== ctx.companyId) return {};
    return mapUserRow(u).shortcutOverrides ?? {};
  }

  async updateUserShortcuts(
    ctx: RepositoryContext,
    overrides: Record<string, string>
  ): Promise<Record<string, string>> {
    const cleaned = Object.fromEntries(
      Object.entries(overrides)
        .filter(([k, v]) => typeof k === 'string' && k.trim() && typeof v === 'string' && v.trim())
        .map(([k, v]) => [k.trim(), v.trim()])
    );

    const existing = await this.prisma.erpUser.findUnique({ where: { uid: ctx.actorUid } });
    if (!existing) {
      return cleaned;
    }
    assertTenantScope(ctx.companyId, existing.companyId);

    await this.prisma.erpUser.update({
      where: { uid: existing.uid },
      data: {
        shortcutOverrides: cleaned as unknown as Prisma.InputJsonValue,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        id: `aud-usr-sc-${existing.uid}-${Date.now()}`,
        companyId: ctx.companyId,
        actorUid: ctx.actorUid,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'update',
        entityType: 'user_shortcuts',
        entityId: existing.uid,
        summary: `تخصيص لوحة اختصارات المستخدم ${existing.displayName}`,
      },
    });

    return cleaned;
  }

  async toggleRolePermission(
    ctx: RepositoryContext,
    roleId: string,
    perm: PermissionKey
  ): Promise<RoleDefinition> {
    const role = await this.prisma.roleDefinition.findUnique({ where: { id: roleId } });
    if (!role) throw new AccountingInvariantError('الدور الوظيفي غير موجود.');
    assertTenantScope(ctx.companyId, role.companyId);
    if (role.code === 'super_admin') {
      throw new AccountingInvariantError('لا يمكن تعديل صلاحيات مدير النظام العام.');
    }

    const mapped = mapRoleRow(role);
    const has = mapped.permissions.includes(perm);
    const nextPerms = has
      ? mapped.permissions.filter((p) => p !== perm)
      : [...mapped.permissions, perm];

    const updated = await this.prisma.roleDefinition.update({
      where: { id: roleId },
      data: { permissions: nextPerms as unknown as Prisma.InputJsonValue },
    });

    await this.prisma.auditLog.create({
      data: {
        id: `aud-role-perm-${roleId}-${Date.now()}`,
        companyId: ctx.companyId,
        actorUid: ctx.actorUid,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'permission_change',
        entityType: 'role',
        entityId: roleId,
        summary: `${has ? 'سحب' : 'منح'} صلاحية ${perm} للدور ${role.nameAr}`,
      },
    });

    return mapRoleRow(updated);
  }

  async restoreRecycleItem(ctx: RepositoryContext, recycleItemId: string): Promise<WorkspaceSnapshot> {
    await withDbTransaction(this.prisma, async (tx) => {
      const rb = await tx.recycleBinItem.findUnique({ where: { id: recycleItemId } });
      if (!rb) throw new AccountingInvariantError('عنصر السلة غير موجود.');
      assertTenantScope(ctx.companyId, rb.companyId);

      switch (rb.entityType) {
        case 'invoice':
          await tx.consignmentInvoice.update({
            where: { id: rb.entityId },
            data: { isDeleted: false, deletedAt: null, deletedBy: null },
          });
          break;
        case 'voucher':
          await tx.voucher.update({ where: { id: rb.entityId }, data: { isDeleted: false } });
          break;
        case 'supplier':
          await tx.farmerSupplier.update({ where: { id: rb.entityId }, data: { isDeleted: false } });
          break;
        case 'customer':
          await tx.creditCustomer.update({ where: { id: rb.entityId }, data: { isDeleted: false } });
          break;
        case 'broker':
          await tx.brokerEmployee.update({ where: { id: rb.entityId }, data: { isDeleted: false } });
          break;
        case 'journalEntry':
          await tx.journalEntry.update({ where: { id: rb.entityId }, data: { isDeleted: false } });
          break;
      }

      await tx.recycleBinItem.delete({ where: { id: rb.id } });
      await tx.auditLog.create({
        data: {
          id: `aud-rb-res-${rb.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'restore',
          entityType: rb.entityType,
          entityId: rb.entityId,
          summary: `استعادة من سلة المحذوفات: ${rb.displayName}`,
        },
      });
    });

    return this.getWorkspaceSnapshot(ctx);
  }

  async hardDeleteRecycleItem(ctx: RepositoryContext, recycleItemId: string): Promise<void> {
    if (!this.hasPermission(ctx, 'hard_delete')) {
      throw new TenantIsolationError('الحذف النهائي يتطلب صلاحية hard_delete الاستثنائية.');
    }

    await withDbTransaction(this.prisma, async (tx) => {
      const rb = await tx.recycleBinItem.findUnique({ where: { id: recycleItemId } });
      if (!rb) throw new AccountingInvariantError('عنصر السلة غير موجود.');
      assertTenantScope(ctx.companyId, rb.companyId);

      if (rb.entityType === 'invoice') {
        const inv = await tx.consignmentInvoice.findUnique({ where: { id: rb.entityId } });
        if (inv?.isPosted) {
          throw new AccountingInvariantError('ممنوع الحذف النهائي لفاتورة مرحّلة.');
        }
        await tx.consignmentInvoice.deleteMany({ where: { id: rb.entityId, companyId: ctx.companyId } });
      } else if (rb.entityType === 'voucher') {
        const v = await tx.voucher.findUnique({ where: { id: rb.entityId } });
        if (v?.isPosted) {
          throw new AccountingInvariantError('ممنوع الحذف النهائي لسند مرحّل.');
        }
        await tx.voucher.deleteMany({ where: { id: rb.entityId, companyId: ctx.companyId } });
      } else if (rb.entityType === 'journalEntry') {
        const je = await tx.journalEntry.findUnique({ where: { id: rb.entityId } });
        if (je?.isPosted) {
          throw new AccountingInvariantError('ممنوع الحذف النهائي لقيد مرحّل.');
        }
        await tx.journalEntry.deleteMany({ where: { id: rb.entityId, companyId: ctx.companyId } });
      } else if (rb.entityType === 'broker') {
        await tx.brokerEmployee.deleteMany({ where: { id: rb.entityId, companyId: ctx.companyId } });
      } else if (rb.entityType === 'supplier') {
        await tx.farmerSupplier.deleteMany({ where: { id: rb.entityId, companyId: ctx.companyId } });
      } else if (rb.entityType === 'customer') {
        await tx.creditCustomer.deleteMany({ where: { id: rb.entityId, companyId: ctx.companyId } });
      }

      await tx.recycleBinItem.delete({ where: { id: rb.id } });
      await tx.auditLog.create({
        data: {
          id: `aud-rb-hd-${rb.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'hard_delete',
          entityType: rb.entityType,
          entityId: rb.entityId,
          summary: `حذف نهائي دائم من سلة المحذوفات: ${rb.displayName}`,
        },
      });
    });
  }

  // ============================================================================
  // AGENCY-OWNED INVENTORY (MWAC + FIFO COST LAYERS, FOR UPDATE LOCKS, ISOLATED FROM CONSIGNMENT)
  // ============================================================================

  async listInventoryAndConsignmentState(
    ctx: RepositoryContext
  ): Promise<InventoryAndConsignmentState> {
    const cid = ctx.companyId;
    const [
      warehouses,
      ownedBalances,
      ownedCostLayers,
      ownedMovements,
      consignmentLots,
      consignmentMovements,
      advances,
    ] = await Promise.all([
      this.prisma.inventoryWarehouse.findMany({ where: { companyId: cid }, orderBy: { code: 'asc' } }),
      this.prisma.ownedInventoryBalance.findMany({ where: { companyId: cid } }),
      this.prisma.ownedInventoryCostLayer.findMany({
        where: { companyId: cid, remainingQty: { gt: 0 } },
        orderBy: [{ receivedDate: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.ownedInventoryMovement.findMany({
        where: { companyId: cid },
        orderBy: { createdAt: 'desc' },
        take: 300,
      }),
      this.prisma.consignmentStockLot.findMany({
        where: { companyId: cid },
        orderBy: { receivedDate: 'desc' },
      }),
      this.prisma.consignmentStockMovement.findMany({
        where: { companyId: cid },
        orderBy: { createdAt: 'desc' },
        take: 300,
      }),
      this.prisma.farmerAdvance.findMany({
        where: { companyId: cid, isDeleted: false },
        orderBy: { advanceNo: 'desc' },
      }),
    ]);

    return {
      warehouses: warehouses.map(mapWarehouseRow),
      ownedBalances: ownedBalances.map(mapOwnedBalanceRow),
      ownedCostLayers: ownedCostLayers.map(mapOwnedCostLayerRow),
      ownedMovements: ownedMovements.map(mapOwnedMovementRow),
      consignmentLots: consignmentLots.map(mapConsignmentLotRow),
      consignmentMovements: consignmentMovements.map(mapConsignmentMovementRow),
      advances: advances.map(mapFarmerAdvanceRow),
    };
  }

  private async syncItemOwnedAggregatesTx(
    tx: Prisma.TransactionClient,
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

  private async ensureInventoryChartAccountsTx(
    tx: Prisma.TransactionClient,
    companyId: string
  ): Promise<{
    inventoryAcc: { id: string; code: string; name: string };
    cogsAcc: { id: string; code: string; name: string };
    ownedRevenueAcc: { id: string; code: string; name: string };
    advancesAcc: { id: string; code: string; name: string };
    cashAcc: { id: string; code: string; name: string };
    fallbackPayableAcc: { id: string; code: string; name: string };
  }> {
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
      return { id: created.id, code: created.code, name: created.name };
    };

    const inventoryAcc = await findOrCreate('110401', 'المخزون المملوك للوكالة', 'أصول', 'مدين', '11');
    const advancesAcc = await findOrCreate('110501', 'سلف المزارعين النقدية والعينية', 'أصول', 'مدين', '11');
    const cogsAcc = await findOrCreate('5103', 'تكلفة البضاعة المباعة - المخزون المملوك', 'مصروفات', 'مدين', '5');
    const ownedRevenueAcc = await findOrCreate('4103', 'إيرادات مبيعات المخزون المملوك', 'إيرادات', 'دائن', '4');
    const cashRow = accounts.find((a) => a.code === '110101' && !a.isGroup) ??
      accounts.find((a) => a.linkedEntity === 'cashboxes' && !a.isGroup) ??
      accounts.find((a) => a.category === 'أصول' && !a.isGroup);
    const cashAcc = cashRow
      ? { id: cashRow.id, code: cashRow.code, name: cashRow.name }
      : await findOrCreate('110101', 'الصندوق الرئيسي للوكالة', 'أصول', 'مدين', '11');
    const payRow = accounts.find((a) => a.code === '210201' && !a.isGroup) ??
      accounts.find((a) => a.category === 'التزامات' && !a.isGroup);
    const fallbackPayableAcc = payRow
      ? { id: payRow.id, code: payRow.code, name: payRow.name }
      : await findOrCreate('210201', 'مستحقات ومشتريات آجلة', 'التزامات', 'دائن', '21');

    return { inventoryAcc, cogsAcc, ownedRevenueAcc, advancesAcc, cashAcc, fallbackPayableAcc };
  }

  private async postSystemJournalTx(
    tx: Prisma.TransactionClient,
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
    assertJournalBalanced(params.lines);
    const maxRow = await tx.journalEntry.aggregate({
      where: { companyId: ctx.companyId },
      _max: { entryNo: true },
    });
    const entryNo = (maxRow._max.entryNo ?? 1000) + 1;
    const jeId = `${params.idPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

    const created = await tx.journalEntry.create({
      data: {
        id: jeId,
        companyId: ctx.companyId,
        branchId: ctx.branchId ?? null,
        centerId: ctx.centerId ?? null,
        entryNo,
        date: params.date,
        type: params.type,
        currencyCode: 'YER',
        exchangeRate: 1,
        reference: params.reference,
        description: params.description,
        isPosted: true,
        lifecycleStatus: 'posted',
        sourceType: params.sourceType,
        sourceId: params.sourceId,
        sourceRefKey: params.sourceRefKey,
        createdBy: ctx.actorUid,
        reviewedBy: ctx.actorName,
        reviewedAt: new Date().toISOString(),
        approvedBy: ctx.actorName,
        approvedAt: new Date().toISOString(),
        postedBy: ctx.actorUid,
        postedAt: new Date().toISOString(),
        lines: {
          create: params.lines.map((l, idx) => ({
            id: `${jeId}-l-${idx + 1}`,
            companyId: ctx.companyId,
            accountId: l.accountId,
            accountCode: l.accountCode,
            accountName: l.accountName,
            partyKind: l.partyKind ?? 'none',
            partyId: l.partyId ?? null,
            partyName: l.partyName ?? null,
            currencyCode: 'YER',
            exchangeRate: 1,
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

  async recordOwnedStockMovement(ctx: RepositoryContext, input: OwnedStockMovementInput) {
    if (input.inventoryScope === 'CONSIGNMENT' || input.consignmentLotId) {
      throw new ConsignmentIsolationError(
        'مرفوض: لا يُسمح باستخدام رصيد مخزون الأمانات في حركات المخزون المملوك للوكالة.'
      );
    }
    if (!Number.isFinite(input.qty) || input.qty <= 0) {
      throw new InventoryInvariantError('كمية الحركة المخزنية يجب أن تكون أكبر من صفر.');
    }
    const unitCostInput = Number(input.unitCost ?? 0);
    if (!Number.isFinite(unitCostInput) || unitCostInput < 0) {
      throw new InventoryInvariantError('تكلفة الوحدة يجب أن تكون قيمة غير سالبة.');
    }

    const direction: 'IN' | 'OUT' =
      input.movementType === 'PURCHASE_IN' ||
      input.movementType === 'SALE_RETURN' ||
      input.movementType === 'TRANSFER_IN'
        ? 'IN'
        : input.movementType === 'OWNED_SALE_OUT' ||
          input.movementType === 'PURCHASE_RETURN' ||
          input.movementType === 'TRANSFER_OUT'
        ? 'OUT'
        : input.stocktakeDirection ?? input.direction ?? 'IN';

    const moveDate = input.date || new Date().toISOString().slice(0, 10);

    return withDbTransaction(this.prisma, async (tx) => {
      const existingDup = await tx.ownedInventoryMovement.findUnique({
        where: {
          companyId_idempotencyKey: {
            companyId: ctx.companyId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });
      if (existingDup) {
        return {
          movementId: existingDup.id,
          balanceQtyAfter: toNumeric(existingDup.balanceQtyAfter),
          avgCostAfter: toNumeric(existingDup.avgCostAfter),
          totalCost: toNumeric(existingDup.totalCost),
          fifoCostTotal: toNumeric(existingDup.fifoCostTotal),
          valuationMethod: existingDup.valuationMethod || 'MWAC+FIFO',
          journalEntryId: existingDup.journalEntryId ?? undefined,
          deduplicated: true,
        };
      }

      const warehouse = await tx.inventoryWarehouse.findUnique({ where: { id: input.warehouseId } });
      if (!warehouse) throw new InventoryInvariantError('المستودع غير موجود.');
      assertTenantScope(ctx.companyId, warehouse.companyId, ctx.branchId, warehouse.branchId);

      const item = await tx.produceItem.findUnique({ where: { id: input.itemId } });
      if (!item || item.isDeleted) throw new InventoryInvariantError('الصنف غير موجود.');
      assertTenantScope(ctx.companyId, item.companyId);

      // PostgreSQL row-level locking on owned inventory balance and FIFO cost layers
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
        where: {
          companyId_warehouseId_itemId: {
            companyId: ctx.companyId,
            warehouseId: input.warehouseId,
            itemId: input.itemId,
          },
        },
      });

      const currentQty = toNumeric(bal?.qtyOnHand);
      const currentValue = toNumeric(bal?.totalCostValue);
      const currentAvg = toNumeric(bal?.avgCost);

      const moveId = `oim-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      let nextQty = currentQty;
      let nextValue = currentValue;
      let nextAvg = currentAvg;
      let movementCost = 0;
      let fifoCostTotal = 0;
      let recordedUnitCost = unitCostInput;

      if (direction === 'IN') {
        const effCost = unitCostInput > 0 ? unitCostInput : currentAvg;
        recordedUnitCost = effCost;
        movementCost = roundMoney(mulDec(input.qty, effCost), 2);
        fifoCostTotal = movementCost;
        nextQty = roundMoney(addDec(currentQty, input.qty), 4);
        nextValue = roundMoney(addDec(currentValue, movementCost), 2);
        nextAvg = nextQty > 0 ? roundMoney(dec(nextValue).dividedBy(nextQty), 4) : 0;

        await tx.ownedInventoryCostLayer.create({
          data: {
            id: `oicl-${moveId}`,
            companyId: ctx.companyId,
            warehouseId: input.warehouseId,
            itemId: input.itemId,
            receiptMovementId: moveId,
            receivedDate: moveDate,
            unitCost: effCost,
            originalQty: input.qty,
            remainingQty: input.qty,
          },
        });
      } else {
        if (!warehouse.allowNegativeStock && currentQty < input.qty) {
          throw new InventoryInvariantError(
            `مرفوض: رصيد المخزون المملوك للصنف "${item.name}" في مستودع "${warehouse.name}" (${currentQty}) لا يكفي لصرف (${input.qty})؛ سياسة النظام تمنع الرصيد السالب ولا تُجيز السحب من مخزون الأمانات.`
          );
        }

        // Consume FIFO layers oldest-first
        const layers = await tx.ownedInventoryCostLayer.findMany({
          where: {
            companyId: ctx.companyId,
            warehouseId: input.warehouseId,
            itemId: input.itemId,
            remainingQty: { gt: 0 },
          },
          orderBy: [{ receivedDate: 'asc' }, { createdAt: 'asc' }],
        });

        let qtyLeftToConsume = dec(input.qty);
        let fifoCostDec = dec(0);
        for (const layer of layers) {
          if (qtyLeftToConsume.lte(0)) break;
          const layerAvail = dec(layer.remainingQty);
          const take = Decimal.min(qtyLeftToConsume, layerAvail);
          fifoCostDec = fifoCostDec.plus(take.times(dec(layer.unitCost)));
          const newRem = layerAvail.minus(take).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toNumber();
          await tx.ownedInventoryCostLayer.update({
            where: { id: layer.id },
            data: { remainingQty: newRem },
          });
          qtyLeftToConsume = qtyLeftToConsume.minus(take);
        }
        if (qtyLeftToConsume.gt(0)) {
          // Only possible if allowNegativeStock is true
          fifoCostDec = fifoCostDec.plus(qtyLeftToConsume.times(dec(unitCostInput > 0 ? unitCostInput : currentAvg)));
        }

        fifoCostTotal = roundMoney(fifoCostDec, 2);
        const mwacUnit = unitCostInput > 0 ? unitCostInput : currentAvg;
        recordedUnitCost = fifoCostTotal > 0 ? roundMoney(dec(fifoCostTotal).dividedBy(input.qty), 4) : mwacUnit;
        movementCost = roundMoney(mulDec(input.qty, mwacUnit), 2);
        nextQty = roundMoney(subDec(currentQty, input.qty), 4);
        nextValue = roundMoney(Decimal.max(0, subDec(currentValue, movementCost)), 2);
        nextAvg = nextQty > 0 ? currentAvg : 0;
      }

      await tx.ownedInventoryBalance.upsert({
        where: {
          companyId_warehouseId_itemId: {
            companyId: ctx.companyId,
            warehouseId: input.warehouseId,
            itemId: input.itemId,
          },
        },
        update: {
          qtyOnHand: nextQty,
          avgCost: nextAvg,
          totalCostValue: nextValue,
        },
        create: {
          id: `oib-${input.warehouseId}-${input.itemId}`,
          companyId: ctx.companyId,
          warehouseId: input.warehouseId,
          itemId: input.itemId,
          inventoryScope: 'OWNED',
          qtyOnHand: nextQty,
          avgCost: nextAvg,
          totalCostValue: nextValue,
        },
      });

      await this.syncItemOwnedAggregatesTx(tx, ctx.companyId, input.itemId);

      // Generate balanced double-entry accounting journal when cost > 0 & postJournal !== false
      let journalEntryId: string | undefined;
      const journalCostAmount = direction === 'OUT' && fifoCostTotal > 0 ? fifoCostTotal : movementCost;
      if (input.postJournal !== false && journalCostAmount > 0) {
        const coa = await this.ensureInventoryChartAccountsTx(tx, ctx.companyId);
        const lines: Array<{
          accountId: string;
          accountCode: string;
          accountName: string;
          debit: number;
          credit: number;
          description: string;
        }> = [];

        if (input.movementType === 'PURCHASE_IN') {
          lines.push({
            accountId: coa.inventoryAcc.id,
            accountCode: coa.inventoryAcc.code,
            accountName: coa.inventoryAcc.name,
            debit: journalCostAmount,
            credit: 0,
            description: `توريد مخزون مملوك (${item.name} × ${input.qty})`,
          });
          lines.push({
            accountId: coa.cashAcc.id,
            accountCode: coa.cashAcc.code,
            accountName: coa.cashAcc.name,
            debit: 0,
            credit: journalCostAmount,
            description: `سداد شراء مخزون مملوك (${item.name})`,
          });
        } else if (input.movementType === 'OWNED_SALE_OUT') {
          lines.push({
            accountId: coa.cogsAcc.id,
            accountCode: coa.cogsAcc.code,
            accountName: coa.cogsAcc.name,
            debit: journalCostAmount,
            credit: 0,
            description: `تكلفة مبيعات FIFO للمخزون المملوك (${item.name} × ${input.qty})`,
          });
          lines.push({
            accountId: coa.inventoryAcc.id,
            accountCode: coa.inventoryAcc.code,
            accountName: coa.inventoryAcc.name,
            debit: 0,
            credit: journalCostAmount,
            description: `صرف من المخزون المملوك (${item.name})`,
          });
          if (input.salePrice && input.salePrice > 0) {
            const saleRevenue = roundMoney(mulDec(input.qty, input.salePrice), 2);
            if (saleRevenue > 0) {
              lines.push({
                accountId: coa.cashAcc.id,
                accountCode: coa.cashAcc.code,
                accountName: coa.cashAcc.name,
                debit: saleRevenue,
                credit: 0,
                description: `تحصيل مبيعات المخزون المملوك (${item.name} × ${input.qty})`,
              });
              lines.push({
                accountId: coa.ownedRevenueAcc.id,
                accountCode: coa.ownedRevenueAcc.code,
                accountName: coa.ownedRevenueAcc.name,
                debit: 0,
                credit: saleRevenue,
                description: `إيراد مبيعات المخزون المملوك (${item.name})`,
              });
            }
          }
        } else if (input.movementType === 'PURCHASE_RETURN') {
          lines.push({
            accountId: coa.cashAcc.id,
            accountCode: coa.cashAcc.code,
            accountName: coa.cashAcc.name,
            debit: journalCostAmount,
            credit: 0,
            description: `مرتجع مشتريات مخزون مملوك (${item.name} × ${input.qty})`,
          });
          lines.push({
            accountId: coa.inventoryAcc.id,
            accountCode: coa.inventoryAcc.code,
            accountName: coa.inventoryAcc.name,
            debit: 0,
            credit: journalCostAmount,
            description: `تخفيض المخزون المملوك - مرتجع مشتريات (${item.name})`,
          });
        } else {
          // SALE_RETURN or STOCKTAKE_ADJUSTMENT
          if (direction === 'IN') {
            lines.push({
              accountId: coa.inventoryAcc.id,
              accountCode: coa.inventoryAcc.code,
              accountName: coa.inventoryAcc.name,
              debit: journalCostAmount,
              credit: 0,
              description: `${input.movementType === 'SALE_RETURN' ? 'مرتجع مبيعات' : 'تسوية جردية زيادة'} (${item.name} × ${input.qty})`,
            });
            lines.push({
              accountId: coa.cogsAcc.id,
              accountCode: coa.cogsAcc.code,
              accountName: coa.cogsAcc.name,
              debit: 0,
              credit: journalCostAmount,
              description: `مقابل ${input.movementType} (${item.name})`,
            });
          } else {
            lines.push({
              accountId: coa.cogsAcc.id,
              accountCode: coa.cogsAcc.code,
              accountName: coa.cogsAcc.name,
              debit: journalCostAmount,
              credit: 0,
              description: `تسوية جردية عجز / صرف مخزون مملوك (${item.name} × ${input.qty})`,
            });
            lines.push({
              accountId: coa.inventoryAcc.id,
              accountCode: coa.inventoryAcc.code,
              accountName: coa.inventoryAcc.name,
              debit: 0,
              credit: journalCostAmount,
              description: `تخفيض المخزون المملوك (${item.name})`,
            });
          }
        }

        const je = await this.postSystemJournalTx(tx, ctx, {
          idPrefix: 'je-inv',
          date: moveDate,
          type: 'قيد مخزون',
          reference: input.referenceNo || moveId,
          description: `حركة مخزون مملوك [${input.movementType}] - ${item.name} (${input.qty})`,
          sourceType: 'owned_inventory',
          sourceId: moveId,
          sourceRefKey: `owned_inv:${moveId}`,
          lines,
        });
        journalEntryId = je.id;
      }

      const movement = await tx.ownedInventoryMovement.create({
        data: {
          id: moveId,
          companyId: ctx.companyId,
          branchId: warehouse.branchId,
          warehouseId: input.warehouseId,
          itemId: input.itemId,
          inventoryScope: 'OWNED',
          movementType: input.movementType,
          direction,
          qty: input.qty,
          unitCost: recordedUnitCost,
          totalCost: movementCost,
          fifoCostTotal,
          valuationMethod: 'MWAC+FIFO',
          balanceQtyAfter: nextQty,
          avgCostAfter: nextAvg,
          idempotencyKey: input.idempotencyKey,
          referenceNo: input.referenceNo ?? '',
          journalEntryId: journalEntryId ?? null,
          notes: input.notes ?? '',
          createdBy: ctx.actorUid,
        },
      });

      return {
        movementId: movement.id,
        balanceQtyAfter: nextQty,
        avgCostAfter: nextAvg,
        totalCost: movementCost,
        fifoCostTotal,
        valuationMethod: 'MWAC+FIFO',
        journalEntryId,
        deduplicated: false,
      };
    });
  }

  async transferOwnedStock(ctx: RepositoryContext, input: OwnedStockTransferInput) {
    if (input.fromWarehouseId === input.toWarehouseId) {
      throw new InventoryInvariantError('لا يمكن التحويل من وإلى نفس المستودع.');
    }
    if (!Number.isFinite(input.qty) || input.qty <= 0) {
      throw new InventoryInvariantError('الكمية المحولة يجب أن تكون أكبر من صفر.');
    }

    return withDbTransaction(this.prisma, async (tx) => {
      const fromWh = await tx.inventoryWarehouse.findUnique({ where: { id: input.fromWarehouseId } });
      const toWh = await tx.inventoryWarehouse.findUnique({ where: { id: input.toWarehouseId } });
      if (!fromWh || !toWh) throw new InventoryInvariantError('أحد المستودعين غير موجود.');
      assertTenantScope(ctx.companyId, fromWh.companyId);
      assertTenantScope(ctx.companyId, toWh.companyId);

      // Lock balances and FIFO layers
      await tx.$queryRaw`
        SELECT id FROM "owned_inventory_balances"
        WHERE "companyId" = ${ctx.companyId} AND "itemId" = ${input.itemId}
          AND "warehouseId" IN (${fromWh.id}, ${toWh.id})
        FOR UPDATE
      `;
      await tx.$queryRaw`
        SELECT id FROM "owned_inventory_cost_layers"
        WHERE "companyId" = ${ctx.companyId} AND "warehouseId" = ${fromWh.id} AND "itemId" = ${input.itemId} AND "remainingQty" > 0
        FOR UPDATE
      `;

      const srcBal = await tx.ownedInventoryBalance.findUnique({
        where: {
          companyId_warehouseId_itemId: {
            companyId: ctx.companyId,
            warehouseId: fromWh.id,
            itemId: input.itemId,
          },
        },
      });
      const currentQty = toNumeric(srcBal?.qtyOnHand);
      const unitCost = toNumeric(srcBal?.avgCost);
      if (!fromWh.allowNegativeStock && currentQty < input.qty) {
        throw new InventoryInvariantError('رصيد المستودع المصدر غير كافٍ لإتمام التحويل.');
      }

      // Transfer exact FIFO cost layers from source warehouse to destination warehouse
      const srcLayers = await tx.ownedInventoryCostLayer.findMany({
        where: {
          companyId: ctx.companyId,
          warehouseId: fromWh.id,
          itemId: input.itemId,
          remainingQty: { gt: 0 },
        },
        orderBy: [{ receivedDate: 'asc' }, { createdAt: 'asc' }],
      });

      let qtyLeft = dec(input.qty);
      let fifoDec = dec(0);
      const inMoveId = `oim-in-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const outMoveId = `oim-out-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const layersToCreate: Array<{
        receivedDate: string;
        unitCost: number;
        qty: number;
      }> = [];

      for (const layer of srcLayers) {
        if (qtyLeft.lte(0)) break;
        const avail = dec(layer.remainingQty);
        const take = Decimal.min(qtyLeft, avail);
        const takeNum = take.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toNumber();
        const lCost = toNumeric(layer.unitCost);
        fifoDec = fifoDec.plus(take.times(dec(lCost)));
        await tx.ownedInventoryCostLayer.update({
          where: { id: layer.id },
          data: { remainingQty: avail.minus(take).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toNumber() },
        });
        layersToCreate.push({
          receivedDate: layer.receivedDate,
          unitCost: lCost,
          qty: takeNum,
        });
        qtyLeft = qtyLeft.minus(take);
      }

      if (qtyLeft.gt(0)) {
        const fallbackQty = qtyLeft.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toNumber();
        fifoDec = fifoDec.plus(qtyLeft.times(dec(unitCost)));
        layersToCreate.push({
          receivedDate: input.date || new Date().toISOString().slice(0, 10),
          unitCost,
          qty: fallbackQty,
        });
      }

      const fifoCostTotal = roundMoney(fifoDec, 2);
      const costTotal = fifoCostTotal > 0 ? fifoCostTotal : roundMoney(mulDec(input.qty, unitCost), 2);
      const fromQtyAfter = roundMoney(subDec(currentQty, input.qty), 4);

      if (srcBal) {
        await tx.ownedInventoryBalance.update({
          where: { id: srcBal.id },
          data: {
            qtyOnHand: fromQtyAfter,
            totalCostValue: roundMoney(Decimal.max(0, subDec(srcBal.totalCostValue, costTotal)), 2),
          },
        });
      }

      const dstBal = await tx.ownedInventoryBalance.findUnique({
        where: {
          companyId_warehouseId_itemId: {
            companyId: ctx.companyId,
            warehouseId: toWh.id,
            itemId: input.itemId,
          },
        },
      });
      const dstQtyBefore = toNumeric(dstBal?.qtyOnHand);
      const dstValBefore = toNumeric(dstBal?.totalCostValue);
      const toQtyAfter = roundMoney(addDec(dstQtyBefore, input.qty), 4);
      const toValAfter = roundMoney(addDec(dstValBefore, costTotal), 2);
      const toAvgAfter = toQtyAfter > 0 ? roundMoney(dec(toValAfter).dividedBy(toQtyAfter), 4) : 0;

      await tx.ownedInventoryBalance.upsert({
        where: {
          companyId_warehouseId_itemId: {
            companyId: ctx.companyId,
            warehouseId: toWh.id,
            itemId: input.itemId,
          },
        },
        update: {
          qtyOnHand: toQtyAfter,
          avgCost: toAvgAfter,
          totalCostValue: toValAfter,
        },
        create: {
          id: `oib-${toWh.id}-${input.itemId}`,
          companyId: ctx.companyId,
          warehouseId: toWh.id,
          itemId: input.itemId,
          inventoryScope: 'OWNED',
          qtyOnHand: toQtyAfter,
          avgCost: toAvgAfter,
          totalCostValue: toValAfter,
        },
      });

      for (let i = 0; i < layersToCreate.length; i += 1) {
        const l = layersToCreate[i];
        await tx.ownedInventoryCostLayer.create({
          data: {
            id: `oicl-${inMoveId}-${i}`,
            companyId: ctx.companyId,
            warehouseId: toWh.id,
            itemId: input.itemId,
            receiptMovementId: inMoveId,
            receivedDate: l.receivedDate,
            unitCost: l.unitCost,
            originalQty: l.qty,
            remainingQty: l.qty,
          },
        });
      }

      const effUnit = input.qty > 0 ? roundMoney(dec(costTotal).dividedBy(input.qty), 4) : unitCost;

      const outMove = await tx.ownedInventoryMovement.create({
        data: {
          id: outMoveId,
          companyId: ctx.companyId,
          branchId: fromWh.branchId,
          warehouseId: fromWh.id,
          itemId: input.itemId,
          inventoryScope: 'OWNED',
          movementType: 'TRANSFER_OUT',
          direction: 'OUT',
          qty: input.qty,
          unitCost: effUnit,
          totalCost: costTotal,
          fifoCostTotal,
          valuationMethod: 'MWAC+FIFO',
          balanceQtyAfter: fromQtyAfter,
          avgCostAfter: unitCost,
          idempotencyKey: `${input.idempotencyKey}:out`,
          referenceNo: input.referenceNo ?? '',
          notes: input.notes ?? '',
          createdBy: ctx.actorUid,
        },
      });

      const inMove = await tx.ownedInventoryMovement.create({
        data: {
          id: inMoveId,
          companyId: ctx.companyId,
          branchId: toWh.branchId,
          warehouseId: toWh.id,
          itemId: input.itemId,
          inventoryScope: 'OWNED',
          movementType: 'TRANSFER_IN',
          direction: 'IN',
          qty: input.qty,
          unitCost: effUnit,
          totalCost: costTotal,
          fifoCostTotal,
          valuationMethod: 'MWAC+FIFO',
          balanceQtyAfter: toQtyAfter,
          avgCostAfter: toAvgAfter,
          idempotencyKey: `${input.idempotencyKey}:in`,
          referenceNo: input.referenceNo ?? '',
          notes: input.notes ?? '',
          createdBy: ctx.actorUid,
        },
      });

      await this.syncItemOwnedAggregatesTx(tx, ctx.companyId, input.itemId);

      return {
        outMovementId: outMove.id,
        inMovementId: inMove.id,
        fromQtyAfter,
        toQtyAfter,
        fifoCostTotal,
      };
    });
  }

  // ============================================================================
  // FARMER CONSIGNMENT TRUST STOCK (مخزون الأمانات - 100% SEPARATE FROM OWNED)
  // ============================================================================

  async createConsignmentLot(ctx: RepositoryContext, input: ConsignmentLotCreateInput) {
    if (!input.supplierId) {
      throw new ConsignmentIsolationError('يجب تحديد المزارع المالك لبضاعة الأمانة.');
    }
    if (input.receivedQty <= 0) {
      throw new ConsignmentIsolationError('الكمية المستلمة للأمانة يجب أن تكون أكبر من صفر.');
    }

    return withDbTransaction(this.prisma, async (tx) => {
      const warehouse = await tx.inventoryWarehouse.findUnique({ where: { id: input.warehouseId } });
      if (!warehouse) throw new ConsignmentIsolationError('المستودع غير موجود.');
      assertTenantScope(ctx.companyId, warehouse.companyId, ctx.branchId, warehouse.branchId);

      const supplier = await tx.farmerSupplier.findUnique({ where: { id: input.supplierId } });
      if (!supplier || supplier.isDeleted) throw new ConsignmentIsolationError('المزارع المالك غير موجود.');
      assertTenantScope(ctx.companyId, supplier.companyId);

      const item = await tx.produceItem.findUnique({ where: { id: input.itemId } });
      if (!item || item.isDeleted) throw new ConsignmentIsolationError('الصنف غير موجود.');
      assertTenantScope(ctx.companyId, item.companyId);

      const lot = await tx.consignmentStockLot.create({
        data: {
          id: `cslot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          companyId: ctx.companyId,
          branchId: warehouse.branchId,
          warehouseId: warehouse.id,
          supplierId: supplier.id,
          itemId: item.id,
          invoiceId: input.invoiceId ?? null,
          inventoryScope: 'CONSIGNMENT',
          lotCode: input.lotCode,
          receivedDate: input.receivedDate,
          receivedQty: input.receivedQty,
          soldQty: 0,
          returnedQty: 0,
          damagedQty: 0,
          remainingQty: input.receivedQty,
          commissionRate: input.commissionRate,
          status: 'open',
          createdBy: ctx.actorUid,
        },
      });

      await tx.consignmentStockMovement.create({
        data: {
          id: `csm-rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          companyId: ctx.companyId,
          branchId: warehouse.branchId,
          lotId: lot.id,
          warehouseId: warehouse.id,
          supplierId: supplier.id,
          itemId: item.id,
          invoiceId: input.invoiceId ?? null,
          inventoryScope: 'CONSIGNMENT',
          movementType: 'RECEIPT_FROM_FARMER',
          qty: input.receivedQty,
          remainingAfter: input.receivedQty,
          idempotencyKey: `lot-open:${lot.id}`,
          notes: `استلام إرسالية أمانة للمزارع ${supplier.name}`,
          createdBy: ctx.actorUid,
        },
      });

      return {
        id: lot.id,
        lotCode: lot.lotCode,
        remainingQty: toNumeric(lot.remainingQty),
      };
    });
  }

  async recordConsignmentSale(ctx: RepositoryContext, input: ConsignmentSaleInput) {
    if (input.qty <= 0 || input.salePrice < 0) {
      throw new ConsignmentIsolationError('الكمية والسعر في بيع الأمانة يجب أن يكونا صالحين.');
    }

    return withDbTransaction(this.prisma, async (tx) => {
      const dup = await tx.consignmentStockMovement.findUnique({
        where: {
          companyId_idempotencyKey: {
            companyId: ctx.companyId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });
      if (dup) {
        return {
          movementId: dup.id,
          lotRemainingAfter: toNumeric(dup.remainingAfter),
          grossAmount: toNumeric(dup.grossAmount),
          commissionAmount: toNumeric(dup.commissionAmount),
          farmerNetDelta: toNumeric(dup.farmerNetDelta),
          deduplicated: true,
        };
      }

      // Row-level pessimistic lock (FOR UPDATE) prevents concurrent overselling
      await tx.$queryRaw`SELECT id FROM "consignment_stock_lots" WHERE id = ${input.lotId} FOR UPDATE`;

      const lot = await tx.consignmentStockLot.findUnique({ where: { id: input.lotId } });
      if (!lot) throw new ConsignmentIsolationError('إرسالية الأمانة غير موجودة.');
      assertTenantScope(ctx.companyId, lot.companyId, ctx.branchId, lot.branchId);
      if (toNumeric(lot.remainingQty) < input.qty) {
        throw new ConsignmentIsolationError(
          `كمية الأمانة المتبقية (${toNumeric(lot.remainingQty)}) في الإرسالية ${lot.lotCode} لا تكفي لبيع (${input.qty}).`
        );
      }

      const grossDec = roundMoneyDec(mulDec(input.qty, input.salePrice), 2);
      const commissionDec = roundMoneyDec(
        mulDec(grossDec, lot.commissionRate).dividedBy(100),
        2
      );
      const farmerNetDeltaDec = roundMoneyDec(grossDec.minus(commissionDec), 2);
      const grossAmount = grossDec.toNumber();
      const commissionAmount = commissionDec.toNumber();
      const farmerNetDelta = farmerNetDeltaDec.toNumber();

      const nextSold = roundMoney(addDec(lot.soldQty, input.qty), 4);
      const nextRemaining = roundMoney(
        subDec(subDec(subDec(lot.receivedQty, nextSold), lot.returnedQty), lot.damagedQty),
        4
      );

      await tx.consignmentStockLot.update({
        where: { id: lot.id },
        data: {
          soldQty: nextSold,
          remainingQty: nextRemaining,
          grossSalesAmount: roundMoney(addDec(lot.grossSalesAmount, grossDec), 2),
          commissionEarned: roundMoney(addDec(lot.commissionEarned, commissionDec), 2),
          farmerNetPayable: roundMoney(addDec(lot.farmerNetPayable, farmerNetDeltaDec), 2),
          status: nextRemaining <= 0 ? 'closed' : 'partial',
        },
      });

      const movement = await tx.consignmentStockMovement.create({
        data: {
          id: `csm-sale-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          companyId: ctx.companyId,
          branchId: lot.branchId,
          lotId: lot.id,
          warehouseId: lot.warehouseId,
          supplierId: lot.supplierId,
          itemId: lot.itemId,
          invoiceId: input.invoiceId ?? lot.invoiceId,
          inventoryScope: 'CONSIGNMENT',
          movementType: 'CONSIGNMENT_SALE',
          qty: input.qty,
          salePrice: input.salePrice,
          grossAmount,
          commissionAmount,
          farmerNetDelta,
          remainingAfter: nextRemaining,
          idempotencyKey: input.idempotencyKey,
          notes: input.notes ?? '',
          createdBy: ctx.actorUid,
        },
      });

      return {
        movementId: movement.id,
        lotRemainingAfter: nextRemaining,
        grossAmount,
        commissionAmount,
        farmerNetDelta,
        deduplicated: false,
      };
    });
  }

  async returnConsignmentToFarmer(ctx: RepositoryContext, input: ConsignmentReturnInput) {
    if (input.qty <= 0) {
      throw new ConsignmentIsolationError('كمية المرتجع للمزارع يجب أن تكون أكبر من صفر.');
    }

    return withDbTransaction(this.prisma, async (tx) => {
      const dup = await tx.consignmentStockMovement.findUnique({
        where: {
          companyId_idempotencyKey: {
            companyId: ctx.companyId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });
      if (dup) {
        return {
          movementId: dup.id,
          lotRemainingAfter: toNumeric(dup.remainingAfter),
          deduplicated: true,
        };
      }

      await tx.$queryRaw`SELECT id FROM "consignment_stock_lots" WHERE id = ${input.lotId} FOR UPDATE`;

      const lot = await tx.consignmentStockLot.findUnique({ where: { id: input.lotId } });
      if (!lot) throw new ConsignmentIsolationError('إرسالية الأمانة غير موجودة.');
      assertTenantScope(ctx.companyId, lot.companyId, ctx.branchId, lot.branchId);
      if (toNumeric(lot.remainingQty) < input.qty) {
        throw new ConsignmentIsolationError('الكمية المتبقية للأمانة أقل من كمية المرتجع للمزارع.');
      }

      const nextReturned = roundMoney(addDec(lot.returnedQty, input.qty), 4);
      const nextRemaining = roundMoney(
        subDec(subDec(subDec(lot.receivedQty, lot.soldQty), nextReturned), lot.damagedQty),
        4
      );

      await tx.consignmentStockLot.update({
        where: { id: lot.id },
        data: {
          returnedQty: nextReturned,
          remainingQty: nextRemaining,
          status: nextRemaining <= 0 ? 'returned' : 'partial',
        },
      });

      const movement = await tx.consignmentStockMovement.create({
        data: {
          id: `csm-ret-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          companyId: ctx.companyId,
          branchId: lot.branchId,
          lotId: lot.id,
          warehouseId: lot.warehouseId,
          supplierId: lot.supplierId,
          itemId: lot.itemId,
          invoiceId: lot.invoiceId,
          inventoryScope: 'CONSIGNMENT',
          movementType: 'RETURN_TO_FARMER',
          qty: input.qty,
          remainingAfter: nextRemaining,
          idempotencyKey: input.idempotencyKey,
          notes: input.notes ?? 'إرجاع متبقي بضاعة أمانة للمزارع المالك',
          createdBy: ctx.actorUid,
        },
      });

      return {
        movementId: movement.id,
        lotRemainingAfter: nextRemaining,
        deduplicated: false,
      };
    });
  }

  async recordConsignmentDamage(ctx: RepositoryContext, input: ConsignmentDamageInput) {
    if (input.qty <= 0) {
      throw new ConsignmentIsolationError('كمية التالف/الفاقد يجب أن تكون أكبر من صفر.');
    }

    return withDbTransaction(this.prisma, async (tx) => {
      const dup = await tx.consignmentStockMovement.findUnique({
        where: {
          companyId_idempotencyKey: {
            companyId: ctx.companyId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });
      if (dup) {
        const currentLot = await tx.consignmentStockLot.findUnique({ where: { id: input.lotId } });
        return {
          movementId: dup.id,
          lotRemainingAfter: toNumeric(dup.remainingAfter),
          damagedQtyAfter: toNumeric(currentLot?.damagedQty),
          deduplicated: true,
        };
      }

      await tx.$queryRaw`SELECT id FROM "consignment_stock_lots" WHERE id = ${input.lotId} FOR UPDATE`;

      const lot = await tx.consignmentStockLot.findUnique({ where: { id: input.lotId } });
      if (!lot) throw new ConsignmentIsolationError('إرسالية الأمانة غير موجودة.');
      assertTenantScope(ctx.companyId, lot.companyId, ctx.branchId, lot.branchId);
      if (toNumeric(lot.remainingQty) < input.qty) {
        throw new ConsignmentIsolationError('الكمية المتبقية للأمانة أقل من كمية التالف المسجلة.');
      }

      const nextDamaged = roundMoney(addDec(lot.damagedQty, input.qty), 4);
      const nextRemaining = roundMoney(
        subDec(subDec(subDec(lot.receivedQty, lot.soldQty), lot.returnedQty), nextDamaged),
        4
      );

      await tx.consignmentStockLot.update({
        where: { id: lot.id },
        data: {
          damagedQty: nextDamaged,
          remainingQty: nextRemaining,
          status: nextRemaining <= 0 ? 'closed' : 'partial',
        },
      });

      const movement = await tx.consignmentStockMovement.create({
        data: {
          id: `csm-dmg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          companyId: ctx.companyId,
          branchId: lot.branchId,
          lotId: lot.id,
          warehouseId: lot.warehouseId,
          supplierId: lot.supplierId,
          itemId: lot.itemId,
          invoiceId: lot.invoiceId,
          inventoryScope: 'CONSIGNMENT',
          movementType: 'CONSIGNMENT_DAMAGE',
          qty: input.qty,
          remainingAfter: nextRemaining,
          idempotencyKey: input.idempotencyKey,
          notes: `${input.reason}${input.notes ? ` — ${input.notes}` : ''}`,
          createdBy: ctx.actorUid,
        },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-csm-dmg-${lot.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'damage_writeoff',
          entityType: 'consignmentLot',
          entityId: lot.id,
          summary: `إثبات تالف أمانة (${input.qty}) في الإرسالية ${lot.lotCode}: ${input.reason}`,
        },
      });

      return {
        movementId: movement.id,
        lotRemainingAfter: nextRemaining,
        damagedQtyAfter: nextDamaged,
        deduplicated: false,
      };
    });
  }

  // ============================================================================
  // FARMER CASH & IN-KIND ADVANCES (سلف المزارعين النقدية والعينية)
  // ============================================================================

  async listFarmerAdvances(ctx: RepositoryContext): Promise<FarmerAdvance[]> {
    const rows = await this.prisma.farmerAdvance.findMany({
      where: { companyId: ctx.companyId, isDeleted: false },
      orderBy: { advanceNo: 'desc' },
    });
    return rows.map(mapFarmerAdvanceRow);
  }

  async createFarmerAdvance(ctx: RepositoryContext, input: FarmerAdvanceInput): Promise<FarmerAdvance> {
    return withDbTransaction(this.prisma, async (tx) => {
      const sup = await tx.farmerSupplier.findUnique({ where: { id: input.supplierId } });
      if (!sup || sup.isDeleted) throw new AccountingInvariantError('المزارع المحدد غير موجود.');
      assertTenantScope(ctx.companyId, sup.companyId);

      let itemName: string | null = null;
      if (input.advanceKind === 'in_kind') {
        if (!input.itemId || !input.qty || input.qty <= 0) {
          throw new AccountingInvariantError('السلفة العينية تتطلب تحديد الصنف والكمية.');
        }
        const item = await tx.produceItem.findUnique({ where: { id: input.itemId } });
        if (!item || item.isDeleted) throw new AccountingInvariantError('الصنف العيني غير موجود.');
        assertTenantScope(ctx.companyId, item.companyId);
        itemName = item.name;
      } else {
        if (!input.cashboxId) {
          throw new AccountingInvariantError('السلفة النقدية تتطلب تحديد الصندوق.');
        }
        const cb = await tx.cashbox.findUnique({ where: { id: input.cashboxId } });
        if (!cb) throw new AccountingInvariantError('الصندوق المحدد غير موجود.');
        assertTenantScope(ctx.companyId, cb.companyId);
      }

      const maxRow = await tx.farmerAdvance.aggregate({
        where: { companyId: ctx.companyId },
        _max: { advanceNo: true },
      });
      const advanceNo = (maxRow._max.advanceNo ?? 900) + 1;
      const id = `adv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

      const created = await tx.farmerAdvance.create({
        data: {
          id,
          companyId: ctx.companyId,
          branchId: ctx.branchId ?? null,
          advanceNo,
          supplierId: sup.id,
          supplierName: sup.name,
          advanceKind: input.advanceKind,
          date: input.date,
          itemId: input.itemId ?? null,
          itemName,
          qty: input.qty ?? null,
          unitCost: input.unitCost ?? null,
          amount: roundMoney(input.amount, 2),
          currencyCode: input.currencyCode || 'YER',
          exchangeRate: input.exchangeRate || 1,
          cashboxId: input.cashboxId ?? null,
          settledAmount: 0,
          status: 'draft',
          notes: input.notes ?? '',
          createdBy: ctx.actorUid,
        },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-adv-crt-${id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'create',
          entityType: 'farmerAdvance',
          entityId: id,
          summary: `إنشاء سلفة مزارع (${input.advanceKind === 'cash' ? 'نقدية' : 'عينية'}) #${advanceNo} للمزارع ${sup.name} بمبلغ ${input.amount}`,
        },
      });

      return mapFarmerAdvanceRow(created);
    });
  }

  async approveAndPostFarmerAdvance(
    ctx: RepositoryContext,
    advanceId: string
  ): Promise<{ advance: FarmerAdvance; journalEntry: JournalEntry; voucher?: Voucher }> {
    return withDbTransaction(this.prisma, async (tx) => {
      const adv = await tx.farmerAdvance.findUnique({ where: { id: advanceId } });
      if (!adv || adv.isDeleted) throw new AccountingInvariantError('السلفة غير موجودة.');
      assertTenantScope(ctx.companyId, adv.companyId);
      if (adv.status !== 'draft') {
        throw new AccountingInvariantError('تم اعتماد وترحيل هذه السلفة مسبقاً.');
      }

      const settings = await tx.systemSetting.findUnique({ where: { companyId: ctx.companyId } });
      if (settings?.enforceClosedPeriod !== false) {
        await assertPeriodOpenInDb(
          tx,
          ctx.companyId,
          adv.date,
          this.hasPermission(ctx, 'override.closed_period')
        );
      }
      this.assertSod(ctx, 'اعتماد وترحيل سلفة مزارع', adv.createdBy, settings?.enforceMakerChecker ?? false);

      const coa = await this.ensureInventoryChartAccountsTx(tx, ctx.companyId);
      const baseAmount = roundMoney(mulDec(adv.amount, adv.exchangeRate), 2);
      let createdVoucher: Voucher | undefined;
      let creditAccount = coa.cashAcc;

      if (adv.advanceKind === 'cash') {
        if (!adv.cashboxId) throw new AccountingInvariantError('الصندوق غير محدد في السلفة النقدية.');
        if (
          settings?.enforceCashboxBalance !== false &&
          !this.hasPermission(ctx, 'override.negative_cashbox')
        ) {
          const cbBalance = await this.getCashboxBalanceInTx(tx, ctx.companyId, adv.cashboxId);
          if (cbBalance < baseAmount) {
            throw new AccountingInvariantError(
              `رصيد الصندوق (${cbBalance.toLocaleString()}) لا يكفي لصرف السلفة (${baseAmount.toLocaleString()}).`
            );
          }
        }
        const cbRow = await tx.cashbox.findUnique({ where: { id: adv.cashboxId } });
        if (cbRow?.chartAccountId) {
          const cbChart = await tx.chartAccount.findUnique({ where: { id: cbRow.chartAccountId } });
          if (cbChart) creditAccount = { id: cbChart.id, code: cbChart.code, name: cbChart.name };
        }
        const maxVch = await tx.voucher.aggregate({ where: { companyId: ctx.companyId }, _max: { voucherNo: true } });
        const vRow = await tx.voucher.create({
          data: {
            id: `v-adv-${adv.id}-${Date.now()}`,
            companyId: ctx.companyId,
            branchId: adv.branchId,
            voucherNo: (maxVch._max.voucherNo ?? 500) + 1,
            type: 'payment',
            partyKind: 'supplier',
            date: adv.date,
            partyId: adv.supplierId,
            partyName: adv.supplierName,
            amount: adv.amount,
            currencyCode: adv.currencyCode,
            exchangeRate: adv.exchangeRate,
            cashboxId: adv.cashboxId,
            notes: `صرف سلفة مزارع #${adv.advanceNo}: ${adv.notes}`,
            status: 'posted',
            isPosted: true,
            createdBy: ctx.actorUid,
            approvedBy: ctx.actorName,
            postedBy: ctx.actorUid,
          },
        });
        createdVoucher = mapVoucherRow(vRow);
      } else {
        // In-kind advance: consume from Agency Owned Inventory inside transaction (never consignment!)
        creditAccount = coa.inventoryAcc;
        const itemId = adv.itemId!;
        const qtyNum = toNumeric(adv.qty);
        const wh = await tx.inventoryWarehouse.findFirst({
          where: { companyId: ctx.companyId, isActive: true },
          orderBy: { code: 'asc' },
        });
        if (!wh) throw new InventoryInvariantError('لا يوجد مستودع مملوك نشط لصرف السلفة العينية.');

        await tx.$queryRaw`
          SELECT id FROM "owned_inventory_balances"
          WHERE "companyId" = ${ctx.companyId} AND "warehouseId" = ${wh.id} AND "itemId" = ${itemId}
          FOR UPDATE
        `;
        await tx.$queryRaw`
          SELECT id FROM "owned_inventory_cost_layers"
          WHERE "companyId" = ${ctx.companyId} AND "warehouseId" = ${wh.id} AND "itemId" = ${itemId} AND "remainingQty" > 0
          FOR UPDATE
        `;

        const bal = await tx.ownedInventoryBalance.findUnique({
          where: {
            companyId_warehouseId_itemId: {
              companyId: ctx.companyId,
              warehouseId: wh.id,
              itemId,
            },
          },
        });
        const curQty = toNumeric(bal?.qtyOnHand);
        const curAvg = toNumeric(bal?.avgCost);
        if (!wh.allowNegativeStock && curQty < qtyNum) {
          throw new InventoryInvariantError(
            `رصيد المخزون المملوك للصنف (${adv.itemName}) لا يكفي لصرف سلفة عينية (${qtyNum}).`
          );
        }

        const layers = await tx.ownedInventoryCostLayer.findMany({
          where: { companyId: ctx.companyId, warehouseId: wh.id, itemId, remainingQty: { gt: 0 } },
          orderBy: [{ receivedDate: 'asc' }, { createdAt: 'asc' }],
        });
        let left = dec(qtyNum);
        let fifoCost = dec(0);
        for (const l of layers) {
          if (left.lte(0)) break;
          const avail = dec(l.remainingQty);
          const take = Decimal.min(left, avail);
          fifoCost = fifoCost.plus(take.times(dec(l.unitCost)));
          await tx.ownedInventoryCostLayer.update({
            where: { id: l.id },
            data: { remainingQty: avail.minus(take).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toNumber() },
          });
          left = left.minus(take);
        }
        const nextQty = roundMoney(subDec(curQty, qtyNum), 4);
        const nextVal = roundMoney(Decimal.max(0, subDec(bal?.totalCostValue ?? 0, baseAmount)), 2);
        await tx.ownedInventoryBalance.update({
          where: { id: bal!.id },
          data: { qtyOnHand: nextQty, totalCostValue: nextVal, avgCost: nextQty > 0 ? curAvg : 0 },
        });
        await this.syncItemOwnedAggregatesTx(tx, ctx.companyId, itemId);

        await tx.ownedInventoryMovement.create({
          data: {
            id: `oim-adv-${adv.id}`,
            companyId: ctx.companyId,
            branchId: wh.branchId,
            warehouseId: wh.id,
            itemId,
            inventoryScope: 'OWNED',
            movementType: 'OWNED_SALE_OUT',
            direction: 'OUT',
            qty: qtyNum,
            unitCost: toNumeric(adv.unitCost) || curAvg,
            totalCost: baseAmount,
            fifoCostTotal: roundMoney(fifoCost, 2),
            valuationMethod: 'MWAC+FIFO',
            balanceQtyAfter: nextQty,
            avgCostAfter: curAvg,
            idempotencyKey: `adv-inkind:${adv.id}`,
            referenceNo: `ADV-${adv.advanceNo}`,
            notes: `صرف سلفة عينية للمزارع ${adv.supplierName}`,
            createdBy: ctx.actorUid,
          },
        });
      }

      const je = await this.postSystemJournalTx(tx, ctx, {
        idPrefix: 'je-adv',
        date: adv.date,
        type: 'سلفة مزارع',
        reference: `ADV-${adv.advanceNo}`,
        description: `إثبات سلفة ${adv.advanceKind === 'cash' ? 'نقدية' : 'عينية'} للمزارع ${adv.supplierName}`,
        sourceType: 'farmer_advance',
        sourceId: adv.id,
        sourceRefKey: `advance:${adv.id}`,
        lines: [
          {
            accountId: coa.advancesAcc.id,
            accountCode: coa.advancesAcc.code,
            accountName: coa.advancesAcc.name,
            partyKind: 'supplier',
            partyId: adv.supplierId,
            partyName: adv.supplierName,
            debit: baseAmount,
            credit: 0,
            description: `سلفة على حساب المزارع ${adv.supplierName}`,
          },
          {
            accountId: creditAccount.id,
            accountCode: creditAccount.code,
            accountName: creditAccount.name,
            partyKind: 'none',
            debit: 0,
            credit: baseAmount,
            description: adv.advanceKind === 'cash' ? 'صرف نقدي من الصندوق' : `صرف عيني (${adv.itemName}) من المخزون المملوك`,
          },
        ],
      });

      const updatedAdv = await tx.farmerAdvance.update({
        where: { id: adv.id },
        data: {
          status: 'posted',
          journalEntryId: je.id,
          approvedBy: ctx.actorName,
          postedBy: ctx.actorUid,
          version: adv.version + 1,
        },
      });

      await tx.auditLog.create({
        data: {
          id: `aud-adv-post-${adv.id}-${Date.now()}`,
          companyId: ctx.companyId,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'post',
          entityType: 'farmerAdvance',
          entityId: adv.id,
          summary: `ترحيل سلفة مزارع #${adv.advanceNo} للمزارع ${adv.supplierName} بمبلغ ${baseAmount}`,
        },
      });

      return { advance: mapFarmerAdvanceRow(updatedAdv), journalEntry: je, voucher: createdVoucher };
    });
  }

  // ============================================================================
  // OFFLINE SYNC REPLAY, CONFLICT DETECTION & AUDIT LOGGING
  // ============================================================================

  async listSyncAuditLogs(ctx: RepositoryContext): Promise<SyncAuditLogRecord[]> {
    const rows = await this.prisma.syncAuditLog.findMany({
      where: { companyId: ctx.companyId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.map(mapSyncAuditLogRow);
  }

  async replaySyncOperations(
    ctx: RepositoryContext,
    operations: SyncReplayOperationInput[]
  ): Promise<{ results: SyncReplayResultItem[] }> {
    const results: SyncReplayResultItem[] = [];

    for (const op of operations) {
      const alreadyApplied = await this.prisma.syncAuditLog.findFirst({
        where: {
          companyId: ctx.companyId,
          operationId: op.idempotencyKey,
          status: 'applied',
        },
      });
      if (alreadyApplied) {
        results.push({
          id: op.id,
          entityType: op.entityType,
          entityId: op.entityId,
          status: 'deduplicated',
          serverVersion: alreadyApplied.serverVersion ?? undefined,
        });
        continue;
      }

      try {
        if (op.entityType === 'invoice') {
          if (op.actionType === 'upsert') {
            const existing = await this.prisma.consignmentInvoice.findUnique({ where: { id: op.entityId } });
            if (
              existing &&
              op.expectedVersion !== undefined &&
              existing.version !== op.expectedVersion &&
              !op.forceRebase
            ) {
              await this.prisma.syncAuditLog.create({
                data: {
                  id: `slog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  companyId: ctx.companyId,
                  operationId: op.idempotencyKey,
                  entityType: op.entityType,
                  entityId: op.entityId,
                  actionType: op.actionType,
                  status: 'conflict',
                  expectedVersion: op.expectedVersion,
                  serverVersion: existing.version,
                  details: `تعارض إصدار فاتورة: المتوقع v${op.expectedVersion} مقابل الخادم v${existing.version}`,
                  actorUid: ctx.actorUid,
                },
              });
              results.push({
                id: op.id,
                entityType: op.entityType,
                entityId: op.entityId,
                status: 'conflict',
                expectedVersion: op.expectedVersion,
                serverVersion: existing.version,
                error: `تعارض إصدار على الخادم (v${existing.version})`,
              });
              continue;
            }
            const payload = op.payload as unknown as ConsignmentInvoice;
            if (op.forceRebase && existing) {
              payload.version = existing.version;
            }
            const res = await this.saveInvoice(ctx, payload);
            await this.prisma.syncAuditLog.create({
              data: {
                id: `slog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                companyId: ctx.companyId,
                operationId: op.idempotencyKey,
                entityType: op.entityType,
                entityId: op.entityId,
                actionType: op.actionType,
                status: 'applied',
                expectedVersion: op.expectedVersion ?? null,
                serverVersion: res.invoice.version ?? 1,
                details: op.summary || `مزامنة فاتورة #${res.invoice.refNo}`,
                actorUid: ctx.actorUid,
              },
            });
            results.push({
              id: op.id,
              entityType: op.entityType,
              entityId: op.entityId,
              status: 'applied',
              serverVersion: res.invoice.version ?? 1,
            });
          } else {
            await this.softDeleteInvoice(ctx, op.entityId, op.summary || 'حذف من المزامنة');
            await this.prisma.syncAuditLog.create({
              data: {
                id: `slog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                companyId: ctx.companyId,
                operationId: op.idempotencyKey,
                entityType: op.entityType,
                entityId: op.entityId,
                actionType: op.actionType,
                status: 'applied',
                details: op.summary || 'حذف فاتورة عبر المزامنة',
                actorUid: ctx.actorUid,
              },
            });
            results.push({ id: op.id, entityType: op.entityType, entityId: op.entityId, status: 'applied' });
          }
        } else if (op.entityType === 'supplier') {
          if (op.actionType === 'upsert') {
            await this.upsertSupplier(ctx, op.payload as unknown as FarmerSupplier);
          } else {
            await this.softDeleteSupplier(ctx, op.entityId);
          }
          await this.prisma.syncAuditLog.create({
            data: {
              id: `slog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              companyId: ctx.companyId,
              operationId: op.idempotencyKey,
              entityType: op.entityType,
              entityId: op.entityId,
              actionType: op.actionType,
              status: 'applied',
              details: op.summary || 'مزامنة مورد',
              actorUid: ctx.actorUid,
            },
          });
          results.push({ id: op.id, entityType: op.entityType, entityId: op.entityId, status: 'applied' });
        } else if (op.entityType === 'customer') {
          if (op.actionType === 'upsert') {
            await this.upsertCustomer(ctx, op.payload as unknown as CreditCustomer);
          } else {
            await this.softDeleteCustomer(ctx, op.entityId);
          }
          await this.prisma.syncAuditLog.create({
            data: {
              id: `slog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              companyId: ctx.companyId,
              operationId: op.idempotencyKey,
              entityType: op.entityType,
              entityId: op.entityId,
              actionType: op.actionType,
              status: 'applied',
              details: op.summary || 'مزامنة عميل',
              actorUid: ctx.actorUid,
            },
          });
          results.push({ id: op.id, entityType: op.entityType, entityId: op.entityId, status: 'applied' });
        } else if (op.entityType === 'broker') {
          if (op.actionType === 'upsert') {
            await this.upsertBroker(ctx, op.payload as unknown as BrokerEmployee);
          } else {
            await this.softDeleteBroker(ctx, op.entityId);
          }
          await this.prisma.syncAuditLog.create({
            data: {
              id: `slog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              companyId: ctx.companyId,
              operationId: op.idempotencyKey,
              entityType: op.entityType,
              entityId: op.entityId,
              actionType: op.actionType,
              status: 'applied',
              details: op.summary || 'مزامنة دلال',
              actorUid: ctx.actorUid,
            },
          });
          results.push({ id: op.id, entityType: op.entityType, entityId: op.entityId, status: 'applied' });
        } else if (op.entityType === 'item') {
          if (op.actionType === 'upsert') {
            await this.upsertItem(ctx, op.payload as unknown as ProduceItem);
          } else {
            await this.softDeleteItem(ctx, op.entityId);
          }
          await this.prisma.syncAuditLog.create({
            data: {
              id: `slog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              companyId: ctx.companyId,
              operationId: op.idempotencyKey,
              entityType: op.entityType,
              entityId: op.entityId,
              actionType: op.actionType,
              status: 'applied',
              details: op.summary || 'مزامنة صنف',
              actorUid: ctx.actorUid,
            },
          });
          results.push({ id: op.id, entityType: op.entityType, entityId: op.entityId, status: 'applied' });
        } else if (op.entityType === 'unit') {
          if (op.actionType === 'upsert') {
            await this.upsertUnit(ctx, op.payload as unknown as MeasureUnit);
          } else {
            await this.softDeleteUnit(ctx, op.entityId);
          }
          await this.prisma.syncAuditLog.create({
            data: {
              id: `slog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              companyId: ctx.companyId,
              operationId: op.idempotencyKey,
              entityType: op.entityType,
              entityId: op.entityId,
              actionType: op.actionType,
              status: 'applied',
              details: op.summary || 'مزامنة وحدة',
              actorUid: ctx.actorUid,
            },
          });
          results.push({ id: op.id, entityType: op.entityType, entityId: op.entityId, status: 'applied' });
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Sync failed';
        await this.prisma.syncAuditLog.create({
          data: {
            id: `slog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            companyId: ctx.companyId,
            operationId: op.idempotencyKey,
            entityType: op.entityType,
            entityId: op.entityId,
            actionType: op.actionType,
            status: 'failed',
            expectedVersion: op.expectedVersion ?? null,
            details: msg,
            actorUid: ctx.actorUid,
          },
        });
        results.push({
          id: op.id,
          entityType: op.entityType,
          entityId: op.entityId,
          status: 'failed',
          error: msg,
        });
      }
    }

    return { results };
  }

  // ============================================================================
  // REAL AUTHORITATIVE POSTGRESQL BACKUP EXPORT & TRANSACTIONAL RESTORE
  // ============================================================================

  async saveEncryptedBackupRecord(
    ctx: RepositoryContext,
    snap: BackupSnapshot & { encryptedPayload: string }
  ): Promise<BackupSnapshot> {
    await this.prisma.backupSnapshot.upsert({
      where: { id: snap.id },
      update: {
        checksum: snap.checksum,
        sizeBytes: snap.sizeBytes,
        encryptedPayload: snap.encryptedPayload,
        isEncrypted: true,
        algorithm: 'aes-256-gcm',
        counts: snap.counts,
      },
      create: {
        id: snap.id,
        companyId: ctx.companyId,
        name: snap.name,
        createdAt: snap.createdAt,
        createdBy: snap.createdBy,
        sizeBytes: snap.sizeBytes,
        checksum: snap.checksum,
        isEncrypted: true,
        algorithm: 'aes-256-gcm',
        encryptedPayload: snap.encryptedPayload,
        counts: snap.counts,
      },
    });
    return {
      id: snap.id,
      name: snap.name,
      createdAt: snap.createdAt,
      createdBy: snap.createdBy,
      sizeBytes: snap.sizeBytes,
      checksum: snap.checksum,
      counts: snap.counts,
    };
  }

  async getBackupSnapshotDownload(
    ctx: RepositoryContext,
    backupId: string
  ): Promise<{ snapshot: BackupSnapshot; backupFileContent: string }> {
    const row = await this.prisma.backupSnapshot.findUnique({ where: { id: backupId } });
    if (!row) throw new AccountingInvariantError('النسخة الاحتياطية غير موجودة.');
    assertTenantScope(ctx.companyId, row.companyId);
    const snapshot = mapBackupRow(row);
    const encryptedEnvelope = row.encryptedPayload ? JSON.parse(row.encryptedPayload) : null;
    const backupFileContent = JSON.stringify({
      app: 'FARMER TRUST ERP',
      schemaVersion: 3,
      companyId: row.companyId,
      exportedAt: row.createdAt,
      checksum: row.checksum,
      encryptedEnvelope,
      counts: snapshot.counts,
    });
    return { snapshot, backupFileContent };
  }

  async runAutoBackupIfDue(
    companyId: string,
    options?: { force?: boolean; now?: Date; actorEmail?: string }
  ): Promise<{
    executed: boolean;
    snapshot?: BackupSnapshot;
    prunedCount: number;
    reason: string;
  }> {
    const now = options?.now ?? new Date();
    const setting = await this.prisma.systemSetting.findUnique({ where: { companyId } });
    if (!setting) {
      return { executed: false, prunedCount: 0, reason: 'settings_missing' };
    }

    if (!options?.force) {
      if (!setting.autoBackupEnabled) {
        return { executed: false, prunedCount: 0, reason: 'auto_backup_disabled' };
      }
      const intervalHours = Math.max(1, setting.autoBackupIntervalHours || 24);
      const intervalMs = intervalHours * 3600 * 1000;
      if (setting.lastAutoBackupAt) {
        const lastMs = Date.parse(setting.lastAutoBackupAt);
        if (!Number.isNaN(lastMs) && now.getTime() - lastMs < intervalMs) {
          return { executed: false, prunedCount: 0, reason: 'interval_not_elapsed' };
        }
      }
      const [hhStr, mmStr] = (setting.autoBackupTime || '02:00').split(':');
      const targetMinutes = (Number(hhStr) || 0) * 60 + (Number(mmStr) || 0);
      const nowMinutes = now.getHours() * 60 + now.getMinutes();
      if (!setting.lastAutoBackupAt && intervalHours >= 24 && nowMinutes < targetMinutes) {
        return { executed: false, prunedCount: 0, reason: 'scheduled_time_not_reached' };
      }
    }

    const actorEmail = options?.actorEmail || 'auto-scheduler@system.local';
    const ctx: RepositoryContext = {
      companyId,
      actorUid: 'system-scheduler',
      actorName: 'المجدول الآلي للنسخ الاحتياطي',
      actorRole: 'super_admin',
    };

    const resolvedData = await this.exportCompanyBackupSnapshot(ctx);
    const plaintext = JSON.stringify(resolvedData);
    const encryptedEnvelope = encryptPayloadAes256Gcm(plaintext);
    const stamp = now.toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const backupId = `bak-auto-${now.getTime()}-${Math.random().toString(36).slice(2, 5)}`;
    const snapName = `AutoBackup-${stamp}.json`;
    const counts = {
      invoices: Array.isArray(resolvedData.invoices) ? resolvedData.invoices.length : 0,
      suppliers: Array.isArray(resolvedData.suppliers) ? resolvedData.suppliers.length : 0,
      customers: Array.isArray(resolvedData.customers) ? resolvedData.customers.length : 0,
      vouchers: Array.isArray(resolvedData.vouchers) ? resolvedData.vouchers.length : 0,
      journalEntries: Array.isArray(resolvedData.journalEntries) ? resolvedData.journalEntries.length : 0,
      settlements: Array.isArray(resolvedData.settlements) ? resolvedData.settlements.length : 0,
    };
    const envelopeStr = JSON.stringify({
      app: 'FARMER TRUST ERP',
      schemaVersion: 3,
      companyId,
      exportedAt: now.toISOString(),
      checksum: encryptedEnvelope.plaintextSha256,
      encryptedEnvelope,
      counts,
    });

    const saved = await this.saveEncryptedBackupRecord(ctx, {
      id: backupId,
      name: snapName,
      createdAt: now.toISOString(),
      createdBy: actorEmail,
      sizeBytes: Buffer.byteLength(envelopeStr, 'utf8'),
      checksum: encryptedEnvelope.plaintextSha256,
      counts,
      encryptedPayload: JSON.stringify(encryptedEnvelope),
    });

    await this.prisma.systemSetting.update({
      where: { companyId },
      data: { lastAutoBackupAt: now.toISOString() },
    });

    const retention = Math.max(1, setting.autoBackupRetentionCount || 10);
    const allAutoBackups = await this.prisma.backupSnapshot.findMany({
      where: { companyId, id: { startsWith: 'bak-auto-' } },
      orderBy: { createdAt: 'desc' },
    });
    let prunedCount = 0;
    if (allAutoBackups.length > retention) {
      const toDelete = allAutoBackups.slice(retention).map((b) => b.id);
      const delRes = await this.prisma.backupSnapshot.deleteMany({
        where: { id: { in: toDelete } },
      });
      prunedCount = delRes.count;
    }

    await this.prisma.auditLog.create({
      data: {
        id: `aud-autobak-${now.getTime()}`,
        companyId,
        actorUid: ctx.actorUid,
        actorName: ctx.actorName,
        actorRole: ctx.actorRole,
        action: 'auto_backup',
        entityType: 'backup',
        entityId: saved.id,
        summary: `نسخ احتياطي آلي مجدول: ${saved.name}${prunedCount > 0 ? ` (تدوير وحذف ${prunedCount} نسخة أقدم)` : ''}`,
      },
    });

    return { executed: true, snapshot: saved, prunedCount, reason: 'completed' };
  }

  async exportCompanyBackupSnapshot(ctx: RepositoryContext): Promise<Record<string, unknown>> {
    const cid = ctx.companyId;
    const [
      company,
      branches,
      centers,
      fiscalYears,
      periods,
      roles,
      supplierGroups,
      customerGroups,
      accountGroups,
      suppliers,
      customers,
      brokers,
      produceItems,
      measureUnits,
      currencies,
      chartAccounts,
      cashboxes,
      cashboxSessions,
      cashboxTransfers,
      invoices,
      vouchers,
      journalEntries,
      settlements,
      postingTemplates,
      warehouses,
      ownedBalances,
      ownedCostLayers,
      ownedMovements,
      consignmentLots,
      consignmentMovements,
      farmerAdvances,
      settings,
    ] = await Promise.all([
      this.prisma.company.findUnique({ where: { id: cid } }),
      this.prisma.branch.findMany({ where: { companyId: cid }, orderBy: { code: 'asc' } }),
      this.prisma.marketingCenter.findMany({ where: { companyId: cid }, orderBy: { code: 'asc' } }),
      this.prisma.fiscalYear.findMany({ where: { companyId: cid }, orderBy: { startDate: 'asc' } }),
      this.prisma.accountingPeriod.findMany({ where: { companyId: cid }, orderBy: { monthIndex: 'asc' } }),
      this.prisma.roleDefinition.findMany({ where: { companyId: cid } }),
      this.prisma.supplierGroup.findMany({ where: { companyId: cid } }),
      this.prisma.customerGroup.findMany({ where: { companyId: cid } }),
      this.prisma.accountGroup.findMany({ where: { companyId: cid } }),
      this.prisma.farmerSupplier.findMany({ where: { companyId: cid } }),
      this.prisma.creditCustomer.findMany({ where: { companyId: cid } }),
      this.prisma.brokerEmployee.findMany({ where: { companyId: cid } }),
      this.prisma.produceItem.findMany({ where: { companyId: cid } }),
      this.prisma.measureUnit.findMany({ where: { companyId: cid } }),
      this.prisma.currency.findMany({ where: { companyId: cid } }),
      this.prisma.chartAccount.findMany({ where: { companyId: cid } }),
      this.prisma.cashbox.findMany({ where: { companyId: cid } }),
      this.prisma.cashboxSession.findMany({ where: { companyId: cid } }),
      this.prisma.cashboxTransfer.findMany({ where: { companyId: cid } }),
      this.prisma.consignmentInvoice.findMany({
        where: { companyId: cid },
        include: { cashSales: { orderBy: { lineOrder: 'asc' } }, creditSales: { orderBy: { lineOrder: 'asc' } } },
      }),
      this.prisma.voucher.findMany({ where: { companyId: cid } }),
      this.prisma.journalEntry.findMany({ where: { companyId: cid }, include: { lines: true } }),
      this.prisma.farmerSettlement.findMany({ where: { companyId: cid }, include: { allocations: true } }),
      this.prisma.postingTemplate.findMany({ where: { companyId: cid } }),
      this.prisma.inventoryWarehouse.findMany({ where: { companyId: cid } }),
      this.prisma.ownedInventoryBalance.findMany({ where: { companyId: cid } }),
      this.prisma.ownedInventoryCostLayer.findMany({ where: { companyId: cid } }),
      this.prisma.ownedInventoryMovement.findMany({ where: { companyId: cid } }),
      this.prisma.consignmentStockLot.findMany({ where: { companyId: cid } }),
      this.prisma.consignmentStockMovement.findMany({ where: { companyId: cid } }),
      this.prisma.farmerAdvance.findMany({ where: { companyId: cid } }),
      this.prisma.systemSetting.findUnique({ where: { companyId: cid } }),
    ]);

    return {
      companyId: cid,
      company: company ? mapCompanyRow(company) : undefined,
      branches: branches.map(mapBranchRow),
      centers: centers.map(mapCenterRow),
      fiscalYears: fiscalYears.map(mapFiscalYearRow),
      periods: periods.map(mapPeriodRow),
      roles: roles.map(mapRoleRow),
      supplierGroups: supplierGroups.map(mapSupplierGroupRow),
      customerGroups: customerGroups.map(mapCustomerGroupRow),
      accountGroups: accountGroups.map(mapAccountGroupRow),
      suppliers: suppliers.map(mapSupplierRow),
      customers: customers.map(mapCustomerRow),
      brokers: brokers.map(mapBrokerRow),
      produceItems: produceItems.map(mapItemRow),
      measureUnits: measureUnits.map(mapUnitRow),
      currencies: currencies.map(mapCurrencyRow),
      chartAccounts: chartAccounts.map(mapChartAccountRow),
      cashboxes: cashboxes.map(mapCashboxRow),
      cashboxSessions: cashboxSessions.map(mapCashboxSessionRow),
      cashboxTransfers: cashboxTransfers.map(mapCashboxTransferRow),
      invoices: invoices.map(mapInvoiceRowToDomain),
      vouchers: vouchers.map(mapVoucherRow),
      journalEntries: journalEntries.map(mapJournalRowToDomain),
      settlements: settlements.map(mapSettlementRow),
      postingTemplates: postingTemplates.map(mapPostingTemplateRow),
      warehouses: warehouses.map(mapWarehouseRow),
      ownedBalances: ownedBalances.map(mapOwnedBalanceRow),
      ownedCostLayers: ownedCostLayers.map(mapOwnedCostLayerRow),
      ownedMovements: ownedMovements.map(mapOwnedMovementRow),
      consignmentLots: consignmentLots.map(mapConsignmentLotRow),
      consignmentMovements: consignmentMovements.map(mapConsignmentMovementRow),
      farmerAdvances: farmerAdvances.map(mapFarmerAdvanceRow),
      settings: settings ? mapSystemSettingRow(settings) : undefined,
    };
  }

  async restoreCompanyBackupTransactionally(
    ctx: RepositoryContext,
    restoredData: Record<string, unknown>,
    actorEmail: string
  ) {
    const cid = ctx.companyId;
    if (
      restoredData.companyId &&
      typeof restoredData.companyId === 'string' &&
      restoredData.companyId !== cid
    ) {
      throw new TenantIsolationError('مرفوض: النسخة الاحتياطية تخص شركة أخرى ولا يمكن استعادتها هنا.');
    }

    // 1. Pre-restore safety snapshot saved directly inside PostgreSQL before mutation
    const currentSnapshot = await this.exportCompanyBackupSnapshot(ctx);
    const safetyJson = JSON.stringify(currentSnapshot);
    const safetyEnvelope = encryptPayloadAes256Gcm(safetyJson);
    const safetyBackupId = `bak-prerestore-${Date.now()}`;
    await this.saveEncryptedBackupRecord(ctx, {
      id: safetyBackupId,
      name: `PreRestore-Safety-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`,
      createdAt: new Date().toISOString(),
      createdBy: actorEmail,
      sizeBytes: Buffer.byteLength(safetyJson, 'utf8'),
      checksum: safetyEnvelope.plaintextSha256,
      counts: {
        invoices: Array.isArray(currentSnapshot.invoices) ? currentSnapshot.invoices.length : 0,
        suppliers: Array.isArray(currentSnapshot.suppliers) ? currentSnapshot.suppliers.length : 0,
        customers: Array.isArray(currentSnapshot.customers) ? currentSnapshot.customers.length : 0,
        vouchers: Array.isArray(currentSnapshot.vouchers) ? currentSnapshot.vouchers.length : 0,
        journalEntries: Array.isArray(currentSnapshot.journalEntries)
          ? currentSnapshot.journalEntries.length
          : 0,
        settlements: Array.isArray(currentSnapshot.settlements)
          ? currentSnapshot.settlements.length
          : 0,
      },
      encryptedPayload: JSON.stringify(safetyEnvelope),
    });

    const arr = <T>(key: string): T[] => (Array.isArray(restoredData[key]) ? (restoredData[key] as T[]) : []);

    const branches = arr<Branch>('branches');
    const centers = arr<MarketingCenter>('centers');
    const fiscalYears = arr<{ id: string; code: string; name: string; startDate: string; endDate: string; status: string; isCurrent: boolean }>('fiscalYears');
    const periods = arr<{ id: string; fiscalYearId: string; code: string; name: string; monthIndex: number; startDate: string; endDate: string; status: string }>('periods');
    const supplierGroups = arr<SupplierGroup>('supplierGroups');
    const customerGroups = arr<CustomerGroup>('customerGroups');
    const accountGroups = arr<AccountGroup>('accountGroups');
    const suppliers = arr<FarmerSupplier>('suppliers');
    const customers = arr<CreditCustomer>('customers');
    const brokers = arr<BrokerEmployee>('brokers');
    const produceItems = arr<ProduceItem>('produceItems');
    const measureUnits = arr<MeasureUnit>('measureUnits');
    const currencies = arr<Currency>('currencies');
    const chartAccounts = arr<ChartAccount>('chartAccounts');
    const cashboxes = arr<{ id: string; branchId?: string; name: string; currencyCode: string; openingBalance: number; chartAccountId?: string; isActive?: boolean }>('cashboxes');
    const cashboxSessions = arr<CashboxSession>('cashboxSessions');
    const cashboxTransfers = arr<CashboxTransfer>('cashboxTransfers');
    const invoices = arr<ConsignmentInvoice>('invoices');
    const vouchers = arr<Voucher>('vouchers');
    const journalEntries = arr<JournalEntry>('journalEntries');
    const settlements = arr<FarmerSettlement>('settlements');
    const postingTemplates = arr<{ id: string; code: string; name: string; eventType: string; debitAccountId: string; creditAccountId: string; notes?: string; isActive?: boolean }>('postingTemplates');
    const warehouses = arr<{ id: string; branchId: string; code: string; name: string; allowNegativeStock: boolean; isActive: boolean }>('warehouses');
    const ownedBalances = arr<{ id: string; warehouseId: string; itemId: string; qtyOnHand: number; avgCost: number; totalCostValue: number }>('ownedBalances');
    const ownedCostLayers = arr<{ id: string; warehouseId: string; itemId: string; receiptMovementId: string; receivedDate: string; unitCost: number; originalQty: number; remainingQty: number }>('ownedCostLayers');
    const ownedMovements = arr<{ id: string; branchId: string; warehouseId: string; itemId: string; movementType: string; direction: string; qty: number; unitCost: number; totalCost: number; fifoCostTotal?: number; valuationMethod?: string; balanceQtyAfter: number; avgCostAfter: number; idempotencyKey: string; referenceNo?: string; journalEntryId?: string; notes?: string; createdBy?: string }>('ownedMovements');
    const consignmentLots = arr<{ id: string; branchId: string; warehouseId: string; supplierId: string; itemId: string; invoiceId?: string; lotCode: string; receivedDate: string; receivedQty: number; soldQty: number; returnedQty: number; damagedQty?: number; remainingQty: number; commissionRate: number; grossSalesAmount: number; commissionEarned: number; farmerNetPayable: number; status: string; createdBy?: string }>('consignmentLots');
    const consignmentMovements = arr<{ id: string; branchId: string; lotId: string; warehouseId: string; supplierId: string; itemId: string; invoiceId?: string; settlementId?: string; movementType: string; qty: number; salePrice?: number; grossAmount?: number; commissionAmount?: number; farmerNetDelta?: number; remainingAfter: number; idempotencyKey: string; notes?: string; createdBy?: string }>('consignmentMovements');
    const farmerAdvances = arr<FarmerAdvance>('farmerAdvances');
    const settings = restoredData.settings as SystemSettings | undefined;

    const verification = await withDbTransaction(this.prisma, async (tx) => {
      // Enable transaction-local immutability bypass for atomic backup restore (reverts automatically on commit/rollback)
      await tx.$executeRawUnsafe("SELECT set_config('app.bypass_immutability', 'on', true)");

      // Delete operational tables in strict child->parent FK order
      await tx.syncAuditLog.deleteMany({ where: { companyId: cid } });
      await tx.migrationSyncRecord.deleteMany({ where: { companyId: cid } });
      await tx.recordVersionSnapshot.deleteMany({ where: { companyId: cid } });
      await tx.recycleBinItem.deleteMany({ where: { companyId: cid } });

      await tx.consignmentStockMovement.deleteMany({ where: { companyId: cid } });
      await tx.consignmentStockLot.deleteMany({ where: { companyId: cid } });
      await tx.ownedInventoryCostLayer.deleteMany({ where: { companyId: cid } });
      await tx.ownedInventoryMovement.deleteMany({ where: { companyId: cid } });
      await tx.ownedInventoryBalance.deleteMany({ where: { companyId: cid } });

      await tx.farmerAdvance.deleteMany({ where: { companyId: cid } });
      await tx.settlementAllocation.deleteMany({ where: { companyId: cid } });
      await tx.farmerSettlement.deleteMany({ where: { companyId: cid } });
      await tx.cashboxTransfer.deleteMany({ where: { companyId: cid } });
      await tx.cashboxSession.deleteMany({ where: { companyId: cid } });

      await tx.voucher.deleteMany({ where: { companyId: cid } });

      await tx.cashSaleLine.deleteMany({ where: { companyId: cid } });
      await tx.creditSaleLine.deleteMany({ where: { companyId: cid } });
      await tx.consignmentInvoice.deleteMany({ where: { companyId: cid } });

      await tx.journalEntryLine.deleteMany({ where: { companyId: cid } });
      await tx.journalEntry.deleteMany({ where: { companyId: cid } });

      // Restore master & operational data inside atomic transaction
      await tx.postingTemplate.deleteMany({ where: { companyId: cid } });
        await tx.cashbox.deleteMany({ where: { companyId: cid } });
        await tx.chartAccount.deleteMany({ where: { companyId: cid } });
        await tx.exchangeRateHistory.deleteMany({ where: { companyId: cid } });
        await tx.currency.deleteMany({ where: { companyId: cid } });
        await tx.measureUnit.deleteMany({ where: { companyId: cid } });
        await tx.inventoryWarehouse.deleteMany({ where: { companyId: cid } });
        await tx.produceItem.deleteMany({ where: { companyId: cid } });
        await tx.brokerEmployee.deleteMany({ where: { companyId: cid } });
        await tx.creditCustomer.deleteMany({ where: { companyId: cid } });
        await tx.farmerSupplier.deleteMany({ where: { companyId: cid } });
        await tx.accountGroup.deleteMany({ where: { companyId: cid } });
        await tx.customerGroup.deleteMany({ where: { companyId: cid } });
        await tx.supplierGroup.deleteMany({ where: { companyId: cid } });
        await tx.accountingPeriod.deleteMany({ where: { companyId: cid } });
        await tx.fiscalYear.deleteMany({ where: { companyId: cid } });
        await tx.marketingCenter.deleteMany({ where: { companyId: cid } });

        // Restore Branches (upsert so active user branch FK stays valid)
        for (const br of branches) {
          await tx.branch.upsert({
            where: { id: br.id },
            update: { code: br.code, name: br.name, city: br.city ?? '', phone: br.phone ?? '', isActive: br.isActive !== false },
            create: { id: br.id, companyId: cid, code: br.code, name: br.name, city: br.city ?? '', phone: br.phone ?? '', isActive: br.isActive !== false },
          });
        }

        for (const c of centers) {
          await tx.marketingCenter.create({
            data: { id: c.id, companyId: cid, branchId: c.branchId, code: c.code, name: c.name, commissionRateDefault: c.commissionRateDefault ?? 5, isActive: c.isActive !== false },
          });
        }

        for (const fy of fiscalYears) {
          await tx.fiscalYear.create({
            data: { id: fy.id, companyId: cid, code: fy.code, name: fy.name, startDate: fy.startDate, endDate: fy.endDate, status: fy.status || 'open', isCurrent: Boolean(fy.isCurrent) },
          });
        }

        for (const p of periods) {
          await tx.accountingPeriod.create({
            data: { id: p.id, companyId: cid, fiscalYearId: p.fiscalYearId, code: p.code, name: p.name, monthIndex: p.monthIndex, startDate: p.startDate, endDate: p.endDate, status: p.status || 'open' },
          });
        }

        for (const sg of supplierGroups) {
          await tx.supplierGroup.create({
            data: { id: sg.id, companyId: cid, code: sg.code, name: sg.name, defaultCommissionRate: sg.defaultCommissionRate ?? 5, regionHint: sg.regionHint ?? '', notes: sg.notes ?? '', isActive: sg.isActive !== false, isDeleted: Boolean(sg.isDeleted) },
          });
        }

        for (const cg of customerGroups) {
          await tx.customerGroup.create({
            data: { id: cg.id, companyId: cid, code: cg.code, name: cg.name, defaultCreditLimit: cg.defaultCreditLimit ?? 0, defaultDiscountRate: cg.defaultDiscountRate ?? 0, notes: cg.notes ?? '', isActive: cg.isActive !== false, isDeleted: Boolean(cg.isDeleted) },
          });
        }

        for (const ag of accountGroups) {
          await tx.accountGroup.create({
            data: { id: ag.id, companyId: cid, code: ag.code, name: ag.name, category: ag.category, nature: ag.nature, parentChartAccountId: ag.parentChartAccountId ?? null, notes: ag.notes ?? '', isActive: ag.isActive !== false, isDeleted: Boolean(ag.isDeleted) },
          });
        }

        // Insert chartAccounts parentId null first, then link parents
        for (const ca of chartAccounts) {
          await tx.chartAccount.create({
            data: { id: ca.id, companyId: cid, code: ca.code, name: ca.name, parentId: null, groupId: ca.groupId ?? null, category: ca.category, nature: ca.nature, isGroup: Boolean(ca.isGroup), isSystem: Boolean(ca.isSystem), openingBalance: ca.openingBalance ?? 0, linkedEntity: ca.linkedEntity ?? null },
          });
        }
        for (const ca of chartAccounts) {
          if (ca.parentId) {
            await tx.chartAccount.update({ where: { id: ca.id }, data: { parentId: ca.parentId } });
          }
        }

        for (const cur of currencies) {
          await tx.currency.create({
            data: { id: cur.id, companyId: cid, code: cur.code, name: cur.name, symbol: cur.symbol, fractionName: cur.fractionName ?? '', exchangeRate: cur.exchangeRate ?? 1, isDefault: Boolean(cur.isDefault), isActive: cur.isActive !== false },
          });
        }

        for (const u of measureUnits) {
          await tx.measureUnit.create({
            data: { id: u.id, companyId: cid, code: u.code, name: u.name, symbol: u.symbol ?? '', approxWeightKg: u.approxWeightKg ?? 1, notes: u.notes ?? '', isDeleted: Boolean(u.isDeleted) },
          });
        }

        for (const itm of produceItems) {
          await tx.produceItem.create({
            data: { id: itm.id, companyId: cid, code: itm.code, name: itm.name, category: itm.category ?? 'خضروات', defaultUnit: itm.defaultUnit ?? 'سلة', defaultPrice: itm.defaultPrice ?? 0, subjectToFees: Boolean(itm.subjectToFees), ownedStockQty: itm.ownedStockQty ?? 0, ownedAvgCost: itm.ownedAvgCost ?? 0, notes: itm.notes ?? '', isActive: itm.isActive !== false, isDeleted: Boolean(itm.isDeleted) },
          });
        }

        for (const brk of brokers) {
          await tx.brokerEmployee.create({
            data: { id: brk.id, companyId: cid, code: brk.code, name: brk.name, role: brk.role, phone: brk.phone ?? '', commissionShare: brk.commissionShare ?? 0, openingBalance: brk.openingBalance ?? 0, isDeleted: Boolean(brk.isDeleted) },
          });
        }

        for (const sup of suppliers) {
          await tx.farmerSupplier.create({
            data: { id: sup.id, companyId: cid, branchId: sup.branchId ?? null, groupId: sup.groupId ?? null, code: sup.code, externalRef: sup.externalRef ?? '', name: sup.name, phone: sup.phone ?? '', region: sup.region ?? '', openingBalance: sup.openingBalance ?? 0, isCustomer: Boolean(sup.isCustomer), subjectToFees: Boolean(sup.subjectToFees), feeAmount: sup.feeAmount ?? null, isDeleted: Boolean(sup.isDeleted) },
          });
        }

        for (const cus of customers) {
          await tx.creditCustomer.create({
            data: { id: cus.id, companyId: cid, branchId: cus.branchId ?? null, groupId: cus.groupId ?? null, code: cus.code, name: cus.name, phone: cus.phone ?? '', creditLimit: cus.creditLimit ?? 0, openingBalance: cus.openingBalance ?? 0, subjectToFees: Boolean(cus.subjectToFees), feeAmount: cus.feeAmount ?? null, linkedSupplierId: cus.linkedSupplierId ?? null, isDeleted: Boolean(cus.isDeleted) },
          });
        }

        for (const cb of cashboxes) {
          await tx.cashbox.create({
            data: { id: cb.id, companyId: cid, branchId: cb.branchId ?? null, name: cb.name, currencyCode: cb.currencyCode || 'YER', openingBalance: cb.openingBalance ?? 0, chartAccountId: cb.chartAccountId ?? null, isActive: cb.isActive !== false },
          });
        }

        for (const pt of postingTemplates) {
          await tx.postingTemplate.create({
            data: { id: pt.id, companyId: cid, code: pt.code, name: pt.name, eventType: pt.eventType, debitAccountId: pt.debitAccountId, creditAccountId: pt.creditAccountId, notes: pt.notes ?? '', isActive: pt.isActive !== false },
          });
        }

        for (const wh of warehouses) {
          await tx.inventoryWarehouse.create({
            data: { id: wh.id, companyId: cid, branchId: wh.branchId, code: wh.code, name: wh.name, allowNegativeStock: Boolean(wh.allowNegativeStock), isActive: wh.isActive !== false },
          });
        }

        // Restore JournalEntries (create isPosted:false + lines, then mark isPosted:true)
        for (const je of journalEntries) {
          assertJournalBalanced(je.lines);
          await tx.journalEntry.create({
            data: {
              id: je.id,
              companyId: cid,
              branchId: je.branchId ?? null,
              centerId: je.centerId ?? null,
              periodId: je.periodId ?? null,
              entryNo: je.entryNo,
              date: je.date,
              type: je.type,
              currencyCode: je.currencyCode || 'YER',
              exchangeRate: je.exchangeRate || 1,
              reference: je.reference ?? '',
              description: je.description ?? '',
              isPosted: Boolean(je.isPosted),
              lifecycleStatus: je.lifecycleStatus ?? (je.isPosted ? 'posted' : 'draft'),
              isReversed: Boolean(je.isReversed),
              sourceType: je.sourceType ?? 'manual',
              sourceId: je.sourceId ?? null,
              sourceRefKey: je.sourceRefKey ?? null,
              reversalOfEntryId: je.reversalOfEntryId ?? null,
              reversalEntryId: je.reversalEntryId ?? null,
              createdBy: je.createdBy ?? null,
              reviewedBy: je.reviewedBy ?? null,
              reviewedAt: je.reviewedAt ?? null,
              approvedBy: je.approvedBy ?? null,
              approvedAt: je.approvedAt ?? null,
              postedBy: je.postedBy ?? null,
              postedAt: je.postedAt ?? null,
              version: je.version ?? 1,
              isDeleted: Boolean(je.isDeleted),
              lines: {
                create: je.lines.map((l, idx) => ({
                  id: l.id || `${je.id}-l-${idx + 1}`,
                  companyId: cid,
                  accountId: l.accountId,
                  accountCode: l.accountCode,
                  accountName: l.accountName,
                  partyKind: l.partyKind ?? 'none',
                  partyId: l.partyId ?? null,
                  partyName: l.partyName ?? null,
                  currencyCode: l.currencyCode ?? je.currencyCode ?? 'YER',
                  exchangeRate: l.exchangeRate ?? je.exchangeRate ?? 1,
                  debit: l.debit,
                  credit: l.credit,
                  description: l.description ?? '',
                })),
              },
            },
          });
        }

        for (const inv of invoices) {
          await tx.consignmentInvoice.create({
            data: {
              id: inv.id,
              companyId: cid,
              branchId: inv.branchId ?? null,
              centerId: inv.centerId ?? null,
              fiscalYearId: inv.fiscalYearId ?? null,
              periodId: inv.periodId ?? null,
              refNo: inv.refNo,
              entryNo: inv.entryNo,
              date: inv.date,
              center: inv.center,
              saleType: inv.saleType,
              accountNo: inv.accountNo ?? '',
              externalRef: inv.externalRef ?? '',
              supplierId: inv.supplierId,
              supplierName: inv.supplierName,
              repName: inv.repName ?? '',
              defaultItem: inv.defaultItem ?? '',
              unit: inv.unit ?? '',
              isPending: Boolean(inv.isPending),
              isPosted: Boolean(inv.isPosted),
              lockItem: Boolean(inv.lockItem),
              commissionRate: inv.commissionRate ?? 5,
              applyCommission: Boolean(inv.applyCommission),
              manualCommission: inv.manualCommission ?? null,
              expenseBags: inv.expenses?.bags ?? 0,
              expenseLabor: inv.expenses?.labor ?? 0,
              expenseGate: inv.expenses?.gate ?? 0,
              expenseCashAdvance: inv.expenses?.cashAdvance ?? 0,
              expenseGuard: inv.expenses?.guard ?? 0,
              discounts: inv.discounts ?? 0,
              paid: inv.paid ?? 0,
              driver: inv.driver ?? '',
              notes: inv.notes ?? '',
              cashboxId: inv.cashboxId,
              currencyCode: inv.currencyCode || 'YER',
              exchangeRate: inv.exchangeRate || 1,
              lifecycleStatus: inv.lifecycleStatus ?? (inv.isPosted ? 'posted' : 'draft'),
              inventoryMode: inv.inventoryMode ?? 'consignment',
              settledAmount: inv.settledAmount ?? 0,
              reviewedBy: inv.reviewedBy ?? null,
              reviewedAt: inv.reviewedAt ?? null,
              approvedBy: inv.approvedBy ?? null,
              approvedAt: inv.approvedAt ?? null,
              postedBy: inv.postedBy ?? null,
              postedAt: inv.postedAt ?? null,
              reversedBy: inv.reversedBy ?? null,
              reversedAt: inv.reversedAt ?? null,
              reversalReason: inv.reversalReason ?? null,
              reversalJournalEntryId: inv.reversalJournalEntryId ?? null,
              postedJournalEntryId: inv.postedJournalEntryId ?? null,
              sourceRefKey: inv.sourceRefKey ?? null,
              createdBy: inv.createdBy ?? null,
              updatedBy: inv.updatedBy ?? null,
              version: inv.version ?? 1,
              isDeleted: Boolean(inv.isDeleted),
              cashSales: {
                create: (inv.cashSales ?? []).map((c, idx) => ({
                  id: c.id,
                  companyId: cid,
                  item: c.item ?? '',
                  repName: c.repName ?? '',
                  qty: c.qty,
                  price: c.price,
                  currencyCode: c.currencyCode || 'YER',
                  exchangeRate: c.exchangeRate || 1,
                  date: c.date || inv.date,
                  lineOrder: c.order ?? idx,
                })),
              },
              creditSales: {
                create: (inv.creditSales ?? []).map((c, idx) => ({
                  id: c.id,
                  companyId: cid,
                  item: c.item ?? '',
                  customerId: c.customerId,
                  customerName: c.customerName ?? '',
                  qty: c.qty,
                  price: c.price,
                  fees: c.fees ?? 0,
                  currencyCode: c.currencyCode || 'YER',
                  exchangeRate: c.exchangeRate || 1,
                  date: c.date || inv.date,
                  lineOrder: c.order ?? idx,
                })),
              },
            },
          });
        }

        for (const v of vouchers) {
          await tx.voucher.create({
            data: {
              id: v.id,
              companyId: cid,
              branchId: v.branchId ?? null,
              centerId: v.centerId ?? null,
              periodId: v.periodId ?? null,
              voucherNo: v.voucherNo,
              batchId: v.batchId ?? null,
              type: v.type,
              partyKind: v.partyKind ?? null,
              date: v.date,
              partyId: v.partyId,
              partyName: v.partyName,
              amount: v.amount,
              currencyCode: v.currencyCode || 'YER',
              exchangeRate: v.exchangeRate || 1,
              cashboxId: v.cashboxId,
              notes: v.notes ?? '',
              refInvoiceNo: v.refInvoiceNo ?? null,
              settlementId: v.settlementId ?? null,
              status: v.status ?? (v.isPosted ? 'posted' : 'draft'),
              isPosted: Boolean(v.isPosted),
              createdBy: v.createdBy ?? null,
              approvedBy: v.approvedBy ?? null,
              postedBy: v.postedBy ?? null,
              isDeleted: Boolean(v.isDeleted),
            },
          });
        }

        for (const s of settlements) {
          await tx.farmerSettlement.create({
            data: {
              id: s.id,
              companyId: cid,
              branchId: s.branchId ?? null,
              centerId: s.centerId ?? null,
              settlementNo: s.settlementNo,
              supplierId: s.supplierId,
              supplierName: s.supplierName,
              date: s.date,
              currencyCode: s.currencyCode || 'YER',
              exchangeRate: s.exchangeRate || 1,
              totalAllocated: s.totalAllocated,
              paidAmount: s.paidAmount,
              cashboxId: s.cashboxId,
              paymentMethod: s.paymentMethod || 'cash',
              status: s.status || 'draft',
              voucherId: s.voucherId ?? null,
              journalEntryId: s.journalEntryId ?? null,
              overpayOverrideReason: s.overpayOverrideReason ?? null,
              overpayApprovedBy: s.overpayApprovedBy ?? null,
              notes: s.notes ?? '',
              createdBy: s.createdBy ?? null,
              reviewedBy: s.reviewedBy ?? null,
              reviewedAt: s.reviewedAt ?? null,
              approvedBy: s.approvedBy ?? null,
              approvedAt: s.approvedAt ?? null,
              postedBy: s.postedBy ?? null,
              postedAt: s.postedAt ?? null,
              reversedBy: s.reversedBy ?? null,
              version: s.version ?? 1,
              isDeleted: Boolean(s.isDeleted),
              allocations: {
                create: (s.allocations ?? []).map((a, idx) => ({
                  id: `setal-${s.id}-${idx}`,
                  companyId: cid,
                  invoiceId: a.invoiceId,
                  refNo: a.refNo,
                  date: a.date,
                  invoiceNet: a.invoiceNet,
                  previouslySettled: a.previouslySettled,
                  remainingBefore: a.remainingBefore,
                  allocateAmount: a.allocateAmount,
                })),
              },
            },
          });
        }

        for (const ses of cashboxSessions) {
          await tx.cashboxSession.create({
            data: {
              id: ses.id,
              companyId: cid,
              branchId: ses.branchId ?? null,
              sessionNo: ses.sessionNo,
              cashboxId: ses.cashboxId,
              cashboxName: ses.cashboxName,
              date: ses.date,
              openedAt: ses.openedAt,
              closedAt: ses.closedAt ?? null,
              openedBy: ses.openedBy,
              closedBy: ses.closedBy ?? null,
              openingBalance: ses.openingBalance,
              expectedIn: ses.expectedIn,
              expectedOut: ses.expectedOut,
              expectedBalance: ses.expectedBalance,
              countedBalance: ses.countedBalance ?? null,
              variance: ses.variance,
              status: ses.status,
              varianceJournalEntryId: ses.varianceJournalEntryId ?? null,
              notes: ses.notes ?? '',
            },
          });
        }

        for (const tr of cashboxTransfers) {
          await tx.cashboxTransfer.create({
            data: {
              id: tr.id,
              companyId: cid,
              branchId: tr.branchId ?? null,
              transferNo: tr.transferNo,
              date: tr.date,
              fromCashboxId: tr.fromCashboxId,
              fromCashboxName: tr.fromCashboxName,
              toCashboxId: tr.toCashboxId,
              toCashboxName: tr.toCashboxName,
              amount: tr.amount,
              currencyCode: tr.currencyCode || 'YER',
              exchangeRate: tr.exchangeRate || 1,
              baseAmount: tr.baseAmount,
              status: tr.status || 'posted',
              journalEntryId: tr.journalEntryId ?? null,
              notes: tr.notes ?? '',
              createdBy: tr.createdBy ?? null,
              postedBy: tr.postedBy ?? null,
            },
          });
        }

        for (const ob of ownedBalances) {
          await tx.ownedInventoryBalance.create({
            data: {
              id: ob.id,
              companyId: cid,
              warehouseId: ob.warehouseId,
              itemId: ob.itemId,
              inventoryScope: 'OWNED',
              qtyOnHand: ob.qtyOnHand,
              avgCost: ob.avgCost,
              totalCostValue: ob.totalCostValue,
            },
          });
        }

        for (const cl of ownedCostLayers) {
          await tx.ownedInventoryCostLayer.create({
            data: {
              id: cl.id,
              companyId: cid,
              warehouseId: cl.warehouseId,
              itemId: cl.itemId,
              receiptMovementId: cl.receiptMovementId,
              receivedDate: cl.receivedDate,
              unitCost: cl.unitCost,
              originalQty: cl.originalQty,
              remainingQty: cl.remainingQty,
            },
          });
        }

        for (const om of ownedMovements) {
          await tx.ownedInventoryMovement.create({
            data: {
              id: om.id,
              companyId: cid,
              branchId: om.branchId,
              warehouseId: om.warehouseId,
              itemId: om.itemId,
              inventoryScope: 'OWNED',
              movementType: om.movementType,
              direction: om.direction,
              qty: om.qty,
              unitCost: om.unitCost,
              totalCost: om.totalCost,
              fifoCostTotal: om.fifoCostTotal ?? om.totalCost,
              valuationMethod: om.valuationMethod || 'MWAC+FIFO',
              balanceQtyAfter: om.balanceQtyAfter,
              avgCostAfter: om.avgCostAfter,
              idempotencyKey: om.idempotencyKey,
              referenceNo: om.referenceNo ?? '',
              journalEntryId: om.journalEntryId ?? null,
              notes: om.notes ?? '',
              createdBy: om.createdBy ?? null,
            },
          });
        }

        for (const lot of consignmentLots) {
          await tx.consignmentStockLot.create({
            data: {
              id: lot.id,
              companyId: cid,
              branchId: lot.branchId,
              warehouseId: lot.warehouseId,
              supplierId: lot.supplierId,
              itemId: lot.itemId,
              invoiceId: lot.invoiceId ?? null,
              inventoryScope: 'CONSIGNMENT',
              lotCode: lot.lotCode,
              receivedDate: lot.receivedDate,
              receivedQty: lot.receivedQty,
              soldQty: lot.soldQty,
              returnedQty: lot.returnedQty,
              damagedQty: lot.damagedQty ?? 0,
              remainingQty: lot.remainingQty,
              commissionRate: lot.commissionRate,
              grossSalesAmount: lot.grossSalesAmount,
              commissionEarned: lot.commissionEarned,
              farmerNetPayable: lot.farmerNetPayable,
              status: lot.status,
              createdBy: lot.createdBy ?? null,
            },
          });
        }

        for (const cm of consignmentMovements) {
          await tx.consignmentStockMovement.create({
            data: {
              id: cm.id,
              companyId: cid,
              branchId: cm.branchId,
              lotId: cm.lotId,
              warehouseId: cm.warehouseId,
              supplierId: cm.supplierId,
              itemId: cm.itemId,
              invoiceId: cm.invoiceId ?? null,
              settlementId: cm.settlementId ?? null,
              inventoryScope: 'CONSIGNMENT',
              movementType: cm.movementType,
              qty: cm.qty,
              salePrice: cm.salePrice ?? 0,
              grossAmount: cm.grossAmount ?? 0,
              commissionAmount: cm.commissionAmount ?? 0,
              farmerNetDelta: cm.farmerNetDelta ?? 0,
              remainingAfter: cm.remainingAfter,
              idempotencyKey: cm.idempotencyKey,
              notes: cm.notes ?? '',
              createdBy: cm.createdBy ?? null,
            },
          });
        }

        for (const adv of farmerAdvances) {
          await tx.farmerAdvance.create({
            data: {
              id: adv.id,
              companyId: cid,
              branchId: adv.branchId ?? null,
              advanceNo: adv.advanceNo,
              supplierId: adv.supplierId,
              supplierName: adv.supplierName,
              advanceKind: adv.advanceKind,
              date: adv.date,
              itemId: adv.itemId ?? null,
              itemName: adv.itemName ?? null,
              qty: adv.qty ?? null,
              unitCost: adv.unitCost ?? null,
              amount: adv.amount,
              currencyCode: adv.currencyCode || 'YER',
              exchangeRate: adv.exchangeRate || 1,
              cashboxId: adv.cashboxId ?? null,
              settledAmount: adv.settledAmount ?? 0,
              status: adv.status || 'draft',
              settlementId: adv.settlementId ?? null,
              journalEntryId: adv.journalEntryId ?? null,
              notes: adv.notes ?? '',
              createdBy: adv.createdBy ?? null,
              approvedBy: adv.approvedBy ?? null,
              postedBy: adv.postedBy ?? null,
              version: adv.version ?? 1,
              isDeleted: Boolean(adv.isDeleted),
            },
          });
        }

        if (settings) {
          const normalizedRestoredExp = normalizeExpenseConfigs(
            settings.invoiceExpenseConfigs
          ) as unknown as Prisma.InputJsonValue;
          await tx.systemSetting.upsert({
            where: { companyId: cid },
            update: {
              agencyName: settings.agencyName,
              agencySubtitle: settings.agencySubtitle ?? '',
              agencyPhone: settings.agencyPhone ?? '',
              agencyAddress: settings.agencyAddress ?? '',
              defaultCommissionRate: settings.defaultCommissionRate ?? 5,
              commissionRounding: settings.commissionRounding ?? 'round',
              decimalPlaces: settings.decimalPlaces ?? 2,
              defaultPrintMode: settings.defaultPrintMode ?? 'invoice-photo',
              autoPostVouchers: Boolean(settings.autoPostVouchers),
              enforceClosedPeriod: Boolean(settings.enforceClosedPeriod),
              enforceCashboxBalance: Boolean(settings.enforceCashboxBalance),
              enforceMakerChecker: Boolean(settings.enforceMakerChecker),
              allowOfflineDrafts: Boolean(settings.allowOfflineDrafts),
              operatingMode: settings.operatingMode ?? 'consignment_only',
              autoBackupIntervalHours: settings.autoBackupIntervalHours ?? 24,
              invoicePrefix: settings.invoicePrefix ?? 'INV-',
              voucherPrefix: settings.voucherPrefix ?? 'VCH-',
              settlementPrefix: settings.settlementPrefix ?? 'SET-',
              useFeesInSalesInvoice: settings.useFeesInSalesInvoice !== false,
              allowEditFeesInInvoice: settings.allowEditFeesInInvoice !== false,
              defaultFeeAmount: settings.defaultFeeAmount ?? 100,
              feeCalculationMode: settings.feeCalculationMode ?? 'per_line',
              showDateColumnInSalesGrid: settings.showDateColumnInSalesGrid !== false,
              postInvoiceWithdrawalsAsTotal: Boolean(settings.postInvoiceWithdrawalsAsTotal),
              showCollectorsInCashboxList: Boolean(settings.showCollectorsInCashboxList),
              mainCashboxAccountId: settings.mainCashboxAccountId ?? sid(cid, 'coa-110101'),
              cashShortageAccountId: settings.cashShortageAccountId ?? sid(cid, 'coa-5201'),
              cashSurplusAccountId: settings.cashSurplusAccountId ?? sid(cid, 'coa-4201'),
              autoBackupEnabled: Boolean(settings.autoBackupEnabled),
              autoBackupTime: settings.autoBackupTime ?? '02:00',
              autoBackupRetentionCount: settings.autoBackupRetentionCount ?? 10,
              enterKeyNavigation: Boolean(settings.enterKeyNavigation),
              autoPostOperations: Boolean(settings.autoPostOperations),
              invoiceExpenseConfigs: normalizedRestoredExp,
            },
            create: {
              companyId: cid,
              agencyName: settings.agencyName || 'وكالة أبوبشير الطيري',
              defaultCommissionRate: settings.defaultCommissionRate ?? 5,
              allowEditFeesInInvoice: settings.allowEditFeesInInvoice !== false,
              postInvoiceWithdrawalsAsTotal: Boolean(settings.postInvoiceWithdrawalsAsTotal),
              showCollectorsInCashboxList: Boolean(settings.showCollectorsInCashboxList),
              mainCashboxAccountId: settings.mainCashboxAccountId ?? sid(cid, 'coa-110101'),
              cashShortageAccountId: settings.cashShortageAccountId ?? sid(cid, 'coa-5201'),
              cashSurplusAccountId: settings.cashSurplusAccountId ?? sid(cid, 'coa-4201'),
              autoBackupEnabled: Boolean(settings.autoBackupEnabled),
              autoBackupTime: settings.autoBackupTime ?? '02:00',
              autoBackupRetentionCount: settings.autoBackupRetentionCount ?? 10,
              enterKeyNavigation: Boolean(settings.enterKeyNavigation),
              autoPostOperations: Boolean(settings.autoPostOperations),
              invoiceExpenseConfigs: normalizedRestoredExp,
            },
          });
        }
      // Reset transaction-local immutability bypass explicitly right after restore writes
      await tx.$executeRawUnsafe("SELECT set_config('app.bypass_immutability', '', true)");

      // Post-restore consistency verification inside transaction
      const restoredJeLines = await tx.journalEntryLine.findMany({
        where: { companyId: cid, journalEntry: { isPosted: true, isDeleted: false } },
      });
      let sumDr = dec(0);
      let sumCr = dec(0);
      for (const l of restoredJeLines) {
        const rate = dec(l.exchangeRate, 1);
        sumDr = sumDr.plus(dec(l.debit).times(rate));
        sumCr = sumCr.plus(dec(l.credit).times(rate));
      }
      const totalDebit = roundMoney(sumDr, 2);
      const totalCredit = roundMoney(sumCr, 2);
      const trialBalanceBalanced = sumDr.minus(sumCr).abs().lte(new Decimal('0.05'));
      if (!trialBalanceBalanced) {
        throw new AccountingInvariantError(
          `فشل التحقق بعد الاستعادة: ميزان المراجعة غير متوازن (مدين ${totalDebit} != دائن ${totalCredit}).`
        );
      }

      await tx.auditLog.create({
        data: {
          id: `aud-bak-res-${Date.now()}`,
          companyId: cid,
          actorUid: ctx.actorUid,
          actorName: ctx.actorName,
          actorRole: ctx.actorRole,
          action: 'backup_restore',
          entityType: 'company',
          entityId: cid,
          summary: `استعادة قاعدة البيانات بالكامل من نسخة احتياطية (مع نسخة أمان قبلية ${safetyBackupId})`,
        },
      });

      return {
        trialBalanceBalanced,
        totalDebit,
        totalCredit,
        counts: {
          invoices: invoices.length,
          suppliers: suppliers.length,
          customers: customers.length,
          vouchers: vouchers.length,
          journalEntries: journalEntries.length,
          settlements: settlements.length,
        },
      };
    });

    const workspace = await this.getWorkspaceSnapshot(ctx);
    return {
      safetyBackupId,
      workspace,
      verification,
    };
  }
}
