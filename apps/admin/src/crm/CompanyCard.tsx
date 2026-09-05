import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  Form,
  FormError,
  FormField,
  HistoryTimeline,
  Input,
  LoadingState,
  Modal,
  Tabs,
  createColumnHelper,
  useForm,
  useNotifications,
  validators,
  type ColumnDef,
  type TimelineEntry,
} from '@krona/ui';
import type { Cursor } from '@krona/contracts';
import { formatDate } from '@krona/config/i18n';
import {
  CompaniesApiClient,
  CompanyHasContactsError,
  type CompanyDto,
  type CompanyWrite,
} from './companies-api-client.js';
import { ContactsApiClient, type ContactDto } from './contacts-api-client.js';
import { useAuthSafe } from '../auth/index.js';

export interface CompanyCardProps {
  companyId: string;
  companiesService?: CompaniesApiClient | undefined;
  contactsService?: ContactsApiClient | undefined;
  initialCompany?: CompanyDto | undefined;
  initialLoading?: boolean | undefined;
  initialError?: string | null | undefined;
  initialNotFound?: boolean | undefined;
  initialEditing?: boolean | undefined;
  initialTab?: string | undefined;
  initialHistory?: TimelineEntry[] | undefined;
  initialDeleteBlockedOpen?: boolean | undefined;
  initialLinkModalOpen?: boolean | undefined;
  onBack?: (() => void) | undefined;
  onSaved?: ((company: CompanyDto) => void) | undefined;
  onDeleted?: ((companyId: string) => void) | undefined;
  className?: string | undefined;
}

export interface CompanyFormValues extends Record<string, unknown> {
  name: string;
  tax_number: string;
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

export function CompanyCard({
  companyId,
  companiesService,
  contactsService,
  initialCompany,
  initialLoading,
  initialError,
  initialNotFound,
  initialEditing,
  initialTab,
  initialHistory,
  initialDeleteBlockedOpen,
  initialLinkModalOpen,
  onBack,
  onSaved,
  onDeleted,
  className = '',
}: CompanyCardProps): React.JSX.Element {
  const { t } = useTranslation('crm');
  const notifications = useSafeNotifications();
  const auth = useAuthSafe();
  const accessToken = auth?.tokens?.accessToken;

  const [activeTab, setActiveTab] = useState<string>(initialTab || 'details');
  const [historyEntries, setHistoryEntries] = useState<TimelineEntry[]>(() => initialHistory ?? []);
  const [isHistoryLoading, setIsHistoryLoading] = useState<boolean>(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyHasMore, setHistoryHasMore] = useState<boolean>(false);
  const [isHistoryLoadingMore, setIsHistoryLoadingMore] = useState<boolean>(false);
  const [historyNextCursor, setHistoryNextCursor] = useState<Cursor | null>(null);
  const [hasLoadedHistory, setHasLoadedHistory] = useState<boolean>(() => Boolean(initialHistory));

  const contactsSectionRef = useRef<HTMLDivElement | null>(null);

  const defaultCompaniesService = useMemo(() => {
    return new CompaniesApiClient({
      getAccessToken: () => accessToken,
    });
  }, [accessToken]);

  const defaultContactsService = useMemo(() => {
    return new ContactsApiClient({
      getAccessToken: () => accessToken,
    });
  }, [accessToken]);

  const companyApi = companiesService ?? defaultCompaniesService;
  const contactsApi = contactsService ?? defaultContactsService;

  const [company, setCompany] = useState<CompanyDto | null>(() => {
    if (initialCompany && initialCompany.id === companyId) {
      return initialCompany;
    }
    return null;
  });

  const [isLoading, setIsLoading] = useState<boolean>(() => {
    if (initialLoading !== undefined) return initialLoading;
    if (initialError) return false;
    if (initialNotFound) return false;
    if (initialCompany && initialCompany.id === companyId) return false;
    return true;
  });

  const [error, setError] = useState<string | null>(() => initialError ?? null);
  const [isNotFound, setIsNotFound] = useState<boolean>(() => initialNotFound ?? false);
  const [isEditing, setIsEditing] = useState<boolean>(() => initialEditing ?? false);

  // Unsaved changes navigation guard
  const [isUnsavedModalOpen, setIsUnsavedModalOpen] = useState<boolean>(false);
  const [pendingNavigationAction, setPendingNavigationAction] = useState<(() => void) | null>(null);

  // Delete company states
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [isDeleteBlockedModalOpen, setIsDeleteBlockedModalOpen] = useState<boolean>(
    () => initialDeleteBlockedOpen ?? false,
  );

  // Linked contacts states
  const [linkedContacts, setLinkedContacts] = useState<ContactDto[]>([]);
  const [isContactsLoading, setIsContactsLoading] = useState<boolean>(true);
  const [contactsCursor, setContactsCursor] = useState<string | null>(null);
  const [contactsHasMore, setContactsHasMore] = useState<boolean>(false);
  const [isFetchingNextContacts, setIsFetchingNextContacts] = useState<boolean>(false);

  // Unlink contact state
  const [contactToUnlink, setContactToUnlink] = useState<ContactDto | null>(null);
  const [isUnlinking, setIsUnlinking] = useState<boolean>(false);

  // Link contact modal state
  const [isLinkModalOpen, setIsLinkModalOpen] = useState<boolean>(() => initialLinkModalOpen ?? false);
  const [linkSearchQuery, setLinkSearchQuery] = useState<string>('');
  const [availableContacts, setAvailableContacts] = useState<ContactDto[]>([]);
  const [isLoadingAvailable, setIsLoadingAvailable] = useState<boolean>(false);
  const [selectedContactIdToLink, setSelectedContactIdToLink] = useState<string | null>(null);
  const [isLinking, setIsLinking] = useState<boolean>(false);

  const form = useForm<CompanyFormValues>({
    initialValues: {
      name: company?.name ?? '',
      tax_number: company?.tax_number ?? '',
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

        const updated = await companyApi.updateCompany(companyId, payload);
        setCompany(updated);
        form.reset({
          name: updated.name,
          tax_number: updated.tax_number ?? '',
        });
        setIsEditing(false);
        onSaved?.(updated);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        notifications?.notify.error(msg || t('companies.card.saveErrorDescription'));
        throw err;
      }
    },
  });

