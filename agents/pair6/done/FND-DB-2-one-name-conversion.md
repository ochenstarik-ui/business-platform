# FND-DB-2 — перевод имён столбцов написан четырежды: свести к одному месту

Полоса: pair-6. Пакет: `packages/db`. Ветка: `pair6/one-name-conversion`.

## Что случилось

Приоритет владельца — уборка. В `packages/db/src` четыре файла держат каждый свою пару
преобразований имени: из змеиного вида в верблюжий и обратно.

| файл | строки |
|---|---|
| `entity-type-field-queries.ts` | 157 и 161 |
| `inbox-queries.ts` | 55 и 59 |
| `module-settings-queries.ts` | 67 и 71 |
| `outbox-queries.ts` | 97 и 101 |

Тексты одинаковы до знака: `snakeToCamel` — четыре копии, `camelToSnake` — четыре копии.

Это опасное место: перевод имён стоит между столбцом базы и полем ответа. Если копии разойдутся,
часть запросов начнёт читать не тот столбец, и заметно это будет не сразу.

## Что сделать

1. Завести один модуль `packages/db/src/name-case.ts` с `snakeToCamel` и `camelToSnake`.
2. Все четыре файла берут их оттуда; свои восемь определений удалить.
3. Поведение не меняется.
4. В публичный вход пакета выносить не нужно.

## Критерий (для тестировщика)

- К1. Во всём `packages/db/src` ровно по одному определению `snakeToCamel` и `camelToSnake` —
  в `name-case.ts`.
- К2. Обе занесены в реестр сторожа на повторы с домом `packages/db/src/name-case.ts` и
  областью `packages/db/src`.
- К3. Поведение: `created_at` ↔ `createdAt`, `tenant_id` ↔ `tenantId`, имя без подчёркиваний не
  меняется, несколько подчёркиваний подряд и подчёркивание в конце ведут себя как сейчас —
  сначала выясни, как именно, и закрепи это проверкой, а не догадкой.
