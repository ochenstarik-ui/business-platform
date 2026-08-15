/**
 * Публичный фасад модуля CRM.
 * Согласно PILOT-1-CODEBASE-LAYOUT.md §2 (единственный публичный файл index.ts).
 */

export type { Contact } from './domain/contact.js';
export { CrmService } from './application/crm-service.js';
