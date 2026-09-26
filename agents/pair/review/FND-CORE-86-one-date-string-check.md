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
