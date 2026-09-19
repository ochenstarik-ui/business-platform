import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assertUlid,
  isOk,
  slugifyIdentifier,
  type CoreFieldType,
} from '@krona/core';

import {
  BASE_DIRECTORIES,
  runSeedBaseDirectoriesCli,
  seedBaseDirectories,
  type BaseDirectory,
} from '../src/base-directories.js';
import * as apiIndex from '../src/index.js';
import {
  type SqlPool,
  type TransactionClient,
} from '../src/transaction.js';

// Mock database pool for CLI execution tests
let activeCliHarness: ReturnType<typeof createMockDbHarness> | null = null;
const mockCliRelease = vi.fn();
const mockCliClient: TransactionClient = {
  query: vi.fn(async (sql: string, params: readonly unknown[] = []) => {
    if (!activeCliHarness) {
      activeCliHarness = createMockDbHarness();
    }
    return activeCliHarness.client.query(sql, params);
  }),
  release: mockCliRelease,
};
const mockCliPool: SqlPool & { end: () => Promise<void> } = {
  connect: vi.fn(async () => mockCliClient),
  end: vi.fn(async () => {}),
};

vi.mock('../src/database-pool.js', () => ({
  createDatabasePool: vi.fn(() => mockCliPool),
}));

// Canonical specification table from FND-API-78 requirements:
// Exactly 14 directories, Russian names, specific fields for each directory.
const EXPECTED_DIRECTORIES_SPEC: readonly {
  readonly name: string;
  readonly fields: readonly string[];
}[] = Object.freeze([
  {
    name: 'Номенклатура',
    fields: [
      'название',
      'артикул',
      'категория',
      'единица измерения',
      'цена',
      'штрихкод',
      'описание',
    ],
  },
  {
    name: 'Категории',
    fields: ['название', 'родительская категория', 'порядок'],
  },
  {
    name: 'Единицы измерения',
    fields: ['название', 'краткое обозначение', 'точность'],
  },
  {
    name: 'Склады',
    fields: ['название', 'адрес', 'ответственный'],
  },
  {
    name: 'Поставщики',
    fields: ['название', 'ИНН', 'телефон', 'почта', 'адрес', 'комментарий'],
  },
  {
    name: 'Клиенты',
    fields: ['имя', 'телефон', 'почта', 'дата рождения', 'комментарий'],
  },
  {
    name: 'Точки продаж',
    fields: ['название', 'адрес', 'телефон', 'часы работы'],
  },
  {
    name: 'Кассы',
    fields: ['название', 'точка продаж', 'серийный номер'],
  },
  {
    name: 'Способы оплаты',
    fields: ['название', 'вид', 'комиссия'],
  },
  {
    name: 'Статусы заказов',
    fields: ['название', 'цвет', 'порядок'],
  },
  {
    name: 'Причины отмены',
    fields: ['название', 'комментарий'],
  },
  {
    name: 'Скидки',
    fields: ['название', 'вид', 'размер', 'срок действия'],
  },
  {
    name: 'Налоговые ставки',
    fields: ['название', 'размер'],
  },
  {
    name: 'Должности',
    fields: ['название'],
  },
]);

const TOTAL_EXPECTED_DIRECTORIES = 14;
const TOTAL_EXPECTED_FIELDS = EXPECTED_DIRECTORIES_SPEC.reduce(
  (acc, d) => acc + d.fields.length,
  0,
);

const RESERVED_FIELD_KEYS: readonly string[] = Object.freeze([
  'id',
  'tenant_id',
  'created_at',
  'updated_at',
  'deleted_at',
  'version',
]);

const SUPPORTED_FIELD_TYPES: readonly CoreFieldType[] = Object.freeze([
  'text',
  'integer',
  'boolean',
  'date',
  'datetime',
  'money',
  'json',
]);

interface MockEntityTypeRecord {
  id: string;
  tenant_id: string;
  slug: string;
  name: string;
  is_system?: boolean;
}

interface MockFieldDefRecord {
  id: string;
  tenant_id: string;
  entity_type_id: string;
  key: string;
  field_type: string;
  label?: string;
  is_required?: boolean;
}

