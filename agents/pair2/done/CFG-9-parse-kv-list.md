# CFG-9 — parseKeyValueList: разбор строки key=value списка

> Полоса `pair2` (пакет `packages/config`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/kv-list.ts`
- **Тесты:** `packages/config/tests/kv-list.test.ts`

Разобрать строку вида `k1=v1,k2=v2` (напр. `LABELS`, `FEATURE_FLAGS` из env) в `Record<string,string>`.
Дополняет семью `env-*`; их не трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface ParseKeyValueListOptions {
  readonly pairDelimiter?: string; // по умолчанию ','
  readonly kvDelimiter?: string;   // по умолчанию '='
}

export function parseKeyValueList(
  raw: string | undefined,
  opts?: ParseKeyValueListOptions,
): Result<Record<string, string>, ValidationError>;
```

## Требования (тестер проверяет их)
1. `undefined`/пустая строка/только пробелы → `ok({})`.
2. `'a=1,b=2'` → `ok({ a: '1', b: '2' })`.
3. Обрезка пробелов вокруг ключей и значений; пустые сегменты игнорируются (`'a=1,,b=2'` → `{a,b}`).
4. Пустое значение допускается: `'a='` → `ok({ a: '' })`.
5. Сегмент без разделителя kv (`'a=1,b'`) → `err(ValidationError { field:'kv', reason:'invalid_pair' })`.
6. Пустой ключ (`'=1'`) → `err(... reason:'empty_key')`.
7. Дубликат ключа → `err(... reason:'duplicate_key')` (строго, без last-wins).
8. Кастомные разделители через `opts` (например `pairDelimiter:';'`, `kvDelimiter:':'`).
9. Ошибка содержит только `{ field, reason }` (без отражения сырого ввода). Без `throw` — только `Result`.

## Важно: server-only
Импортирует `@krona/core` → серверный. Экспортировать только из `index.ts`, НЕ в `index.browser.ts`.
Если `eslint-plugin-boundaries` заблокирует импорт — построчный `eslint-disable boundaries/dependencies` как принято.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью (не заглушку).

## Границы
Только `packages/config/src/kv-list.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair2/kv-list`.

## Отчёт о выполнении (кодер agy2-codex)

- **Ветка:** `pair2/kv-list`
- **Файлы:**
  - `packages/config/src/kv-list.ts`
  - `packages/config/src/index.ts`

- **Выполнено:**
  1. **Публикация сигнатуры (поверхность, коммит `7b64d9d`):**
     - Объявлен интерфейс `ParseKeyValueListOptions` (`readonly pairDelimiter?: string; readonly kvDelimiter?: string;`).
     - Экспортирована функция `parseKeyValueList(raw: string | undefined, opts?: ParseKeyValueListOptions): Result<Record<string, string>, ValidationError>`.
     - Экспорт добавлен в server-only точку входа `packages/config/src/index.ts` (`export * from './kv-list.js';`), без добавления в `index.browser.ts`.
     - Первый коммит с заглушкой опубликован и отправлен в ветку `pair2/kv-list` как сигнал тестировщику.
  2. **Реализация `parseKeyValueList` по спецификации CFG-9 (коммит `bfb6262`):**
     - Обработка пустого/отсутствующего ввода: `undefined`, `null`, пустая строка или строка только из пробелов возвращает `ok({})`.
     - Разбор пар: поддержка разделения по `pairDelimiter` (по умолчанию `','`) и `kvDelimiter` (по умолчанию `'='`).
     - Валидация разделителей: пустые строки разделителей или совпадающие разделители (`pairDelimiter === kvDelimiter`) возвращают `err(ValidationError { field: 'kv', reason: 'invalid_pair' })`.
     - Обрезка пробелов: ключи и значения очищаются от окружающих пробелов через `.trim()`; пустые сегменты между разделителями пар игнорируются (`'a=1,,b=2'` -> `{ a: '1', b: '2' }`).
     - Допустимость пустых значений: сегменты вида `'a='` корректно разбираются в `{ a: '' }`.
     - Валидация сегментов: отсутствие `kvDelimiter` возвращает `err(ValidationError { field: 'kv', reason: 'invalid_pair' })`.
     - Валидация ключей: пустой ключ (напр. `'=1'` или `'  = 1'`) возвращает `err(ValidationError { field: 'kv', reason: 'empty_key' })`.
     - Защита от дубликатов: строгое предотвращение перезаписи (без last-wins) через `Set` отслеживания ключей — возвращает `err(ValidationError { field: 'kv', reason: 'duplicate_key' })`.
     - Безопасность прототипа: установка свойств через `Object.defineProperty` с сохранением стандартного прототипа `Object.prototype`, предотвращая прототипное загрязнение при ключах вроде `__proto__`, `toString`.
     - Безопасность ошибок и чистый Result: поля ошибки содержат строго `{ field: 'kv', reason }` без отражения сырых значений. Вся функция обернута в `try/catch` и гарантирует отсутствие неперехваченных исключений (`throw`).
  3. **Оркестрация двумя моделями:**
     - Черновик реализации подготовлен Flash (high).
     - Доработка краевых случаев (прототипы, дубликаты, пустые сегменты, whitespace, валидация разделителей) выполнена моделью Gemini Pro (high).
  4. **Гейт качества:**
     - `npm run lint` — 0 ошибок.
     - `npm run typecheck` — 0 ошибок.
     - `npm test` — 83 test files passed, 1559 tests passed, 0 failed (включая все 46 тестов тестировщика в `packages/config/tests/kv-list.test.ts`).
     - `npm run build` — 15 пакетов собраны успешно (включая `apps/admin`).
  5. **Соблюдение границ ролей:**
     - Изменения производились строго в `packages/config/src/**` (`kv-list.ts` и `index.ts`).
     - Файлы тестов не открывались, не исследовались и не редактировались.
     - Файлы `env-*`, `index.browser.ts` не модифицировались.

- **Спорные моменты:**
  - Отсутствуют. Все требования спецификации CFG-9 реализованы в точном соответствии.

## Отчёт о приёмке (тестировщик agy2-test)

- **Ветка:** `pair2/kv-list`
- **Тесты:** `packages/config/tests/kv-list.test.ts` (46 тестов, все требования спецификации CFG-9, включая обрезку пробелов, кастомные разделители, пустые значения, отсутствие отражения сырого ввода в ошибках и prototype pollution safety).
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` — ОК (компиляция TypeScript без ошибок).
  - `npm test` — ОК (83 test files passed, 1559 passed, 0 failed, 1 skipped).
    - `packages/config/tests/kv-list.test.ts` — 46/46 passed.
  - `npm run build` — ОК (все 15 пакетов monorepo успешно собраны).
- **Границы:** Кодер изменял только `packages/config/src/**` (`kv-list.ts` и экспорт в `index.ts`), тестер — `packages/config/tests/**` (`kv-list.test.ts`). Заглушки отсутствуют, реализация полная.
- **Статус:** Всё зелёное. Перенесено в `agents/pair2/done/`.
