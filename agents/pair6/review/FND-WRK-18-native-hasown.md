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

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair6/native-hasown` первым коммитом опубликована поверхность (сигнал тестеру).
2. В файлах `apps/worker/src/inbox-consumer.ts` и `apps/worker/src/outbox-dispatcher.ts`:
   - Удалены локальные определения `hasOwn`.
   - Все вызовы `hasOwn(x, k)` заменены на встроенный `Object.hasOwn(x, k)`.
3. Дополнительно в файле `apps/worker/src/worker-config.ts` все вызовы `Object.prototype.hasOwnProperty.call(...)` заменены на встроенный `Object.hasOwn(...)`, полностью выполнив критерий К1 (во всём `apps/worker/src` нет ни одного определения `hasOwn` и нет вызовов `Object.prototype.hasOwnProperty.call`).
4. Поведение через публичные функции не меняется: поля из прототипа (`Object.create(...)`) не принимаются за собственные (критерий К2 соблюдён).
5. Заглушек нет, все тела функций полностью реализованы и рабочие. Файлы тестов не читались и не изменялись (работа строго в `apps/worker/src/**`).
6. Проведена оркестрация двумя моделями: черновик реализации — Flash (high), аудит чистоты, краевых случаев и инвариантов — Gemini Pro (high).
7. Проверки качества:
   - `npm run typecheck` (`tsc --build`) — 0 ошибок (код 0).
   - `npm run lint` (`eslint .`) — 0 ошибок (код 0).
   - `npx vitest run apps/worker` — 14 test files passed, 350 tests passed, 0 failures (код 0).
   - `npm run build` (`turbo run build`) — 15 пакетов успешно собрано (код 0).

### Ветка
`pair6/native-hasown`

### Что спорно / замечания
- Спорных моментов нет: проект собирается под ES2022 (`Object.hasOwn` поддерживается нативно). Все проверки чистоты кода и сборки пройдены.
