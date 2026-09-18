import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import { buildEntityTypeUpdate, buildEntityTypeDelete } from '../src/index.js';

type Builder = typeof buildEntityTypeUpdate;

function expectRefusal(build: Builder, spec: unknown, field: string, reason?: string): void {
  const result = build(spec);
  expect(isErr(result)).toBe(true);
  if (!isErr(result)) {
    throw new Error('Expected Err');
  }
  expect(result.error).toBeInstanceOf(ValidationError);
  expect(result.error.details?.field).toBe(field);
  if (reason !== undefined) {
    expect(result.error.details?.reason).toBe(reason);
  }
  expect(result).not.toHaveProperty('value');
}

function expectOk(build: Builder, spec: unknown): { sql: string; values: readonly unknown[] } {
  const result = build(spec);
  expect(isOk(result)).toBe(true);
  if (!isOk(result)) {
    throw new Error('Expected Ok');
  }
  return result.value;
}

describe('FND-DB-33 — buildEntityTypeUpdate', () => {
  const base = { tenantId: 'tenant-1', id: 'et-1' };

  it('правка имени даёт запрос с нужной таблицей и доводами', () => {
    const { sql, values } = expectOk(buildEntityTypeUpdate, { ...base, name: 'Товары' });
    expect(sql).toBe(
      'UPDATE "entity_types" SET "name" = $1, "updated_at" = now() WHERE "tenant_id" = $2 AND "id" = $3',
    );
    expect(values).toEqual(['Товары', 'tenant-1', 'et-1']);
    expect(Object.isFrozen(values)).toBe(true);
  });

  it('правка имени и опознавателя вместе — оба столбца в SET, доводы по порядку', () => {
    const { sql, values } = expectOk(buildEntityTypeUpdate, {
      ...base,
      name: 'Поставщики',
      slug: 'suppliers',
    });
    expect(sql).toBe(
      'UPDATE "entity_types" SET "name" = $1, "slug" = $2, "updated_at" = now() WHERE "tenant_id" = $3 AND "id" = $4',
    );
    expect(values).toEqual(['Поставщики', 'suppliers', 'tenant-1', 'et-1']);
  });

  it('опознаватель проверяется образцом: негодный — отказ', () => {
    expectRefusal(buildEntityTypeUpdate, { ...base, slug: 'Products' }, 'slug', 'invalid_slug');
    expectRefusal(buildEntityTypeUpdate, { ...base, slug: '1products' }, 'slug', 'invalid_slug');
    expectRefusal(buildEntityTypeUpdate, { ...base, slug: 'pro-ducts' }, 'slug', 'invalid_slug');
    expectRefusal(buildEntityTypeUpdate, { ...base, slug: ' products' }, 'slug', 'invalid_slug');
    expectRefusal(buildEntityTypeUpdate, { ...base, slug: '' }, 'slug', 'invalid_slug');
    expectRefusal(buildEntityTypeUpdate, { ...base, slug: 'a'.repeat(64) }, 'slug', 'invalid_slug');
    expectRefusal(buildEntityTypeUpdate, { ...base, slug: 42 }, 'slug', 'invalid_slug');
    expectRefusal(buildEntityTypeUpdate, { ...base, slug: "x'; DROP TABLE entity_types" }, 'slug');
  });

  it('годный опознаватель по тому же образцу проходит', () => {
    const { sql, values } = expectOk(buildEntityTypeUpdate, { ...base, slug: 'a'.repeat(63) });
    expect(sql).toContain('SET "slug" = $1');
    expect(values[0]).toBe('a'.repeat(63));
  });

  it('пустое или не строковое name — отказ', () => {
    expectRefusal(buildEntityTypeUpdate, { ...base, name: '' }, 'name');
    expectRefusal(buildEntityTypeUpdate, { ...base, name: '   ' }, 'name');
    expectRefusal(buildEntityTypeUpdate, { ...base, name: 7 }, 'name');
    expectRefusal(buildEntityTypeUpdate, { ...base, name: null }, 'name');
  });

  it('попытка задать is_system, tenant_id или id — отказ', () => {
    expectRefusal(
      buildEntityTypeUpdate,
      { ...base, name: 'Товары', is_system: true },
      'setColumns',
      'column_not_allowed',
    );
    expectRefusal(
      buildEntityTypeUpdate,
      { ...base, name: 'Товары', isSystem: false },
      'setColumns',
      'column_not_allowed',
    );
    expectRefusal(
      buildEntityTypeUpdate,
      { ...base, name: 'Товары', tenant_id: 'tenant-2' },
      'setColumns',
      'column_not_allowed',
    );
    expectRefusal(
      buildEntityTypeUpdate,
      { ...base, name: 'Товары', created_at: '2026-01-01' },
      'setColumns',
      'column_not_allowed',
    );
    expectRefusal(
      buildEntityTypeUpdate,
      { ...base, name: 'Товары', setColumns: ['id'] },
      'setColumns',
      'column_not_allowed',
    );
    expectRefusal(
      buildEntityTypeUpdate,
      { ...base, name: 'Товары', whereEquals: ['slug'] },
      'setColumns',
      'column_not_allowed',
    );
    expectRefusal(
      buildEntityTypeUpdate,
      { ...base, name: 'Товары', table: 'users' },
      'setColumns',
      'column_not_allowed',
    );
  });

  it('id — только в условии, в SET его нет; пустой или не строковый id — отказ', () => {
    const { sql } = expectOk(buildEntityTypeUpdate, { ...base, name: 'Товары' });
    const setPart = sql.slice(sql.indexOf(' SET '), sql.indexOf(' WHERE '));
    expect(setPart).not.toContain('"id"');
    expect(setPart).not.toContain('"tenant_id"');
    expect(setPart).not.toContain('"is_system"');
    expect(sql.slice(sql.indexOf(' WHERE '))).toContain('"id" = $3');
    expectRefusal(buildEntityTypeUpdate, { tenantId: 'tenant-1', name: 'Товары' }, 'id');
    expectRefusal(buildEntityTypeUpdate, { ...base, id: '', name: 'Товары' }, 'id');
    expectRefusal(buildEntityTypeUpdate, { ...base, id: ' et-1', name: 'Товары' }, 'id');
    expectRefusal(buildEntityTypeUpdate, { ...base, id: 5, name: 'Товары' }, 'id');
  });

  it('ни name, ни slug не заданы — отказ «нечего менять»', () => {
    expectRefusal(buildEntityTypeUpdate, base, 'setColumns', 'empty_columns');
    expectRefusal(
      buildEntityTypeUpdate,
      { ...base, name: undefined, slug: undefined },
      'setColumns',
      'empty_columns',
    );
    expectRefusal(
      buildEntityTypeUpdate,
      { ...base, returning: ['id'] },
      'setColumns',
      'empty_columns',
    );
  });

  it('в запросе есть установка времени изменения текущим временем базы, не доводом', () => {
    const { sql, values } = expectOk(buildEntityTypeUpdate, { ...base, name: 'Товары' });
    expect(sql).toContain('"updated_at" = now()');
    expect(sql).not.toMatch(/"updated_at" = \$\d+/);
    expect(values).toHaveLength(3);
    expectRefusal(
      buildEntityTypeUpdate,
      { ...base, name: 'Товары', updated_at: '2026-01-01' },
      'setColumns',
      'column_not_allowed',
    );
    expectRefusal(
      buildEntityTypeUpdate,
      { ...base, name: 'Товары', updatedAt: new Date() },
      'setColumns',
      'column_not_allowed',
    );
  });

  it('пустой tenantId — отказ', () => {
    expectRefusal(buildEntityTypeUpdate, { ...base, tenantId: '', name: 'Товары' }, 'tenantId');
    expectRefusal(buildEntityTypeUpdate, { ...base, tenantId: '  ', name: 'Товары' }, 'tenantId');
    expectRefusal(buildEntityTypeUpdate, { id: 'et-1', name: 'Товары' }, 'tenantId');
    expectRefusal(buildEntityTypeUpdate, { ...base, tenantId: 7, name: 'Товары' }, 'tenantId');
  });

  it('чужое имя в списке возвращаемых столбцов — отказ', () => {
    expectRefusal(
      buildEntityTypeUpdate,
      { ...base, name: 'Товары', returning: ['id', 'password'] },
      'returning',
      'column_not_allowed',
    );
    expectRefusal(
      buildEntityTypeUpdate,
      { ...base, name: 'Товары', returning: ['id; DROP TABLE entity_types'] },
      'returning',
    );
    expectRefusal(buildEntityTypeUpdate, { ...base, name: 'Товары', returning: [1] }, 'returning');
    expectRefusal(buildEntityTypeUpdate, { ...base, name: 'Товары', returning: 'id' }, 'returning');
  });

  it('разрешённые возвращаемые столбцы попадают в RETURNING', () => {
    const { sql, values } = expectOk(buildEntityTypeUpdate, {
      ...base,
      name: 'Товары',
      returning: ['id', 'slug', 'updated_at'],
    });
    expect(sql).toMatch(/ RETURNING "id", "slug", "updated_at"$/);
    expect(sql).toContain('"updated_at" = now() WHERE');
    expect(values).toHaveLength(3);
  });

  it('значения уходят доводами, в тексте запроса их нет', () => {
    const { sql, values } = expectOk(buildEntityTypeUpdate, {
      tenantId: 'tenant-zzz',
      id: 'et-777',
      name: 'Поставщики',
      slug: 'suppliers_v2',
    });
    expect(sql).not.toContain('tenant-zzz');
    expect(sql).not.toContain('et-777');
    expect(sql).not.toContain('Поставщики');
    expect(sql).not.toContain('suppliers_v2');
    expect(sql).not.toContain("'");
    expect(values).toEqual(['Поставщики', 'suppliers_v2', 'tenant-zzz', 'et-777']);
    const placeholders = sql.match(/\$\d+/g) ?? [];
    expect(placeholders).toHaveLength(values.length);
  });

  it('не объект — отказ', () => {
    expectRefusal(buildEntityTypeUpdate, null, 'spec');
    expectRefusal(buildEntityTypeUpdate, [base], 'spec');
    expectRefusal(buildEntityTypeUpdate, 'et-1', 'spec');
  });
});

