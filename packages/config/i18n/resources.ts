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

function mergeDeep<T extends Record<string, unknown>>(target: T, source: Record<string, unknown>): T {
  const result: Record<string, unknown> = { ...target };
  for (const [key, value] of Object.entries(source)) {
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      typeof result[key] === 'object' &&
      result[key] !== null &&
      !Array.isArray(result[key])
    ) {
      result[key] = mergeDeep(result[key] as Record<string, unknown>, value as Record<string, unknown>);
    } else {
      result[key] = value;
    }
  }
  return result as T;
}

const extraCommonRu = {
  auth: {
    domain: 'Домен организации',
    domainPlaceholder: 'my-org',
    domainStepSubtitle: 'Введите адрес организации для входа',
    next: 'Далее',
    changeOrganization: 'Сменить организацию',
    changeTenant: 'Сменить организацию',
    showPassword: 'Показать пароль',
    hidePassword: 'Скрыть пароль',
    errors: {
      tenantNotFound: 'Организация с таким адресом не найдена',
      tenant_not_found: 'Организация с таким адресом не найдена',
      serverUnavailable: 'Сервер недоступен, попробуйте позже',
      server_error: 'Сервер недоступен, попробуйте позже',
      mfaRequired: 'Для учётной записи включена двухфакторная проверка, вход пока недоступен',
      mfa_required: 'Для учётной записи включена двухфакторная проверка, вход пока недоступен',
    },
  },
};

const extraCommonEn = {
  auth: {
    domain: 'Organization domain',
    domainPlaceholder: 'my-org',
    domainStepSubtitle: 'Enter organization address to sign in',
    next: 'Next',
    changeOrganization: 'Change organization',
    changeTenant: 'Change organization',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    errors: {
      tenantNotFound: 'Organization with this address was not found',
      tenant_not_found: 'Organization with this address was not found',
      serverUnavailable: 'Server is unavailable, please try again later',
      server_error: 'Server is unavailable, please try again later',
      mfaRequired: 'Two-factor authentication is enabled for this account, sign in is not yet supported',
      mfa_required: 'Two-factor authentication is enabled for this account, sign in is not yet supported',
    },
  },
};

export const defaultResources: Resource = {
  ru: {
    common: mergeDeep(commonRu as unknown as Record<string, unknown>, extraCommonRu),
    navigation: navigationRu,
    crm: crmRu,
    settings: settingsRu,
    validation: validationRu,
    errors: errorsRu,
    updates: updatesRu,
  },
  en: {
    common: mergeDeep(commonEn as unknown as Record<string, unknown>, extraCommonEn),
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
