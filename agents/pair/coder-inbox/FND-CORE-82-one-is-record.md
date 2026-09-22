# FND-CORE-82 — четыре копии `isRecord` в ядре: свести к одной

Полоса: pair (1). Пакет: `packages/core`. Ветка: `pair/one-is-record`.

## Что случилось

Приоритет владельца — уборка. В `packages/core/src` четыре файла держат каждый свою закрытую

```
function isRecord(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}
```

Файлы: `entity-record.ts:21`, `entity-record-migrate.ts:33`,
`entity-schema-allowed-fields.ts:12`, `entity-schema-diff.ts:30`. Тексты одинаковы до знака.

## Что сделать

1. Завести один модуль `packages/core/src/is-record.ts` с `isRecord` того же вида.
2. Все четыре файла берут функцию оттуда; свои определения удалить.
3. Поведение не меняется. Выносить в публичный вход ядра не нужно.

## Критерий (для тестировщика)

- К1. Во всём `packages/core/src` ровно одно определение `isRecord` — в `is-record.ts`.
- К2. `isRecord` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
  `CONSOLIDATED_REGISTRY`) с домом `packages/core/src/is-record.ts` и областью
  `packages/core/src`.
- К3. Поведение: `{}` и `Object.create(null)` — `true`; `null`, массив, строка, число,
  `undefined` — `false`.
- К4. Хотя бы один потребитель (например, разбор записи сущности) по-прежнему отвергает массив
  на месте объекта — проверка через его публичную функцию, с текстом отказа.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер
