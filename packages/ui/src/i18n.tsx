import React, { createContext, useContext, useMemo } from 'react';

export const DEFAULT_TRANSLATIONS: Record<string, string> = {
  'ui.common.close': 'Закрыть',
  'ui.common.loading': 'Загрузка...',
  'ui.common.retry': 'Повторить',
  'ui.common.dismiss': 'Закрыть',
  'ui.button.loading': 'Загрузка...',
  'ui.pagination.prev': 'Назад',
  'ui.pagination.next': 'Вперед',
  'ui.pagination.page': 'Страница',
  'ui.pagination.of': 'из',
  'ui.empty.title': 'Нет данных',
  'ui.empty.description': 'Данные для отображения отсутствуют',
  'ui.error.title': 'Произошла ошибка',
  'ui.error.description': 'Не удалось выполнить действие. Попробуйте еще раз.',
  'ui.modal.close': 'Закрыть окно',
  'ui.drawer.close': 'Закрыть панель',
  'ui.alert.dismiss': 'Закрыть оповещение',
  'ui.toast.close': 'Закрыть оповещение',
  'ui.select.placeholder': 'Выберите значение...',
  'ui.avatar.default': 'Пользователь',
};

export function defaultTranslate(key: string, defaultFallback?: string): string {
  if (key in DEFAULT_TRANSLATIONS) {
    return DEFAULT_TRANSLATIONS[key] ?? key;
  }
  return defaultFallback ?? key;
}

export interface I18nContextValue {
  locale: string;
  t: (key: string, defaultFallback?: string) => string;
}

const defaultI18nContextValue: I18nContextValue = {
  locale: 'ru',
  t: defaultTranslate,
};

export const I18nContext = createContext<I18nContextValue>(defaultI18nContextValue);

export interface I18nProviderProps {
  locale?: string;
  translations?: Record<string, string>;
  children: React.ReactNode;
}

export function I18nProvider({
  locale = 'ru',
  translations = {},
  children,
}: I18nProviderProps): React.JSX.Element {
  const value = useMemo<I18nContextValue>(() => {
    return {
      locale,
      t: (key: string, defaultFallback?: string) => {
        if (translations[key] !== undefined) {
          return translations[key] ?? key;
        }
        return defaultTranslate(key, defaultFallback);
      },
    };
  }, [locale, translations]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
