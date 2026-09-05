import { ProjectsService, ProjectDto, ProjectCreateParams, ProjectUpdateParams, ProjectFilters } from '../ProjectsService.js';
import { CRMService, DealDto, DealCreateParams, DealUpdateParams, DealFilters, ContactDto } from '../CRMService.js';
import { SettingsService, SettingDto, SettingCreateParams, SettingUpdateParams, SettingFilters } from '../SettingsService.js';
import { UpdateService, UpdateDto, UpdateCreateParams, UpdateUpdateParams, UpdateFilters } from '../UpdateService.js';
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

export class MockProjectsService implements ProjectsService {
  private projects: ProjectDto[] = [
    { id: '01HGRM3Q24T8Z3VX25R8A2Q3Y1', name: 'Project A', description: 'Desc A', status: 'NEW', budget: { amount_minor: '100000', currency_code: 'USD' }, created_at: '2023-01-01T00:00:00.000Z', updated_at: '2023-01-01T00:00:00.000Z' }
  ];

  list(_params: CursorPaginationParams & ProjectFilters): Promise<Page<ProjectDto>> {
    return delay(300, { items: this.projects, nextCursor: null, hasMore: false });
  }
  get(id: string): Promise<ProjectDto | null> {
    const p = this.projects.find(x => x.id === id) || null;
    return delay(200, p);
  }
  create(data: ProjectCreateParams): Promise<ProjectDto> {
    const p: ProjectDto = {
      id: generateUlid(),
      name: data.name,
      description: data.description || '',
      status: data.status || 'NEW',
      budget: data.budget || { amount_minor: '0', currency_code: 'USD' },
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    this.projects.push(p);
    return delay(400, p);
  }
  update(id: string, data: ProjectUpdateParams): Promise<ProjectDto> {
    const p = this.projects.find(x => x.id === id);
    if (!p) return Promise.reject(new Error('Not found'));
    Object.assign(p, data, { updated_at: new Date().toISOString() });
    return delay(400, p);
  }
}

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

export class MockSettingsService implements SettingsService {
  private settings: SettingDto[] = [
    { key: 'theme', value: 'dark', description: 'UI Theme' }
  ];

  list(_params: CursorPaginationParams & SettingFilters): Promise<Page<SettingDto>> {
    return delay(300, { items: this.settings, nextCursor: null, hasMore: false });
  }
  get(key: string): Promise<SettingDto | null> {
    const s = this.settings.find(x => x.key === key) || null;
    return delay(200, s);
  }
  create(data: SettingCreateParams): Promise<SettingDto> {
    const s: SettingDto = {
      key: data.key,
      value: data.value,
      description: data.description || ''
    };
    this.settings.push(s);
    return delay(400, s);
  }
  update(key: string, data: SettingUpdateParams): Promise<SettingDto> {
    const s = this.settings.find(x => x.key === key);
    if (!s) return Promise.reject(new Error('Not found'));
    Object.assign(s, data);
    return delay(400, s);
  }
}

export class MockUpdateService implements UpdateService {
  private updates: UpdateDto[] = [
    { id: '01HGRM3Q24T8Z3VX25R8A2Q3Y1', version: '1.0.0', release_notes: 'Initial', status: 'INSTALLED', released_at: '2023-01-01T00:00:00.000Z' }
  ];

  list(_params: CursorPaginationParams & UpdateFilters): Promise<Page<UpdateDto>> {
    return delay(300, { items: this.updates, nextCursor: null, hasMore: false });
  }
  get(id: string): Promise<UpdateDto | null> {
    const u = this.updates.find(x => x.id === id) || null;
    return delay(200, u);
  }
  create(data: UpdateCreateParams): Promise<UpdateDto> {
    const u: UpdateDto = {
      id: generateUlid(),
      version: data.version,
      release_notes: data.release_notes,
      status: 'PENDING',
      released_at: new Date().toISOString()
    };
    this.updates.push(u);
    return delay(400, u);
  }
  update(id: string, data: UpdateUpdateParams): Promise<UpdateDto> {
    const u = this.updates.find(x => x.id === id);
    if (!u) return Promise.reject(new Error('Not found'));
    Object.assign(u, data);
    return delay(400, u);
  }
}



