import { PaginatedResult, PaginationParams } from './types.js';

export interface SettingDto {
  key: string;
  value: string;
  description: string;
}

export interface SettingCreateParams {
  key: string;
  value: string;
  description?: string;
}

export interface SettingUpdateParams {
  value?: string;
  description?: string;
}

export interface SettingFilters {
  search?: string;
}

export interface SettingsService {
  list(params: PaginationParams & SettingFilters): Promise<PaginatedResult<SettingDto>>;
  get(key: string): Promise<SettingDto | null>;
  create(data: SettingCreateParams): Promise<SettingDto>;
  update(key: string, data: SettingUpdateParams): Promise<SettingDto>;
}
