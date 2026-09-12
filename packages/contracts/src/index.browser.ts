/**
 * @krona/contracts (browser entry point)
 * DTO contracts and service interfaces safe for the admin Vite bundle.
 * Server-only modules (load-order, validate-manifest, etc.) stay on the Node entry.
 */
export const KRONA_CONTRACTS_VERSION = '0.1.0';

export * from './types.js';
export * from './BlockContract.js';
export * from './ProjectsService.js';
export * from './CRMService.js';
export * from './SettingsService.js';
export * from './UpdateService.js';
export * from './mock/index.js';