/** In-memory mock harness emulating PostgreSQL entity_types and field_definitions tables */
function createMockDbHarness(options?: {
  initialEntityTypes?: MockEntityTypeRecord[];
  initialFieldDefs?: MockFieldDefRecord[];
}) {
  const entityTypes = new Map<string, MockEntityTypeRecord>();
  const fieldDefs = new Map<string, MockFieldDefRecord>();
  const executedQueries: { sql: string; params: readonly unknown[] }[] = [];

  for (const et of options?.initialEntityTypes ?? []) {
    entityTypes.set(`${et.tenant_id}:${et.slug}`, { ...et });
  }
  for (const fd of options?.initialFieldDefs ?? []) {
    fieldDefs.set(`${fd.tenant_id}:${fd.entity_type_id}:${fd.key}`, { ...fd });
  }

  let idCounter = 1000;
  const generateMockId = () => {
    idCounter++;
    return `01ARZ3NDEKTSV4RRFFQ69G${String(idCounter).padStart(5, '0')}`;
  };

  const parseInsertColumns = (sql: string): string[] => {
    const match = /INSERT INTO\s+"?([a-zA-Z0-9_]+)"?\s*\(([^)]*)\)/i.exec(sql);
    if (!match || !match[2]) return [];
    return match[2].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
  };

  const query = vi.fn(async (sql: string, params: readonly unknown[] = []) => {
    const trimmed = sql.trim();
    executedQueries.push({ sql: trimmed, params });

    if (trimmed === 'BEGIN' || trimmed === 'COMMIT' || trimmed === 'ROLLBACK') {
      return { rows: [], rowCount: 0 };
    }
    if (trimmed.startsWith('SELECT set_config')) {
      return { rows: [{ set_config: params[0] ?? '' }], rowCount: 1 };
    }

    // SELECT from entity_types
    if (/^SELECT\s+.*?\s+FROM\s+"?entity_types"?/i.test(trimmed)) {
      const tenant = String(params[0] ?? '');
      const hasSlug = /slug\s*=\s*\$2/i.test(trimmed);
      const targetSlug = hasSlug && params[1] !== undefined ? String(params[1]) : undefined;
      const matching = Array.from(entityTypes.values()).filter(
        (et) => et.tenant_id === tenant && (targetSlug === undefined || et.slug === targetSlug),
      );
      return { rows: matching, rowCount: matching.length };
    }

    // INSERT into entity_types
    if (/^INSERT INTO\s+"?entity_types"?/i.test(trimmed)) {
      const cols = parseInsertColumns(trimmed);
      const rowData: Record<string, unknown> = {};
      cols.forEach((col, idx) => {
        rowData[col] = params[idx];
      });

      const tenant = String(rowData.tenant_id);
      const slug = String(rowData.slug);
      const key = `${tenant}:${slug}`;
      const hasOnConflict = /ON CONFLICT/i.test(trimmed);

      if (entityTypes.has(key)) {
        if (hasOnConflict) {
          return { rows: [], rowCount: 0 };
        }
        const conflictErr = new Error(
          'duplicate key value violates unique constraint "entity_types_tenant_id_slug_key"',
        ) as Error & { code: string };
        conflictErr.code = '23505';
        throw conflictErr;
      }

      const id = String(rowData.id || generateMockId());
      const record: MockEntityTypeRecord = {
        id,
        tenant_id: tenant,
        slug,
        name: String(rowData.name),
        is_system: Boolean(rowData.is_system),
      };
      entityTypes.set(key, record);
      return { rows: [record], rowCount: 1 };
    }

    // SELECT from field_definitions
    if (/^SELECT\s+.*?\s+FROM\s+"?field_definitions"?/i.test(trimmed)) {
      const tenant = String(params[0] ?? '');
      const hasEtId = /entity_type_id\s*=\s*\$2/i.test(trimmed);
      const targetEtId = hasEtId && params[1] !== undefined ? String(params[1]) : undefined;
      const matching = Array.from(fieldDefs.values()).filter(
        (fd) => fd.tenant_id === tenant && (targetEtId === undefined || fd.entity_type_id === targetEtId),
      );
      return { rows: matching, rowCount: matching.length };
    }

    // INSERT into field_definitions
    if (/^INSERT INTO\s+"?field_definitions"?/i.test(trimmed)) {
      const cols = parseInsertColumns(trimmed);
      const colCount = cols.length;
      const hasOnConflict = /ON CONFLICT/i.test(trimmed);
      const insertedRows: MockFieldDefRecord[] = [];

      // Handle multi-row or single-row INSERTs
      for (let i = 0; i < params.length; i += colCount) {
        const rowData: Record<string, unknown> = {};
        for (let c = 0; c < colCount; c++) {
          const colName = cols[c];
          if (colName) rowData[colName] = params[i + c];
        }
        const tenant = String(rowData.tenant_id);
        const entityTypeId = String(rowData.entity_type_id);
        const fieldKey = String(rowData.key);
        const mapKey = `${tenant}:${entityTypeId}:${fieldKey}`;

        if (fieldDefs.has(mapKey)) {
          if (!hasOnConflict) {
            const conflictErr = new Error(
              'duplicate key value violates unique constraint "field_definitions_unique"',
            ) as Error & { code: string };
            conflictErr.code = '23505';
            throw conflictErr;
          }
          continue;
        }

        const id = String(rowData.id || generateMockId());
        const record: MockFieldDefRecord = {
          id,
          tenant_id: tenant,
          entity_type_id: entityTypeId,
          key: fieldKey,
          field_type: String(rowData.field_type),
          label: rowData.label ? String(rowData.label) : undefined,
          is_required: Boolean(rowData.is_required),
        };
        fieldDefs.set(mapKey, record);
        insertedRows.push(record);
      }

      return { rows: insertedRows, rowCount: insertedRows.length };
    }

    return { rows: [], rowCount: 0 };
  });

  const release = vi.fn();
  const client: TransactionClient = { query, release };
  const pool: SqlPool = { connect: vi.fn(async () => client) };

  return {
    client,
    pool,
    entityTypes,
    fieldDefs,
    executedQueries,
  };
}

/**
 * Self-checking verification function required by Acceptance Criterion 2:
 * "Есть проверка, которая САМА сверяет заведённое с описанием набора:
 * и состав справочников, и состав полей у каждого. Именно она обязана ловить расхождение впредь."
 */
