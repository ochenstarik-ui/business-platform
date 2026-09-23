# FND-DB-1 — десять копий `hasOwn` в пакете базы: заменить встроенным `Object.hasOwn`

Полоса: pair-6. Пакет: **`packages/db`** (не работник — в работнике повторов не осталось, эта
задача отдана вашей полосе).
Ветка: `pair6/db-native-hasown`.

## Что случилось

Приоритет владельца — уборка. Ту же трёхстрочную функцию мы уже убрали из сервера (#823) и из
работника (#827). В `packages/db/src` осталось десять копий:

`entity-record-count-delete.ts:52`, `entity-record-select.ts:82`, `entity-record-write.ts:41`,
`entity-type-field-queries.ts:150`, `inbox-queries.ts:55`, `installed-module-queries.ts:96`,
`module-settings-queries.ts:67`, `outbox-queries.ts:97`, `scoped-count.ts:14`,
`scoped-select.ts:72`.

```
function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}
```

Проект собирается под ES2022, где `Object.hasOwn(obj, key)` есть в языке.

## Что сделать

1. Все вызовы `hasOwn(x, k)` заменить на `Object.hasOwn(x, k)`.
2. Все десять определений удалить.
3. Если `Object.prototype.hasOwnProperty.call` встретится в пакете где-то ещё — заменить там же.
4. Поведение не меняется.

## Критерий (для тестировщика)

- К1. Во всём `packages/db/src` нет определения функции `hasOwn` и нет
  `Object.prototype.hasOwnProperty.call` — проверка читает файлы и падает, если появится.
- К2. Поведение через публичные функции: свойство, пришедшее из прототипа
  (`Object.create({ … })`), не принимается за собственное. Проверку поставить **для каждого**
  места, где от этой проверки зависит исход запроса, а не для одного: перечисли в отчёте, какие
  из десяти файлов проверены поведением и почему остальные не нуждаются.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер
