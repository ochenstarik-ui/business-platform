import React, { useCallback, useEffect, useState } from 'react';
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
  Input,
  LoadingState,
  Modal,
  useForm,
  useNotifications,
  validators,
} from '@krona/ui';
import type { ContactDto, CRMService } from '@krona/contracts';
import { formatDate } from '@krona/config/i18n';
import type { ContactsApiClient, ContactDto as ApiContactDto } from './contacts-api-client.js';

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
  initialContact?: AnyContact | undefined;
  initialLoading?: boolean | undefined;
  initialError?: string | null | undefined;
  initialNotFound?: boolean | undefined;
  initialEditing?: boolean | undefined;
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
  onBack,
  onSave,
  onDeleted,
  className = '',
}: ContactCardProps): React.JSX.Element {
  const { t } = useTranslation('crm');
  const notifications = useSafeNotifications();

  const [contact, setContact] = useState<ContactDetails | null>(() => {
    if (initialContact && initialContact.id === contactId) {
      return initialContact as ContactDetails;
    }
    return null;
  });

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

  const handleStartEdit = useCallback(() => {
    form.reset({
      name: contact?.name ?? '',
      email: contact?.email ?? '',
      phone: contact?.phone ?? '',
      company: contact?.company ?? '',
    });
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
                  <span
                    data-testid="contact-field-company"
                    style={{
                      fontSize: '15px',
                      color: 'var(--krona-text-primary, #252824)',
                    }}
                  >
                    {contact?.company || '\u2014'}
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
    </div>
  );
}