export function verifySeededAgainstBaseDirectories(
  seeded: {
    entityTypes: readonly { id?: string; slug: string; name: string }[];
    fieldDefinitions: readonly {
      entityTypeId?: string;
      key: string;
      label?: string;
      fieldType: string;
    }[];
  },
  baseDirs: readonly BaseDirectory[] = BASE_DIRECTORIES,
): void {
  if (seeded.entityTypes.length !== baseDirs.length) {
    throw new Error(
      `Discrepancy in directory count: expected ${baseDirs.length}, received ${seeded.entityTypes.length}`,
    );
  }

  const seededTypeMap = new Map(seeded.entityTypes.map((et) => [et.slug, et]));

  for (const baseDir of baseDirs) {
    const seededDir = seededTypeMap.get(baseDir.slug);
    if (!seededDir) {
      throw new Error(`Missing seeded directory with slug "${baseDir.slug}" (${baseDir.name})`);
    }
    if (seededDir.name !== baseDir.name) {
      throw new Error(
        `Directory name mismatch for "${baseDir.slug}": expected "${baseDir.name}", got "${seededDir.name}"`,
      );
    }

    // Match fields belonging to this directory
    const dirFields = seeded.fieldDefinitions.filter(
      (fd) => !fd.entityTypeId || fd.entityTypeId === seededDir.id,
    );

    if (dirFields.length !== baseDir.fields.length) {
      throw new Error(
        `Field count mismatch for "${baseDir.name}": expected ${baseDir.fields.length}, got ${dirFields.length}`,
      );
    }

    const fieldMap = new Map(dirFields.map((fd) => [fd.key, fd]));
    for (const expectedField of baseDir.fields) {
      const foundField = fieldMap.get(expectedField.key);
      if (!foundField) {
        throw new Error(
          `Missing field "${expectedField.key}" (${expectedField.label}) in directory "${baseDir.name}"`,
        );
      }
      if (foundField.fieldType !== expectedField.type) {
        throw new Error(
          `Field type mismatch for "${expectedField.key}" in "${baseDir.name}": expected "${expectedField.type}", got "${foundField.fieldType}"`,
        );
      }
      if (foundField.label && foundField.label !== expectedField.label) {
        throw new Error(
          `Field label mismatch for "${expectedField.key}": expected "${expectedField.label}", got "${foundField.label}"`,
        );
      }
    }
  }
}

/** Verification helper that validates that a list of BaseDirectory objects strictly complies with the specification */
export function assertConformsToBaseDirectoriesSpec(
  directories: readonly BaseDirectory[],
): void {
  if (directories.length !== EXPECTED_DIRECTORIES_SPEC.length) {
    throw new Error(
      `Expected exactly ${EXPECTED_DIRECTORIES_SPEC.length} directories, got ${directories.length}`,
    );
  }

  const dirMap = new Map(directories.map((d) => [d.name, d]));
  for (const expected of EXPECTED_DIRECTORIES_SPEC) {
    const actual = dirMap.get(expected.name);
    if (!actual) {
      throw new Error(`Directory "${expected.name}" is missing from the base directories specification`);
    }

    const actualFieldLabels = actual.fields.map((f) => f.label);
    if (actualFieldLabels.length !== expected.fields.length) {
      throw new Error(
        `Field count mismatch in "${expected.name}": expected ${expected.fields.length}, got ${actualFieldLabels.length}`,
      );
    }

    for (const fieldLabel of expected.fields) {
      if (!actualFieldLabels.includes(fieldLabel)) {
        throw new Error(
          `Field "${fieldLabel}" is missing from directory "${expected.name}"`,
        );
      }
    }
  }
}

/** Verification helper that validates all slugs and keys are properly derived via slugifyIdentifier */
export function assertSlugsDerivedFromNames(
  directories: readonly BaseDirectory[],
): void {
  for (const dir of directories) {
    const slugRes = slugifyIdentifier(dir.name);
    if (!isOk(slugRes)) {
      throw new Error(`slugifyIdentifier failed for directory name "${dir.name}"`);
    }
    if (dir.slug !== slugRes.value) {
      throw new Error(
        `Directory "${dir.name}" has hand-written or mismatched slug: expected "${slugRes.value}", got "${dir.slug}"`,
      );
    }

    for (const field of dir.fields) {
      const keyRes = slugifyIdentifier(field.label);
      if (!isOk(keyRes)) {
        throw new Error(`slugifyIdentifier failed for field label "${field.label}"`);
      }
      if (field.key !== keyRes.value) {
        throw new Error(
          `Field "${field.label}" has hand-written or mismatched key: expected "${keyRes.value}", got "${field.key}"`,
        );
      }
    }
  }
}

