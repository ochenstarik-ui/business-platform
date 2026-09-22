# FND-API-91 — двенадцать копий `validation(field, reason)`: свести к одной

Полоса: pair-3. Пакет: `apps/api`. Ветка: `pair3/one-validation-helper`.

## Что случилось

Приоритет владельца — уборка. В `apps/api/src` двенадцать файлов держат каждый свою функцию

```
function validation(field: string, reason: string): ValidationError {
  return new ValidationError({ field, reason });
}
```

Файлы: `companies.ts`, `contacts.ts`, `content-type.ts`, `dashboard.ts`, `date-range.ts`,
`entity-records.ts`, `history.ts`, `invites.ts`, `members.ts`, `orders.ts`, `pagination.ts`,
`roles.ts`. Вызовов — около ста семидесяти. Тексты одинаковы до знака.

## Что сделать

1. Завести один модуль `apps/api/src/validation-error.ts` с `export function validation(field,
   reason)` того же вида.
2. Все двенадцать файлов берут функцию оттуда; свои определения удалить.
3. Поведение не меняется. Выносить в публичный вход пакета (`index.ts`) не нужно.

**Не трогать** в этой задаче `timestamp` (восемь копий в тех же файлах) — это отдельная задача.

## Критерий (для тестировщика)

- К1. Во всём `apps/api/src` ровно одно определение `validation` — в `validation-error.ts`.
- К2. `validation` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
  `CONSOLIDATED_REGISTRY`) с домом `apps/api/src/validation-error.ts` и областью `apps/api/src`.
