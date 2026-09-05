import type { Page, CursorPaginationParams, MoneyTransport } from './types.js';

export type ProjectStatus = 'NEW' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

export interface ProjectDto {
  id: string;
  name: string;
  description: string;
  status: ProjectStatus;
  budget: MoneyTransport;
  created_at: string;
  updated_at: string;
}

export interface ProjectCreateParams {
  name: string;
  description?: string;
  status?: ProjectStatus;
  budget?: MoneyTransport;
}

export interface ProjectUpdateParams {
  name?: string;
  description?: string;
  status?: ProjectStatus;
  budget?: MoneyTransport;
}

export interface ProjectFilters {
  status?: ProjectStatus;
  search?: string;
}

export interface ProjectsService {
  list(params: CursorPaginationParams & ProjectFilters): Promise<Page<ProjectDto>>;
  get(id: string): Promise<ProjectDto | null>;
  create(data: ProjectCreateParams): Promise<ProjectDto>;
  update(id: string, data: ProjectUpdateParams): Promise<ProjectDto>;
}
