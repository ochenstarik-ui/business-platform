import { createRequire } from 'node:module';

import type { SqlPool, TransactionClient } from './transaction.js';

export type QueryResult<Row extends Record<string, unknown> = Record<string, unknown>> = Readonly<{
  rows: readonly Row[];
  rowCount: number | null;
}>;

export interface DatabaseClient extends TransactionClient {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    parameters?: readonly unknown[],
  ): Promise<QueryResult<Row>>;
}

export interface DatabasePool extends SqlPool {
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
const runtimeRequire = createRequire(new URL('../runtime/package.json', import.meta.url));

export function createDatabasePool(databaseUrl: string): DatabasePool {
  const { Pool } = runtimeRequire('pg') as PgModule;
  return new Pool({
    connectionString: databaseUrl,
    max: 10,
    connectionTimeoutMillis: 2_000,
    idleTimeoutMillis: 30_000,
  });
}
