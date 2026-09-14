/**
 * Platform Block Contract — buildLoadPlan.
 * Partitions manifests into accepted load order and rejected modules.
 */

import { type Result, ok, err, ValidationError } from '@krona/core';
import { type BlockManifest } from './BlockContract.js';
import { resolveModuleLoadOrder } from './load-order.js';
import { validateBlockManifest } from './validate-manifest.js';

export interface RejectedModule {
  /** id из манифеста, если его удалось прочитать; иначе '' */
  readonly moduleId: string;
  /** Позиция во входном массиве — чтобы отличить безымянные записи друг от друга. */
  readonly index: number;
  /** 'invalid_manifest' | 'duplicate_module_id' | 'missing_dependency' | 'dependency_cycle' */
  readonly reason: string;
}

export interface LoadPlan {
  /** Идентификаторы модулей в порядке загрузки — только годные. */
  readonly order: readonly string[];
  /** Принятые манифесты, в том же порядке, что и order. */
  readonly modules: readonly BlockManifest[];
  /** Отвергнутые, отсортированы по index по возрастанию. */
  readonly rejected: readonly RejectedModule[];
}

/** Own-property only (prototype-safe). */
function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/** Safe extraction of string moduleId from raw input without prototype pollution. */
function extractModuleId(item: unknown): string {
  if (item === null || typeof item !== 'object' || Array.isArray(item)) {
    return '';
  }
  if (!hasOwn(item, 'id')) {
    return '';
  }
  const rawId = (item as Record<string, unknown>).id;
  if (typeof rawId !== 'string' || rawId.trim().length === 0) {
    return '';
  }
  return rawId;
}

/** Deterministic string comparison (< / > only, host/locale independent). */
function compareAsc(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Finds all module IDs that participate in at least one cycle using Tarjan's SCC algorithm.
 * An SCC represents a cycle if it has > 1 nodes, or 1 node with a self-loop.
 */
function findCycleModuleIds(candidates: Map<string, BlockManifest>): Set<string> {
  const cycleIds = new Set<string>();

  // Build adjacency list: node -> its dependencies that are currently in candidates.
  const adj = new Map<string, string[]>();
  for (const [id, manifest] of candidates) {
    const neighbors: string[] = [];

    // Hard dependencies
    for (const dep of manifest.dependencies) {
      if (candidates.has(dep)) {
        neighbors.push(dep);
      }
    }

    // Optional dependencies (only constrain order / cycles if present in candidate set)
    const optionals = manifest.optionalDependencies ?? [];
    for (const dep of optionals) {
      if (candidates.has(dep)) {
        neighbors.push(dep);
      }
    }

    neighbors.sort(compareAsc);
    adj.set(id, neighbors);
  }

  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];

  function strongConnect(u: string): void {
    indices.set(u, index);
    lowlink.set(u, index);
    index++;
    stack.push(u);
    onStack.add(u);

    const neighbors = adj.get(u) ?? [];
    for (const v of neighbors) {
      if (!indices.has(v)) {
        strongConnect(v);
        const uLow = lowlink.get(u)!;
        const vLow = lowlink.get(v)!;
        if (vLow < uLow) {
          lowlink.set(u, vLow);
        }
      } else if (onStack.has(v)) {
        const uLow = lowlink.get(u)!;
        const vIndex = indices.get(v)!;
        if (vIndex < uLow) {
          lowlink.set(u, vIndex);
        }
      }
    }

    if (lowlink.get(u) === indices.get(u)) {
      const scc: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        scc.push(w);
      } while (w !== u);

      if (scc.length > 1) {
        for (const id of scc) {
          cycleIds.add(id);
        }
      } else if (scc.length === 1) {
        const singleId = scc[0]!;
        const neighborsOfSingle = adj.get(singleId) ?? [];
        if (neighborsOfSingle.includes(singleId)) {
          cycleIds.add(singleId);
        }
      }
    }
  }

  const sortedCandidateIds = Array.from(candidates.keys()).sort(compareAsc);
  for (const id of sortedCandidateIds) {
    if (!indices.has(id)) {
      strongConnect(id);
    }
  }

  return cycleIds;
}

