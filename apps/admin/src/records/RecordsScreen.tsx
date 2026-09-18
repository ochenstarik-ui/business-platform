import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card, Checkbox, Input, Select, useNotifications } from '@krona/ui';
import { useAuthSafe } from '../auth/index.js';
import { ApiError } from '../crm/contacts-api-client.js';
import {
  RecordsApiClient,
  type EntityRecordDto,
  type EntityTypeDto,
  type FieldDefinitionDto,
} from './records-api-client.js';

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

interface EntityTypesState {
  items: readonly EntityTypeDto[];
  isLoading: boolean;
  error: string | null;
}

interface RecordsState {
  entityTypeId: string | null;
  fields: readonly FieldDefinitionDto[];
  items: readonly EntityRecordDto[];
  nextCursor: string | null;
  hasMore: boolean;
  isLoading: boolean;
  error: string | null;
}

// What the add form holds per field key: checkbox state for booleans, raw text for the rest.
type DraftValues = Record<string, string | boolean>;

type DraftProblem =
  | { kind: 'requiredMissing'; key: string }
  | { kind: 'invalidInteger'; key: string }
  | { kind: 'invalidJson'; key: string };

type DraftResult =
  | { ok: true; fields: Record<string, unknown> }
  | { ok: false; problem: DraftProblem };

const EMPTY_ENTITY_TYPES: EntityTypesState = { items: [], isLoading: true, error: null };
const EMPTY_RECORDS: RecordsState = {
  entityTypeId: null,
  fields: [],
  items: [],
  nextCursor: null,
  hasMore: false,
  isLoading: false,
  error: null,
};

const INTEGER_PATTERN = /^-?\d+$/;

// Turns the form draft into the `fields` map of the request. Values go out in the shape the
// value kind asks for; money is passed through as the very string the user typed.
export function collectDraft(
  fields: readonly FieldDefinitionDto[],
  draft: DraftValues,
): DraftResult {
  const collected: Record<string, unknown> = {};
  for (const field of fields) {
    const key = field.key;
    if (field.field_type === 'boolean') {
      collected[key] = draft[key] === true;
      continue;
    }
    const raw = typeof draft[key] === 'string' ? draft[key] : '';
    const trimmed = raw.trim();
    if (trimmed === '') {
      if (field.is_required) {
        return { ok: false, problem: { kind: 'requiredMissing', key } };
      }
      continue;
    }
    if (field.field_type === 'integer') {
      if (!INTEGER_PATTERN.test(trimmed)) {
        return { ok: false, problem: { kind: 'invalidInteger', key } };
      }
      collected[key] = Number(trimmed);
      continue;
    }
    if (field.field_type === 'money') {
      collected[key] = raw;
      continue;
    }
    if (field.field_type === 'json') {
      try {
        collected[key] = JSON.parse(trimmed) as unknown;
      } catch {
        return { ok: false, problem: { kind: 'invalidJson', key } };
      }
      continue;
    }
    collected[key] = trimmed;
  }
  return { ok: true, fields: collected };
}

