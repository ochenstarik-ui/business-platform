export type SettingsFieldType =
  | 'text'
  | 'integer'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'money'
  | 'select'
  | 'multiselect'
  | 'json';

export interface SettingsField {
  key: string;
  type: SettingsFieldType;
  label: string;
  required: boolean;
  description?: string;
  options?: ReadonlyArray<{ value: string; label: string }>;
}

export interface SettingsGroup {
  key: string;
  label: string;
  fields: SettingsField[];
}

export interface PlatformGeneratedSettingsProps {
  schema: { groups: SettingsGroup[] };
  values: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
  errors?: Record<string, string>;
  disabled?: boolean;
}

function inputValue(value: unknown): string | number {
  return typeof value === 'string' || typeof value === 'number' ? value : '';
}

function jsonValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === undefined || value === null) return '';

  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return '';
  }
}

function fieldId(groupKey: string, fieldKey: string): string {
  return `module-setting-${groupKey}-${fieldKey}`.replace(/[^a-zA-Z0-9_-]/g, '-');
}

interface GeneratedFieldProps {
  groupKey: string;
  field: SettingsField;
  value: unknown;
  error?: string | undefined;
  disabled: boolean;
  onChange: (key: string, value: unknown) => void;
}

function GeneratedField({
  groupKey,
  field,
  value,
  error,
  disabled,
  onChange,
}: GeneratedFieldProps): React.JSX.Element {
  const id = fieldId(groupKey, field.key);
  const helperText =
    field.type === 'money'
      ? [field.description, 'Minor units'].filter(Boolean).join(' · ')
      : field.description;
  const common = {
    id,
    label: field.label,
    required: field.required,
    disabled,
    error,
    helperText,
  };

  switch (field.type) {
    case 'boolean': {
      const descriptionId = field.description ? `${id}-helper` : undefined;
      const errorId = error ? `${id}-error` : undefined;
      return (
        <div className="krona-field-wrapper">
          <Checkbox
            id={id}
            label={field.label}
            required={field.required}
            disabled={disabled}
            checked={value === true}
            aria-describedby={[descriptionId, errorId].filter(Boolean).join(' ') || undefined}
            aria-invalid={error ? true : undefined}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
              onChange(field.key, event.currentTarget.checked)
            }
          />
          {field.description ? (
            <div id={descriptionId} className="krona-helper-text">
              {field.description}
            </div>
          ) : null}
          {error ? (
            <div id={errorId} className="krona-error-text" role="alert">
              {error}
            </div>
          ) : null}
        </div>
      );
    }
    case 'select':
      return (
        <Select
          {...common}
          options={[...(field.options ?? [])]}
          placeholder=""
          value={inputValue(value)}
          onChange={(event: React.ChangeEvent<HTMLSelectElement>) =>
            onChange(field.key, event.currentTarget.value)
          }
        />
      );
    case 'multiselect':
      return (
        <Select
          {...common}
          multiple
          options={[...(field.options ?? [])]}
          placeholder=""
          value={Array.isArray(value) ? value.map(String) : []}
          onChange={(event: React.ChangeEvent<HTMLSelectElement>) =>
            onChange(
              field.key,
              Array.from(
                event.currentTarget.selectedOptions,
                (option: HTMLOptionElement) => option.value,
              ),
            )
          }
        />
      );
    case 'json':
      return (
        <Textarea
          {...common}
          value={jsonValue(value)}
          onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) =>
            onChange(field.key, event.currentTarget.value)
          }
        />
      );
    case 'integer':
    case 'money':
      return (
        <Input
          {...common}
          type="number"
          step="1"
          value={inputValue(value)}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
            onChange(field.key, event.currentTarget.value)
          }
        />
      );
    case 'date':
    case 'datetime':
      return (
        <Input
          {...common}
          type={field.type === 'datetime' ? 'datetime-local' : 'date'}
          value={inputValue(value)}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
            onChange(field.key, event.currentTarget.value)
          }
        />
      );
    case 'text':
      return (
        <Input
          {...common}
          type="text"
          value={inputValue(value)}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
            onChange(field.key, event.currentTarget.value)
          }
        />
      );
  }
}

export function PlatformGeneratedSettings({
  schema,
  values,
  onChange,
  errors = {},
  disabled = false,
}: PlatformGeneratedSettingsProps): React.JSX.Element {
  if (schema.groups.length === 0) {
    return (
      <EmptyState title="No settings" description="This module has no configurable settings." />
    );
  }

  return (
    <div className="platform-generated-settings">
      {schema.groups.map((group) => (
        <Card key={group.key} header={<h2>{group.label}</h2>}>
          <div className="platform-generated-settings__fields">
            {group.fields.map((field) => (
              <GeneratedField
                key={field.key}
                groupKey={group.key}
                field={field}
                value={values[field.key]}
                error={errors[field.key]}
                disabled={disabled}
                onChange={onChange}
              />
            ))}
          </div>
        </Card>
      ))}
    </div>
  );
}
import React from 'react';
import { Card, Checkbox, EmptyState, Input, Select, Textarea } from '@krona/ui';
