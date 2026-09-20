import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

import { isEntryModule } from '../src/index.js';
import * as browserEntry from '../src/index.browser.js';

describe('packages/core entry: isEntryModule (FND-API-80)', () => {
  describe('базовое поведение прямого запуска', () => {
    it('истинно, когда адрес модуля совпадает с первым доводом интерпретатора (абсолютный путь)', () => {
      const script = resolve('/srv/projects/business-platform/packages/core/dist/index.js');
      const url = pathToFileURL(script).href;
      expect(isEntryModule(url, ['node', script])).toBe(true);
    });

    it('истинно для относительного пути, вычисленного от текущего рабочего каталога', () => {
      const script = resolve(process.cwd(), 'packages/core/dist/index.js');
      const relativeScript = 'packages/core/dist/index.js';
      const url = pathToFileURL(script).href;
      expect(isEntryModule(url, ['node', relativeScript])).toBe(true);
      expect(isEntryModule(url, ['node', `./${relativeScript}`])).toBe(true);
    });

    it('истинно при использовании системного разделителя путей', () => {
      const script = resolve(process.cwd(), 'packages/core/dist/index.js');
      const url = pathToFileURL(script).href;
      const scriptWithSystemSep = script.split('/').join(sep);
      expect(isEntryModule(url, ['node', scriptWithSystemSep])).toBe(true);
    });
  });

  describe('отказ при несовпадении или ввозе как пакет', () => {
    it('ложно, когда запущен другой файл', () => {
      const script = resolve(process.cwd(), 'packages/core/dist/index.js');
      const other = resolve(process.cwd(), 'node_modules/vitest/vitest.mjs');
      const url = pathToFileURL(script).href;
      expect(isEntryModule(url, ['node', other])).toBe(false);
    });

    it('ложно, когда довода файла скрипта нет вовсе или массив argv пуст', () => {
      const script = resolve(process.cwd(), 'packages/core/dist/index.js');
      const url = pathToFileURL(script).href;
      expect(isEntryModule(url, ['node'])).toBe(false);
      expect(isEntryModule(url, [])).toBe(false);
    });

    it('ложно при пустом или невалидном moduleUrl', () => {
      const script = resolve(process.cwd(), 'packages/core/dist/index.js');
      expect(isEntryModule('', ['node', script])).toBe(false);
      expect(isEntryModule(undefined as unknown as string, ['node', script])).toBe(false);
    });

    it('ложно при пустом или нестроковом argv[1]', () => {
      const script = resolve(process.cwd(), 'packages/core/dist/index.js');
      const url = pathToFileURL(script).href;
      expect(isEntryModule(url, ['node', ''])).toBe(false);
      expect(isEntryModule(url, ['node', null as unknown as string])).toBe(false);
    });

    it('в текущем тестовом прогоне модуль ввезён, а не запущен напрямую', () => {
      const currentModuleUrl = import.meta.url;
      expect(isEntryModule(currentModuleUrl, process.argv)).toBe(false);
    });
  });

  describe('независимость от переменной окружения NODE_ENV', () => {
    it('isEntryModule не зависит от значения NODE_ENV', () => {
      const originalEnv = process.env.NODE_ENV;
      const script = resolve(process.cwd(), 'packages/core/dist/index.js');
      const url = pathToFileURL(script).href;

      try {
        process.env.NODE_ENV = 'test';
        expect(isEntryModule(url, ['node', script])).toBe(true);

        process.env.NODE_ENV = 'production';
        expect(isEntryModule(url, ['node', script])).toBe(true);

        process.env.NODE_ENV = 'development';
        expect(isEntryModule(url, ['node', script])).toBe(true);

        delete process.env.NODE_ENV;
        expect(isEntryModule(url, ['node', script])).toBe(true);
      } finally {
        process.env.NODE_ENV = originalEnv;
      }
    });
  });

  describe('поверхность экспортов и изоляция браузерного окружения', () => {
    it('isEntryModule экспортируется из корневого индекса пакета core', () => {
      expect(typeof isEntryModule).toBe('function');
    });

    it('isEntryModule НЕ экспортируется из браузерного индекса (src/index.browser.ts)', () => {
      const browserExports = browserEntry as Record<string, unknown>;
      expect(browserExports.isEntryModule).toBeUndefined();
    });
  });
});
