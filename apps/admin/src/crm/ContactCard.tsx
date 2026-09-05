import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Card,
  ConfirmDialog,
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
  useForm,
  useNotifications,
  validators,
  type TimelineEntry,
} from '@krona/ui';
import type { ContactDto, CRMService, Cursor } from '@krona/contracts';
import { formatDate } from '@krona/config/i18n';
import { ContactsApiClient, type ContactDto as ApiContactDto } from './contacts-api-client.js';
import { CompaniesApiClient, type CompanyDto } from './companies-api-client.js';
import { useAuthSafe } from '../auth/index.js';

export interface ContactDetails {
  id: string;
  name: string;
  first_name?: string | undefined;
  last_name?: string | undefined;
  email: string;
  phone?: string | null | undefined;
  company?: string | null | undefined;
  company_id?: string | null | undefined;
  custom_fields?: Record<string, unknown> | undefined;
  created_at: string;
  updated_at?: string | null | undefined;
}

export type AnyContact = ContactDto | ContactDetails | ApiContactDto;

export interface ContactCardProps {
  contactId: string;
  crmService?: CRMService | ContactsApiClient | undefined;
  companiesService?: CompaniesApiClient | undefined;
  initialContact?: AnyContact | undefined;
  initialLoading?: boolean | undefined;
  initialError?: string | null | undefined;
  initialNotFound?: boolean | undefined;
  initialEditing?: boolean | undefined;
  initialTab?: string | undefined;
  initialHistory?: TimelineEntry[] | undefined;
  onBack?: (() => void) | undefined;
  onSave?: ((contact: ContactDto) => Promise<void> | void) | undefined;
  onDeleted?: ((contactId: string) => void) | undefined;
  className?: string | undefined;
}

