import { describe, it, expect } from 'vitest';
import {
  KRONA_CORE_VERSION,
  KRONA_PLATFORM_NAME,
  ok,
  err,
  isOk,
  isErr,
  map,
  mapErr,
  flatMap,
  unwrap,
  unwrapOr,
  ValidationError,
  NotFoundError,
  ConflictError,
  ForbiddenError,
  generateUlid,
  isUlid,
  parseUlid,
  assertUlid,
  money,
  addMoney,
  subMoney,
  compareMoney,
  toTransport,
  fromTransport,
  nowUtc,
  fromUnixMs,
  toUnixMs,
  parseUtcInstant,
  toRfc3339Utc,
  zonedParts,
  permission,
  hasPermission,
  type ActorContext,
  type Role,
} from '../src/index';

describe('packages/core invariants', () => {
  it('exports core version and product name', () => {
    expect(KRONA_CORE_VERSION).toBe('0.1.0');
    expect(KRONA_PLATFORM_NAME).toBe('Business Platform');
  });
});

describe('Result', () => {
  it('ok / err discriminators and helpers', () => {
    const good = ok(42);
    const bad = err(new ValidationError({ field: 'x' }));
    expect(isOk(good)).toBe(true);
    expect(isErr(bad)).toBe(true);
    expect(map(good, (n) => n + 1)).toEqual(ok(43));
    expect(isErr(map(bad, (n: number) => n + 1))).toBe(true);
    const remapped = mapErr(bad, () => new NotFoundError());
    expect(isErr(remapped) && remapped.error).toBeInstanceOf(NotFoundError);
    expect(flatMap(good, (n) => ok(String(n)))).toEqual(ok('42'));
    expect(unwrap(good)).toBe(42);
    expect(unwrapOr(bad, 7)).toBe(7);
    expect(() => unwrap(bad)).toThrow(ValidationError);
  });
});

describe('DomainError hierarchy', () => {
  it('exposes stable machine codes without localized copy', () => {
    const cases = [
      new ValidationError({ field: 'email' }),
      new NotFoundError({ resource: 'order' }),
      new ConflictError({ field: 'version' }),
      new ForbiddenError({ permission: 'orders:write' }),
    ] as const;

    expect(cases.map((e) => e.code)).toEqual([
      'VALIDATION_ERROR',
      'NOT_FOUND',
      'CONFLICT',
      'FORBIDDEN',
    ]);
    for (const e of cases) {
      expect(e.message).toBe(e.code);
      expect(e.message).not.toMatch(/[А-Яа-яЁё]/);
    }
  });
});

describe('Ulid', () => {
  it('generates 26-char Crockford Base32 ids', () => {
    const id = generateUlid();
    expect(id).toHaveLength(26);
    expect(isUlid(id)).toBe(true);
    expect(parseUlid(id)).toEqual(ok(id));
    expect(assertUlid(id)).toBe(id);
  });

  it('is monotonic within the same millisecond', () => {
    const t = 1_700_000_000_000;
    const a = generateUlid(t);
    const b = generateUlid(t);
    expect(a < b).toBe(true);
  });

  it('rejects invalid strings', () => {
    expect(isUlid('')).toBe(false);
    expect(isUlid('01ARZ3NDEKTSV4RRFFQ69G5FAV!')).toBe(false);
    expect(isUlid(`8${'0'.repeat(25)}`)).toBe(false);
    expect(parseUlid('not-a-ulid').ok).toBe(false);
    expect(() => assertUlid('nope')).toThrow(ValidationError);
  });
});