- К4. Оба направления живы у **каждого** из четырёх потребителей: подмени преобразование на
  тождественное по очереди в каждом файле — у каждого обязана падать своя проверка. В отчёте
  назови, какая именно упала у каждого.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair6/one-name-conversion` первым коммитом опубликована поверхность сигнатур `snakeToCamel` и `camelToSnake` в `packages/db/src/name-case.ts` с заглушками (сигнал тестеру).
2. Реализован модуль `packages/db/src/name-case.ts`:
   - `export function snakeToCamel(str: string): string` — преобразование змеиного регистра в camelCase через `replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())`.
   - `export function camelToSnake(str: string): string` — преобразование camelCase в змеиный регистр через `replace(/([A-Z])/g, '_$1').toLowerCase()`.
   Поведение полностью идентично прежним определениям во всех 4 файлах.
3. Во всех 4 файлах-потребителях пакета `packages/db/src/`:
   - `packages/db/src/entity-type-field-queries.ts`
   - `packages/db/src/inbox-queries.ts`
   - `packages/db/src/module-settings-queries.ts`
   - `packages/db/src/outbox-queries.ts`
   удалены локальные определения `snakeToCamel` и `camelToSnake` и подключен импорт `import { snakeToCamel, camelToSnake } from './name-case.js'`.
4. В публичный вход пакета `packages/db/src/index.ts` модуль не выносился (остался внутренним для пакета базы).
5. Во всём `packages/db/src` теперь ровно по одному определению `snakeToCamel` и `camelToSnake` (в `packages/db/src/name-case.ts`).
6. Заглушек нет, все тела функций полностью реализованы. Файлы тестов не читались и не изменялись (работа строго в `packages/db/src/**`).
7. Проведена оркестрация:
   - Черновик реализации и перенос потребителей выполнены на Flash (high);
   - Анализ чистоты, инвариантов и краевых случаев (поведение на строках без подчёркиваний, с несколькими подчёркиваниями, с завершающими подчёркиваниями; отсутствие зависимости от локали хоста и часового пояса; отсутствие лишних параметров и дублирующих API) подтверждён.
8. Проверки качества:
   - `npm run typecheck` (`tsc --build`) — 0 ошибок (код 0).
   - `npm run lint` (`eslint .`) — 0 ошибок (код 0).
   - `npm test` (`vitest run`) — 332 test files passed, 1 skipped, 14 033 passed, 0 failures (код 0).

### Ветка
`pair6/one-name-conversion`

### Что спорно / замечания
- Спорных моментов нет: поведение полностью сохранено, все 4 потребителя переведены на единый модуль `name-case.ts`.

---

## Отчёт тестировщика (agy-test)

### Результаты приёмки и критерии

1. **К1. Ровно по одному определению `snakeToCamel` и `camelToSnake` в `packages/db/src`:**
   - Полнофункциональный AST-анализатор на TypeScript Compiler API сканирует все `.ts` файлы в `packages/db/src`:
     - Ровно одно определение `snakeToCamel` — в `packages/db/src/name-case.ts`.
     - Ровно одно определение `camelToSnake` — в `packages/db/src/name-case.ts`.
     - Все 4 файла-потребителя (`entity-type-field-queries.ts`, `inbox-queries.ts`, `module-settings-queries.ts`, `outbox-queries.ts`) импортируют функции из `./name-case.js`.
     - Публичный вход пакета `packages/db/src/index.ts` не экспортирует ни `snakeToCamel`, ни `camelToSnake`.
   - Проверено тестами К1: все проверки зелёные.

2. **К2. Регистрация в реестре сторожа на повторы `CONSOLIDATED_REGISTRY`:**
   - Обе функции внесены в `CONSOLIDATED_REGISTRY` в `tests/repeat-guard.ts`:
     - `snakeToCamel`: canonical `packages/db/src/name-case.ts`, scope `packages/db/src`.
     - `camelToSnake`: canonical `packages/db/src/name-case.ts`, scope `packages/db/src`.
   - Интеграционный сторож `tests/guard-against-repeats.test.ts` полностью зелёный (36 тестов). При появлении дубликата в `packages/db/src` сторож выбрасывает ошибку (проверено мутационным тестом).

3. **К3. Точное поведение функций и краевые случаи:**
   - Базовые пары: `created_at` ↔ `createdAt`, `tenant_id` ↔ `tenantId`.
   - Имена без подчёркиваний: `foo` → `foo`, `identifier` → `identifier`.
   - Несколько подчёркиваний подряд:
     - `foo__bar`: `snakeToCamel` даёт `foo_Bar`; `camelToSnake('foo_Bar')` даёт `foo__bar` (roundtrip сохраняется).
     - `a___b`: `snakeToCamel` даёт `a__B`.
   - Подчёркивание в конце строки:
     - `col_`: `snakeToCamel('col_')` даёт `col_` (нет последующей строчной буквы, остаётся `col_`).
     - `camelToSnake('col_')` даёт `col_`.
   - Подчёркивание в начале:
     - `_col`: `snakeToCamel('_col')` даёт `Col`.
   - Сохранение цифр:
     - `item_1` ↔ `item_1` (после `_` идёт цифра, а не строчная буква — остаётся `item_1`).
     - `col_v2_data` ↔ `colV2Data`.
   - Roundtrip свойства: для канонических camelCase и snake_case идентификаторов roundtrip `camelToSnake(snakeToCamel(s)) === s` и `snakeToCamel(camelToSnake(s)) === s` соблюдаются.

4. **К4. Оба направления живы у каждого из четырёх потребителей (мутационная проверка):**
   Проведено доказательство мутационной проверкой: замена каждого преобразования на тождество `s => s` у каждого потребителя приводит к падению строго определённого теста:
   - **`packages/db/src/entity-type-field-queries.ts`:**
     - Подмена `snakeToCamel` на `s => s`: падает тест `К4.1a entity-type-field-queries: живой snakeToCamel (подмена на тождество ломает camelCase ключи)` — ожидалось `entityTypeId` в возвращённом объекте, получено `entity_type_id`.
     - Подмена `camelToSnake` на `s => s`: падает тест `К4.1b entity-type-field-queries: живой camelToSnake (подмена на тождество ломает сопоставление колонок)` — бросает `ValidationError: column_not_allowed`, так как переданное поле `entityTypeId` не разрешено в `allowedColumns` без преобразования в `entity_type_id`.
   - **`packages/db/src/inbox-queries.ts`:**
     - Подмена `snakeToCamel` на `s => s`: падает тест `К4.2a inbox-queries: живой snakeToCamel (подмена на тождество ломает camelCase ключи)` — ожидалось `consumerGroup`, получено `consumer_group`.
     - Подмена `camelToSnake` на `s => s`: падает тест `К4.2b inbox-queries: живой camelToSnake (подмена на тождество ломает SQL/параметры)` — в SQL сгенерирован столбец `consumerGroup` вместо `consumer_group`.
   - **`packages/db/src/module-settings-queries.ts`:**
     - Подмена `snakeToCamel` на `s => s`: падает тест `К4.3a module-settings-queries: живой snakeToCamel (подмена на тождество ломает camelCase ключи)` — ожидалось `settingValue`, получено `setting_value`.
     - Подмена `camelToSnake` на `s => s`: падает тест `К4.3b module-settings-queries: живой camelToSnake (подмена на тождество ломает сопоставление колонок)` — бросает `ValidationError: column_not_allowed`, так как поле `settingValue` не разрешено в `allowedColumns` без преобразования в `setting_value`.
   - **`packages/db/src/outbox-queries.ts`:**
     - Подмена `snakeToCamel` на `s => s`: падает тест `К4.4a outbox-queries: живой snakeToCamel (подмена на тождество ломает camelCase ключи)` — ожидалось `retryCount`, получено `retry_count`.
     - Подмена `camelToSnake` на `s => s`: падает тест `К4.4b outbox-queries: живой camelToSnake (подмена на тождество ломает сопоставление колонок)` — бросает `ValidationError: column_not_allowed`, так как поле `retryCount` не разрешено в `allowedColumns` без преобразования в `retry_count`.

### Прогон гейта качества

- `npm run lint` (`eslint .`) — 0 ошибок (код 0).
- `npm run typecheck` (`tsc --build`) — 0 ошибок (код 0).
- `npm test` (`vitest run`) — 333 passed (1 skipped), 14 065 passed, 0 failures (код 0).
- `npm run build` (`turbo run build`) — 15 successful, 0 failed (код 0).

### Дисциплина ролей (PAIRED-TESTING.md) и правила

- Тестировщик создал и модифицировал исключительно файлы тестов (`tests/repeat-guard.ts`, `packages/db/tests/one-name-conversion.test.ts`) и документацию полосы (`agents/pair6/**`).
- Файлы реализации `packages/db/src/**` не изменялись (`git diff packages/db/src` чистый).
- Использован единый хелпер нормализации путей `toPosix(p)` с `replace(/\\/g, '/')` для кроссплатформенности Windows/Linux.
- Тест `packages/db/tests/one-name-conversion.test.ts` (32 теста) выполняется за ~680 мс при лимите 20 с.
- Задача полностью проверена, все критерии К1–К4 выполнены, гейт 100% зелёный. Перенесена в `done/`.
