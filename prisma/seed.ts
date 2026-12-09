import { Prisma, PrismaClient } from '@prisma/client';
import { getPrismaClient } from '../src/db/prisma';
import {
  INITIAL_ACCOUNT_GROUPS,
  INITIAL_BROKERS,
  INITIAL_CASHBOXES,
  INITIAL_CHART_OF_ACCOUNTS,
  INITIAL_CURRENCIES,
  INITIAL_CUSTOMERS,
  INITIAL_CUSTOMER_GROUPS,
  INITIAL_MEASURE_UNITS,
  INITIAL_PRODUCE_ITEMS,
  INITIAL_SUPPLIERS,
  INITIAL_SUPPLIER_GROUPS,
} from '../src/data/seedData';
import {
  INITIAL_ACCOUNTING_PERIODS,
  INITIAL_BRANCHES,
  INITIAL_COMPANIES,
  INITIAL_FISCAL_YEARS,
  INITIAL_MARKETING_CENTERS,
  INITIAL_POSTING_TEMPLATES,
  INITIAL_SYSTEM_SETTINGS,
} from '../src/data/erpSeeds';
import { DEFAULT_ROLES } from '../src/core/rbac';

/**
 * Development-only safe idempotent seed script.
 * Refuses execution in production unless ALLOW_DEV_SEED=true is explicitly set.
 * Never deletes existing rows and never creates hardcoded static admin privileges.
 */
