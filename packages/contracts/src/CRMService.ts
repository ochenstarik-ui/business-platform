import { PaginatedResult, PaginationParams, Money } from './types.js';

export type DealStatus = 'NEW' | 'NEGOTIATION' | 'WON' | 'LOST';

export interface DealDto {
  id: string;
  title: string;
  client_id: string;
  amount: Money;
  status: DealStatus;
  created_at: string;
  updated_at: string;
}

export interface ContactDto {
  id: string;
  name: string;
  email: string;
  phone?: string;
  created_at: string;
}

export interface DealCreateParams {
  title: string;
  client_id: string;
  amount: Money;
  status?: DealStatus;
}

export interface DealUpdateParams {
  title?: string;
  client_id?: string;
  amount?: Money;
  status?: DealStatus;
}

export interface DealFilters {
  status?: DealStatus;
  client_id?: string;
}

export interface CRMService {
  list(params: PaginationParams & DealFilters): Promise<PaginatedResult<DealDto>>;
  get(id: string): Promise<DealDto | null>;
  create(data: DealCreateParams): Promise<DealDto>;
  update(id: string, data: DealUpdateParams): Promise<DealDto>;
  
  listContacts(params?: PaginationParams): Promise<PaginatedResult<ContactDto>>;
}
