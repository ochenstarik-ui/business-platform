import { ValidationError } from './errors.js';
import type { Result } from './result.js';

export type DeclaredField = {
  readonly key: string;
  readonly fieldType: string;
  readonly isRequired: boolean;
};

export type FieldConflictKind =
  | 'type_mismatch'
  | 'required_mismatch'
  | 'duplicate_declaration';

export type FieldConflict = {
  readonly key: string;
  readonly kind: FieldConflictKind;
};

export type ModuleFieldPlan = {
  readonly entityType: string;
  readonly create: readonly string[];
  readonly keep: readonly string[];
  readonly conflicts: readonly FieldConflict[];
  readonly installable: boolean;
};

export type BuildModuleFieldPlanInput = {
  readonly entityType: string;
  readonly declared: readonly DeclaredField[];
  readonly existing: readonly DeclaredField[];
};

export function buildModuleFieldPlan(
  _input: unknown,
): Result<ModuleFieldPlan, ValidationError> {
  throw new Error('не реализовано');
}
