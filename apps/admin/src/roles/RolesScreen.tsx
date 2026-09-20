import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  createColumnHelper,
  DataTable,
  Input,
  useNotifications,
  type ColumnDef,
} from '@krona/ui';
import type { Cursor } from '@krona/contracts';
import { useAuthSafe } from '../auth/index.js';
import { ApiError } from '../crm/contacts-api-client.js';
import {
  describeHumanError,
  extractSkippedInfo,
  formatSkippedNotice,
  type SkippedRowInfo,
} from '../errors/index.js';
import {
  checksFromPermissions,
  PERMISSION_SECTIONS,
  permissionsFromChecks,
  toggleCheck,
  type PermissionSectionId,
  type RoleChecks,
  type SectionKind,
} from './permission-sections.js';
import { isOwnerRole, RolesApiClient, type RoleDto } from './roles-api-client.js';

function useSafeNotifications() {
  try {
    return useNotifications();
  } catch {
    return null;
  }
}

interface ListState<T> {
  items: readonly T[];
  nextCursor: Cursor | null;
  hasMore: boolean;
  isLoading: boolean;
  isFetchingNextPage: boolean;
  error: string | null;
  skippedCount: number;
  skippedReasons: readonly SkippedRowInfo[];
}

function emptyListState<T>(): ListState<T> {
  return {
    items: [],
    nextCursor: null,
    hasMore: false,
    isLoading: true,
    isFetchingNextPage: false,
    error: null,
    skippedCount: 0,
    skippedReasons: [],
  };
}

interface Draft {
  roleId: string;
  name: string;
  checks: RoleChecks;
}

export interface RolesScreenProps {
  rolesService?: RolesApiClient | undefined;
  className?: string | undefined;
}

