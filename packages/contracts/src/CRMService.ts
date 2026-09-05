import type { Page, CursorPaginationParams, MoneyTransport } from './types.js';

export type DealStatus = 'open' | 'won' | 'lost';
export type CustomerType = 'contact' | 'company';

export interface DealDto {
  id: string;
  title: string;
  customer_type: CustomerType;
  customer_id: string;
  pipeline_id?: string;
  stage_id: string;
  amount: MoneyTransport;
  currency_code: string; // From OpenAPI, but core says MoneyTransport. I'll include both to satisfy TS if needed, or just follow OpenAPI? Wait, DealWriteRequest needs amount & currency_code. I will make amount MoneyTransport.
  status: DealStatus;
  owner_id?: string;
  expected_close_date?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContactDto {
  id: string;
  company_id?: string | null;
  first_name: string;
  last_name: string;
  email?: string | null;
  phone?: string | null;
  custom_fields?: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface DealCreateParams {
  title: string;
  customer_type: CustomerType;
  customer_id: string;
  stage_id: string;
  amount: MoneyTransport;
  currency_code: string;
  status?: DealStatus;
}

export interface DealUpdateParams {
  title?: string;
  stage_id?: string;
  amount?: MoneyTransport;
  currency_code?: string;
  status?: DealStatus;
}

export interface DealFilters {
  status?: DealStatus;
  stage_id?: string;
}

export interface CRMService {
  list(params: CursorPaginationParams & DealFilters): Promise<Page<DealDto>>;
  get(id: string): Promise<DealDto | null>;
  create(data: DealCreateParams): Promise<DealDto>;
  update(id: string, data: DealUpdateParams): Promise<DealDto>;
  listContacts(params?: CursorPaginationParams): Promise<Page<ContactDto>>;
}