export function buildLoadPlan(rawManifests: unknown): Result<LoadPlan, ValidationError> {
  if (!Array.isArray(rawManifests)) {
    return err(new ValidationError({ field: 'manifests', reason: 'invalid_type' }));
  }

  if (rawManifests.length === 0) {
    return ok(
      Object.freeze({
        order: Object.freeze([]),
        modules: Object.freeze([]),
        rejected: Object.freeze([]),
      }),
    );
  }

  const rejected: RejectedModule[] = [];
  const validCandidates: { manifest: BlockManifest; index: number }[] = [];
  const seenModuleIds = new Set<string>();

  // Pass 1: validate each manifest and deduplicate IDs
  for (let i = 0; i < rawManifests.length; i++) {
    const rawItem = rawManifests[i];
    const valRes = validateBlockManifest(rawItem);
    if (!valRes.ok) {
      rejected.push({
        moduleId: extractModuleId(rawItem),
        index: i,
        reason: 'invalid_manifest',
      });
      continue;
    }

    const manifest = valRes.value;
    if (seenModuleIds.has(manifest.id)) {
      rejected.push({
        moduleId: manifest.id,
        index: i,
        reason: 'duplicate_module_id',
      });
      continue;
    }

    seenModuleIds.add(manifest.id);
    validCandidates.push({ manifest, index: i });
  }

  // Candidate map for dependency and cycle resolution
  const candidateMap = new Map<string, { manifest: BlockManifest; index: number }>();
  for (const item of validCandidates) {
    candidateMap.set(item.manifest.id, item);
  }

  // Pass 2: cascade resolution of missing dependencies and cycles until stable
  while (true) {
    // 1. Missing dependency check (cascading)
    const missingInThisRound: string[] = [];
    for (const [id, entry] of candidateMap) {
      let hasMissing = false;
      for (const dep of entry.manifest.dependencies) {
        if (!candidateMap.has(dep)) {
          hasMissing = true;
          break;
        }
      }
      if (hasMissing) {
        missingInThisRound.push(id);
      }
    }

    if (missingInThisRound.length > 0) {
      for (const id of missingInThisRound) {
        const entry = candidateMap.get(id)!;
        rejected.push({
          moduleId: id,
          index: entry.index,
          reason: 'missing_dependency',
        });
        candidateMap.delete(id);
      }
      continue;
    }

    // 2. Cycle detection across surviving candidates
    const manifestsMap = new Map<string, BlockManifest>();
    for (const [id, entry] of candidateMap) {
      manifestsMap.set(id, entry.manifest);
    }

    const cycleIds = findCycleModuleIds(manifestsMap);
    if (cycleIds.size > 0) {
      const toReject: { id: string; index: number }[] = [];
      for (const id of cycleIds) {
        const entry = candidateMap.get(id)!;
        toReject.push({ id, index: entry.index });
      }
      toReject.sort((a, b) => a.index - b.index);

      for (const { id, index } of toReject) {
        rejected.push({
          moduleId: id,
          index,
          reason: 'dependency_cycle',
        });
        candidateMap.delete(id);
      }
      continue;
    }

    // Stabilized
    break;
  }

  // Pass surviving manifests in original input order to resolveModuleLoadOrder
  const survivingManifests = validCandidates
    .filter((c) => candidateMap.has(c.manifest.id))
    .map((c) => c.manifest);

  const orderResult = resolveModuleLoadOrder(survivingManifests);
  if (!orderResult.ok) {
    return orderResult;
  }
  const order = orderResult.value;

  const manifestById = new Map<string, BlockManifest>();
  for (const m of survivingManifests) {
    manifestById.set(m.id, m);
  }

  function deepFreezeClone<T>(obj: T): T {
    if (obj === null || typeof obj !== 'object') {
      return obj;
    }
    if (Array.isArray(obj)) {
      return Object.freeze(obj.map(deepFreezeClone)) as unknown as T;
    }
    const clone: Record<string, unknown> = {};
    for (const key of Object.keys(obj)) {
      if (hasOwn(obj as object, key)) {
        Object.defineProperty(clone, key, {
          value: deepFreezeClone((obj as Record<string, unknown>)[key]),
          enumerable: true,
          writable: false,
          configurable: false,
        });
      }
    }
    return Object.freeze(clone) as T;
  }

  const modules = order.map((id) => deepFreezeClone(manifestById.get(id)!));

  // Rejected sorted by index numerically ascending
  rejected.sort((a, b) => a.index - b.index);

  const frozenRejected = Object.freeze(rejected.map((r) => Object.freeze({ ...r })));

  return ok(
    Object.freeze({
      order: Object.freeze([...order]),
      modules: Object.freeze([...modules]),
      rejected: frozenRejected,
    }),
  );
}
