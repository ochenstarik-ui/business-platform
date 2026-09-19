import './i18n.js';

export { RolesScreen } from './RolesScreen.js';
export type { RolesScreenProps } from './RolesScreen.js';

export { RolesApiClient, OWNER_ROLE_NAME, isOwnerRole, toRoleDto } from './roles-api-client.js';
export type { RolesApiClientOptions, RoleDto, RoleWrite, ListRolesParams } from './roles-api-client.js';

export {
  PERMISSION_SECTION_IDS,
  PERMISSION_SECTIONS,
  checksFromPermissions,
  emptyChecks,
  permissionsFromChecks,
  toggleCheck,
} from './permission-sections.js';
export type {
  PermissionSection,
  PermissionSectionId,
  RoleChecks,
  SectionChecks,
  SectionKind,
} from './permission-sections.js';

export { rolesRu, rolesEn } from './i18n.js';
