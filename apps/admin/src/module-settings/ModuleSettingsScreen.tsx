import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card, ConfirmDialog, Input, Switch, Textarea, useNotifications } from '@krona/ui';
import type { Cursor } from '@krona/contracts';
import { useAuthSafe } from '../auth/index.js';
import { ApiError } from '../crm/contacts-api-client.js';
import { ModulesApiClient, type ModuleDto } from '../modules/modules-api-client.js';
import {
  ModuleSettingsApiClient,
  SCHEMA_INVALID,
  type SettingFieldDto,
  type SettingsValues,
} from './module-settings-api-client.js';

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

function isNotFound(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404;
}

interface ModulesState {
  items: readonly ModuleDto[];
  nextCursor: Cursor | null;
  hasMore: boolean;
  isLoading: boolean;
  isFetchingNextPage: boolean;
  error: string | null;
}

// `hasNone` is the 404 answer: the module is installed but declares no settings.
interface SettingsState {
  moduleId: string | null;
  fields: readonly SettingFieldDto[];
  values: SettingsValues;
  isLoading: boolean;
  hasNone: boolean;
  error: string | null;
}

// What the form holds per setting key: switch state for booleans, raw text for the rest.
// A key is present only when a stored value was shown for it or the owner touched it.
type DraftValues = Record<string, string | boolean>;

type DraftProblem =
  | { kind: 'requiredMissing'; key: string }
  | { kind: 'invalidInteger'; key: string }
  | { kind: 'invalidJson'; key: string };

type DraftResult =
  | { ok: true; values: SettingsValues }
  | { ok: false; problem: DraftProblem };

const EMPTY_MODULES: ModulesState = {
  items: [],
  nextCursor: null,
  hasMore: false,
  isLoading: true,
  isFetchingNextPage: false,
  error: null,
};

const EMPTY_SETTINGS: SettingsState = {
  moduleId: null,
  fields: [],
  values: {},
  isLoading: false,
  hasNone: false,
  error: null,
};

const INTEGER_PATTERN = /^-?\d+$/;

