import { CRMService, DealDto, DealCreateParams, DealUpdateParams, DealFilters, ContactDto } from '../CRMService.js';
import { Page, CursorPaginationParams } from '../types.js';

const generateUlid = () => {
  const chars = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  return Array.from({length: 26}, () => chars[Math.floor(Math.random() * chars.length)]).join('');
};

const delay = <T>(ms: number, value: T | (() => T)): Promise<T> =>
  new Promise((resolve) => setTimeout(() => {
    if (typeof value === 'function') {
      resolve((value as () => T)());
    } else {
      resolve(value);
    }
  }, ms));

export class MockCRMService implements CRMService {
  private deals: DealDto[] = [
    { 
      id: '01HGRM3Q24T8Z3VX25R8A2Q3Y1', 
      title: 'Deal A', 
      customer_type: 'contact', 
      customer_id: '01HGRM3Q24T8Z3VX25R8A2Q3Y2', 
      stage_id: '01HGRM3Q24T8Z3VX25R8A2Q3Y3',
      amount: { amount_minor: '50000', currency_code: 'USD' }, 
      currency_code: 'USD',
      status: 'open', 
      created_at: '2023-01-01T00:00:00.000Z', 
      updated_at: '2023-01-01T00:00:00.000Z' 
    }
  ];
  
  private contacts: ContactDto[] = [
    { 
      id: '01HGRM3Q24T8Z3VX25R8A2Q3Y2', 
      first_name: 'John', 
      last_name: 'Doe', 
      email: 'john@example.com', 
      created_at: '2023-01-01T00:00:00.000Z',
      updated_at: '2023-01-01T00:00:00.000Z'
    }
  ];

  list(_params: CursorPaginationParams & DealFilters): Promise<Page<DealDto>> {
    return delay(300, { items: this.deals, nextCursor: null, hasMore: false });
  }
  get(id: string): Promise<DealDto | null> {
    const d = this.deals.find(x => x.id === id) || null;
    if (!d) return Promise.reject(new Error('Not found'));
    return delay(200, d);
  }
  create(data: DealCreateParams): Promise<DealDto> {
    const d: DealDto = {
      id: generateUlid(),
      title: data.title,
      customer_type: data.customer_type,
      customer_id: data.customer_id,
      stage_id: data.stage_id,
      amount: data.amount,
      currency_code: data.currency_code,
      status: data.status || 'open',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    this.deals.push(d);
    return delay(400, d);
  }
  update(id: string, data: DealUpdateParams): Promise<DealDto> {
    const d = this.deals.find(x => x.id === id);
    if (!d) return Promise.reject(new Error('Not found'));
    Object.assign(d, data, { updated_at: new Date().toISOString() });
    return delay(400, d);
  }
  listContacts(_params: CursorPaginationParams = {}): Promise<Page<ContactDto>> {
    return delay(300, { items: this.contacts, nextCursor: null, hasMore: false });
  }
}