describe('FND-API-78: Base Directories Seeding for New and Existing Organizations', () => {
  const testTenantId = assertUlid('01J00000000000000000000001');

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('1. Surface & Re-exports', () => {
    it('exports BASE_DIRECTORIES array from apps/api/src/index.ts (single canonical name, no getBaseDirectories)', () => {
      const surface = apiIndex as Record<string, unknown>;
      expect(surface.BASE_DIRECTORIES).toBeDefined();
      expect(surface.BASE_DIRECTORIES).toBe(BASE_DIRECTORIES);
      expect(Array.isArray(surface.BASE_DIRECTORIES)).toBe(true);
      expect(Object.isFrozen(surface.BASE_DIRECTORIES)).toBe(true);
      expect(surface.getBaseDirectories).toBeUndefined();
    });

    it('exports seedBaseDirectories and runSeedBaseDirectoriesCli from apps/api/src/index.ts', () => {
      const surface = apiIndex as Record<string, unknown>;
      expect(typeof surface.seedBaseDirectories).toBe('function');
      expect(typeof surface.runSeedBaseDirectoriesCli).toBe('function');
      expect(surface.seedBaseDirectories).toBe(seedBaseDirectories);
      expect(surface.runSeedBaseDirectoriesCli).toBe(runSeedBaseDirectoriesCli);
    });

    it('BASE_DIRECTORIES is a frozen array and has no duplicate accessor function', () => {
      expect(Array.isArray(BASE_DIRECTORIES)).toBe(true);
      expect(Object.isFrozen(BASE_DIRECTORIES)).toBe(true);
      expect((BASE_DIRECTORIES as readonly BaseDirectory[]).length).toBe(TOTAL_EXPECTED_DIRECTORIES);
    });

    it('all directories and field definitions within BASE_DIRECTORIES are frozen', () => {
      for (const dir of BASE_DIRECTORIES) {
        expect(Object.isFrozen(dir)).toBe(true);
        expect(Object.isFrozen(dir.fields)).toBe(true);
        for (const field of dir.fields) {
          expect(Object.isFrozen(field)).toBe(true);
        }
      }
    });
  });

  describe('2. Canonical Specification of 14 Directories & Fields', () => {
    it('contains exactly 14 base directories', () => {
      expect(BASE_DIRECTORIES).toHaveLength(TOTAL_EXPECTED_DIRECTORIES);
      expect(BASE_DIRECTORIES.length).toBe(14);
    });

    it('all 14 expected directories are present with their exact Russian names', () => {
      const actualNames = BASE_DIRECTORIES.map((d) => d.name);
      for (const expected of EXPECTED_DIRECTORIES_SPEC) {
        expect(actualNames).toContain(expected.name);
      }
      expect(new Set(actualNames).size).toBe(TOTAL_EXPECTED_DIRECTORIES);
    });

    it('explicitly does NOT contain "Наценки" or any markup directory (owner requested removal)', () => {
      for (const dir of BASE_DIRECTORIES) {
        expect(dir.name.toLowerCase()).not.toContain('наценк');
        expect(dir.slug.toLowerCase()).not.toContain('natsenk');
        for (const field of dir.fields) {
          expect(field.label.toLowerCase()).not.toContain('наценк');
          expect(field.key.toLowerCase()).not.toContain('natsenk');
        }
      }
    });

    it('conforms to the canonical specification table (all 14 directories and 49 fields)', () => {
      expect(() => assertConformsToBaseDirectoriesSpec(BASE_DIRECTORIES)).not.toThrow();

      const totalFields = BASE_DIRECTORIES.reduce((acc, d) => acc + d.fields.length, 0);
      expect(totalFields).toBe(TOTAL_EXPECTED_FIELDS);
      expect(totalFields).toBe(49);
    });

    it('verifies each individual directory matches its required field labels', () => {
      const dirMap = new Map(BASE_DIRECTORIES.map((d) => [d.name, d]));

      // 1. Номенклатура
      const nomenklatura = dirMap.get('Номенклатура');
      expect(nomenklatura).toBeDefined();
      expect(nomenklatura!.fields.map((f) => f.label)).toEqual([
        'название',
        'артикул',
        'категория',
        'единица измерения',
        'цена',
        'штрихкод',
        'описание',
      ]);

      // 2. Категории
      const kategorii = dirMap.get('Категории');
      expect(kategorii).toBeDefined();
      expect(kategorii!.fields.map((f) => f.label)).toEqual([
        'название',
        'родительская категория',
        'порядок',
      ]);

      // 3. Единицы измерения
      const edinitsy = dirMap.get('Единицы измерения');
      expect(edinitsy).toBeDefined();
      expect(edinitsy!.fields.map((f) => f.label)).toEqual([
        'название',
        'краткое обозначение',
        'точность',
      ]);

      // 4. Склады
      const sklady = dirMap.get('Склады');
      expect(sklady).toBeDefined();
      expect(sklady!.fields.map((f) => f.label)).toEqual([
        'название',
        'адрес',
        'ответственный',
      ]);

      // 5. Поставщики
      const postavshchiki = dirMap.get('Поставщики');
      expect(postavshchiki).toBeDefined();
      expect(postavshchiki!.fields.map((f) => f.label)).toEqual([
        'название',
        'ИНН',
        'телефон',
        'почта',
        'адрес',
        'комментарий',
      ]);

      // 6. Клиенты
      const klienty = dirMap.get('Клиенты');
      expect(klienty).toBeDefined();
      expect(klienty!.fields.map((f) => f.label)).toEqual([
        'имя',
        'телефон',
        'почта',
        'дата рождения',
        'комментарий',
      ]);

      // 7. Точки продаж
      const tochki = dirMap.get('Точки продаж');
      expect(tochki).toBeDefined();
      expect(tochki!.fields.map((f) => f.label)).toEqual([
        'название',
        'адрес',
        'телефон',
        'часы работы',
      ]);

      // 8. Кассы
      const kassy = dirMap.get('Кассы');
      expect(kassy).toBeDefined();
      expect(kassy!.fields.map((f) => f.label)).toEqual([
        'название',
        'точка продаж',
        'серийный номер',
      ]);

      // 9. Способы оплаты
      const oplata = dirMap.get('Способы оплаты');
      expect(oplata).toBeDefined();
      expect(oplata!.fields.map((f) => f.label)).toEqual([
        'название',
        'вид',
        'комиссия',
      ]);

      // 10. Статусы заказов
      const statusy = dirMap.get('Статусы заказов');
      expect(statusy).toBeDefined();
      expect(statusy!.fields.map((f) => f.label)).toEqual([
        'название',
        'цвет',
        'порядок',
      ]);

      // 11. Причины отмены
      const prichiny = dirMap.get('Причины отмены');
      expect(prichiny).toBeDefined();
      expect(prichiny!.fields.map((f) => f.label)).toEqual([
        'название',
        'комментарий',
      ]);

      // 12. Скидки
      const skidki = dirMap.get('Скидки');
      expect(skidki).toBeDefined();
      expect(skidki!.fields.map((f) => f.label)).toEqual([
        'название',
        'вид',
        'размер',
        'срок действия',
      ]);

      // 13. Налоговые ставки
      const stavki = dirMap.get('Налоговые ставки');
      expect(stavki).toBeDefined();
      expect(stavki!.fields.map((f) => f.label)).toEqual([
        'название',
        'размер',
      ]);

      // 14. Должности
      const dolzhnosti = dirMap.get('Должности');
      expect(dolzhnosti).toBeDefined();
      expect(dolzhnosti!.fields.map((f) => f.label)).toEqual([
        'название',
      ]);
    });
  });

  describe('3. Slugs and Keys are Strictly Derived via slugifyIdentifier (No Hand-Written Slugs)', () => {
    it('every directory slug is strictly derived from its Russian name using slugifyIdentifier', () => {
      for (const dir of BASE_DIRECTORIES) {
        const slugRes = slugifyIdentifier(dir.name);
        expect(isOk(slugRes)).toBe(true);
        if (isOk(slugRes)) {
          expect(dir.slug).toBe(slugRes.value);
        }
        expect(dir.slug).toMatch(/^[a-z][a-z0-9_]{0,62}$/);
      }
    });

    it('every field key is strictly derived from its Russian label using slugifyIdentifier', () => {
      for (const dir of BASE_DIRECTORIES) {
        for (const field of dir.fields) {
          const keyRes = slugifyIdentifier(field.label);
          expect(isOk(keyRes)).toBe(true);
          if (isOk(keyRes)) {
            expect(field.key).toBe(keyRes.value);
          }
          expect(field.key).toMatch(/^[a-z][a-z0-9_]{0,62}$/);
          expect(RESERVED_FIELD_KEYS).not.toContain(field.key);
        }
      }
    });

    it('assertSlugsDerivedFromNames passes cleanly on BASE_DIRECTORIES', () => {
      expect(() => assertSlugsDerivedFromNames(BASE_DIRECTORIES)).not.toThrow();
    });

    it('all directory slugs are unique across the entire set', () => {
      const slugs = BASE_DIRECTORIES.map((d) => d.slug);
      expect(new Set(slugs).size).toBe(slugs.length);
    });

    it('all field keys within each directory are unique', () => {
      for (const dir of BASE_DIRECTORIES) {
        const keys = dir.fields.map((f) => f.key);
        expect(new Set(keys).size).toBe(keys.length);
      }
    });
  });

  describe('4. Supported Field Types and Financial / Numeric Precision Rules', () => {
    it('every field type belongs to the known supported storage field types', () => {
      for (const dir of BASE_DIRECTORIES) {
        for (const field of dir.fields) {
          expect(SUPPORTED_FIELD_TYPES).toContain(field.type);
        }
      }
    });

    it('financial and size fields use money or integer in minor units (no float/number)', () => {
      const dirMap = new Map(BASE_DIRECTORIES.map((d) => [d.name, d]));

      // Цена in Номенклатура
      const tsena = dirMap.get('Номенклатура')?.fields.find((f) => f.label === 'цена');
      expect(tsena).toBeDefined();
      expect(['money', 'integer']).toContain(tsena!.type);

      // Комиссия in Способы оплаты
      const komissiya = dirMap.get('Способы оплаты')?.fields.find((f) => f.label === 'комиссия');
      expect(komissiya).toBeDefined();
      expect(['money', 'integer']).toContain(komissiya!.type);

      // Размер in Скидки
      const skidkaRazmer = dirMap.get('Скидки')?.fields.find((f) => f.label === 'размер');
      expect(skidkaRazmer).toBeDefined();
      expect(['money', 'integer']).toContain(skidkaRazmer!.type);

      // Размер in Налоговые ставки
      const stavkaRazmer = dirMap.get('Налоговые ставки')?.fields.find((f) => f.label === 'размер');
      expect(stavkaRazmer).toBeDefined();
      expect(['integer', 'money']).toContain(stavkaRazmer!.type);
    });

    it('ordering and precision fields use integer', () => {
      const dirMap = new Map(BASE_DIRECTORIES.map((d) => [d.name, d]));

      // Порядок in Категории
      const katPoryadok = dirMap.get('Категории')?.fields.find((f) => f.label === 'порядок');
      expect(katPoryadok).toBeDefined();
      expect(katPoryadok!.type).toBe('integer');

      // Точность in Единицы измерения
      const tochnost = dirMap.get('Единицы измерения')?.fields.find((f) => f.label === 'точность');
      expect(tochnost).toBeDefined();
      expect(tochnost!.type).toBe('integer');

      // Порядок in Статусы заказов
      const statPoryadok = dirMap.get('Статусы заказов')?.fields.find((f) => f.label === 'порядок');
      expect(statPoryadok).toBeDefined();
      expect(statPoryadok!.type).toBe('integer');
    });

    it('date fields use date, datetime, or text', () => {
      const dirMap = new Map(BASE_DIRECTORIES.map((d) => [d.name, d]));

      // Дата рождения in Клиенты
      const dr = dirMap.get('Клиенты')?.fields.find((f) => f.label === 'дата рождения');
      expect(dr).toBeDefined();
      expect(['date', 'datetime', 'text']).toContain(dr!.type);

      // Срок действия in Скидки
      const srok = dirMap.get('Скидки')?.fields.find((f) => f.label === 'срок действия');
      expect(srok).toBeDefined();
      expect(['date', 'datetime', 'text']).toContain(srok!.type);
    });
  });

  describe('5. Self-Checking Verification: Seeded Database Matches Code Description (Criterion 2)', () => {
    it('verifySeededAgainstBaseDirectories accepts an exact match of seeded entity types and fields', () => {
      const sampleEntityTypes = BASE_DIRECTORIES.map((d, idx) => ({
        id: `01ARZ3NDEKTSV4RRFFQ69G00${String(idx).padStart(2, '0')}`,
        slug: d.slug,
        name: d.name,
      }));

      const sampleFieldDefs = BASE_DIRECTORIES.flatMap((d, idx) => {
        const etId = `01ARZ3NDEKTSV4RRFFQ69G00${String(idx).padStart(2, '0')}`;
        return d.fields.map((f) => ({
          entityTypeId: etId,
          key: f.key,
          label: f.label,
          fieldType: f.type,
        }));
      });

      expect(() =>
        verifySeededAgainstBaseDirectories(
          { entityTypes: sampleEntityTypes, fieldDefinitions: sampleFieldDefs },
          BASE_DIRECTORIES,
        ),
      ).not.toThrow();
    });

    it('verifySeededAgainstBaseDirectories throws when a directory is missing', () => {
      const incompleteEntityTypes = BASE_DIRECTORIES.slice(1).map((d, idx) => ({
        id: `01ARZ3NDEKTSV4RRFFQ69G00${String(idx).padStart(2, '0')}`,
        slug: d.slug,
        name: d.name,
      }));

      expect(() =>
        verifySeededAgainstBaseDirectories(
          { entityTypes: incompleteEntityTypes, fieldDefinitions: [] },
          BASE_DIRECTORIES,
        ),
      ).toThrow(/Discrepancy in directory count/);
    });

    it('verifySeededAgainstBaseDirectories throws when a field is missing from a directory', () => {
      const sampleEntityTypes = BASE_DIRECTORIES.map((d, idx) => ({
        id: `01ARZ3NDEKTSV4RRFFQ69G00${String(idx).padStart(2, '0')}`,
        slug: d.slug,
        name: d.name,
      }));

      // Drop the first field of the first directory
      const incompleteFieldDefs = BASE_DIRECTORIES.flatMap((d, idx) => {
        const etId = `01ARZ3NDEKTSV4RRFFQ69G00${String(idx).padStart(2, '0')}`;
        const fields = idx === 0 ? d.fields.slice(1) : d.fields;
        return fields.map((f) => ({
          entityTypeId: etId,
          key: f.key,
          label: f.label,
          fieldType: f.type,
        }));
      });

      expect(() =>
        verifySeededAgainstBaseDirectories(
          { entityTypes: sampleEntityTypes, fieldDefinitions: incompleteFieldDefs },
          BASE_DIRECTORIES,
        ),
      ).toThrow(/Field count mismatch/);
    });

    it('verifySeededAgainstBaseDirectories throws when a field type does not match specification', () => {
      const sampleEntityTypes = BASE_DIRECTORIES.map((d, idx) => ({
        id: `01ARZ3NDEKTSV4RRFFQ69G00${String(idx).padStart(2, '0')}`,
        slug: d.slug,
        name: d.name,
      }));

      const mutatedFieldDefs = BASE_DIRECTORIES.flatMap((d, idx) => {
        const etId = `01ARZ3NDEKTSV4RRFFQ69G00${String(idx).padStart(2, '0')}`;
        return d.fields.map((f, fIdx) => ({
          entityTypeId: etId,
          key: f.key,
          label: f.label,
          // Corrupt type on first field
          fieldType: idx === 0 && fIdx === 0 ? 'json' : f.type,
        }));
      });

      expect(() =>
        verifySeededAgainstBaseDirectories(
          { entityTypes: sampleEntityTypes, fieldDefinitions: mutatedFieldDefs },
          BASE_DIRECTORIES,
        ),
      ).toThrow(/Field type mismatch/);
    });
  });

  describe('6. Database Seeding (seedBaseDirectories) Functionality (Criterion 1)', () => {
    it('seeds all 14 entity types and 49 fields for a new tenant', async () => {
      const harness = createMockDbHarness();
      const result = await seedBaseDirectories(harness.client, testTenantId);

      expect(result).toBeDefined();
      expect(result.entityTypesCount).toBe(TOTAL_EXPECTED_DIRECTORIES);
      expect(result.fieldsCount).toBe(TOTAL_EXPECTED_FIELDS);
      expect(result.entityTypes).toHaveLength(TOTAL_EXPECTED_DIRECTORIES);

      expect(harness.entityTypes.size).toBe(TOTAL_EXPECTED_DIRECTORIES);
      expect(harness.fieldDefs.size).toBe(TOTAL_EXPECTED_FIELDS);

      // Verify that every entity type is bound to the test tenant
      for (const et of harness.entityTypes.values()) {
        expect(et.tenant_id).toBe(testTenantId);
      }

      // Verify that every field definition is bound to the test tenant
      for (const fd of harness.fieldDefs.values()) {
        expect(fd.tenant_id).toBe(testTenantId);
      }

      // Run Criterion 2 self-checking verification on the seeded data
      const seededEtList = Array.from(harness.entityTypes.values()).map((et) => ({
        id: et.id,
        slug: et.slug,
        name: et.name,
      }));
      const seededFdList = Array.from(harness.fieldDefs.values()).map((fd) => ({
        entityTypeId: fd.entity_type_id,
        key: fd.key,
        label: fd.label,
        fieldType: fd.field_type,
      }));

      expect(() =>
        verifySeededAgainstBaseDirectories(
          { entityTypes: seededEtList, fieldDefinitions: seededFdList },
          BASE_DIRECTORIES,
        ),
      ).not.toThrow();
    });

    it('works when called with SqlPool', async () => {
      const harness = createMockDbHarness();
      const result = await seedBaseDirectories(harness.pool, testTenantId);

      expect(result.entityTypesCount).toBe(TOTAL_EXPECTED_DIRECTORIES);
      expect(result.fieldsCount).toBe(TOTAL_EXPECTED_FIELDS);
      expect(harness.entityTypes.size).toBe(TOTAL_EXPECTED_DIRECTORIES);
    });

    it('uses custom createId option if provided', async () => {
      const harness = createMockDbHarness();
      let customIdIndex = 1;
      const customCreateId = vi.fn(
        () => assertUlid(`01ARZ3NDEKTSV4RRFFQ69G5C${String(customIdIndex++).padStart(2, '0')}`),
      );

      const result = await seedBaseDirectories(harness.client, testTenantId, {
        createId: customCreateId,
      });

      expect(customCreateId).toHaveBeenCalled();
      expect(result.entityTypesCount).toBe(TOTAL_EXPECTED_DIRECTORIES);
    });
  });

  describe('7. Idempotency & Safe Repeat Run (Requirement 3)', () => {
    it('second call to seedBaseDirectories is harmless and does not duplicate entity types or fields', async () => {
      const harness = createMockDbHarness();

      // First run
      const result1 = await seedBaseDirectories(harness.client, testTenantId);
      expect(result1.entityTypesCount).toBe(TOTAL_EXPECTED_DIRECTORIES);
      expect(result1.fieldsCount).toBe(TOTAL_EXPECTED_FIELDS);
      expect(harness.entityTypes.size).toBe(TOTAL_EXPECTED_DIRECTORIES);
      expect(harness.fieldDefs.size).toBe(TOTAL_EXPECTED_FIELDS);

      // Second run on the same tenant
      const result2 = await seedBaseDirectories(harness.client, testTenantId);
      expect(result2).toBeDefined();

      // Ensure no duplicates: total count in DB remains 14 entity types and 49 fields
      expect(harness.entityTypes.size).toBe(TOTAL_EXPECTED_DIRECTORIES);
      expect(harness.fieldDefs.size).toBe(TOTAL_EXPECTED_FIELDS);
    });

    it('preserves existing directories modified or created earlier without overwriting them', async () => {
      const existingTypeId = assertUlid('01ARZ3NDEKTSV4RRFFQ69G0001');
      const harness = createMockDbHarness({
        initialEntityTypes: [
          {
            id: existingTypeId,
            tenant_id: testTenantId,
            slug: 'nomenklatura',
            name: 'Моя Номенклатура (переименовано владельцем)',
            is_system: false,
          },
        ],
        initialFieldDefs: [
          {
            id: assertUlid('01ARZ3NDEKTSV4RRFFQ69G0002'),
            tenant_id: testTenantId,
            entity_type_id: existingTypeId,
            key: 'custom_user_field',
            field_type: 'text',
            label: 'Собственное поле',
            is_required: false,
          },
        ],
      });

      // Run seeding
      await seedBaseDirectories(harness.client, testTenantId);

      // Verify that existing directory was preserved and not overwritten
      const nomenklatura = harness.entityTypes.get(`${testTenantId}:nomenklatura`);
      expect(nomenklatura).toBeDefined();
      expect(nomenklatura!.name).toBe('Моя Номенклатура (переименовано владельцем)');
      expect(nomenklatura!.id).toBe(existingTypeId);

      // Verify custom field remains
      const customField = harness.fieldDefs.get(`${testTenantId}:${existingTypeId}:custom_user_field`);
      expect(customField).toBeDefined();
      expect(customField!.label).toBe('Собственное поле');

      // Total entity types should still be 14 (1 existing + 13 newly seeded)
      expect(harness.entityTypes.size).toBe(TOTAL_EXPECTED_DIRECTORIES);
    });
  });

  describe('8. Existing Tenant / CLI Seeding on Demand (Requirement 2)', () => {
    it('runSeedBaseDirectoriesCli exits with code 0 on valid environment', async () => {
      const exitCode = await runSeedBaseDirectoriesCli({
        MIGRATION_DATABASE_URL: 'postgres://migration:secret@localhost:5432/krona_test',
        TENANT_ID: testTenantId,
      });

      expect(exitCode).toBe(0);
    });

    it('runSeedBaseDirectoriesCli exits with non-zero code if tenant ID is missing from environment', async () => {
      const exitCode = await runSeedBaseDirectoriesCli({
        MIGRATION_DATABASE_URL: 'postgres://migration:secret@localhost:5432/krona_test',
      });

      expect(exitCode).not.toBe(0);
    });
  });

  describe('9. Mutation Guards: Four Required Corruptions (Criterion 3)', () => {
    it('порча 1: из описания набора убран один справочник -> обязана ронять прогон', () => {
      expect(BASE_DIRECTORIES).toHaveLength(TOTAL_EXPECTED_DIRECTORIES);
      // For each of the 14 directories, omitting it must fail the specification check
      for (let i = 0; i < BASE_DIRECTORIES.length; i++) {
        const corruptedDirs = [
          ...BASE_DIRECTORIES.slice(0, i),
          ...BASE_DIRECTORIES.slice(i + 1),
        ];

        expect(() => assertConformsToBaseDirectoriesSpec(corruptedDirs)).toThrow(
          /(Expected exactly 14 directories|is missing from the base directories specification)/,
        );
      }
    });

    it('порча 2: у одного справочника убрано поле -> обязана ронять прогон', () => {
      expect(BASE_DIRECTORIES).toHaveLength(TOTAL_EXPECTED_DIRECTORIES);
      // For each directory that has fields, omitting any field must fail the check
      for (let dIdx = 0; dIdx < BASE_DIRECTORIES.length; dIdx++) {
        const originalDir = BASE_DIRECTORIES[dIdx]!;
        if (originalDir.fields.length === 0) continue;

        for (let fIdx = 0; fIdx < originalDir.fields.length; fIdx++) {
          const corruptedFields = [
            ...originalDir.fields.slice(0, fIdx),
            ...originalDir.fields.slice(fIdx + 1),
          ];

          const corruptedDir: BaseDirectory = {
            ...originalDir,
            fields: corruptedFields,
          };

          const corruptedDirs = [
            ...BASE_DIRECTORIES.slice(0, dIdx),
            corruptedDir,
            ...BASE_DIRECTORIES.slice(dIdx + 1),
          ];

          expect(() => assertConformsToBaseDirectoriesSpec(corruptedDirs)).toThrow(
            /(Field count mismatch|is missing from directory)/,
          );
        }
      }
    });

    it('порча 3: повторный заход задваивает справочник -> обязана ронять прогон', async () => {
      expect(BASE_DIRECTORIES).toHaveLength(TOTAL_EXPECTED_DIRECTORIES);
      const harness = createMockDbHarness();

      // Первый проход: первичное заведение набора
      const res1 = await seedBaseDirectories(harness.client, testTenantId);
      expect(res1.entityTypesCount).toBe(TOTAL_EXPECTED_DIRECTORIES);
      expect(res1.fieldsCount).toBe(TOTAL_EXPECTED_FIELDS);
      expect(harness.entityTypes.size).toBe(TOTAL_EXPECTED_DIRECTORIES);
      expect(harness.fieldDefs.size).toBe(TOTAL_EXPECTED_FIELDS);

      // Имитируем изменение названия справочника владельцем
      const nomRecord = harness.entityTypes.get(`${testTenantId}:nomenklatura`);
      expect(nomRecord).toBeDefined();
      nomRecord!.name = 'Изменённая владельцем Номенклатура';

      // Повторный заход: боевой вызов seedBaseDirectories на том же арендаторе.
      // Если из боевого запроса убран ON CONFLICT (tenant_id, slug) DO NOTHING
      // или ON CONFLICT (tenant_id, entity_type_id, key) DO NOTHING,
      // второй вызов падает с ошибкой уникальности базы данных.
      const res2 = await seedBaseDirectories(harness.client, testTenantId);
      expect(res2).toBeDefined();

      // Проверяем, что не появилось ни одного лишнего справочника и ни одного лишнего поля
      expect(harness.entityTypes.size).toBe(TOTAL_EXPECTED_DIRECTORIES);
      expect(harness.fieldDefs.size).toBe(TOTAL_EXPECTED_FIELDS);

      // Проверяем, что пользовательское изменение названия не перетёрто
      const nomAfter = harness.entityTypes.get(`${testTenantId}:nomenklatura`);
      expect(nomAfter?.name).toBe('Изменённая владельцем Номенклатура');

      // Проверяем наличие ON CONFLICT в запросах боевого пути
      const hasEtOnConflict = harness.executedQueries.some((q) =>
        /INSERT INTO\s+"?entity_types"?.*ON CONFLICT\s*\(\s*tenant_id\s*,\s*slug\s*\)\s*DO NOTHING/is.test(
          q.sql,
        ),
      );
      expect(hasEtOnConflict).toBe(true);

      const hasFdOnConflict = harness.executedQueries.some((q) =>
        /INSERT INTO\s+"?field_definitions"?.*ON CONFLICT\s*\(\s*tenant_id\s*,\s*entity_type_id\s*,\s*key\s*\)\s*DO NOTHING/is.test(
          q.sql,
        ),
      );
      expect(hasFdOnConflict).toBe(true);
    });

    it('порча 4: опознаватель написан руками вместо вывода из названия -> обязана ронять прогон', () => {
      expect(BASE_DIRECTORIES).toHaveLength(TOTAL_EXPECTED_DIRECTORIES);
      // 1. Corrupted directory slug (written by hand: e.g. "products" instead of "nomenklatura")
      const corruptedSlugDirs: BaseDirectory[] = BASE_DIRECTORIES.map((d, idx) =>
        idx === 0 ? { ...d, slug: 'products' } : d,
      );

      expect(() => assertSlugsDerivedFromNames(corruptedSlugDirs)).toThrow(
        /has hand-written or mismatched slug/,
      );

      // 2. Corrupted field key (written by hand: e.g. "sku" instead of "artikul")
      const corruptedKeyDirs: BaseDirectory[] = BASE_DIRECTORIES.map((d, idx) =>
        idx === 0
          ? {
              ...d,
              fields: d.fields.map((f, fIdx) =>
                fIdx === 1 ? { ...f, key: 'sku' } : f,
              ),
            }
          : d,
      );

      expect(() => assertSlugsDerivedFromNames(corruptedKeyDirs)).toThrow(
        /has hand-written or mismatched key/,
      );

      // 3. Confirm that the real BASE_DIRECTORIES has zero hand-written slugs or keys
      expect(() => assertSlugsDerivedFromNames(BASE_DIRECTORIES)).not.toThrow();
    });
  });
});
