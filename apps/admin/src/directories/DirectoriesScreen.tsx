import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card, Input, useNotifications } from '@krona/ui';
import { useAuthSafe } from '../auth/index.js';
import { ApiError } from '../crm/contacts-api-client.js';
import {
  DirectoriesApiClient,
  isValidSlug,
  type DirectoryDto,
} from './directories-api-client.js';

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

function isSlugTaken(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 409 || err.code === 'slug_taken');
}

interface DirectoriesState {
  items: readonly DirectoryDto[];
  // Field counts by directory id; null when the count could not be fetched.
  counts: Readonly<Record<string, number | null>>;
  isLoading: boolean;
  error: string | null;
}

const EMPTY_DIRECTORIES: DirectoriesState = { items: [], counts: {}, isLoading: true, error: null };

const FIELDS_PATH = '#/fields';
const RECORDS_PATH = '#/records';

const ERROR_BANNER_STYLE: React.CSSProperties = {
  padding: '12px 16px',
  borderRadius: '6px',
  backgroundColor: 'var(--krona-bg-error, #FDF2F2)',
  border: '1px solid var(--krona-border-error, #F8B4B4)',
  color: 'var(--krona-text-error, #9B1C1C)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '12px',
};

const SECTION_TITLE_STYLE: React.CSSProperties = {
  margin: '0 0 12px',
  fontSize: '16px',
  fontWeight: 600,
  color: 'var(--krona-text-primary, #252824)',
};

const HINT_STYLE: React.CSSProperties = {
  padding: '24px 16px',
  textAlign: 'center',
  color: 'var(--krona-text-muted, #8A8D86)',
  fontSize: '13px',
};

const CELL_STYLE: React.CSSProperties = {
  padding: '8px 12px',
  verticalAlign: 'middle',
  borderBottom: '1px solid var(--krona-border, #D8D5CB)',
  whiteSpace: 'nowrap',
};

const HEAD_CELL_STYLE: React.CSSProperties = {
  ...CELL_STYLE,
  textAlign: 'left',
  fontSize: '12px',
  fontWeight: 600,
  color: 'var(--krona-text-muted, #8A8D86)',
};

const LINK_STYLE: React.CSSProperties = {
  color: 'var(--krona-gold, #B58F3E)',
  textDecoration: 'underline',
  marginLeft: '12px',
};

interface ErrorBannerProps {
  testId: string;
  title: string;
  text: string;
  retryLabel: string;
  onRetry: () => void;
}

function ErrorBanner({ testId, title, text, retryLabel, onRetry }: ErrorBannerProps): React.JSX.Element {
  return (
    <div data-testid={testId} role="alert" style={ERROR_BANNER_STYLE}>
      <div>
        <strong style={{ display: 'block', fontSize: '14px', marginBottom: '2px' }}>{title}</strong>
        <span style={{ fontSize: '13px' }}>{text}</span>
      </div>
      <Button variant="secondary" size="sm" onClick={onRetry}>
        {retryLabel}
      </Button>
    </div>
  );
}

interface DirectoryRowProps {
  directory: DirectoryDto;
  fieldsCount: number | null | undefined;
}

function DirectoryRow({ directory, fieldsCount }: DirectoryRowProps): React.JSX.Element {
  const { t } = useTranslation('directories');
  return (
    <tr data-testid={`directory-row-${directory.id}`}>
      <td style={CELL_STYLE} data-testid={`directory-name-${directory.id}`}>
        {directory.name}
      </td>
      <td
        style={{ ...CELL_STYLE, fontFamily: 'monospace', color: 'var(--krona-text-muted, #8A8D86)' }}
        data-testid={`directory-slug-${directory.id}`}
      >
        {directory.slug}
      </td>
      <td style={CELL_STYLE} data-testid={`directory-fields-count-${directory.id}`}>
        {typeof fieldsCount === 'number' ? String(fieldsCount) : t('list.countUnknown')}
      </td>
      <td style={CELL_STYLE} data-testid={`directory-created-${directory.id}`}>
        {directory.created_at}
      </td>
      <td style={{ ...CELL_STYLE, textAlign: 'right' }}>
        <a
          href={FIELDS_PATH}
          data-testid={`directory-fields-link-${directory.id}`}
          style={LINK_STYLE}
        >
          {t('list.fieldsLink')}
        </a>
        <a
          href={RECORDS_PATH}
          data-testid={`directory-records-link-${directory.id}`}
          style={LINK_STYLE}
        >
          {t('list.recordsLink')}
        </a>
      </td>
    </tr>
  );
}

