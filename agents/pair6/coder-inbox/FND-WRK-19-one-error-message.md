# FND-WRK-19 — две копии `errorMessage` в работнике: свести к одной

Полоса: pair-6. Пакет: `apps/worker`. Ветка: `pair6/one-error-message`.

## Что случилось

Приоритет владельца — уборка. В `apps/worker/src` два файла держат каждый свою закрытую

```
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
```

Файлы: `main.ts:36` и `worker-pass.ts:53`. Тексты одинаковы.

## Что сделать

1. Завести один модуль `apps/worker/src/error-message.ts` с `errorMessage` того же вида.
2. Оба файла берут функцию оттуда; свои определения удалить.
3. Поведение не меняется. В публичный вход работника (`index.ts`) не выносить.

## Критерий (для тестировщика)

- К1. Во всём `apps/worker/src` ровно одно определение `errorMessage` — в `error-message.ts`.
- К2. `errorMessage` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
  `CONSOLIDATED_REGISTRY`) с домом `apps/worker/src/error-message.ts` и областью
  `apps/worker/src`.
- К3. Поведение: `Error('x')` — `'x'`; строка — она же; `null` — `'null'`; объект — через
  `String`.
- К4. Хотя бы один из двух потребителей, получив ошибку-строку (не `Error`), записывает её текст
  в журнал или результат прохода — проверка через публичную функцию.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер
