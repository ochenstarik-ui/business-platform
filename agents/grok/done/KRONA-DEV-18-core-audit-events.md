# Report: KRONA-DEV-18 domain events and idempotency (W-18)

- Task: `../inbox/KRONA-DEV-18-core-audit-events.md`
- Agent: grok
- Date: 2026-09-05
- Branch: `grok/krona-dev-18-core-audit-events`
- PR: (pending)

## Done

Pure types/functions in `packages/core` (no DB/HTTP/UI/queues):

1. Domain event — `packages/core/src/events.ts`
   - DomainEvent: id (ULID), type (EventType), tenantId, actorId, occurredAt, requestId, schemaVersion, payload, optional causedByEventId
   - helpers eventType(), createDomainEvent()
2. Versioning — readDomainEvent(event, currentSchemaVersion)
   - reader N accepts 1..N; N-1 readable by N when N only adds fields
   - schemaVersion <1 or >N -> ValidationError (incompatible_schema_version)
3. Idempotency — idempotencyKey, contentFingerprint, resolveIdempotency, buildIdempotencyRecord
   - no record -> accept; same key+fingerprint -> replay; same key different fingerprint -> ConflictError (idempotency_conflict)
4. Causality — causedByEventId?: Ulid
5. Export from packages/core/src/index.ts
6. Tests: packages/core/tests/events.test.ts

### Compatibility rule
Reader schema N accepts event versions 1..N. Future versions (>N) rejected.

### Idempotency conflict
Same key + different fingerprint => ConflictError reason idempotency_conflict. Same content => replay.

## Verified

```text
npm run lint          # exit 0
npm run typecheck     # exit 0
npm test              # 133 passed (8 events)
npm run build         # 15 packages ok
```

## Out of scope

- Storage/outbox/delivery
- Module domain logic
- Changes outside packages/core (except this report and assignments)

## Review questions

1. Is actorId: Ulid enough vs rich actor from 12-EVENT-ENGINE.md?
2. Is canonical JSON + SHA-256 fingerprint OK?
