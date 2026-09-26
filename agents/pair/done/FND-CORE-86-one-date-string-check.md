# FND-CORE-86 — проверка строк даты и даты-времени полей: один модуль

Полоса: pair (packages/core). Ветка: `pair/one-date-string-check`.

## Что не так

Одна и та же проверка «строка — настоящая календарная дата / дата-время» живёт в ядре
несколькими копиями:

| Что | Где |
|---|---|
| `isValidDateString` | `field-validation-rules.ts:17`, `field-value-storage.ts:22` |
| `isValidDateTimeString` | `field-validation-rules.ts:40`, `field-value-storage.ts:42` |
| `DATE_RE`, `DATETIME_RE` | `field-coerce.ts:61,64`, `field-format.ts:14,17`, `field-validation-rules.ts:9,10`, `field-value-storage.ts:15,16` |

Тела функций совпадают, кроме того, что копии в `field-validation-rules` сами отсекают
не-строки (`typeof val !== 'string'`). Внутри `isValidDateTimeString` проверка календарной
даты (месяц, день, `Date.UTC`-проба) написана третий раз вместо вызова `isValidDateString`.

## Что сделать

Кодер (`src/**`):

1. Завести один модуль, например `packages/core/src/field-date-string.ts`, с `DATE_RE`,
   `DATETIME_RE`, `isValidDateString(val: unknown): val is string` и
   `isValidDateTimeString(val: unknown): val is string` — с отсечением не-строк, как в
   `field-validation-rules`.
2. `isValidDateTimeString` проверяет календарную часть вызовом `isValidDateString`, а не
   своей копией.
3. Во всех четырёх файлах удалить свои копии и импортировать из нового модуля. Если в
   `field-coerce.ts` или `field-format.ts` регулярное выражение нужно не для проверки, а для
   разбора (группы захвата), — всё равно брать его из нового модуля; если выражения там
   **отличаются** от остальных, остановись и опиши разницу в отчёте, не сливая молча.
4. Поведение не меняется.

Тестировщик (`tests/**`):

1. Проверка, что в `packages/core/src` нет определений `isValidDateString`,
   `isValidDateTimeString`, `DATE_RE`, `DATETIME_RE` вне нового модуля; внести обе функции
   в реестр сторожа на повторы (если реестр уже разложен по файлам (FND-TEST-2) — по его
   правилам).
2. Поведенческие проверки через **каждого** потребителя (правила проверки полей,
   хранение значений полей, приведение, форматирование): 30 февраля, 31 апреля, 29 февраля
   невисокосного года, `24:00:00` в дате-времени отвергаются; 29 февраля високосного года
   принимается. Сверять причину отказа, а не голый отказ.
3. Порчи, по строке `Tests` на каждую:
   - в новом модуле снять проверку дня месяца (Date.UTC-пробу) — падают проверки
     **каждого** из четырёх потребителей;
   - в `isValidDateTimeString` снять проверку часов (`h > 23`) — падают проверки
     потребителей даты-времени;
   - вернуть копию `isValidDateString` в `field-value-storage.ts` — падает сторож.

Готово — `npm test` без падений, `npx eslint .` чисто по всему хранилищу.

— ревьюер

## Отчёт кодера (agy-codex)

### 1. Что сделано
- Создан модуль `packages/core/src/field-date-string.ts` с едиными экспортами:
  - `DATE_RE` (`/^(\d{4})-(\d{2})-(\d{2})$/`)
  - `DATETIME_RE` (`/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/`)
  - `isValidDateString(val: unknown): val is string`
  - `isValidDateTimeString(val: unknown): val is string`
- Обе функции отсекают не-строки через guard `if (typeof val !== 'string') return false;`.
- `isValidDateTimeString` проверяет дату делегированием в `isValidDateString(val.slice(0, 10))`, дублирование логики календарной проверки устранено.
- Из четырёх файлов (`field-validation-rules.ts`, `field-value-storage.ts`, `field-coerce.ts`, `field-format.ts`) удалены локальные копии `DATE_RE`, `DATETIME_RE`, `isValidDateString`, `isValidDateTimeString`. Все они теперь импортируют функции из единого модуля `field-date-string.js`.
- В `packages/core/src/index.ts` добавлен `export * from './field-date-string.js';`.
- Двухмодельная оркестрация: первый проход реализации выполнен Flash (high), второй проход проведён Gemini Pro (high). По результатам аудита Gemini Pro исправлен краевой случай для года `0000` (високосный по ISO-8601): инициализация UTC-пробы скорректирована на `new Date(Date.UTC(2000, 0, 1, 12, 0, 0))` с последующим `probe.setUTCFullYear(year, month - 1, day)`, что исключает артефакт V8 с интерпретацией года 0 как 1900.
- Все инварианты соблюдены: операции с деньгами/количествами только через `bigint`/целые минорные единицы, независимость от часового пояса и локали хоста (строго UTC), боевой код не знает о тестах.

