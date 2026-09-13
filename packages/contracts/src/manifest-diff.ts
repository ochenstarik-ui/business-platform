import { type Result, ValidationError } from '@krona/core';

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

export function diffBlockManifests(
  _prev: unknown,
  _next: unknown,
): Result<ManifestDiff, ValidationError> {
  throw new Error('не реализовано');
}
