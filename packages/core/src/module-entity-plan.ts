import { ValidationError } from './errors.js';
import type { Result } from './result.js';

export type ExistingEntityType = {
  readonly qualified: string;
  readonly ownerModuleId: string;
};

export type EntityConflictKind =
  | 'owned_by_other_module'
  | 'duplicate_declaration'
  | 'foreign_prefix';

export type EntityConflict = {
  readonly qualified: string;
  readonly kind: EntityConflictKind | string;
};

export type ModuleEntityPlan = {
  readonly moduleId: string;
  readonly create: readonly string[];
  readonly keep: readonly string[];
  readonly conflicts: readonly EntityConflict[];
  readonly installable: boolean;
};

export type BuildModuleEntityPlanInput = {
  readonly moduleId: string;
  readonly declared: readonly string[];
  readonly existing: readonly ExistingEntityType[];
};

export function buildModuleEntityPlan(
  _input: unknown,
): Result<ModuleEntityPlan, ValidationError> {
  throw new Error('не реализовано');
}
