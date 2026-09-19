import { createRequire } from 'node:module';

export type QueryResult<Row extends Record<string, unknown> = Record<string, unknown>> = Readonly<{
  rows: readonly Row[];
  rowCount: number | null;
}>;

export interface DatabaseClient {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    parameters?: readonly unknown[],
  ): Promise<QueryResult<Row>>;
  /** `release(true)` уничтожает соединение вместо возврата в пул. */
  release(destroy?: boolean): void;
}

export interface DatabasePool {
  connect(): Promise<DatabaseClient>;
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    parameters?: readonly unknown[],
  ): Promise<QueryResult<Row>>;
  end(): Promise<void>;
}

export type PgPoolConstructor = new (options: {
  connectionString: string;
  max: number;
  connectionTimeoutMillis: number;
  idleTimeoutMillis: number;
}) => DatabasePool;

export type PgModule = Readonly<{ Pool: PgPoolConstructor }>;

export type DatabaseDriver = PgModule | PgPoolConstructor;

export interface DatabasePoolOptions {
  readonly driver?: DatabaseDriver;
  readonly driverLocation?: string | URL;
  readonly max?: number;
  readonly connectionTimeoutMillis?: number;
  readonly idleTimeoutMillis?: number;
}

function resolvePoolConstructor(options?: DatabasePoolOptions): PgPoolConstructor {
  if (options?.driver !== undefined) {
    if (typeof options.driver === 'function') {
      return options.driver;
    }
    if (
      options.driver !== null &&
      typeof options.driver === 'object' &&
      'Pool' in options.driver &&
      typeof (options.driver as PgModule).Pool === 'function'
    ) {
      return (options.driver as PgModule).Pool;
    }
    throw new TypeError('Invalid driver provided: expected Pool constructor or module with Pool property');
  }

  const location = options?.driverLocation;
  if (location !== undefined) {
    try {
      const req = createRequire(location);
      const mod = req('pg') as PgModule;
      if (!mod || typeof mod.Pool !== 'function') {
        throw new Error(`Driver 'pg' loaded from ${String(location)} does not export Pool`);
      }
      return mod.Pool;
    } catch (cause: unknown) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      throw new Error(`Failed to load driver 'pg' from ${String(location)}: ${detail}`, { cause });
    }
  }

  try {
    const req = createRequire(import.meta.url);
    const mod = req('pg') as PgModule;
    if (!mod || typeof mod.Pool !== 'function') {
      throw new Error(`Driver 'pg' loaded from ${import.meta.url} does not export Pool`);
    }
    return mod.Pool;
  } catch (cause: unknown) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new Error(`Failed to load driver 'pg' from ${import.meta.url}: ${detail}`, { cause });
  }
}

export function createDatabasePool(
  databaseUrl: string,
  options?: DatabasePoolOptions,
): DatabasePool {
  const Pool = resolvePoolConstructor(options);
  return new Pool({
    connectionString: databaseUrl,
    max: options?.max ?? 10,
    connectionTimeoutMillis: options?.connectionTimeoutMillis ?? 2_000,
    idleTimeoutMillis: options?.idleTimeoutMillis ?? 30_000,
  });
}

