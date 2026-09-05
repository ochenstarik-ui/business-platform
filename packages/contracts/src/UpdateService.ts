import type { Page, CursorPaginationParams } from './types.js';

export type UpdateStatus = 'PENDING' | 'DOWNLOADING' | 'INSTALLED' | 'FAILED';

export interface UpdateDto {
  id: string;
  version: string;
  release_notes: string;
  status: UpdateStatus;
  released_at: string;
}

export interface UpdateCreateParams {
  version: string;
  release_notes: string;
}

export interface UpdateUpdateParams {
  status?: UpdateStatus;
}

export interface UpdateFilters {
  status?: UpdateStatus;
}

export interface UpdateService {
  list(params: CursorPaginationParams & UpdateFilters): Promise<Page<UpdateDto>>;
  get(id: string): Promise<UpdateDto | null>;
  create(data: UpdateCreateParams): Promise<UpdateDto>;
  update(id: string, data: UpdateUpdateParams): Promise<UpdateDto>;
}
