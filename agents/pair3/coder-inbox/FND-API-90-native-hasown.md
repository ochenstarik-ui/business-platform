# FND-API-90 — тринадцать копий `hasOwn`: заменить встроенным `Object.hasOwn`

Полоса: pair-3. Пакет: `apps/api`. Ветка: `pair3/native-hasown`.

## Что случилось

Приоритет владельца — уборка. В `apps/api/src` тринадцать файлов держат каждый свою трёхстрочную
функцию:

```
function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}
```

Файлы: `module-events.ts`, `module-host-env.ts`, `module-host.ts`, `module-http.ts`,
`module-install-plan.ts`, `module-mount.ts`, `module-permissions.ts`, `module-registry-event.ts`,
`module-request.ts`, `module-snapshot.ts`, `module-uninstall-plan.ts`, `ui-extensions.ts` — и
`slot-contributions.ts`, где тот же текст принимает ещё `number | symbol`. Вызовов — около
девяноста.

Проект собирается под ES2022 (`tsconfig.base.json`: `target` и `lib` — `ES2022`), значит в языке
уже есть `Object.hasOwn(obj, key)` — то же самое, одной встроенной функцией. Свой модуль под
это заводить не нужно.

## Что сделать

1. Во всех тринадцати файлах вызовы `hasOwn(x, k)` заменить на `Object.hasOwn(x, k)`.
2. Все тринадцать определений `hasOwn` удалить.
3. Поведение не меняется: собственное свойство — `true`, унаследованное — `false`, объект без
   прототипа (`Object.create(null)`) работает.

**Не трогать** другие пакеты: в `apps/worker`, `packages/*` свои копии — отдельные задачи.

## Критерий (для тестировщика)

- К1. Во всём `apps/api/src` нет определения функции `hasOwn` — проверка читает файлы и падает,
  если оно появится.
- К2. В `apps/api/src` нет `Object.prototype.hasOwnProperty.call`.
- К3. Поведение на граничных входах — через публичные функции тех файлов, где проверка свойства
  решает исход (например, разбор манифеста модуля или события): свойство, пришедшее из
  прототипа (`Object.create({ key: … })`), не принимается за собственное; объект без прототипа
  разбирается как обычный.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер
