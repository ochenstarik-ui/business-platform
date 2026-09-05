import { describe, expect, it } from 'vitest';

import { postgresEnvironment } from '../src/db/psql.js';

describe('psql credentials', () => {
  it('maps a connection URL to environment variables without requiring it in argv', () => {
    const environment = postgresEnvironment(
      'postgresql://runtime-user:s3cret@postgres.internal:5544/krona%2Dtest?sslmode=require',
    );
    expect(environment).toMatchObject({
      PGHOST: 'postgres.internal',
      PGPORT: '5544',
      PGDATABASE: 'krona-test',
      PGUSER: 'runtime-user',
      PGPASSWORD: 's3cret',
      PGSSLMODE: 'require',
    });
  });
});
