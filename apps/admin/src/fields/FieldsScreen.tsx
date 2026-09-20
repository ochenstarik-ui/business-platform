import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { slugifyIdentifier, uniqueIdentifier } from '@krona/core';
import { Badge, Button, Card, Checkbox, Input, Select, useNotifications } from '@krona/ui';
import { useAuthSafe } from '../auth/index.js';
import { ApiError } from '../crm/contacts-api-client.js';
import {
  describeHumanError,
  extractSkippedInfo,
  formatSkippedNotice,
  type SkippedRowInfo,
} from '../errors/index.js';
import {
  FIELD_TYPES,
  FieldsApiClient,
  isFieldType,
  type EntityTypeDto,
  type FieldDefinitionDto,
  type FieldType,
} from './fields-api-client.js';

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

// The key the field will be stored under: the label turned into latin letters, digits and
// underscores, made distinct from the keys this type already has. Null when nothing usable
// is left of the label (empty, or punctuation only).
function deriveKey(label: string, taken: readonly string[]): string | null {
  const result = slugifyIdentifier(label.trim());
  return result.ok ? uniqueIdentifier(result.value, taken) : null;
}

const PREVIEW_STYLE: React.CSSProperties = {
  fontSize: '12px',
  color: 'var(--krona-text-muted, #8A8D86)',
  paddingBottom: '10px',
};

const PREVIEW_VALUE_STYLE: React.CSSProperties = {
  fontFamily: 'monospace',
  color: 'var(--krona-text-primary, #252824)',
  marginLeft: '4px',
};

interface EntityTypesState {
  items: readonly EntityTypeDto[];
  isLoading: boolean;
  error: string | null;
}

interface FieldsState {
  entityTypeId: string | null;
  items: readonly FieldDefinitionDto[];
  isLoading: boolean;
  error: string | null;
  skippedCount: number;
  skippedReasons: readonly SkippedRowInfo[];
}

const EMPTY_ENTITY_TYPES: EntityTypesState = { items: [], isLoading: true, error: null };
const EMPTY_FIELDS: FieldsState = {
  entityTypeId: null,
  items: [],
  isLoading: false,
  error: null,
  skippedCount: 0,
  skippedReasons: [],
};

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

interface FieldRowProps {
  field: FieldDefinitionDto;
  isSaving: boolean;
  onSave: (field: FieldDefinitionDto, label: string, isRequired: boolean) => void;
}

// One stored field. The key and the value kind are shown in disabled inputs on purpose:
// changing them would break the data already written under that key.
function FieldRow({ field, isSaving, onSave }: FieldRowProps): React.JSX.Element {
  const { t } = useTranslation('fields');
  const [label, setLabel] = useState<string>(field.label);
  const [isRequired, setIsRequired] = useState<boolean>(field.is_required);

  useEffect(() => {
    setLabel(field.label);
    setIsRequired(field.is_required);
  }, [field.label, field.is_required]);

  const isDirty = label !== field.label || isRequired !== field.is_required;
  const kindLabel = isFieldType(field.field_type) ? t(`fieldTypes.${field.field_type}`) : field.field_type;

  return (
    <tr data-testid={`field-row-${field.id}`}>
      <td style={CELL_STYLE}>
        <Input
          id={`field-key-${field.id}`}
          data-testid={`field-key-${field.id}`}
          aria-label={t('fields.columns.key')}
          value={field.key}
          disabled
          readOnly
          title={t('fields.keyLocked')}
        />
      </td>
      <td style={CELL_STYLE}>
        <Input
          id={`field-type-${field.id}`}
          data-testid={`field-type-${field.id}`}
          aria-label={t('fields.columns.fieldType')}
          value={kindLabel}
          disabled
          readOnly
          title={t('fields.keyLocked')}
        />
      </td>
      <td style={CELL_STYLE}>
        <Checkbox
          id={`field-required-${field.id}`}
          data-testid={`field-required-${field.id}`}
          aria-label={t('fields.columns.required')}
          checked={isRequired}
          disabled={isSaving}
          onChange={(e) => setIsRequired(e.target.checked)}
        />
      </td>
      <td style={CELL_STYLE}>
        <Input
          id={`field-label-${field.id}`}
          data-testid={`field-label-${field.id}`}
          aria-label={t('fields.columns.label')}
          value={label}
          disabled={isSaving}
          onChange={(e) => setLabel(e.target.value)}
        />
      </td>
      <td style={{ ...CELL_STYLE, textAlign: 'right' }}>
        <Button
          variant="secondary"
          size="sm"
          data-testid={`field-save-btn-${field.id}`}
          disabled={isSaving || !isDirty}
          onClick={() => onSave(field, label, isRequired)}
        >
          {t('fields.save')}
        </Button>
      </td>
    </tr>
  );
}

