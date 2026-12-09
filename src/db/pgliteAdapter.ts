import type { PGlite } from '@electric-sql/pglite';
import {
  ColumnType,
  ColumnTypeEnum,
  DriverAdapterError,
  IsolationLevel,
  SqlDriverAdapter,
  SqlDriverAdapterFactory,
  SqlQuery,
  SqlResultSet,
  Transaction,
  TransactionOptions,
} from '@prisma/driver-adapter-utils';
import type { MappedError } from '@prisma/driver-adapter-utils';

const OID = {
  BOOL: 16,
  BYTEA: 17,
  CHAR: 18,
  INT8: 20,
  INT2: 21,
  INT4: 23,
  TEXT: 25,
  OID: 26,
  JSON: 114,
  FLOAT4: 700,
  FLOAT8: 701,
  BPCHAR: 1042,
  VARCHAR: 1043,
  DATE: 1082,
  TIME: 1083,
  TIMESTAMP: 1114,
  TIMESTAMPTZ: 1184,
  TIMETZ: 1266,
  NUMERIC: 1700,
  UUID: 2950,
  JSONB: 3802,
  BOOL_ARRAY: 1000,
  INT2_ARRAY: 1005,
  INT4_ARRAY: 1007,
  TEXT_ARRAY: 1009,
  VARCHAR_ARRAY: 1015,
  INT8_ARRAY: 1016,
  FLOAT4_ARRAY: 1021,
  FLOAT8_ARRAY: 1022,
  NUMERIC_ARRAY: 1231,
  UUID_ARRAY: 2951,
  JSON_ARRAY: 199,
  JSONB_ARRAY: 3807,
} as const;

function oidToColumnType(oid: number): ColumnType {
  switch (oid) {
    case OID.INT2:
    case OID.INT4:
      return ColumnTypeEnum.Int32;
    case OID.INT8:
    case OID.OID:
      return ColumnTypeEnum.Int64;
    case OID.FLOAT4:
      return ColumnTypeEnum.Float;
    case OID.FLOAT8:
      return ColumnTypeEnum.Double;
    case OID.BOOL:
      return ColumnTypeEnum.Boolean;
    case OID.DATE:
      return ColumnTypeEnum.Date;
    case OID.TIME:
    case OID.TIMETZ:
      return ColumnTypeEnum.Time;
    case OID.TIMESTAMP:
    case OID.TIMESTAMPTZ:
      return ColumnTypeEnum.DateTime;
    case OID.NUMERIC:
      return ColumnTypeEnum.Numeric;
    case OID.JSON:
    case OID.JSONB:
      return ColumnTypeEnum.Json;
    case OID.UUID:
      return ColumnTypeEnum.Uuid;
    case OID.BYTEA:
      return ColumnTypeEnum.Bytes;
    case OID.CHAR:
    case OID.BPCHAR:
    case OID.TEXT:
    case OID.VARCHAR:
      return ColumnTypeEnum.Text;
    case OID.INT2_ARRAY:
    case OID.INT4_ARRAY:
      return ColumnTypeEnum.Int32Array;
    case OID.INT8_ARRAY:
      return ColumnTypeEnum.Int64Array;
    case OID.FLOAT4_ARRAY:
      return ColumnTypeEnum.FloatArray;
    case OID.FLOAT8_ARRAY:
      return ColumnTypeEnum.DoubleArray;
    case OID.NUMERIC_ARRAY:
      return ColumnTypeEnum.NumericArray;
    case OID.BOOL_ARRAY:
      return ColumnTypeEnum.BooleanArray;
    case OID.TEXT_ARRAY:
    case OID.VARCHAR_ARRAY:
      return ColumnTypeEnum.TextArray;
    case OID.UUID_ARRAY:
      return ColumnTypeEnum.UuidArray;
    case OID.JSON_ARRAY:
    case OID.JSONB_ARRAY:
      return ColumnTypeEnum.JsonArray;
    default:
      if (oid >= 16384) return ColumnTypeEnum.Text;
      return ColumnTypeEnum.Text;
  }
}

const pgliteParsers: Record<number, (val: string) => unknown> = {
  [OID.NUMERIC]: (val: string) => val,
  [OID.INT8]: (val: string) => val,
  [OID.DATE]: (val: string) => val,
  [OID.TIME]: (val: string) => val,
  [OID.TIMETZ]: (val: string) => val.replace(/[+-]\d{2}(:\d{2})?$/, ''),
  [OID.TIMESTAMP]: (val: string) =>
    new Date(val.includes('Z') || /[+-]\d{2}(:\d{2})?$/.test(val) ? val : `${val.replace(' ', 'T')}Z`)
      .toISOString()
      .replace(/(\.000)?Z$/, '+00:00'),
  [OID.TIMESTAMPTZ]: (val: string) =>
    new Date(val.replace(' ', 'T').replace(/([+-]\d{2})(?!:)/, '$1:00'))
      .toISOString()
      .replace(/(\.000)?Z$/, '+00:00'),
  [OID.JSON]: (val: string) => val,
  [OID.JSONB]: (val: string) => val,
};

function isDecimalLikeObject(val: unknown): val is { toFixed: () => string; toString: () => string } {
  return (
    typeof val === 'object' &&
    val !== null &&
    'd' in val &&
    'e' in val &&
    's' in val &&
    typeof (val as { toFixed?: unknown }).toFixed === 'function'
  );
}

