import { createRequire } from 'node:module';

export type WorkerQueryResult<Row extends Record<string, unknown> = Record<string, unknown>> =
  | { readonly rows: readonly Row[]; readonly rowCount?: number | null }
  | readonly Row[];

export interface WorkerDbConnection {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<WorkerQueryResult<Row>>;
  /** `release(true)` уничтожает соединение вместо возврата в пул. */
  release(destroy?: boolean): void;
}

export interface WorkerDbPool {
  connect(): Promise<WorkerDbConnection>;
  end(): Promise<void>;
}

type PgPoolConstructor = new (options: {
  connectionString: string;
  max: number;
  connectionTimeoutMillis: number;
  idleTimeoutMillis: number;
}) => WorkerDbPool;

type PgModule = Readonly<{ Pool: PgPoolConstructor }>;

// Драйвер базы живёт в runtime-наборе апи (apps/api/runtime) — как и у самого апи.
const runtimeRequire = createRequire(new URL('../../api/runtime/package.json', import.meta.url));

export function createDatabasePool(databaseUrl: string): WorkerDbPool {
  const { Pool } = runtimeRequire('pg') as PgModule;
  return new Pool({
    connectionString: databaseUrl,
    max: 10,
    connectionTimeoutMillis: 2_000,
    idleTimeoutMillis: 30_000,
  });
}
