export { ContactsScreen, ContactCardStub, parseCrmHash, buildCrmHash } from './ContactsScreen.js';
export type {
  ContactsScreenProps,
  ContactCardStubProps,
  ContactSortField,
  ParsedCrmHash,
} from './ContactsScreen.js';

export { ContactCard } from './ContactCard.js';
export type {
  ContactCardProps,
  ContactDetails,
  ContactFormValues,
} from './ContactCard.js';

export {
  ContactsApiClient,
  ApiError,
  ALLOWED_CONTACT_SORT_FIELDS,
  isAllowedSortField,
  mockContactHistory,
} from './contacts-api-client.js';
export type {
  AllowedContactSortField,
  ContactDto,
  RawApiContact,
  ListContactsParams,
  ContactWriteInput,
  ContactsApiClientOptions,
} from './contacts-api-client.js';

export {
  CompaniesScreen,
  parseCompaniesHash,
  buildCompaniesHash,
} from './CompaniesScreen.js';
export type {
  CompaniesScreenProps,
  CompanySortField,
  ParsedCompaniesHash,
  CreateCompanyFormValues,
} from './CompaniesScreen.js';

export { CompanyCard } from './CompanyCard.js';
export type {
  CompanyCardProps,
  CompanyFormValues,
} from './CompanyCard.js';

export {
  CompaniesApiClient,
  CompanyHasContactsError,
  ALLOWED_COMPANY_SORT_FIELDS,
  isAllowedCompanySortField,
  mockCompanyHistory,
} from './companies-api-client.js';
export type {
  AllowedCompanySortField,
  CompanyDto,
  RawApiCompany,
  CompanyWrite,
  ListCompaniesParams,
  CompaniesApiClientOptions,
} from './companies-api-client.js';
