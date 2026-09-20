import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Card,
  ConfirmDialog,
  createColumnHelper,
  DataTable,
  Input,
  Switch,
  Textarea,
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
  ModulesApiClient,
  installConflictsOf,
  type InstallConflict,
  type ModuleDto,
  type ModuleState,
} from './modules-api-client.js';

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

// The manifest is pasted as the module author shipped it. The screen only reads
// module_id from manifest.id and api_prefix from manifest.apiPrefix ('' when absent);
// anything that is not a JSON object is refused before a request is made.
function parseManifest(text: string): Record<string, unknown> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  return parsed as Record<string, unknown>;
}

function manifestString(manifest: Record<string, unknown>, key: string): string {
  const value = manifest[key];
  return typeof value === 'string' ? value : '';
}

interface ListState {
  items: readonly ModuleDto[];
  nextCursor: Cursor | null;
  hasMore: boolean;
  isLoading: boolean;
  isFetchingNextPage: boolean;
  error: string | null;
  skippedCount: number;
  skippedReasons: readonly SkippedRowInfo[];
}

const EMPTY_LIST_STATE: ListState = {
  items: [],
  nextCursor: null,
  hasMore: false,
  isLoading: true,
  isFetchingNextPage: false,
  error: null,
  skippedCount: 0,
  skippedReasons: [],
};

export interface ModulesScreenProps {
  modulesService?: ModulesApiClient | undefined;
  className?: string | undefined;
}