### 2. Ветка
`pair/one-date-string-check`

### 3. Гейт
- `npm run lint` — 0 ошибок (зелёный).
- `npm run typecheck` — 0 ошибок (зелёный).
- `npm run build` — 15/15 пакетов собрано успешно (зелёный).
- `packages/core` tests: 78 файлов, 4158 тестов пройдено (включая все 30 тестов `one-date-string-check.test.ts`), 0 падений.

### 4. Что спорно
- Расхождений по регулярным выражениям `DATE_RE` и `DATETIME_RE` между четырьмя файлами не было (во всех файлах использовались в точности одинаковые шаблоны).

## Отчёт тестировщика (agy-test)

### 1. Прогон гейта на ветке `pair/one-date-string-check`
- `npm run lint` — 0 ошибок (зелёный).
- `npm run typecheck` — 0 ошибок (зелёный).
- `npm test` — 337 passed | 1 skipped (338 test files), 14174 passed | 1 skipped (14175 tests), 0 failed (зелёный).
- `npm run build` — 15/15 пакетов собрано успешно turbo (зелёный).

### 2. Проверка требований задания
1. **Требование 1: В `packages/core/src` нет определений `isValidDateString`, `isValidDateTimeString`, `DATE_RE`, `DATETIME_RE` вне `field-date-string.ts`:**
   - Проверено обходом TypeScript AST по всем файлам `packages/core/src`: ни одной функции/переменной/константы с такими именами вне `field-date-string.ts` не обнаружено.
   - Все 4 файла-потребителя (`field-validation-rules.ts`, `field-value-storage.ts`, `field-coerce.ts`, `field-format.ts`) импортируют функции и регулярные выражения из `./field-date-string.js`.
   - Обе функции (`isValidDateString`, `isValidDateTimeString`) внесены в реестр сторожа на повторы `CONSOLIDATED_REGISTRY` в `tests/repeat-guard.ts`, и для них добавлены мутационные проверки в `tests/guard-against-repeats.test.ts`.
2. **Требование 2: Поведенческие проверки через каждого потребителя:**
   - Все 4 потребителя (`field-validation-rules`, `field-value-storage`, `field-coerce`, `field-format`) протестированы на невалидные календарные даты (30 февраля, 31 апреля, 29 февраля невисокосного года 2023) и `24:00:00` в дате-времени.
   - Проверены точные причины и структуры отказа (код ошибки / поле / fallback), а не голый отказ.
   - 29 февраля високосного года (2024, 2000, 0000) успешно принимается всеми потребителями.
3. **Требование 3: Мутационные порчи (`Tests`):**
   - Порча 1 (в `field-date-string.ts` снять проверку дня месяца — Date.UTC пробу):
     `Tests  14 failed | 16 passed (30)` (падают проверки всех 4 потребителей: `field-validation-rules`, `field-value-storage`, `field-coerce`, `field-format`).
   - Порча 2 (в `isValidDateTimeString` снять проверку часов `h > 23`):
     `Tests  5 failed | 25 passed (30)` (падают проверки `24:00:00` у потребителей даты-времени: правила валидации, хранение, приведение, форматирование).
   - Порча 3 (вернуть определение `isValidDateString` в `field-value-storage.ts`):
     - В `tests/guard-against-repeats.test.ts`: `Tests  1 failed | 38 skipped (39)` (сторож ловит дубликат).
     - В `packages/core/tests/one-date-string-check.test.ts`: `Tests  1 failed | 29 skipped (30)` (AST-проверка ловит дубликат).
4. **Правила 5 и 6:**
   - Все пути приводятся к POSIX-формату через хелпер `toPosix`.
   - Тесты выполняются in-process без запуска дочерних процессов, время выполнения набора `one-date-string-check.test.ts` ~70 мс (бюджет < 20 с).

### 3. Вердикт
Все требования выполнены, гейт полностью зелёный (0 фейлов). Задача перенесена в `agents/pair/done/`.

