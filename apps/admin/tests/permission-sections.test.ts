import { describe, expect, it } from 'vitest';

import { ALL_API_PERMISSIONS } from '../../api/src/permissions.js';
import {
  checksFromPermissions,
  emptyChecks,
  PERMISSION_SECTION_IDS,
  PERMISSION_SECTIONS,
  permissionsFromChecks,
  toggleCheck,
  type PermissionSectionId,
} from '../src/roles/permission-sections.js';

function boxesOf(): string[] {
  const out: string[] = [];
  for (const section of PERMISSION_SECTIONS) {
    if (section.view !== undefined) out.push(section.view);
    if (section.edit !== undefined) out.push(section.edit);
  }
  return out;
}

describe('ADM-ROLES permission sections: one box per api permission', () => {
  it('every box stands for a permission of the single api source, and every api permission has exactly one box', () => {
    const boxes = boxesOf();
    const source = [...ALL_API_PERMISSIONS] as string[];
    expect(source.length).toBeGreaterThan(10);
    for (const box of boxes) {
      expect(source, `box ${box} is not an api permission`).toContain(box);
    }
    for (const permissionName of source) {
      expect(boxes.filter((box) => box === permissionName), `boxes for ${permissionName}`).toHaveLength(1);
    }
    expect([...boxes].sort()).toEqual([...source].sort());
  });

  it('a section is listed once and the section ids match the table', () => {
    expect(PERMISSION_SECTIONS.map((s) => s.id)).toEqual([...PERMISSION_SECTION_IDS]);
    expect(new Set(PERMISSION_SECTION_IDS).size).toBe(PERMISSION_SECTION_IDS.length);
    for (const section of PERMISSION_SECTIONS) {
      expect(section.view !== undefined || section.edit !== undefined, section.id).toBe(true);
    }
  });

  it('the view box is the read right and the edit box is the write right of the same section', () => {
    const expected: Record<PermissionSectionId, { view?: string; edit?: string }> = {
      contacts: { view: 'contacts:read', edit: 'contacts:write' },
      orders: { view: 'orders:read', edit: 'orders:write' },
      members: { view: 'members:read', edit: 'members:write' },
      invites: { view: 'invites:read', edit: 'invites:write' },
      organization: { view: 'organization:read', edit: 'organization:write' },
      records: { view: 'records:read', edit: 'records:write' },
      settings: { view: 'settings:read', edit: 'settings:write' },
      sessions: { edit: 'session:revoke' },
      context: { view: 'context:read' },
    };
    for (const section of PERMISSION_SECTIONS) {
      expect({ view: section.view, edit: section.edit }, section.id).toEqual({
        view: expected[section.id].view,
        edit: expected[section.id].edit,
      });
    }
  });
});

describe('permissionsFromChecks: boxes become api permissions', () => {
  it('a ticked view box alone gives the read right only', () => {
    const checks = toggleCheck(emptyChecks(), 'contacts', 'view', true);
    expect(permissionsFromChecks(checks)).toEqual(['contacts:read']);
  });

  it('a ticked edit box gives the write right and drags the read right along', () => {
    const checks = toggleCheck(emptyChecks(), 'orders', 'edit', true);
    expect(checks.orders).toEqual({ view: true, edit: true });
    expect(permissionsFromChecks(checks)).toEqual(['orders:read', 'orders:write']);
  });

  it('edit without view in the raw state still yields the read right: edit implies view', () => {
    const raw = { ...emptyChecks(), members: { view: false, edit: true } };
    expect(permissionsFromChecks(raw)).toEqual(['members:read', 'members:write']);
  });

  it('a section with no view right yields the edit right alone, and one with no edit right the view right alone', () => {
    const sessions = toggleCheck(emptyChecks(), 'sessions', 'edit', true);
    expect(permissionsFromChecks(sessions)).toEqual(['session:revoke']);
    const context = toggleCheck(emptyChecks(), 'context', 'view', true);
    expect(permissionsFromChecks(context)).toEqual(['context:read']);
  });

  it('clearing the view box clears the edit box as well', () => {
    const both = toggleCheck(emptyChecks(), 'records', 'edit', true);
    const cleared = toggleCheck(both, 'records', 'view', false);
    expect(cleared.records).toEqual({ view: false, edit: false });
    expect(permissionsFromChecks(cleared)).toEqual([]);
  });

  it('clearing the edit box keeps the view box', () => {
    const both = toggleCheck(emptyChecks(), 'records', 'edit', true);
    const readOnly = toggleCheck(both, 'records', 'edit', false);
    expect(readOnly.records).toEqual({ view: true, edit: false });
    expect(permissionsFromChecks(readOnly)).toEqual(['records:read']);
  });

  it('every api permission survives a round trip through the boxes', () => {
    const all = [...ALL_API_PERMISSIONS] as string[];
    expect([...permissionsFromChecks(checksFromPermissions(all))].sort()).toEqual([...all].sort());
    const some = ['contacts:read', 'orders:write', 'session:revoke'];
    expect(permissionsFromChecks(checksFromPermissions(some))).toEqual([
      'contacts:read',
      'orders:read',
      'orders:write',
      'session:revoke',
    ]);
  });
});

describe('checksFromPermissions: api permissions become boxes', () => {
  it('ticks the right boxes and nothing else', () => {
    const checks = checksFromPermissions(['contacts:write', 'invites:read', 'session:revoke']);
    expect(checks.contacts).toEqual({ view: false, edit: true });
    expect(checks.invites).toEqual({ view: true, edit: false });
    expect(checks.sessions).toEqual({ view: false, edit: true });
    expect(checks.orders).toEqual({ view: false, edit: false });
    expect(checks.context).toEqual({ view: false, edit: false });
  });

  it('ignores a permission no box stands for', () => {
    const checks = checksFromPermissions(['rockets:launch']);
    expect(checks).toEqual(emptyChecks());
  });
});
