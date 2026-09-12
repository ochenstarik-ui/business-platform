/**
 * Module load-order resolution for BlockManifest graphs.
 * Topological sort over hard dependencies (+ present optionalDependencies).
 */

import { err, ok, type Result } from '../../core/src/result.js';
import { ValidationError } from '../../core/src/errors.js';
import { type BlockManifest } from './BlockContract.js';

function validationErr(field: string, reason: string): Result<string[], ValidationError> {
  return err(new ValidationError({ field, reason }));
}

/**
 * Resolves the order in which modules must load given their dependency graph.
 *
 * Hard `dependencies` must be present in the set. `optionalDependencies` only
 * constrain order when the optional module is also in the set; otherwise they
 * are ignored. Tie-break among ready nodes preserves original input order.
 */
export function resolveModuleLoadOrder(
  manifests: readonly BlockManifest[],
): Result<string[], ValidationError> {
  if (manifests.length === 0) {
    return ok([]);
  }

  const byId = new Map<string, BlockManifest>();
  const indexById = new Map<string, number>();

  for (let i = 0; i < manifests.length; i++) {
    const manifest = manifests[i]!;
    const id = manifest.id;
    if (byId.has(id)) {
      return validationErr('id', 'duplicate_module_id');
    }
    byId.set(id, manifest);
    indexById.set(id, i);
  }

  const dependents = new Map<string, Set<string>>();
  const indegree = new Map<string, number>();

  for (const id of byId.keys()) {
    dependents.set(id, new Set());
    indegree.set(id, 0);
  }

  const addEdge = (fromDep: string, toDependent: string): void => {
    const bucket = dependents.get(fromDep);
    if (!bucket || bucket.has(toDependent)) {
      return;
    }
    bucket.add(toDependent);
    indegree.set(toDependent, (indegree.get(toDependent) ?? 0) + 1);
  };

  for (const manifest of manifests) {
    const id = manifest.id;

    for (const dep of manifest.dependencies) {
      if (!byId.has(dep)) {
        return validationErr('dependencies', 'missing_dependency');
      }
      if (dep === id) {
        return validationErr('dependencies', 'dependency_cycle');
      }
      addEdge(dep, id);
    }

    const optionals = manifest.optionalDependencies ?? [];
    for (const dep of optionals) {
      if (!byId.has(dep)) {
        continue;
      }
      if (dep === id) {
        return validationErr('dependencies', 'dependency_cycle');
      }
      addEdge(dep, id);
    }
  }

  const ready: string[] = [];
  for (const [id, deg] of indegree) {
    if (deg === 0) {
      ready.push(id);
    }
  }
  ready.sort((a, b) => (indexById.get(a) ?? 0) - (indexById.get(b) ?? 0));

  const order: string[] = [];
  while (ready.length > 0) {
    const id = ready.shift()!;
    order.push(id);

    const nextBatch: string[] = [];
    for (const dependent of dependents.get(id) ?? []) {
      const next = (indegree.get(dependent) ?? 0) - 1;
      indegree.set(dependent, next);
      if (next === 0) {
        nextBatch.push(dependent);
      }
    }
    nextBatch.sort((a, b) => (indexById.get(a) ?? 0) - (indexById.get(b) ?? 0));
    ready.push(...nextBatch);
    ready.sort((a, b) => (indexById.get(a) ?? 0) - (indexById.get(b) ?? 0));
  }

  if (order.length !== byId.size) {
    return validationErr('dependencies', 'dependency_cycle');
  }

  return ok(order);
}