export async function seedDevelopmentDatabase(prismaClient?: PrismaClient): Promise<{
  seeded: boolean;
  companyId: string;
}> {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEV_SEED !== 'true') {
    throw new Error('Blocked: prisma/seed.ts is restricted to development/test environments only.');
  }

  const prisma = prismaClient ?? (await getPrismaClient());
  const companySeed = INITIAL_COMPANIES[0];
  const branchSeed = INITIAL_BRANCHES[0];

  await prisma.company.upsert({
    where: { id: companySeed.id },
    update: {},
    create: {
      id: companySeed.id,
      code: companySeed.code,
      name: companySeed.name,
      legalName: companySeed.legalName,
      taxNumber: companySeed.taxNumber,
      phone: companySeed.phone,
      address: companySeed.address,
      baseCurrencyCode: companySeed.baseCurrencyCode,
      operatingMode: companySeed.operatingMode,
      isDemo: true,
      isActive: true,
    },
  });

  await prisma.branch.upsert({
    where: { id: branchSeed.id },
    update: {},
    create: {
      id: branchSeed.id,
      companyId: companySeed.id,
      code: branchSeed.code,
      name: branchSeed.name,
      city: branchSeed.city,
      phone: branchSeed.phone,
      isActive: true,
    },
  });

  for (const ctr of INITIAL_MARKETING_CENTERS) {
    await prisma.marketingCenter.upsert({
      where: { id: ctr.id },
      update: {},
      create: {
        id: ctr.id,
        companyId: companySeed.id,
        branchId: branchSeed.id,
        code: ctr.code,
        name: ctr.name,
        commissionRateDefault: ctr.commissionRateDefault,
        isActive: ctr.isActive,
      },
    });
  }

  for (const fy of INITIAL_FISCAL_YEARS) {
    await prisma.fiscalYear.upsert({
      where: { id: fy.id },
      update: {},
      create: {
        id: fy.id,
        companyId: companySeed.id,
        code: fy.code,
        name: fy.name,
        startDate: fy.startDate,
        endDate: fy.endDate,
        status: fy.status,
        isCurrent: fy.isCurrent,
      },
    });
  }

  for (const p of INITIAL_ACCOUNTING_PERIODS) {
    await prisma.accountingPeriod.upsert({
      where: { id: p.id },
      update: {},
      create: {
        id: p.id,
        companyId: companySeed.id,
        fiscalYearId: p.fiscalYearId,
        code: p.code,
        name: p.name,
        monthIndex: p.monthIndex,
        startDate: p.startDate,
        endDate: p.endDate,
        status: p.status,
      },
    });
  }

  for (const r of DEFAULT_ROLES) {
    await prisma.roleDefinition.upsert({
      where: { id: `${companySeed.id}-${r.id}` },
      update: {},
      create: {
        id: `${companySeed.id}-${r.id}`,
        companyId: companySeed.id,
        code: r.code,
        nameAr: r.nameAr,
        description: r.description,
        permissions: r.permissions,
        isSystem: r.isSystem,
      },
    });
  }

  for (const g of INITIAL_SUPPLIER_GROUPS) {
    await prisma.supplierGroup.upsert({
      where: { id: g.id },
      update: {},
      create: {
        id: g.id,
        companyId: companySeed.id,
        code: g.code,
        name: g.name,
        defaultCommissionRate: g.defaultCommissionRate,
        regionHint: g.regionHint,
        notes: g.notes,
        isActive: g.isActive,
      },
    });
  }

  for (const g of INITIAL_CUSTOMER_GROUPS) {
    await prisma.customerGroup.upsert({
      where: { id: g.id },
      update: {},
      create: {
        id: g.id,
        companyId: companySeed.id,
        code: g.code,
        name: g.name,
        defaultCreditLimit: g.defaultCreditLimit,
        defaultDiscountRate: g.defaultDiscountRate,
        notes: g.notes,
        isActive: g.isActive,
      },
    });
  }

  for (const g of INITIAL_ACCOUNT_GROUPS) {
    await prisma.accountGroup.upsert({
      where: { id: g.id },
      update: {},
      create: {
        id: g.id,
        companyId: companySeed.id,
        code: g.code,
        name: g.name,
        category: g.category,
        nature: g.nature,
        parentChartAccountId: g.parentChartAccountId ?? null,
        notes: g.notes,
        isActive: g.isActive,
      },
    });
  }

  for (const s of INITIAL_SUPPLIERS) {
    await prisma.farmerSupplier.upsert({
      where: { id: s.id },
      update: {},
      create: {
        id: s.id,
        companyId: companySeed.id,
        branchId: branchSeed.id,
        groupId: s.groupId ?? null,
        code: s.code,
        externalRef: s.externalRef,
        name: s.name,
        phone: s.phone,
        region: s.region,
        openingBalance: s.openingBalance,
      },
    });
  }

  for (const c of INITIAL_CUSTOMERS) {
    await prisma.creditCustomer.upsert({
      where: { id: c.id },
      update: {},
      create: {
        id: c.id,
        companyId: companySeed.id,
        branchId: branchSeed.id,
        groupId: c.groupId ?? null,
        code: c.code,
        name: c.name,
        phone: c.phone,
        creditLimit: c.creditLimit ?? 0,
        openingBalance: c.openingBalance,
      },
    });
  }

  for (const b of INITIAL_BROKERS) {
    await prisma.brokerEmployee.upsert({
      where: { id: b.id },
      update: {},
      create: {
        id: b.id,
        companyId: companySeed.id,
        code: b.code,
        name: b.name,
        role: b.role,
        phone: b.phone,
        commissionShare: b.commissionShare,
        openingBalance: b.openingBalance,
      },
    });
  }

  for (const item of INITIAL_PRODUCE_ITEMS) {
    await prisma.produceItem.upsert({
      where: { id: item.id },
      update: {},
      create: {
        id: item.id,
        companyId: companySeed.id,
        code: item.code,
        name: item.name,
        category: item.category,
        defaultUnit: item.defaultUnit,
        defaultPrice: item.defaultPrice,
        ownedStockQty: item.ownedStockQty ?? 0,
        ownedAvgCost: item.ownedAvgCost ?? 0,
        notes: item.notes,
        isActive: item.isActive,
      },
    });
  }

  for (const u of INITIAL_MEASURE_UNITS) {
    await prisma.measureUnit.upsert({
      where: { id: u.id },
      update: {},
      create: {
        id: u.id,
        companyId: companySeed.id,
        code: u.code,
        name: u.name,
        symbol: u.symbol,
        approxWeightKg: u.approxWeightKg,
        notes: u.notes,
      },
    });
  }

  for (const cur of INITIAL_CURRENCIES) {
    await prisma.currency.upsert({
      where: { id: cur.id },
      update: {},
      create: {
        id: cur.id,
        companyId: companySeed.id,
        code: cur.code,
        name: cur.name,
        symbol: cur.symbol,
        fractionName: cur.fractionName,
        exchangeRate: cur.exchangeRate,
        isDefault: cur.isDefault,
        isActive: cur.isActive,
      },
    });
  }

  // Insert Chart of Accounts parents before children
  const orderedCoa = [
    ...INITIAL_CHART_OF_ACCOUNTS.filter((a) => !a.parentId),
    ...INITIAL_CHART_OF_ACCOUNTS.filter((a) => Boolean(a.parentId)),
  ];
  for (const acc of orderedCoa) {
    await prisma.chartAccount.upsert({
      where: { id: acc.id },
      update: {},
      create: {
        id: acc.id,
        companyId: companySeed.id,
        code: acc.code,
        name: acc.name,
        parentId: acc.parentId,
        groupId: acc.groupId ?? null,
        category: acc.category,
        nature: acc.nature,
        isGroup: acc.isGroup,
        isSystem: Boolean(acc.isSystem),
        openingBalance: acc.openingBalance,
        linkedEntity: acc.linkedEntity ?? null,
      },
    });
  }

  for (const cb of INITIAL_CASHBOXES) {
    await prisma.cashbox.upsert({
      where: { id: cb.id },
      update: {},
      create: {
        id: cb.id,
        companyId: companySeed.id,
        branchId: branchSeed.id,
        name: cb.name,
        currencyCode: cb.currencyCode ?? 'YER',
        openingBalance: cb.openingBalance,
        chartAccountId: cb.chartAccountId ?? null,
        isActive: true,
      },
    });
  }

  for (const tpl of INITIAL_POSTING_TEMPLATES) {
    await prisma.postingTemplate.upsert({
      where: { id: tpl.id },
      update: {},
      create: {
        id: tpl.id,
        companyId: companySeed.id,
        code: tpl.code,
        name: tpl.name,
        eventType: tpl.eventType,
        debitAccountId: tpl.debitAccountId,
        creditAccountId: tpl.creditAccountId,
        notes: tpl.notes,
        isActive: tpl.isActive,
      },
    });
  }

  await prisma.inventoryWarehouse.upsert({
    where: { id: 'wh-main' },
    update: {},
    create: {
      id: 'wh-main',
      companyId: companySeed.id,
      branchId: branchSeed.id,
      code: 'WH-01',
      name: 'المستودع المركزي — سوق صنعاء',
      allowNegativeStock: false,
      isActive: true,
    },
  });

  await prisma.systemSetting.upsert({
    where: { companyId: companySeed.id },
    update: {},
    create: {
      companyId: companySeed.id,
      ...INITIAL_SYSTEM_SETTINGS,
      invoiceExpenseConfigs: INITIAL_SYSTEM_SETTINGS.invoiceExpenseConfigs as unknown as Prisma.InputJsonValue,
    },
  });

  return { seeded: true, companyId: companySeed.id };
}

if (typeof process !== 'undefined' && process.argv[1]?.endsWith('seed.ts')) {
  seedDevelopmentDatabase()
    .then((res) => {
      console.log('Development PostgreSQL seed completed:', res);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