export function RolesScreen({ rolesService, className = '' }: RolesScreenProps): React.JSX.Element {
  const { t } = useTranslation('roles');
  const notifications = useSafeNotifications();
  const auth = useAuthSafe();
  const accessToken = auth?.tokens?.accessToken;

  const defaultService = useMemo<RolesApiClient>(
    () =>
      new RolesApiClient({
        getAccessToken: () => accessToken,
      }),
    [accessToken],
  );

  const service = rolesService ?? defaultService;

  const [roles, setRoles] = useState<ListState<RoleDto>>(emptyListState);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const [createName, setCreateName] = useState<string>('');
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [roleToRemove, setRoleToRemove] = useState<RoleDto | null>(null);
  const [isRemoving, setIsRemoving] = useState<boolean>(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  // The text shown for a refusal is the reason the api returned, never a blanket "failed".
  const describeError = useCallback(
    (err: unknown): string => {
      if (err instanceof ApiError) {
        const details =
          err.details && typeof err.details === 'object' ? (err.details as Record<string, unknown>) : {};
        const known = t(`errors.${err.code}`, { ...details, defaultValue: '' });
        if (known) return known;
      }
      return describeHumanError(err);
    },
    [t],
  );

  const loadRoles = useCallback(async () => {
    setRoles((prev) => ({ ...prev, isLoading: true, error: null }));
    try {
      const page = await service.listRoles();
      const { skippedCount, skippedReasons } = extractSkippedInfo(page);

      setRoles({
        items: page.items,
        nextCursor: page.nextCursor ? (page.nextCursor as Cursor) : null,
        hasMore: Boolean(page.hasMore),
        isLoading: false,
        isFetchingNextPage: false,
        error: null,
        skippedCount,
        skippedReasons,
      });
    } catch (err) {
      setRoles((prev) => ({
        ...prev,
        items: [],
        isLoading: false,
        error: describeError(err),
        skippedCount: 0,
        skippedReasons: [],
      }));
    }
  }, [service, describeError]);

  useEffect(() => {
    void loadRoles();
  }, [loadRoles]);

  const handleLoadMore = useCallback(
    async (cursor: Cursor) => {
      if (roles.isFetchingNextPage) return;
      setRoles((prev) => ({ ...prev, isFetchingNextPage: true }));
      try {
        const page = await service.listRoles({ cursor });
        const { skippedCount: pageSkippedCount, skippedReasons: pageSkippedReasons } =
          extractSkippedInfo(page);

        setRoles((prev) => ({
          ...prev,
          items: [...prev.items, ...page.items],
          nextCursor: page.nextCursor ? (page.nextCursor as Cursor) : null,
          hasMore: Boolean(page.hasMore),
          isFetchingNextPage: false,
          skippedCount: prev.skippedCount + pageSkippedCount,
          skippedReasons: [...prev.skippedReasons, ...pageSkippedReasons],
        }));
      } catch (err) {
        setRoles((prev) => ({ ...prev, isFetchingNextPage: false }));
        notifications?.notify.error(describeError(err));
      }
    },
    [roles.isFetchingNextPage, service, notifications, describeError],
  );

  const openEditor = useCallback((role: RoleDto) => {
    setDraft({ roleId: role.id, name: role.name, checks: checksFromPermissions(role.permissions) });
    setDraftError(null);
  }, []);

  const closeEditor = useCallback(() => {
    setDraft(null);
    setDraftError(null);
  }, []);

  const handleCreateSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const name = createName.trim();
      if (!name || isCreating) return;
      setIsCreating(true);
      setCreateError(null);
      try {
        const created = await service.createRole({ name, permissions: [] });
        setRoles((prev) => ({ ...prev, items: [...prev.items, created] }));
        setCreateName('');
        notifications?.notify.success(t('create.success'));
        openEditor(created);
      } catch (err) {
        const text = describeError(err);
        setCreateError(text);
        notifications?.notify.error(text);
      } finally {
        setIsCreating(false);
      }
    },
    [createName, isCreating, service, notifications, t, describeError, openEditor],
  );

  const handleToggle = useCallback((sectionId: PermissionSectionId, kind: SectionKind, value: boolean) => {
    setDraft((prev) => (prev ? { ...prev, checks: toggleCheck(prev.checks, sectionId, kind, value) } : prev));
  }, []);

  const handleSave = useCallback(async () => {
    if (!draft || isSaving) return;
    const current = roles.items.find((r) => r.id === draft.roleId);
    if (!current) return;
    const name = draft.name.trim();
    const permissions = permissionsFromChecks(draft.checks);
    const write: { name?: string; permissions?: string[] } = {};
    if (name !== current.name) write.name = name;
    const samePermissions =
      permissions.length === current.permissions.length &&
      permissions.every((p) => current.permissions.includes(p));
    if (!samePermissions) write.permissions = permissions;
    if (write.name === undefined && write.permissions === undefined) {
      closeEditor();
      return;
    }
    setIsSaving(true);
    setDraftError(null);
    try {
      const updated = await service.updateRole(draft.roleId, write);
      setRoles((prev) => ({
        ...prev,
        items: prev.items.map((r) => (r.id === draft.roleId ? { ...r, ...updated, id: r.id } : r)),
      }));
      notifications?.notify.success(t('editor.saved'));
      closeEditor();
    } catch (err) {
      const text = describeError(err);
      setDraftError(text);
      notifications?.notify.error(text);
    } finally {
      setIsSaving(false);
    }
  }, [draft, isSaving, roles.items, service, notifications, t, describeError, closeEditor]);

  const handleConfirmRemove = useCallback(async () => {
    if (!roleToRemove) return;
    setIsRemoving(true);
    try {
      await service.deleteRole(roleToRemove.id);
      setRoles((prev) => ({ ...prev, items: prev.items.filter((r) => r.id !== roleToRemove.id) }));
      if (draft?.roleId === roleToRemove.id) closeEditor();
      notifications?.notify.success(t('remove.success'));
      setRoleToRemove(null);
    } catch (err) {
      const text = describeError(err);
      notifications?.notify.error(text);
      setRemoveError(text);
      setRoleToRemove(null);
    } finally {
      setIsRemoving(false);
    }
  }, [roleToRemove, service, notifications, t, describeError, draft, closeEditor]);

  const helper = useMemo(() => createColumnHelper<RoleDto>(), []);

  const columns: readonly ColumnDef<RoleDto>[] = useMemo(
    () => [
      helper.accessor('name', {
        id: 'name',
        headerKey: 'roles:list.columns.name',
        sortable: false,
        cell: (info) => (
          <span
            data-testid={`role-name-${info.row.id}`}
            style={{ fontWeight: 600, color: 'var(--krona-text-primary, #252824)' }}
          >
            {String(info.value ?? '')}
            {isOwnerRole(info.row) && (
              <span
                style={{
                  marginLeft: '8px',
                  fontSize: '12px',
                  fontWeight: 400,
                  color: 'var(--krona-text-muted, #8A8D86)',
                }}
              >
                {t('list.ownerBadge')}
              </span>
            )}
          </span>
        ),
      }),
      helper.accessor('members_count', {
        id: 'members_count',
        headerKey: 'roles:list.columns.members',
        sortable: false,
        cell: (info) => <span data-testid={`role-members-${info.row.id}`}>{String(info.row.members_count)}</span>,
      }),
      helper.display({
        id: 'actions',
        headerKey: 'roles:list.columns.actions',
        align: 'right',
        cell: (info) => (
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <Button
              variant="secondary"
              size="sm"
              data-testid={`edit-role-btn-${info.row.id}`}
              onClick={(e) => {
                e.stopPropagation();
                openEditor(info.row);
              }}
            >
              {t('list.edit')}
            </Button>
            {!isOwnerRole(info.row) && (
              <Button
                variant="danger"
                size="sm"
                data-testid={`remove-role-btn-${info.row.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setRemoveError(null);
                  setRoleToRemove(info.row);
                }}
              >
                {t('list.remove')}
              </Button>
            )}
          </div>
        ),
      }),
    ],
    [helper, openEditor, t],
  );

  const renderErrorBanner = (testId: string, message: string, onRetry: () => void) => (
    <div
      data-testid={testId}
      role="alert"
      style={{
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
          {t('errorTitle')}
        </strong>
        <span style={{ fontSize: '13px' }}>{message}</span>
      </div>
      <Button variant="secondary" size="sm" onClick={onRetry}>
        {t('retry')}
      </Button>
    </div>
  );

  const sectionTitleStyle: React.CSSProperties = {
    margin: '0 0 12px',
    fontSize: '16px',
    fontWeight: 600,
    color: 'var(--krona-text-primary, #252824)',
  };

  const inlineErrorStyle: React.CSSProperties = {
    marginTop: '8px',
    fontSize: '13px',
    color: 'var(--krona-text-error, #9B1C1C)',
  };

  const draftRole = draft ? roles.items.find((r) => r.id === draft.roleId) : undefined;
  const draftIsOwner = draftRole !== undefined && isOwnerRole(draftRole);

  return (
    <div
      className={`krona-roles-screen ${className}`.trim()}
      data-testid="roles-screen-container"
      style={{
        padding: '24px',
        maxWidth: '1200px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
        <h2
          data-testid="roles-title"
          style={{
            margin: 0,
            fontSize: '20px',
            fontWeight: 600,
            color: 'var(--krona-text-primary, #252824)',
          }}
        >
          {t('title')}
        </h2>
        {roles.isLoading && (
          <span
            data-testid="roles-loading-badge"
            style={{ fontSize: '12px', color: 'var(--krona-text-muted, #8A8D86)' }}
          >
            {t('loading')}
          </span>
        )}
      </div>

      <Card>
        <form
          data-testid="create-role-form"
          onSubmit={(e) => void handleCreateSubmit(e)}
          style={{ padding: '16px 20px' }}
        >
          <h3 style={sectionTitleStyle}>{t('create.title')}</h3>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: '240px' }}>
              <Input
                id="create-role-name-input"
                data-testid="create-role-name-input"
                type="text"
                aria-label={t('create.nameLabel')}
                placeholder={t('create.namePlaceholder')}
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              data-testid="create-role-submit-btn"
              disabled={isCreating || !createName.trim()}
            >
              {t('create.submit')}
            </Button>
          </div>
          {createError && (
            <div data-testid="create-role-error" role="alert" style={inlineErrorStyle}>
              {createError}
            </div>
          )}
        </form>
      </Card>

      <section data-testid="roles-section" style={{ marginTop: '24px' }}>
        <h3 style={sectionTitleStyle}>{t('list.title')}</h3>
        {roles.error ? (
          renderErrorBanner('roles-error-banner', roles.error, () => void loadRoles())
        ) : (
          <Card>
            {roles.skippedCount > 0 && (
              <div
                data-testid="roles-skipped-notice"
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
                    shown: roles.items.length,
                    total: roles.items.length + roles.skippedCount,
                    skippedCount: roles.skippedCount,
                    skippedReasons: roles.skippedReasons,
                  })}
                </span>
              </div>
            )}
            <DataTable<RoleDto>
              columns={columns}
              data={roles.items}
              nextCursor={roles.nextCursor}
              hasMore={roles.hasMore}
              onLoadMore={handleLoadMore}
              isFetchingNextPage={roles.isFetchingNextPage}
              getRowId={(row) => row.id}
              isLoading={roles.isLoading}
              emptyTitle={t('list.empty')}
              emptyDescription={t('list.emptyDescription')}
            />
            {removeError && (
              <div data-testid="remove-role-error" role="alert" style={{ ...inlineErrorStyle, padding: '0 20px 16px' }}>
                {removeError}
              </div>
            )}
          </Card>
        )}
      </section>

      {draft && (
        <section data-testid="role-editor" style={{ marginTop: '24px' }}>
          <h3 style={sectionTitleStyle}>{t('editor.title')}</h3>
          <Card>
            <div style={{ padding: '16px 20px' }}>
              <div style={{ maxWidth: '420px' }}>
                <Input
                  id="role-name-input"
                  data-testid="role-name-input"
                  type="text"
                  aria-label={t('editor.nameLabel')}
                  value={draft.name}
                  disabled={draftIsOwner}
                  onChange={(e) => {
                    const value = e.target.value;
                    setDraft((prev) => (prev ? { ...prev, name: value } : prev));
                  }}
                />
              </div>
              {draftIsOwner && (
                <p
                  data-testid="role-owner-note"
                  style={{ margin: '8px 0 0', fontSize: '13px', color: 'var(--krona-text-muted, #8A8D86)' }}
                >
                  {t('editor.ownerNote')}
                </p>
              )}
              <table
                data-testid="role-permissions-table"
                style={{ width: '100%', marginTop: '16px', borderCollapse: 'collapse' }}
              >
                <thead>
                  <tr style={{ textAlign: 'left', fontSize: '13px', color: 'var(--krona-text-muted, #8A8D86)' }}>
                    <th style={{ padding: '6px 8px' }}>{t('editor.columns.section')}</th>
                    <th style={{ padding: '6px 8px', width: '120px' }}>{t('editor.columns.view')}</th>
                    <th style={{ padding: '6px 8px', width: '120px' }}>{t('editor.columns.edit')}</th>
                  </tr>
                </thead>
                <tbody>
                  {PERMISSION_SECTIONS.map((section) => {
                    const state = draft.checks[section.id];
                    return (
                      <tr
                        key={section.id}
                        data-testid={`role-section-${section.id}`}
                        style={{ borderTop: '1px solid var(--krona-border, #D8D5CB)' }}
                      >
                        <td style={{ padding: '8px', color: 'var(--krona-text-primary, #252824)' }}>
                          {t(`sections.${section.id}`)}
                        </td>
                        <td style={{ padding: '8px' }}>
                          {section.view !== undefined && (
                            <Checkbox
                              data-testid={`role-view-${section.id}`}
                              aria-label={`${t(`sections.${section.id}`)}: ${t('editor.columns.view')}`}
                              checked={state.view}
                              disabled={draftIsOwner}
                              onChange={(e) => handleToggle(section.id, 'view', e.target.checked)}
                            />
                          )}
                        </td>
                        <td style={{ padding: '8px' }}>
                          {section.edit !== undefined && (
                            <Checkbox
                              data-testid={`role-edit-${section.id}`}
                              aria-label={`${t(`sections.${section.id}`)}: ${t('editor.columns.edit')}`}
                              checked={state.edit}
                              disabled={draftIsOwner}
                              onChange={(e) => handleToggle(section.id, 'edit', e.target.checked)}
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {draftError && (
                <div data-testid="role-editor-error" role="alert" style={inlineErrorStyle}>
                  {draftError}
                </div>
              )}
              <div style={{ display: 'flex', gap: '8px', marginTop: '16px' }}>
                <Button
                  variant="primary"
                  data-testid="role-save-btn"
                  disabled={isSaving || draftIsOwner || !draft.name.trim()}
                  onClick={() => void handleSave()}
                >
                  {t('editor.save')}
                </Button>
                <Button variant="secondary" data-testid="role-cancel-btn" onClick={closeEditor}>
                  {t('editor.cancel')}
                </Button>
              </div>
            </div>
          </Card>
        </section>
      )}

      <ConfirmDialog
        open={roleToRemove !== null}
        onConfirm={() => void handleConfirmRemove()}
        onCancel={() => setRoleToRemove(null)}
        title={t('remove.title')}
        message={roleToRemove ? `${t('remove.message')} (${roleToRemove.name})` : ''}
        confirmLabel={t('remove.confirm')}
        cancelLabel={t('remove.cancel')}
        destructive={true}
        loading={isRemoving}
      />
    </div>
  );
}
