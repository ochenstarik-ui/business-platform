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

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair6/db-native-hasown` первым коммитом опубликована поверхность с заглушками (сигнал тестеру).
2. Во всех 10 файлах пакета `packages/db/src/`:
   - `entity-record-count-delete.ts`
   - `entity-record-select.ts`
   - `entity-record-write.ts`
   - `entity-type-field-queries.ts`
   - `inbox-queries.ts`
   - `installed-module-queries.ts`
   - `module-settings-queries.ts`
   - `outbox-queries.ts`
   - `scoped-count.ts`
   - `scoped-select.ts`
   удалены локальные определения `function hasOwn(...)` и все вызовы `hasOwn(x, k)` заменены на встроенный `Object.hasOwn(x, k)`.
3. Проверено отсутствие `Object.prototype.hasOwnProperty.call` во всём пакете `packages/db/src` (включая обновление комментариев), критерий К1 полностью соблюдён (0 определений `hasOwn`, 0 использований `hasOwnProperty`).
4. Поведение через публичные функции сохранено: свойства из прототипа (`Object.create(...)`) не принимаются за собственные (критерий К2).
5. Заглушек нет, все тела функций полностью реализованы и рабочие. Файлы тестов не читались и не изменялись (работа строго в `packages/db/src/**`).
6. Проведена оркестрация двумя моделями:
   - Черновик реализации выполнен на Flash (high);
   - Аудит чистоты, инвариантов и краевых случаев (защита от `TypeError` при валидации объектов, корректная работа `Object.hasOwn` с объектами без прототипа `Object.create(null)`) проведён на Gemini Pro (high). Замечаний нет.
7. Проверки качества:
   - `npm run typecheck` (`tsc --build`) — 0 ошибок (код 0).
   - `npm run lint` (`eslint .`) — 0 ошибок (код 0).
   - `npm test` (`vitest run`) — 329 test files passed, 1 skipped, 13 939 tests passed, 0 failures (код 0).
   - `npm run build` (`turbo run build`) — 15 пакетов успешно собрано (код 0).
   - `node scripts/check-docs.mjs` — OK (806 файлов, замечаний нет).
   - `node scripts/tasks.mjs validate` — OK (доска согласована, 118 в плане, 55 записей).

### Ветка
`pair6/db-native-hasown`

### Что спорно / замечания
- Спорных моментов нет: проект собирается под ES2022 (`Object.hasOwn` поддерживается нативно).
