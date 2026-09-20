import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { slugifyIdentifier, uniqueIdentifier } from '@krona/core';
import { Button, Card, Input, useNotifications } from '@krona/ui';
import { useAuthSafe } from '../auth/index.js';
import { ApiError } from '../crm/contacts-api-client.js';
import {
  describeHumanError,
  extractSkippedInfo,
  formatSkippedNotice,
  type SkippedRowInfo,
} from '../errors/index.js';
import { FieldsScreen } from '../fields/FieldsScreen.js';
import type { FieldsApiClient } from '../fields/fields-api-client.js';
import { RecordsScreen } from '../records/RecordsScreen.js';
import type { RecordsApiClient } from '../records/records-api-client.js';
import {
  DIRECTORIES_PATH,
  DIRECTORY_LIST,
  buildDirectoryHash,
  parseDirectoryHash,
  type DirectorySection,
  type ParsedDirectoryHash,
} from '../types/navigation.js';
import { DirectoriesApiClient, type DirectoryDto } from './directories-api-client.js';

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

// The identifier the directory will be stored under: the name turned into latin letters,
// digits and underscores, made distinct from the identifiers already in the list. Null when
// nothing usable is left of the name (empty, or punctuation only).
function deriveSlug(name: string, taken: readonly string[]): string | null {
  const result = slugifyIdentifier(name.trim());
  return result.ok ? uniqueIdentifier(result.value, taken) : null;
}

const PREVIEW_STYLE: React.CSSProperties = {
  fontSize: '12px',
  color: 'var(--krona-text-muted, #8A8D86)',
  alignSelf: 'end',
  paddingBottom: '10px',
};

const PREVIEW_VALUE_STYLE: React.CSSProperties = {
  fontFamily: 'monospace',
  color: 'var(--krona-text-primary, #252824)',
  marginLeft: '4px',
};

interface DirectoriesState {
  items: readonly DirectoryDto[];
  // Field counts by directory id; null when the count could not be fetched.
  counts: Readonly<Record<string, number | null>>;
  isLoading: boolean;
  error: string | null;
  skippedCount: number;
  skippedReasons: readonly SkippedRowInfo[];
}

const EMPTY_DIRECTORIES: DirectoriesState = {
  items: [],
  counts: {},
  isLoading: true,
  error: null,
  skippedCount: 0,
  skippedReasons: [],
};

function readDirectoryHash(): ParsedDirectoryHash {
  return typeof window === 'undefined' ? DIRECTORY_LIST : parseDirectoryHash(window.location.hash);
}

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

const ROW_STYLE: React.CSSProperties = {
  cursor: 'pointer',
};

const NAME_LINK_STYLE: React.CSSProperties = {
  color: 'var(--krona-text-primary, #252824)',
  fontWeight: 600,
  textDecoration: 'none',
};

const SECTION_TAB_STYLE: React.CSSProperties = {
  display: 'inline-block',
  padding: '8px 16px',
  borderBottom: '2px solid transparent',
  color: 'var(--krona-text-muted, #8A8D86)',
  textDecoration: 'none',
  fontSize: '14px',
  fontWeight: 600,
};

const ACTIVE_SECTION_TAB_STYLE: React.CSSProperties = {
  ...SECTION_TAB_STYLE,
  borderBottom: '2px solid var(--krona-gold, #B58F3E)',
  color: 'var(--krona-text-primary, #252824)',
};

