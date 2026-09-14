/**
 * Audit trail (W-47): turn a chain of field-change DomainEvents (W-18) into
 * readable per-field history and point-in-time record snapshots.
 * Pure — no DB, network, or clocks. Events arrive as a ready list.
 */

import type { UtcInstant } from './datetime.js';
import { ValidationError } from './errors.js';
import type { DomainEvent } from './events.js';
import { err, ok, type Result } from './result.js';
import type { Ulid } from './ulid.js';

// ============================================================================
// Presence: absent ≠ empty
// ============================================================================

/**
 * Field presence in the trail.
 * - `absent` — field did not exist on the record (never set).
 * - `value` — field exists; `value` may be `null`, `''`, `0`, `false`, etc.
 *   Clearing a field by hand is `{ kind: 'value', value: null }` (or `''`),
 *   never `absent`.
 */
export type FieldPresence =
  | { readonly kind: 'absent' }
  | { readonly kind: 'value'; readonly value: unknown };

/** Values hidden because the field is on the sensitive list. */
export type RedactedPresence = { readonly kind: 'redacted' };

export type HistoryPresence = FieldPresence | RedactedPresence;

export const FIELD_ABSENT: FieldPresence = Object.freeze({ kind: 'absent' });

export function fieldValue(value: unknown): FieldPresence {
  return { kind: 'value', value };
}

export function isAbsent(p: HistoryPresence): boolean {
  return p.kind === 'absent';
}

export function isRedacted(p: HistoryPresence): boolean {
  return p.kind === 'redacted';
}

export function fieldPresenceEquals(a: FieldPresence, b: FieldPresence): boolean {
  if (a.kind === 'absent' && b.kind === 'absent') return true;
  if (a.kind === 'value' && b.kind === 'value') {
    return Object.is(a.value, b.value) || stableEqual(a.value, b.value);
  }
  return false;
}

function stableEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null) return false;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  try {
    return JSON.stringify(canonicalize(a)) === JSON.stringify(canonicalize(b));
  } catch {
    return false;
  }
}

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(canonicalize);
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    out[k] = canonicalize(obj[k]);
  }
  return out;
}

// ============================================================================
// Change descriptor (payload contract)
// ============================================================================

/**
 * One field mutation inside a DomainEvent payload.
 *
 * Preferred shape in `payload.changes[]`:
 * `{ field, from: FieldPresence, to: FieldPresence }`
 *
 * Also accepted (entity-engine style):
 * `{ field, old_value?, new_value?, from_absent?, to_absent? }`
 * — missing `old_value` / `new_value` key (or `*_absent: true`) means absent;
 * an explicit `null` / `''` means present empty.
 */
export type FieldChangeInput = {
  readonly field: string;
  readonly from?: FieldPresence;
  readonly to?: FieldPresence;
  readonly old_value?: unknown;
  readonly new_value?: unknown;
  readonly from_absent?: boolean;
  readonly to_absent?: boolean;
};

export type NormalizedFieldChange = {
  readonly field: string;
  readonly from: FieldPresence;
  readonly to: FieldPresence;
};

export type AuditTrailOptions = {
  /**
   * Field names whose values must never appear in history — only the fact of
   * change (from/to become `{ kind: 'redacted' }`). Same fields are omitted
   * from point-in-time snapshots.
   */
  readonly sensitiveFields?: readonly string[];
  /**
   * Collapse consecutive mutations of the same field by the same actor when
   * each mutation falls within this many ms of the *first* mutation in the
   * group. Default: 0 (no collapse).
   */
  readonly collapseWindowMs?: number;
};

export type FieldHistoryEntry = {
  readonly field: string;
  readonly actorId: Ulid;
  readonly occurredAt: UtcInstant;
  readonly eventId: Ulid;
  readonly from: HistoryPresence;
  readonly to: HistoryPresence;
  /** How many raw mutations were folded into this entry (1 = none). */
  readonly collapsedCount: number;
};

/** Snapshot of a record at a moment: only fields that currently exist. */
export type RecordSnapshot = Readonly<Record<string, unknown>>;

// ============================================================================
// Parsing payload.changes
// ============================================================================

function presenceFromLegacy(
  hasKey: boolean,
  value: unknown,
  absentFlag: boolean | undefined,
): FieldPresence {
  if (absentFlag === true || !hasKey) {
    return FIELD_ABSENT;
  }
  return fieldValue(value);
}

