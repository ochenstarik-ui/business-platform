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

export function PlatformGeneratedSettings(_props: PlatformGeneratedSettingsProps) {
  return null;
}