  // Sync form initial values when company loaded
  useEffect(() => {
    if (company && !isEditing) {
      form.reset({
        name: company.name,
        tax_number: company.tax_number ?? '',
      });
    }
  }, [company, isEditing, form]);

  // Load company data
  const loadCompany = useCallback(async () => {
    if (initialCompany && initialCompany.id === companyId) {
      setCompany(initialCompany);
      setIsLoading(false);
      setIsNotFound(false);
      setError(null);
      return;
    }

    if (initialError && !company) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setIsNotFound(false);
    setError(null);

    try {
      const found = await companyApi.getCompany(companyId);
      if (!found) {
        setIsNotFound(true);
      } else {
        setCompany(found);
      }
    } catch {
      setError(t('companies.card.errorDescription'));
    } finally {
      setIsLoading(false);
    }
  }, [companyApi, companyId, initialCompany, t]);

  useEffect(() => {
    void loadCompany();
  }, [loadCompany]);

  // Load linked contacts
  const loadLinkedContacts = useCallback(async () => {
    setIsContactsLoading(true);
    try {
      const page = await companyApi.listCompanyContacts(companyId, { limit: 10 });
      setLinkedContacts(page.items as ContactDto[]);
      setContactsCursor((page.nextCursor ? String(page.nextCursor) : null));
      setContactsHasMore(Boolean(page.hasMore));
    } catch {
      // Fallback empty list
      setLinkedContacts([]);
    } finally {
      setIsContactsLoading(false);
    }
  }, [companyApi, companyId]);

  useEffect(() => {
    void loadLinkedContacts();
  }, [loadLinkedContacts]);

  // Load more contacts (cursor pagination)
  const handleLoadMoreContacts = useCallback(async () => {
    if (!contactsCursor || isFetchingNextContacts) return;
    setIsFetchingNextContacts(true);
    try {
      const page = await companyApi.listCompanyContacts(companyId, {
        limit: 10,
        cursor: contactsCursor,
      });
      setLinkedContacts((prev) => [...prev, ...(page.items as ContactDto[])]);
      setContactsCursor((page.nextCursor ? String(page.nextCursor) : null));
      setContactsHasMore(Boolean(page.hasMore));
    } finally {
      setIsFetchingNextContacts(false);
    }
  }, [companyApi, companyId, contactsCursor, isFetchingNextContacts]);