function hasOwn(record: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function valueAsText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

// Fills the form from the stored values. Keys the server did not send stay out of the
// draft, so an untouched empty field is not sent back as an empty value.
export function draftFromValues(
  fields: readonly SettingFieldDto[],
  values: SettingsValues,
): DraftValues {
  const draft: DraftValues = {};
  for (const field of fields) {
    if (!hasOwn(values, field.key)) continue;
    const value = values[field.key];
    if (value === null || value === undefined) continue;
    if (field.type === 'boolean') {
      draft[field.key] = value === true;
      continue;
    }
    if (field.type === 'json') {
      draft[field.key] = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
      continue;
    }
    draft[field.key] = valueAsText(value);
  }
  return draft;
}

// Turns the form draft into the `values` map of the request. Only what was entered goes
// out; an empty required field stops the request instead of being filled in here.
export function collectDraft(
  fields: readonly SettingFieldDto[],
  draft: DraftValues,
): DraftResult {
  const collected: SettingsValues = {};
  for (const field of fields) {
    const key = field.key;
    if (field.type === 'boolean') {
      if (hasOwn(draft, key)) collected[key] = draft[key] === true;
      continue;
    }
    const raw = typeof draft[key] === 'string' ? draft[key] : '';
    const trimmed = raw.trim();
    if (trimmed === '') {
      if (field.required) {
        return { ok: false, problem: { kind: 'requiredMissing', key } };
      }
      continue;
    }
    if (field.type === 'integer') {
      if (!INTEGER_PATTERN.test(trimmed)) {
        return { ok: false, problem: { kind: 'invalidInteger', key } };
      }
      collected[key] = Number(trimmed);
      continue;
    }
    if (field.type === 'json') {
      try {
        collected[key] = JSON.parse(trimmed) as unknown;
      } catch {
        return { ok: false, problem: { kind: 'invalidJson', key } };
      }
      continue;
    }
    collected[key] = trimmed;
  }
  return { ok: true, values: collected };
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

const INLINE_ERROR_STYLE: React.CSSProperties = {
  marginTop: '8px',
  fontSize: '13px',
  color: 'var(--krona-text-error, #9B1C1C)',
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

interface SettingInputProps {
  field: SettingFieldDto;
  value: string | boolean | undefined;
  disabled: boolean;
  onChange: (key: string, value: string | boolean) => void;
}

// One input built from the declared kind: a switch for yes/no, a number box for an
// integer, a multi-line box for JSON and a plain text box for everything else.
function SettingInput({ field, value, disabled, onChange }: SettingInputProps): React.JSX.Element {
  const { t } = useTranslation('moduleSettings');
  const caption = field.label || field.key;
  const label = field.required ? `${caption} (${t('settings.required')})` : caption;
  const testId = `setting-field-${field.key}`;
  const inputId = `setting-field-${field.key}`;
  const helperText =
    field.default !== undefined
      ? t('settings.defaultHint', {
          value:
            field.type === 'boolean'
              ? field.default === true
                ? t('settings.yes')
                : t('settings.no')
              : valueAsText(field.default),
        })
      : undefined;

  if (field.type === 'boolean') {
    return (
      <div style={{ paddingBottom: '8px' }}>
        <span data-testid={testId} data-setting-type="boolean">
          <Switch
            id={inputId}
            label={label}
            checked={value === true}
            disabled={disabled}
            onChange={(checked) => onChange(field.key, checked)}
          />
        </span>
        {helperText && (
          <div className="krona-helper-text" data-testid={`setting-default-${field.key}`}>
            {helperText}
          </div>
        )}
      </div>
    );
  }

  const text = typeof value === 'string' ? value : '';

  if (field.type === 'json') {
    return (
      <Textarea
        id={inputId}
        data-testid={testId}
        data-setting-type="json"
        label={label}
        placeholder={field.key}
        helperText={helperText}
        rows={4}
        required={field.required}
        value={text}
        disabled={disabled}
        onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => onChange(field.key, e.currentTarget.value)}
      />
    );
  }

  const isInteger = field.type === 'integer';
  return (
    <Input
      id={inputId}
      data-testid={testId}
      data-setting-type={isInteger ? 'integer' : 'text'}
      label={label}
      type={isInteger ? 'number' : 'text'}
      step={isInteger ? 1 : undefined}
      placeholder={field.key}
      helperText={helperText}
      required={field.required}
      value={text}
      disabled={disabled}
      onChange={(e) => onChange(field.key, e.target.value)}
    />
  );
}

export interface ModuleSettingsScreenProps {
  modulesService?: ModulesApiClient | undefined;
  settingsService?: ModuleSettingsApiClient | undefined;
  className?: string | undefined;
}

export function ModuleSettingsScreen({
  modulesService,
  settingsService,
  className = '',
}: ModuleSettingsScreenProps): React.JSX.Element {
  const { t } = useTranslation('moduleSettings');
  const notifications = useSafeNotifications();
  const auth = useAuthSafe();
  const accessToken = auth?.tokens?.accessToken;

  const defaultModulesService = useMemo<ModulesApiClient>(
    () =>
      new ModulesApiClient({
        getAccessToken: () => accessToken,
      }),
    [accessToken],
  );

  const defaultSettingsService = useMemo<ModuleSettingsApiClient>(
    () =>
      new ModuleSettingsApiClient({
        getAccessToken: () => accessToken,
      }),
    [accessToken],
  );

  const modulesClient = modulesService ?? defaultModulesService;
  const settingsClient = settingsService ?? defaultSettingsService;

  const [modules, setModules] = useState<ModulesState>(EMPTY_MODULES);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [settings, setSettings] = useState<SettingsState>(EMPTY_SETTINGS);
  const [draft, setDraft] = useState<DraftValues>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isResetting, setIsResetting] = useState<boolean>(false);
  const [isConfirmingReset, setIsConfirmingReset] = useState<boolean>(false);

  const describeModulesError = useCallback(
    (err: unknown): string => {
      if (isUnavailable(err)) return t('modulesUnavailable');
      const msg = err instanceof Error ? err.message : String(err);
      return msg || t('errorTitle');
    },
    [t],
  );

  const describeSettingsError = useCallback(
    (err: unknown): string => {
      if (isUnavailable(err)) return t('settingsUnavailable');
      if (err instanceof ApiError && err.code === SCHEMA_INVALID) return t('schemaInvalid');
      const msg = err instanceof Error ? err.message : String(err);
      return msg || t('errorTitle');
    },
    [t],
  );

  const loadModules = useCallback(async () => {
    setModules((prev) => ({ ...prev, isLoading: true, error: null }));
    try {
      const page = await modulesClient.listModules();
      setModules({
        items: page.items,
        nextCursor: page.nextCursor ? (page.nextCursor as Cursor) : null,
        hasMore: Boolean(page.hasMore),
        isLoading: false,
        isFetchingNextPage: false,
        error: null,
      });
    } catch (err) {
      setModules({ ...EMPTY_MODULES, isLoading: false, error: describeModulesError(err) });
    }
  }, [modulesClient, describeModulesError]);

  useEffect(() => {
    void loadModules();
  }, [loadModules]);

  const handleLoadMore = useCallback(async () => {
    const cursor = modules.nextCursor;
    if (cursor === null || modules.isFetchingNextPage) return;
    setModules((prev) => ({ ...prev, isFetchingNextPage: true }));
    try {
      const page = await modulesClient.listModules({ cursor });
      setModules((prev) => ({
        ...prev,
        items: [...prev.items, ...page.items],
        nextCursor: page.nextCursor ? (page.nextCursor as Cursor) : null,
        hasMore: Boolean(page.hasMore),
        isFetchingNextPage: false,
      }));
    } catch (err) {
      setModules((prev) => ({ ...prev, isFetchingNextPage: false }));
      notifications?.notify.error(describeModulesError(err));
    }
  }, [modules.nextCursor, modules.isFetchingNextPage, modulesClient, notifications, describeModulesError]);

  // The description and the current values are read together: an input cannot be drawn
  // without its kind, and a value cannot be shown without its input.
  const loadSettings = useCallback(
    async (moduleId: string) => {
      setSettings({ ...EMPTY_SETTINGS, moduleId, isLoading: true });
      setDraft({});
      setFormError(null);
      try {
        const [fields, values] = await Promise.all([
          settingsClient.getSchema(moduleId),
          settingsClient.getValues(moduleId),
        ]);
        setSettings((prev) =>
          prev.moduleId === moduleId
            ? { moduleId, fields, values, isLoading: false, hasNone: false, error: null }
            : prev,
        );
        setDraft(draftFromValues(fields, values));
      } catch (err) {
        if (isNotFound(err)) {
          setSettings((prev) =>
            prev.moduleId === moduleId ? { ...EMPTY_SETTINGS, moduleId, hasNone: true } : prev,
          );
          return;
        }
        const text = describeSettingsError(err);
        setSettings((prev) =>
          prev.moduleId === moduleId ? { ...EMPTY_SETTINGS, moduleId, error: text } : prev,
        );
      }
    },
    [settingsClient, describeSettingsError],
  );

  const handleSelect = useCallback(
    (moduleId: string) => {
      setSelectedId(moduleId);
      setIsConfirmingReset(false);
      void loadSettings(moduleId);
    },
    [loadSettings],
  );

  const setDraftValue = useCallback((key: string, value: string | boolean) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setFormError(null);
  }, []);

  const describeWriteError = useCallback(
    (err: unknown, fallbackKey: string): string => {
      if (isUnavailable(err)) return t('settingsUnavailable');
      if (err instanceof ApiError && err.status === 400) return t('settings.invalid');
      if (isNotFound(err)) return t('settings.noSettings');
      return t(fallbackKey);
    },
    [t],
  );

  const handleSaveSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const moduleId = settings.moduleId;
      if (moduleId === null || isSaving || isResetting || settings.fields.length === 0) return;
      const result = collectDraft(settings.fields, draft);
      if (!result.ok) {
        setFormError(t(`settings.${result.problem.kind}`, { key: result.problem.key }));
        return;
      }
      setFormError(null);
      setIsSaving(true);
      try {
        const saved = await settingsClient.setValues(moduleId, result.values);
        setSettings((prev) => (prev.moduleId === moduleId ? { ...prev, values: saved } : prev));
        setDraft(draftFromValues(settings.fields, saved));
        notifications?.notify.success(t('settings.saveSuccess'));
      } catch (err) {
        const text = describeWriteError(err, 'settings.saveError');
        setFormError(text);
        notifications?.notify.error(text);
      } finally {
        setIsSaving(false);
      }
    },
    [settings.moduleId, settings.fields, draft, isSaving, isResetting, settingsClient, notifications, describeWriteError, t],
  );

  const handleConfirmReset = useCallback(async () => {
    const moduleId = settings.moduleId;
    if (moduleId === null || isResetting) return;
    setIsResetting(true);
    try {
      const restored = await settingsClient.resetValues(moduleId);
      setSettings((prev) => (prev.moduleId === moduleId ? { ...prev, values: restored } : prev));
      setDraft(draftFromValues(settings.fields, restored));
      setFormError(null);
      setIsConfirmingReset(false);
      notifications?.notify.success(t('settings.resetSuccess'));
    } catch (err) {
      const text = describeWriteError(err, 'settings.resetError');
      setFormError(text);
      notifications?.notify.error(text);
    } finally {
      setIsResetting(false);
    }
  }, [settings.moduleId, settings.fields, isResetting, settingsClient, notifications, describeWriteError, t]);

  const selectedModule = modules.items.find((item) => item.module_id === selectedId) ?? null;
  const isBusy = isSaving || isResetting;

  return (
    <div
      className={`krona-module-settings-screen ${className}`.trim()}
      data-testid="module-settings-screen-container"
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
          data-testid="module-settings-title"
          style={{
            margin: 0,
            fontSize: '20px',
            fontWeight: 600,
            color: 'var(--krona-text-primary, #252824)',
          }}
        >
          {t('title')}
        </h2>
        {modules.isLoading && (
          <span
            data-testid="modules-loading-badge"
            style={{ fontSize: '12px', color: 'var(--krona-text-muted, #8A8D86)' }}
          >
            {t('loading')}
          </span>
        )}
      </div>

      <div style={{ display: 'flex', gap: '24px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <section
          data-testid="modules-section"
          style={{ flex: '0 1 320px', minWidth: '240px', width: '100%' }}
        >
          <h3 style={SECTION_TITLE_STYLE}>{t('modules.title')}</h3>
          {modules.error ? (
            <ErrorBanner
              testId="modules-error-banner"
              title={t('errorTitle')}
              text={modules.error}
              retryLabel={t('retry')}
              onRetry={() => void loadModules()}
            />
          ) : (
            <Card>
              {!modules.isLoading && modules.items.length === 0 ? (
                <div data-testid="modules-empty" style={HINT_STYLE}>
                  <strong style={{ display: 'block', marginBottom: '4px' }}>
                    {t('modules.empty')}
                  </strong>
                  <span>{t('modules.emptyDescription')}</span>
                </div>
              ) : (
                <>
                  <ul
                    data-testid="modules-list"
                    style={{ listStyle: 'none', margin: 0, padding: '8px 0' }}
                  >
                    {modules.items.map((module) => {
                      const isSelected = module.module_id === selectedId;
                      return (
                        <li key={module.module_id}>
                          <button
                            type="button"
                            data-testid={`module-item-${module.module_id}`}
                            aria-pressed={isSelected}
                            onClick={() => handleSelect(module.module_id)}
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '2px',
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
                            <span
                              data-testid={`module-item-name-${module.module_id}`}
                              style={{ fontWeight: 600 }}
                            >
                              {module.module_id}
                            </span>
                            <span
                              data-testid={`module-item-state-${module.module_id}`}
                              style={{ fontSize: '12px', color: 'var(--krona-text-muted, #8A8D86)' }}
                            >
                              {t(`modules.states.${module.state}`)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  {modules.hasMore && (
                    <div style={{ padding: '0 16px 12px', textAlign: 'center' }}>
                      <Button
                        variant="secondary"
                        size="sm"
                        data-testid="modules-load-more-btn"
                        disabled={modules.isFetchingNextPage}
                        onClick={() => void handleLoadMore()}
                      >
                        {t('modules.loadMore')}
                      </Button>
                    </div>
                  )}
                </>
              )}
            </Card>
          )}
        </section>

        <section data-testid="settings-section" style={{ flex: '1 1 480px', minWidth: 0 }}>
          <h3 style={SECTION_TITLE_STYLE}>
            {selectedModule ? `${t('settings.title')}: ${selectedModule.module_id}` : t('settings.title')}
          </h3>
          {selectedId === null ? (
            <Card>
              <div data-testid="settings-choose-hint" style={HINT_STYLE}>
                {t('settings.chooseModule')}
              </div>
            </Card>
          ) : settings.error ? (
            <ErrorBanner
              testId="settings-error-banner"
              title={t('errorTitle')}
              text={settings.error}
              retryLabel={t('retry')}
              onRetry={() => void loadSettings(selectedId)}
            />
          ) : settings.isLoading ? (
            <Card>
              <div data-testid="settings-loading" style={HINT_STYLE}>
                {t('loading')}
              </div>
            </Card>
          ) : settings.hasNone || settings.fields.length === 0 ? (
            <Card>
              <div data-testid="settings-none" style={HINT_STYLE}>
                <strong style={{ display: 'block', marginBottom: '4px' }}>
                  {t('settings.noSettings')}
                </strong>
                <span>{t('settings.noSettingsDescription')}</span>
              </div>
            </Card>
          ) : (
            <Card>
              <form
                data-testid="settings-form"
                noValidate
                onSubmit={(e) => void handleSaveSubmit(e)}
                style={{ padding: '16px 20px' }}
              >
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                    gap: '12px',
                    alignItems: 'end',
                  }}
                >
                  {settings.fields.map((field) => (
                    <SettingInput
                      key={field.key}
                      field={field}
                      value={draft[field.key]}
                      disabled={isBusy}
                      onChange={setDraftValue}
                    />
                  ))}
                </div>
                <div style={{ marginTop: '16px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <Button
                    type="submit"
                    variant="primary"
                    data-testid="settings-save-btn"
                    disabled={isBusy}
                  >
                    {t('settings.save')}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    data-testid="settings-reset-btn"
                    disabled={isBusy}
                    onClick={() => setIsConfirmingReset(true)}
                  >
                    {t('settings.reset')}
                  </Button>
                </div>
                {formError && (
                  <div data-testid="settings-form-error" role="alert" style={INLINE_ERROR_STYLE}>
                    {formError}
                  </div>
                )}
              </form>
            </Card>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={isConfirmingReset}
        onConfirm={() => void handleConfirmReset()}
        onCancel={() => setIsConfirmingReset(false)}
        title={t('settings.resetTitle')}
        message={selectedId ? `${t('settings.resetMessage')} (${selectedId})` : ''}
        confirmLabel={t('settings.resetConfirm')}
        cancelLabel={t('settings.resetCancel')}
        destructive={true}
        loading={isResetting}
      />
    </div>
  );
}
