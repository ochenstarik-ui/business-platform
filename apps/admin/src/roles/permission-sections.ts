/**
 * How the cabinet shows a role's permissions: one row per cabinet section, with a "view"
 * and an "edit" box. Each box stands for exactly one api permission; the api validates the
 * strings against its single source (ALL_API_PERMISSIONS in apps/api/src/permissions.ts), and
 * apps/admin/tests/permission-sections.test.ts checks this table against that source in both
 * directions, so the two cannot drift apart unnoticed.
 */

export const PERMISSION_SECTION_IDS = [
  'contacts',
  'orders',
  'members',
  'invites',
  'organization',
  'records',
  'settings',
  'sessions',
  'context',
] as const;

export type PermissionSectionId = (typeof PERMISSION_SECTION_IDS)[number];

export interface PermissionSection {
  readonly id: PermissionSectionId;
  /** The permission that lets the role open the section; absent when there is nothing to view. */
  readonly view?: string;
  /** The permission that lets the role change the section; absent when it is read-only. */
  readonly edit?: string;
}

export const PERMISSION_SECTIONS: readonly PermissionSection[] = [
  { id: 'contacts', view: 'contacts:read', edit: 'contacts:write' },
  { id: 'orders', view: 'orders:read', edit: 'orders:write' },
  { id: 'members', view: 'members:read', edit: 'members:write' },
  { id: 'invites', view: 'invites:read', edit: 'invites:write' },
  { id: 'organization', view: 'organization:read', edit: 'organization:write' },
  { id: 'records', view: 'records:read', edit: 'records:write' },
  { id: 'settings', view: 'settings:read', edit: 'settings:write' },
  { id: 'sessions', edit: 'session:revoke' },
  { id: 'context', view: 'context:read' },
];

export type SectionKind = 'view' | 'edit';

export interface SectionChecks {
  readonly view: boolean;
  readonly edit: boolean;
}

export type RoleChecks = Readonly<Record<PermissionSectionId, SectionChecks>>;

export function emptyChecks(): RoleChecks {
  const out: Record<PermissionSectionId, SectionChecks> = {} as Record<PermissionSectionId, SectionChecks>;
  for (const section of PERMISSION_SECTIONS) {
    out[section.id] = { view: false, edit: false };
  }
  return out;
}

/** Which boxes are ticked for a stored permission list. */
export function checksFromPermissions(permissions: readonly string[]): RoleChecks {
  const held = new Set(permissions);
  const out: Record<PermissionSectionId, SectionChecks> = {} as Record<PermissionSectionId, SectionChecks>;
  for (const section of PERMISSION_SECTIONS) {
    out[section.id] = {
      view: section.view !== undefined && held.has(section.view),
      edit: section.edit !== undefined && held.has(section.edit),
    };
  }
  return out;
}

/**
 * The permission list a set of boxes stands for. "Edit" without "view" makes no sense, so a
 * ticked edit box always brings the section's view permission with it.
 */
export function permissionsFromChecks(checks: RoleChecks): string[] {
  const out: string[] = [];
  for (const section of PERMISSION_SECTIONS) {
    const state = checks[section.id];
    if (section.view !== undefined && (state.view || state.edit)) out.push(section.view);
    if (section.edit !== undefined && state.edit) out.push(section.edit);
  }
  return out;
}

/** Ticks or clears one box, keeping "edit implies view" true in both directions. */
export function toggleCheck(
  checks: RoleChecks,
  sectionId: PermissionSectionId,
  kind: SectionKind,
  value: boolean,
): RoleChecks {
  const current = checks[sectionId];
  let next: SectionChecks;
  if (kind === 'edit') {
    next = value ? { view: true, edit: true } : { view: current.view, edit: false };
  } else {
    next = value ? { view: true, edit: current.edit } : { view: false, edit: false };
  }
  return { ...checks, [sectionId]: next };
}
