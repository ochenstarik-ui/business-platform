import { i18n } from '@krona/config/i18n';
import type { i18n as I18nInstance } from 'i18next';

export const extraCommonRu = {
  auth: {
    domain: 'Домен организации',
    domainPlaceholder: 'my-org',
    domainStepSubtitle: 'Введите адрес организации для входа',
    organization: 'Организация',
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

export const extraCommonEn = {
  auth: {
    domain: 'Organization domain',
    domainPlaceholder: 'my-org',
    domainStepSubtitle: 'Enter organization address to sign in',
    organization: 'Organization',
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

export function registerAuthResources(targetI18n?: I18nInstance | null): void {
  const instances = [targetI18n, i18n].filter(
    (x): x is I18nInstance => !!x && typeof x.addResourceBundle === 'function',
  );
  for (const inst of instances) {
    try {
      inst.addResourceBundle('ru', 'common', extraCommonRu, true, true);
      inst.addResourceBundle('en', 'common', extraCommonEn, true, true);
      inst.addResourceBundle('ru', 'translation', extraCommonRu, true, true);
      inst.addResourceBundle('en', 'translation', extraCommonEn, true, true);
    } catch {
      // ignore
    }
  }
}

try {
  registerAuthResources(i18n);
} catch {
  // ignore
}
