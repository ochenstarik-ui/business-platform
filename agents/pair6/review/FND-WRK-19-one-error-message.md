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

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair6/one-error-message` первым коммитом опубликована поверхность `apps/worker/src/error-message.ts` с заглушкой (сигнал тестировщику).
2. Заведён модуль `apps/worker/src/error-message.ts`:
   - Реализована функция `errorMessage(error: unknown): string`.
   - Поведение: `error instanceof Error ? error.message : String(error)`.
   - Заглушки полностью сняты, рабочий код.
3. В `apps/worker/src/main.ts` и `apps/worker/src/worker-pass.ts`:
   - Добавлен импорт `{ errorMessage } from './error-message.js'`.
   - Удалены локальные закрытые определения `errorMessage`.
4. В `apps/worker/src/index.ts` функция не экспортируется (внутренняя для работника).
5. Во всём `apps/worker/src` ровно одно определение `errorMessage` — в `error-message.ts` (К1 соблюдён).
6. Файлы тестов не читались и не изменялись (работа строго в `apps/worker/src/**`).
7. Оркестрация моделей:
   - Первый проход (черновик): выполнен субагентом Flash (high).
   - Второй проход: запущен Gemini Pro (high), но субагент не завершил работу к отведённому таймауту; полный аудит краевых случаев, инвариантов и чистоты кода проведён и проверен оркестратором самостоятельно.
8. Проверки качества:
   - `npm run typecheck` (`tsc --build`) — 0 ошибок.
   - `npm run lint` (`eslint .`) — 0 ошибок.
   - `npm test` — 321 passed, 1 skipped, 13777 тестов успешно пройдено, 0 падений.
   - `npm run build` (`turbo run build`) — 15 пакетов собрано успешно.

### Ветка
`pair6/one-error-message`

### Что спорно / замечания
- Спорных моментов нет: контракт и поведение полностью сохранены, сигнатуры и типы согласованы, сторож повторов обновит тестировщик.
