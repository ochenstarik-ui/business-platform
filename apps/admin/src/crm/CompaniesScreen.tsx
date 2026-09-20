import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BulkActionBar,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  Form,
  FormError,
  FormField,
  Input,
  LoadingState,
  Modal,
  Tabs,
  createColumnHelper,
  useBulkSelection,
  useForm,
  useNotifications,
  validators,
  type BulkActionContext,
  type BulkActionDef,
  type BulkActionResult,
  type BulkItemError,
  type BulkSelectionScope,
  type ColumnDef,
  type SortSpec,
  type TabItem,
} from '@krona/ui';
import type { Cursor } from '@krona/contracts';
import { formatDate } from '@krona/config/i18n';
import {
  CompaniesApiClient,
  CompanyHasContactsError,
  type CompanyDto,
  type CompanyWrite,
  type ListCompaniesParams,
} from './companies-api-client.js';
import { CompanyCard } from './CompanyCard.js';
import { useAuthSafe } from '../auth/index.js';
import {
  describeHumanError,
  extractSkippedInfo,
  formatSkippedNotice,
  type SkippedRowInfo,
} from '../errors/index.js';

export { CompanyCard };

export type CompanySortField = 'name' | 'created_at' | 'tax_number' | 'id';

export interface ParsedCompaniesHash {
  companyId: string | null;
  query: string;
  sort: SortSpec<CompanySortField> | null;
}

