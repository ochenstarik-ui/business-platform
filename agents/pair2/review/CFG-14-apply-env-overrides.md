# CFG-14 — applyEnvOverrides: наложение плоских env-переменных на вложенный конфиг

> Полоса `pair2` (пакет `packages/config`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/env-overrides.ts`
- **Тесты:** `packages/config/tests/env-overrides.test.ts`

Наложить плоские env-переменные (12-factor) на вложенный объект конфига: ключ `SERVER__PORT`
задаёт `config.server.port`. Композиция к `mergeConfigLayers`. Чистая функция без `@krona/core`.
`merge-layers.ts`, `env-*` не трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
export interface ApplyEnvOverridesOptions {
  readonly prefix?: string;     // напр. 'APP'; по умолчанию нет
  readonly delimiter?: string;  // по умолчанию '__'
}

export function applyEnvOverrides(
  base: Record<string, unknown>,
  env: Record<string, string | undefined>,
  opts?: ApplyEnvOverridesOptions,
): Record<string, unknown>;
```

## Требования (тестер проверяет их)
1. Разделитель (по умолчанию `'__'`) делит ключ env на путь; сегменты приводятся к нижнему регистру.
   `applyEnvOverrides({}, { SERVER__PORT: '8080' })` → `{ server: { port: '8080' } }`.
2. Оверрайды накладываются на **глубокую копию** `base` (вход не мутируется); возвращается новый объект.
3. Применяются только определённые значения env (`undefined` пропускается).
4. `opts.prefix`: учитываются только ключи вида `PREFIX<delimiter>...`, префикс срезается; ключи без префикса игнорируются.
   Напр. `prefix:'APP'` → `APP__SERVER__PORT` → `server.port`; `SERVER__PORT` (без префикса) игнорируется.
5. Значения остаются **строками** (коэрция типов — отдельная забота).
6. Если путь проходит через существующий скаляр — он заменяется объектом (env выигрывает).
7. **Защита от prototype-pollution:** сегменты `__proto__`/`constructor`/`prototype` игнорируются.
8. Без `throw`. Ключи без разделителя задают верхнеуровневое поле (`FOO=bar` → `{ foo:'bar' }`).

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью (не заглушку).

## Границы
Только `packages/config/src/env-overrides.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair2/env-overrides`.

## Отчёт о выполнении (кодер agy2-codex)

- **Ветка:** `pair2/env-overrides`
- **Файлы:**
  - `packages/config/src/env-overrides.ts`
  - `packages/config/src/index.ts`

- **Выполнено:**
  1. **Публикация сигнатуры (поверхность, коммит `099260d`):**
     - Объявлен интерфейс `ApplyEnvOverridesOptions` и сигнатура функции `applyEnvOverrides(base, env, opts): Record<string, unknown>`.
     - Добавлен экспорт в `packages/config/src/index.ts`.
     - Создана и отправлена ветка `pair2/env-overrides` в origin (сигнал тестировщику).
  2. **Реализация `applyEnvOverrides` по спецификации CFG-14 (коммит `1b47a7b`):**
     - Разделитель (по умолчанию `'__'`) делит ключ env на путь, сегменты приводятся к нижнему регистру (`SERVER__PORT` → `server.port`).
     - Глубокое клонирование `base`: оверрайды накладываются на изолированную глубокую копию (`deepClone`), входной объект и его вложенные структуры не мутируются, возвращается новый объект.
     - `undefined` в `env` безопасно пропускается.
     - `opts.prefix`: обрабатываются только ключи вида `PREFIX<delimiter>...`, префикс срезается, ключи без префикса игнорируются (поддерживается case-insensitive префикс).
     - Значения остаются строками без неявной коэрции типов.
     - Если путь проходит через существующий скаляр в `base`, он заменяется объектом (`env` выигрывает).
     - Защита от prototype-pollution: сегменты `__proto__`, `constructor`, `prototype` и любые формы путей к прототипу строго игнорируются, исключая отравление прототипа.
     - Функция никогда не бросает исключений (`never throws`). Ключи без разделителя задают поля верхнего уровня.
  3. **Оркестрация двумя моделями:**
     - Черновик реализации: Flash (high).
     - Доработка, аудит инвариантов, краевых случаев и чистоты: Gemini Pro (high).
  4. **Гейт качества:**
     - `npm run lint` — 0 ошибок.
     - `npm run typecheck` — 0 ошибок.
     - `npm test` — 96 файлов тестов успешно, 2040 тестов пройдено, 0 падений (включая все 40 тестов тестировщика в `env-overrides.test.ts`).
     - `npm run build` — все 15 пакетов монорепозитория успешно собраны (FULL TURBO).
  5. **Соблюдение границ ролей:**
     - Изменения производились исключительно в `packages/config/src/**`.
     - Файлы тестов в `tests/**` не исследовались и не изменялись.
     - `merge-layers.ts`, `env-*` не затрагивались.

- **Спорные моменты:**
  - Отсутствуют. Все требования спецификации CFG-14 выполнены в полном объёме.