describe('FND-DB-33 — buildEntityTypeDelete', () => {
  const base = { tenantId: 'tenant-1', id: 'et-1' };

  it('снятие идёт по арендатору и опознавателю сразу', () => {
    const { sql, values } = expectOk(buildEntityTypeDelete, base);
    expect(sql).toBe(
      'DELETE FROM "entity_types" WHERE "tenant_id" = $1 AND "id" = $2 AND "is_system" = false',
    );
    expect(values).toEqual(['tenant-1', 'et-1']);
    expect(Object.isFrozen(values)).toBe(true);
    expect(sql).toMatch(/^DELETE FROM "entity_types" WHERE "tenant_id" = \$1 AND "id" = \$2/);
  });

  it('без опознавателя или без арендатора снятия нет', () => {
    expectRefusal(buildEntityTypeDelete, { tenantId: 'tenant-1' }, 'id');
    expectRefusal(buildEntityTypeDelete, { ...base, id: '' }, 'id');
    expectRefusal(buildEntityTypeDelete, { ...base, id: ' et-1' }, 'id');
    expectRefusal(buildEntityTypeDelete, { ...base, id: 9 }, 'id');
    expectRefusal(buildEntityTypeDelete, { id: 'et-1' }, 'tenantId');
    expectRefusal(buildEntityTypeDelete, { ...base, tenantId: '' }, 'tenantId');
    expectRefusal(buildEntityTypeDelete, { ...base, tenantId: '  ' }, 'tenantId');
    expectRefusal(buildEntityTypeDelete, { ...base, tenantId: 1 }, 'tenantId');
  });

  it('в условии снятия есть is_system = false, и оно не довод', () => {
    const { sql, values } = expectOk(buildEntityTypeDelete, base);
    expect(sql).toContain('"is_system" = false');
    expect(sql).not.toMatch(/"is_system" = \$\d+/);
    expect(values).not.toContain(false);
    expect(values).toHaveLength(2);
    const placeholders = sql.match(/\$\d+/g) ?? [];
    expect(placeholders).toHaveLength(2);
  });

  it('is_system = false стоит в условии и при RETURNING — до него', () => {
    const { sql, values } = expectOk(buildEntityTypeDelete, {
      ...base,
      returning: ['id', 'slug'],
    });
    expect(sql).toBe(
      'DELETE FROM "entity_types" WHERE "tenant_id" = $1 AND "id" = $2 AND "is_system" = false RETURNING "id", "slug"',
    );
    expect(values).toEqual(['tenant-1', 'et-1']);
  });

  it('чужое имя в списке возвращаемых столбцов — отказ', () => {
    expectRefusal(
      buildEntityTypeDelete,
      { ...base, returning: ['id', 'password'] },
      'returning',
      'column_not_allowed',
    );
    expectRefusal(
      buildEntityTypeDelete,
      { ...base, returning: ['id; DROP TABLE entity_types'] },
      'returning',
    );
    expectRefusal(buildEntityTypeDelete, { ...base, returning: [1] }, 'returning');
    expectRefusal(buildEntityTypeDelete, { ...base, returning: 'id' }, 'returning');
  });

  it('значения уходят доводами, в тексте запроса их нет', () => {
    const { sql, values } = expectOk(buildEntityTypeDelete, {
      tenantId: 'tenant-zzz',
      id: "et-777' OR 1=1 --",
    });
    expect(sql).not.toContain('tenant-zzz');
    expect(sql).not.toContain('et-777');
    expect(sql).not.toContain("'");
    expect(values).toEqual(['tenant-zzz', "et-777' OR 1=1 --"]);
  });

  it('не объект — отказ', () => {
    expectRefusal(buildEntityTypeDelete, null, 'spec');
    expectRefusal(buildEntityTypeDelete, [base], 'spec');
    expectRefusal(buildEntityTypeDelete, undefined, 'spec');
  });
});