function mapArgValue(arg: unknown, scalarType: string, dbType?: string): unknown {
  if (arg === null || arg === undefined) return null;
  if (isDecimalLikeObject(arg)) {
    return arg.toString();
  }
  if (typeof arg === 'string' && scalarType === 'datetime') {
    const d = new Date(arg);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  if (arg instanceof Date) {
    if (dbType === 'DATE') return arg.toISOString().slice(0, 10);
    return arg.toISOString();
  }
  if (typeof arg === 'bigint') return arg.toString();
  if (typeof arg === 'object' && scalarType === 'json' && !Array.isArray(arg)) {
    return JSON.stringify(arg);
  }
  if (Array.isArray(arg) && scalarType === 'json') {
    return JSON.stringify(arg);
  }
  return arg;
}

function mapPgError(error: unknown): MappedError {
  const err = error as { code?: string; message?: string; detail?: string; column?: string; constraint?: string; severity?: string; hint?: string };
  const code = err?.code;
  const message = err?.message ?? String(error);
  switch (code) {
    case '23505': {
      const fields = err.detail?.match(/Key \(([^)]+)\)/)?.[1]?.split(', ');
      return { kind: 'UniqueConstraintViolation', constraint: fields ? { fields } : undefined };
    }
    case '23502': {
      const fields = err.detail?.match(/Key \(([^)]+)\)/)?.[1]?.split(', ');
      return { kind: 'NullConstraintViolation', constraint: fields ? { fields } : undefined };
    }
    case '23503':
      return {
        kind: 'ForeignKeyConstraintViolation',
        constraint: err.column ? { fields: [err.column] } : err.constraint ? { index: err.constraint } : undefined,
      };
    case '42P01':
      return { kind: 'TableDoesNotExist' };
    case '42703':
      return { kind: 'ColumnNotFound' };
    default:
      return {
        kind: 'postgres',
        code: code ?? 'PGLITE_ERR',
        severity: err?.severity ?? 'ERROR',
        message,
        detail: err?.detail,
        column: err?.column,
        hint: err?.hint,
      };
  }
}

class PGliteQueryable {
  readonly provider = 'postgres' as const;
  readonly adapterName = 'pglite-prisma-adapter';

  constructor(protected readonly client: PGlite) {}

  protected async runQuery(query: SqlQuery) {
    const params = query.args.map((arg, idx) => {
      const argType = query.argTypes[idx];
      if (Array.isArray(arg) && argType?.arity === 'list') {
        return arg.map((v) => mapArgValue(v, argType.scalarType, argType.dbType));
      }
      return mapArgValue(arg, argType?.scalarType ?? 'unknown', argType?.dbType);
    });

    try {
      return await this.client.query<unknown[]>(query.sql, params, {
        rowMode: 'array',
        parsers: pgliteParsers,
      });
    } catch (error) {
      const mapped = mapPgError(error);
      throw new DriverAdapterError({
        ...mapped,
        originalCode: (error as { code?: string })?.code,
        originalMessage: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async queryRaw(query: SqlQuery): Promise<SqlResultSet> {
    const res = await this.runQuery(query);
    return {
      columnNames: res.fields.map((f) => f.name),
      columnTypes: res.fields.map((f) => oidToColumnType(f.dataTypeID)),
      rows: res.rows,
    };
  }

  async executeRaw(query: SqlQuery): Promise<number> {
    const res = await this.runQuery(query);
    return res.affectedRows ?? 0;
  }
}

class PGliteTransaction extends PGliteQueryable implements Transaction {
  readonly options: TransactionOptions = { usePhantomQuery: false };

  constructor(
    client: PGlite,
    private readonly releaseLock: () => void
  ) {
    super(client);
  }

  async commit(): Promise<void> {
    this.releaseLock();
  }

  async rollback(): Promise<void> {
    this.releaseLock();
  }
}

export class PGliteDriverAdapter extends PGliteQueryable implements SqlDriverAdapter {
  private txChain: Promise<void> = Promise.resolve();

  constructor(client: PGlite) {
    super(client);
  }

  async executeScript(script: string): Promise<void> {
    try {
      await this.client.exec(script);
    } catch (error) {
      const mapped = mapPgError(error);
      throw new DriverAdapterError({
        ...mapped,
        originalCode: (error as { code?: string })?.code,
        originalMessage: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async startTransaction(isolationLevel?: IsolationLevel): Promise<Transaction> {
    let releaseLock!: () => void;
    const prev = this.txChain;
    const next = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    this.txChain = prev.then(() => next);
    await prev;

    const tx = new PGliteTransaction(this.client, releaseLock);
    try {
      await tx.executeRaw({ sql: 'BEGIN', args: [], argTypes: [] });
      if (isolationLevel) {
        await tx.executeRaw({
          sql: `SET TRANSACTION ISOLATION LEVEL ${isolationLevel}`,
          args: [],
          argTypes: [],
        });
      }
      return tx;
    } catch (error) {
      releaseLock();
      throw error;
    }
  }

  getConnectionInfo() {
    return {
      schemaName: 'public',
      supportsRelationJoins: true,
    };
  }

  async dispose(): Promise<void> {
    // Lifecycle managed by singleton pool/test harness
  }
}

export class PGliteAdapterFactory implements SqlDriverAdapterFactory {
  readonly provider = 'postgres' as const;
  readonly adapterName = 'pglite-prisma-adapter';

  constructor(private readonly client: PGlite) {}

  async connect(): Promise<SqlDriverAdapter> {
    return new PGliteDriverAdapter(this.client);
  }
}
