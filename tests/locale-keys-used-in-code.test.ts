import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import {
  findSourceFiles,
  collectCodeKeys,
  checkCodeKeys,
  checkLocales,
} from '../scripts/check-locales.mjs';
import { getProductionSourceFiles } from './repo-walk.js';

/**
 * Нормализация путей файловой системы:
 * приведение к POSIX-стилю (прямые слеши) в одном месте на файл
 * для одинакового поведения на Windows и Linux.
 */
const normalizePath = (p: string): string => p.replace(/\\/g, '/');

const ROOT = normalizePath(resolve('.'));

interface StaticCodeKey {
  file: string;
  line: number;
  key: string;
  namespace: string;
  path: string;
}

interface DynamicCodeCall {
  file: string;
  line: number;
  raw: string;
}

interface CollectCodeKeysResult {
  staticKeys: StaticCodeKey[];
  dynamicCount: number;
  dynamicCalls: DynamicCodeCall[];
}

interface CodeKeyProblem {
  file: string;
  line?: number;
  key?: string;
  message: string;
}

interface CheckLocalesResult {
  ok: boolean;
  problems: CodeKeyProblem[];
  dynamicCount?: number;
}

describe('FND-CORE-75: проверка наличия в локалях ключей перевода, используемых в коде', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = normalizePath(mkdtempSync(join(tmpdir(), 'fnd-core-75-')));
  });

  afterEach(() => {
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('экспортирует требуемые функции с ожидаемыми сигнатурами', () => {
    expect(typeof findSourceFiles).toBe('function');
    expect(typeof collectCodeKeys).toBe('function');
    expect(typeof checkCodeKeys).toBe('function');
    expect(typeof checkLocales).toBe('function');
  });

  describe('К3: Сбор не хардкодится — динамический обход исходников apps/**/src и packages/**/src', () => {
    it('находит файлы исходников только в целевых каталогах и игнорирует постороннее', () => {
      const appSrc = join(tempDir, 'apps', 'web', 'src');
      mkdirSync(appSrc, { recursive: true });
      writeFileSync(join(appSrc, 'App.tsx'), 'export const App = () => null;\n');

      const pkgSrc = join(tempDir, 'packages', 'ui', 'src');
      mkdirSync(pkgSrc, { recursive: true });
      writeFileSync(join(pkgSrc, 'Button.ts'), 'export const Button = () => null;\n');

      const ignoredDir = join(tempDir, 'apps', 'web', 'public');
      mkdirSync(ignoredDir, { recursive: true });
      writeFileSync(join(ignoredDir, 'mock.png'), 'binary');

      const nodeModulesDir = join(tempDir, 'packages', 'ui', 'node_modules', 'foo', 'src');
      mkdirSync(nodeModulesDir, { recursive: true });
      writeFileSync(join(nodeModulesDir, 'index.ts'), 'export const foo = 1;\n');

      const files = (findSourceFiles(tempDir) as string[]).map(normalizePath);

      expect(files.some((f) => f.includes('apps/web/src/App.tsx'))).toBe(true);
      expect(files.some((f) => f.includes('packages/ui/src/Button.ts'))).toBe(true);
      expect(files.some((f) => f.includes('mock.png'))).toBe(false);
      expect(files.some((f) => f.includes('node_modules'))).toBe(false);
    });

    it('собирает произвольные ключи обходом кода без хардкода', () => {
      const randomNamespace = `test_ns_${Math.random().toString(36).slice(2, 8)}`;
      const randomKey1 = `dynamic_key_${Math.random().toString(36).slice(2, 8)}`;
      const randomKey2 = `nested.path_${Math.random().toString(36).slice(2, 8)}`;
      const randomKey3 = `backtick_${Math.random().toString(36).slice(2, 8)}`;

      const testFile = join(tempDir, 'test-component.tsx');
      const codeContent = [
        '// Line 1',
        `const a = t('${randomNamespace}:${randomKey1}');`,
        `const b = t("${randomNamespace}:${randomKey2}");`,
        `const c = t(\`${randomNamespace}:${randomKey3}\`);`,
        'const d = otherFunc("ignored:key");',
      ].join('\n');

      writeFileSync(testFile, codeContent, 'utf8');

      const res = collectCodeKeys([testFile], tempDir) as CollectCodeKeysResult;

      expect(res.staticKeys.length).toBe(3);

      const k1 = res.staticKeys.find((k) => k.key === `${randomNamespace}:${randomKey1}`);
      expect(k1).toBeDefined();
      expect(k1?.namespace).toBe(randomNamespace);
      expect(k1?.path).toBe(randomKey1);
      expect(k1?.line).toBe(2);
      expect(normalizePath(k1?.file ?? '')).toContain('test-component.tsx');

      const k2 = res.staticKeys.find((k) => k.key === `${randomNamespace}:${randomKey2}`);
      expect(k2).toBeDefined();
      expect(k2?.line).toBe(3);

      const k3 = res.staticKeys.find((k) => k.key === `${randomNamespace}:${randomKey3}`);
      expect(k3).toBeDefined();
      expect(k3?.line).toBe(4);
    });
  });

  describe('К4: Непроверяемое сосчитано — вычисляемые ключи фиксируются числом и не роняют прогон', () => {
    it('считает динамические обращения и регистрирует их в dynamicCalls', () => {
      const testFile = join(tempDir, 'dynamic-calls.tsx');
      const codeContent = [
        '// Line 1',
        'const a = t(`navigation:${activeRoute}`);',
        "const b = t('prefix.' + suffix);",
        'const c = t(computeKey(item));',
        "const d = t('common:valid.static.key');",
      ].join('\n');

      writeFileSync(testFile, codeContent, 'utf8');

      const res = collectCodeKeys([testFile], tempDir) as CollectCodeKeysResult;

      expect(res.dynamicCount).toBe(3);
      expect(res.dynamicCalls.length).toBe(3);
      expect(res.staticKeys.length).toBe(1);
      expect(res.staticKeys[0]?.key).toBe('common:valid.static.key');

      expect(res.dynamicCalls.some((d) => d.line === 2)).toBe(true);
      expect(res.dynamicCalls.some((d) => d.line === 3)).toBe(true);
      expect(res.dynamicCalls.some((d) => d.line === 4)).toBe(true);
    });
  });

  describe('К1 и К2: Сверка с деревом локалей', () => {
    it('К2: Полное дерево проходит — если все спрошенные ключи есть в ru, замечаний нет', () => {
      const staticKeys: StaticCodeKey[] = [
        {
          file: 'apps/admin/src/components/Header.tsx',
          line: 10,
          key: 'common:app.user.name',
          namespace: 'common',
          path: 'app.user.name',
        },
        {
          file: 'apps/admin/src/components/Header.tsx',
          line: 15,
          key: 'common:auth.logout',
          namespace: 'common',
          path: 'auth.logout',
        },
      ];

      const localesDir = join(ROOT, 'locales');
      const problems = checkCodeKeys(staticKeys, localesDir) as CodeKeyProblem[];

      expect(problems).toEqual([]);
    });

    it('К2: все ключи перевода из боевого кода хранилища присутствуют в локалях (через общий обход)', () => {
      const repoFiles = getProductionSourceFiles();
      const { staticKeys } = collectCodeKeys(repoFiles as unknown as string[], ROOT) as CollectCodeKeysResult;
      const localesDir = join(ROOT, 'locales');
      const problems = checkCodeKeys(staticKeys, localesDir) as CodeKeyProblem[];

      expect(problems).toEqual([]);
    });

    it('К1: Отсутствующий ключ роняет проверку — выдает ключ, файл и строку', () => {
      const missingKey = 'common:auth.errors.nonExistentKey12345';
      const staticKeys: StaticCodeKey[] = [
        {
          file: 'apps/admin/src/components/LoginScreen.tsx',
          line: 99,
          key: missingKey,
          namespace: 'common',
          path: 'auth.errors.nonExistentKey12345',
        },
      ];

      const localesDir = join(ROOT, 'locales');
      const problems = checkCodeKeys(staticKeys, localesDir) as CodeKeyProblem[];

      expect(problems.length).toBeGreaterThan(0);
      const problem = problems.find((p) => p.key === missingKey || p.message.includes(missingKey));
      expect(problem).toBeDefined();
      expect(normalizePath(problem?.file ?? '')).toContain('apps/admin/src/components/LoginScreen.tsx');
      expect(problem?.line).toBe(99);
      expect(problem?.message).toContain(missingKey);
    });

    it('К1 на подставном дереве: находит отсутствующий в локали ключ, называет файл и строку вызова', () => {
      const appSrc = join(tempDir, 'apps', 'test-app', 'src');
      const localesRu = join(tempDir, 'locales', 'ru');
      const localesEn = join(tempDir, 'locales', 'en');
      mkdirSync(appSrc, { recursive: true });
      mkdirSync(localesRu, { recursive: true });
      mkdirSync(localesEn, { recursive: true });

      writeFileSync(
        join(appSrc, 'TestScreen.tsx'),
        [
          "import React from 'react';",
          'export const TestScreen = () => {',
          "  const existing = t('common:sample.existingKey');",
          "  const missing = t('common:sample.missingKey');",
          '  return <div>{existing}{missing}</div>;',
          '};',
        ].join('\n'),
        'utf8',
      );

      writeFileSync(
        join(localesRu, 'common.json'),
        JSON.stringify({ sample: { existingKey: 'Пример' } }, null, 2),
        'utf8',
      );
      writeFileSync(
        join(localesEn, 'common.json'),
        JSON.stringify({ sample: { existingKey: 'Example' } }, null, 2),
        'utf8',
      );

      const result = checkLocales({
        rootDir: tempDir,
        localesDir: join(tempDir, 'locales'),
      }) as CheckLocalesResult;

      expect(result.ok).toBe(false);
      expect(result.problems.length).toBeGreaterThan(0);

      const missingProblem = result.problems.find(
        (p) =>
          p.key === 'common:sample.missingKey' ||
          p.message.includes('common:sample.missingKey') ||
          p.message.includes('sample.missingKey'),
      );
      expect(missingProblem).toBeDefined();
      expect(normalizePath(missingProblem?.file ?? '')).toContain('apps/test-app/src/TestScreen.tsx:4');
      expect(missingProblem?.message).toContain('sample.missingKey');

      expect(typeof result.dynamicCount).toBe('number');
    });
  });

  describe('Порчи: три вида порчи обязаны ронять проверку', () => {
    function setupFixtureTree(dir: string) {
      const appsSrc = join(dir, 'apps', 'test-app', 'src');
      const localesRu = join(dir, 'locales', 'ru');
      const localesEn = join(dir, 'locales', 'en');
      mkdirSync(appsSrc, { recursive: true });
      mkdirSync(localesRu, { recursive: true });
      mkdirSync(localesEn, { recursive: true });

      writeFileSync(
        join(appsSrc, 'Component.tsx'),
        "import React from 'react';\nexport const Comp = () => <div>{t('common:button.save')}</div>;\n",
        'utf8',
      );

      const ruJson = { button: { save: 'Сохранить' } };
      const enJson = { button: { save: 'Save' } };
      writeFileSync(join(localesRu, 'common.json'), JSON.stringify(ruJson, null, 2), 'utf8');
      writeFileSync(join(localesEn, 'common.json'), JSON.stringify(enJson, null, 2), 'utf8');
    }

    it('порча (а): убрать из русского дерева ключ, который спрашивает код', () => {
      setupFixtureTree(tempDir);

      const cleanResult = checkLocales({
        rootDir: tempDir,
        localesDir: join(tempDir, 'locales'),
      }) as CheckLocalesResult;
      expect(cleanResult.ok).toBe(true);
      expect(cleanResult.problems).toEqual([]);

      writeFileSync(join(tempDir, 'locales', 'ru', 'common.json'), JSON.stringify({}, null, 2), 'utf8');
      writeFileSync(join(tempDir, 'locales', 'en', 'common.json'), JSON.stringify({}, null, 2), 'utf8');

      const corruptedResult = checkLocales({
        rootDir: tempDir,
        localesDir: join(tempDir, 'locales'),
      }) as CheckLocalesResult;

      expect(corruptedResult.ok).toBe(false);
      expect(
        corruptedResult.problems.some(
          (p) =>
            p.key === 'common:button.save' ||
            p.message.includes('button.save') ||
            p.message.includes('common:button.save'),
        ),
      ).toBe(true);
    });

    it('порча (б): переименовать в коде обращение на ключ, которого нет нигде', () => {
      setupFixtureTree(tempDir);

      writeFileSync(
        join(tempDir, 'apps', 'test-app', 'src', 'Component.tsx'),
        "import React from 'react';\nexport const Comp = () => <div>{t('common:button.unknownKey')}</div>;\n",
        'utf8',
      );

      const corruptedResult = checkLocales({
        rootDir: tempDir,
        localesDir: join(tempDir, 'locales'),
      }) as CheckLocalesResult;

      expect(corruptedResult.ok).toBe(false);
      expect(
        corruptedResult.problems.some(
          (p) =>
            p.key === 'common:button.unknownKey' ||
            p.message.includes('button.unknownKey') ||
            p.message.includes('common:button.unknownKey'),
        ),
      ).toBe(true);
    });

    it('порча (в): вернуть проверке слепоту к коду (сверка только паритета без кода)', () => {
      setupFixtureTree(tempDir);

      writeFileSync(
        join(tempDir, 'apps', 'test-app', 'src', 'Component.tsx'),
        "import React from 'react';\nexport const Comp = () => <div>{t('common:missing.both.languages')}</div>;\n",
        'utf8',
      );

      const res = checkLocales({
        rootDir: tempDir,
        localesDir: join(tempDir, 'locales'),
      }) as CheckLocalesResult;

      expect(res.ok).toBe(false);
      expect(
        res.problems.some(
          (p) =>
            p.key === 'common:missing.both.languages' ||
            p.message.includes('missing.both.languages'),
        ),
      ).toBe(true);
    });
  });

  describe('CLI: запуск scripts/check-locales.mjs через процесс Node.js', () => {
    // Бюджет 30с: запуск дочернего процесса Node.js для scripts/check-locales.mjs на подставном дереве
    it(
      'завершается с ненулевым кодом на подставном дереве с отсутствующим ключом и выводит ключ и место вызова',
      () => {
        const appSrc = join(tempDir, 'apps', 'test-app', 'src');
        const localesRu = join(tempDir, 'locales', 'ru');
        const localesEn = join(tempDir, 'locales', 'en');
        mkdirSync(appSrc, { recursive: true });
        mkdirSync(localesRu, { recursive: true });
        mkdirSync(localesEn, { recursive: true });

        writeFileSync(
          join(appSrc, 'Screen.tsx'),
          [
            "import React from 'react';",
            'export const Screen = () => {',
            "  const title = t('common:widget.title');",
            "  const missing = t('common:widget.missingKey');",
            '  return <div>{title}{missing}</div>;',
            '};',
          ].join('\n'),
          'utf8',
        );

        writeFileSync(
          join(localesRu, 'common.json'),
          JSON.stringify({ widget: { title: 'Заголовок' } }, null, 2),
          'utf8',
        );
        writeFileSync(
          join(localesEn, 'common.json'),
          JSON.stringify({ widget: { title: 'Title' } }, null, 2),
          'utf8',
        );

        const run = spawnSync(
          process.execPath,
          ['scripts/check-locales.mjs', join(tempDir, 'locales'), tempDir],
          {
            cwd: ROOT,
            encoding: 'utf8',
          },
        );

        expect(run.status).not.toBe(0);

        const combinedOutput = normalizePath(run.stderr + run.stdout);

        expect(combinedOutput).toContain('widget.missingKey');
        expect(combinedOutput).toContain('Screen.tsx');
        expect(combinedOutput).toMatch(/Screen\.tsx.*4|4.*Screen\.tsx/);

        expect(combinedOutput).toMatch(/динамич|dynamic|непроверяем/i);
      },
      30000,
    );
  });
});
