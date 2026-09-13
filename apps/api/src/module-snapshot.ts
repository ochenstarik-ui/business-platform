import { type Result, ValidationError } from '@krona/core';
import { type ModuleMountTable } from './module-mount.js';
import { type ModulePermissionRegistry } from './module-permissions.js';
import { type ModuleEventRoutes } from './module-events.js';
import { type UiExtensionIndex } from './ui-extensions.js';

export interface ModuleSnapshotEntry {
  readonly moduleId: string;
  readonly apiPrefix: string;
  readonly enabled: boolean;
  readonly permissionCount: number;
  readonly emittedEventCount: number;
  readonly uiSlotCount: number;
}

export interface ModuleSnapshot {
  readonly modules: readonly ModuleSnapshotEntry[]; // по возрастанию moduleId
  readonly totalModules: number;
  readonly enabledModules: number;
  readonly danglingConsumedCount: number;           // события без издателя
}

export function buildModuleSnapshot(_input: unknown): Result<ModuleSnapshot, ValidationError> {
  throw new Error('не реализовано');
}