describe('Money', () => {
  it('adds / subtracts / compares in the same currency', () => {
    const a = unwrap(money(100n, 'RUB'));
    const b = unwrap(money(40n, 'RUB'));

    expect(unwrap(addMoney(a, b)).amountMinor).toBe(140n);
    expect(unwrap(subMoney(a, b)).amountMinor).toBe(60n);
    expect(compareMoney(a, b)).toEqual(ok(1));
    expect(compareMoney(b, a)).toEqual(ok(-1));
    expect(compareMoney(a, a)).toEqual(ok(0));
  });

  it('fails on currency mismatch', () => {
    const rub = unwrap(money(10n, 'RUB'));
    const usd = unwrap(money(10n, 'USD'));
    const add = addMoney(rub, usd);
    expect(add.ok).toBe(false);
    if (!add.ok) {
      expect(add.error).toBeInstanceOf(ValidationError);
      expect(add.error.details?.reason).toBe('currency_mismatch');
    }
    expect(subMoney(rub, usd).ok).toBe(false);
    expect(compareMoney(rub, usd).ok).toBe(false);
  });

  it('supports large and negative minor units without float', () => {
    const big = unwrap(money(9_007_199_254_740_993n, 'USD'));
    expect(unwrap(addMoney(big, big)).amountMinor).toBe(18_014_398_509_481_986n);

    const neg = unwrap(money(-250n, 'EUR'));
    const pos = unwrap(money(250n, 'EUR'));
    expect(unwrap(addMoney(neg, pos)).amountMinor).toBe(0n);

    const wire = toTransport(big);
    expect(typeof wire.amount_minor).toBe('string');
    expect(wire.amount_minor).toBe('9007199254740993');
  });

  it('round-trips transport and rejects invalid payloads', () => {
    const m = unwrap(money(1999n, 'KZT'));
    const wire = toTransport(m);
    expect(wire).toEqual({ amount_minor: '1999', currency_code: 'KZT' });
    expect(fromTransport(wire)).toEqual(ok(m));

    expect(fromTransport({ amount_minor: '1.5', currency_code: 'USD' }).ok).toBe(false);
    expect(fromTransport({ amount_minor: '1e3', currency_code: 'USD' }).ok).toBe(false);
    expect(fromTransport({ amount_minor: '10', currency_code: 'usd' }).ok).toBe(false);
    expect(money(1n, 'US').ok).toBe(false);
  });
});

describe('DateTime', () => {
  it('handles UTC instants without locale formatting', () => {
    const instant = nowUtc(() => 0);
    expect(toUnixMs(instant)).toBe(0);
    expect(toRfc3339Utc(instant)).toBe('1970-01-01T00:00:00.000Z');

    const fromMs = unwrap(fromUnixMs(1_000));
    expect(toUnixMs(fromMs)).toBe(1000);

    const parsed = unwrap(parseUtcInstant('2024-06-01T12:00:00.000Z'));
    expect(toRfc3339Utc(parsed)).toBe('2024-06-01T12:00:00.000Z');

    const parts = unwrap(zonedParts(parsed, 'Asia/Novosibirsk'));
    expect(parts.timeZone).toBe('Asia/Novosibirsk');
    expect(parts.year).toBe(2024);
    expect(parts.month).toBe(6);
    expect(parts.day).toBe(1);
    expect(parts.hour).toBe(19);

    expect(parseUtcInstant('not-a-date').ok).toBe(false);
    expect(zonedParts(parsed, 'Not/AZone').ok).toBe(false);
  });
});

describe('Actor types', () => {
  it('shapes Permission, Role, ActorContext and checks permissions', () => {
    const tenantId = assertUlid(generateUlid());
    const userId = assertUlid(generateUlid());
    const roleId = assertUlid(generateUlid());
    const perms = [permission('orders:read'), permission('orders:write')] as const;

    const role: Role = {
      id: roleId,
      name: 'sales_manager',
      permissions: perms,
    };

    const actor: ActorContext = {
      tenantId,
      userId,
      permissions: role.permissions,
    };

    expect(actor.tenantId).toHaveLength(26);
    expect(actor.permissions).toContain('orders:read');
    expect(hasPermission(actor, permission('orders:read'))).toBe(true);
  });
});
