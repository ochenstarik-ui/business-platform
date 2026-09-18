import './i18n.js';

export {
  ModuleSettingsScreen,
  collectDraft as collectSettingsDraft,
  draftFromValues as settingsDraftFromValues,
} from './ModuleSettingsScreen.js';
export type { ModuleSettingsScreenProps } from './ModuleSettingsScreen.js';

export {
  ModuleSettingsApiClient,
  MODULE_SETTINGS_UNAVAILABLE,
  SCHEMA_INVALID,
  SETTING_TYPES,
  fieldsFromSchema,
  isSettingType,
} from './module-settings-api-client.js';
export type {
  ModuleSettingsApiClientOptions,
  SettingFieldDto,
  SettingType,
  SettingsValues,
} from './module-settings-api-client.js';

export { moduleSettingsRu, moduleSettingsEn } from './i18n.js';