function normalizeChange(raw: unknown): Result<NormalizedFieldChange, ValidationError> {
  if (typeof raw !== 'object' || raw === null) {
    return err(new ValidationError({ field: 'changes', reason: 'invalid_change' }));
  }
  const input = raw as FieldChangeInput;
  const field = input.field;
  if (typeof field !== 'string' || field.trim().length === 0) {
    return err(new ValidationError({ field: 'changes.field', reason: 'empty_field_name' }));
  }

  let from: FieldPresence;
  let to: FieldPresence;

  if (input.from !== undefined || input.to !== undefined) {
    if (input.from === undefined || input.to === undefined) {
      return err(new ValidationError({ field, reason: 'incomplete_presence_pair' }));
    }
    if (input.from.kind !== 'absent' && input.from.kind !== 'value') {
      return err(new ValidationError({ field, reason: 'invalid_from_presence' }));
    }
    if (input.to.kind !== 'absent' && input.to.kind !== 'value') {
      return err(new ValidationError({ field, reason: 'invalid_to_presence' }));
    }
    from = input.from.kind === 'absent' ? FIELD_ABSENT : fieldValue(input.from.value);
    to = input.to.kind === 'absent' ? FIELD_ABSENT : fieldValue(input.to.value);
  } else {
    const hasOld = Object.prototype.hasOwnProperty.call(input, 'old_value');
    const hasNew = Object.prototype.hasOwnProperty.call(input, 'new_value');
    from = presenceFromLegacy(hasOld, input.old_value, input.from_absent);
    to = presenceFromLegacy(hasNew, input.new_value, input.to_absent);
  }

  return ok({ field, from, to });
}

/**
 * Extract normalized field changes from a DomainEvent payload.
 * Expects `payload.changes` to be an array; missing → [].
 */
export function extractFieldChanges(
  event: DomainEvent,
): Result<readonly NormalizedFieldChange[], ValidationError> {
  const payload = event.payload as Readonly<Record<string, unknown>>;
  const raw = payload['changes'];
  if (raw === undefined) {
    return ok([]);
  }
  if (!Array.isArray(raw)) {
    return err(new ValidationError({ field: 'payload.changes', reason: 'not_array' }));
  }
  const out: NormalizedFieldChange[] = [];
  for (const item of raw) {
    const n = normalizeChange(item);
    if (!n.ok) return n;
    out.push(n.value);
  }
  return ok(out);
}

// ============================================================================
// Ordering
// ============================================================================