function inputTypeFor(fieldType: string): string {
  if (fieldType === 'integer' || fieldType === 'money') return 'number';
  if (fieldType === 'date') return 'date';
  if (fieldType === 'datetime') return 'datetime-local';
  return 'text';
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

interface RecordRowProps {
  record: EntityRecordDto;
  fields: readonly FieldDefinitionDto[];
  isConfirming: boolean;
  isDeleting: boolean;
  onAskDelete: (id: string) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (record: EntityRecordDto) => void;
}

function RecordRow({
  record,
  fields,
  isConfirming,
  isDeleting,
  onAskDelete,
  onCancelDelete,
  onConfirmDelete,
}: RecordRowProps): React.JSX.Element {
  const { t } = useTranslation('records');

  // Shown as it came: strings (money included) untouched, objects as their JSON text.
  const formatValue = (value: unknown): string => {
    if (value === null || value === undefined || value === '') return t('records.blank');
    if (typeof value === 'boolean') return value ? t('records.yes') : t('records.no');
    if (typeof value === 'string') return value;
    if (typeof value === 'number') return String(value);
    return JSON.stringify(value);
  };

  return (
    <tr data-testid={`record-row-${record.id}`}>
      {fields.map((field) => (
        <td key={field.key} style={CELL_STYLE} data-testid={`record-cell-${record.id}-${field.key}`}>
          {formatValue(record.fields[field.key])}
        </td>
      ))}
      <td style={CELL_STYLE} data-testid={`record-created-${record.id}`}>
        {record.created_at}
      </td>
      <td style={{ ...CELL_STYLE, textAlign: 'right' }}>
        {isConfirming ? (
          <span
            data-testid={`record-delete-confirm-${record.id}`}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
          >
            <span style={{ fontSize: '13px' }}>{t('records.confirmDelete')}</span>
            <Button
              variant="danger"
              size="sm"
              data-testid={`record-delete-yes-${record.id}`}
              disabled={isDeleting}
              onClick={() => onConfirmDelete(record)}
            >
              {t('records.confirmYes')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              data-testid={`record-delete-no-${record.id}`}
              disabled={isDeleting}
              onClick={onCancelDelete}
            >
              {t('records.confirmNo')}
            </Button>
          </span>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            data-testid={`record-delete-btn-${record.id}`}
            disabled={isDeleting}
            onClick={() => onAskDelete(record.id)}
          >
            {t('records.delete')}
          </Button>
        )}
      </td>
    </tr>
  );
}

export interface RecordsScreenProps {
  recordsService?: RecordsApiClient | undefined;
  className?: string | undefined;
}

export function RecordsScreen({ recordsService, className = '' }: RecordsScreenProps): React.JSX.Element {
  const { t } = useTranslation('records');
  const notifications = useSafeNotifications();
  const auth = useAuthSafe();
  const accessToken = auth?.tokens?.accessToken;

  const defaultService = useMemo<RecordsApiClient>(
    () =>
      new RecordsApiClient({
        getAccessToken: () => accessToken,
      }),
    [accessToken],
  );

  const service = recordsService ?? defaultService;

  const [entityTypes, setEntityTypes] = useState<EntityTypesState>(EMPTY_ENTITY_TYPES);
  const [records, setRecords] = useState<RecordsState>(EMPTY_RECORDS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);

  const [draft, setDraft] = useState<DraftValues>({});
  const [isAdding, setIsAdding] = useState<boolean>(false);
  const [addError, setAddError] = useState<string | null>(null);

  const describeEntityTypesError = useCallback(
    (err: unknown): string => {
      if (isUnavailable(err)) return t('entityTypesUnavailable');
      const msg = err instanceof Error ? err.message : String(err);
      return msg || t('errorTitle');
    },
    [t],
  );

  const describeRecordsError = useCallback(
    (err: unknown): string => {
      if (err instanceof ApiError && err.code === 'field_definitions_unavailable') {
        return t('fieldsUnavailable');
      }
      if (isUnavailable(err)) return t('recordsUnavailable');
      if (err instanceof ApiError && err.status === 404) return t('entityTypes.notFound');
      const msg = err instanceof Error ? err.message : String(err);
      return msg || t('errorTitle');
    },
    [t],
  );

  const loadEntityTypes = useCallback(async () => {
    setEntityTypes((prev) => ({ ...prev, isLoading: true, error: null }));
    try {
      const result = await service.listEntityTypes();
      setEntityTypes({ items: result.items, isLoading: false, error: null });
    } catch (err) {
      setEntityTypes({ items: [], isLoading: false, error: describeEntityTypesError(err) });
    }
  }, [service, describeEntityTypesError]);

  useEffect(() => {
    void loadEntityTypes();
  }, [loadEntityTypes]);

  // Fields and records of the chosen type are fetched together: the table cannot be drawn
  // without the field list, so there is no point showing one before the other.
  const loadRecords = useCallback(
    async (entityTypeId: string) => {
      setRecords({ ...EMPTY_RECORDS, entityTypeId, isLoading: true });
      try {
        const [fieldsResult, page] = await Promise.all([
          service.listFieldDefinitions({ entity_type_id: entityTypeId }),
          service.listEntityRecords({ entity_type_id: entityTypeId }),
        ]);
        setRecords((prev) =>
          prev.entityTypeId === entityTypeId
            ? {
                entityTypeId,
                fields: fieldsResult.items,
                items: page.items,
                nextCursor: page.next_cursor,
                hasMore: page.has_more,
                isLoading: false,
                error: null,
              }
            : prev,
        );
      } catch (err) {
        const text = describeRecordsError(err);
        setRecords((prev) =>
          prev.entityTypeId === entityTypeId
            ? { ...EMPTY_RECORDS, entityTypeId, error: text }
            : prev,
        );
      }
    },
    [service, describeRecordsError],
  );

  const handleSelect = useCallback(
    (entityTypeId: string) => {
      setSelectedId(entityTypeId);
      setDraft({});
      setAddError(null);
      setPendingDeleteId(null);
      void loadRecords(entityTypeId);
    },
    [loadRecords],
  );

  const handleLoadMore = useCallback(async () => {
    const entityTypeId = records.entityTypeId;
    const cursor = records.nextCursor;
    if (entityTypeId === null || cursor === null || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const page = await service.listEntityRecords({ entity_type_id: entityTypeId, cursor });
      setRecords((prev) =>
        prev.entityTypeId === entityTypeId
          ? {
              ...prev,
              items: [...prev.items, ...page.items],
              nextCursor: page.next_cursor,
              hasMore: page.has_more,
            }
          : prev,
      );
    } catch (err) {
      notifications?.notify.error(describeRecordsError(err));
    } finally {
      setIsLoadingMore(false);
    }
  }, [records.entityTypeId, records.nextCursor, isLoadingMore, service, notifications, describeRecordsError]);

  const handleConfirmDelete = useCallback(
    async (record: EntityRecordDto) => {
      if (deletingId !== null) return;
      setDeletingId(record.id);
      try {
        await service.deleteEntityRecord(record.entity_type_id, record.id);
        setRecords((prev) =>
          prev.entityTypeId === record.entity_type_id
            ? { ...prev, items: prev.items.filter((item) => item.id !== record.id) }
            : prev,
        );
        notifications?.notify.success(t('records.deleteSuccess'));
      } catch (err) {
        const text =
          err instanceof ApiError && err.status === 404
            ? t('records.notFound')
            : isUnavailable(err)
              ? t('recordsUnavailable')
              : t('records.deleteError');
        notifications?.notify.error(text);
      } finally {
        setDeletingId(null);
        setPendingDeleteId(null);
      }
    },
    [deletingId, service, notifications, t],
  );

  const handleAddSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (selectedId === null || isAdding || records.fields.length === 0) return;
      const result = collectDraft(records.fields, draft);
      if (!result.ok) {
        setAddError(t(`add.${result.problem.kind}`, { key: result.problem.key }));
        return;
      }
      setAddError(null);
      setIsAdding(true);
      try {
        const created = await service.createEntityRecord({
          entity_type_id: selectedId,
          fields: result.fields,
        });
        setRecords((prev) =>
          prev.entityTypeId === selectedId ? { ...prev, items: [...prev.items, created] } : prev,
        );
        setDraft({});
        notifications?.notify.success(t('add.success'));
      } catch (err) {
        const text = isUnavailable(err)
          ? t('recordsUnavailable')
          : err instanceof ApiError && err.status === 400
            ? t('add.invalid')
            : err instanceof ApiError && err.status === 404
              ? t('entityTypes.notFound')
              : t('add.error');
        setAddError(text);
        notifications?.notify.error(text);
      } finally {
        setIsAdding(false);
      }
    },
    [selectedId, isAdding, records.fields, draft, service, notifications, t],
  );

  const setDraftValue = useCallback((key: string, value: string | boolean) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }, []);

  const entityTypeOptions = useMemo(
    () => entityTypes.items.map((item) => ({ value: item.id, label: item.name })),
    [entityTypes.items],
  );

  const selectedType = entityTypes.items.find((item) => item.id === selectedId) ?? null;

  return (
    <div
      className={`krona-records-screen ${className}`.trim()}
      data-testid="records-screen-container"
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
          data-testid="records-title"
          style={{
            margin: 0,
            fontSize: '20px',
            fontWeight: 600,
            color: 'var(--krona-text-primary, #252824)',
          }}
        >
          {t('title')}
        </h2>
        {entityTypes.isLoading && (
          <span
            data-testid="entity-types-loading-badge"
            style={{ fontSize: '12px', color: 'var(--krona-text-muted, #8A8D86)' }}
          >
            {t('loading')}
          </span>
        )}
      </div>

      <section data-testid="entity-types-section" style={{ marginBottom: '24px', maxWidth: '420px' }}>
        {entityTypes.error ? (
          <ErrorBanner
            testId="entity-types-error-banner"
            title={t('errorTitle')}
            text={entityTypes.error}
            retryLabel={t('retry')}
            onRetry={() => void loadEntityTypes()}
          />
        ) : !entityTypes.isLoading && entityTypes.items.length === 0 ? (
          <Card>
            <div data-testid="entity-types-empty" style={HINT_STYLE}>
              {t('entityTypes.empty')}
            </div>
          </Card>
        ) : (
          <Select
            id="records-type-select"
            data-testid="records-type-select"
            label={t('entityTypes.label')}
            placeholder={t('entityTypes.placeholder')}
            options={entityTypeOptions}
            value={selectedId ?? ''}
            disabled={entityTypes.isLoading}
            onChange={(e) => {
              const next = e.target.value;
              if (next !== '') handleSelect(next);
            }}
          />
        )}
      </section>

      <section data-testid="records-section">
        <h3 style={SECTION_TITLE_STYLE}>
          {selectedType ? `${t('records.title')}: ${selectedType.name}` : t('records.title')}
        </h3>
        {selectedId === null ? (
          <Card>
            <div data-testid="records-choose-hint" style={HINT_STYLE}>
              {t('records.chooseType')}
            </div>
          </Card>
        ) : records.error ? (
          <ErrorBanner
            testId="records-error-banner"
            title={t('errorTitle')}
            text={records.error}
            retryLabel={t('retry')}
            onRetry={() => void loadRecords(selectedId)}
          />
        ) : records.isLoading ? (
          <Card>
            <div data-testid="records-loading" style={HINT_STYLE}>
              {t('loading')}
            </div>
          </Card>
        ) : records.fields.length === 0 ? (
          <Card>
            <div data-testid="records-no-fields" style={HINT_STYLE}>
              {t('records.noFields')}
            </div>
          </Card>
        ) : (
          <>
            <Card>
              {records.items.length === 0 ? (
                <div data-testid="records-empty" style={HINT_STYLE}>
                  <strong style={{ display: 'block', marginBottom: '4px' }}>
                    {t('records.empty')}
                  </strong>
                  <span>{t('records.emptyDescription')}</span>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table
                    data-testid="records-table"
                    style={{ width: '100%', borderCollapse: 'collapse' }}
                  >
                    <thead>
                      <tr>
                        {records.fields.map((field) => (
                          <th
                            key={field.key}
                            style={HEAD_CELL_STYLE}
                            data-testid={`records-column-${field.key}`}
                            title={field.label}
                          >
                            {field.key}
                          </th>
                        ))}
                        <th style={HEAD_CELL_STYLE} data-testid="records-column-created">
                          {t('records.columns.createdAt')}
                        </th>
                        <th style={{ ...HEAD_CELL_STYLE, textAlign: 'right' }}>
                          {t('records.columns.actions')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {records.items.map((record) => (
                        <RecordRow
                          key={record.id}
                          record={record}
                          fields={records.fields}
                          isConfirming={pendingDeleteId === record.id}
                          isDeleting={deletingId === record.id}
                          onAskDelete={setPendingDeleteId}
                          onCancelDelete={() => setPendingDeleteId(null)}
                          onConfirmDelete={(target) => void handleConfirmDelete(target)}
                        />
                      ))}
                    </tbody>
                  </table>
                  {records.hasMore && (
                    <div style={{ padding: '12px', textAlign: 'center' }}>
                      <Button
                        variant="secondary"
                        size="sm"
                        data-testid="records-load-more-btn"
                        disabled={isLoadingMore}
                        onClick={() => void handleLoadMore()}
                      >
                        {t('records.loadMore')}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </Card>

            <Card>
              <form
                data-testid="add-record-form"
                noValidate
                onSubmit={(e) => void handleAddSubmit(e)}
                style={{ padding: '16px 20px', marginTop: '24px' }}
              >
                <h3 style={SECTION_TITLE_STYLE}>{t('add.title')}</h3>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                    gap: '12px',
                    alignItems: 'end',
                  }}
                >
                  {records.fields.map((field) => {
                    const label = field.is_required
                      ? `${field.key} (${t('add.required')})`
                      : field.key;
                    if (field.field_type === 'boolean') {
                      return (
                        <div key={field.key} style={{ paddingBottom: '8px' }}>
                          <Checkbox
                            id={`add-record-field-${field.key}`}
                            data-testid={`add-record-field-${field.key}`}
                            label={label}
                            checked={draft[field.key] === true}
                            disabled={isAdding}
                            onChange={(e) => setDraftValue(field.key, e.target.checked)}
                          />
                        </div>
                      );
                    }
                    const value = draft[field.key];
                    return (
                      <Input
                        key={field.key}
                        id={`add-record-field-${field.key}`}
                        data-testid={`add-record-field-${field.key}`}
                        label={label}
                        type={inputTypeFor(field.field_type)}
                        step={field.field_type === 'integer' ? 1 : field.field_type === 'money' ? 'any' : undefined}
                        placeholder={field.label}
                        required={field.is_required}
                        value={typeof value === 'string' ? value : ''}
                        disabled={isAdding}
                        onChange={(e) => setDraftValue(field.key, e.target.value)}
                      />
                    );
                  })}
                </div>
                <div style={{ marginTop: '12px' }}>
                  <Button
                    type="submit"
                    variant="primary"
                    data-testid="add-record-submit-btn"
                    disabled={isAdding}
                  >
                    {t('add.submit')}
                  </Button>
                </div>
                {addError && (
                  <div
                    data-testid="add-record-error"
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
          </>
        )}
      </section>
    </div>
  );
}