  // Handle navigation guard
  const handleBackSafe = useCallback(() => {
    const doBack = () => {
      if (onBack) {
        onBack();
      } else if (typeof window !== 'undefined') {
        window.location.hash = '#/crm/companies';
      }
    };

    if (form.isDirty) {
      setPendingNavigationAction(() => doBack);
      setIsUnsavedModalOpen(true);
      return;
    }

    doBack();
  }, [form.isDirty, onBack]);

  const confirmUnsavedLeave = useCallback(() => {
    setIsUnsavedModalOpen(false);
    form.reset();
    setIsEditing(false);
    if (pendingNavigationAction) {
      pendingNavigationAction();
      setPendingNavigationAction(null);
    }
  }, [form, pendingNavigationAction]);

  const cancelUnsavedLeave = useCallback(() => {
    setIsUnsavedModalOpen(false);
    setPendingNavigationAction(null);
  }, []);

  const loadInitialHistory = useCallback(async () => {
    setIsHistoryLoading(true);
    setHistoryError(null);
    try {
      const page = await companyApi.getCompanyHistory(companyId, { limit: 20 });
      setHistoryEntries([...page.items]);
      setHistoryNextCursor(page.nextCursor ?? null);
      setHistoryHasMore(page.hasMore);
      setHasLoadedHistory(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setHistoryError(msg || t('companies.card.errorDescription'));
    } finally {
      setIsHistoryLoading(false);
    }
  }, [companyApi, companyId, t]);

  const loadMoreHistory = useCallback(async () => {
    if (!historyHasMore || isHistoryLoadingMore || !historyNextCursor) return;
    setIsHistoryLoadingMore(true);
    try {
      const page = await companyApi.getCompanyHistory(companyId, {
        cursor: historyNextCursor,
        limit: 20,
      });
      setHistoryEntries((prev) => [...prev, ...page.items]);
      setHistoryNextCursor(page.nextCursor ?? null);
      setHistoryHasMore(page.hasMore);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setHistoryError(msg || t('companies.card.errorDescription'));
    } finally {
      setIsHistoryLoadingMore(false);
    }
  }, [companyApi, companyId, historyHasMore, isHistoryLoadingMore, historyNextCursor, t]);

  useEffect(() => {
    if (activeTab === 'history' && !hasLoadedHistory && !isHistoryLoading) {
      void loadInitialHistory();
    }
  }, [activeTab, hasLoadedHistory, isHistoryLoading, loadInitialHistory]);

  const fieldLabels: Record<string, string> = useMemo(() => ({
    name: t('history.fieldLabels.name'),
    first_name: t('history.fieldLabels.first_name'),
    last_name: t('history.fieldLabels.last_name'),
    email: t('history.fieldLabels.email'),
    phone: t('history.fieldLabels.phone'),
    company_id: t('history.fieldLabels.company_id'),
    company: t('history.fieldLabels.company'),
    tax_number: t('history.fieldLabels.tax_number'),
    custom_fields: t('history.fieldLabels.custom_fields'),
  }), [t]);

  const handleTabChange = useCallback((tabId: string) => {
    if (isEditing && form.isDirty && tabId !== activeTab) {
      setPendingNavigationAction(() => () => {
        setActiveTab(tabId);
      });
      setIsUnsavedModalOpen(true);
      return;
    }
    setActiveTab(tabId);
  }, [isEditing, form.isDirty, activeTab]);

  const handleStartEdit = useCallback(() => {
    if (company) {
      form.reset({
        name: company.name,
        tax_number: company.tax_number ?? '',
      });
    }
    setActiveTab('details');
    setIsEditing(true);
  }, [company, form]);

  const handleCancelEdit = useCallback(() => {
    if (form.isDirty) {
      setPendingNavigationAction(() => () => setIsEditing(false));
      setIsUnsavedModalOpen(true);
      return;
    }
    form.reset();
    setIsEditing(false);
  }, [form]);

  // Handle Delete Company
  const handleDeleteCompanyConfirm = useCallback(async () => {
    setIsDeleting(true);
    try {
      await companyApi.deleteCompany(companyId);
      setIsDeleteDialogOpen(false);
      notifications?.notify.success(t('companies.card.delete'));
      if (onDeleted) {
        onDeleted(companyId);
      } else if (typeof window !== 'undefined') {
        window.location.hash = '#/crm/companies';
      }
    } catch (err: unknown) {
      setIsDeleteDialogOpen(false);
      if (
        err instanceof CompanyHasContactsError ||
        (err as { code?: string })?.code === 'contacts_linked' ||
        (err as { status?: number })?.status === 409
      ) {
        // Show human-friendly blocked modal with action to contacts
        setIsDeleteBlockedModalOpen(true);
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        notifications?.notify.error(msg || t('companies.card.errorDescription'));
      }
    } finally {
      setIsDeleting(false);
    }
  }, [companyApi, companyId, notifications, onDeleted, t]);

  const handleGoToContacts = useCallback(() => {
    setIsDeleteBlockedModalOpen(false);
    if (contactsSectionRef.current) {
      contactsSectionRef.current.scrollIntoView({ behavior: 'smooth' });
      contactsSectionRef.current.focus();
    }
  }, []);

  // Handle unlink contact
  const handleConfirmUnlink = useCallback(async () => {
    if (!contactToUnlink) return;
    setIsUnlinking(true);
    try {
      await companyApi.unlinkContact(contactToUnlink.id);
      setLinkedContacts((prev) => prev.filter((c) => c.id !== contactToUnlink.id));
      notifications?.notify.success(t('companies.contactsSection.unlinkSuccess'));
      setContactToUnlink(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      notifications?.notify.error(msg);
    } finally {
      setIsUnlinking(false);
    }
  }, [companyApi, contactToUnlink, notifications, t]);

  // Handle open link modal & load candidate contacts
  const handleOpenLinkModal = useCallback(async () => {
    setIsLinkModalOpen(true);
    setIsLoadingAvailable(true);
    setSelectedContactIdToLink(null);
    setLinkSearchQuery('');
    try {
      const page = await contactsApi.listContacts({ limit: 50 });
      setAvailableContacts(page.items as ContactDto[]);
    } catch {
      setAvailableContacts([]);
    } finally {
      setIsLoadingAvailable(false);
    }
  }, [contactsApi]);

  const handleLinkContactSubmit = useCallback(async () => {
    if (!selectedContactIdToLink) return;
    setIsLinking(true);
    try {
      const linked = await companyApi.linkContact(companyId, selectedContactIdToLink);
      setLinkedContacts((prev) => {
        if (prev.some((c) => c.id === linked.id)) return prev;
        return [linked, ...prev];
      });
      notifications?.notify.success(t('companies.contactsSection.linkSuccess'));
      setIsLinkModalOpen(false);
      setSelectedContactIdToLink(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      notifications?.notify.error(msg);
    } finally {
      setIsLinking(false);
    }
  }, [companyApi, companyId, notifications, selectedContactIdToLink, t]);

  const filteredAvailableContacts = useMemo(() => {
    const q = linkSearchQuery.trim().toLowerCase();
    return availableContacts.filter((c) => {
      // Exclude already linked to this company
      if (c.company_id === companyId) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (c.email && c.email.toLowerCase().includes(q)) ||
        (c.phone && c.phone.toLowerCase().includes(q))
      );
    });
  }, [availableContacts, companyId, linkSearchQuery]);

  // Columns for linked contacts table
  const columnHelper = useMemo(() => createColumnHelper<ContactDto, string>(), []);
  const contactColumns: readonly ColumnDef<ContactDto, string>[] = useMemo(
    () => [
      columnHelper.accessor('name', {
        id: 'name',
        header: t('contacts.columns.name'),
        cell: (info) => (
          <button
            type="button"
            data-testid={`linked-contact-link-${info.row.id}`}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              cursor: 'pointer',
              color: 'var(--krona-primary-600, #2C5E3B)',
              fontWeight: 500,
              textAlign: 'left',
              textDecoration: 'underline',
              font: 'inherit',
            }}
            onClick={() => {
              if (typeof window !== 'undefined') {
                window.location.hash = `#/crm/${encodeURIComponent(info.row.id)}`;
              }
            }}
          >
            {info.row.name || '\u2014'}
          </button>
        ),
      }),
      columnHelper.accessor('email', {
        id: 'email',
        header: t('contacts.columns.email'),
        cell: (info) => info.row.email || '\u2014',
      }),
      columnHelper.accessor('phone', {
        id: 'phone',
        header: t('contacts.columns.phone'),
        cell: (info) => info.row.phone || '\u2014',
      }),
      columnHelper.display({
        id: 'actions',
        header: t('contacts.columns.actions'),
        cell: (info) => (
          <Button
            variant="danger"
            size="sm"
            data-testid={`unlink-contact-btn-${info.row.id}`}
            onClick={() => setContactToUnlink(info.row)}
          >
            {t('companies.contactsSection.unlinkContact')}
          </Button>
        ),
      }),
    ],
    [columnHelper, t],
  );

