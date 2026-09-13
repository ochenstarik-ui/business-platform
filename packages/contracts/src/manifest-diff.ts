import { type Result, ok, err, ValidationError } from '@krona/core';
import { type BlockManifest } from './BlockContract.js';
import { validateBlockManifest } from './validate-manifest.js';

export type ManifestChangeKind = 'added' | 'removed';

export interface ManifestListDiff {
  readonly added: readonly string[];
  readonly removed: readonly string[];
}

export interface ManifestDiff {
  readonly moduleId: string;
  /** Версии как они записаны в манифестах; отсутствие — пустая строка. */
  readonly fromVersion: string;
  readonly toVersion: string;
  readonly permissions: ManifestListDiff;
  readonly entities: ManifestListDiff;
  readonly eventsEmitted: ManifestListDiff;
  readonly eventsConsumed: ManifestListDiff;
  readonly dependencies: ManifestListDiff;
  /** null, если префикс не менялся. */
  readonly apiPrefixChanged: { readonly from: string; readonly to: string } | null;
  /** true, если появились новые права — обновление требует явного подтверждения. */
  readonly requiresReconsent: boolean;
  /** true, если что-то исчезло: права к отзыву, сущности без владельца, порванные маршруты. */
  readonly hasBreakingRemovals: boolean;
}

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

function getOwnString(manifest: object, prop: string): string {
  if (hasOwn(manifest, prop)) {
    const val = (manifest as Record<string, unknown>)[prop];
    if (typeof val === 'string') {
      return val;
    }
  }
  return '';
}

function getOwnStringList(manifest: object, prop: string): readonly string[] {
  if (hasOwn(manifest, prop)) {
    const val = (manifest as Record<string, unknown>)[prop];
    if (Array.isArray(val)) {
      const items: string[] = [];
      for (let i = 0; i < val.length; i++) {
        const item = val[i];
        if (typeof item === 'string') {
          items.push(item);
        }
      }
      return items;
    }
  }
  return [];
}

function compareAsc(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function diffList(prevList: readonly string[], nextList: readonly string[]): ManifestListDiff {
  const prevSet = new Set(prevList);
  const nextSet = new Set(nextList);

  const added: string[] = [];
  for (const item of nextSet) {
    if (!prevSet.has(item)) {
      added.push(item);
    }
  }

  const removed: string[] = [];
  for (const item of prevSet) {
    if (!nextSet.has(item)) {
      removed.push(item);
    }
  }

  added.sort(compareAsc);
  removed.sort(compareAsc);

  return Object.freeze({
    added: Object.freeze(added),
    removed: Object.freeze(removed),
  });
}

export function diffBlockManifests(
  prev: unknown,
  next: unknown,
): Result<ManifestDiff, ValidationError> {
  const prevResult = validateBlockManifest(prev);
  if (!prevResult.ok) {
    return err(new ValidationError({ field: 'prev', reason: 'invalid_manifest' }));
  }

  const nextResult = validateBlockManifest(next);
  if (!nextResult.ok) {
    return err(new ValidationError({ field: 'next', reason: 'invalid_manifest' }));
  }

  const prevManifest: BlockManifest = prevResult.value;
  const nextManifest: BlockManifest = nextResult.value;

  const prevId = getOwnString(prevManifest, 'id');
  const nextId = getOwnString(nextManifest, 'id');

  if (prevId !== nextId) {
    return err(new ValidationError({ field: 'id', reason: 'module_mismatch' }));
  }

  const moduleId = prevId;
  const fromVersion = getOwnString(prevManifest, 'version');
  const toVersion = getOwnString(nextManifest, 'version');

  const permissions = diffList(
    getOwnStringList(prevManifest, 'permissions'),
    getOwnStringList(nextManifest, 'permissions'),
  );

  const entities = diffList(
    getOwnStringList(prevManifest, 'entities'),
    getOwnStringList(nextManifest, 'entities'),
  );

  const eventsEmitted = diffList(
    getOwnStringList(prevManifest, 'eventsEmitted'),
    getOwnStringList(nextManifest, 'eventsEmitted'),
  );

  const eventsConsumed = diffList(
    getOwnStringList(prevManifest, 'eventsConsumed'),
    getOwnStringList(nextManifest, 'eventsConsumed'),
  );

  const dependencies = diffList(
    getOwnStringList(prevManifest, 'dependencies'),
    getOwnStringList(nextManifest, 'dependencies'),
  );

  const fromPrefix = getOwnString(prevManifest, 'apiPrefix');
  const toPrefix = getOwnString(nextManifest, 'apiPrefix');
  const apiPrefixChanged =
    fromPrefix === toPrefix
      ? null
      : Object.freeze({
          from: fromPrefix,
          to: toPrefix,
        });

  const requiresReconsent = permissions.added.length > 0;

  const hasBreakingRemovals =
    permissions.removed.length > 0 ||
    entities.removed.length > 0 ||
    apiPrefixChanged !== null;

  const diff: ManifestDiff = Object.freeze({
    moduleId,
    fromVersion,
    toVersion,
    permissions,
    entities,
    eventsEmitted,
    eventsConsumed,
    dependencies,
    apiPrefixChanged,
    requiresReconsent,
    hasBreakingRemovals,
  });

  return ok(diff);
}