export interface ContactFormValues extends Record<string, unknown> {
  name: string;
  email: string;
  phone: string;
  company: string;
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

export function ContactCard({
  contactId,
  crmService,
  initialContact,
  initialLoading,
  initialError,
  initialNotFound,
  initialEditing,
  initialTab,
  initialHistory,
  onBack,
  onSave,
  onDeleted,
  companiesService,
  className = '',
}: ContactCardProps): React.JSX.Element {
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

  const defaultContactsApi = useMemo(() => {
    return new ContactsApiClient({
      getAccessToken: () => accessToken,
    });
  }, [accessToken]);

  const contactsApi = useMemo(() => {
    if (crmService && typeof (crmService as unknown as Record<string, unknown>)['getContactHistory'] === 'function') {
      return crmService as ContactsApiClient;
    }
    return defaultContactsApi;
  }, [crmService, defaultContactsApi]);

  const defaultCompaniesService = useMemo(() => {
    return new CompaniesApiClient({
      getAccessToken: () => accessToken,
    });
  }, [accessToken]);

  const companiesApi = companiesService ?? defaultCompaniesService;

  const [contact, setContact] = useState<ContactDetails | null>(() => {
    if (initialContact && initialContact.id === contactId) {
      return initialContact as ContactDetails;
    }
    return null;
  });

  const [linkedCompanyName, setLinkedCompanyName] = useState<string>('');

  // Unlink company state
  const [isUnlinkCompanyDialogOpen, setIsUnlinkCompanyDialogOpen] = useState<boolean>(false);
  const [isUnlinkingCompany, setIsUnlinkingCompany] = useState<boolean>(false);

  // Select / link company modal state
  const [isSelectCompanyModalOpen, setIsSelectCompanyModalOpen] = useState<boolean>(false);
  const [isLinkingCompany, setIsLinkingCompany] = useState<boolean>(false);
  const [companySearchQuery, setCompanySearchQuery] = useState<string>('');
  const [availableCompanies, setAvailableCompanies] = useState<readonly CompanyDto[]>([]);
  const [isLoadingAvailableCompanies, setIsLoadingAvailableCompanies] = useState<boolean>(false);
  const [selectedCompanyIdToLink, setSelectedCompanyIdToLink] = useState<string | null>(null);

  // Load linked company name if contact has company_id
  useEffect(() => {
    if (contact?.company_id && !contact?.company) {
      let isCancelled = false;
      companiesApi
        .getCompany(contact.company_id)
        .then((comp: CompanyDto | null) => {
          if (!isCancelled && comp) {
            setLinkedCompanyName(comp.name);
          }
        })
        .catch(() => {});
      return () => {
        isCancelled = true;
      };
    }
    return undefined;
  }, [contact?.company_id, contact?.company, companiesApi]);

  const [isLoading, setIsLoading] = useState<boolean>(() => {
    if (initialLoading !== undefined) return initialLoading;
    if (initialNotFound) return false;
    if (initialContact && initialContact.id === contactId) return false;
    if (!initialContact && !crmService) return false;
    return true;
  });
  const [error, setError] = useState<string | null>(() => initialError ?? null);
  const [isNotFound, setIsNotFound] = useState<boolean>(() => {
    if (initialNotFound !== undefined) return initialNotFound;
    if (!initialContact && !crmService) return true;
    return false;
  });
  const [isEditing, setIsEditing] = useState<boolean>(() => initialEditing ?? false);
  const [isUnsavedModalOpen, setIsUnsavedModalOpen] = useState<boolean>(false);
  const [pendingNavigationAction, setPendingNavigationAction] = useState<(() => void) | null>(null);

  // Soft delete state
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Handlers for unlinking and linking company
  const handleConfirmUnlinkCompany = useCallback(async () => {
    setIsUnlinkingCompany(true);
    try {
      if (companiesApi) {
        await companiesApi.unlinkContact(contactId);
      }
      setContact((prev) => (prev ? { ...prev, company_id: null, company: null } : null));
      setLinkedCompanyName('');
      notifications?.notify.success(t('contacts.company.unlinkSuccess'));
      setIsUnlinkCompanyDialogOpen(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      notifications?.notify.error(msg);
    } finally {
      setIsUnlinkingCompany(false);
    }
  }, [companiesApi, contactId, notifications, t]);

  const handleOpenSelectCompanyModal = useCallback(async () => {
    setIsSelectCompanyModalOpen(true);
    setIsLoadingAvailableCompanies(true);
    setSelectedCompanyIdToLink(null);
    setCompanySearchQuery('');
    try {
      const page = await companiesApi.listCompanies({ limit: 50 });
      setAvailableCompanies(page.items);
    } catch {
      setAvailableCompanies([]);
    } finally {
      setIsLoadingAvailableCompanies(false);
    }
  }, [companiesApi]);

  const handleConfirmSelectCompany = useCallback(async () => {
    if (!selectedCompanyIdToLink) return;
    setIsLinkingCompany(true);
    try {
      const selectedComp = availableCompanies.find((c) => c.id === selectedCompanyIdToLink);
      await companiesApi.linkContact(selectedCompanyIdToLink, contactId);
      const newName = selectedComp?.name ?? selectedCompanyIdToLink;
      setContact((prev) =>
        prev
          ? {
              ...prev,
              company_id: selectedCompanyIdToLink,
              company: newName,
            }
          : null,
      );
      setLinkedCompanyName(newName);
      notifications?.notify.success(t('contacts.company.linkSuccess'));
      setIsSelectCompanyModalOpen(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      notifications?.notify.error(msg);
    } finally {
      setIsLinkingCompany(false);
    }
  }, [availableCompanies, companiesApi, contactId, notifications, selectedCompanyIdToLink, t]);

  const filteredAvailableCompanies = useMemo(() => {
    const q = companySearchQuery.trim().toLowerCase();
    return availableCompanies.filter((comp) => {
      if (comp.id === contact?.company_id) return false;
      if (!q) return true;
      return (
        comp.name.toLowerCase().includes(q) ||
        (comp.tax_number && comp.tax_number.toLowerCase().includes(q))
      );
    });
  }, [availableCompanies, companySearchQuery, contact?.company_id]);

  const form = useForm<ContactFormValues>({
    initialValues: {
      name: contact?.name ?? '',
      email: contact?.email ?? '',
      phone: contact?.phone ?? '',
      company: contact?.company ?? '',
    },
    rules: {
      name: [validators.required('crm:contacts.validation.nameRequired')],
      email: [
        validators.required('crm:contacts.validation.emailRequired'),
        validators.email('crm:contacts.validation.emailInvalid'),
      ],
    },
    onSubmit: async (values) => {
      try {
        const trimmedPhone = values.phone.trim();
        const trimmedCompany = values.company.trim();

        const updatedContact: ContactDetails = {
          ...(contact ?? {
            id: contactId,
            created_at: new Date().toISOString(),
          }),
          name: values.name.trim(),
          email: values.email.trim(),
          updated_at: new Date().toISOString(),
        };

        if (trimmedPhone) {
          updatedContact.phone = trimmedPhone;
        } else {
          delete updatedContact.phone;
        }

        if (trimmedCompany) {
          updatedContact.company = trimmedCompany;
        } else {
          delete updatedContact.company;
        }

        if (onSave) {
          await onSave(updatedContact as unknown as ContactDto);
        } else if (
          crmService &&
          typeof (crmService as unknown as Record<string, unknown>)['updateContact'] === 'function'
        ) {
          await (
            crmService as unknown as {
              updateContact: (id: string, data: unknown) => Promise<unknown>;
            }
          ).updateContact(contactId, updatedContact);
        }

        setContact(updatedContact);
        form.reset({
          name: updatedContact.name,
          email: updatedContact.email,
          phone: updatedContact.phone ?? '',
          company: updatedContact.company ?? '',
        });
        setIsEditing(false);
      } catch (err: unknown) {
        const code =
          (err as { code?: string })?.code ??
          (err as { status?: number })?.status?.toString() ??
          'SAVE_FAILED';
        notifications?.notify.error(code);
        throw err;
      }
    },
  });

  // Sync initial form values when contact is loaded
  useEffect(() => {
    if (contact && !isEditing) {
      form.reset({
        name: contact.name,
        email: contact.email,
        phone: contact.phone ?? '',
        company: contact.company ?? '',
      });
    }
  }, [contact, isEditing, form]);

  const loadContact = useCallback(async () => {
    if (initialContact && initialContact.id === contactId) {
      setContact(initialContact as ContactDetails);
      setIsLoading(false);
      setIsNotFound(false);
      setError(null);
      return;
    }

    if (!crmService) {
      setIsNotFound(true);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setIsNotFound(false);
    setError(null);

    try {
      let found: ContactDto | ApiContactDto | null = null;
      const serviceRecord = crmService as unknown as Record<string, unknown>;

      if (typeof serviceRecord['getContact'] === 'function') {
        found = await (serviceRecord['getContact'] as (id: string) => Promise<ApiContactDto | null>)(
          contactId,
        );
      } else if (typeof serviceRecord['get'] === 'function') {
        try {
          const res = await (serviceRecord['get'] as (id: string) => Promise<unknown>)(contactId);
          if (res && typeof res === 'object' && 'email' in res) {
            found = res as ContactDto;
          }
        } catch {
          // 'get' may be scoped to deals; ignore failure
        }
      }

      if (!found && typeof crmService.listContacts === 'function') {
        const page = await crmService.listContacts();
        found = (page.items.find((item) => item.id === contactId) as ContactDto | undefined) || null;
      }

      if (!found) {
        setIsNotFound(true);
      } else {
        setContact(found as ContactDetails);
      }
    } catch (err: unknown) {
      const errRecord = err as Record<string, unknown> | null;
      const errStatus = errRecord?.['status'];
      const errMsg = err instanceof Error ? err.message : String(err);
      const isForbiddenOrNotFound =
        errStatus === 404 ||
        errStatus === 403 ||
        errMsg.includes('404') ||
        errMsg.includes('403') ||
        /not found/i.test(errMsg) ||
        /forbidden/i.test(errMsg) ||
        /access denied/i.test(errMsg);

      if (isForbiddenOrNotFound) {
        setIsNotFound(true);
      } else {
        setError(errMsg || t('contacts.card.errorDescription'));
      }
    } finally {
      setIsLoading(false);
    }
  }, [crmService, contactId, initialContact, t]);

  useEffect(() => {
    void loadContact();
  }, [loadContact]);

  const handleBackSafe = useCallback(() => {
    if (isEditing && form.isDirty) {
      setPendingNavigationAction(() => () => {
        if (onBack) {
          onBack();
        } else if (typeof window !== 'undefined') {
          window.location.hash = '#/crm';
        }
      });
      setIsUnsavedModalOpen(true);
      return;
    }

    if (onBack) {
      onBack();
    } else if (typeof window !== 'undefined') {
      window.location.hash = '#/crm';
    }
  }, [isEditing, form.isDirty, onBack]);

  const loadInitialHistory = useCallback(async () => {
    setIsHistoryLoading(true);
    setHistoryError(null);
    try {
      const page = await contactsApi.getContactHistory(contactId, { limit: 20 });
      setHistoryEntries([...page.items]);
      setHistoryNextCursor(page.nextCursor ?? null);
      setHistoryHasMore(page.hasMore);
      setHasLoadedHistory(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setHistoryError(msg || t('contacts.card.errorDescription'));
    } finally {
      setIsHistoryLoading(false);
    }
  }, [contactsApi, contactId, t]);

  const loadMoreHistory = useCallback(async () => {
    if (!historyHasMore || isHistoryLoadingMore || !historyNextCursor) return;
    setIsHistoryLoadingMore(true);
    try {
      const page = await contactsApi.getContactHistory(contactId, {
        cursor: historyNextCursor,
        limit: 20,
      });
      setHistoryEntries((prev) => [...prev, ...page.items]);
      setHistoryNextCursor(page.nextCursor ?? null);
      setHistoryHasMore(page.hasMore);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setHistoryError(msg || t('contacts.card.errorDescription'));
    } finally {
      setIsHistoryLoadingMore(false);
    }
  }, [contactsApi, contactId, historyHasMore, isHistoryLoadingMore, historyNextCursor, t]);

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
    form.reset({
      name: contact?.name ?? '',
      email: contact?.email ?? '',
      phone: contact?.phone ?? '',
      company: contact?.company ?? '',
    });
    setActiveTab('details');
    setIsEditing(true);
  }, [contact, form]);

  const handleCancelEdit = useCallback(() => {
    if (form.isDirty) {
      setPendingNavigationAction(() => () => {
        form.reset({
          name: contact?.name ?? '',
          email: contact?.email ?? '',
          phone: contact?.phone ?? '',
          company: contact?.company ?? '',
        });
        setIsEditing(false);
      });
      setIsUnsavedModalOpen(true);
      return;
    }

    form.reset({
      name: contact?.name ?? '',
      email: contact?.email ?? '',
      phone: contact?.phone ?? '',
      company: contact?.company ?? '',
    });
    setIsEditing(false);
  }, [contact, form]);

  const handleConfirmDiscard = useCallback(() => {
    setIsUnsavedModalOpen(false);
    const action = pendingNavigationAction;
    setPendingNavigationAction(null);
    if (action) {
      action();
    }
  }, [pendingNavigationAction]);

  const handleCloseUnsavedModal = useCallback(() => {
    setIsUnsavedModalOpen(false);
    setPendingNavigationAction(null);
  }, []);

  const handleConfirmDelete = useCallback(async () => {
    setIsDeleting(true);
    try {
      if (
        typeof (crmService as unknown as Record<string, unknown>)?.['deleteContact'] === 'function'
      ) {
        await (
          crmService as unknown as { deleteContact: (id: string) => Promise<void> }
        ).deleteContact(contactId);
      }
      setIsDeleteDialogOpen(false);
      notifications?.notify.success(t('contacts.deleteSuccess'));
      if (onDeleted) {
        onDeleted(contactId);
      } else if (onBack) {
        onBack();
      } else if (typeof window !== 'undefined') {
        window.location.hash = '#/crm';
      }
    } catch (err: unknown) {
      const code =
        (err as { code?: string })?.code ??
        (err as { status?: number })?.status?.toString() ??
        'DELETE_FAILED';
      notifications?.notify.error(code);
    } finally {
      setIsDeleting(false);
    }
  }, [crmService, contactId, notifications, onDeleted, onBack, t]);

  // Intercept window unload when form is dirty
  useEffect(() => {
    if (!isEditing || !form.isDirty) return undefined;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
      return '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isEditing, form.isDirty]);

  // Loading state
  if (isLoading) {
    return (
      <div
        className={`krona-contact-card ${className}`.trim()}
        data-testid="contact-card"
        style={{
          padding: '24px',
          maxWidth: '1200px',
          margin: '0 auto',
          width: '100%',
          boxSizing: 'border-box',
        }}
      >
        <div
          data-testid="contact-card-stub"
          style={{ display: 'none' }}
          aria-hidden="true"
        >
          <span data-testid="contact-stub-id">ID: {contactId}</span>
        </div>

        <div style={{ marginBottom: '16px' }}>
          <Button
            variant="secondary"
            size="sm"
            data-testid="contact-back-to-list-btn"
            disabled
          >
            {t('contacts.card.backToList')}
          </Button>
        </div>
        <Card>
          <div style={{ padding: '48px 20px' }} data-testid="contact-card-loading">
            <LoadingState
              message={t('contacts.card.loading')}
              size="lg"
            />
          </div>
        </Card>
      </div>
    );
  }

  // Not found or Forbidden state
  if (isNotFound) {
    return (
      <div
        className={`krona-contact-card ${className}`.trim()}
        data-testid="contact-card"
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
            onClick={handleBackSafe}
          >
            {t('contacts.card.backToList')}
          </Button>
        </div>
        <Card>
          <div style={{ padding: '32px 20px' }} data-testid="contact-not-found-state">
            <EmptyState
              title={t('contacts.card.notFoundTitle')}
              description={t('contacts.card.notFoundDescription')}
              action={
                <Button
                  variant="secondary"
                  data-testid="contact-not-found-back-btn"
                  onClick={handleBackSafe}
                >
                  {t('contacts.card.backToList')}
                </Button>
              }
            />
          </div>
        </Card>
      </div>
    );
  }

  // Error state with retry
  if (error) {
    return (
      <div
        className={`krona-contact-card ${className}`.trim()}
        data-testid="contact-card"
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
            onClick={handleBackSafe}
          >
            {t('contacts.card.backToList')}
          </Button>
        </div>
        <Card>
          <div style={{ padding: '32px 20px' }} data-testid="contact-error-state">
            <ErrorState
              title={t('contacts.card.errorTitle')}
              message={error}
              onRetry={loadContact}
              retryLabel={t('contacts.retry')}
            />
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div
      className={`krona-contact-card ${className}`.trim()}
      data-testid="contact-card"
      style={{
        padding: '24px',
        maxWidth: '1200px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      <div
        data-testid="contact-card-stub"
        style={{ display: 'none' }}
        aria-hidden="true"
      >
        <span data-testid="contact-stub-id">ID: {contactId}</span>
      </div>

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
          data-testid="contact-back-to-list-btn"
          onClick={handleBackSafe}
        >
          {t('contacts.card.backToList')}
        </Button>

        {!isEditing && (
          <div style={{ display: 'flex', gap: '8px' }}>
            <Button
              variant="primary"
              size="sm"
              data-testid="contact-edit-btn"
              onClick={handleStartEdit}
            >
              {t('contacts.card.edit')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              data-testid="contact-delete-btn"
              onClick={() => setIsDeleteDialogOpen(true)}
            >
              {t('contacts.delete')}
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
              data-testid="contact-card-title"
              style={{
                margin: 0,
                fontSize: '18px',
                fontWeight: 600,
                color: 'var(--krona-text-primary, #252824)',
              }}
            >
              {t('contacts.card.title')}
            </h2>
            <span
              data-testid="contact-header-id"
              style={{
                fontSize: '13px',
                fontFamily: 'monospace',
                color: 'var(--krona-text-muted, #8A8D86)',
              }}
            >
              ID: {contactId}
            </span>
          </div>
        }
      >
        <div style={{ padding: '24px 20px' }}>
          <Tabs
            activeTab={activeTab}
            onChange={handleTabChange}
            ariaLabel={t('contacts.card.title')}
            tabs={[
              {
                id: 'details',
                label: t('tabs.details'),
                content: (
                  <div style={{ marginTop: '16px' }}>
                    {isEditing ? (
            <div data-testid="contact-edit-mode">
              <Form form={form}>
                {form.serverError && (
                  <div style={{ marginBottom: '16px' }}>
                    <FormError data-testid="contact-form-server-error" />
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
                    label={t('contacts.fields.name')}
                    required
                  >
                    <Input
                      data-testid="contact-input-name"
                      placeholder={t('contacts.fields.name')}
                    />
                  </FormField>

                  <FormField
                    name="email"
                    label={t('contacts.fields.email')}
                    required
                  >
                    <Input
                      type="email"
                      data-testid="contact-input-email"
                      placeholder={t('contacts.fields.email')}
                    />
                  </FormField>

                  <FormField
                    name="phone"
                    label={t('contacts.fields.phone')}
                  >
                    <Input
                      data-testid="contact-input-phone"
                      placeholder={t('contacts.fields.phone')}
                    />
                  </FormField>

                  <FormField
                    name="company"
                    label={t('contacts.fields.company')}
                  >
                    <Input
                      data-testid="contact-input-company"
                      placeholder={t('contacts.fields.company')}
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
                    data-testid="contact-save-btn"
                  >
                    {form.isSubmitting
                      ? t('contacts.card.saving')
                      : t('contacts.card.save')}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={form.isSubmitting}
                    data-testid="contact-cancel-btn"
                    onClick={handleCancelEdit}
                  >
                    {t('contacts.card.cancel')}
                  </Button>
                </div>
              </Form>
            </div>
          ) : (
            <div
              data-testid="contact-view-mode"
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
                    {t('contacts.fields.name')}
                  </label>
                  <span
                    data-testid="contact-field-name"
                    style={{
                      fontSize: '15px',
                      color: 'var(--krona-text-primary, #252824)',
                      fontWeight: 500,
                    }}
                  >
                    {contact?.name || '\u2014'}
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
                    {t('contacts.fields.email')}
                  </label>
                  <span
                    data-testid="contact-field-email"
                    style={{
                      fontSize: '15px',
                      color: 'var(--krona-text-primary, #252824)',
                    }}
                  >
                    {contact?.email || '\u2014'}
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
                    {t('contacts.fields.phone')}
                  </label>
                  <span
                    data-testid="contact-field-phone"
                    style={{
                      fontSize: '15px',
                      color: 'var(--krona-text-primary, #252824)',
                    }}
                  >
                    {contact?.phone || '\u2014'}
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
                    {t('contacts.fields.company')}
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span
                      data-testid="contact-field-company"
                      style={{
                        fontSize: '15px',
                        color: 'var(--krona-text-primary, #252824)',
                      }}
                    >
                      {contact?.company_id ? (
                        <a
                          href={`#/crm/companies/${encodeURIComponent(contact.company_id)}`}
                          data-testid="contact-company-link"
                          style={{
                            color: 'var(--krona-primary-600, #2C5E3B)',
                            textDecoration: 'underline',
                            fontWeight: 500,
                          }}
                        >
                          {contact.company || linkedCompanyName || contact.company_id}
                        </a>
                      ) : (
                        contact?.company || '\u2014'
                      )}
                    </span>

                    {contact?.company_id || contact?.company ? (
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <Button
                          variant="secondary"
                          size="sm"
                          data-testid="contact-change-company-btn"
                          onClick={handleOpenSelectCompanyModal}
                        >
                          {t('contacts.company.change')}
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          data-testid="contact-unlink-company-btn"
                          onClick={() => setIsUnlinkCompanyDialogOpen(true)}
                        >
                          {t('contacts.company.unlink')}
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        data-testid="contact-link-company-btn"
                        onClick={handleOpenSelectCompanyModal}
                      >
                        {t('contacts.company.link')}
                      </Button>
                    )}
                  </div>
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
                  {t('contacts.card.customFields')}
                </h3>
                {contact?.custom_fields && Object.keys(contact.custom_fields).length > 0 ? (
                  <dl
                    data-testid="contact-custom-fields"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                      gap: '12px',
                      margin: 0,
                    }}
                  >
                    {Object.entries(contact.custom_fields).map(([key, val]) => (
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
                    data-testid="contact-custom-fields-empty"
                    style={{
                      fontSize: '14px',
                      color: 'var(--krona-text-secondary, #575A53)',
                    }}
                  >
                    {t('contacts.card.noCustomFields')}
                  </span>
                )}
              </div>

              {/* Audit info section */}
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
                  {t('contacts.card.auditInfo')}
                </h3>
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
                      {t('contacts.fields.createdAt')}
                    </label>
                    <span
                      data-testid="contact-field-created-at"
                      style={{
                        fontSize: '14px',
                        color: 'var(--krona-text-secondary, #575A53)',
                      }}
                    >
                      {contact?.created_at ? formatSafeDate(contact.created_at) : '\u2014'}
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
                      {t('contacts.fields.updatedAt')}
                    </label>
                    <span
                      data-testid="contact-field-updated-at"
                      style={{
                        fontSize: '14px',
                        color: 'var(--krona-text-secondary, #575A53)',
                      }}
                    >
                      {contact?.updated_at ? formatSafeDate(contact.updated_at) : '\u2014'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
                  </div>
                ),
              },
              {
                id: 'history',
                label: t('tabs.history'),
                content: (
                  <div style={{ marginTop: '16px' }} data-testid="contact-history-section">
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

      {/* Unsaved changes confirmation dialog */}
      <Modal
        open={isUnsavedModalOpen}
        onClose={handleCloseUnsavedModal}
        title={t('contacts.card.unsavedWarningTitle')}
        data-testid="contact-unsaved-modal"
        footer={
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
            <Button
              variant="secondary"
              size="sm"
              data-testid="contact-unsaved-stay-btn"
              onClick={handleCloseUnsavedModal}
            >
              {t('contacts.card.unsavedStay')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              data-testid="contact-unsaved-confirm-btn"
              onClick={handleConfirmDiscard}
            >
              {t('contacts.card.unsavedConfirm')}
            </Button>
          </div>
        }
      >
        <p
          data-testid="contact-unsaved-warning-message"
          style={{ margin: 0, fontSize: '14px', color: 'var(--krona-text-primary, #252824)' }}
        >
          {t('contacts.card.unsavedWarningMessage')}
        </p>
      </Modal>

      {/* Soft delete confirmation dialog */}
      <ConfirmDialog
        open={isDeleteDialogOpen}
        onConfirm={handleConfirmDelete}
        onCancel={() => setIsDeleteDialogOpen(false)}
        title={t('contacts.deleteTitle')}
        message={t('contacts.deleteMessage')}
        confirmLabel={t('contacts.deleteConfirm')}
        cancelLabel={t('contacts.deleteCancel')}
        destructive={true}
        loading={isDeleting}
        data-testid="contact-card-delete-dialog"
      />

      {/* Unlink company confirmation dialog */}
      <ConfirmDialog
        open={isUnlinkCompanyDialogOpen}
        title={t('contacts.company.unlinkConfirmTitle')}
        message={t('contacts.company.unlinkConfirmMessage')}
        confirmLabel={t('contacts.company.unlink')}
        cancelLabel={t('contacts.card.cancel')}
        destructive
        loading={isUnlinkingCompany}
        onConfirm={handleConfirmUnlinkCompany}
        onCancel={() => setIsUnlinkCompanyDialogOpen(false)}
      />

      {/* Select / link company modal */}
      <Modal
        open={isSelectCompanyModalOpen}
        onClose={() => setIsSelectCompanyModalOpen(false)}
        title={
          <span data-testid="contact-select-company-modal-title">
            {t('contacts.company.modalTitle')}
          </span>
        }
        footer={
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
            <Button
              variant="secondary"
              data-testid="contact-select-company-cancel-btn"
              onClick={() => setIsSelectCompanyModalOpen(false)}
            >
              {t('contacts.company.cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={!selectedCompanyIdToLink || isLinkingCompany}
              loading={isLinkingCompany}
              data-testid="contact-select-company-submit-btn"
              onClick={handleConfirmSelectCompany}
            >
              {t('contacts.company.confirmLink')}
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <Input
              id="contact-company-search-input"
              data-testid="contact-company-search-input"
              placeholder={t('contacts.company.searchPlaceholder')}
              value={companySearchQuery}
              onChange={(e) => setCompanySearchQuery(e.target.value)}
            />
          </div>

          <div
            data-testid="contact-companies-candidate-list"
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
            {isLoadingAvailableCompanies ? (
              <div style={{ padding: '24px 0' }}>
                <LoadingState message={t('companies.loading')} size="sm" />
              </div>
            ) : filteredAvailableCompanies.length === 0 ? (
              <div style={{ padding: '16px', textAlign: 'center', color: 'var(--krona-text-muted, #8A8D86)' }}>
                {t('companies.emptyDescription')}
              </div>
            ) : (
              filteredAvailableCompanies.map((comp: CompanyDto) => {
                const isSelected = selectedCompanyIdToLink === comp.id;
                return (
                  <button
                    key={comp.id}
                    type="button"
                    data-testid={`company-candidate-row-${comp.id}`}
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
                    onClick={() => setSelectedCompanyIdToLink(comp.id)}
                  >
                    <div>
                      <div style={{ fontWeight: 500, fontSize: '14px', color: 'var(--krona-text-primary, #252824)' }}>
                        {comp.name}
                      </div>
                      {comp.tax_number && (
                        <div style={{ fontSize: '12px', color: 'var(--krona-text-muted, #8A8D86)' }}>
                          {comp.tax_number}
                        </div>
                      )}
                    </div>
                    {isSelected && (
                      <span style={{ fontSize: '12px', color: 'var(--krona-primary-700, #224C30)', fontWeight: 600 }}>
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