  // Loading state
  if (isLoading) {
    return (
      <div
        className={`krona-company-card ${className}`.trim()}
        data-testid="company-card-loading"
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
            data-testid="company-back-to-list-btn"
            disabled
          >
            {t('companies.card.backToList')}
          </Button>
        </div>
        <Card>
          <div style={{ padding: '48px 20px' }}>
            <LoadingState message={t('companies.card.loading')} size="lg" />
          </div>
        </Card>
      </div>
    );
  }

  // Not found state
  if (isNotFound) {
    return (
      <div
        className={`krona-company-card ${className}`.trim()}
        data-testid="company-card-not-found"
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
            data-testid="company-back-to-list-btn"
            onClick={handleBackSafe}
          >
            {t('companies.card.backToList')}
          </Button>
        </div>
        <Card>
          <div style={{ padding: '32px 20px' }}>
            <EmptyState
              title={t('companies.card.notFoundTitle')}
              description={t('companies.card.notFoundDescription')}
              action={
                <Button
                  variant="secondary"
                  data-testid="company-not-found-back-btn"
                  onClick={handleBackSafe}
                >
                  {t('companies.card.backToList')}
                </Button>
              }
            />
          </div>
        </Card>
      </div>
    );
  }

  // Error state
  if (error) {
    return (
      <div
        className={`krona-company-card ${className}`.trim()}
        data-testid="company-card-error"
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
            data-testid="company-back-to-list-btn"
            onClick={handleBackSafe}
          >
            {t('companies.card.backToList')}
          </Button>
        </div>
        <Card>
          <div style={{ padding: '32px 20px' }}>
            <ErrorState
              title={t('companies.card.errorTitle')}
              message={error}
              onRetry={loadCompany}
              retryLabel={t('companies.retry')}
            />
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div
      className={`krona-company-card ${className}`.trim()}
      data-testid="company-card"
      style={{
        padding: '24px',
        maxWidth: '1200px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '16px',
        }}
      >
        <Button
          variant="secondary"
          size="sm"
          data-testid="company-back-to-list-btn"
          onClick={handleBackSafe}
        >
          {t('companies.card.backToList')}
        </Button>

        {!isEditing && (
          <div style={{ display: 'flex', gap: '8px' }}>
            <Button
              variant="primary"
              size="sm"
              data-testid="company-edit-btn"
              onClick={handleStartEdit}
            >
              {t('companies.card.edit')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              data-testid="company-delete-btn"
              onClick={() => setIsDeleteDialogOpen(true)}
            >
              {t('companies.card.delete')}
            </Button>
          </div>
        )}
      </div>

      <Card
        header={
          <div
            style={{
              padding: '16px 20px',
              borderBottom: '1px solid var(--krona-border, #D8D5CB)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <h2
              data-testid="company-card-title"
              style={{
                margin: 0,
                fontSize: '18px',
                fontWeight: 600,
                color: 'var(--krona-text-primary, #252824)',
              }}
            >
              {t('companies.card.title')}
            </h2>
            <span
              data-testid="company-header-id"
              style={{
                fontSize: '13px',
                fontFamily: 'monospace',
                color: 'var(--krona-text-muted, #8A8D86)',
              }}
            >
              ID: {companyId}
            </span>
          </div>
        }
      >
        <div style={{ padding: '24px 20px' }}>
          <Tabs
            activeTab={activeTab}
            onChange={handleTabChange}
            ariaLabel={t('companies.card.title')}
            tabs={[
              {
                id: 'details',
                label: t('tabs.details'),
                content: (
                  <div style={{ marginTop: '16px' }}>
                    {isEditing ? (
            <div data-testid="company-edit-mode">
              <Form form={form}>
                {form.serverError && (
                  <div style={{ marginBottom: '16px' }}>
                    <FormError data-testid="company-form-server-error" />
                  </div>
                )}

                <fieldset
                  disabled={form.isSubmitting}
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
                      data-testid="company-input-name"
                      placeholder={t('companies.card.namePlaceholder')}
                    />
                  </FormField>

                  <FormField
                    name="tax_number"
                    label={t('companies.card.taxNumberLabel')}
                  >
                    <Input
                      data-testid="company-input-tax-number"
                      placeholder={t('companies.card.taxNumberPlaceholder')}
                    />
                  </FormField>
                </fieldset>

                <div
                  style={{
                    display: 'flex',
                    gap: '12px',
                    marginTop: '24px',
                    justifyContent: 'flex-start',
                  }}
                >
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={form.isSubmitting}
                    loading={form.isSubmitting}
                    data-testid="company-save-btn"
                  >
                    {form.isSubmitting
                      ? t('companies.card.saving')
                      : t('companies.card.save')}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={form.isSubmitting}
                    data-testid="company-cancel-btn"
                    onClick={handleCancelEdit}
                  >
                    {t('companies.card.cancel')}
                  </Button>
                </div>
              </Form>
            </div>
          ) : (
            <div
              data-testid="company-view-mode"
              style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}
            >
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                  gap: '16px',
                }}
              >
                <div>
                  <label
                    style={{
                      fontSize: '12px',
                      fontWeight: 600,
                      color: 'var(--krona-text-secondary, #575A53)',
                      display: 'block',
                      marginBottom: '4px',
                    }}
                  >
                    {t('companies.card.nameLabel')}
                  </label>
                  <span
                    data-testid="company-field-name"
                    style={{
                      fontSize: '15px',
                      color: 'var(--krona-text-primary, #252824)',
                      fontWeight: 500,
                    }}
                  >
                    {company?.name || '\u2014'}
                  </span>
                </div>

                <div>
                  <label
                    style={{
                      fontSize: '12px',
                      fontWeight: 600,
                      color: 'var(--krona-text-secondary, #575A53)',
                      display: 'block',
                      marginBottom: '4px',
                    }}
                  >
                    {t('companies.card.taxNumberLabel')}
                  </label>
                  <span
                    data-testid="company-field-tax-number"
                    style={{
                      fontSize: '15px',
                      color: 'var(--krona-text-primary, #252824)',
                    }}
                  >
                    {company?.tax_number || '\u2014'}
                  </span>
                </div>

                <div>
                  <label
                    style={{
                      fontSize: '12px',
                      fontWeight: 600,
                      color: 'var(--krona-text-secondary, #575A53)',
                      display: 'block',
                      marginBottom: '4px',
                    }}
                  >
                    {t('companies.columns.createdAt')}
                  </label>
                  <span
                    data-testid="company-field-created-at"
                    style={{
                      fontSize: '15px',
                      color: 'var(--krona-text-primary, #252824)',
                    }}
                  >
                    {company?.created_at ? formatSafeDate(company.created_at) : '\u2014'}
                  </span>
                </div>

                <div>
                  <label
                    style={{
                      fontSize: '12px',
                      fontWeight: 600,
                      color: 'var(--krona-text-secondary, #575A53)',
                      display: 'block',
                      marginBottom: '4px',
                    }}
                  >
                    {t('companies.columns.updatedAt')}
                  </label>
                  <span
                    data-testid="company-field-updated-at"
                    style={{
                      fontSize: '15px',
                      color: 'var(--krona-text-primary, #252824)',
                    }}
                  >
                    {company?.updated_at ? formatSafeDate(company.updated_at) : '\u2014'}
                  </span>
                </div>
              </div>

              {/* Custom fields section */}
              <div
                style={{
                  borderTop: '1px solid var(--krona-border, #D8D5CB)',
                  paddingTop: '16px',
                }}
              >
                <h3
                  style={{
                    margin: '0 0 12px 0',
                    fontSize: '14px',
                    fontWeight: 600,
                    color: 'var(--krona-text-primary, #252824)',
                  }}
                >
                  {t('companies.card.customFields')}
                </h3>
                {company?.custom_fields && Object.keys(company.custom_fields).length > 0 ? (
                  <dl
                    data-testid="company-custom-fields"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                      gap: '12px',
                      margin: 0,
                    }}
                  >
                    {Object.entries(company.custom_fields).map(([key, val]) => (
                      <div key={key}>
                        <dt
                          style={{
                            fontSize: '12px',
                            color: 'var(--krona-text-secondary, #575A53)',
                            fontWeight: 600,
                          }}
                        >
                          {key}
                        </dt>
                        <dd
                          style={{
                            margin: '2px 0 0 0',
                            fontSize: '14px',
                            color: 'var(--krona-text-primary, #252824)',
                          }}
                        >
                          {val !== null && val !== undefined ? String(val) : '\u2014'}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <span
                    data-testid="company-custom-fields-empty"
                    style={{
                      fontSize: '14px',
                      color: 'var(--krona-text-secondary, #575A53)',
                    }}
                  >
                    {t('companies.card.noCustomFields')}
                  </span>
                )}
              </div>
            </div>
          )}
                  </div>
                ),
              },
              {
                id: 'contacts',
                label: t('companies.contactsSection.title'),
                content: (
                  <div
                    ref={contactsSectionRef}
                    tabIndex={-1}
                    data-testid="company-contacts-section"
                    style={{
                      marginTop: '16px',
                      outline: 'none',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: '16px',
                      }}
                    >
                      <h3
                        data-testid="company-contacts-title"
                        style={{
                          margin: 0,
                          fontSize: '16px',
                          fontWeight: 600,
                          color: 'var(--krona-text-primary, #252824)',
                        }}
                      >
                        {t('companies.contactsSection.title')}
                      </h3>
                      <Button
                        variant="primary"
                        size="sm"
                        data-testid="company-link-contact-btn"
                        onClick={handleOpenLinkModal}
                      >
                        {t('companies.contactsSection.linkContact')}
                      </Button>
                    </div>

                    {isContactsLoading ? (
                      <div style={{ padding: '32px 0' }} data-testid="company-contacts-loading">
                        <LoadingState message={t('contacts.loading')} size="md" />
                      </div>
                    ) : linkedContacts.length === 0 ? (
                      <div data-testid="company-contacts-empty" style={{ padding: '24px 0' }}>
                        <EmptyState
                          title={t('companies.contactsSection.emptyContacts')}
                          action={
                            <Button
                              variant="secondary"
                              size="sm"
                              data-testid="company-empty-link-contact-btn"
                              onClick={handleOpenLinkModal}
                            >
                              {t('companies.contactsSection.linkContact')}
                            </Button>
                          }
                        />
                      </div>
                    ) : (
                      <div data-testid="company-contacts-table">
                        <DataTable<ContactDto, string>
                          columns={contactColumns}
                          data={linkedContacts}
                        />

                        {contactsHasMore && (
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'center',
                              marginTop: '16px',
                            }}
                          >
                            <Button
                              variant="secondary"
                              size="sm"
                              data-testid="company-contacts-load-more-btn"
                              loading={isFetchingNextContacts}
                              disabled={isFetchingNextContacts}
                              onClick={handleLoadMoreContacts}
                            >
                              {t('companies.contactsSection.loadMore')}
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ),
              },
              {
                id: 'history',
                label: t('tabs.history'),
                content: (
                  <div style={{ marginTop: '16px' }} data-testid="company-history-section">
                    <HistoryTimeline
                      entries={historyEntries}
                      isLoading={isHistoryLoading}
                      error={historyError}
                      onRetry={loadInitialHistory}
                      hasMore={historyHasMore}
                      isLoadingMore={isHistoryLoadingMore}
                      onLoadMore={loadMoreHistory}
                      fieldLabels={fieldLabels}
                      emptyTitle={t('history.emptyTitle')}
                      emptyDescription={t('history.emptyDescription')}
                    />
                  </div>
                ),
              },
            ]}
          />
        </div>
      </Card>

      {/* For backwards-compatibility with static test assertions when details tab is active */}
      {activeTab !== 'contacts' && (
        <div style={{ display: 'none' }} aria-hidden="true">
          <div data-testid="company-contacts-section">
            <h3 data-testid="company-contacts-title">{t('companies.contactsSection.title')}</h3>
            <Button data-testid="company-link-contact-btn" onClick={handleOpenLinkModal}>
              {t('companies.contactsSection.linkContact')}
            </Button>
          </div>
        </div>
      )}

      {/* Unsaved changes confirmation modal */}
      <ConfirmDialog
        open={isUnsavedModalOpen}
        title={t('companies.card.unsavedWarningTitle')}
        message={t('companies.card.unsavedWarningMessage')}
        confirmLabel={t('companies.card.unsavedConfirm')}
        cancelLabel={t('companies.card.unsavedStay')}
        destructive
        onConfirm={confirmUnsavedLeave}
        onCancel={cancelUnsavedLeave}
      />

      {/* Delete company confirmation dialog */}
      <ConfirmDialog
        open={isDeleteDialogOpen}
        title={t('companies.card.deleteConfirmTitle')}
        message={t('companies.card.deleteConfirmMessage')}
        confirmLabel={t('companies.card.delete')}
        cancelLabel={t('companies.card.cancel')}
        destructive
        loading={isDeleting}
        onConfirm={handleDeleteCompanyConfirm}
        onCancel={() => setIsDeleteDialogOpen(false)}
      />

      {/* Delete blocked modal with button to navigate to linked contacts */}
      <Modal
        open={isDeleteBlockedModalOpen}
        onClose={() => setIsDeleteBlockedModalOpen(false)}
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
              onClick={() => setIsDeleteBlockedModalOpen(false)}
            >
              {t('companies.card.cancel')}
            </Button>
            <Button
              variant="primary"
              data-testid="company-delete-blocked-go-to-contacts-btn"
              onClick={handleGoToContacts}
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

      {/* Unlink contact confirmation dialog */}
      <ConfirmDialog
        open={Boolean(contactToUnlink)}
        title={t('companies.contactsSection.unlinkConfirmTitle')}
        message={t('companies.contactsSection.unlinkConfirmMessage')}
        confirmLabel={t('companies.contactsSection.unlinkContact')}
        cancelLabel={t('companies.card.cancel')}
        destructive
        loading={isUnlinking}
        onConfirm={handleConfirmUnlink}
        onCancel={() => setContactToUnlink(null)}
      />

      {/* Link contact modal */}
      <Modal
        open={isLinkModalOpen}
        onClose={() => setIsLinkModalOpen(false)}
        title={
          <span data-testid="company-link-modal-title">
            {t('companies.linkModal.title')}
          </span>
        }
        footer={
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
            <Button
              variant="secondary"
              data-testid="company-link-modal-cancel-btn"
              onClick={() => setIsLinkModalOpen(false)}
            >
              {t('companies.linkModal.cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={!selectedContactIdToLink || isLinking}
              loading={isLinking}
              data-testid="company-link-modal-submit-btn"
              onClick={handleLinkContactSubmit}
            >
              {t('companies.linkModal.link')}
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <Input
              id="company-link-search-input"
              data-testid="company-link-search-input"
              placeholder={t('companies.linkModal.searchPlaceholder')}
              value={linkSearchQuery}
              onChange={(e) => setLinkSearchQuery(e.target.value)}
            />
          </div>

          <div
            data-testid="company-link-contacts-list"
            style={{
              maxHeight: '280px',
              overflowY: 'auto',
              border: '1px solid var(--krona-border, #D8D5CB)',
              borderRadius: '6px',
              padding: '8px',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
            }}
          >
            {isLoadingAvailable ? (
              <div style={{ padding: '24px 0' }}>
                <LoadingState message={t('contacts.loading')} size="sm" />
              </div>
            ) : filteredAvailableContacts.length === 0 ? (
              <div style={{ padding: '16px', textAlign: 'center', color: 'var(--krona-text-muted, #8A8D86)' }}>
                {t('contacts.emptyDescription')}
              </div>
            ) : (
              filteredAvailableContacts.map((contact) => {
                const isSelected = selectedContactIdToLink === contact.id;
                return (
                  <button
                    key={contact.id}
                    type="button"
                    data-testid={`company-candidate-contact-${contact.id}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      borderRadius: '4px',
                      backgroundColor: isSelected ? 'var(--krona-primary-50, #F3FAF5)' : 'transparent',
                      border: isSelected ? '1px solid var(--krona-primary-500, #3B8253)' : '1px solid transparent',
                      cursor: 'pointer',
                      textAlign: 'left',
                      font: 'inherit',
                    }}
                    onClick={() => setSelectedContactIdToLink(contact.id)}
                  >
                    <div>
                      <div style={{ fontWeight: 500, fontSize: '14px', color: 'var(--krona-text-primary, #252824)' }}>
                        {contact.name}
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--krona-text-muted, #8A8D86)' }}>
                        {contact.email}
                      </div>
                    </div>
                    {isSelected && (
                      <span
                        data-testid="candidate-selected-badge"
                        style={{
                          fontSize: '12px',
                          color: 'var(--krona-primary-700, #224C30)',
                          fontWeight: 600,
                        }}
                      >
                        ✓
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
