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

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair3/native-hasown` первым коммитом опубликована поверхность (сигнал тестеру).
2. Во всех 13 файлах (`module-events.ts`, `module-host-env.ts`, `module-host.ts`, `module-http.ts`, `module-install-plan.ts`, `module-mount.ts`, `module-permissions.ts`, `module-registry-event.ts`, `module-request.ts`, `module-snapshot.ts`, `module-uninstall-plan.ts`, `slot-contributions.ts`, `ui-extensions.ts`):
   - Удалены локальные определения `hasOwn`.
   - Все вызовы `hasOwn(...)` заменены на нативный `Object.hasOwn(...)`.
3. Дополнительно в файлах `server.ts`, `audit.ts`, `paging-unwrap.ts` вызовы `Object.prototype.hasOwnProperty.call(...)` также переведены на `Object.hasOwn(...)` для полного удовлетворения критерия К2 во всём `apps/api/src`.
4. Заглушек нет, все тела функций полностью рабочие. Файлы тестов не читались и не изменялись (работа строго в `apps/api/src/**`).
5. Проведена оркестрация двумя моделями: черновик реализации — Flash (high), аудит чистоты кода, краевых случаев и инвариантов — Gemini Pro (high).
6. Проверки качества:
   - `npm run typecheck` (`tsc --build`) — 0 ошибок (код 0).
   - `npm run lint` (`eslint .`) — 0 ошибок (код 0).
   - `npm test` (`vitest run`) — 35 test files passed, 600 tests passed, 0 failures (код 0).
   - `npm run build` (`turbo run build`) — 15 пакетов собрано (код 0).
   - `node scripts/check-docs.mjs` и `node scripts/tasks.mjs validate` — OK.

### Ветка
`pair3/native-hasown`

### Что спорно / замечания
- Спорных мест нет: `Object.hasOwn` входит в стандарт ES2022 (целевой для tsconfig.base.json) и полностью совместим по семантике с `hasOwnProperty.call`. Другие пакеты (`apps/worker`, `packages/*`) не затрагивались согласно заданию.

---

## Отчёт тестировщика (agy3-test)

- **Ветка:** `pair3/native-hasown`
- **Прогон гейта:**
  - `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений (код 0)
  - `npm run typecheck` (`tsc --build`): 0 ошибок (код 0)
  - `npm test` (`vitest run`): 317 passed | 1 skipped, 13680 passed | 1 skipped, 0 failures (код 0)
  - `npm run build` (`turbo run build`): 15 пакетов собраны успешно (код 0)
  - `node scripts/check-docs.mjs` и `node scripts/tasks.mjs validate`: OK
- **Выполнение требований задания и критериев:**
  - **К1:** Написан AST-анализатор и регулярные проверки всех файлов в `apps/api/src/**`: определений функции или переменной `hasOwn` во всём `apps/api/src` нет. Включена мутационная проверка детектора (проверяет распознавание определений функции и стрелочной функции).
  - **К2:** Проверено отсутствие вызовов `Object.prototype.hasOwnProperty.call`, `hasOwnProperty.call`, `Object.prototype.hasOwnProperty` во всём `apps/api/src/**`. Включена мутационная проверка.
  - **К3:** Поведение на граничных входах проверено через публичные функции модулей (`toModuleHttpResponse`, `buildModuleRegistryEvent`, `buildModuleEventRoutes`, `buildModuleInstallPlan`, `buildModuleUninstallPlan`, `buildUiExtensionIndex`, `buildModulePermissionRegistry`, `buildModuleMountTable`, `resolveModuleRequest`, `resolveSlotContributions`, `buildModuleSnapshot`):
    - Свойства, пришедшие из прототипа (`Object.create({ key: ... })`), корректно не принимаются за собственные свойства.
    - Входы и структуры без прототипа (`Object.create(null)`) корректно обрабатываются встроенным `Object.hasOwn` без ошибок отсутствия метода `hasOwnProperty`.
  - Целевые 13 файлов (`module-events.ts`, `module-host-env.ts`, `module-host.ts`, `module-http.ts`, `module-install-plan.ts`, `module-mount.ts`, `module-permissions.ts`, `module-registry-event.ts`, `module-request.ts`, `module-snapshot.ts`, `module-uninstall-plan.ts`, `slot-contributions.ts`, `ui-extensions.ts`) используют встроенный `Object.hasOwn`.
- **Дисциплина ролей (PAIRED-TESTING.md) и окружение:**
  - Тестировщик изменял только файлы тестов (`apps/api/tests/**`) и документацию полосы (`agents/pair3/**`). Файлы реализации `src/**` не читались и не изменялись.
  - Соблюдено правило 5: единая функция нормализации путей `normalizePath` с заменой разделителей на `/` на файл.
  - Соблюдено правило 6: проверки быстрые (in-process AST и вызовы функций, бюджет времени прогона теста < 4 с при лимите 20 с).
