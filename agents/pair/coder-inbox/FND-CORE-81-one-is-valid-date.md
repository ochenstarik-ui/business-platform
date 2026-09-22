# FND-CORE-81 — пять копий `isValidDate` в ядре: свести к одной

Полоса: pair (1). Пакет: `packages/core`. Ветка: `pair/one-is-valid-date`.

## Что случилось

Приоритет владельца — уборка. В `packages/core/src` пять файлов держат каждый свою закрытую
`isValidDate(value: unknown): value is Date`:

| файл | строка | вариант |
|---|---|---|
| `login-email-change.ts` | 27 | А |
| `organization-invite.ts` | 33 | А |
| `password-history.ts` | 26 | А |
| `session-revocation.ts` | 37 | А |
| `ownership-transfer.ts` | 43 | Б |

А: `value instanceof Date && !Number.isNaN(value.getTime())`.

Б: вместо `instanceof Date` принимает и объект, у которого
`Object.prototype.toString.call(value) === '[object Date]'`. Этот признак подделывается через
`Symbol.toStringTag`: объект `{ [Symbol.toStringTag]: 'Date' }` проходит первую половину, а на
`getTime()` падает с `TypeError` вместо отказа.

## Что сделать

1. Завести один модуль `packages/core/src/valid-date.ts` с `isValidDate` варианта **А**.
2. Все пять файлов берут функцию оттуда; свои определения удалить.
3. В `ownership-transfer.ts` поведение меняется намеренно: поддельная «дата» теперь отвергается
   обычным отказом этого модуля, а не исключением `TypeError`. Отметить в отчёте.
4. Выносить в публичный вход ядра не нужно.

## Критерий (для тестировщика)

- К1. Во всём `packages/core/src` ровно одно определение `isValidDate` — в `valid-date.ts`.
- К2. `isValidDate` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
  `CONSOLIDATED_REGISTRY`) с домом `packages/core/src/valid-date.ts` и областью
  `packages/core/src`.
- К3. Поведение: настоящая дата — `true`; `new Date('x')` — `false`; строка, число, `null` —
  `false`; `{ [Symbol.toStringTag]: 'Date', getTime: () => 0 }` — `false`.
- К4. Через публичную функцию `ownership-transfer`: поддельная дата с `Symbol.toStringTag` без
  `getTime` даёт отказ модуля, а не брошенное `TypeError`. На main проверка должна быть красной.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер
