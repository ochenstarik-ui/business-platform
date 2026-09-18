import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import type { ManifestReport } from '../src/manifest-report.js';
import { buildManifestReport } from '../src/manifest-report.js';
import { buildManifestReport as buildManifestReportFromIndex } from '../src/index.js';
import { validateBlockManifest } from '../src/validate-manifest.js';

const EXAMPLE_URL = new URL('../../../examples/krona-staff.manifest.json', import.meta.url);

function fieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
  return { field: error.details?.field, reason: error.details?.reason };
}

function expectOk(result: Result<ManifestReport, ValidationError>): ManifestReport {
  expect(isOk(result)).toBe(true);
  if (!isOk(result)) {
    throw new Error(`Expected Ok, got Err: ${JSON.stringify(result.error.details)}`);
  }
  return result.value;
}

function expectRejected(
  result: Result<ManifestReport, ValidationError>,
  expected: { field: string; reason: string },
): void {
  expect(isErr(result)).toBe(true);
  if (!isErr(result)) {
    throw new Error(`Expected Err(${expected.field}:${expected.reason}), got Ok`);
  }
  expect(result.error).toBeInstanceOf(ValidationError);
  expect(fieldAndReason(result.error)).toEqual(expected);
}

function validManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'ru.krona.staff',
    name: 'Персонал',
    version: '0.1.0',
    apiPrefix: '/api/v1/staff',
    dependencies: ['ru.krona.core'],
    permissions: ['staff:read', 'staff:write', 'staff:admin'],
    entities: ['ru.krona.staff.Shift', 'ru.krona.staff.Employee'],
    configurableEntities: ['ru.krona.staff.Shift'],
    ...overrides,
  };
}

describe('FND-CONTRACT-2 — buildManifestReport', () => {
  it('is exported from the package entry as the same function', () => {
    expect(buildManifestReport).toBe(buildManifestReportFromIndex);
  });

  it('1. valid manifest gives a report with correct numbers', () => {
    const report = expectOk(buildManifestReport(validManifest()));
    expect(report).toEqual({
      moduleId: 'ru.krona.staff',
      name: 'Персонал',
      version: '0.1.0',
      apiPrefix: '/api/v1/staff',
      permissionCount: 3,
      entityCount: 2,
      dependencyCount: 1,
      configurableEntities: ['ru.krona.staff.Shift'],
      ready: true,
    });
    expect(Object.isFrozen(report)).toBe(true);
    expect(Object.isFrozen(report.configurableEntities)).toBe(true);
  });

  it('2. missing version and apiPrefix become empty strings', () => {
    const manifest = validManifest();
    delete manifest.version;
    delete manifest.apiPrefix;
    const report = expectOk(buildManifestReport(manifest));
    expect(report.version).toBe('');
    expect(report.apiPrefix).toBe('');
  });

  it('3. configurable entities are sorted ascending regardless of input order', () => {
    const entities = ['ru.krona.staff.Zone', 'ru.krona.staff.Shift', 'ru.krona.staff.Employee'];
    const report = expectOk(
      buildManifestReport(validManifest({ entities, configurableEntities: [...entities] })),
    );
    expect(report.configurableEntities).toEqual([
      'ru.krona.staff.Employee',
      'ru.krona.staff.Shift',
      'ru.krona.staff.Zone',
    ]);
    const reversed = expectOk(
      buildManifestReport(
        validManifest({ entities, configurableEntities: [...entities].reverse() }),
      ),
    );
    expect(reversed.configurableEntities).toEqual(report.configurableEntities);
  });

  it('4. manifest without entities: ready is false, no rejection', () => {
    const report = expectOk(
      buildManifestReport(validManifest({ entities: [], configurableEntities: [] })),
    );
    expect(report.ready).toBe(false);
    expect(report.entityCount).toBe(0);
    expect(report.configurableEntities).toEqual([]);
  });

  it('5. manifest without name is rejected on field name', () => {
    const manifest = validManifest();
    delete manifest.name;
    expectRejected(buildManifestReport(manifest), { field: 'name', reason: 'required' });
  });

  it('6. manifest without dependencies is rejected on field dependencies', () => {
    const manifest = validManifest();
    delete manifest.dependencies;
    expectRejected(buildManifestReport(manifest), {
      field: 'dependencies',
      reason: 'required',
    });
  });

  it('rejection is the very error validateBlockManifest returned', () => {
    const manifest = validManifest({ id: 'not-a-module-id' });
    const direct = validateBlockManifest(manifest);
    const result = buildManifestReport(manifest);
    expect(isErr(direct)).toBe(true);
    expect(isErr(result)).toBe(true);
    if (isErr(direct) && isErr(result)) {
      expect(fieldAndReason(result.error)).toEqual(fieldAndReason(direct.error));
    }
  });

  it('7. examples/krona-staff.manifest.json passes the check', () => {
    const parsed: unknown = JSON.parse(readFileSync(EXAMPLE_URL, 'utf8'));
    const report = expectOk(buildManifestReport(parsed));
    expect(report.moduleId).toBe('ru.krona.staff');
    expect(report.name).toBe('Персонал');
    expect(report.apiPrefix).toBe('/api/v1/staff');
    expect(report.dependencyCount).toBe(0);
    expect(report.permissionCount).toBe(2);
    expect(report.entityCount).toBeGreaterThan(0);
    expect(report.ready).toBe(true);
  });
});
