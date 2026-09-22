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
