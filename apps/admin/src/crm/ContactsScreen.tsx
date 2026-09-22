import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BulkActionBar,
  Button,
  Card,
  ConfirmDialog,
  createColumnHelper,
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  Tabs,
  useBulkSelection,
  useNotifications,
  type BulkActionContext,
  type BulkActionDef,
  type BulkActionResult,
  type BulkItemError,
  type BulkSelectionScope,
  type ColumnDef,
  type SortSpec,
  type TabItem,
} from '@krona/ui';
import {
  type CRMService,
  type Cursor,
  type CursorPaginationParams,
  type Page,
} from '@krona/contracts';
import { formatDate } from '@krona/config/i18n';
import { ContactCard } from './ContactCard.js';
import { CompaniesScreen } from './CompaniesScreen.js';
import {
  ContactsApiClient,
  type ContactDto,
  type ListContactsParams,
} from './contacts-api-client.js';
import { useAuthSafe } from '../auth/index.js';
import {
  describeHumanError,
  extractSkippedInfo,
  formatSkippedNotice,
  type SkippedRowInfo,
} from '../errors/index.js';

export { ContactCard };
export type {
  ContactCardProps,
  ContactDetails,
  ContactFormValues,
} from './ContactCard.js';

export type ContactSortField =
  | 'name'
  | 'email'
  | 'created_at'
  | 'id'
  | 'company_id'
  | 'first_name'
  | 'last_name'
  | 'phone'
  | 'updated_at';

export interface ParsedCrmHash {
  contactId: string | null;
  query: string;
  sort: SortSpec<ContactSortField> | null;
}

