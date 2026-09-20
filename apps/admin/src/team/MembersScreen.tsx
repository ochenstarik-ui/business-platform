import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Card,
  ConfirmDialog,
  createColumnHelper,
  DataTable,
  Input,
  Select,
  useNotifications,
  type ColumnDef,
  type SelectOption,
} from '@krona/ui';
import type { Cursor } from '@krona/contracts';
import { formatDate } from '@krona/config/i18n';
import { useAuthSafe } from '../auth/index.js';
import { ApiError } from '../crm/contacts-api-client.js';
import {
  describeHumanError,
  extractSkippedInfo,
  formatSkippedNotice,
  type SkippedRowInfo,
} from '../errors/index.js';
import {
  MEMBER_ROLES,
  MembersApiClient,
  isMemberRole,
  type InviteDto,
  type MemberDto,
  type MemberRole,
} from './members-api-client.js';

function useSafeNotifications() {
  try {
    return useNotifications();
  } catch {
    return null;
  }
}

function isUnavailable(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 503 || err.code.endsWith('_unavailable'));
}

function renderDate(raw: string | null | undefined): string {
  if (!raw) return '-';
  const d = new Date(raw);
  return isNaN(d.getTime()) ? raw : formatDate(d);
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

export interface MembersScreenProps {
  membersService?: MembersApiClient | undefined;
  className?: string | undefined;
}

export function MembersScreen({
  membersService,
  className = '',
}: MembersScreenProps): React.JSX.Element {
  const { t } = useTranslation('team');
  const notifications = useSafeNotifications();
  const auth = useAuthSafe();
  const accessToken = auth?.tokens?.accessToken;

  const defaultService = useMemo<MembersApiClient>(
    () =>
      new MembersApiClient({
        getAccessToken: () => accessToken,
      }),
    [accessToken],
  );

  const service = membersService ?? defaultService;

  const [members, setMembers] = useState<ListState<MemberDto>>(emptyListState);
  const [invites, setInvites] = useState<ListState<InviteDto>>(emptyListState);

  const [memberToRemove, setMemberToRemove] = useState<MemberDto | null>(null);
  const [isRemoving, setIsRemoving] = useState<boolean>(false);

  const [inviteEmail, setInviteEmail] = useState<string>('');
  const [inviteRole, setInviteRole] = useState<MemberRole>('member');
  const [isInviting, setIsInviting] = useState<boolean>(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const describeError = useCallback(
    (err: unknown): string => {
      if (isUnavailable(err)) return t('unavailable');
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

  const loadMembers = useCallback(async () => {
    setMembers((prev) => ({ ...prev, isLoading: true, error: null }));
    try {
      const page = await service.listMembers();
      const { skippedCount, skippedReasons } = extractSkippedInfo(page);

      setMembers({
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
      setMembers((prev) => ({
        ...prev,
        items: [],
        isLoading: false,
        error: describeError(err),
        skippedCount: 0,
        skippedReasons: [],
      }));
    }
  }, [service, describeError]);

  const loadInvites = useCallback(async () => {
    setInvites((prev) => ({ ...prev, isLoading: true, error: null }));
    try {
      const page = await service.listInvites();
      const { skippedCount, skippedReasons } = extractSkippedInfo(page);

      setInvites({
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
      setInvites((prev) => ({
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
    void loadMembers();
    void loadInvites();
  }, [loadMembers, loadInvites]);

  const handleLoadMoreMembers = useCallback(
    async (cursor: Cursor) => {
      if (members.isFetchingNextPage) return;
      setMembers((prev) => ({ ...prev, isFetchingNextPage: true }));
      try {
        const page = await service.listMembers({ cursor });
        const { skippedCount: pageSkipped, skippedReasons: pageReasons } =
          extractSkippedInfo(page);

        setMembers((prev) => ({
          ...prev,
          items: [...prev.items, ...page.items],
          nextCursor: page.nextCursor ? (page.nextCursor as Cursor) : null,
          hasMore: Boolean(page.hasMore),
          isFetchingNextPage: false,
          skippedCount: prev.skippedCount + pageSkipped,
          skippedReasons: [...prev.skippedReasons, ...pageReasons],
        }));
      } catch (err) {
        setMembers((prev) => ({ ...prev, isFetchingNextPage: false }));
        notifications?.notify.error(describeError(err));
      }
    },
    [members.isFetchingNextPage, service, notifications, describeError],
  );

  const handleLoadMoreInvites = useCallback(
    async (cursor: Cursor) => {
      if (invites.isFetchingNextPage) return;
      setInvites((prev) => ({ ...prev, isFetchingNextPage: true }));
      try {
        const page = await service.listInvites({ cursor });
        const { skippedCount: pageSkipped, skippedReasons: pageReasons } =
          extractSkippedInfo(page);

        setInvites((prev) => ({
          ...prev,
          items: [...prev.items, ...page.items],
          nextCursor: page.nextCursor ? (page.nextCursor as Cursor) : null,
          hasMore: Boolean(page.hasMore),
          isFetchingNextPage: false,
          skippedCount: prev.skippedCount + pageSkipped,
          skippedReasons: [...prev.skippedReasons, ...pageReasons],
        }));
      } catch (err) {
        setInvites((prev) => ({ ...prev, isFetchingNextPage: false }));
        notifications?.notify.error(describeError(err));
      }
    },
    [invites.isFetchingNextPage, service, notifications, describeError],
  );

  const handleRoleChange = useCallback(
    async (member: MemberDto, nextRole: string) => {
      if (!isMemberRole(nextRole) || nextRole === member.role) return;
      const previousRole = member.role;
      setMembers((prev) => ({
        ...prev,
        items: prev.items.map((m) => (m.id === member.id ? { ...m, role: nextRole } : m)),
      }));
      try {
        await service.changeMemberRole(member.id, nextRole);
        notifications?.notify.success(t('members.roleChanged'));
      } catch {
        setMembers((prev) => ({
          ...prev,
          items: prev.items.map((m) => (m.id === member.id ? { ...m, role: previousRole } : m)),
        }));
        notifications?.notify.error(t('members.roleError'));
      }
    },
    [service, notifications, t],
  );

  const handleConfirmRemove = useCallback(async () => {
    if (!memberToRemove) return;
    setIsRemoving(true);
    try {
      await service.removeMember(memberToRemove.id);
      setMembers((prev) => ({
        ...prev,
        items: prev.items.filter((m) => m.id !== memberToRemove.id),
      }));
      notifications?.notify.success(t('members.removeSuccess'));
      setMemberToRemove(null);
    } catch {
      notifications?.notify.error(t('members.removeError'));
    } finally {
      setIsRemoving(false);
    }
  }, [memberToRemove, service, notifications, t]);

  const handleRevoke = useCallback(
    async (invite: InviteDto) => {
      try {
        const revoked = await service.revokeInvite(invite.id);
        setInvites((prev) => ({
          ...prev,
          items: prev.items.map((i) => (i.id === invite.id ? { ...i, ...revoked, id: i.id } : i)),
        }));
        notifications?.notify.success(t('invites.revokeSuccess'));
      } catch {
        notifications?.notify.error(t('invites.revokeError'));
      }
    },
    [service, notifications, t],
  );

  const handleInviteSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const email = inviteEmail.trim();
      if (!email || isInviting) return;
      setIsInviting(true);
      setInviteError(null);
      try {
        const created = await service.createInvite(email, inviteRole);
        setInvites((prev) => ({ ...prev, items: [created, ...prev.items] }));
        setInviteEmail('');
        notifications?.notify.success(t('invite.success'));
      } catch (err) {
        const text = isUnavailable(err) ? t('unavailable') : t('invite.error');
        setInviteError(text);
        notifications?.notify.error(text);
      } finally {
        setIsInviting(false);
      }
    },
    [inviteEmail, inviteRole, isInviting, service, notifications, t],
  );

  const roleOptions = useMemo<SelectOption[]>(
    () => MEMBER_ROLES.map((role) => ({ value: role, label: t(`roles.${role}`) })),
    [t],
  );

  const memberHelper = useMemo(() => createColumnHelper<MemberDto>(), []);

  const memberColumns: readonly ColumnDef<MemberDto>[] = useMemo(
    () => [
      memberHelper.accessor('email', {
        id: 'email',
        headerKey: 'team:members.columns.email',
        sortable: false,
        cell: (info) => (
          <span style={{ fontWeight: 600, color: 'var(--krona-text-primary, #252824)' }}>
            {String(info.value ?? '')}
          </span>
        ),
      }),
      memberHelper.accessor('role', {
        id: 'role',
        headerKey: 'team:members.columns.role',
        sortable: false,
        cell: (info) => (
          <div onClick={(e) => e.stopPropagation()}>
            <Select
              id={`member-role-select-${info.row.id}`}
              data-testid={`member-role-select-${info.row.id}`}
              aria-label={t('members.roleSelectLabel')}
              value={info.row.role}
              options={roleOptions}
              onChange={(e) => void handleRoleChange(info.row, e.target.value)}
            />
          </div>
        ),
      }),
      memberHelper.accessor('joined_at', {
        id: 'joined_at',
        headerKey: 'team:members.columns.joinedAt',
        sortable: false,
        cell: (info) => renderDate(info.row.joined_at),
      }),
      memberHelper.display({
        id: 'actions',
        headerKey: 'team:members.columns.actions',
        align: 'right',
        cell: (info) => (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button
              variant="danger"
              size="sm"
              data-testid={`remove-member-btn-${info.row.id}`}
              onClick={(e) => {
                e.stopPropagation();
                setMemberToRemove(info.row);
              }}
            >
              {t('members.remove')}
            </Button>
          </div>
        ),
      }),
    ],
    [memberHelper, roleOptions, handleRoleChange, t],
  );

  const inviteHelper = useMemo(() => createColumnHelper<InviteDto>(), []);

  const inviteColumns: readonly ColumnDef<InviteDto>[] = useMemo(
    () => [
      inviteHelper.accessor('email', {
        id: 'email',
        headerKey: 'team:invites.columns.email',
        sortable: false,
        cell: (info) => (
          <span style={{ fontWeight: 600, color: 'var(--krona-text-primary, #252824)' }}>
            {String(info.value ?? '')}
          </span>
        ),
      }),
      inviteHelper.accessor('role', {
        id: 'role',
        headerKey: 'team:invites.columns.role',
        sortable: false,
        cell: (info) => t(`roles.${info.row.role}`),
      }),
      inviteHelper.accessor('state', {
        id: 'state',
        headerKey: 'team:invites.columns.state',
        sortable: false,
        cell: (info) => (
          <span data-testid={`invite-state-${info.row.id}`}>
            {t(`invites.state.${info.row.state}`)}
          </span>
        ),
      }),
      inviteHelper.accessor('expires_at', {
        id: 'expires_at',
        headerKey: 'team:invites.columns.expiresAt',
        sortable: false,
        cell: (info) => renderDate(info.row.expires_at),
      }),
      inviteHelper.display({
        id: 'actions',
        headerKey: 'team:invites.columns.actions',
        align: 'right',
        cell: (info) => (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            {info.row.state === 'pending' && (
              <Button
                variant="danger"
                size="sm"
                data-testid={`revoke-invite-btn-${info.row.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleRevoke(info.row);
                }}
              >
                {t('invites.revoke')}
              </Button>
            )}
          </div>
        ),
      }),
    ],
    [inviteHelper, handleRevoke, t],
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

  return (
    <div
      className={`krona-members-screen ${className}`.trim()}
      data-testid="members-screen-container"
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
          data-testid="members-title"
          style={{
            margin: 0,
            fontSize: '20px',
            fontWeight: 600,
            color: 'var(--krona-text-primary, #252824)',
          }}
        >
          {t('title')}
        </h2>
        {(members.isLoading || invites.isLoading) && (
          <span
            data-testid="members-loading-badge"
            style={{ fontSize: '12px', color: 'var(--krona-text-muted, #8A8D86)' }}
          >
            {t('loading')}
          </span>
        )}
      </div>

      <Card>
        <form
          data-testid="invite-form"
          onSubmit={(e) => void handleInviteSubmit(e)}
          style={{ padding: '16px 20px' }}
        >
          <h3 style={sectionTitleStyle}>{t('invite.title')}</h3>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: '240px' }}>
              <Input
                id="invite-email-input"
                data-testid="invite-email-input"
                type="email"
                aria-label={t('invite.emailLabel')}
                placeholder={t('invite.emailPlaceholder')}
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
              />
            </div>
            <div style={{ minWidth: '180px' }}>
              <Select
                id="invite-role-select"
                data-testid="invite-role-select"
                aria-label={t('invite.roleLabel')}
                value={inviteRole}
                options={roleOptions}
                onChange={(e) => {
                  if (isMemberRole(e.target.value)) setInviteRole(e.target.value);
                }}
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              data-testid="invite-submit-btn"
              disabled={isInviting || !inviteEmail.trim()}
            >
              {t('invite.submit')}
            </Button>
          </div>
          {inviteError && (
            <div
              data-testid="invite-error"
              role="alert"
              style={{ marginTop: '8px', fontSize: '13px', color: 'var(--krona-text-error, #9B1C1C)' }}
            >
              {inviteError}
            </div>
          )}
        </form>
      </Card>

      <section data-testid="members-section" style={{ marginTop: '24px' }}>
        <h3 style={sectionTitleStyle}>{t('members.title')}</h3>
        {members.error ? (
          renderErrorBanner('members-error-banner', members.error, () => void loadMembers())
        ) : (
          <Card>
            {members.skippedCount > 0 && (
              <div
                data-testid="members-skipped-notice"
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
                    shown: members.items.length,
                    total: members.items.length + members.skippedCount,
                    skippedCount: members.skippedCount,
                    skippedReasons: members.skippedReasons,
                  })}
                </span>
              </div>
            )}
            <DataTable<MemberDto>
              columns={memberColumns}
              data={members.items}
              nextCursor={members.nextCursor}
              hasMore={members.hasMore}
              onLoadMore={handleLoadMoreMembers}
              isFetchingNextPage={members.isFetchingNextPage}
              getRowId={(row) => row.id}
              isLoading={members.isLoading}
              emptyTitle={t('members.empty')}
              emptyDescription={t('members.emptyDescription')}
            />
          </Card>
        )}
      </section>

      <section data-testid="invites-section" style={{ marginTop: '24px' }}>
        <h3 style={sectionTitleStyle}>{t('invites.title')}</h3>
        {invites.error ? (
          renderErrorBanner('invites-error-banner', invites.error, () => void loadInvites())
        ) : (
          <Card>
            {invites.skippedCount > 0 && (
              <div
                data-testid="invites-skipped-notice"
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
                    shown: invites.items.length,
                    total: invites.items.length + invites.skippedCount,
                    skippedCount: invites.skippedCount,
                    skippedReasons: invites.skippedReasons,
                  })}
                </span>
              </div>
            )}
            <DataTable<InviteDto>
              columns={inviteColumns}
              data={invites.items}
              nextCursor={invites.nextCursor}
              hasMore={invites.hasMore}
              onLoadMore={handleLoadMoreInvites}
              isFetchingNextPage={invites.isFetchingNextPage}
              getRowId={(row) => row.id}
              isLoading={invites.isLoading}
              emptyTitle={t('invites.empty')}
              emptyDescription={t('invites.emptyDescription')}
            />
          </Card>
        )}
      </section>

      <ConfirmDialog
        open={memberToRemove !== null}
        onConfirm={() => void handleConfirmRemove()}
        onCancel={() => setMemberToRemove(null)}
        title={t('members.removeTitle')}
        message={memberToRemove ? `${t('members.removeMessage')} (${memberToRemove.email})` : ''}
        confirmLabel={t('members.removeConfirm')}
        cancelLabel={t('members.removeCancel')}
        destructive={true}
        loading={isRemoving}
      />
    </div>
  );
}
