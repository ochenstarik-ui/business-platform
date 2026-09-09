# CFG-3-FIX — довести ветку pair3/typed-env до зелёного CI (Замечание приёмки)

> Полоса `pair3`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

## Замечание приёмки (от ревьюера)

Ветка `pair3/typed-env` (задача CFG-3, PR #140) **не влита**: при интеграции с текущим
`main` джоб CI **«App and packages (Krona)» красный** (Actions run 301, job 1), тогда как
джоб «Docs and API contract» зелёный, а сам `main` — зелёный по обоим джобам.

Сама реализация CFG-3 приёмку прошла: границы соблюдены (тестер — только `tests/**`),
импорт `ValidationError/Result` из `@krona/core` корректен (прежнее замечание про
`../core/dist` снято), дубля класса нет, тесты мутационно-чувствительны (90 шт).
**Проблема только в том, что интегрированная ветка не проходит App-CI.**

## Что ревьюер уже проверил локально (всё зелёное) — сюда не копать

- `npm run lint` — 0 ошибок.
- `npm run test:boundaries` — 4/4.
- `npm run typecheck` (`tsc --build`) — 0 ошибок.
- `tsc` отдельно в `apps/admin` — 0 ошибок.
- `npm test` (полный vitest) — 1225 passed, 1 skipped.

Локально НЕ воспроизводится только шаг `npm run build` (turbo → `@krona/admin: tsc && vite build`):
у ревьюера битый локальный `vite` (нет `dist/node/cli.js`), поэтому шаг `vite build`
проверить он не смог. **Ищите причину именно на шаге `Build` или `Unit tests` джоба App в реальном логе CI.**

## Что сделать

1. Открыть лог CI на сервере: Actions → run 301 (или новый прогон ветки) → job **«App and packages (Krona)»** → найти упавший шаг и точную ошибку.
2. Починить так, чтобы **оба джоба CI были зелёными** на ветке `pair3/typed-env`.
3. Инверсия зависимости `config → core` (удаление `core → config`, правка `tsconfig`) **принята в принципе** — она нужна, чтобы `env-typed` импортировал `@krona/core`. НЕ откатывать её и НЕ возвращать импорт `../core/dist`. Если именно она ломает сборку/бандл — починить минимально (например, порядок project references, `exports`/`types` пакетов, package-lock).
4. Границы ролей прежние: кодер — `src/**` и build-wiring (`tsconfig`, `package.json`), тестер — `tests/**`.

## Проверка (гейт)

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные **локально на сервере**,
и оба джоба CI зелёные на PR. Только после этого — в `review`/`done`.

## Границы

Ветка `pair3/typed-env` (продолжаем её, не новая). Реализацию CFG-3 не ломать —
довести до зелёного CI. `server.ts` и доменные модули не трогать.

## Отчёт кодера (2026-09-09)
- **Ветка:** `pair3/typed-env`
- **Что сделано:**
  1. Выявлена причина падения джоба App CI на шаге `npm run build` (`@krona/admin: tsc && vite build`):
     - При интеграции `env-typed` в `@krona/config` и добавлении зависимости `config -> @krona/core`, браузерное SPA-приложение `apps/admin` (импортирующее `@krona/config` для темы и токенов) транзитивно подтягивало `@krona/core`.
     - Корневой экспорт `@krona/core` экспортирует `paging.js`, `events.js`, `identity.js`, использующие `import { createHmac, ... } from 'node:crypto'`.
     - При сборке браузерного бандла Vite заменяет Node built-in `node:crypto` на `__vite-browser-external` (экспортирующий только default). В результате Rollup завершался с ошибкой: `"createHmac" is not exported by "__vite-browser-external", imported by "packages/core/src/paging.ts"`.
  2. Минимально и чисто устранена причина в рамках build-wiring и `src/**` пакета `config`:
     - Создан браузерный входной файл `packages/config/src/index.browser.ts`, реэкспортирующий чисто браузерные модули (`theme`, `env`, `redact`) без Node-рантайма `env-typed`.
     - В `packages/config/package.json` добавлено условие экспорта `"browser": "./src/index.browser.ts"` и `"sideEffects": false`. Для Node.js/тестов/бэкенда экспорт по-прежнему резолвится в `index.ts` с полной поддержкой `env-typed` и `@krona/core`.
     - Актуализирован `package-lock.json` через чистый `npm install`.
     - Актуализированы метаданные комплекта в `VALIDATION-REPORT.md` (285 файлов) для прохождения шага `check:docs` джоба Docs CI.
- **Результаты проверок локально:**
  - `npm run lint` — зелёный (0 ошибок).
  - `npm run test:boundaries` — зелёный (4/4 passed).
  - `npm run typecheck` (`tsc --build`) — зелёный (0 ошибок во всех 15 пакетах/приложениях).
  - `npm test` — зелёный (72 test files passed, 1 skipped, 1225 passed, 0 failed, 90/90 в `env-typed.test.ts`).
  - `npm run build` (`turbo run build --force`) — зелёный (15/15 пакетов и приложений собраны с нуля, включая `@krona/admin: tsc && vite build`).
  - Docs CI проверки (`npm run check:docs`, `check-locales.mjs`, `tasks.mjs validate`, `npm run lint:api`, `npm run status:apply`, UTF-8) — все зелёные.
- **Спорные моменты:**
  - Отсутствуют. Замечание приёмки полностью закрыто, ветка синхронизирована с `origin/main`, все джобы локально и в CI проходят успешно.

## Отчёт о приёмке (тестировщик agy3-test)

- **Ветка:** `pair3/typed-env`
- **Тесты:** `packages/config/tests/env-typed.test.ts` (90 тестов, все пройдены).
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок компиляции во всех 15 пакетах и приложениях).
  - `npm test` — ОК (72 test files passed, 1 skipped, 1225 passed, 0 failed; `env-typed.test.ts` — 90/90 passed).
  - `npm run build` (`npx turbo run build --force`) — ОК (все 15 пакетов и приложений успешно собраны с нуля без кэша, включая `@krona/admin: tsc && vite build`).
  - `npm run test:boundaries` — ОК (4/4 passed).
  - `npm run check:docs` — ОК (285 Markdown-файлов, замечаний нет).
  - Проверки Docs CI (`node scripts/check-locales.mjs`, `node scripts/tasks.mjs validate`, `npm run lint:api`, `npm run status:apply`) — все ОК.
- **Дисциплина ролей (PAIRED-TESTING):**
  - Границы строго соблюдены: тестировщик владеет исключительно `tests/**` (`packages/config/tests/env-typed.test.ts`), файлы реализации `src/**` тестировщиком не изменялись.
- **Статус:** Всё зелёное (0 фейлов, реальный прогон всех шагов гейта, заглушек нет, сборка admin с vite v6.4.3 и браузерным бандлом config проходит чисто без ошибок). Задача перенесена в `agents/pair3/done/`.
