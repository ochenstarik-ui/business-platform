/**
 * @krona/contracts
 * Generated OpenAPI types, DTO contracts, and service interfaces.
 */
export const KRONA_CONTRACTS_VERSION = '0.1.0';

export * from './types.js';
export * from './BlockContract.js';
export * from './ProjectsService.js';
export * from './CRMService.js';
export * from './SettingsService.js';
export * from './UpdateService.js';
export * from './mock/index.js';
export { resolveModuleLoadOrder } from './load-order.js';
export { validateBlockManifest } from './validate-manifest.js';
export {
  type PromoteRoute,
  type PromoteTargetIndex,
  buildPromoteTargetIndex,
} from './promote-index.js';
export {
  type EntityOwner,
  type EntityIndex,
  buildEntityIndex,
} from './entity-index.js';
export {
  type ManifestChangeKind,
  type ManifestListDiff,
  type ManifestDiff,
  diffBlockManifests,
} from './manifest-diff.js';
export {
  type RejectedModule,
  type LoadPlan,
  buildLoadPlan,
} from './load-plan.js';
export { validatePromoteRequest } from './validate-promote.js';
export { resolvePromoteRoute } from './resolve-promote.js';
export {
  type ModuleCatalogEntry,
  buildModuleCatalogEntry,
} from './catalog-entry.js';
export { type ManifestReport, buildManifestReport } from './manifest-report.js';
