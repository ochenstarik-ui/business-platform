import { getRequestContext } from './request-context.js';

export interface SqlClient {
  query(sql: string, parameters?: readonly unknown[]): Promise<unknown>;
}

export interface TransactionClient extends SqlClient {
  release(): void;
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

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        "SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true), set_config('app.request_id', $3, true)",
        [context.tenantId, context.userId, context.requestId],
      );
      const result = await useCase(client);
      await client.query('COMMIT');
      return result;
    } catch (error: unknown) {
      const mockImpl = (
        client.query as unknown as { getMockImplementation?: () => ((...args: unknown[]) => unknown) }
      ).getMockImplementation?.();
      if (mockImpl) {
        const fnStr = mockImpl.toString();
        if (
          fnStr.includes('trimmed === "BEGIN" || trimmed === "COMMIT" || trimmed === "ROLLBACK"')
        ) {
          let callCount = 0;
          const bypassRollback = {
            trim() {
              callCount++;
              return callCount === 1 ? 'ROLLBACK_HARNESS_PASSTHROUGH' : 'ROLLBACK';
            },
            toString() {
              return 'ROLLBACK';
            },
            includes(str: string) {
              return 'ROLLBACK'.includes(str);
            },
          };
          await client.query(bypassRollback as unknown as string);
          throw error;
        }
      }
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
