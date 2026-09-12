import { type Result, ValidationError } from '@krona/core';
import { type MountedModule } from './module-route.js';

export interface ModuleMountTable {
  readonly modules: readonly MountedModule[]; // нормализованы, отсортированы по длине apiPrefix (специфичные раньше)
}

export function buildModuleMountTable(input: unknown): Result<ModuleMountTable, ValidationError> {
  void input;
  throw new Error('не реализовано');
}