export interface DirectoriesScreenProps {
  directoriesService?: DirectoriesApiClient | undefined;
  className?: string | undefined;
}

export function DirectoriesScreen({
  directoriesService,
  className = '',
}: DirectoriesScreenProps): React.JSX.Element {
  const { t } = useTranslation('directories');
  const notifications = useSafeNotifications();
  const auth = useAuthSafe();
  const accessToken = auth?.tokens?.accessToken;

  const defaultService = useMemo<DirectoriesApiClient>(
    () =>
      new DirectoriesApiClient({
        getAccessToken: () => accessToken,
      }),
    [accessToken],
  );

  const service = directoriesService ?? defaultService;

  const [directories, setDirectories] = useState<DirectoriesState>(EMPTY_DIRECTORIES);

  const [addName, setAddName] = useState<string>('');
  const [addSlug, setAddSlug] = useState<string>('');
  const [isAdding, setIsAdding] = useState<boolean>(false);
  const [addError, setAddError] = useState<string | null>(null);

  const describeListError = useCallback(
    (err: unknown): string => {
      if (isUnavailable(err)) return t('directoriesUnavailable');
      const msg = err instanceof Error ? err.message : String(err);
      return msg || t('errorTitle');
    },
    [t],
  );

  // The list and the field counts arrive together: a row without its count would look
  // like a directory with no fields, which is a different thing.
  const loadDirectories = useCallback(async () => {
    setDirectories((prev) => ({ ...prev, isLoading: true, error: null }));
    try {
      const result = await service.listDirectories();
      const counted = await Promise.all(
        result.items.map(async (item): Promise<[string, number | null]> => {
          try {
            return [item.id, await service.countFields(item.id)];
          } catch {
            return [item.id, null];
          }
        }),
      );
      setDirectories({
        items: result.items,
        counts: Object.fromEntries(counted),
        isLoading: false,
        error: null,
      });
    } catch (err) {
      setDirectories({ items: [], counts: {}, isLoading: false, error: describeListError(err) });
    }
  }, [service, describeListError]);

  useEffect(() => {
    void loadDirectories();
  }, [loadDirectories]);

  const canAdd = addName.trim() !== '' && addSlug !== '';

  const handleAddSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const name = addName.trim();
      if (!name || addSlug === '' || isAdding) return;
      // The slug is checked as typed and never corrected on the user's behalf.
      if (!isValidSlug(addSlug)) {
        setAddError(t('add.invalidSlug'));
        return;
      }
      setAddError(null);
      setIsAdding(true);
      try {
        const created = await service.createDirectory({ slug: addSlug, name });
        setDirectories((prev) => ({
          ...prev,
          items: [...prev.items, created],
          counts: { ...prev.counts, [created.id]: 0 },
        }));
        setAddName('');
        setAddSlug('');
        notifications?.notify.success(t('add.success'));
      } catch (err) {
        const text = isSlugTaken(err)
          ? t('add.slugTaken')
          : isUnavailable(err)
            ? t('directoriesUnavailable')
            : err instanceof ApiError && err.status === 400
              ? t('add.invalid')
              : t('add.error');
        setAddError(text);
        notifications?.notify.error(text);
      } finally {
        setIsAdding(false);
      }
    },
    [addName, addSlug, isAdding, service, notifications, t],
  );

  return (
    <div
      className={`krona-directories-screen ${className}`.trim()}
      data-testid="directories-screen-container"
      style={{
        padding: '24px',
        maxWidth: '1200px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
        <h2
          data-testid="directories-title"
          style={{
            margin: 0,
            fontSize: '20px',
            fontWeight: 600,
            color: 'var(--krona-text-primary, #252824)',
          }}
        >
          {t('title')}
        </h2>
        {directories.isLoading && (
          <span
            data-testid="directories-loading-badge"
            style={{ fontSize: '12px', color: 'var(--krona-text-muted, #8A8D86)' }}
          >
            {t('loading')}
          </span>
        )}
      </div>
      <p
        data-testid="directories-description"
        style={{ margin: '0 0 20px', fontSize: '13px', color: 'var(--krona-text-muted, #8A8D86)' }}
      >
        {t('description')}
      </p>

      <section data-testid="directories-section">
        {directories.error ? (
          <ErrorBanner
            testId="directories-error-banner"
            title={t('errorTitle')}
            text={directories.error}
            retryLabel={t('retry')}
            onRetry={() => void loadDirectories()}
          />
        ) : (
          <Card>
            {directories.isLoading ? (
              <div data-testid="directories-loading" style={HINT_STYLE}>
                {t('loading')}
              </div>
            ) : directories.items.length === 0 ? (
              <div data-testid="directories-empty" style={HINT_STYLE}>
                <strong style={{ display: 'block', marginBottom: '4px' }}>{t('list.empty')}</strong>
                <span>{t('list.emptyDescription')}</span>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table data-testid="directories-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={HEAD_CELL_STYLE}>{t('list.columns.name')}</th>
                      <th style={HEAD_CELL_STYLE}>{t('list.columns.slug')}</th>
                      <th style={HEAD_CELL_STYLE}>{t('list.columns.fieldsCount')}</th>
                      <th style={HEAD_CELL_STYLE}>{t('list.columns.createdAt')}</th>
                      <th style={{ ...HEAD_CELL_STYLE, textAlign: 'right' }}>
                        {t('list.columns.actions')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {directories.items.map((directory) => (
                      <DirectoryRow
                        key={directory.id}
                        directory={directory}
                        fieldsCount={directories.counts[directory.id]}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}

        <Card>
          <form
            data-testid="add-directory-form"
            noValidate
            onSubmit={(e) => void handleAddSubmit(e)}
            style={{ padding: '16px 20px', marginTop: '24px' }}
          >
            <h3 style={SECTION_TITLE_STYLE}>{t('add.title')}</h3>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                gap: '12px',
                alignItems: 'start',
              }}
            >
              <Input
                id="add-directory-name-input"
                data-testid="add-directory-name-input"
                label={t('add.nameLabel')}
                placeholder={t('add.namePlaceholder')}
                value={addName}
                disabled={isAdding}
                onChange={(e) => setAddName(e.target.value)}
              />
              <Input
                id="add-directory-slug-input"
                data-testid="add-directory-slug-input"
                label={t('add.slugLabel')}
                placeholder={t('add.slugPlaceholder')}
                helperText={t('add.slugHint')}
                value={addSlug}
                disabled={isAdding}
                onChange={(e) => setAddSlug(e.target.value)}
              />
            </div>
            <div style={{ marginTop: '12px' }}>
              <Button
                type="submit"
                variant="primary"
                data-testid="add-directory-submit-btn"
                disabled={isAdding || !canAdd}
              >
                {t('add.submit')}
              </Button>
            </div>
            {addError && (
              <div
                data-testid="add-directory-error"
                role="alert"
                style={{
                  marginTop: '8px',
                  fontSize: '13px',
                  color: 'var(--krona-text-error, #9B1C1C)',
                }}
              >
                {addError}
              </div>
            )}
          </form>
        </Card>
      </section>
    </div>
  );
}
