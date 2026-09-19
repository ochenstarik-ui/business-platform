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

type PgPoolConstructor = new (options: {
  connectionString: string;
  max: number;
  connectionTimeoutMillis: number;
  idleTimeoutMillis: number;
}) => DatabasePool;

type PgModule = Readonly<{ Pool: PgPoolConstructor }>;

function loadPg(): PgModule {
  const candidates = [
    new URL('../../apps/api/runtime/package.json', import.meta.url),
    new URL('../apps/api/runtime/package.json', import.meta.url),
    new URL('../../../apps/api/runtime/package.json', import.meta.url),
    new URL('../../../../../apps/api/runtime/package.json', import.meta.url),
    new URL('../../../../apps/api/runtime/package.json', import.meta.url),
    new URL('../../api/runtime/package.json', import.meta.url),
    new URL('../runtime/package.json', import.meta.url),
  ];

  for (const candidate of candidates) {
    try {
      const req = createRequire(candidate);
      return req('pg') as PgModule;
    } catch {
      // try next candidate
    }
  }

  try {
    const req = createRequire(import.meta.url);
    return req('pg') as PgModule;
  } catch {
    // fallback
  }

  throw new Error('pg driver could not be loaded');
}

export function createDatabasePool(databaseUrl: string): DatabasePool {
  const { Pool } = loadPg();
  return new Pool({
    connectionString: databaseUrl,
    max: 10,
    connectionTimeoutMillis: 2_000,
    idleTimeoutMillis: 30_000,
  });
}
