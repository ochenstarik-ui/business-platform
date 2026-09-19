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

export function createDatabasePool(
  databaseUrl: string,
  options?: DatabasePoolOptions,
): DatabasePool {
  throw new Error('не реализовано');
}

