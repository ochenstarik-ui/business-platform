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

Generate `APP_DATABASE_PASSWORD` as a 32–128 character base64url value. Database
credentials are passed to `psql` through `PG*` environment variables; secrets
never appear in process arguments.

## Migrations

Migration files are immutable timestamped `*.up.sql` / `*.down.sql` pairs. An
up migration expands the schema and records its version atomically in
`schema_migrations`. Data migration and contract removal must be separate later
migrations so a deployment remains rollback-safe.

```bash
npm run build --workspace @krona/api
npm run runtime:install --workspace @krona/api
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

The isolation test queries `users` and `audit_log` without application-level
tenant filters, checks that a tenant cannot see another tenant's rows, fails
closed without context, and verifies both `FORCE ROW LEVEL SECURITY` and
`NOBYPASSRLS` metadata. It also proves that a rolled-back audit append disappears
and that `krona_app` has `INSERT` but no `UPDATE` or `DELETE` privilege on the
audit log. Dashboard verification seeds orders for two tenants and proves that
the aggregate and recent-order page expose only the current tenant.

## Sessions

Passwords use scrypt with a per-user 16-byte salt. The encoded database value
stores `N`, `r`, `p`, key length, salt, and derived key so cost can change without
invalidating existing logins. Defaults are `N=16384`, `r=8`, `p=1`, and a 64-byte
key; all values are configurable through the empty-valued `SCRYPT_*` environment
entries. `AUTH_RATE_LIMIT_SECRET` keys persistent, HMAC-pseudonymized attempt
counters by normalized account and source address. The default fifth failure
starts an exponential 250 ms to 8 s delay, with a 15-minute counter window.

Both `POST /sessions` and the Admin SPA-compatible `POST /sessions/login` accept
email and password. Unknown accounts and wrong passwords perform the same scrypt
work, return the same `401 {"status":"invalid_credentials"}` body, and are padded
to the same configurable minimum response time. Passwords are never passed to a
logger or audit record.

Successful login issues a 15-minute HMAC-SHA256 access JWT and a 30-day encrypted
opaque refresh token; only its SHA-256 digest is stored. Refresh rotates the
opaque token and records the consumed digest. Reuse of a consumed refresh token
revokes its entire session chain before returning an invalid-session response.
Revocation is persisted in the `sessions` table.

Protected HTTP routes accept `Authorization: Bearer <access-token>`. The server
verifies the signature before opening a database transaction, resolves the
tenant and user from the active session, and installs `RequestContext` before
calling the route. `POST /sessions/refresh` rotates a refresh token and
`DELETE /sessions/current` revokes the current session.

## Authorization and audit

Protected use cases run through `AuthorizedActionExecutor`. It uses
`ActorContext`, `Permission`, and deny-overrides-allow evaluation from
`@krona/core`; the permission check happens before the use-case transaction opens.
Both an absent permission and an absent route/object are exposed as HTTP 404 with
the same `{"status":"not_found"}` body, so the response does not reveal whether
an object exists.

The executor appends the actor, action, target, tenant, timestamp, and
`request_id` to `audit_log` in the same transaction as the state change. A failed
audit append rolls back the change. PostgreSQL RLS restricts reads and inserts to
the current tenant, while database grants make the application role append-only.

## Contacts

Contact reads require `contacts:read`; writes require `contacts:write`. Permission
checks run before a database connection is opened. List cursors are ULIDs sealed
by `@krona/core` with `CONTACT_CURSOR_SECRET`, which must contain at least 32
bytes. The list accepts `cursor`, `limit` (or OpenAPI's `per_page`), `query`,
`sort`, `direction`, and one `filter_field`/`filter_op`/`filter_value` tuple.
Sort and filter fields are checked against the API whitelist before SQL is built.

Create, update, and soft-delete append their audit entry in the same transaction.
Active email and phone values are unique within a tenant; soft-deleted values can
be reused.

## Companies

Company reads and writes use the same `contacts:read` and `contacts:write`
permissions defined for CRM contacts and companies. Company lists use sealed
ULID cursors with a separate `COMPANY_CURSOR_SECRET`; sort and filter fields are
checked against a fixed whitelist before SQL is built.

Companies are soft-deleted. Deleting a company with active contacts is rejected
with a conflict: callers must explicitly move or unlink those contacts first.
This avoids silently changing contact ownership or deleting contact records. The
composite `(tenant_id, company_id)` foreign key prevents a contact from being
linked to a company in another tenant, and company-scoped contact lists use the
same cursor pagination as the main contact list.

## Dashboard

`GET /dashboard` requires both `orders:read` and `contacts:read`. The client must
send `period=today|week|month`; it cannot send a clock or timezone. The server
reads the tenant IANA timezone, gets the current instant from its own clock, and
returns half-open UTC ranges for the selected and previous equally elapsed
periods. Revenue and average order values use `@krona/core` money transport, so
minor units always cross JSON as strings.

Chart buckets are derived from elapsed period length. The first safe step among
one hour, six hours, one day, and seven days that stays within
`DASHBOARD_MAX_CHART_POINTS` is selected; longer configured periods use an
hour-rounded step. `DASHBOARD_MAX_PERIOD_DAYS` rejects an oversized calendar
selection with `VALIDATION_ERROR` and `reason=period_too_long` before aggregate
queries run. Branch and recent-order collections have independent sealed cursors
and limits capped by `DASHBOARD_MAX_PAGE_SIZE`.

The container build compiles `@krona/core` directly from the workspace source and
ships that compiled package beside the API. Its small runtime lock remains limited
to external runtime/build dependencies; a test rejects shared tool versions that
drift from the root workspace lock.
