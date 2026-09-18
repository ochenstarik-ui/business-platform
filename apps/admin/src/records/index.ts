import './i18n.js';

export { RecordsScreen, collectDraft } from './RecordsScreen.js';
export type { RecordsScreenProps } from './RecordsScreen.js';

export { RecordsApiClient } from './records-api-client.js';
export type {
  RecordsApiClientOptions,
  EntityRecordDto,
  CreateEntityRecordInput,
  ListEntityRecordsParams,
  RecordsPage,
} from './records-api-client.js';

export { recordsRu, recordsEn } from './i18n.js';
