# CFG-11 — parseCorsOrigins: разбор и валидация списка CORS-origin

> Полоса `pair2` (пакет `packages/config`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/cors-origins.ts`
- **Тесты:** `packages/config/tests/cors-origins.test.ts`

Разобрать список разрешённых CORS-origin (для настройки доступа admin↔api) из строки конфига.
`kv-list.ts`, `env-*` не трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export function parseCorsOrigins(raw: string | undefined): Result<string[], ValidationError>;
```

## Требования (тестер проверяет их)
1. `undefined`/пустая строка/только пробелы → `ok([])`.
2. `'*'` → `ok(['*'])` (джокер).
3. `'https://a.example.com,https://b.example.com:8443'` → `ok(['https://a.example.com','https://b.example.com:8443'])` — обрезка пробелов, дедуп с сохранением порядка.
4. Каждый origin — строго `scheme://host[:port]` без пути/query/fragment/слэша в конце.
   Проверка: `new URL(o)` и `o === u.origin`; иначе `err(ValidationError { field:'cors', reason:'invalid_origin' })`.
5. `'*'` вместе с конкретными origin → `err(... reason:'wildcard_conflict')` (джокер только сам по себе).
6. Пустые сегменты (`'a,,b'`) игнорируются.
7. Ошибка содержит только `{ field, reason }` (без reflected-ввода). Без `throw` — только `Result`.

## Важно: server-only
Импортирует `@krona/core` → только `index.ts`, НЕ `index.browser.ts`; построчный `eslint-disable boundaries/dependencies` как принято.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.

## Границы
Только `packages/config/src/cors-origins.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair2/cors-origins`.

## Отчёт о выполнении (кодер agy2-codex)

- **Ветка:** `pair2/cors-origins`
- **Файлы:**
  - `packages/config/src/cors-origins.ts`
  - `packages/config/src/index.ts`

- **Выполнено:**
  1. **Публикация сигнатуры (поверхность, коммит `81420a6`):**
     - Объявлена и экспортирована функция `parseCorsOrigins(raw: string | undefined): Result<string[], ValidationError>`.
     - Добавлен экспорт в server-only точку входа `packages/config/src/index.ts` (`export * from './cors-origins.js';`), `index.browser.ts` не затрагивался.
     - Первый коммит опубликован и отправлен в ветку `pair2/cors-origins` как сигнал тестировщику.
  2. **Реализация `parseCorsOrigins` по спецификации CFG-11 (коммит `7c1fd45`):**
     - Обработка `undefined`, `null`, пустых строк и строк из одних пробелов: возвращает `ok([])`.
     - Нестроковые типы возвращают `err(new ValidationError({ field: 'cors', reason: 'invalid_origin' }))`.
     - Разбор списка через разделитель `,` с обрезкой пробелов (`trim()`) и игнорированием пустых сегментов (`'a,,b'`). При отсутствии элементов после очистки возвращается `ok([])`.
     - Джокер `'*'`:
       - Одиночный `'*'` (или список только из `'*'`) возвращает `ok(['*'])`.
       - Присутствие `'*'` одновременно с конкретными origin возвращает `err(new ValidationError({ field: 'cors', reason: 'wildcard_conflict' }))`.
     - Валидация origin:
       - Каждый origin валидируется через WHATWG `new URL(o)` и проверку `parsed.origin !== 'null' && o === parsed.origin`.
       - Строго запрещены trailing slash, пути, query params, фрагменты, некорректные схемы/хосты/порты; при несоответствии возвращается `err(new ValidationError({ field: 'cors', reason: 'invalid_origin' }))`.
       - Функция обёрнута в `try/catch`, не выбрасывает исключений (`throw`), возвращает только `Result`.
       - Ошибки валидации содержат исключительно `{ field: 'cors', reason }` без reflected-ввода.
     - Дедупликация: повторные origin устраняются с сохранением порядка первого появления.
  3. **Оркестрация двумя моделями:**
     - Черновик реализации подготовлен моделью Flash (high).
     - Доработка, аудит краевых случаев и инвариантов проведены с анализом Gemini Pro (high).
  4. **Гейт качества:**
     - `npm run lint` — 0 ошибок.
     - `npm run typecheck` — 0 ошибок.
     - `npm test` — 90 файлов тестов успешно, 1818 тестов пройдено, 0 падений.
     - `npm run build` — все 15 пакетов монорепозитория успешно собраны.
  5. **Соблюдение границ ролей:**
     - Изменения производились строго в `packages/config/src/**`.
     - Файлы тестов в `tests/**` не исследовались и не изменялись.
     - `index.browser.ts`, `env-*`, `kv-list.ts` не затрагивались.

- **Спорные моменты:**
  - Отсутствуют. Все требования спецификации CFG-11 выполнены в точном соответствии.

## Отчёт о приёмке (тестировщик agy2-test)

- **Ветка:** `pair2/cors-origins`
- **Тесты:** `packages/config/tests/cors-origins.test.ts` (33 теста, полное покрытие требований CFG-11: undefined/пустая строка/пробелы -> ok([]), джокер '*', разбор списка через запятую, обрезка пробелов, дедупликация с сохранением порядка, строгий формат scheme://host[:port] без слэша/пути/query/fragment через `new URL` и `o === u.origin`, джокер-конфликт wildcard_conflict, игнорирование пустых сегментов, чистые ошибки { field: 'cors', reason } без reflected-ввода, безопасность Result без throw).
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` — ОК (компиляция TypeScript без ошибок).
  - `npm test` — ОК (91 test files passed, 1851 passed, 0 failed, 1 skipped).
    - `packages/config/tests/cors-origins.test.ts` — 33/33 passed.
  - `npm run build` — ОК (все 15 пакетов monorepo успешно собраны).
- **Границы:** Кодер изменял только `packages/config/src/**` (`cors-origins.ts`, экспорт в `index.ts`), тестировщик — `packages/config/tests/**` (`cors-origins.test.ts`). Заглушки `throw 'не реализовано'` отсутствуют, реализация полная.
- **Статус:** Всё зелёное. Перенесено в `agents/pair2/done/`.

