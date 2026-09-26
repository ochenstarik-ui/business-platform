import { ApiError } from '../crm/contacts-api-client.js';

export function isUnavailable(error: unknown): boolean {
  if (error instanceof ApiError) {
    return error.status === 503 || error.code.endsWith('_unavailable') || error.code === 'unavailable';
  }
  if (typeof error === 'object' && error !== null) {
    const record = error as Record<string, unknown>;
    return record['status'] === 503 || String(record['code'] ?? '').endsWith('_unavailable');
  }
  return false;
}