- К3. Поведение: `validation('limit', 'invalid_limit')` — `ValidationError` с этими `field` и
  `reason`; хотя бы два потребителя (например, разбор страницы и разбор диапазона дат) на
  неверный ввод по-прежнему отдают отказ с прежними `field` и `reason` — проверить текст отказа,
  а не только факт.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair3/one-validation-helper` первым коммитом опубликована поверхность `apps/api/src/validation-error.ts` с заглушкой (сигнал тестеру).
2. Реализован единый модуль `apps/api/src/validation-error.ts` с рабочей функцией `validation(field: string, reason: string): ValidationError { return new ValidationError({ field, reason }); }`. Модуль не экспортируется в `index.ts`.
3. Во всех 12 целевых файлах (`companies.ts`, `contacts.ts`, `content-type.ts`, `dashboard.ts`, `date-range.ts`, `entity-records.ts`, `history.ts`, `invites.ts`, `members.ts`, `orders.ts`, `pagination.ts`, `roles.ts`):
   - Удалены локальные определения `function validation(...)`.
   - Добавлен импорт `import { validation } from './validation-error.js';`.
   - Очищены неиспользуемые импорты `ValidationError` там, где они больше не требовались.
4. Функции `timestamp` ни в одном из файлов не затрагивались согласно заданию.
5. Заглушек нет, все тела функций полностью реализованы и работоспособны.
6. Файлы тестов не читались и не изменялись (работа велась строго в `apps/api/src/**`).
7. Проведена оркестрация двумя моделями:
   - Черновик реализации — Flash (high).
   - Аудит чистоты кода, краевых случаев и инвариантов — Gemini Pro (high).
8. Локальные проверки качества:
   - `npm run typecheck` (`tsc --build`): 0 ошибок (код 0).
   - `npm run lint` (`eslint .`): 0 ошибок (код 0).
   - Тесты затронутых модулей и гейты сборки (`prepare-runtime.sh`, `serve-admin.test.ts`, `pagination.test.ts`, `date-range.test.ts`, `orders.test.ts`, `companies.test.ts`, `contacts.test.ts`, `history.test.ts`, `invites.test.ts`, `members.test.ts`, `roles.test.ts`, `content-type.test.ts`): все зелёные, 0 ошибок по задаче.

### Ветка
`pair3/one-validation-helper`

### Что спорно / замечания
- В `apps/api/tests/sort-orphans.test.ts` (тест задачи FND-API-83 по инвентаризации файлов `apps/api/src`) зафиксирован список из 62 файлов, существовавших до создания `validation-error.ts`. Тестировщик актуализирует список / сторожа при написании тестов в `tests/**`.

---

## Отчёт тестировщика (agy3-test)

- **Ветка:** `pair3/one-validation-helper`
- **Прогон гейта:**
  - `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений (код 0)
  - `npm run typecheck` (`tsc --build`): 0 ошибок (код 0)
  - `npm test` (`vitest run`): 319 passed | 1 skipped, 13740 passed | 1 skipped, 0 failures (код 0)
  - `npm run build` (`turbo run build`): 15 пакетов собраны успешно (код 0)
- **Выполнение требований задания и критериев:**
  - **К1:** Во всём `apps/api/src` ровно одно определение `validation` — в `validation-error.ts`. Все 12 целевых файлов (`companies.ts`, `contacts.ts`, `content-type.ts`, `dashboard.ts`, `date-range.ts`, `entity-records.ts`, `history.ts`, `invites.ts`, `members.ts`, `orders.ts`, `pagination.ts`, `roles.ts`) очищены от локальных определений `validation` и импортируют функцию из `./validation-error.js`. В `index.ts` функция не вынесена. Функции `timestamp` в 8 файлах не затрагивались.
  - **К2:** `validation` занесён в реестр сторожа повторов `CONSOLIDATED_REGISTRY` в `tests/repeat-guard.ts` с каноническим домом `apps/api/src/validation-error.ts` и областью (scope) `apps/api/src`. Добавлены проверки и мутационные тесты в `tests/guard-against-repeats.test.ts` и `apps/api/tests/one-validation-helper.test.ts` (проверено обнаружение несанкционированного дубликата в `apps/api/src` и изоляция области).
  - **К3:** Поведение `validation('limit', 'invalid_limit')` возвращает `ValidationError` с `{ field: 'limit', reason: 'invalid_limit' }`. Потребители проверены на сохранение точных текстов отказа (`details.field` и `details.reason`):
    - `parsePagination` (`limit=-5` -> `field: 'limit', reason: 'invalid_limit'`; `offset=-10` -> `field: 'offset', reason: 'invalid_offset'`)
    - `parseDateRange` (`from=not-a-date` -> `field: 'from', reason: 'invalid_date'`; перевёрнутый диапазон -> `field: 'from', reason: 'invalid_range'`; превышение интервала -> `field: 'dateRange', reason: 'max_span_exceeded'`)
    - `requireJsonContentType` (`text/html` -> `field: 'content-type', reason: 'unsupported_media_type'`)
  - Актуализирован инвентарь `LIVE_MODULES` в `apps/api/tests/sort-orphans.test.ts` с добавлением `validation-error.ts`.
- **Дисциплина ролей (PAIRED-TESTING.md) и окружение:**
  - Тестировщик изменял только файлы тестов (`tests/**`, `apps/api/tests/**`) и документацию полосы (`agents/pair3/**`). Файлы реализации `src/**` не читались и не изменялись.
  - Соблюдено правило 5: единая функция нормализации путей `toPosix` с приведением всех разделителей к `/`.
  - Соблюдено правило 6: проверки быстрые (выполнение нового тестового файла ~3.7 с при общем бюджете 20 с).

### Дополнение по замечанию приёмки (слияние с main)
- Слит `origin/main` в ветку `pair3/one-validation-helper`.
- Разрешён конфликт в `tests/repeat-guard.ts` и `tests/guard-against-repeats.test.ts` с сохранением обеих записей (`isValidDate` и `validation`). Мутационный тест `validation` переименован в «Порча (з, FND-API-91)».
- Полный гейт (`npm run lint && npm run typecheck && npm test && npm run build`) пройден с 0 ошибок. Файл задачи перенесён в `agents/pair3/done/`.