const PAGE_TITLE_STYLE: React.CSSProperties = {
  margin: 0,
  fontSize: '20px',
  fontWeight: 600,
  color: 'var(--krona-text-primary, #252824)',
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

interface BackButtonProps {
  onBack: () => void;
}

function BackButton({ onBack }: BackButtonProps): React.JSX.Element {
  const { t } = useTranslation('directories');
  return (
    <div style={{ marginBottom: '12px' }}>
      <Button variant="secondary" size="sm" data-testid="directory-back-btn" onClick={onBack}>
        {t('page.back')}
      </Button>
    </div>
  );
}

interface DirectoryRowProps {
  directory: DirectoryDto;
  fieldsCount: number | null | undefined;
  onOpen: (directory: DirectoryDto, section: DirectorySection) => void;
}

// One directory of the list. The whole row opens the directory's page; the two links on
// the right open one of its sections straight away.
function DirectoryRow({ directory, fieldsCount, onOpen }: DirectoryRowProps): React.JSX.Element {
  const { t } = useTranslation('directories');
  const open = (event: React.SyntheticEvent, section: DirectorySection) => {
    event.preventDefault();
    event.stopPropagation();
    onOpen(directory, section);
  };
  return (
    <tr
      data-testid={`directory-row-${directory.id}`}
      style={ROW_STYLE}
      onClick={(event) => open(event, 'fields')}
    >
      <td style={CELL_STYLE} data-testid={`directory-name-${directory.id}`}>
        <a
          href={buildDirectoryHash(directory.slug)}
          data-testid={`directory-open-${directory.id}`}
          aria-label={`${t('list.open')}: ${directory.name}`}
          style={NAME_LINK_STYLE}
          onClick={(event) => open(event, 'fields')}
        >
          {directory.name}
        </a>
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
          href={buildDirectoryHash(directory.slug, 'fields')}
          data-testid={`directory-fields-link-${directory.id}`}
          style={LINK_STYLE}
          onClick={(event) => open(event, 'fields')}
        >
          {t('list.fieldsLink')}
        </a>
        <a
          href={buildDirectoryHash(directory.slug, 'records')}
          data-testid={`directory-records-link-${directory.id}`}
          style={LINK_STYLE}
          onClick={(event) => open(event, 'records')}
        >
          {t('list.recordsLink')}
        </a>
      </td>
    </tr>
  );
}

interface DirectoryPageProps {
  directory: DirectoryDto;
  section: DirectorySection;
  fieldsService: FieldsApiClient | undefined;
  recordsService: RecordsApiClient | undefined;
  onBack: () => void;
  onSection: (section: DirectorySection) => void;
}

// One directory: its fields and its records, each drawn by the screen already written for
// it. The chosen type is handed down, so neither screen offers a type choice of its own.
function DirectoryPage({
  directory,
  section,
  fieldsService,
  recordsService,
  onBack,
  onSection,
}: DirectoryPageProps): React.JSX.Element {
  const { t } = useTranslation('directories');
  const tab = (target: DirectorySection) => (
    <a
      href={buildDirectoryHash(directory.slug, target)}
      data-testid={`directory-section-${target}`}
      aria-current={section === target ? 'page' : undefined}
      style={section === target ? ACTIVE_SECTION_TAB_STYLE : SECTION_TAB_STYLE}
      onClick={(event) => {
        event.preventDefault();
        onSection(target);
      }}
    >
      {t(`page.sections.${target}`)}
    </a>
  );
  return (
    <div data-testid="directory-page" data-directory-slug={directory.slug}>
      <BackButton onBack={onBack} />
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', marginBottom: '8px' }}>
        <h2 data-testid="directory-page-title" style={PAGE_TITLE_STYLE}>
          {directory.name}
        </h2>
        <span
          data-testid="directory-page-slug"
          style={{ fontFamily: 'monospace', color: 'var(--krona-text-muted, #8A8D86)' }}
        >
          {directory.slug}
        </span>
      </div>
      <nav
        data-testid="directory-sections"
        aria-label={t('title')}
        style={{
          display: 'flex',
          gap: '4px',
          borderBottom: '1px solid var(--krona-border, #D8D5CB)',
          marginBottom: '20px',
        }}
      >
        {tab('fields')}
        {tab('records')}
      </nav>
      {section === 'records' ? (
        <RecordsScreen entityType={directory} recordsService={recordsService} />
      ) : (
        <FieldsScreen entityType={directory} fieldsService={fieldsService} />
      )}
    </div>
  );
}

export interface DirectoriesScreenProps {
  directoriesService?: DirectoriesApiClient | undefined;
  fieldsService?: FieldsApiClient | undefined;
  recordsService?: RecordsApiClient | undefined;
  className?: string | undefined;
}

export function DirectoriesScreen({
  directoriesService,
  fieldsService,
  recordsService,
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

  // Which directory (if any) and which of its sections the address points at. The address
  // is the source of truth: the back button and the row click only write it.
  const [page, setPage] = useState<ParsedDirectoryHash>(readDirectoryHash);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleHashChange = () => setPage(readDirectoryHash());
    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, []);

  const goTo = useCallback((next: ParsedDirectoryHash, hash: string) => {
    setPage(next);
    if (typeof window !== 'undefined' && window.location.hash !== hash) {
      window.location.hash = hash;
    }
  }, []);

  const openDirectory = useCallback(
    (directory: DirectoryDto, section: DirectorySection) => {
      goTo({ slug: directory.slug, section }, buildDirectoryHash(directory.slug, section));
    },
    [goTo],
  );

  const backToList = useCallback(() => {
    goTo(DIRECTORY_LIST, DIRECTORIES_PATH);
  }, [goTo]);

  const [addName, setAddName] = useState<string>('');
  const [isAdding, setIsAdding] = useState<boolean>(false);
  const [addError, setAddError] = useState<string | null>(null);

  const describeListError = useCallback(
    (err: unknown): string => {
      if (isUnavailable(err)) return t('directoriesUnavailable');
      return describeHumanError(err);
    },
    [t],
  );

  // A refusal names its reason: a known one in the user's words, any other as the API put it.
  const describeAddError = useCallback(
    (err: unknown): string => {
      if (isUnavailable(err)) return t('directoriesUnavailable');
      if (err instanceof ApiError) {
        const known = t(`add.reasons.${err.code}`, { defaultValue: '' });
        if (known !== '') return known;
        const msg = err.message || err.code;
        return msg ? `${t('add.error')}: ${msg}` : t('add.error');
      }
      const msg = err instanceof Error ? err.message : String(err);
      return msg ? `${t('add.error')}: ${msg}` : t('add.error');
    },
    [t],
  );

  // The list and the field counts arrive together: a row without its count would look
  // like a directory with no fields, which is a different thing.
  const loadDirectories = useCallback(async () => {
    setDirectories((prev) => ({ ...prev, isLoading: true, error: null }));
    try {
      const result = await service.listDirectories();
      const { skippedCount, skippedReasons } = extractSkippedInfo(result);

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
        skippedCount,
        skippedReasons,
      });
    } catch (err) {
      setDirectories({
        items: [],
        counts: {},
        isLoading: false,
        error: describeListError(err),
        skippedCount: 0,
        skippedReasons: [],
      });
    }
  }, [service, describeListError]);

  useEffect(() => {
    void loadDirectories();
  }, [loadDirectories]);

  const takenSlugs = useMemo(() => directories.items.map((item) => item.slug), [directories.items]);
  const addSlug = useMemo(() => deriveSlug(addName, takenSlugs), [addName, takenSlugs]);
  const canAdd = addName.trim() !== '' && addSlug !== null;

  const handleAddSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (isAdding) return;
      const name = addName.trim();
      if (name === '') {
        setAddError(t('add.emptyName'));
        return;
      }
      if (addSlug === null) {
        setAddError(t('add.unslugifiable'));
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
        notifications?.notify.success(t('add.success'));
      } catch (err) {
        const text = describeAddError(err);
        setAddError(text);
        notifications?.notify.error(text);
      } finally {
        setIsAdding(false);
      }
    },
    [addName, addSlug, isAdding, service, notifications, describeAddError, t],
  );

  const containerStyle: React.CSSProperties = {
    padding: '24px',
    maxWidth: '1200px',
    margin: '0 auto',
    width: '100%',
    boxSizing: 'border-box',
  };

  // The address names one directory: show its page once the list has told us which it is.
  if (page.slug !== null) {
    const opened = directories.items.find((item) => item.slug === page.slug) ?? null;
    return (
      <div
        className={`krona-directories-screen ${className}`.trim()}
        data-testid="directories-screen-container"
        style={containerStyle}
      >
        {directories.error ? (
          <>
            <BackButton onBack={backToList} />
            <ErrorBanner
              testId="directories-error-banner"
              title={t('errorTitle')}
              text={directories.error}
              retryLabel={t('retry')}
              onRetry={() => void loadDirectories()}
            />
          </>
        ) : directories.isLoading ? (
          <Card>
            <div data-testid="directories-loading" style={HINT_STYLE}>
              {t('loading')}
            </div>
          </Card>
        ) : opened === null ? (
          <>
            <BackButton onBack={backToList} />
            <Card>
              <div data-testid="directory-not-found" style={HINT_STYLE}>
                <strong style={{ display: 'block', marginBottom: '4px' }}>{t('page.notFound')}</strong>
                <span>{t('page.notFoundDescription')}</span>
              </div>
            </Card>
          </>
        ) : (
          <DirectoryPage
            directory={opened}
            section={page.section}
            fieldsService={fieldsService}
            recordsService={recordsService}
            onBack={backToList}
            onSection={(section) => openDirectory(opened, section)}
          />
        )}
      </div>
    );
  }

  return (
    <div
      className={`krona-directories-screen ${className}`.trim()}
      data-testid="directories-screen-container"
      style={containerStyle}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
        <h2 data-testid="directories-title" style={PAGE_TITLE_STYLE}>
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
            {directories.skippedCount > 0 && (
              <div
                data-testid="directories-skipped-notice"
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
                    shown: directories.items.length,
                    total: directories.items.length + directories.skippedCount,
                    skippedCount: directories.skippedCount,
                    skippedReasons: directories.skippedReasons,
                  })}
                </span>
              </div>
            )}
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
                        onOpen={openDirectory}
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
              <div data-testid="add-directory-slug-preview" aria-live="polite" style={PREVIEW_STYLE}>
                {addSlug !== null ? (
                  <>
                    <span>{t('add.slugPreview')}</span>
                    <code data-testid="add-directory-slug" style={PREVIEW_VALUE_STYLE}>
                      {addSlug}
                    </code>
                  </>
                ) : addName.trim() !== '' ? (
                  t('add.unslugifiable')
                ) : (
                  t('add.slugHint')
                )}
              </div>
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