export function ModulesScreen({
  modulesService,
  className = '',
}: ModulesScreenProps): React.JSX.Element {
  const { t } = useTranslation('modules');
  const notifications = useSafeNotifications();
  const auth = useAuthSafe();
  const accessToken = auth?.tokens?.accessToken;

  const defaultService = useMemo<ModulesApiClient>(
    () =>
      new ModulesApiClient({
        getAccessToken: () => accessToken,
      }),
    [accessToken],
  );

  const service = modulesService ?? defaultService;

  const [list, setList] = useState<ListState>(EMPTY_LIST_STATE);

  const [moduleToRemove, setModuleToRemove] = useState<ModuleDto | null>(null);
  const [isRemoving, setIsRemoving] = useState<boolean>(false);
  const [pendingStateId, setPendingStateId] = useState<string | null>(null);

  const [installServiceUrl, setInstallServiceUrl] = useState<string>('');
  const [installManifestText, setInstallManifestText] = useState<string>('');
  const [isInstalling, setIsInstalling] = useState<boolean>(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const [installConflicts, setInstallConflicts] = useState<readonly InstallConflict[] | null>(null);

  const describeError = useCallback(
    (err: unknown): string => {
      if (isUnavailable(err)) return t('unavailable');
      return describeHumanError(err);
    },
    [t],
  );

  const loadModules = useCallback(async () => {
    setList((prev) => ({ ...prev, isLoading: true, error: null }));
    try {
      const page = await service.listModules();
      const { skippedCount, skippedReasons } = extractSkippedInfo(page);

      setList({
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
      setList((prev) => ({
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
    void loadModules();
  }, [loadModules]);

  const handleLoadMore = useCallback(
    async (cursor: Cursor) => {
      if (list.isFetchingNextPage) return;
      setList((prev) => ({ ...prev, isFetchingNextPage: true }));
      try {
        const page = await service.listModules({ cursor });
        const { skippedCount: pageSkippedCount, skippedReasons: pageSkippedReasons } =
          extractSkippedInfo(page);

        setList((prev) => ({
          ...prev,
          items: [...prev.items, ...page.items],
          nextCursor: page.nextCursor ? (page.nextCursor as Cursor) : null,
          hasMore: Boolean(page.hasMore),
          isFetchingNextPage: false,
          skippedCount: prev.skippedCount + pageSkippedCount,
          skippedReasons: [...prev.skippedReasons, ...pageSkippedReasons],
        }));
      } catch (err) {
        setList((prev) => ({ ...prev, isFetchingNextPage: false }));
        notifications?.notify.error(describeError(err));
      }
    },
    [list.isFetchingNextPage, service, notifications, describeError],
  );

  const handleStateToggle = useCallback(
    async (module: ModuleDto, enabled: boolean) => {
      const nextState: ModuleState = enabled ? 'enabled' : 'disabled';
      if (nextState === module.state || pendingStateId !== null) return;
      setPendingStateId(module.module_id);
      try {
        const updated = await service.setModuleState(module.module_id, nextState);
        setList((prev) => ({
          ...prev,
          items: prev.items.map((m) =>
            m.module_id === module.module_id
              ? { ...m, state: updated.state, updated_at: updated.updated_at || m.updated_at }
              : m,
          ),
        }));
        notifications?.notify.success(t('list.stateChanged'));
      } catch (err) {
        const text =
          err instanceof ApiError && err.status === 404
            ? t('list.notInstalled')
            : describeHumanError(err);
        notifications?.notify.error(text);
      } finally {
        setPendingStateId(null);
      }
    },
    [pendingStateId, service, notifications, t],
  );

  const handleConfirmRemove = useCallback(async () => {
    if (!moduleToRemove) return;
    setIsRemoving(true);
    try {
      await service.removeModule(moduleToRemove.module_id);
      setList((prev) => ({
        ...prev,
        items: prev.items.filter((m) => m.module_id !== moduleToRemove.module_id),
      }));
      notifications?.notify.success(t('list.removeSuccess'));
      setModuleToRemove(null);
    } catch (err) {
      const text =
        err instanceof ApiError && err.status === 404
          ? t('list.notInstalled')
          : describeHumanError(err);
      notifications?.notify.error(text);
    } finally {
      setIsRemoving(false);
    }
  }, [moduleToRemove, service, notifications, t]);

  const canInstall = installServiceUrl.trim() !== '' && installManifestText.trim() !== '';

  const handleInstallSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const service_url = installServiceUrl.trim();
      const manifestText = installManifestText.trim();
      if (!service_url || !manifestText || isInstalling) return;
      setInstallError(null);
      setInstallConflicts(null);
      const manifest = parseManifest(manifestText);
      if (!manifest) {
        setInstallError(t('install.manifestInvalid'));
        return;
      }
      const module_id = manifestString(manifest, 'id');
      const api_prefix = manifestString(manifest, 'apiPrefix');
      setIsInstalling(true);
      try {
        const created = await service.installModule({ module_id, service_url, api_prefix, manifest });
        setList((prev) => ({
          ...prev,
          items: [created, ...prev.items.filter((m) => m.module_id !== created.module_id)],
        }));
        setInstallServiceUrl('');
        setInstallManifestText('');
        notifications?.notify.success(t('install.success'));
      } catch (err) {
        const conflicts = installConflictsOf(err);
        if (conflicts) {
          setInstallConflicts(conflicts);
          notifications?.notify.error(t('install.conflictsTitle'));
        } else {
          const text = describeHumanError(err);
          setInstallError(text);
          notifications?.notify.error(text);
        }
      } finally {
        setIsInstalling(false);
      }
    },
    [installServiceUrl, installManifestText, isInstalling, service, notifications, t],
  );

  const helper = useMemo(() => createColumnHelper<ModuleDto>(), []);

  const columns: readonly ColumnDef<ModuleDto>[] = useMemo(
    () => [
      helper.accessor('module_id', {
        id: 'module_id',
        headerKey: 'modules:list.columns.moduleId',
        sortable: false,
        cell: (info) => (
          <span
            data-testid={`module-id-${info.row.module_id}`}
            style={{ fontWeight: 600, color: 'var(--krona-text-primary, #252824)' }}
          >
            {info.row.module_id}
          </span>
        ),
      }),
      helper.accessor('service_url', {
        id: 'service_url',
        headerKey: 'modules:list.columns.serviceUrl',
        sortable: false,
        cell: (info) => (
          <span data-testid={`module-service-url-${info.row.module_id}`}>{info.row.service_url}</span>
        ),
      }),
      helper.accessor('api_prefix', {
        id: 'api_prefix',
        headerKey: 'modules:list.columns.apiPrefix',
        sortable: false,
        cell: (info) => (
          <span data-testid={`module-api-prefix-${info.row.module_id}`}>{info.row.api_prefix}</span>
        ),
      }),
      helper.accessor('state', {
        id: 'state',
        headerKey: 'modules:list.columns.state',
        sortable: false,
        cell: (info) => (
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ display: 'flex', alignItems: 'center', gap: '12px' }}
          >
            <span data-testid={`module-state-${info.row.module_id}`}>
              {t(`states.${info.row.state}`)}
            </span>
            <span data-testid={`module-state-switch-${info.row.module_id}`}>
              <Switch
                id={`module-state-switch-${info.row.module_id}`}
                checked={info.row.state === 'enabled'}
                disabled={pendingStateId !== null}
                label={t('list.toggleLabel')}
                onChange={(checked) => void handleStateToggle(info.row, checked)}
              />
            </span>
          </div>
        ),
      }),
      helper.display({
        id: 'actions',
        headerKey: 'modules:list.columns.actions',
        align: 'right',
        cell: (info) => (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button
              variant="danger"
              size="sm"
              data-testid={`remove-module-btn-${info.row.module_id}`}
              onClick={(e) => {
                e.stopPropagation();
                setModuleToRemove(info.row);
              }}
            >
              {t('list.remove')}
            </Button>
          </div>
        ),
      }),
    ],
    [helper, pendingStateId, handleStateToggle, t],
  );

  const sectionTitleStyle: React.CSSProperties = {
    margin: '0 0 12px',
    fontSize: '16px',
    fontWeight: 600,
    color: 'var(--krona-text-primary, #252824)',
  };

  const fieldStyle: React.CSSProperties = { maxWidth: '520px' };

  return (
    <div
      className={`krona-modules-screen ${className}`.trim()}
      data-testid="modules-screen-container"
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
          data-testid="modules-title"
          style={{
            margin: 0,
            fontSize: '20px',
            fontWeight: 600,
            color: 'var(--krona-text-primary, #252824)',
          }}
        >
          {t('title')}
        </h2>
        {list.isLoading && (
          <span
            data-testid="modules-loading-badge"
            style={{ fontSize: '12px', color: 'var(--krona-text-muted, #8A8D86)' }}
          >
            {t('loading')}
          </span>
        )}
      </div>

      <Card>
        <form
          data-testid="install-form"
          onSubmit={(e) => void handleInstallSubmit(e)}
          style={{ padding: '16px 20px' }}
        >
          <h3 style={sectionTitleStyle}>{t('install.title')}</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={fieldStyle}>
              <Input
                id="install-service-url-input"
                data-testid="install-service-url-input"
                aria-label={t('install.serviceUrlLabel')}
                placeholder={t('install.serviceUrlPlaceholder')}
                value={installServiceUrl}
                onChange={(e) => setInstallServiceUrl(e.target.value)}
              />
            </div>
            <Textarea
              id="install-manifest-input"
              data-testid="install-manifest-input"
              aria-label={t('install.manifestLabel')}
              placeholder={t('install.manifestPlaceholder')}
              helperText={t('install.manifestHelp')}
              rows={6}
              value={installManifestText}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                setInstallManifestText(e.currentTarget.value)
              }
            />
            <div>
              <Button
                type="submit"
                variant="primary"
                data-testid="install-submit-btn"
                disabled={isInstalling || !canInstall}
              >
                {t('install.submit')}
              </Button>
            </div>
          </div>
          {installError && (
            <div
              data-testid="install-error"
              role="alert"
              style={{ marginTop: '8px', fontSize: '13px', color: 'var(--krona-text-error, #9B1C1C)' }}
            >
              {installError}
            </div>
          )}
          {installConflicts && (
            <div
              data-testid="install-conflicts"
              role="alert"
              style={{
                marginTop: '12px',
                padding: '12px 16px',
                borderRadius: '6px',
                backgroundColor: 'var(--krona-bg-error, #FDF2F2)',
                border: '1px solid var(--krona-border-error, #F8B4B4)',
                color: 'var(--krona-text-error, #9B1C1C)',
              }}
            >
              <strong style={{ display: 'block', fontSize: '14px', marginBottom: '4px' }}>
                {t('install.conflictsTitle')}
              </strong>
              <span style={{ fontSize: '13px' }}>{t('install.conflictsDescription')}</span>
              <ul style={{ margin: '8px 0 0', paddingLeft: '20px', fontSize: '13px' }}>
                {installConflicts.map((conflict) => (
                  <li key={conflict.kind} data-testid={`install-conflict-${conflict.kind}`}>
                    {conflict.kind}: {conflict.count}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </form>
      </Card>

      <section data-testid="modules-section" style={{ marginTop: '24px' }}>
        <h3 style={sectionTitleStyle}>{t('list.title')}</h3>
        {list.error ? (
          <div
            data-testid="modules-error-banner"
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
              <span style={{ fontSize: '13px' }}>{list.error}</span>
            </div>
            <Button variant="secondary" size="sm" onClick={() => void loadModules()}>
              {t('retry')}
            </Button>
          </div>
        ) : (
          <Card>
            {list.skippedCount > 0 && (
              <div
                data-testid="modules-skipped-notice"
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
                    shown: list.items.length,
                    total: list.items.length + list.skippedCount,
                    skippedCount: list.skippedCount,
                    skippedReasons: list.skippedReasons,
                  })}
                </span>
              </div>
            )}
            <DataTable<ModuleDto>
              columns={columns}
              data={list.items}
              nextCursor={list.nextCursor}
              hasMore={list.hasMore}
              onLoadMore={handleLoadMore}
              isFetchingNextPage={list.isFetchingNextPage}
              getRowId={(row) => row.module_id}
              isLoading={list.isLoading}
              emptyTitle={t('list.empty')}
              emptyDescription={t('list.emptyDescription')}
            />
          </Card>
        )}
      </section>

      <ConfirmDialog
        open={moduleToRemove !== null}
        onConfirm={() => void handleConfirmRemove()}
        onCancel={() => setModuleToRemove(null)}
        title={t('list.removeTitle')}
        message={moduleToRemove ? `${t('list.removeMessage')} (${moduleToRemove.module_id})` : ''}
        confirmLabel={t('list.removeConfirm')}
        cancelLabel={t('list.removeCancel')}
        destructive={true}
        loading={isRemoving}
      />
    </div>
  );
}
