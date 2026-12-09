import { PrismaClient } from '@prisma/client';
import { computeSha256HexServer } from '../core/cryptoService';
import { MigrationParityReport } from './contracts';

export type DataBackendMode = 'firestore' | 'dual_shadow' | 'postgresql_primary';

export function resolveDataBackendMode(): DataBackendMode {
  const mode = process.env.DATA_BACKEND_MODE?.trim();
  if (mode === 'firestore' || mode === 'dual_shadow' || mode === 'postgresql_primary') {
    return mode;
  }
  // PostgreSQL is the sole authoritative primary source of truth for accounting data
  return 'postgresql_primary';
}

/**
 * Compares Firestore counts/hashes with PostgreSQL tables per company WITHOUT deleting Firestore
 * and WITHOUT performing an unapproved live data cutover.
 */
export async function computeMigrationParityReport(
  prisma: PrismaClient,
  companyId: string,
  firestoreCounts: Record<string, number>
): Promise<MigrationParityReport> {
  const [pgInvoices, pgSuppliers, pgCustomers, pgVouchers, pgJournals, pgSettlements] =
    await Promise.all([
      prisma.consignmentInvoice.count({ where: { companyId, isDeleted: false } }),
      prisma.farmerSupplier.count({ where: { companyId, isDeleted: false } }),
      prisma.creditCustomer.count({ where: { companyId, isDeleted: false } }),
      prisma.voucher.count({ where: { companyId, isDeleted: false } }),
      prisma.journalEntry.count({ where: { companyId, isDeleted: false } }),
      prisma.farmerSettlement.count({ where: { companyId, isDeleted: false } }),
    ]);

  const pgMap: Record<string, number> = {
    invoices: pgInvoices,
    suppliers: pgSuppliers,
    customers: pgCustomers,
    vouchers: pgVouchers,
    journalEntries: pgJournals,
    settlements: pgSettlements,
  };

  const collections = Object.keys(pgMap).map((collectionName) => {
    const fsCount = Number(firestoreCounts[collectionName] ?? 0);
    const pgCount = pgMap[collectionName];
    return {
      collectionName,
      firestoreCount: fsCount,
      postgresCount: pgCount,
      matched: fsCount === pgCount,
    };
  });

  return {
    companyId,
    backendMode: resolveDataBackendMode(),
    checkedAt: new Date().toISOString(),
    collections,
    allMatched: collections.every((c) => c.matched),
  };
}

export async function recordMigrationSyncParity(
  prisma: PrismaClient,
  companyId: string,
  collectionName: string,
  recordId: string,
  firestorePayload: unknown,
  postgresPayload: unknown
): Promise<{ parityStatus: 'matched' | 'mismatch' }> {
  const firestoreHash = computeSha256HexServer(JSON.stringify(firestorePayload ?? null));
  const postgresHash = computeSha256HexServer(JSON.stringify(postgresPayload ?? null));
  const parityStatus = firestoreHash === postgresHash ? 'matched' : 'mismatch';

  await prisma.migrationSyncRecord.upsert({
    where: {
      companyId_collectionName_recordId: {
        companyId,
        collectionName,
        recordId,
      },
    },
    update: {
      firestoreHash,
      postgresHash,
      parityStatus,
      lastSyncedAt: new Date(),
    },
    create: {
      id: `msync-${companyId}-${collectionName}-${recordId}`.slice(0, 120),
      companyId,
      collectionName,
      recordId,
      firestoreHash,
      postgresHash,
      parityStatus,
    },
  });

  return { parityStatus };
}
