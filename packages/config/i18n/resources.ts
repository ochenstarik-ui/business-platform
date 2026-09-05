import type { Resource } from 'i18next';
import type { Namespace, SupportedLocale } from './types.js';

import commonRu from '../../../locales/ru/common.json' with { type: 'json' };
import navigationRu from '../../../locales/ru/navigation.json' with { type: 'json' };
import crmRu from '../../../locales/ru/crm.json' with { type: 'json' };
import settingsRu from '../../../locales/ru/settings.json' with { type: 'json' };
import validationRu from '../../../locales/ru/validation.json' with { type: 'json' };
import errorsRu from '../../../locales/ru/errors.json' with { type: 'json' };
import updatesRu from '../../../locales/ru/updates.json' with { type: 'json' };

import commonEn from '../../../locales/en/common.json' with { type: 'json' };
import navigationEn from '../../../locales/en/navigation.json' with { type: 'json' };
import crmEn from '../../../locales/en/crm.json' with { type: 'json' };
import settingsEn from '../../../locales/en/settings.json' with { type: 'json' };
import validationEn from '../../../locales/en/validation.json' with { type: 'json' };
import errorsEn from '../../../locales/en/errors.json' with { type: 'json' };
import updatesEn from '../../../locales/en/updates.json' with { type: 'json' };

export const defaultResources: Resource = {
  ru: {
    common: commonRu,
    navigation: navigationRu,
    crm: crmRu,
    settings: settingsRu,
    validation: validationRu,
    errors: errorsRu,
    updates: updatesRu,
  },
  en: {
    common: commonEn,
    navigation: navigationEn,
    crm: crmEn,
    settings: settingsEn,
    validation: validationEn,
    errors: errorsEn,
    updates: updatesEn,
  },
};

export function getNamespaceResource(
  locale: SupportedLocale,
  ns: Namespace,
): Record<string, unknown> {
  const localeObj = defaultResources[locale];
  if (!localeObj) {
    return {};
  }
  return (localeObj[ns] as Record<string, unknown>) ?? {};
}
