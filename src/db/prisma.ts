import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { PGliteAdapterFactory } from './pgliteAdapter';

declare global {
  var _erpPrismaClient: PrismaClient | undefined;
  var _erpPrismaInitPromise: Promise<PrismaClient> | undefined;
  var _erpPgPool: pg.Pool | undefined;
  var _erpPglite: PGlite | undefined;
  var _erpActivePostgresMode: PostgresConnectionMode | undefined;
}

export type PostgresConnectionMode = 'pg_network' | 'pglite_embedded';

export function resolvePostgresConnectionMode(): PostgresConnectionMode {
  if (global._erpActivePostgresMode) {
    return global._erpActivePostgresMode;
  }
  const url = process.env.DATABASE_URL?.trim() ?? '';
  if (url.startsWith('postgres://') || url.startsWith('postgresql://')) {
    return 'pg_network';
  }
  return 'pglite_embedded';
}

export async function applyMigrationsToPglite(pglite: PGlite): Promise<void> {
  const migrationsRoot = path.resolve(process.cwd(), 'prisma', 'migrations');
  if (!fs.existsSync(migrationsRoot)) return;

  await pglite.exec(`
    CREATE TABLE IF NOT EXISTS "_erp_applied_migrations" (
      "name" TEXT PRIMARY KEY,
      "appliedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const dirs = fs
    .readdirSync(migrationsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  for (const dir of dirs) {
    const existing = await pglite.query<{ name: string }>(
      'SELECT "name" FROM "_erp_applied_migrations" WHERE "name" = $1',
      [dir]
    );
    if (existing.rows.length > 0) continue;

    const sqlPath = path.join(migrationsRoot, dir, 'migration.sql');
    if (!fs.existsSync(sqlPath)) continue;
    const sql = fs.readFileSync(sqlPath, 'utf8');
    await pglite.exec(sql);
    await pglite.query('INSERT INTO "_erp_applied_migrations" ("name") VALUES ($1)', [dir]);
  }
}

export async function createIsolatedTestPrismaClient(): Promise<{
  prisma: PrismaClient;
  pglite: PGlite;
  close: () => Promise<void>;
}> {
  const pglite = new PGlite();
  await applyMigrationsToPglite(pglite);
  const adapter = new PGliteAdapterFactory(pglite);
  const prisma = new PrismaClient({ adapter } as never);
  await prisma.$connect();
  return {
    prisma,
    pglite,
    close: async () => {
      await prisma.$disconnect();
      await pglite.close();
    },
  };
}

async function createPersistentPgliteClient(): Promise<PrismaClient> {
  const configuredDir = process.env.PGLITE_DATA_DIR?.trim();
  const dataDir =
    configuredDir === ':memory:'
      ? undefined
      : configuredDir || path.resolve(process.cwd(), '.data', 'pglite');

  if (dataDir) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const pglite = new PGlite(dataDir);
  await applyMigrationsToPglite(pglite);
  global._erpPglite = pglite;
  global._erpActivePostgresMode = 'pglite_embedded';
  const adapter = new PGliteAdapterFactory(pglite);
  const client = new PrismaClient({ adapter } as never);
  await client.$connect();
  global._erpPrismaClient = client;
  return client;
}

export async function getPrismaClient(): Promise<PrismaClient> {
  if (global._erpPrismaClient) {
    return global._erpPrismaClient;
  }
  if (global._erpPrismaInitPromise) {
    return global._erpPrismaInitPromise;
  }

  global._erpPrismaInitPromise = (async () => {
    const url = process.env.DATABASE_URL?.trim() ?? '';
    const wantsPgNetwork = url.startsWith('postgres://') || url.startsWith('postgresql://');

    if (wantsPgNetwork) {
      const pool = new pg.Pool({
        connectionString: url,
        max: 10,
        connectionTimeoutMillis: 2500,
      });
      pool.on('error', (err) => {
        console.error('Idle PostgreSQL pool error:', err);
      });

      try {
        await pool.query('SELECT 1');
        global._erpPgPool = pool;
        global._erpActivePostgresMode = 'pg_network';
        const adapter = new PrismaPg(pool);
        const client = new PrismaClient({ adapter } as never);
        global._erpPrismaClient = client;
        return client;
      } catch (err) {
        await pool.end().catch(() => {});
        const explicitPgliteOptIn =
          process.env.NODE_ENV !== 'production' && process.env.ALLOW_PGLITE_DEV === 'true';
        if (!explicitPgliteOptIn) {
          throw new Error(
            `[PostgreSQL] Connection to configured external DATABASE_URL failed (silent PGlite fallback disabled): ${
              err instanceof Error ? err.message : String(err)
            }`
          );
        }
        console.warn(
          '[PostgreSQL] External Postgres unreachable; explicit ALLOW_PGLITE_DEV=true enabled, using persistent embedded PGlite (.data/pglite):',
          err instanceof Error ? err.message : String(err)
        );
      }
    }

    return createPersistentPgliteClient();
  })();

  try {
    return await global._erpPrismaInitPromise;
  } finally {
    global._erpPrismaInitPromise = undefined;
  }
}

export async function checkPostgresHealth(): Promise<{
  ok: boolean;
  mode: PostgresConnectionMode;
  latencyMs: number;
  error?: string;
}> {
  const started = Date.now();
  try {
    const prisma = await getPrismaClient();
    await prisma.$queryRaw`SELECT 1 AS ok`;
    return {
      ok: true,
      mode: resolvePostgresConnectionMode(),
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    return {
      ok: false,
      mode: resolvePostgresConnectionMode(),
      latencyMs: Date.now() - started,
      error: error instanceof Error ? error.message : 'Database connection check failed',
    };
  }
}
