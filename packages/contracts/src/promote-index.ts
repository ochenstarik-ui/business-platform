/**
 * Cross-block promote target index builder.
 * Builds index of allowed promote routes between blocks from manifests.
 */

import { err, ok, type Result, ValidationError } from '@krona/core';
import { type BlockManifest, type PromoteTarget } from './BlockContract.js';

export type { BlockManifest, PromoteTarget };

export interface PromoteRoute {
  readonly sourceModuleId: string;   // кто предлагает перевод
  readonly target: string;           // '<block>.<Entity>'
  readonly targetModuleId: string;   // чей это блок (по короткому имени из target)
  readonly label: string;
  readonly command: string;
}

export interface PromoteTargetIndex {
  /** доступные переводы, по возрастанию: sourceModuleId, затем target */
  readonly routes: readonly PromoteRoute[];
  /** объявленные цели, чей блок не установлен: '<sourceModuleId> -> <target>' */
  readonly unavailable: readonly string[];
}

/** reverse-DNS: ru.krona.<segment…>, lowercase letters/digits/dots, ≥3 segments */
export const MODULE_ID_RE = /^ru\.krona\.[a-z0-9]+(?:\.[a-z0-9]+)*$/;

/** target segment 1: lowercase letters and digits */
const TARGET_BLOCK_RE = /^[a-z0-9]+$/;

/** target segment 2: starts with uppercase letter, followed by letters/digits */
const TARGET_ENTITY_RE = /^[A-Z][A-Za-z0-9]*$/;

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function compareAsc(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Builds cross-block promote target index from an unknown list of block manifests.
 */
export function buildPromoteTargetIndex(
  manifests: unknown,
): Result<PromoteTargetIndex, ValidationError> {
  if (!Array.isArray(manifests)) {
    return err(new ValidationError({ field: 'manifests', reason: 'invalid_type' }));
  }

  if (manifests.length === 0) {
    return ok(
      Object.freeze({
        routes: Object.freeze([]),
        unavailable: Object.freeze([]),
      }),
    );
  }

  const seenModuleIds = new Set<string>();
  const manifestsByShortName = new Map<string, Record<string, unknown>>();

  // Pass 1: Validate manifests array items, IDs, duplicate IDs, and index by short name
  for (let i = 0; i < manifests.length; i++) {
    const item = manifests[i];
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      return err(new ValidationError({ field: 'id', reason: 'invalid_id' }));
    }

    const rec = item as Record<string, unknown>;
    if (!hasOwn(rec, 'id')) {
      return err(new ValidationError({ field: 'id', reason: 'invalid_id' }));
    }

    const id = rec.id;
    if (typeof id !== 'string' || !MODULE_ID_RE.test(id)) {
      return err(new ValidationError({ field: 'id', reason: 'invalid_id' }));
    }

    if (seenModuleIds.has(id)) {
      return err(new ValidationError({ field: 'id', reason: 'duplicate_module_id' }));
    }
    seenModuleIds.add(id);

    const lastDotIndex = id.lastIndexOf('.');
    const shortName = id.slice(lastDotIndex + 1);
    if (!manifestsByShortName.has(shortName)) {
      manifestsByShortName.set(shortName, rec);
    }
  }

  // Pass 2: Validate promote targets and resolve routes / unavailables
  const seenPairs = new Set<string>();
  const routes: PromoteRoute[] = [];
  const unavailable: string[] = [];

  for (let i = 0; i < manifests.length; i++) {
    const rec = manifests[i] as Record<string, unknown>;
    const sourceModuleId = rec.id as string;

    if (!hasOwn(rec, 'promoteTargets') || rec.promoteTargets === undefined) {
      continue;
    }

    const rawTargets = rec.promoteTargets;
    if (!Array.isArray(rawTargets)) {
      return err(new ValidationError({ field: 'promoteTargets', reason: 'invalid_target' }));
    }

    for (let j = 0; j < rawTargets.length; j++) {
      const targetItem = rawTargets[j];
      if (typeof targetItem !== 'object' || targetItem === null || Array.isArray(targetItem)) {
        return err(new ValidationError({ field: 'promoteTargets', reason: 'invalid_target' }));
      }

      const targetRec = targetItem as Record<string, unknown>;
      if (
        !hasOwn(targetRec, 'target') ||
        !hasOwn(targetRec, 'label') ||
        !hasOwn(targetRec, 'command')
      ) {
        return err(new ValidationError({ field: 'promoteTargets', reason: 'invalid_target' }));
      }

      const rawTarget = targetRec.target;
      const rawLabel = targetRec.label;
      const rawCommand = targetRec.command;

      if (
        !isNonEmptyString(rawTarget) ||
        !isNonEmptyString(rawLabel) ||
        !isNonEmptyString(rawCommand)
      ) {
        return err(new ValidationError({ field: 'promoteTargets', reason: 'invalid_target' }));
      }

      const dotIndex = rawTarget.indexOf('.');
      if (dotIndex <= 0 || dotIndex === rawTarget.length - 1) {
        return err(new ValidationError({ field: 'promoteTargets', reason: 'invalid_target' }));
      }

      const blockPart = rawTarget.slice(0, dotIndex);
      const entityPart = rawTarget.slice(dotIndex + 1);

      if (entityPart.includes('.')) {
        return err(new ValidationError({ field: 'promoteTargets', reason: 'invalid_target' }));
      }

      if (!TARGET_BLOCK_RE.test(blockPart) || !TARGET_ENTITY_RE.test(entityPart)) {
        return err(new ValidationError({ field: 'promoteTargets', reason: 'invalid_target' }));
      }

      const pairKey = `${sourceModuleId}::${rawTarget}`;
      if (seenPairs.has(pairKey)) {
        return err(
          new ValidationError({
            field: 'promoteTargets',
            reason: 'duplicate_promote_target',
          }),
        );
      }
      seenPairs.add(pairKey);

      const targetManifest = manifestsByShortName.get(blockPart);
      if (targetManifest) {
        let hasEntity = false;
        if (hasOwn(targetManifest, 'entities')) {
          const entities = targetManifest.entities;
          hasEntity =
            Array.isArray(entities) &&
            entities.some((e) => typeof e === 'string' && e === entityPart);
        }

        if (!hasEntity) {
          return err(
            new ValidationError({
              field: 'promoteTargets',
              reason: 'unknown_target_entity',
            }),
          );
        }

        const targetModuleId = targetManifest.id as string;
        routes.push(
          Object.freeze({
            sourceModuleId,
            target: rawTarget,
            targetModuleId,
            label: rawLabel,
            command: rawCommand,
          }),
        );
      } else {
        unavailable.push(`${sourceModuleId} -> ${rawTarget}`);
      }
    }
  }

  routes.sort((a, b) => {
    const cmpSource = compareAsc(a.sourceModuleId, b.sourceModuleId);
    if (cmpSource !== 0) {
      return cmpSource;
    }
    return compareAsc(a.target, b.target);
  });

  unavailable.sort(compareAsc);

  return ok(
    Object.freeze({
      routes: Object.freeze(routes),
      unavailable: Object.freeze(unavailable),
    }),
  );
}
