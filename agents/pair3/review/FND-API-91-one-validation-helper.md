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
