import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import { buildEntityTypeInsert } from '../src/index.js';

describe('FND-DB-32 — buildEntityTypeInsert', () => {
  const base = {
    tenantId: 'tenant-1',
    slug: 'products',
    name: 'Товары',
  };

  function expectRefusal(spec: unknown, field: string): void {
    const result = buildEntityTypeInsert(spec);
    expect(isErr(result)).toBe(true);
    if (!isErr(result)) {
      throw new Error('Expected Err');
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    expect(result.error.details?.field).toBe(field);
    expect(result).not.toHaveProperty('value');
  }

  it('годный довод даёт запрос с правильной таблицей и полным набором столбцов', () => {
    const result = buildEntityTypeInsert({ ...base, id: 'et-1', isSystem: true });
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error('Expected Ok');
    }
    const { sql, values } = result.value;
    expect(sql).toMatch(/^INSERT INTO "entity_types" \(/);
    expect(sql).toContain('"tenant_id"');
    expect(sql).toContain('"slug"');
    expect(sql).toContain('"name"');
    expect(sql).toContain('"is_system"');
    expect(sql).toContain('"id"');
    expect(sql).toContain('VALUES ($1, $2, $3, $4, $5)');
    expect(values).toHaveLength(5);
    expect(values).toEqual(['tenant-1', 'products', 'Товары', true, 'et-1']);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(values)).toBe(true);
  });

  it('значения уходят доводами запроса, а в тексте запроса их нет', () => {
    const result = buildEntityTypeInsert({
      ...base,
      tenantId: 'tenant-zzz',
      slug: 'suppliers_v2',
      name: 'Поставщики',
    });
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error('Expected Ok');
    }
    const { sql, values } = result.value;
    expect(sql).not.toContain('tenant-zzz');
    expect(sql).not.toContain('suppliers_v2');
    expect(sql).not.toContain('Поставщики');
    expect(sql).not.toContain("'");
    expect(values).toContain('tenant-zzz');
    expect(values).toContain('suppliers_v2');
    expect(values).toContain('Поставщики');
    const placeholders = sql.match(/\$\d+/g) ?? [];
    expect(placeholders).toHaveLength(values.length);
  });

  it('slug не по образцу — отказ, запроса нет', () => {
    expectRefusal({ ...base, slug: 'Products' }, 'slug');
    expectRefusal({ ...base, slug: '1products' }, 'slug');
    expectRefusal({ ...base, slug: 'pro-ducts' }, 'slug');
    expectRefusal({ ...base, slug: ' products' }, 'slug');
    expectRefusal({ ...base, slug: '' }, 'slug');
    expectRefusal({ ...base, slug: 'a'.repeat(64) }, 'slug');
    expectRefusal({ tenantId: base.tenantId, name: base.name }, 'slug');
    expectRefusal({ ...base, slug: 42 }, 'slug');
  });

  it('пустой tenantId — отказ', () => {
    expectRefusal({ ...base, tenantId: '' }, 'tenantId');
    expectRefusal({ ...base, tenantId: '   ' }, 'tenantId');
    expectRefusal({ slug: base.slug, name: base.name }, 'tenantId');
    expectRefusal({ ...base, tenantId: 7 }, 'tenantId');
  });

  it('пустое name — отказ', () => {
    expectRefusal({ ...base, name: '' }, 'name');
    expectRefusal({ ...base, name: '   ' }, 'name');
    expectRefusal({ tenantId: base.tenantId, slug: base.slug }, 'name');
    expectRefusal({ ...base, name: null }, 'name');
  });

  it('isSystem не задан — в доводах ложь', () => {
    const result = buildEntityTypeInsert(base);
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error('Expected Ok');
    }
    const { sql, values } = result.value;
    expect(sql).toContain('"is_system"');
    expect(values).toEqual(['tenant-1', 'products', 'Товары', false]);
    expect(sql).not.toContain('false');
    expect(sql).not.toContain('DEFAULT');
  });

  it('isSystem не булево — отказ', () => {
    expectRefusal({ ...base, isSystem: 'yes' }, 'is_system');
  });

  it('чужое имя в списке возвращаемых столбцов — отказ', () => {
    expectRefusal({ ...base, returning: ['id', 'password'] }, 'returning');
    expectRefusal({ ...base, returning: ['id; DROP TABLE entity_types'] }, 'returning');
    expectRefusal({ ...base, returning: [1] }, 'returning');
    expectRefusal({ ...base, returning: 'id' }, 'returning');
  });

  it('разрешённые возвращаемые столбцы попадают в RETURNING', () => {
    const result = buildEntityTypeInsert({ ...base, returning: ['id', 'created_at'] });
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error('Expected Ok');
    }
    expect(result.value.sql).toMatch(/ RETURNING "id", "created_at"$/);
    expect(result.value.values).toHaveLength(4);
  });

  it('не объект — отказ', () => {
    expectRefusal(null, 'spec');
    expectRefusal([base], 'spec');
  });
});
