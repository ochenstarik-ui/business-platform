import type { RequestContext } from '@business-platform/core';

export interface ImportResult {
  readonly processedRows: number;
  readonly errors: readonly string[];
}

export class ImportService {
  importCsv(_ctx: RequestContext, _csvContent: string): ImportResult {
    return {
      processedRows: 0,
      errors: [],
    };
  }
}
