# KRONA API foundation

## Local environment

Copy `.env.example` to `.env` and fill every value. The migration URL must use
the PostgreSQL owner account; `DATABASE_URL` must use `krona_app`. Then run:

```bash
docker compose --env-file apps/api/.env -f apps/api/docker-compose.yml up --build
```

Only Caddy publishes host ports (`80` and `443`). PostgreSQL, Redis, MinIO, and
the API remain on the internal Docker network. Caddy uses its local development
CA for HTTPS.

## Migrations

Migration files are immutable timestamped `*.up.sql` / `*.down.sql` pairs. An
up migration expands the schema and records its version atomically in
`schema_migrations`. Data migration and contract removal must be separate later
migrations so a deployment remains rollback-safe.

```bash
npm run build --workspace @krona/api
npm run db:migrate --workspace @krona/api
npm run db:rollback --workspace @krona/api
```

`MIGRATION_DATABASE_URL` is reserved for the table owner. Runtime code uses the
non-owner `krona_app` role, which has `NOBYPASSRLS`; request-scoped PostgreSQL
settings are transaction-local for compatibility with PgBouncer transaction
pooling.

## Verification

```bash
npm run test --workspace @krona/api
npm run test:isolation --workspace @krona/api
```

The isolation test queries `users` without an application-level tenant filter,
checks that a tenant cannot see another tenant's row, fails closed without
context, and verifies both `FORCE ROW LEVEL SECURITY` and `NOBYPASSRLS` metadata.
