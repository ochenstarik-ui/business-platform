import { withTenantConnection, type DatabasePool } from '@krona/db';
import { getRequestContext } from './request-context.js';

export interface SqlClient {
  query(sql: string, parameters?: readonly unknown[]): Promise<unknown>;
}

export interface TransactionClient extends SqlClient {
  release(destroy?: boolean): void;
}

export interface SqlPool {
  connect(): Promise<TransactionClient>;
}

const ULID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/** Application-layer transaction boundary: one use case, one transaction. */
export class ApplicationTransaction {
  public constructor(private readonly pool: SqlPool) {}

  public async execute<T>(useCase: (client: SqlClient) => Promise<T>): Promise<T> {
    const context = getRequestContext();
    if (!ULID_PATTERN.test(context.tenantId) || !ULID_PATTERN.test(context.userId)) {
      throw new Error('tenantId and userId must be canonical ULIDs');
    }

    return withTenantConnection(
      this.pool as unknown as DatabasePool,
      context.tenantId,
      async (client) => useCase(client),
      {
        sessionVariables: {
          'app.user_id': context.userId,
          'app.request_id': context.requestId,
        },
      },
    );
  }
}
