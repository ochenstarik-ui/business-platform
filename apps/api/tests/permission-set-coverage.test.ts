import { readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { ORGANIZATION_ROLES } from '@krona/core';

import * as permissionsModule from '../src/permissions.js';
import { ALL_API_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS } from '../src/permissions.js';

// FND-API-76 (review finding): the set of all permissions must equal the set the api actually
// asks for. Every permission requested anywhere in apps/api/src must be in ALL_API_PERMISSIONS,
// and every entry of ALL_API_PERMISSIONS must be requested somewhere; otherwise the owner either
// lacks a right the api checks, or the set carries a right nobody checks.

const currentDir = dirname(fileURLToPath(import.meta.url));
const srcDir = resolve(currentDir, '../src');
const PERMISSIONS_MODULE = 'permissions.ts';
const SURFACE_MODULE = 'index.ts';

function listTypeScriptFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listTypeScriptFiles(full));
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
      out.push(full);
    }
  }
  return out.sort();
}

function declaredConstants(): Map<string, string> {
  const declared = new Map<string, string>();
  for (const [name, value] of Object.entries(permissionsModule)) {
    if (name.startsWith('PERMISSION_') && typeof value === 'string') {
      declared.set(name, value);
    }
  }
  return declared;
}

interface Demand {
  readonly permission: string;
  readonly file: string;
}

function collectDemands(): readonly Demand[] {
  const declared = declaredConstants();
  const demands: Demand[] = [];
  for (const file of listTypeScriptFiles(srcDir)) {
    const rel = relative(srcDir, file).replace(/\\/g, '/');
    if (rel === PERMISSIONS_MODULE || rel === SURFACE_MODULE) continue;
    const source = readFileSync(file, 'utf8');
    for (const m of source.matchAll(/\bPERMISSION_[A-Z_]+\b/g)) {
      const value = declared.get(m[0]);
      if (value !== undefined) {
        demands.push({ permission: value, file: rel });
      }
    }
    for (const m of source.matchAll(/\bpermission\(\s*'([^']+)'\s*\)/g)) {
      demands.push({ permission: m[1] ?? '', file: rel });
    }
  }
  return demands;
}

describe('FND-API-76 review: ALL_API_PERMISSIONS equals what the api asks for', () => {
  it('declares every PERMISSION_* constant in ALL_API_PERMISSIONS and nothing else', () => {
    const declared = declaredConstants();
    expect(declared.size).toBeGreaterThan(10);
    const declaredValues = new Set(declared.values());
    expect(declaredValues.size).toBe(declared.size);

    const notInSet = [...declared.entries()].filter(([, value]) => !ALL_API_PERMISSIONS.includes(value));
    expect(notInSet, 'declared constants missing from ALL_API_PERMISSIONS').toEqual([]);

    const notDeclared = ALL_API_PERMISSIONS.filter((value) => !declaredValues.has(value));
    expect(notDeclared, 'ALL_API_PERMISSIONS entries without a declared constant').toEqual([]);

    expect(new Set(ALL_API_PERMISSIONS).size).toBe(ALL_API_PERMISSIONS.length);
    expect(ALL_API_PERMISSIONS).toHaveLength(declared.size);
  });

  it('holds every permission a route or service asks for, and no permission nobody asks for', () => {
    const demands = collectDemands();
    expect(demands.length).toBeGreaterThan(10);
    const filesAsking = new Set(demands.map((d) => d.file));
    expect(filesAsking.size).toBeGreaterThan(5);

    const asked = new Map<string, Set<string>>();
    for (const d of demands) {
      const files = asked.get(d.permission) ?? new Set<string>();
      files.add(d.file);
      asked.set(d.permission, files);
    }

    const askedButMissing = [...asked.entries()]
      .filter(([perm]) => !ALL_API_PERMISSIONS.includes(perm as (typeof ALL_API_PERMISSIONS)[number]))
      .map(([perm, files]) => `${perm} <- ${[...files].join(', ')}`);
    expect(askedButMissing, 'asked by the api but absent from ALL_API_PERMISSIONS').toEqual([]);

    const inSetButUnused = ALL_API_PERMISSIONS.filter((perm) => !asked.has(perm));
    expect(inSetButUnused, 'in ALL_API_PERMISSIONS but no source file asks for it').toEqual([]);

    // Anchors: the scan must see the known demand sites, otherwise the two checks above are empty.
    expect([...(asked.get('records:write') ?? [])]).toContain('entity-records.ts');
    expect([...(asked.get('context:read') ?? [])]).toContain('server.ts');
    expect([...(asked.get('session:revoke') ?? [])]).toContain('session.ts');
  });

  it('gives the owner the set itself and every other role a strict subset of it', () => {
    expect(DEFAULT_ROLE_PERMISSIONS.owner).toBe(ALL_API_PERMISSIONS);
    expect(Object.keys(DEFAULT_ROLE_PERMISSIONS)).toEqual([...ORGANIZATION_ROLES]);
    for (const role of ORGANIZATION_ROLES) {
      const perms = DEFAULT_ROLE_PERMISSIONS[role];
      expect(perms.length).toBeGreaterThan(0);
      const outside = perms.filter((p) => !ALL_API_PERMISSIONS.includes(p));
      expect(outside, `role ${role} holds permissions outside the set`).toEqual([]);
    }
    const otherRoles = ORGANIZATION_ROLES.filter((role) => role !== 'owner');
    expect(otherRoles).toHaveLength(ORGANIZATION_ROLES.length - 1);
    for (const role of otherRoles) {
      expect(DEFAULT_ROLE_PERMISSIONS[role].length, `role ${role}`).toBeLessThan(ALL_API_PERMISSIONS.length);
    }
  });
});
