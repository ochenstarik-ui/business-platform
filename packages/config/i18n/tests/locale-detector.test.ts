import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearPersistedLocale,
  getBrowserLocale,
  getPersistedLocale,
  LOCALE_STORAGE_KEY,
  setPersistedLocale,
} from '../index.js';

describe('i18n locale-detector environment & persistence (FND-CFG-32)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('when browser environment is absent (SSR / server)', () => {
    it('getPersistedLocale returns null when window is undefined', () => {
      vi.stubGlobal('window', undefined);
      expect(getPersistedLocale()).toBeNull();
    });

    it('getPersistedLocale returns null when window.localStorage is undefined', () => {
      vi.stubGlobal('window', { localStorage: undefined });
      expect(getPersistedLocale()).toBeNull();
    });

    it('setPersistedLocale does not throw and does nothing when window is undefined', () => {
      vi.stubGlobal('window', undefined);
      expect(() => setPersistedLocale('ru')).not.toThrow();
      expect(() => setPersistedLocale('en')).not.toThrow();
    });

    it('setPersistedLocale does not throw when window.localStorage is undefined', () => {
      vi.stubGlobal('window', { localStorage: undefined });
      expect(() => setPersistedLocale('ru')).not.toThrow();
    });

    it('clearPersistedLocale does not throw and does nothing when window is undefined', () => {
      vi.stubGlobal('window', undefined);
      expect(() => clearPersistedLocale()).not.toThrow();
    });

    it('clearPersistedLocale does not throw when window.localStorage is undefined', () => {
      vi.stubGlobal('window', { localStorage: undefined });
      expect(() => clearPersistedLocale()).not.toThrow();
    });

    it('getBrowserLocale returns null when window is undefined', () => {
      vi.stubGlobal('window', undefined);
      vi.stubGlobal('navigator', undefined);
      expect(getBrowserLocale()).toBeNull();
    });

    it('getBrowserLocale returns null when navigator is undefined', () => {
      vi.stubGlobal('window', {});
      vi.stubGlobal('navigator', undefined);
      expect(getBrowserLocale()).toBeNull();
    });
  });

  describe('when localStorage is available', () => {
    function createMockStorage(initial: Record<string, string> = {}) {
      const store = new Map<string, string>(Object.entries(initial));
      return {
        store,
        storage: {
          getItem: vi.fn((key: string): string | null => store.get(key) ?? null),
          setItem: vi.fn((key: string, val: string): void => {
            store.set(key, val);
          }),
          removeItem: vi.fn((key: string): void => {
            store.delete(key);
          }),
          clear: vi.fn((): void => {
            store.clear();
          }),
        },
      };
    }

    it('reads persisted locale when valid ru or en is stored', () => {
      const { storage } = createMockStorage({ [LOCALE_STORAGE_KEY]: 'en' });
      vi.stubGlobal('window', { localStorage: storage });

      expect(getPersistedLocale()).toBe('en');
      expect(storage.getItem).toHaveBeenCalledWith(LOCALE_STORAGE_KEY);
    });

    it('normalizes stored locale value (e.g. ru-RU -> ru, en_US -> en)', () => {
      const { storage, store } = createMockStorage({ [LOCALE_STORAGE_KEY]: 'ru-RU' });
      vi.stubGlobal('window', { localStorage: storage });

      expect(getPersistedLocale()).toBe('ru');

      store.set(LOCALE_STORAGE_KEY, 'en_US');
      expect(getPersistedLocale()).toBe('en');
    });

    it('returns null when stored value is invalid garbage or unsupported locale', () => {
      const { storage, store } = createMockStorage({ [LOCALE_STORAGE_KEY]: 'invalid_locale_xyz' });
      vi.stubGlobal('window', { localStorage: storage });

      expect(getPersistedLocale()).toBeNull();

      store.set(LOCALE_STORAGE_KEY, 'fr');
      expect(getPersistedLocale()).toBeNull();

      store.set(LOCALE_STORAGE_KEY, 'de');
      expect(getPersistedLocale()).toBeNull();

      store.set(LOCALE_STORAGE_KEY, '');
      expect(getPersistedLocale()).toBeNull();

      store.set(LOCALE_STORAGE_KEY, '   ');
      expect(getPersistedLocale()).toBeNull();
    });

    it('returns null when storage key is missing', () => {
      const { storage } = createMockStorage();
      vi.stubGlobal('window', { localStorage: storage });

      expect(getPersistedLocale()).toBeNull();
    });

    it('writes locale to localStorage with setPersistedLocale', () => {
      const { storage, store } = createMockStorage();
      vi.stubGlobal('window', { localStorage: storage });

      setPersistedLocale('ru');
      expect(storage.setItem).toHaveBeenCalledWith(LOCALE_STORAGE_KEY, 'ru');
      expect(store.get(LOCALE_STORAGE_KEY)).toBe('ru');

      setPersistedLocale('en');
      expect(storage.setItem).toHaveBeenCalledWith(LOCALE_STORAGE_KEY, 'en');
      expect(store.get(LOCALE_STORAGE_KEY)).toBe('en');
    });

    it('removes locale from localStorage with clearPersistedLocale', () => {
      const { storage, store } = createMockStorage({ [LOCALE_STORAGE_KEY]: 'en' });
      vi.stubGlobal('window', { localStorage: storage });

      clearPersistedLocale();
      expect(storage.removeItem).toHaveBeenCalledWith(LOCALE_STORAGE_KEY);
      expect(store.has(LOCALE_STORAGE_KEY)).toBe(false);
      expect(getPersistedLocale()).toBeNull();
    });

    it('handles localStorage access denial (private browsing / security error) without throwing', () => {
      const throwingStorage = {
        getItem: vi.fn(() => {
          throw new Error('SecurityError: localStorage access is denied in private browsing mode');
        }),
        setItem: vi.fn(() => {
          throw new Error('QuotaExceededError: storage quota exceeded');
        }),
        removeItem: vi.fn(() => {
          throw new Error('SecurityError: storage removal denied');
        }),
      };
      vi.stubGlobal('window', { localStorage: throwingStorage });

      expect(() => getPersistedLocale()).not.toThrow();
      expect(getPersistedLocale()).toBeNull();

      expect(() => setPersistedLocale('ru')).not.toThrow();
      expect(() => clearPersistedLocale()).not.toThrow();
    });
  });

  describe('getBrowserLocale', () => {
    it('prioritizes navigator.languages list before single navigator.language', () => {
      vi.stubGlobal('window', { document: {} });
      vi.stubGlobal('navigator', {
        languages: ['en-US', 'ru-RU'],
        language: 'ru-RU',
      });

      expect(getBrowserLocale()).toBe('en');

      vi.stubGlobal('navigator', {
        languages: ['ru-RU', 'en-US'],
        language: 'en-US',
      });

      expect(getBrowserLocale()).toBe('ru');
    });

    it('scans navigator.languages until a supported locale is found', () => {
      vi.stubGlobal('window', { document: {} });
      vi.stubGlobal('navigator', {
        languages: ['fr-FR', 'de-DE', 'en-GB'],
        language: 'ru-RU',
      });

      expect(getBrowserLocale()).toBe('en');
    });

    it('falls back to navigator.language when none of navigator.languages are supported', () => {
      vi.stubGlobal('window', { document: {} });
      vi.stubGlobal('navigator', {
        languages: ['fr-FR', 'de-DE', 'it-IT'],
        language: 'ru-RU',
      });

      expect(getBrowserLocale()).toBe('ru');
    });

    it('returns null when neither navigator.languages nor navigator.language is supported', () => {
      vi.stubGlobal('window', { document: {} });
      vi.stubGlobal('navigator', {
        languages: ['de-DE', 'fr-FR', 'es-ES'],
        language: 'it-IT',
      });

      expect(getBrowserLocale()).toBeNull();
    });

    it('handles empty navigator.languages array by falling back to navigator.language', () => {
      vi.stubGlobal('window', { document: {} });
      vi.stubGlobal('navigator', {
        languages: [],
        language: 'en-US',
      });

      expect(getBrowserLocale()).toBe('en');
    });

    it('handles non-array navigator.languages gracefully by using navigator.language', () => {
      vi.stubGlobal('window', { document: {} });
      vi.stubGlobal('navigator', {
        languages: null as unknown as string[],
        language: 'ru',
      });

      expect(getBrowserLocale()).toBe('ru');
    });

    it('returns null when both languages and language are empty or missing', () => {
      vi.stubGlobal('window', { document: {} });
      vi.stubGlobal('navigator', {
        languages: [],
        language: '',
      });

      expect(getBrowserLocale()).toBeNull();
    });
  });
});
