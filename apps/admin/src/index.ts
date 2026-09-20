/**
 * @krona/admin
 * Business Platform Admin SPA application entrypoint.
 */
export { App, AppLayout, AppContent } from './App.js';
export type { AppProps, AppLayoutProps, AppContentProps } from './App.js';

export { LoginScreen } from './components/LoginScreen.js';
export type { LoginScreenProps } from './components/LoginScreen.js';

export { Header } from './components/Header.js';
export type { HeaderProps } from './components/Header.js';

export { Sidebar } from './components/Sidebar.js';
export type { SidebarProps } from './components/Sidebar.js';

export { RouteView } from './components/RouteView.js';
export type { RouteViewProps } from './components/RouteView.js';

export { ContactsScreen, ContactCardStub } from './crm/ContactsScreen.js';
export type {
  ContactsScreenProps,
  ContactCardStubProps,
  ContactSortField,
  ParsedCrmHash,
} from './crm/ContactsScreen.js';

export { ContactCard } from './crm/ContactCard.js';
export type { ContactCardProps, ContactDetails, ContactFormValues } from './crm/ContactCard.js';

export {
  ContactsApiClient,
  ApiError,
  ALLOWED_CONTACT_SORT_FIELDS,
  isAllowedSortField,
  mockContactHistory,
} from './crm/contacts-api-client.js';
export type {
  AllowedContactSortField,
  ContactDto as ApiContactDto,
  RawApiContact,
  ListContactsParams,
  ContactWriteInput,
  ContactsApiClientOptions,
} from './crm/contacts-api-client.js';

export { CompaniesScreen, parseCompaniesHash, buildCompaniesHash } from './crm/CompaniesScreen.js';
export type {
  CompaniesScreenProps,
  CompanySortField,
  ParsedCompaniesHash,
  CreateCompanyFormValues,
} from './crm/CompaniesScreen.js';

export { CompanyCard } from './crm/CompanyCard.js';
export type { CompanyCardProps, CompanyFormValues } from './crm/CompanyCard.js';

export {
  CompaniesApiClient,
  CompanyHasContactsError,
  ALLOWED_COMPANY_SORT_FIELDS,
  isAllowedCompanySortField,
  mockCompanyHistory,
} from './crm/companies-api-client.js';
export type {
  AllowedCompanySortField,
  CompanyDto,
  RawApiCompany,
  CompanyWrite,
  ListCompaniesParams as ListCompaniesClientParams,
  CompaniesApiClientOptions,
} from './crm/companies-api-client.js';

export * from './auth/index.js';
export * from './dashboard/index.js';
export * from './orders/index.js';
export * from './team/index.js';
export * from './roles/index.js';
export * from './modules/index.js';
export * from './module-settings/index.js';
export * from './fields/index.js';
export * from './records/index.js';
export * from './settings/index.js';
export * from './types/navigation.js';
export * from './demo/index.js';
export * from './platform/PlatformGeneratedSettings.js';
export * from './errors/index.js';

export const ADMIN_APP_NAME = 'krona-admin';

