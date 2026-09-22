# FND-WRK-18 — две копии `hasOwn` в работнике: заменить встроенным `Object.hasOwn`

Полоса: pair-6. Пакет: `apps/worker`. Ветка: `pair6/native-hasown`.

## Что случилось

Приоритет владельца — уборка. В сервере тринадцать копий этой функции уже заменены встроенной
(FND-API-90, #823). В работнике остались две:

- `apps/worker/src/inbox-consumer.ts:71`
- `apps/worker/src/outbox-dispatcher.ts:120`

```
function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}
```

Проект собирается под ES2022 — `Object.hasOwn(obj, key)` есть в языке.

## Что сделать

1. Вызовы `hasOwn(x, k)` в обоих файлах заменить на `Object.hasOwn(x, k)`.
2. Оба определения удалить.
3. Поведение не меняется.

## Критерий (для тестировщика)

- К1. Во всём `apps/worker/src` нет определения функции `hasOwn` и нет
  `Object.prototype.hasOwnProperty.call`.
- К2. Поведение через публичные функции обоих файлов: поле, пришедшее из прототипа
  (`Object.create({ поле: … })`), не принимается за собственное — для каждого файла своя
  проверка, по тому полю, где проверка свойства решает исход.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер
