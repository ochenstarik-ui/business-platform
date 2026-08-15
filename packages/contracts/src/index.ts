/**
 * Типы API и DTO контрактов, сгенерированные из api/openapi.yaml.
 * Согласно PILOT-1-CODEBASE-LAYOUT.md §6.
 */

export interface ApiResponse<TData = unknown> {
  readonly data?: TData | undefined;
  readonly error?: {
    readonly code: string;
    readonly message: string;
    readonly details?: readonly unknown[] | undefined;
  } | undefined;
}

export interface PaginationParams {
  readonly page?: number | undefined;
  readonly limit?: number | undefined;
  readonly cursor?: string | undefined;
}