export interface FieldsScreenProps {
  fieldsService?: FieldsApiClient | undefined;
  // When given, the screen shows the fields of this one type and offers no type list of its
  // own: the directory page has already made the choice.
  entityType?: EntityTypeDto | undefined;
  className?: string | undefined;
}

export function FieldsScreen({
  fieldsService,
  entityType,
  className = '',
}: FieldsScreenProps): React.JSX.Element {
  const { t } = useTranslation('fields');
  const notifications = useSafeNotifications();
  const auth = useAuthSafe();
  const accessToken = auth?.tokens?.accessToken;

  const defaultService = useMemo<FieldsApiClient>(
    () =>
      new FieldsApiClient({
        getAccessToken: () => accessToken,
      }),
    [accessToken],
  );

  const service = fieldsService ?? defaultService;
  const fixedTypeId = entityType?.id ?? null;

  const [entityTypes, setEntityTypes] = useState<EntityTypesState>(EMPTY_ENTITY_TYPES);
  const [fields, setFields] = useState<FieldsState>(() =>
    fixedTypeId === null ? EMPTY_FIELDS : { ...EMPTY_FIELDS, entityTypeId: fixedTypeId, isLoading: true },
  );
  const [selectedId, setSelectedId] = useState<string | null>(fixedTypeId);
  const [savingFieldId, setSavingFieldId] = useState<string | null>(null);

  const [addLabel, setAddLabel] = useState<string>('');
  const [addFieldType, setAddFieldType] = useState<FieldType | ''>('');
  const [addIsRequired, setAddIsRequired] = useState<boolean>(false);
  const [isAdding, setIsAdding] = useState<boolean>(false);
  const [addError, setAddError] = useState<string | null>(null);

  // A refusal names its reason: a known one in the user's words, any other as the API put it.
  const describeAddError = useCallback(
    (err: unknown): string => {
      if (isUnavailable(err)) return t('fieldsUnavailable');
      if (err instanceof ApiError) {
        const known = t(`add.reasons.${err.code}`, { defaultValue: '' });
        if (known !== '') return known;
        if (err.status === 404) return t('entityTypes.notFound');
        return `${t('add.error')}: ${err.message || err.code}`;
      }
      const msg = err instanceof Error ? err.message : String(err);
      return msg ? `${t('add.error')}: ${msg}` : t('add.error');
    },
    [t],
  );

  const describeEntityTypesError = useCallback(
    (err: unknown): string => {
      if (isUnavailable(err)) return t('entityTypesUnavailable');
      return describeHumanError(err);
    },
    [t],
  );

  const describeFieldsError = useCallback(
    (err: unknown): string => {
      if (isUnavailable(err)) return t('fieldsUnavailable');
      if (err instanceof ApiError && err.status === 404) return t('entityTypes.notFound');
      return describeHumanError(err);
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
    if (fixedTypeId !== null) return;
    void loadEntityTypes();
  }, [fixedTypeId, loadEntityTypes]);

  const loadFields = useCallback(
    async (entityTypeId: string) => {
      setFields({
        entityTypeId,
        items: [],
        isLoading: true,
        error: null,
        skippedCount: 0,
        skippedReasons: [],
      });
      try {
        const result = await service.listFieldDefinitions({ entity_type_id: entityTypeId });
        const { skippedCount, skippedReasons } = extractSkippedInfo(result);

        setFields((prev) =>
          prev.entityTypeId === entityTypeId
            ? {
                entityTypeId,
                items: result.items,
                isLoading: false,
                error: null,
                skippedCount,
                skippedReasons,
              }
            : prev,
        );
      } catch (err) {
        const text = describeFieldsError(err);
        setFields((prev) =>
          prev.entityTypeId === entityTypeId
            ? {
                entityTypeId,
                items: [],
                isLoading: false,
                error: text,
                skippedCount: 0,
                skippedReasons: [],
              }
            : prev,
        );
      }
    },
    [service, describeFieldsError],
  );

  const handleSelect = useCallback(
    (entityTypeId: string) => {
      setSelectedId(entityTypeId);
      setAddFieldType('');
      setAddIsRequired(false);
      setAddLabel('');
      setAddError(null);
      void loadFields(entityTypeId);
    },
    [loadFields],
  );

  useEffect(() => {
    if (fixedTypeId === null) return;
    handleSelect(fixedTypeId);
  }, [fixedTypeId, handleSelect]);

  const handleSaveField = useCallback(
    async (field: FieldDefinitionDto, label: string, isRequired: boolean) => {
      if (savingFieldId !== null) return;
      setSavingFieldId(field.id);
      try {
        const updated = await service.updateFieldDefinition(field.id, field.entity_type_id, {
          label,
          is_required: isRequired,
        });
        setFields((prev) => ({
          ...prev,
          items: prev.items.map((item) =>
            item.id === field.id
              ? { ...item, label: updated.label, is_required: updated.is_required }
              : item,
          ),
        }));
        notifications?.notify.success(t('fields.saveSuccess'));
      } catch (err) {
        const text =
          err instanceof ApiError && err.status === 404
            ? t('fields.notFound')
            : isUnavailable(err)
              ? t('fieldsUnavailable')
              : t('fields.saveError');
        notifications?.notify.error(text);
      } finally {
        setSavingFieldId(null);
      }
    },
    [savingFieldId, service, notifications, t],
  );

  // Keys already used by the chosen type; the list of another type must not count.
  const takenKeys = useMemo(
    () => (fields.entityTypeId === selectedId ? fields.items.map((item) => item.key) : []),
    [fields.entityTypeId, fields.items, selectedId],
  );
  const addKey = useMemo(() => deriveKey(addLabel, takenKeys), [addLabel, takenKeys]);
  const canAdd =
    selectedId !== null && addLabel.trim() !== '' && addKey !== null && addFieldType !== '';

  const handleAddSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (selectedId === null || isAdding) return;
      const label = addLabel.trim();
      if (label === '') {
        setAddError(t('add.emptyLabel'));
        return;
      }
      if (addKey === null) {
        setAddError(t('add.unslugifiable'));
        return;
      }
      if (addFieldType === '') return;
      setAddError(null);
      setIsAdding(true);
      try {
        const created = await service.createFieldDefinition({
          entity_type_id: selectedId,
          key: addKey,
          field_type: addFieldType,
          is_required: addIsRequired,
          label,
        });
        setFields((prev) =>
          prev.entityTypeId === selectedId ? { ...prev, items: [...prev.items, created] } : prev,
        );
        setAddLabel('');
        setAddFieldType('');
        setAddIsRequired(false);
        notifications?.notify.success(t('add.success'));
      } catch (err) {
        const text = describeAddError(err);
        setAddError(text);
        notifications?.notify.error(text);
      } finally {
        setIsAdding(false);
      }
    },
    [
      addKey,
      addFieldType,
      addIsRequired,
      addLabel,
      selectedId,
      isAdding,
      service,
      notifications,
      describeAddError,
      t,
    ],
  );

  const fieldTypeOptions = useMemo(
    () => FIELD_TYPES.map((value) => ({ value, label: t(`fieldTypes.${value}`) })),
    [t],
  );

  const selectedType = entityType ?? entityTypes.items.find((item) => item.id === selectedId) ?? null;
  const isEmbedded = entityType !== undefined;

  return (
    <div
      className={`krona-fields-screen ${className}`.trim()}
      data-testid="fields-screen-container"
      style={{
        padding: isEmbedded ? 0 : '24px',
        maxWidth: '1200px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      {!isEmbedded && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
          <h2
            data-testid="fields-title"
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
      )}

      <div style={{ display: 'flex', gap: '24px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        {!isEmbedded && (
          <section
            data-testid="entity-types-section"
            style={{ flex: '0 1 320px', minWidth: '240px', width: '100%' }}
          >
            <h3 style={SECTION_TITLE_STYLE}>{t('entityTypes.title')}</h3>
            {entityTypes.error ? (
              <ErrorBanner
                testId="entity-types-error-banner"
                title={t('errorTitle')}
                text={entityTypes.error}
                retryLabel={t('retry')}
                onRetry={() => void loadEntityTypes()}
              />
            ) : (
              <Card>
                {!entityTypes.isLoading && entityTypes.items.length === 0 ? (
                  <div data-testid="entity-types-empty" style={HINT_STYLE}>
                    <strong style={{ display: 'block', marginBottom: '4px' }}>
                      {t('entityTypes.empty')}
                    </strong>
                    <span>{t('entityTypes.emptyDescription')}</span>
                  </div>
                ) : (
                  <ul
                    data-testid="entity-types-list"
                    style={{ listStyle: 'none', margin: 0, padding: '8px 0' }}
                  >
                    {entityTypes.items.map((entityType) => {
                      const isSelected = entityType.id === selectedId;
                      return (
                        <li key={entityType.id}>
                          <button
                            type="button"
                            data-testid={`entity-type-${entityType.id}`}
                            aria-pressed={isSelected}
                            onClick={() => handleSelect(entityType.id)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '8px',
                              width: '100%',
                              padding: '10px 16px',
                              border: 'none',
                              borderLeft: isSelected
                                ? '3px solid var(--krona-gold, #B58F3E)'
                                : '3px solid transparent',
                              background: isSelected
                                ? 'var(--krona-bg-selected, #F5F1E6)'
                                : 'transparent',
                              cursor: 'pointer',
                              textAlign: 'left',
                              font: 'inherit',
                              color: 'var(--krona-text-primary, #252824)',
                            }}
                          >
                            <span style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                              <span
                                data-testid={`entity-type-name-${entityType.id}`}
                                style={{ fontWeight: 600 }}
                              >
                                {entityType.name}
                              </span>
                              <span
                                data-testid={`entity-type-slug-${entityType.id}`}
                                style={{ fontSize: '12px', color: 'var(--krona-text-muted, #8A8D86)' }}
                              >
                                {entityType.slug}
                              </span>
                            </span>
                            {entityType.is_system && (
                              <Badge
                                variant="info"
                                data-testid={`entity-type-system-${entityType.id}`}
                              >
                                {t('entityTypes.system')}
                              </Badge>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>
            )}
          </section>
        )}

        <section data-testid="fields-section" style={{ flex: '1 1 480px', minWidth: 0 }}>
          <h3 style={SECTION_TITLE_STYLE}>
            {selectedType ? `${t('fields.title')}: ${selectedType.name}` : t('fields.title')}
          </h3>
          {selectedId === null ? (
            <Card>
              <div data-testid="fields-choose-hint" style={HINT_STYLE}>
                {t('fields.chooseType')}
              </div>
            </Card>
          ) : fields.error ? (
            <ErrorBanner
              testId="fields-error-banner"
              title={t('errorTitle')}
              text={fields.error}
              retryLabel={t('retry')}
              onRetry={() => void loadFields(selectedId)}
            />
          ) : (
            <>
              <Card>
                {fields.skippedCount > 0 && (
                  <div
                    data-testid="fields-skipped-notice"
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
                        shown: fields.items.length,
                        total: fields.items.length + fields.skippedCount,
                        skippedCount: fields.skippedCount,
                        skippedReasons: fields.skippedReasons,
                      })}
                    </span>
                  </div>
                )}
                {fields.isLoading ? (
                  <div data-testid="fields-loading" style={HINT_STYLE}>
                    {t('loading')}
                  </div>
                ) : fields.items.length === 0 ? (
                  <div data-testid="fields-empty" style={HINT_STYLE}>
                    <strong style={{ display: 'block', marginBottom: '4px' }}>
                      {t('fields.empty')}
                    </strong>
                    <span>{t('fields.emptyDescription')}</span>
                  </div>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <table
                      data-testid="fields-table"
                      style={{ width: '100%', borderCollapse: 'collapse' }}
                    >
                      <thead>
                        <tr>
                          <th style={HEAD_CELL_STYLE}>{t('fields.columns.key')}</th>
                          <th style={HEAD_CELL_STYLE}>{t('fields.columns.fieldType')}</th>
                          <th style={HEAD_CELL_STYLE}>{t('fields.columns.required')}</th>
                          <th style={HEAD_CELL_STYLE}>{t('fields.columns.label')}</th>
                          <th style={{ ...HEAD_CELL_STYLE, textAlign: 'right' }}>
                            {t('fields.columns.actions')}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {fields.items.map((field) => (
                          <FieldRow
                            key={field.id}
                            field={field}
                            isSaving={savingFieldId === field.id}
                            onSave={(target, label, isRequired) =>
                              void handleSaveField(target, label, isRequired)
                            }
                          />
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              <Card>
                <form
                  data-testid="add-field-form"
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
                    <Input
                      id="add-field-label-input"
                      data-testid="add-field-label-input"
                      label={t('add.labelLabel')}
                      placeholder={t('add.labelPlaceholder')}
                      value={addLabel}
                      disabled={isAdding}
                      onChange={(e) => setAddLabel(e.target.value)}
                    />
                    <Select
                      id="add-field-type-select"
                      data-testid="add-field-type-select"
                      label={t('add.fieldTypeLabel')}
                      placeholder={t('add.fieldTypePlaceholder')}
                      options={fieldTypeOptions}
                      value={addFieldType}
                      disabled={isAdding}
                      onChange={(e) => {
                        const next = e.target.value;
                        setAddFieldType(isFieldType(next) ? next : '');
                      }}
                    />
                    <div data-testid="add-field-key-preview" aria-live="polite" style={PREVIEW_STYLE}>
                      {addKey !== null ? (
                        <>
                          <span>{t('add.keyPreview')}</span>
                          <code data-testid="add-field-key" style={PREVIEW_VALUE_STYLE}>
                            {addKey}
                          </code>
                        </>
                      ) : addLabel.trim() !== '' ? (
                        t('add.unslugifiable')
                      ) : (
                        t('add.keyHint')
                      )}
                    </div>
                    <div style={{ paddingBottom: '8px' }}>
                      <Checkbox
                        id="add-field-required-checkbox"
                        data-testid="add-field-required-checkbox"
                        label={t('add.requiredLabel')}
                        checked={addIsRequired}
                        disabled={isAdding}
                        onChange={(e) => setAddIsRequired(e.target.checked)}
                      />
                    </div>
                  </div>
                  <div style={{ marginTop: '12px' }}>
                    <Button
                      type="submit"
                      variant="primary"
                      data-testid="add-field-submit-btn"
                      disabled={isAdding || !canAdd}
                    >
                      {t('add.submit')}
                    </Button>
                  </div>
                  {addError && (
                    <div
                      data-testid="add-field-error"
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
    </div>
  );
}