export function parseCrmHash(hash: string): ParsedCrmHash {
  const result: ParsedCrmHash = {
    contactId: null,
    query: '',
    sort: null,
  };

  if (!hash) return result;

  const queryIndex = hash.indexOf('?');
  const path = (queryIndex !== -1 ? hash.slice(0, queryIndex) : hash).replace(/^#\/?/, '');
  const pathParts = path.split('/');

  if (pathParts[0] === 'crm' && pathParts[1] && pathParts[1].length > 0) {
    result.contactId = decodeURIComponent(pathParts[1]);
  }

  const queryString = queryIndex !== -1 ? hash.slice(queryIndex + 1) : '';
  if (queryString) {
    const params = new URLSearchParams(queryString);
    const q = params.get('q');
    if (q) {
      result.query = q;
    }
    const sortField = params.get('sort');
    const sortDir = params.get('dir');
    if (sortField) {
      result.sort = {
        field: sortField as ContactSortField,
        direction: sortDir === 'desc' ? 'desc' : 'asc',
      };
    }
  }

  return result;
}

export function buildCrmHash(options: {
  contactId?: string | null | undefined;
  query?: string | undefined;
  sort?: SortSpec<ContactSortField> | null | undefined;
}): string {
  const params = new URLSearchParams();
  if (options.query && options.query.trim()) {
    params.set('q', options.query.trim());
  }
  if (options.sort) {
    params.set('sort', options.sort.field);
    params.set('dir', options.sort.direction);
  }

  const basePath = options.contactId
    ? `#/crm/${encodeURIComponent(options.contactId)}`
    : '#/crm';

  const qStr = params.toString();
  return qStr ? `${basePath}?${qStr}` : basePath;
}

export interface ContactCardStubProps {
  contactId: string;
  onBack?: (() => void) | undefined;
  className?: string | undefined;
}

export function ContactCardStub({
  contactId,
  onBack,
  className = '',
}: ContactCardStubProps): React.JSX.Element {
  const { t } = useTranslation('crm');

  const handleBack = () => {
    if (onBack) {
      onBack();
    } else if (typeof window !== 'undefined') {
      window.location.hash = '#/crm';
    }
  };

  return (
    <div
      className={`krona-contacts-stub ${className}`.trim()}
      data-testid="contact-card-stub"
      style={{
        padding: '24px',
        maxWidth: '1200px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ marginBottom: '16px' }}>
        <Button
          variant="secondary"
          size="sm"
          data-testid="contact-back-to-list-btn"
          onClick={handleBack}
        >
          {t('contacts.backToList')}
        </Button>
      </div>

      <Card
        header={
          <div
            style={{
              padding: '16px 20px',
              borderBottom: '1px solid var(--krona-border, #D8D5CB)',
            }}
          >
            <h2
              data-testid="contact-stub-title"
              style={{
                margin: 0,
                fontSize: '16px',
                fontWeight: 600,
                color: 'var(--krona-text-primary, #252824)',
              }}
            >
              {t('contacts.cardStubTitle')}
            </h2>
          </div>
        }
      >
        <div style={{ padding: '32px 20px' }}>
          <EmptyState
            title={t('contacts.cardStubTitle')}
            description={t('contacts.cardStubDescription')}
            action={
              <div
                data-testid="contact-stub-id"
                style={{
                  fontFamily: 'monospace',
                  fontSize: '14px',
                  color: 'var(--krona-text-muted, #8A8D86)',
                }}
              >
                ID: {contactId}
              </div>
            }
          />
        </div>
      </Card>
    </div>
  );
}

function useSafeNotifications() {
  try {
    return useNotifications();
  } catch {
    return null;
  }
}

async function fetchContacts(
  service: CRMService | ContactsApiClient,
  params: ListContactsParams,
): Promise<Page<ContactDto>> {
  if (service instanceof ContactsApiClient) {
    return service.listContacts(params);
  }
  return (service as CRMService).listContacts(params as unknown as CursorPaginationParams);
}

function buildListParams(
  query: string | undefined,
  sort: SortSpec<ContactSortField> | null,
  cursor?: Cursor | string | null | undefined,
): ListContactsParams {
  const params: ListContactsParams = {};
  if (query && query.trim()) {
    params.query = query.trim();
  }
  if (sort?.field) {
    params.sort = sort.field;
  }
  if (sort?.direction) {
    params.direction = sort.direction;
  }
  if (cursor) {
    params.cursor = cursor;
  }
  return params;
}

export interface ContactsScreenProps {
  crmService?: CRMService | ContactsApiClient | undefined;
  contactId?: string | null | undefined;
  initialContacts?: readonly ContactDto[] | undefined;
  initialCursor?: Cursor | string | null | undefined;
  initialHasMore?: boolean | undefined;
  initialLoading?: boolean | undefined;
  initialError?: string | null | undefined;
  initialQuery?: string | undefined;
  initialSort?: SortSpec<ContactSortField> | null | undefined;
  onNavigateBack?: (() => void) | undefined;
  onSelectContact?: ((contactId: string) => void) | undefined;
  initialSelectedIds?: Set<string> | readonly string[] | undefined;
  initialScope?: BulkSelectionScope | undefined;
  totalFilteredCount?: number | undefined;
  className?: string | undefined;
}

export function ContactsScreen({
  crmService,
  contactId: propContactId,
  initialContacts,
  initialCursor,
  initialHasMore,
  initialLoading,
  initialError,
  initialQuery,
  initialSort,
  onNavigateBack: _onNavigateBack,
  onSelectContact,
  initialSelectedIds,
  initialScope,
  totalFilteredCount,
  className = '',
}: ContactsScreenProps): React.JSX.Element {
  const { t } = useTranslation('crm');
  const notifications = useSafeNotifications();
  const auth = useAuthSafe();
  const accessToken = auth?.tokens?.accessToken;

  const defaultService = useMemo<ContactsApiClient | undefined>(
    () =>
      accessToken
        ? new ContactsApiClient({
            getAccessToken: () => accessToken,
          })
        : undefined,
    [accessToken],
  );

  const service = crmService ?? defaultService;
  const hasAccess = service !== undefined || initialContacts !== undefined;

  const initialFromHash = useMemo(() => {
    if (typeof window !== 'undefined') {
      return parseCrmHash(window.location.hash);
    }
    return { contactId: null, query: '', sort: null };
  }, []);

  const [selectedContactId, setSelectedContactId] = useState<string | null>(
    () => propContactId ?? initialFromHash.contactId,
  );
  const [searchQuery, setSearchQuery] = useState<string>(
    () => initialQuery ?? initialFromHash.query,
  );
  const [sort, setSort] = useState<SortSpec<ContactSortField> | null>(
    () => initialSort ?? initialFromHash.sort,
  );
  const [activeTab, setActiveTab] = useState<'contacts' | 'companies'>(() => {
    if (typeof window !== 'undefined' && window.location.hash.startsWith('#/crm/companies')) {
      return 'companies';
    }
    return 'contacts';
  });

  const [contacts, setContacts] = useState<readonly ContactDto[]>(() => initialContacts ?? []);
  const [nextCursor, setNextCursor] = useState<Cursor | null>(() => (initialCursor ? (initialCursor as Cursor) : null));
  const [hasMore, setHasMore] = useState<boolean>(() => initialHasMore ?? false);
  const [isLoading, setIsLoading] = useState<boolean>(
    () => initialLoading ?? (initialContacts === undefined && hasAccess),
  );
  const [isFetchingNextPage, setIsFetchingNextPage] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(() => initialError ?? null);
  const [skippedCount, setSkippedCount] = useState<number>(0);
  const [skippedReasons, setSkippedReasons] = useState<readonly SkippedRowInfo[]>([]);
  const [isSortError, setIsSortError] = useState<boolean>(false);
  const [paginationError, setPaginationError] = useState<string | null>(null);

  // Soft delete state
  const [contactToDelete, setContactToDelete] = useState<ContactDto | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  const {
    selection,
    setScope,
    selectedIds,
    setSelectedIds,
    clearSelection,
  } = useBulkSelection<string>({
    initialScope,
    totalFilteredCount,
  });

  const [appliedInitialIds, setAppliedInitialIds] = useState<
    Set<string> | readonly string[] | undefined
  >(undefined);
  if (initialSelectedIds !== undefined && appliedInitialIds !== initialSelectedIds) {
    setAppliedInitialIds(initialSelectedIds);
    setSelectedIds(new Set(initialSelectedIds));
  }

  const lastSucceededContactIdsRef = React.useRef<Set<string>>(new Set());

  const handleBulkDelete = useCallback(
    async (context: BulkActionContext<string>): Promise<BulkActionResult<string>> => {
      const total = context.selectedIds.length;
      let succeeded = 0;
      let failed = 0;
      const failedIds: string[] = [];
      const errors: BulkItemError<string>[] = [];
      let aborted = false;

      const currentSucceededIds = new Set<string>();

      for (let i = 0; i < total; i++) {
        if (context.signal.aborted) {
          aborted = true;
          break;
        }

        const id = context.selectedIds[i]!;
        try {
          if (
            service &&
            typeof (service as unknown as Record<string, unknown>)['deleteContact'] === 'function'
          ) {
            await (
              service as unknown as { deleteContact: (contactId: string) => Promise<void> }
            ).deleteContact(id);
          }
          succeeded++;
          currentSucceededIds.add(id);
        } catch (err: unknown) {
          failed++;
          failedIds.push(id);
          errors.push({
            id,
            message: describeHumanError(err),
          });
        }

        context.reportProgress({
          processed: succeeded + failed,
          total,
        });
      }

      lastSucceededContactIdsRef.current = currentSucceededIds;

      return {
        total,
        succeeded,
        failed,
        failedIds,
        errors: errors.length > 0 ? errors : undefined,
        aborted,
      };
    },
    [service, t],
  );

  const handleBulkActionComplete = useCallback(
    (result: BulkActionResult<string>) => {
      const succeededIds = lastSucceededContactIdsRef.current;
      if (succeededIds.size > 0) {
        setContacts((prev) => prev.filter((c) => !succeededIds.has(c.id)));
      }

      if (result.failedIds && result.failedIds.length > 0) {
        setSelectedIds(new Set(result.failedIds));
      } else {
        setSelectedIds(new Set());
      }

      if (result.succeeded > 0 && result.failed === 0 && !result.aborted) {
        notifications?.notify.success(t('contacts.deleteSuccess'));
      }
    },
    [notifications, setSelectedIds, t],
  );

  const bulkActions = useMemo<BulkActionDef<string>[]>(
    () => [
      {
        id: 'delete',
        label: t('contacts.delete'),
        destructive: true,
        handler: handleBulkDelete,
      },
    ],
    [handleBulkDelete, t],
  );

  const updateUrl = useCallback(
    (nextQuery: string, nextSort: SortSpec<ContactSortField> | null) => {
      if (typeof window === 'undefined') return;
      const targetHash = buildCrmHash({ query: nextQuery, sort: nextSort });
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    },
    [],
  );

  // Synchronize hash with state on hashchange
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handleHashChange = () => {
      const isCompanies = window.location.hash.startsWith('#/crm/companies');
      setActiveTab(isCompanies ? 'companies' : 'contacts');
      const parsed = parseCrmHash(window.location.hash);
      setSelectedContactId(propContactId ?? parsed.contactId);
      setSearchQuery(parsed.query);
      setSort(parsed.sort);
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, [propContactId]);

  // Initial and param-driven data loading
  useEffect(() => {
    if (initialContacts !== undefined) return;
    if (!service) {
      setContacts([]);
      setIsLoading(false);
      return;
    }
    const activeService = service;

    let isCancelled = false;

    async function loadContacts() {
      setIsLoading(true);
      setError(null);
      setIsSortError(false);
      setPaginationError(null);
      try {
        const page = await fetchContacts(activeService, buildListParams(searchQuery, sort));
        if (!isCancelled) {
          const { skippedCount: pageSkippedCount, skippedReasons: pageSkippedReasons } =
            extractSkippedInfo(page);
          setContacts(page.items as ContactDto[]);
          setNextCursor((page.nextCursor ? (page.nextCursor as Cursor) : null));
          setHasMore(Boolean(page.hasMore));
          setSkippedCount(pageSkippedCount);
          setSkippedReasons(pageSkippedReasons);
        }
      } catch (err) {
        if (!isCancelled) {
          const isInvalidSort =
            (err as { status?: number })?.status === 422 ||
            (err as { code?: string })?.code === 'field_not_allowed' ||
            String(err).includes('field_not_allowed') ||
            String(err).includes('422');

          if (isInvalidSort) {
            setIsSortError(true);
            setError(t('contacts.invalidSortMessage'));
          } else {
            setError(describeHumanError(err));
            setSkippedCount(0);
            setSkippedReasons([]);
          }
        }
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadContacts();

    return () => {
      isCancelled = true;
    };
  }, [service, initialContacts, searchQuery, sort, t]);

  const handleRetry = useCallback(() => {
    if (!service) return;
    setIsLoading(true);
    setError(null);
    setIsSortError(false);
    setPaginationError(null);
    void fetchContacts(service, buildListParams(searchQuery, sort))
      .then((page) => {
        const { skippedCount: pageSkippedCount, skippedReasons: pageSkippedReasons } =
          extractSkippedInfo(page);
        setContacts(page.items as ContactDto[]);
        setNextCursor((page.nextCursor ? (page.nextCursor as Cursor) : null));
        setHasMore(Boolean(page.hasMore));
        setSkippedCount(pageSkippedCount);
        setSkippedReasons(pageSkippedReasons);
      })
      .catch((err) => {
        const isInvalidSort =
          (err as { status?: number })?.status === 422 ||
          (err as { code?: string })?.code === 'field_not_allowed' ||
          String(err).includes('field_not_allowed') ||
          String(err).includes('422');

        if (isInvalidSort) {
          setIsSortError(true);
          setError(t('contacts.invalidSortMessage'));
        } else {
          setError(describeHumanError(err));
          setSkippedCount(0);
          setSkippedReasons([]);
        }
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, [service, searchQuery, sort, t]);

  const handleLoadMore = useCallback(
    async (cursor: Cursor | string) => {
      if (isFetchingNextPage || !cursor || !service) return;
      setIsFetchingNextPage(true);
      setPaginationError(null);
      try {
        const page = await fetchContacts(service, buildListParams(searchQuery, sort, cursor));
        const { skippedCount: pageSkippedCount, skippedReasons: pageSkippedReasons } =
          extractSkippedInfo(page);
        setContacts((prev) => [...prev, ...(page.items as ContactDto[])]);
        setNextCursor((page.nextCursor ? (page.nextCursor as Cursor) : null));
        setHasMore(Boolean(page.hasMore));
        setSkippedCount((prev) => prev + pageSkippedCount);
        setSkippedReasons((prev) => [...prev, ...pageSkippedReasons]);
      } catch (err) {
        const errorText = describeHumanError(err);
        setPaginationError(errorText);
        notifications?.notify.error(errorText);
      } finally {
        setIsFetchingNextPage(false);
      }
    },
    [isFetchingNextPage, service, searchQuery, sort, notifications],
  );

  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const nextQuery = e.target.value;
      setSearchQuery(nextQuery);
      updateUrl(nextQuery, sort);
    },
    [sort, updateUrl],
  );

  const handleSortChange = useCallback(
    (nextSort: SortSpec<ContactSortField> | null) => {
      setSort(nextSort);
      updateUrl(searchQuery, nextSort);
    },
    [searchQuery, updateUrl],
  );

  const handleRowClick = useCallback(
    (row: ContactDto) => {
      setSelectedContactId(row.id);
      onSelectContact?.(row.id);
      if (typeof window !== 'undefined') {
        window.location.hash = buildCrmHash({
          contactId: row.id,
          query: searchQuery,
          sort,
        });
      }
    },
    [onSelectContact, searchQuery, sort],
  );

  const handleBackToList = useCallback(() => {
    setSelectedContactId(null);
    if (typeof window !== 'undefined') {
      const targetHash = buildCrmHash({ query: searchQuery, sort });
      window.location.hash = targetHash;
    }
  }, [searchQuery, sort]);

  const handleConfirmDelete = useCallback(async () => {
    if (!contactToDelete || !service) return;
    setIsDeleting(true);
    try {
      if (
        typeof (service as unknown as Record<string, unknown>)['deleteContact'] === 'function'
      ) {
        await (
          service as unknown as { deleteContact: (id: string) => Promise<void> }
        ).deleteContact(contactToDelete.id);
      }
      setContacts((prev) => prev.filter((c) => c.id !== contactToDelete.id));
      notifications?.notify.success(t('contacts.deleteSuccess'));
      setContactToDelete(null);
    } catch {
      notifications?.notify.error(t('contacts.deleteError'));
    } finally {
      setIsDeleting(false);
    }
  }, [contactToDelete, service, notifications, t]);

  const displayedContacts = useMemo(() => {
    // Offline / static test fixture fallback for initialContacts
    if (initialContacts !== undefined) {
      let result = [...contacts];

      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        result = result.filter((contact) => {
          const name = (contact.name ?? '').toLowerCase();
          const email = (contact.email ?? '').toLowerCase();
          return name.includes(q) || email.includes(q);
        });
      }

      if (sort) {
        result.sort((a, b) => {
          let comparison = 0;
          if (sort.field === 'name' || sort.field === 'first_name') {
            comparison = (a.name ?? '').localeCompare(b.name ?? '');
          } else if (sort.field === 'email') {
            comparison = (a.email ?? '').localeCompare(b.email ?? '');
          } else if (sort.field === 'created_at') {
            comparison = (a.created_at ?? '').localeCompare(b.created_at ?? '');
          }
          return sort.direction === 'desc' ? -comparison : comparison;
        });
      }

      return result;
    }

    return contacts;
  }, [contacts, initialContacts, searchQuery, sort]);

  const helper = useMemo(() => createColumnHelper<ContactDto, ContactSortField>(), []);

  const columns: readonly ColumnDef<ContactDto, ContactSortField>[] = useMemo(
    () => [
      helper.accessor('name', {
        id: 'name',
        headerKey: 'crm:contacts.columns.name',
        sortable: true,
        sortField: 'name',
        cell: (info) => (
          <span style={{ fontWeight: 600, color: 'var(--krona-text-primary, #252824)' }}>
            {String(info.value ?? '')}
          </span>
        ),
      }),
      helper.accessor('email', {
        id: 'email',
        headerKey: 'crm:contacts.columns.email',
        sortable: true,
        sortField: 'email',
        cell: (info) => (
          <span style={{ color: 'var(--krona-text-secondary, #575A53)' }}>
            {String(info.value ?? '')}
          </span>
        ),
      }),
      helper.accessor('phone', {
        id: 'phone',
        headerKey: 'crm:contacts.columns.phone',
        sortable: false,
        cell: (info) => (
          <span style={{ color: 'var(--krona-text-secondary, #575A53)' }}>
            {info.row.phone ? String(info.row.phone) : '-'}
          </span>
        ),
      }),
      helper.accessor('created_at', {
        id: 'created_at',
        headerKey: 'crm:contacts.columns.createdAt',
        sortable: true,
        sortField: 'created_at',
        cell: (info) => {
          const raw = info.value;
          if (!raw) return '-';
          try {
            const d = new Date(String(raw));
            return isNaN(d.getTime()) ? String(raw) : formatDate(d);
          } catch {
            return String(raw);
          }
        },
      }),
      helper.display({
        id: 'actions',
        headerKey: 'crm:contacts.columns.actions',
        align: 'right',
        cell: (info) => (
          <div
            style={{
              display: 'flex',
              gap: '8px',
              justifyContent: 'flex-end',
              alignItems: 'center',
            }}
          >
            <Button
              variant="tertiary"
              size="sm"
              data-testid={`view-contact-btn-${info.row.id}`}
              onClick={(e) => {
                e.stopPropagation();
                handleRowClick(info.row);
              }}
            >
              {t('contacts.columns.actions')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              data-testid={`delete-contact-btn-${info.row.id}`}
              onClick={(e) => {
                e.stopPropagation();
                setContactToDelete(info.row);
              }}
            >
              {t('contacts.delete')}
            </Button>
          </div>
        ),
      }),
    ],
    [helper, handleRowClick, t],
  );

  // If a contact ID is selected, display the contact card
  if (selectedContactId && hasAccess) {
    const foundContact = contacts.find((c) => c.id === selectedContactId);
    return (
      <ContactCard
        contactId={selectedContactId}
        crmService={service}
        initialContact={foundContact}
        onBack={handleBackToList}
        onDeleted={(deletedId) => {
          setContacts((prev) => prev.filter((c) => c.id !== deletedId));
          handleBackToList();
        }}
        className={className}
      />
    );
  }

  // If companies tab is active, render CompaniesScreen
  if (activeTab === 'companies') {
    return <CompaniesScreen className={className} />;
  }

  const crmTabs: TabItem[] = [
    {
      id: 'contacts',
      label: t('tabs.contacts'),
      content: null,
    },
    {
      id: 'companies',
      label: t('tabs.companies'),
      content: null,
    },
  ];

  return (
    <div
      className={`krona-contacts-screen ${className}`.trim()}
      data-testid="contacts-screen-container"
      style={{
        padding: '24px',
        maxWidth: '1200px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      {/* CRM Navigation Tabs */}
      <div style={{ marginBottom: '20px' }}>
        <Tabs
          tabs={crmTabs}
          activeTab={activeTab}
          onChange={(tabId) => {
            if (typeof window !== 'undefined') {
              window.location.hash = tabId === 'companies' ? '#/crm/companies' : '#/crm';
            }
          }}
        />
      </div>

      <div
        className="krona-contacts-header"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '20px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <h2
            data-testid="contacts-title"
            style={{
              margin: 0,
              fontSize: '20px',
              fontWeight: 600,
              color: 'var(--krona-text-primary, #252824)',
            }}
          >
            {t('contacts.title')}
          </h2>
          {isLoading && (
            <span
              data-testid="contacts-loading-badge"
              style={{
                fontSize: '12px',
                color: 'var(--krona-text-muted, #8A8D86)',
              }}
            >
              {t('contacts.loading')}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Button
            variant="secondary"
            size="sm"
            data-testid="contacts-filter-all"
          >
            {t('contacts.filterAll')}
          </Button>
        </div>
      </div>

      <div
        className="krona-contacts-toolbar"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '16px',
          marginBottom: '16px',
        }}
      >
        <div style={{ flex: 1, maxWidth: '380px' }}>
          <Input
            id="contacts-search-input"
            data-testid="contacts-search-input"
            aria-label={t('contacts.searchLabel')}
            placeholder={t('contacts.searchPlaceholder')}
            value={searchQuery}
            onChange={handleSearchChange}
          />
        </div>
      </div>

      {error && !isSortError && (
        <div
          data-testid="contacts-error-banner"
          role="alert"
          style={{
            marginBottom: '16px',
            padding: '12px 16px',
            borderRadius: '6px',
            backgroundColor: 'var(--krona-bg-error, #FDF2F2)',
            border: '1px solid var(--krona-border-error, #F8B4B4)',
            color: 'var(--krona-text-error, #9B1C1C)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <strong style={{ display: 'block', fontSize: '14px', marginBottom: '2px' }}>
              {t('contacts.errorTitle')}
            </strong>
            <span style={{ fontSize: '13px' }}>
              {typeof error === 'string' ? error : t('contacts.errorDescription')}
            </span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            data-testid="contacts-retry-btn"
            onClick={handleRetry}
          >
            {t('contacts.retry')}
          </Button>
        </div>
      )}

      {paginationError && contacts.length > 0 && (
        <div
          data-testid="contacts-pagination-error"
          role="alert"
          style={{
            marginBottom: '16px',
            padding: '12px 16px',
            borderRadius: '6px',
            backgroundColor: 'var(--krona-bg-error, #FDF2F2)',
            border: '1px solid var(--krona-border-error, #F8B4B4)',
            color: 'var(--krona-text-error, #9B1C1C)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>{paginationError}</span>
          {nextCursor && (
            <Button
              variant="secondary"
              size="sm"
              data-testid="contacts-pagination-retry-btn"
              onClick={() => handleLoadMore(nextCursor)}
            >
              {t('contacts.retry')}
            </Button>
          )}
        </div>
      )}

      {/* Bulk action bar */}
      <BulkActionBar<string>
        selection={selection}
        actions={bulkActions}
        onScopeChange={setScope}
        onClearSelection={clearSelection}
        onActionComplete={handleBulkActionComplete}
      />

      <Card>
        {!hasAccess ? (
          <div style={{ padding: '32px 20px' }} data-testid="contacts-no-access-state">
            <EmptyState
              title={t('contacts.noAccessTitle')}
              description={t('contacts.noAccessDescription')}
            />
          </div>
        ) : isSortError ? (
          <div style={{ padding: '32px 20px' }} data-testid="contacts-sort-error-state">
            <ErrorState
              title={t('contacts.invalidSortTitle')}
              message={t('contacts.invalidSortMessage')}
              onRetry={handleRetry}
              retryLabel={t('contacts.retry')}
            />
          </div>
        ) : (
          <>
            {skippedCount > 0 && (
              <div
                data-testid="contacts-skipped-notice"
                role="status"
                style={{
                  padding: '10px 16px',
                  borderBottom: '1px solid var(--krona-border, #D8D5CB)',
                  backgroundColor: 'var(--krona-bg-warning, #FFFBEB)',
                  color: 'var(--krona-text-warning, #92400E)',
                  fontSize: '13px',
                }}
              >
                <span data-testid="skipped-records-notice">
                  {formatSkippedNotice({
                    shown: displayedContacts.length,
                    total: displayedContacts.length + skippedCount,
                    skippedCount,
                    skippedReasons,
                  })}
                </span>
              </div>
            )}
            <DataTable<ContactDto, ContactSortField>
            columns={columns}
            data={displayedContacts}
            nextCursor={nextCursor}
            hasMore={hasMore}
            onLoadMore={handleLoadMore}
            isFetchingNextPage={isFetchingNextPage}
            sort={sort}
            onSortChange={handleSortChange}
            selectable={true}
            selectedRowIds={selectedIds}
            onSelectionChange={(ids) => setSelectedIds(ids as Set<string>)}
            getRowId={(row) => row.id}
            isLoading={isLoading}
            error={error ? (error === 'FAILED' ? t('contacts.errorDescription') : error) : null}
            onRetry={handleRetry}
            emptyTitle={t('contacts.empty')}
            emptyDescription={t('contacts.emptyDescription')}
            onRowClick={handleRowClick}
            footer={
              hasMore && nextCursor ? (
                <span className="krona-sr-only">{t('contacts.loadMore')}</span>
              ) : undefined
            }
          />
        </>
      )}
      </Card>

      <ConfirmDialog
        open={contactToDelete !== null}
        onConfirm={handleConfirmDelete}
        onCancel={() => setContactToDelete(null)}
        title={t('contacts.deleteTitle')}
        message={t('contacts.deleteMessage')}
        confirmLabel={t('contacts.deleteConfirm')}
        cancelLabel={t('contacts.deleteCancel')}
        destructive={true}
        loading={isDeleting}
        data-testid="contact-delete-dialog"
      />
    </div>
  );
}
