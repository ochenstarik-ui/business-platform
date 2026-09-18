import { ValidationError } from './errors.js';
import type { ExistingEntityType, ModuleEntityPlan } from './module-entity-plan.js';
import type { DeclaredField, ModuleFieldPlan } from './module-field-plan.js';
import type { Result } from './result.js';

export type DeclaredEntityFields = {
  readonly entityType: string;
  readonly fields: readonly DeclaredField[];
};

export type ModuleInstallSummary = {
  readonly moduleId: string;
  readonly entities: ModuleEntityPlan;
  readonly fields: readonly ModuleFieldPlan[];
  readonly installable: boolean;
};

export type BuildModuleInstallSummaryInput = {
  readonly moduleId: string;
  readonly declaredEntities: readonly string[];
  readonly existingEntities: readonly ExistingEntityType[];
  readonly declaredFields: readonly DeclaredEntityFields[];
  readonly existingFields: readonly DeclaredEntityFields[];
};

export function buildModuleInstallSummary(
  _input: unknown,
): Result<ModuleInstallSummary, ValidationError> {
  throw new Error('не реализовано');
}
