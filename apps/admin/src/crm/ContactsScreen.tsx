import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Card,
  createColumnHelper,
  DataTable,
  EmptyState,
  Input,
  type ColumnDef,
  type SortSpec,
} from '@krona/ui';
import {
  MockCRMService,
  type ContactDto,
  type CRMService,
  type Cursor,
} from '@krona/contracts';
import { formatDate } from '@krona/config/i18n';
import { ContactCard } from './ContactCard.js';

export { ContactCard };
export type {
  ContactCardProps,
  ContactDetails,
  ContactFormValues,
} from './ContactCard.js';

export type ContactSortField = 'name' | 'email' | 'created_at';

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
    if (sortField === 'name' || sortField === 'email' || sortField === 'created_at') {
      result.sort = {
        field: sortField as ContactSortField,
        direction: sortDir === 'desc' ? 'desc' : 'asc',
      };
    }
  }

  return result;
}

export function buildCrmHash(options: {
  contactId?: string | null;
  query?: string;
  sort?: SortSpec<ContactSortField> | null;
}): string {
  const params = new URLSearchParams();
  if (options.query && options.query.trim()) {
    params.set('q', options.query.trim());
  }
  if (
    options.sort &&
    (options.sort.field === 'name' ||
      options.sort.field === 'email' ||
      options.sort.field === 'created_at')
  ) {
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

export interface ContactsScreenProps {
  crmService?: CRMService | undefined;
  contactId?: string | null | undefined;
  initialContacts?: readonly ContactDto[] | undefined;
  initialCursor?: Cursor | null | undefined;
  initialHasMore?: boolean | undefined;
  initialLoading?: boolean | undefined;
  initialError?: string | null | undefined;
  initialQuery?: string | undefined;
  initialSort?: SortSpec<ContactSortField> | null | undefined;
  onNavigateBack?: (() => void) | undefined;
  onSelectContact?: ((contactId: string) => void) | undefined;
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
  className = '',
}: ContactsScreenProps): React.JSX.Element {
  const { t } = useTranslation('crm');

  const [defaultService] = useState<CRMService>(() => new MockCRMService());
  const service = crmService ?? defaultService;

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

  const [contacts, setContacts] = useState<readonly ContactDto[]>(() => initialContacts ?? []);
  const [nextCursor, setNextCursor] = useState<Cursor | null>(() => initialCursor ?? null);
  const [hasMore, setHasMore] = useState<boolean>(() => initialHasMore ?? false);
  const [isLoading, setIsLoading] = useState<boolean>(
    () => initialLoading ?? (initialContacts === undefined),
  );
  const [isFetchingNextPage, setIsFetchingNextPage] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(() => initialError ?? null);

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

  // Initial data loading
  useEffect(() => {
    if (initialContacts !== undefined) return;

    let isCancelled = false;

    async function loadContacts() {
      setIsLoading(true);
      setError(null);
      try {
        const page = await service.listContacts();
        if (!isCancelled) {
          setContacts(page.items);
          setNextCursor(page.nextCursor ?? null);
          setHasMore(Boolean(page.hasMore));
        }
      } catch (err) {
        if (!isCancelled) {
          const msg = err instanceof Error ? err.message : String(err);
          setError(msg || t('contacts.errorDescription'));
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
  }, [service, initialContacts, t]);

  const handleRetry = useCallback(() => {
    setIsLoading(true);
    setError(null);
    void service
      .listContacts()
      .then((page) => {
        setContacts(page.items);
        setNextCursor(page.nextCursor ?? null);
        setHasMore(Boolean(page.hasMore));
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg || t('contacts.errorDescription'));
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, [service, t]);

  const handleLoadMore = useCallback(
    async (cursor: Cursor) => {
      if (isFetchingNextPage || !cursor) return;
      setIsFetchingNextPage(true);
      try {
        const page = await service.listContacts({ cursor });
        setContacts((prev) => [...prev, ...page.items]);
        setNextCursor(page.nextCursor ?? null);
        setHasMore(Boolean(page.hasMore));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg || t('contacts.errorDescription'));
      } finally {
        setIsFetchingNextPage(false);
      }
    },
    [isFetchingNextPage, service, t],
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

  const filteredContacts = useMemo(() => {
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
        if (sort.field === 'name') {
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
  }, [contacts, searchQuery, sort]);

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
        ),
      }),
    ],
    [helper, handleRowClick, t],
  );

  // If a contact ID is selected, display the contact card
  if (selectedContactId) {
    const foundContact = contacts.find((c) => c.id === selectedContactId);
    return (
      <ContactCard
        contactId={selectedContactId}
        crmService={service}
        initialContact={foundContact}
        onBack={handleBackToList}
        className={className}
      />
    );
  }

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

      {error && (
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

      <Card>
        <DataTable<ContactDto, ContactSortField>
          columns={columns}
          data={filteredContacts}
          nextCursor={nextCursor}
          hasMore={hasMore}
          onLoadMore={handleLoadMore}
          isFetchingNextPage={isFetchingNextPage}
          sort={sort}
          onSortChange={handleSortChange}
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
      </Card>
    </div>
  );
}
