import { describe, it, expect, expectTypeOf } from 'vitest';
import {
  permission,
  hasPermission,
  encodeCursor,
  decodeCursor,
  buildPage,
  ValidationError,
  generateUlid,
  assertUlid,
  sortBy,
  filterBy,
  type ActorContext,
  type SortSpec,
  type FilterSpec,
  type Ulid,
} from '../src/index';

const SECRET = 'test-cursor-secret-key';
const OTHER_SECRET = 'other-secret-key-xxxxx';

function actor(
  perms: string[],
  denied?: string[],
): ActorContext {
  return {
    tenantId: assertUlid(generateUlid()),
    userId: assertUlid(generateUlid()),
    permissions: perms.map(permission),
    ...(denied !== undefined
      ? { deniedPermissions: denied.map(permission) }
      : {}),
  };
}

describe('hasPermission', () => {
  it('allows listed permissions', () => {
    const a = actor(['orders:read', 'orders:write']);
    expect(hasPermission(a, permission('orders:read'))).toBe(true);
    expect(hasPermission(a, permission('orders:delete'))).toBe(false);
  });

  it('deny beats allow for the same permission', () => {
    const a = actor(['orders:write', 'orders:read'], ['orders:write']);
    expect(hasPermission(a, permission('orders:write'))).toBe(false);
    expect(hasPermission(a, permission('orders:read'))).toBe(true);
  });

  it('allOf requires every member; denial on one fails the group', () => {
    const a = actor(['a', 'b'], ['b']);
    expect(hasPermission(a, { allOf: [permission('a'), permission('b')] })).toBe(false);
    expect(
      hasPermission(actor(['a', 'b']), {
        allOf: [permission('a'), permission('b')],
      }),
    ).toBe(true);
  });

  it('anyOf succeeds if at least one is allowed and not denied', () => {
    const a = actor(['a', 'b'], ['a']);
    expect(hasPermission(a, { anyOf: [permission('a'), permission('b')] })).toBe(true);
    expect(hasPermission(a, { anyOf: [permission('a'), permission('c')] })).toBe(false);
  });
});

type Row = { id: Ulid; label: string };

function row(label: string, t?: number): Row {
  return { id: generateUlid(t), label };
}

describe('cursor paging', () => {
  it('empty page', () => {
    const res = buildPage<Row>([], 10, (r) => r.id, SECRET);
    expect(res.ok).toBe(true);
    if (!res.ok) throw res.error;
    const page = res.value;
    expect(page.items).toEqual([]);
    expect(page.nextCursor).toBeNull();
    expect(page.hasMore).toBe(false);
  });

  it('one item — no next cursor', () => {
    const items = [row('only')];
    const res = buildPage(items, 10, (r) => r.id, SECRET);
    expect(res.ok).toBe(true);
    if (!res.ok) throw res.error;
    const page = res.value;
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBeNull();
    expect(page.hasMore).toBe(false);
  });

  it('exact page size — no next cursor when no over-fetch', () => {
    const t = 1_700_000_000_000;
    const items = [row('a', t), row('b', t), row('c', t)];
    const res = buildPage(items, 3, (r) => r.id, SECRET);
    expect(res.ok).toBe(true);
    if (!res.ok) throw res.error;
    const page = res.value;
    expect(page.items).toHaveLength(3);
    expect(page.hasMore).toBe(false);
    expect(page.nextCursor).toBeNull();
  });

  it('mid-break: over-fetch yields nextCursor sealed to last returned id', () => {
    const t = 1_700_000_000_100;
    const items = [row('1', t), row('2', t), row('3', t), row('4', t)];
    const res = buildPage(items, 3, (r) => r.id, SECRET);
    expect(res.ok).toBe(true);
    if (!res.ok) throw res.error;
    const page = res.value;
    expect(page.items).toHaveLength(3);
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).not.toBeNull();
    const decoded = decodeCursor(page.nextCursor!, SECRET);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.value).toBe(page.items[2]!.id);
    }
  });

  it('broken cursor -> ValidationError', () => {
    const broken = ['', 'not-a-cursor', 'aaa', 'aaa.bbb.ccc', '!!!!.!!!!'];
    for (const c of broken) {
      const r = decodeCursor(c, SECRET);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.error).toBeInstanceOf(ValidationError);
        expect(r.error.code).toBe('VALIDATION_ERROR');
      }
    }
  });

  it('forged cursor (wrong secret or tampered payload) -> ValidationError', () => {
    const id = generateUlid();
    const encRes = encodeCursor(id, SECRET);
    expect(encRes.ok).toBe(true);
    if (!encRes.ok) throw encRes.error;
    const good = encRes.value;

    const wrongSecret = decodeCursor(good, OTHER_SECRET);
    expect(wrongSecret.ok).toBe(false);
    if (!wrongSecret.ok) {
      expect(wrongSecret.error).toBeInstanceOf(ValidationError);
      expect(wrongSecret.error.details?.reason).toBe('forged_cursor');
    }

    const parts = good.split('.');
    const tampered = `${parts[0]}.${Buffer.from('deadbeef').toString('base64url')}`;
    const forged = decodeCursor(tampered, SECRET);
    expect(forged.ok).toBe(false);
    if (!forged.ok) {
      expect(forged.error).toBeInstanceOf(ValidationError);
    }

    // Round-trip with correct secret still works
    expect(decodeCursor(good, SECRET)).toEqual(
      expect.objectContaining({ ok: true, value: id }),
    );
  });

  it('accepts Uint8Array secret the same as string', () => {
    const id = generateUlid();
    const key = new TextEncoder().encode(SECRET);
    const encRes = encodeCursor(id, key);
    expect(encRes.ok).toBe(true);
    if (!encRes.ok) throw encRes.error;
    const cursor = encRes.value;
    expect(decodeCursor(cursor, SECRET).ok).toBe(true);
    expect(decodeCursor(cursor, key).ok).toBe(true);
  });
});

describe('SortSpec / FilterSpec whitelist', () => {
  type OrderFields = 'id' | 'createdAt' | 'status';

  it('accepts whitelisted fields at compile time and runtime', () => {
    const sort: SortSpec<OrderFields> = sortBy('createdAt', 'desc');
    expect(sort).toEqual({ field: 'createdAt', direction: 'desc' });

    const filter: FilterSpec<OrderFields> = filterBy('status', 'eq', 'open');
    expect(filter).toEqual({ field: 'status', op: 'eq', value: 'open' });

    expectTypeOf(sort.field).toEqualTypeOf<OrderFields>();
    expectTypeOf(filter.field).toEqualTypeOf<OrderFields>();
  });

  it('documents that out-of-whitelist fields fail TypeScript', () => {
    // The following would not compile (field not in OrderFields):
    // const bad: SortSpec<OrderFields> = { field: 'password', direction: 'asc' };
    // const badF: FilterSpec<OrderFields> = filterBy('hacked', 'eq', 1);
    //
    // Mechanism: SortSpec<Fields> / FilterSpec<Fields> constrain `field` to
    // `Fields extends string` (typically a keyof union). Assigning a string
    // literal outside that union is a TS2322 error — no runtime check needed
    // for the compile-time whitelist.
    type Whitelist = OrderFields;
    type IsPasswordAllowed = 'password' extends Whitelist ? true : false;
    expectTypeOf<IsPasswordAllowed>().toEqualTypeOf<false>();
  });
});
