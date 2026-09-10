import { describe, it, expect } from 'vitest';
import { applyEnvOverrides, type ApplyEnvOverridesOptions } from '../src/index.js';

describe('CFG-14 — applyEnvOverrides', () => {
  describe('Requirement 1: Разделитель и приведение сегментов к нижнему регистру', () => {
    it('splits env key by default delimiter "__" into nested object path', () => {
      const result = applyEnvOverrides({}, { SERVER__PORT: '8080' });
      expect(result).toEqual({ server: { port: '8080' } });
    });

    it('converts segments to lower case', () => {
      const result = applyEnvOverrides({}, {
        SERVER__HOST__NAME: 'api.krona.local',
        DATABASE__POOL_SIZE: '10',
        MyServer__HttpPort: '3000',
      });
      expect(result).toEqual({
        server: { host: { name: 'api.krona.local' } },
        database: { pool_size: '10' },
        myserver: { httpport: '3000' },
      });
    });

    it('supports deep nesting with multiple delimiters', () => {
      const result = applyEnvOverrides({}, {
        A__B__C__D__E: 'deep-value',
      });
      expect(result).toEqual({
        a: { b: { c: { d: { e: 'deep-value' } } } },
      });
    });

    it('supports custom delimiter via options', () => {
      const opts: ApplyEnvOverridesOptions = { delimiter: '.' };
      const result = applyEnvOverrides({}, {
        'server.port': '8080',
        'database.primary.host': 'db.local',
      }, opts);
      expect(result).toEqual({
        server: { port: '8080' },
        database: { primary: { host: 'db.local' } },
      });
    });

    it('supports single-character delimiter like "_"', () => {
      const opts: ApplyEnvOverridesOptions = { delimiter: '_' };
      const result = applyEnvOverrides({}, {
        SERVER_PORT: '9000',
        APP_NAME: 'krona',
      }, opts);
      expect(result).toEqual({
        server: { port: '9000' },
        app: { name: 'krona' },
      });
    });

    it('supports multi-character custom delimiter like "::"', () => {
      const opts: ApplyEnvOverridesOptions = { delimiter: '::' };
      const result = applyEnvOverrides({}, {
        'SERVER::PORT': '8080',
      }, opts);
      expect(result).toEqual({
        server: { port: '8080' },
      });
    });
  });

  describe('Requirement 2: Глубокая копия base и иммутабельность', () => {
    it('returns a new object instance without mutating base', () => {
      const base = { server: { port: 3000 } };
      const result = applyEnvOverrides(base, { SERVER__PORT: '8080' });

      expect(result).toEqual({ server: { port: '8080' } });
      expect(result).not.toBe(base);
      expect(base.server.port).toBe(3000);
    });

    it('does not mutate nested objects in base', () => {
      const nested = { port: 3000, ssl: true };
      const base = { server: nested };
      const result = applyEnvOverrides(base, { SERVER__PORT: '9000' });

      expect(nested.port).toBe(3000);
      expect(base.server.port).toBe(3000);
      expect(result.server).not.toBe(nested);
      expect(result.server).toEqual({ port: '9000', ssl: true });
    });

    it('preserves existing non-overridden properties from base across multiple levels', () => {
      const base = {
        app: {
          name: 'krona-service',
          version: 1,
          features: {
            auth: true,
            billing: false,
          },
        },
        timeout: 5000,
      };

      const result = applyEnvOverrides(base, {
        APP__FEATURES__BILLING: 'true',
        TIMEOUT: '10000',
      });

      expect(result).toEqual({
        app: {
          name: 'krona-service',
          version: 1,
          features: {
            auth: true,
            billing: 'true',
          },
        },
        timeout: '10000',
      });
      // Base was untouched
      expect(base.app.features.billing).toBe(false);
      expect(base.timeout).toBe(5000);
    });

    it('modifying returned object does not affect base object', () => {
      const base = { config: { inner: 'old' } };
      const result = applyEnvOverrides(base, {});

      (result.config as Record<string, unknown>).inner = 'modified';
      expect(base.config.inner).toBe('old');
    });
  });

  describe('Requirement 3: Пропуск undefined значений', () => {
    it('skips env entries with undefined values', () => {
      const result = applyEnvOverrides({}, {
        SERVER__PORT: '8080',
        SERVER__HOST: undefined,
        DATABASE__URL: undefined,
      });

      expect(result).toEqual({
        server: { port: '8080' },
      });
    });

    it('does not overwrite existing base property if env value is undefined', () => {
      const base = {
        server: { host: 'localhost', port: 3000 },
      };
      const result = applyEnvOverrides(base, {
        SERVER__HOST: undefined,
        SERVER__PORT: '8080',
      });

      expect(result).toEqual({
        server: { host: 'localhost', port: '8080' },
      });
      expect(base.server.host).toBe('localhost');
    });

    it('applies empty string "" as a valid defined value', () => {
      const base = { server: { token: 'secret' } };
      const result = applyEnvOverrides(base, { SERVER__TOKEN: '' });

      expect(result).toEqual({
        server: { token: '' },
      });
    });

    it('returns deep clone of base when all env entries are undefined', () => {
      const base = { server: { port: 3000 } };
      const result = applyEnvOverrides(base, {
        A__B: undefined,
        C: undefined,
      });

      expect(result).toEqual({ server: { port: 3000 } });
      expect(result).not.toBe(base);
    });
  });

  describe('Requirement 4: opts.prefix фильтрация и срезание префикса', () => {
    it('applies only keys starting with PREFIX<delimiter> and strips the prefix', () => {
      const result = applyEnvOverrides({}, {
        APP__SERVER__PORT: '8080',
        SERVER__PORT: '9000',
        OTHER__KEY: 'val',
      }, { prefix: 'APP' });

      expect(result).toEqual({
        server: { port: '8080' },
      });
    });

    it('ignores keys without matching prefix when prefix is specified', () => {
      const result = applyEnvOverrides({ existing: 'val' }, {
        SERVER__PORT: '8080',
        DATABASE__URL: 'postgres://...',
      }, { prefix: 'MYAPP' });

      expect(result).toEqual({
        existing: 'val',
      });
    });

    it('requires exact PREFIX<delimiter> boundary and ignores keys where prefix is only a substring', () => {
      const result = applyEnvOverrides({}, {
        APPLICATION__PORT: '8080',
        APP_SERVER__PORT: '9000',
        APP__SERVER__PORT: '3000',
      }, { prefix: 'APP' });

      expect(result).toEqual({
        server: { port: '3000' },
      });
    });

    it('ignores key that matches prefix exactly without delimiter', () => {
      const result = applyEnvOverrides({}, {
        APP: 'some-value',
        APP__KEY: 'valid',
      }, { prefix: 'APP' });

      expect(result).toEqual({
        key: 'valid',
      });
    });

    it('works with custom prefix and custom delimiter together', () => {
      const opts: ApplyEnvOverridesOptions = {
        prefix: 'KRONA',
        delimiter: '.',
      };
      const result = applyEnvOverrides({}, {
        'KRONA.SERVER.PORT': '8080',
        'KRONA.DB.HOST': 'localhost',
        'OTHER.SERVER.PORT': '9999',
        'KRONA': 'ignored',
      }, opts);

      expect(result).toEqual({
        server: { port: '8080' },
        db: { host: 'localhost' },
      });
    });

    it('supports top-level key under prefix: PREFIX__FOO -> foo', () => {
      const result = applyEnvOverrides({}, {
        APP__ENV: 'production',
        APP__PORT: '4000',
      }, { prefix: 'APP' });

      expect(result).toEqual({
        env: 'production',
        port: '4000',
      });
    });
  });

  describe('Requirement 5: Значения остаются строками', () => {
    it('preserves numeric string without type coercion', () => {
      const result = applyEnvOverrides({}, {
        SERVER__PORT: '8080',
        METRICS__COUNT: '0',
        SETTINGS__NEGATIVE: '-42',
      });

      expect(result).toEqual({
        server: { port: '8080' },
        metrics: { count: '0' },
        settings: { negative: '-42' },
      });
      expect(typeof (result.server as Record<string, unknown>).port).toBe('string');
      expect(typeof (result.metrics as Record<string, unknown>).count).toBe('string');
    });

    it('preserves boolean strings without converting to boolean', () => {
      const result = applyEnvOverrides({}, {
        FEATURE__FLAG_A: 'true',
        FEATURE__FLAG_B: 'false',
      });

      expect(result).toEqual({
        feature: { flag_a: 'true', flag_b: 'false' },
      });
      expect(typeof (result.feature as Record<string, unknown>).flag_a).toBe('string');
      expect(typeof (result.feature as Record<string, unknown>).flag_b).toBe('string');
    });

    it('preserves JSON strings without parsing', () => {
      const jsonStr = '{"subKey":123,"arr":[1,2]}';
      const result = applyEnvOverrides({}, {
        CONFIG__PAYLOAD: jsonStr,
      });

      expect(result).toEqual({
        config: { payload: jsonStr },
      });
      expect(typeof (result.config as Record<string, unknown>).payload).toBe('string');
    });
  });

  describe('Requirement 6: Замена промежуточного скаляра объектом (env выигрывает)', () => {
    it('replaces an existing string scalar in base when env path traverses it', () => {
      const base = { server: 'simple-string' };
      const result = applyEnvOverrides(base, { SERVER__PORT: '8080' });

      expect(result).toEqual({
        server: { port: '8080' },
      });
    });

    it('replaces an existing number scalar in base when env path traverses it', () => {
      const base = { db: 123 };
      const result = applyEnvOverrides(base, { DB__HOST: 'localhost' });

      expect(result).toEqual({
        db: { host: 'localhost' },
      });
    });

    it('replaces an existing boolean scalar in base when env path traverses it', () => {
      const base = { auth: true };
      const result = applyEnvOverrides(base, { AUTH__ENABLED: 'true', AUTH__METHOD: 'jwt' });

      expect(result).toEqual({
        auth: { enabled: 'true', method: 'jwt' },
      });
    });

    it('replaces null in base when env path traverses it', () => {
      const base = { cache: null };
      const result = applyEnvOverrides(base, { CACHE__REDIS__URL: 'redis://...' });

      expect(result).toEqual({
        cache: { redis: { url: 'redis://...' } },
      });
    });

    it('replaces primitive at deeper levels when traversed', () => {
      const base = { a: { b: 42 } };
      const result = applyEnvOverrides(base, { A__B__C__D: 'val' });

      expect(result).toEqual({
        a: { b: { c: { d: 'val' } } },
      });
    });

    it('replaces array in base when env path traverses it as an object', () => {
      const base = { endpoints: ['http://a', 'http://b'] };
      const result = applyEnvOverrides(base, { ENDPOINTS__PRIMARY: 'http://c' });

      expect(result).toEqual({
        endpoints: { primary: 'http://c' },
      });
    });

    it('replaces existing nested object if env key directly targets it with scalar', () => {
      const base = { server: { port: 8080, host: 'localhost' } };
      const result = applyEnvOverrides(base, { SERVER: 'off' });

      expect(result).toEqual({
        server: 'off',
      });
    });
  });

  describe('Requirement 7: Защита от prototype-pollution', () => {
    it('ignores "__proto__" segment in env path', () => {
      const beforePollution = ({} as Record<string, unknown>).polluted;
      expect(beforePollution).toBeUndefined();

      const result = applyEnvOverrides({}, {
        '__PROTO____POLLUTED': 'evil',
        'SERVER____PROTO____POLLUTED': 'evil',
      });

      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
      expect((result as Record<string, unknown>).polluted).toBeUndefined();
    });

    it('ignores "constructor" segment in env path', () => {
      const result = applyEnvOverrides({}, {
        'CONSTRUCTOR__PROTOTYPE__POLLUTED': 'evil',
        'SERVER__CONSTRUCTOR__PROTOTYPE__POLLUTED': 'evil',
      });

      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
      expect((result as Record<string, unknown>).polluted).toBeUndefined();
    });

    it('ignores "prototype" segment in env path', () => {
      const result = applyEnvOverrides({}, {
        'PROTOTYPE__POLLUTED': 'evil',
        'SERVICE__PROTOTYPE__POLLUTED': 'evil',
      });

      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
      expect((result as Record<string, unknown>).polluted).toBeUndefined();
    });

    it('ignores prototype-pollution keys regardless of segment casing', () => {
      const result = applyEnvOverrides({}, {
        '__Proto____POLLUTED': 'evil',
        'Constructor__PROTOTYPE__ATTACK': 'evil',
        'PROTOTYPE__ATTACK': 'evil',
      });

      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      expect(({} as Record<string, unknown>).attack).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'attack')).toBe(false);
      expect(result).toBeDefined();
    });

    it('ignores top-level prototype pollution keys without delimiter', () => {
      const result = applyEnvOverrides({}, {
        '__proto__': 'evil',
        'constructor': 'evil',
        'prototype': 'evil',
      });

      expect(({} as Record<string, unknown>).evil).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'evil')).toBe(false);
      expect(result).toBeDefined();
    });
  });

  describe('Requirement 8: Отсутствие throw и ключи без разделителя', () => {
    it('sets top-level property when env key has no delimiter', () => {
      const result = applyEnvOverrides({}, {
        FOO: 'bar',
        PORT: '3000',
        NODE_ENV: 'production',
      });

      expect(result).toEqual({
        foo: 'bar',
        port: '3000',
        node_env: 'production',
      });
    });

    it('handles empty base and empty env without throwing', () => {
      expect(applyEnvOverrides({}, {})).toEqual({});
      expect(applyEnvOverrides({}, {}, { prefix: 'APP', delimiter: '__' })).toEqual({});
    });

    it('merges multiple sibling keys into the same nested object correctly', () => {
      const result = applyEnvOverrides({}, {
        SERVER__HOST: '0.0.0.0',
        SERVER__PORT: '8080',
        SERVER__SSL__ENABLED: 'true',
        SERVER__SSL__CERT: '/path/to/cert',
      });

      expect(result).toEqual({
        server: {
          host: '0.0.0.0',
          port: '8080',
          ssl: {
            enabled: 'true',
            cert: '/path/to/cert',
          },
        },
      });
    });

    it('handles complex mix of base config, top-level env, and nested overrides', () => {
      const base = {
        app: {
          name: 'krona',
          server: {
            host: '127.0.0.1',
            port: 3000,
          },
        },
        env: 'development',
      };

      const env = {
        ENV: 'staging',
        APP__SERVER__PORT: '8080',
        APP__SERVER__LOG_LEVEL: 'debug',
        NEW_TOP_LEVEL: 'hello',
      };

      const result = applyEnvOverrides(base, env);

      expect(result).toEqual({
        app: {
          name: 'krona',
          server: {
            host: '127.0.0.1',
            port: '8080',
            log_level: 'debug',
          },
        },
        env: 'staging',
        new_top_level: 'hello',
      });
    });

    it('handles empty string segments or keys gracefully without throwing', () => {
      expect(() => {
        applyEnvOverrides({}, { '': 'empty-key', '   ': 'spaces' });
      }).not.toThrow();
    });
  });
});
