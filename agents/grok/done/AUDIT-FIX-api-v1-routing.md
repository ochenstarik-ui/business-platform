# AUDIT-FIX-api-v1-routing

branch: grok/audit-fix-api-v1
state: in_review
files: apps/api/Caddyfile only

## Approach
**Variant A** (preferred): strip `/api/v1` in Caddy via `handle_path /api/v1/*`, then `reverse_proxy api:3000`.

Why not B: server keeps mounting root routes (`/contacts`, `/orders`, `/health`); changing `server.ts` would duplicate the OpenAPI base path inside every matcher and risk breaking in-cluster callers that already hit root paths. Caddy is the edge that should align public `/api/v1/*` with internal root mounts.

## Done
1. `:80` and `:443`: `handle_path /api/v1/* { reverse_proxy api:3000 }` so `/api/v1/contacts` is forwarded as `/contacts`.
2. Fallback `handle { reverse_proxy api:3000 }` keeps existing root routes (`/health`, `/ready`, etc.) working without the prefix.

## Checks
- `npm run lint` — green
- `npm run typecheck` — green
- `npm run build` — green (15/15 turbo packages)
- caddy binary not on host; Caddyfile matches Caddy v2 `handle_path` semantics from task text
- `npm run check:docs -- --write-stats` — run at close

## Notes
- Operational task: `agents/assignments.yaml` not touched.
- `apps/api/src/server.ts` left unchanged (Variant A only).

## PR
Not opened; reviewer picks up branch per protocol.