function compareEvents(a: DomainEvent, b: DomainEvent): number {
  const ta = a.occurredAt.getTime();
  const tb = b.occurredAt.getTime();
  if (ta !== tb) return ta < tb ? -1 : 1;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

export function sortAuditEvents(events: readonly DomainEvent[]): DomainEvent[] {
  return [...events].sort(compareEvents);
}

// ============================================================================
// Redaction + collapse
// ============================================================================

function redactIfSensitive(
  field: string,
  presence: FieldPresence,
  sensitive: ReadonlySet<string>,
): HistoryPresence {
  if (sensitive.has(field)) {
    return { kind: 'redacted' };
  }
  return presence;
}

type RawMutation = {
  readonly field: string;
  readonly actorId: Ulid;
  readonly occurredAt: UtcInstant;
  readonly eventId: Ulid;
  readonly from: FieldPresence;
  readonly to: FieldPresence;
};

function toHistoryEntry(
  start: RawMutation,
  latest: RawMutation,
  sensitive: ReadonlySet<string>,
  collapsedCount: number,
): FieldHistoryEntry {
  return {
    field: start.field,
    actorId: start.actorId,
    occurredAt: latest.occurredAt,
    eventId: latest.eventId,
    from: redactIfSensitive(start.field, start.from, sensitive),
    to: redactIfSensitive(start.field, latest.to, sensitive),
    collapsedCount,
  };
}

/**
 * Collapse consecutive same-field / same-actor mutations whose timestamps fall
 * within `windowMs` of the *first* mutation in the open group into one entry:
 * from = first.from, to = last.to, occurredAt/eventId = last.
 */
function collapseMutations(
  mutations: readonly RawMutation[],
  windowMs: number,
  sensitive: ReadonlySet<string>,
): FieldHistoryEntry[] {
  if (mutations.length === 0) return [];

  const out: FieldHistoryEntry[] = [];
  let groupStart = mutations[0]!;
  let groupLatest = mutations[0]!;
  let groupCount = 1;

  const flush = (): void => {
    out.push(toHistoryEntry(groupStart, groupLatest, sensitive, groupCount));
  };

  for (let i = 1; i < mutations.length; i++) {
    const cur = mutations[i]!;
    const withinWindow =
      windowMs > 0 &&
      cur.field === groupStart.field &&
      cur.actorId === groupStart.actorId &&
      cur.occurredAt.getTime() - groupStart.occurredAt.getTime() <= windowMs;

    if (withinWindow) {
      groupLatest = cur;
      groupCount += 1;
    } else {
      flush();
      groupStart = cur;
      groupLatest = cur;
      groupCount = 1;
    }
  }
  flush();
  return out;
}

// ============================================================================
// Public API
// ============================================================================

/**
 * Build per-field history from DomainEvents.
 * Events may arrive out of order — sorted by occurredAt, then id.
 * Only events with `payload.changes` contribute.
 */
export function buildFieldHistory(
  events: readonly DomainEvent[],
  options: AuditTrailOptions = {},
): Result<readonly FieldHistoryEntry[], ValidationError> {
  const sensitive = new Set(options.sensitiveFields ?? []);
  const windowMs = options.collapseWindowMs ?? 0;
  if (!Number.isFinite(windowMs) || windowMs < 0) {
    return err(new ValidationError({ field: 'collapseWindowMs', reason: 'invalid_window' }));
  }

  const ordered = sortAuditEvents(events);
  const raw: RawMutation[] = [];

  for (const event of ordered) {
    const changes = extractFieldChanges(event);
    if (!changes.ok) return changes;
    for (const ch of changes.value) {
      raw.push({
        field: ch.field,
        actorId: event.actorId,
        occurredAt: event.occurredAt,
        eventId: event.id,
        from: ch.from,
        to: ch.to,
      });
    }
  }

  const byField = new Map<string, RawMutation[]>();
  const fieldOrder: string[] = [];
  for (const m of raw) {
    const list = byField.get(m.field);
    if (list) {
      list.push(m);
    } else {
      byField.set(m.field, [m]);
      fieldOrder.push(m.field);
    }
  }

  const history: FieldHistoryEntry[] = [];
  for (const field of fieldOrder) {
    history.push(...collapseMutations(byField.get(field) ?? [], windowMs, sensitive));
  }
  return ok(history);
}

/**
 * Reconstruct the record as of `at` (inclusive): apply mutations with
 * `occurredAt <= at` in order. Absent fields are omitted. Sensitive fields
 * are omitted entirely (values must not surface).
 */
export function reconstructRecordAt(
  events: readonly DomainEvent[],
  at: UtcInstant,
  options: AuditTrailOptions = {},
): Result<RecordSnapshot, ValidationError> {
  if (!(at instanceof Date) || Number.isNaN(at.getTime())) {
    return err(new ValidationError({ field: 'at', reason: 'invalid_instant' }));
  }

  const sensitive = new Set(options.sensitiveFields ?? []);
  const ordered = sortAuditEvents(events);
  const state = new Map<string, FieldPresence>();

  for (const event of ordered) {
    if (event.occurredAt.getTime() > at.getTime()) continue;
    const changes = extractFieldChanges(event);
    if (!changes.ok) return changes;
    for (const ch of changes.value) {
      state.set(ch.field, ch.to);
    }
  }

  const snapshot: Record<string, unknown> = {};
  for (const [field, presence] of state) {
    if (presence.kind === 'absent') continue;
    if (sensitive.has(field)) continue;
    snapshot[field] = presence.value;
  }
  return ok(snapshot);
}

/**
 * Group history entries by field name (first-seen field order preserved).
 */
export function groupHistoryByField(
  history: readonly FieldHistoryEntry[],
): ReadonlyMap<string, readonly FieldHistoryEntry[]> {
  const map = new Map<string, FieldHistoryEntry[]>();
  for (const entry of history) {
    const list = map.get(entry.field);
    if (list) list.push(entry);
    else map.set(entry.field, [entry]);
  }
  return map;
}
