# FND-API-92 — восемь копий `timestamp(value)`: свести к одной

Полоса: pair-3. Пакет: `apps/api`. Ветка: `pair3/one-timestamp`.

## Что случилось

Приоритет владельца — уборка. В `apps/api/src` восемь файлов держат каждый свою функцию

```
function timestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
```

Файлы: `companies.ts`, `contacts.ts`, `dashboard.ts`, `entity-records.ts`, `invites.ts`,
`members.ts`, `orders.ts`, `roles.ts`. Тексты одинаковы до знака. Так ответы сервера переводят
время из строки базы в ISO.

## Что сделать

1. Завести один модуль `apps/api/src/iso-timestamp.ts` с `export function timestamp(value)` того
   же вида.
2. Все восемь файлов берут функцию оттуда; свои определения удалить.
3. Поведение не меняется, в том числе: строка, из которой не получается дата, по-прежнему
   бросает `RangeError` из `toISOString` — в этой задаче это не чинить.

## Критерий (для тестировщика)

- К1. Во всём `apps/api/src` ровно одно определение `timestamp` — в `iso-timestamp.ts`.
- К2. `timestamp` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
  `CONSOLIDATED_REGISTRY`) с домом `apps/api/src/iso-timestamp.ts` и областью `apps/api/src`.
- К3. Поведение: `Date` и строка с поясом дают один и тот же ISO; строка без пояса разбирается
  как сейчас; неразборчивая строка — `RangeError`.
- К4. Хотя бы два потребителя (например, список ролей и список участников) отдают время в ISO
  при строке из базы — проверка через их публичные функции с поддельным клиентом базы.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер
