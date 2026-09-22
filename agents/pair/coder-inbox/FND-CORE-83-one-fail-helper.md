# FND-CORE-83 — шестнадцать копий `fail(field, reason)` в ядре: свести к одной

Полоса: pair (1). Пакет: `packages/core`. Ветка: `pair/one-fail-helper`.

## Что случилось

Приоритет владельца — уборка. В `packages/core/src` шестнадцать файлов держат каждый свою
закрытую функцию

```
function fail(field: string, reason: string): Result<never, ValidationError> {
  return err(new ValidationError({ field, reason }));
}
```

Тело у всех одно и то же. Отличается только объявленный тип ответа:

| вариант | где |
|---|---|
| `Result<never, ValidationError>` | тринадцать файлов, в том числе `delivery-batch.ts:27`, `entity-record.ts:18`, `entity-schema.ts:22`, `entity-type-registry.ts:17` |
| `Result<string \| bigint \| boolean, ValidationError>` | `field-coerce.ts:69` |
| без объявленного типа | `field-definition.ts:34` |
| `Result<string, ValidationError>` | `field-format.ts:19` |

Вызовов — больше двухсот. `Result<never, E>` подходит на место любого из этих типов, поэтому
общий вариант годится всем без правки вызовов.

## Что сделать

1. Завести один модуль `packages/core/src/fail.ts` с
   `export function fail(field: string, reason: string): Result<never, ValidationError>`.
2. Все шестнадцать файлов берут функцию оттуда; свои определения удалить.
3. Поведение не меняется. В публичный вход ядра (`index.ts`) не выносить.
4. Если где-то после этого не сходятся типы — не подгонять приведением, а написать в отчёте, где
   и почему.

## Критерий (для тестировщика)

- К1. Во всём `packages/core/src` ровно одно определение `fail` — в `fail.ts`.
- К2. `fail` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
  `CONSOLIDATED_REGISTRY`) с домом `packages/core/src/fail.ts` и областью `packages/core/src`.
- К3. Поведение: `fail('name', 'required')` — отказ с этими `field` и `reason`.
- К4. Отказы четырёх потребителей разных вариантов (`field-coerce`, `field-definition`,
  `field-format` и любой из тринадцати) по-прежнему приходят с прежними `field` и `reason` —
  проверка через их публичные функции, с текстом отказа.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер
