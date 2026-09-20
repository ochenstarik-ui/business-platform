import js from '@eslint/js';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';
import boundaries from 'eslint-plugin-boundaries';
import globals from 'globals';

export default [
  js.configs.recommended,
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.turbo/**',
      '**/coverage/**',
      'scripts/**',
      'docs/**',
      'api/**',
    ],
  },
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.mjs'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
      globals: {
        ...globals.node,
        ...globals.browser,
        ...globals.es2022,
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
      boundaries,
    },
    settings: {
      'import/resolver': {
        typescript: {
          alwaysTryTypes: true,
          project: ['./tsconfig.base.json', './tsconfig.json'],
        },
        node: true,
      },
      'boundaries/elements': [
        {
          type: 'core',
          pattern: 'packages/core',
        },
        {
          type: 'module',
          pattern: 'packages/modules/*',
          capture: ['moduleName'],
        },
        {
          type: 'db',
          pattern: 'packages/db',
        },
        {
          type: 'contracts',
          pattern: 'packages/contracts',
        },
        {
          type: 'ui',
          pattern: 'packages/ui',
        },
        {
          type: 'config',
          pattern: 'packages/config',
        },
        {
          type: 'app',
          pattern: 'apps/*',
          capture: ['appName'],
        },
      ],
      'boundaries/ignore': ['**/*.test.ts', '**/*.spec.ts'],
    },
    rules: {
      ...tsPlugin.configs.recommended.rules,
      'no-undef': 'off',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],

      // Модульные границы и архитектурные инварианты (PILOT-1-CODEBASE-LAYOUT §2 / F-01)
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          policies: [
            // core не знает ни об одном доменном модуле и UI
            {
              from: { element: { type: 'core' } },
              allow: [
                { to: { element: { type: 'core' } } },
                { to: { element: { type: 'config' } } },
              ],
            },
            {
              from: { element: { type: 'contracts' } },
              allow: [
                { to: { element: { type: 'contracts' } } },
                { to: { element: { type: 'config' } } },
                { to: { element: { type: 'core' } } },
              ],
            },
            // config — общие конфигурации
            {
              from: { element: { type: 'config' } },
              allow: [
                { to: { element: { type: 'config' } } },
                { to: { element: { type: 'core' } } },
              ],
            },
            // ui — дизайн-система без бизнес-логики (не импортирует доменные модули)
            {
              from: { element: { type: 'ui' } },
              allow: [
                { to: { element: { type: 'ui' } } },
                { to: { element: { type: 'config' } } },
                { to: { element: { type: 'core' } } },
              ],
            },
            // db — миграции, схемы, RLS
            {
              from: { element: { type: 'db' } },
              allow: [
                { to: { element: { type: 'core' } } },
                { to: { element: { type: 'contracts' } } },
                { to: { element: { type: 'db' } } },
                { to: { element: { type: 'config' } } },
              ],
            },
            // module — изолированные доменные модули (НЕ импортируют другие модули напрямую)
            {
              from: { element: { type: 'module' } },
              allow: [
                { to: { element: { type: 'core' } } },
                { to: { element: { type: 'contracts' } } },
                { to: { element: { type: 'db' } } },
                { to: { element: { type: 'ui' } } },
                { to: { element: { type: 'config' } } },
                {
                  to: {
                    element: {
                      type: 'module',
                      captured: { moduleName: '{{from.moduleName}}' },
                    },
                  },
                },
              ],
            },
            // apps (api, worker, admin) — слой композиции
            {
              from: { element: { type: 'app' } },
              allow: [
                { to: { element: { type: 'core' } } },
                { to: { element: { type: 'contracts' } } },
                { to: { element: { type: 'db' } } },
                { to: { element: { type: 'ui' } } },
                { to: { element: { type: 'config' } } },
                { to: { element: { type: 'module' } } },
                {
                  to: {
                    element: {
                      type: 'app',
                      captured: { appName: '{{from.appName}}' },
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    },
  },
];
