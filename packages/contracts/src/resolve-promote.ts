/**
 * Resolves promote route between blocks from PromoteTargetIndex.
 * Platform Block Contract — resolvePromoteRoute.
 */

import { err, ok, type Result, ValidationError } from '@krona/core';
import { MODULE_ID_RE, type PromoteRoute, type PromoteTargetIndex } from './promote-index.js';
import { PROMOTE_TARGET_RE } from './validate-manifest.js';

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

/**
 * Resolves promote route for a given sourceModuleId and target from the index.
 */
export function resolvePromoteRoute(
  sourceModuleId: unknown,
  target: unknown,
  index: PromoteTargetIndex,
): Result<PromoteRoute, ValidationError> {
  if (typeof sourceModuleId !== 'string' || !MODULE_ID_RE.test(sourceModuleId)) {
    return err(new ValidationError({ field: 'sourceModuleId', reason: 'invalid_id' }));
  }

  if (typeof target !== 'string' || !PROMOTE_TARGET_RE.test(target)) {
    return err(new ValidationError({ field: 'target', reason: 'invalid_format' }));
  }

  if (
    typeof index !== 'object' ||
    index === null ||
    Array.isArray(index) ||
    !hasOwn(index, 'routes') ||
    !Array.isArray((index as unknown as Record<string, unknown>).routes)
  ) {
    return err(new ValidationError({ field: 'index', reason: 'invalid_type' }));
  }

  const indexRec = index as unknown as Record<string, unknown>;

  if (hasOwn(indexRec, 'unavailable') && Array.isArray(indexRec.unavailable)) {
    const unavailable = indexRec.unavailable as readonly unknown[];
    const unavailableKey = `${sourceModuleId} -> ${target}`;
    for (let i = 0; i < unavailable.length; i++) {
      if (unavailable[i] === unavailableKey) {
        return err(new ValidationError({ field: 'target', reason: 'target_unavailable' }));
      }
    }
  }

  const routes = indexRec.routes as readonly unknown[];
  let matchedRoute: PromoteRoute | null = null;

  for (let i = 0; i < routes.length; i++) {
    const item = routes[i];
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      continue;
    }
    const routeRec = item as Record<string, unknown>;
    if (
      hasOwn(routeRec, 'sourceModuleId') &&
      hasOwn(routeRec, 'target') &&
      routeRec.sourceModuleId === sourceModuleId &&
      routeRec.target === target
    ) {
      if (matchedRoute !== null) {
        return err(new ValidationError({ field: 'target', reason: 'ambiguous_route' }));
      }
      matchedRoute = item as PromoteRoute;
    }
  }

  if (matchedRoute === null) {
    return err(new ValidationError({ field: 'target', reason: 'route_not_found' }));
  }

  return ok(Object.freeze(matchedRoute));
}