export function parseCompaniesHash(hash: string): ParsedCompaniesHash {
  const result: ParsedCompaniesHash = {
    companyId: null,
    query: '',
    sort: null,
  };

  if (!hash) return result;

  const queryIndex = hash.indexOf('?');
  const path = (queryIndex !== -1 ? hash.slice(0, queryIndex) : hash).replace(/^#\/?/, '');
  const pathParts = path.split('/');

  if (pathParts[0] === 'crm' && pathParts[1] === 'companies' && pathParts[2] && pathParts[2].length > 0) {
    result.companyId = decodeURIComponent(pathParts[2]);
  }

  const queryString = queryIndex !== -1 ? hash.slice(queryIndex + 1) : '';
  if (queryString) {
    const params = new URLSearchParams(queryString);
    const q = params.get('q') ?? params.get('query');
    if (q) {
      result.query = q;
    }
    const sortField = params.get('sort');
    const sortDir = params.get('dir') ?? params.get('direction');
    if (sortField) {
      result.sort = {
        field: sortField as CompanySortField,
        direction: sortDir === 'desc' ? 'desc' : 'asc',
      };
    }
  }

  return result;
}

export function buildCompaniesHash(options: {
  companyId?: string | null | undefined;
  query?: string | undefined;
  sort?: SortSpec<CompanySortField> | null | undefined;
}): string {
  const params = new URLSearchParams();
  if (options.query && options.query.trim()) {
    params.set('q', options.query.trim());
  }
  if (options.sort) {
    params.set('sort', options.sort.field);
    params.set('dir', options.sort.direction);
  }

  const basePath = options.companyId
    ? `#/crm/companies/${encodeURIComponent(options.companyId)}`
    : '#/crm/companies';

  const qStr = params.toString();
  return qStr ? `${basePath}?${qStr}` : basePath;
}

function formatSafeDate(dateString: string): string {
  try {
    const d = new Date(dateString);
    return isNaN(d.getTime()) ? dateString : formatDate(d);
  } catch {
    return dateString;
  }
}

function useSafeNotifications() {
  try {
    return useNotifications();
  } catch {
    return null;
  }
}

export interface CreateCompanyFormValues extends Record<string, unknown> {
  name: string;
  tax_number: string;
}

export interface CompaniesScreenProps {
  companiesService?: CompaniesApiClient | undefined;
  companyId?: string | null | undefined;
  initialCompanies?: readonly CompanyDto[] | undefined;
  initialCursor?: Cursor | string | null | undefined;
  initialHasMore?: boolean | undefined;
  initialLoading?: boolean | undefined;
  initialError?: string | null | undefined;
  initialQuery?: string | undefined;
  initialSort?: SortSpec<CompanySortField> | null | undefined;
  onSelectCompany?: ((companyId: string) => void) | undefined;
  initialSelectedIds?: Set<string> | readonly string[] | undefined;
  initialScope?: BulkSelectionScope | undefined;
  totalFilteredCount?: number | undefined;
  className?: string | undefined;
}

export function CompaniesScreen({
  companiesService,
  companyId: propCompanyId,
  initialCompanies,
  initialCursor,
  initialHasMore,
  initialLoading,
  initialError,
  initialQuery,
  initialSort,
  onSelectCompany,
  initialSelectedIds,
  initialScope,
  totalFilteredCount,
  className = '',
}: CompaniesScreenProps): React.JSX.Element {
  const { t } = useTranslation('crm');
  const notifications = useSafeNotifications();
  const auth = useAuthSafe();
  const accessToken = auth?.tokens?.accessToken;

  const defaultService = useMemo(() => {
    return new CompaniesApiClient({
      getAccessToken: () => accessToken,
    });
  }, [accessToken]);

  const service = companiesService ?? defaultService;

  const initialFromHash = useMemo(() => {
    if (typeof window !== 'undefined') {
      return parseCompaniesHash(window.location.hash);
    }
    return { companyId: null, query: '', sort: null };
  }, []);

  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(
    () => propCompanyId ?? initialFromHash.companyId,
  );
  const [searchQuery, setSearchQuery] = useState<string>(
    () => initialQuery ?? initialFromHash.query,
  );
  const [sort, setSort] = useState<SortSpec<CompanySortField> | null>(
    () => initialSort ?? initialFromHash.sort,
  );

  const [companies, setCompanies] = useState<readonly CompanyDto[]>(() => initialCompanies ?? []);
  const [nextCursor, setNextCursor] = useState<Cursor | null>(
    () => (initialCursor ? (initialCursor as Cursor) : null),
  );
  const [hasMore, setHasMore] = useState<boolean>(() => initialHasMore ?? false);
  const [isLoading, setIsLoading] = useState<boolean>(
    () => initialLoading ?? (initialCompanies === undefined),
  );
  const [isFetchingNextPage, setIsFetchingNextPage] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(() => initialError ?? null);
  const [skippedCount, setSkippedCount] = useState<number>(0);
  const [skippedReasons, setSkippedReasons] = useState<readonly SkippedRowInfo[]>([]);

  // Delete company states
  const [companyToDelete, setCompanyToDelete] = useState<CompanyDto | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [deleteBlockedCompany, setDeleteBlockedCompany] = useState<CompanyDto | null>(null);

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

  const lastSucceededCompanyIdsRef = React.useRef<Set<string>>(new Set());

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

        const id = context.selectedIds[i];
        if (!id) continue;

        try {
          await service.deleteCompany(id);
          succeeded++;
          currentSucceededIds.add(id);
        } catch (err: unknown) {
          failed++;
          failedIds.push(id);
          let errorMessage: string;
          if (
            err instanceof CompanyHasContactsError ||
            (err as { code?: string })?.code === 'contacts_linked' ||
            (err as { status?: number })?.status === 409
          ) {
            errorMessage = t('companies.card.deleteBlockedMessage');
          } else {
            errorMessage = describeHumanError(err);
          }
          errors.push({
            id,
            message: errorMessage,
          });
        }

        context.reportProgress({
          processed: succeeded + failed,
          total,
        });
      }

      lastSucceededCompanyIdsRef.current = currentSucceededIds;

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
      const succeededIds = lastSucceededCompanyIdsRef.current;
      if (succeededIds.size > 0) {
        setCompanies((prev) => prev.filter((c) => !succeededIds.has(c.id)));
      }

      if (result.failedIds && result.failedIds.length > 0) {
        setSelectedIds(new Set(result.failedIds));
      } else {
        setSelectedIds(new Set());
      }

      if (result.succeeded > 0 && result.failed === 0 && !result.aborted) {
        notifications?.notify.success(t('companies.deleteSuccess'));
      }
    },
    [notifications, setSelectedIds, t],
  );

  const bulkActions = useMemo<BulkActionDef<string>[]>(
    () => [
      {
        id: 'delete',
        label: t('companies.delete'),
        destructive: true,
        handler: handleBulkDelete,
      },
    ],
    [handleBulkDelete, t],
  );

  // Create company modal states
  const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false);

  const updateUrl = useCallback(
    (nextQuery: string, nextSort: SortSpec<CompanySortField> | null) => {
      if (typeof window === 'undefined') return;
      const targetHash = buildCompaniesHash({ query: nextQuery, sort: nextSort });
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
      const parsed = parseCompaniesHash(window.location.hash);
      setSelectedCompanyId(propCompanyId ?? parsed.companyId);
      setSearchQuery(parsed.query);
      setSort(parsed.sort);
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, [propCompanyId]);

  // Initial and param-driven data loading
  useEffect(() => {
    if (initialCompanies !== undefined) return;

    let isCancelled = false;

    async function loadCompanies() {
      setIsLoading(true);
      setError(null);
      try {
        const params: ListCompaniesParams = {
          limit: 25,
        };
        if (searchQuery.trim()) {
          params.query = searchQuery.trim();
        }
        if (sort?.field) {
          params.sort = sort.field;
          params.direction = sort.direction;
        }

        const page = await service.listCompanies(params);
        if (!isCancelled) {
          const { skippedCount: pageSkippedCount, skippedReasons: pageSkippedReasons } =
            extractSkippedInfo(page);
          setCompanies(page.items);
          setNextCursor((page.nextCursor ? (page.nextCursor as Cursor) : null));
          setHasMore(Boolean(page.hasMore));
          setSkippedCount(pageSkippedCount);
          setSkippedReasons(pageSkippedReasons);
        }
      } catch (err) {
        if (!isCancelled) {
          setError(describeHumanError(err));
          setSkippedCount(0);
          setSkippedReasons([]);
        }
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadCompanies();

    return () => {
      isCancelled = true;
    };
  }, [service, initialCompanies, searchQuery, sort, t]);

  const handleRetry = useCallback(() => {
    setIsLoading(true);
    setError(null);
    const params: ListCompaniesParams = { limit: 25 };
    if (searchQuery.trim()) params.query = searchQuery.trim();
    if (sort?.field) {
      params.sort = sort.field;
      params.direction = sort.direction;
    }
    service
      .listCompanies(params)
      .then((page) => {
        const { skippedCount: pageSkippedCount, skippedReasons: pageSkippedReasons } =
          extractSkippedInfo(page);
        setCompanies(page.items);
        setNextCursor((page.nextCursor ? (page.nextCursor as Cursor) : null));
        setHasMore(Boolean(page.hasMore));
        setSkippedCount(pageSkippedCount);
        setSkippedReasons(pageSkippedReasons);
      })
      .catch((err) => {
        setError(describeHumanError(err));
        setSkippedCount(0);
        setSkippedReasons([]);
      })
      .finally(() => setIsLoading(false));
  }, [service, searchQuery, sort, t]);

  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const nextQuery = e.target.value;
      setSearchQuery(nextQuery);
      updateUrl(nextQuery, sort);
    },
    [sort, updateUrl],
  );

  const handleSortChange = useCallback(
    (nextSort: SortSpec<CompanySortField> | null) => {
      setSort(nextSort);
      updateUrl(searchQuery, nextSort);
    },
    [searchQuery, updateUrl],
  );

  const handleLoadMore = useCallback(async () => {
    if (!nextCursor || isFetchingNextPage) return;
    setIsFetchingNextPage(true);
    try {
      const params: ListCompaniesParams = {
        limit: 25,
        cursor: nextCursor,
      };
      if (searchQuery.trim()) params.query = searchQuery.trim();
      if (sort?.field) {
        params.sort = sort.field;
        params.direction = sort.direction;
      }
      const page = await service.listCompanies(params);
      const { skippedCount: pageSkippedCount, skippedReasons: pageSkippedReasons } =
        extractSkippedInfo(page);
      setCompanies((prev) => [...prev, ...page.items]);
      setNextCursor((page.nextCursor ? (page.nextCursor as Cursor) : null));
      setHasMore(Boolean(page.hasMore));
      setSkippedCount((prev) => prev + pageSkippedCount);
      setSkippedReasons((prev) => [...prev, ...pageSkippedReasons]);
    } catch {
      // Pagination error non-fatal
    } finally {
      setIsFetchingNextPage(false);
    }
  }, [nextCursor, isFetchingNextPage, service, searchQuery, sort]);

  const handleSelectCompanyRow = useCallback(
    (company: CompanyDto) => {
      if (onSelectCompany) {
        onSelectCompany(company.id);
      } else {
        setSelectedCompanyId(company.id);
        if (typeof window !== 'undefined') {
          window.location.hash = `#/crm/companies/${encodeURIComponent(company.id)}`;
        }
      }
    },
    [onSelectCompany],
  );

  const handleBackToList = useCallback(() => {
    setSelectedCompanyId(null);
    if (typeof window !== 'undefined') {
      const targetHash = buildCompaniesHash({ query: searchQuery, sort });
      window.location.hash = targetHash;
    }
  }, [searchQuery, sort]);

  // Handle Delete from table
  const handleDeleteCompanyConfirm = useCallback(async () => {
    if (!companyToDelete) return;
    setIsDeleting(true);
    try {
      await service.deleteCompany(companyToDelete.id);
      setCompanies((prev) => prev.filter((c) => c.id !== companyToDelete.id));
      notifications?.notify.success(t('companies.deleteSuccess'));
      setCompanyToDelete(null);
    } catch (err: unknown) {
      const targetCompany = companyToDelete;
      setCompanyToDelete(null);
      if (
        err instanceof CompanyHasContactsError ||
        (err as { code?: string })?.code === 'contacts_linked' ||
        (err as { status?: number })?.status === 409
      ) {
        setDeleteBlockedCompany(targetCompany);
      } else {
        notifications?.notify.error(describeHumanError(err));
      }
    } finally {
      setIsDeleting(false);
    }
  }, [companyToDelete, notifications, service, t]);

  // Create company form
  const createForm = useForm<CreateCompanyFormValues>({
    initialValues: {
      name: '',
      tax_number: '',
    },
    rules: {
      name: [validators.required('crm:companies.validation.nameRequired')],
    },
    onSubmit: async (values) => {
      try {
        const payload: CompanyWrite = {
          name: values.name.trim(),
          tax_number: values.tax_number.trim() ? values.tax_number.trim() : null,
        };
        const created = await service.createCompany(payload);
        setCompanies((prev) => [created, ...prev]);
        setIsCreateModalOpen(false);
        createForm.reset();
        notifications?.notify.success(t('companies.createCompany'));
      } catch (err: unknown) {
        notifications?.notify.error(describeHumanError(err));
        throw err;
      }
    },
  });

  // Table column configuration
  const helper = useMemo(() => createColumnHelper<CompanyDto, CompanySortField>(), []);

  const columns: readonly ColumnDef<CompanyDto, CompanySortField>[] = useMemo(
    () => [
      helper.accessor('name', {
        id: 'name',
        header: t('companies.columns.name'),
        sortable: true,
        sortField: 'name',
        cell: (info) => (
          <button
            type="button"
            data-testid={`company-row-name-${info.row.id}`}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              cursor: 'pointer',
              color: 'var(--krona-primary-600, #2C5E3B)',
              fontWeight: 600,
              textAlign: 'left',
              font: 'inherit',
            }}
            onClick={(e) => {
              e.stopPropagation();
              handleSelectCompanyRow(info.row);
            }}
          >
            {info.row.name || '\u2014'}
          </button>
        ),
      }),
      helper.accessor('tax_number', {
        id: 'tax_number',
        header: t('companies.columns.taxNumber'),
        sortable: false,
        cell: (info) => info.row.tax_number || '\u2014',
      }),
      helper.accessor('created_at', {
        id: 'created_at',
        header: t('companies.columns.createdAt'),
        sortable: true,
        sortField: 'created_at',
        cell: (info) => (info.row.created_at ? formatSafeDate(info.row.created_at) : '\u2014'),
      }),
      helper.display({
        id: 'actions',
        header: t('companies.columns.actions'),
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
              data-testid={`view-company-btn-${info.row.id}`}
              onClick={(e) => {
                e.stopPropagation();
                handleSelectCompanyRow(info.row);
              }}
            >
              {t('companies.columns.actions')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              data-testid={`delete-company-btn-${info.row.id}`}
              onClick={(e) => {
                e.stopPropagation();
                setCompanyToDelete(info.row);
              }}
            >
              {t('companies.delete')}
            </Button>
          </div>
        ),
      }),
    ],
    [helper, handleSelectCompanyRow, t],
  );

  // If a company is selected, display CompanyCard
  if (selectedCompanyId) {
    const foundCompany = companies.find((c) => c.id === selectedCompanyId);
    return (
      <CompanyCard
        companyId={selectedCompanyId}
        companiesService={service}
        initialCompany={foundCompany}
        onBack={handleBackToList}
        onDeleted={(deletedId) => {
          setCompanies((prev) => prev.filter((c) => c.id !== deletedId));
          handleBackToList();
        }}
        className={className}
      />
    );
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
      className={`krona-companies-screen ${className}`.trim()}
      data-testid="companies-screen-container"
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
          activeTab="companies"
          onChange={(tabId) => {
            if (typeof window !== 'undefined') {
              window.location.hash = tabId === 'contacts' ? '#/crm' : '#/crm/companies';
            }
          }}
        />
      </div>

      <div
        className="krona-companies-header"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '20px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <h2
            data-testid="companies-title"
            style={{
              margin: 0,
              fontSize: '20px',
              fontWeight: 600,
              color: 'var(--krona-text-primary, #252824)',
            }}
          >
            {t('companies.title')}
          </h2>
          {isLoading && (
            <span
              data-testid="companies-loading-badge"
              style={{
                fontSize: '12px',
                color: 'var(--krona-text-muted, #8A8D86)',
              }}
            >
              {t('companies.loading')}
            </span>
          )}
        </div>

        <Button
          variant="primary"
          size="sm"
          data-testid="create-company-btn"
          onClick={() => {
            createForm.reset();
            setIsCreateModalOpen(true);
          }}
        >
          {t('companies.createCompany')}
        </Button>
      </div>

      <div
        className="krona-companies-toolbar"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '16px',
          marginBottom: '16px',
        }}
      >
        <div style={{ flex: 1, maxWidth: '380px' }}>
          <Input
            id="companies-search-input"
            data-testid="companies-search-input"
            aria-label={t('companies.searchLabel')}
            placeholder={t('companies.searchPlaceholder')}
            value={searchQuery}
            onChange={handleSearchChange}
          />
        </div>
      </div>

      {error && (
        <div
          data-testid="companies-error-banner"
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
            <strong>{t('companies.errorTitle')}: </strong>
            <span>{error}</span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            data-testid="companies-retry-btn"
            onClick={handleRetry}
          >
            {t('companies.retry')}
          </Button>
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
        {isLoading ? (
          <div style={{ padding: '48px 20px' }} data-testid="companies-loading-state">
            <LoadingState message={t('companies.loading')} size="lg" />
          </div>
        ) : error && companies.length === 0 ? (
          <div style={{ padding: '32px 20px' }}>
            <ErrorState
              title={t('companies.errorTitle')}
              message={error}
              onRetry={handleRetry}
              retryLabel={t('companies.retry')}
            />
          </div>
        ) : companies.length === 0 ? (
          <div style={{ padding: '32px 20px' }} data-testid="companies-empty-state">
            <EmptyState
              title={t('companies.emptyTitle')}
              description={t('companies.emptyDescription')}
              action={
                <Button
                  variant="primary"
                  data-testid="empty-create-company-btn"
                  onClick={() => setIsCreateModalOpen(true)}
                >
                  {t('companies.createCompany')}
                </Button>
              }
            />
          </div>
        ) : (
          <div data-testid="companies-table-wrapper">
            {skippedCount > 0 && (
              <div
                data-testid="companies-skipped-notice"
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
                    shown: companies.length,
                    total: companies.length + skippedCount,
                    skippedCount,
                    skippedReasons,
                  })}
                </span>
              </div>
            )}
            <DataTable<CompanyDto, CompanySortField>
              columns={columns}
              data={companies}
              sort={sort}
              onSortChange={handleSortChange}
              selectable={true}
              selectedRowIds={selectedIds}
              onSelectionChange={(ids) => setSelectedIds(ids as Set<string>)}
              getRowId={(row) => row.id}
              onRowClick={handleSelectCompanyRow}
            />

            {hasMore && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'center',
                  padding: '16px',
                  borderTop: '1px solid var(--krona-border, #D8D5CB)',
                }}
              >
                <Button
                  variant="secondary"
                  size="sm"
                  data-testid="companies-load-more-btn"
                  loading={isFetchingNextPage}
                  disabled={isFetchingNextPage}
                  onClick={handleLoadMore}
                >
                  {t('companies.loadMore')}
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Delete confirmation dialog */}
      <ConfirmDialog
        open={Boolean(companyToDelete)}
        title={t('companies.card.deleteConfirmTitle')}
        message={t('companies.card.deleteConfirmMessage')}
        confirmLabel={t('companies.card.delete')}
        cancelLabel={t('companies.card.cancel')}
        destructive
        loading={isDeleting}
        onConfirm={handleDeleteCompanyConfirm}
        onCancel={() => setCompanyToDelete(null)}
      />

      {/* Delete blocked modal */}
      <Modal
        open={Boolean(deleteBlockedCompany)}
        onClose={() => setDeleteBlockedCompany(null)}
        title={
          <span data-testid="company-delete-blocked-title">
            {t('companies.card.deleteBlockedTitle')}
          </span>
        }
        footer={
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
            <Button
              variant="secondary"
              data-testid="company-delete-blocked-close-btn"
              onClick={() => setDeleteBlockedCompany(null)}
            >
              {t('companies.card.cancel')}
            </Button>
            <Button
              variant="primary"
              data-testid="company-delete-blocked-go-to-contacts-btn"
              onClick={() => {
                if (deleteBlockedCompany) {
                  const compId = deleteBlockedCompany.id;
                  setDeleteBlockedCompany(null);
                  handleSelectCompanyRow({ id: compId } as CompanyDto);
                }
              }}
            >
              {t('companies.card.goToContacts')}
            </Button>
          </div>
        }
      >
        <div
          data-testid="company-delete-blocked-message"
          style={{
            fontSize: '14px',
            color: 'var(--krona-text-primary, #252824)',
            lineHeight: 1.5,
          }}
        >
          {t('companies.card.deleteBlockedMessage')}
        </div>
      </Modal>

      {/* Create company modal */}
      <Modal
        open={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        title={
          <span data-testid="create-company-modal-title">
            {t('companies.createCompany')}
          </span>
        }
        footer={
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
            <Button
              variant="secondary"
              disabled={createForm.isSubmitting}
              data-testid="create-company-modal-cancel-btn"
              onClick={() => setIsCreateModalOpen(false)}
            >
              {t('companies.card.cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={createForm.isSubmitting}
              loading={createForm.isSubmitting}
              data-testid="create-company-modal-submit-btn"
              onClick={createForm.handleSubmit}
            >
              {t('companies.card.save')}
            </Button>
          </div>
        }
      >
        <Form form={createForm}>
          {createForm.serverError && (
            <div style={{ marginBottom: '16px' }}>
              <FormError data-testid="create-company-form-server-error" />
            </div>
          )}

          <fieldset
            disabled={createForm.isSubmitting}
            style={{
              border: 'none',
              padding: 0,
              margin: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <FormField
              name="name"
              label={t('companies.card.nameLabel')}
              required
            >
              <Input
                id="create-company-name-input"
                data-testid="create-company-input-name"
                placeholder={t('companies.card.namePlaceholder')}
              />
            </FormField>

            <FormField
              name="tax_number"
              label={t('companies.card.taxNumberLabel')}
            >
              <Input
                id="create-company-tax-input"
                data-testid="create-company-input-tax-number"
                placeholder={t('companies.card.taxNumberPlaceholder')}
              />
            </FormField>
          </fieldset>
        </Form>
      </Modal>
    </div>
  );
}
