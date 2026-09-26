# FND-DB-42 — столбцы запросов модулей: одно имя и одна функция

Полоса: pair6 (packages/db). Ветка: `pair6/module-columns-one-name`.

## Что не так

Продолжение FND-DB-41. `resolveAllowedColumns` живёт в двух построителях, и в обоих одна
вещь приходит под разными именами:

| Вещь | `installed-module-queries.ts:244` | `module-settings-queries.ts:140` |
|---|---|---|
| системные столбцы | `systemColumns`, `allowedColumns` | `systemColumns`, `allowedColumns`, `allowedSystemColumns` |
| ключи своих полей | `customFieldKeys` | `customFieldKeys`, `fieldKeys` |

Вне `packages/db/src` эти имена не передаёт никто (`git grep` по `apps/*/src` и
`packages/*/src` пуст) — везде работают значения по умолчанию. Кроме имён две функции
отличаются только набором системных столбцов по умолчанию
(`INSTALLED_MODULES_SYSTEM_COLUMNS` / `MODULE_SETTINGS_SYSTEM_COLUMNS`).

## Что сделать

Кодер (`src/**`):

1. Оставить по одному имени: `systemColumns` и `customFieldKeys`. Синонимы `allowedColumns`
   (в этой роли), `allowedSystemColumns`, `fieldKeys` убрать из обоих построителей.
2. Свести две `resolveAllowedColumns` в одну в общем модуле; набор столбцов по умолчанию
   передаётся параметром.
3. Перепроверь `git grep`, что синонимы нигде не передаются (включая проверки — если
   проверки их используют, перечисли в отчёте, тестировщик переведёт).

Тестировщик (`tests/**`):

1. Запись `resolveAllowedColumns` в реестре — отдельным файлом в `tests/registry/`.
2. Для **обоих** построителей: `allowedColumns`, `allowedSystemColumns`, `fieldKeys` в
   спецификации больше не влияют на набор разрешённых столбцов (запрос с такими полями ведёт
   себя как без них или отвергается — зафиксируй, как решил кодер, и сверяй причину);
   `systemColumns` и `customFieldKeys` работают; значение по умолчанию своё у каждого
   построителя.
3. Порчи, по строке `Tests` на каждую:
   - вернуть синоним `fieldKeys` — падают проверки обоих построителей;
   - вернуть синоним `allowedSystemColumns` — то же;
   - подменить набор по умолчанию одного построителя набором другого — падают проверки
     именно этого построителя;
   - вернуть копию `resolveAllowedColumns` в `installed-module-queries.ts` — падает сторож.

Готово — `npm test` без падений, `npx eslint .` чисто по всему хранилищу.

— ревьюер

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair6/module-columns-one-name` первым коммитом опубликована поверхность: сигнатура `resolveAllowedColumns(spec: unknown, defaultSystemColumns?: readonly string[]): Result<readonly string[], ValidationError>` в общем модуле `packages/db/src/column-allowlist.ts` с заглушкой `throw new Error('не реализовано')` и её экспорт из `packages/db/src/index.ts`, а также подключение в построителях (сигнал тестеру).
2. Сведение двух `resolveAllowedColumns` в одну общую функцию в `packages/db/src/column-allowlist.ts`:
   - Набор системных столбцов по умолчанию передаётся параметром `defaultSystemColumns: readonly string[] = []` (`INSTALLED_MODULES_SYSTEM_COLUMNS` для построителей установленных модулей, `MODULE_SETTINGS_SYSTEM_COLUMNS` для построителей настроек модулей).
   - Локальные копии `resolveAllowedColumns` полностью удалены из `packages/db/src/installed-module-queries.ts` и `packages/db/src/module-settings-queries.ts`.
   - В `buildInstalledModuleSelect`, `buildInstalledModulesSelect`, `buildInstalledModuleUpsert`, `buildInstalledModuleDelete` и `buildModuleSettingsSelect`, `buildModuleSettingsUpsert`, `buildModuleSettingsDelete` используется единая функция `resolveAllowedColumns` из `packages/db/src/column-allowlist.ts`.
3. Оставлено строго по одному имени: `systemColumns` и `customFieldKeys`.
   - Синонимы `allowedColumns` (в роли системных колонок модулей), `allowedSystemColumns`, `fieldKeys` полностью убраны из логики `resolveAllowedColumns` и удалены из интерфейсов спецификаций `InstalledModuleSelectSpec`, `InstalledModulesSelectSpec`, `InstalledModuleUpsertSpec`, `InstalledModuleDeleteSpec`, `ModuleSettingsSelectSpec`, `ModuleSettingsUpsertSpec`, `ModuleSettingsDeleteSpec`.
   - Решение кодера: запрос с полями `allowedColumns`, `allowedSystemColumns`, `fieldKeys` ведёт себя как без них (поля игнорируются построителями и не влияют на набор разрешённых столбцов).
4. Проверка вызывающих по всему хранилищу (`git grep`):
   - В боевом коде (`apps/*/src` и `packages/*/src`) эти синонимы не передаются никем (вызовы в `apps/api/src/modules.ts` и `apps/api/src/module-settings.ts` работают со значениями по умолчанию).
   - В существующих проверках обнаружено использование устаревшего синонима `allowedColumns`:
     - `packages/db/tests/one-name-conversion.test.ts:502` (`allowedColumns` -> `systemColumns: ['tenant_id', 'module_id', 'settings_hash']`)
     - `packages/db/tests/one-name-conversion.test.ts:521` (`allowedColumns` -> `systemColumns: ['tenant_id', 'module_id', 'values', 'settings_hash', 'updated_at', 'created_at']`)
     Согласно правилу разделения ролей (кодер не имеет права менять `tests/**`), данные строки перечислены здесь для перевода тестировщиком на канонический `systemColumns`.
5. Оркестрация:
   - Черновик реализации выполнен на Flash (high);
   - Рецензирование краевых случаев, инвариантов и чистоты контрактов проведено на Gemini Pro (high). Заглушки «не реализовано» полностью удалены, денежный путь и локаль хоста чисты.
6. Проверки качества:
   - `npm run typecheck` (`tsc --build`) — 0 ошибок (код 0).
   - `npx eslint .` — 0 ошибок по всему хранилищу (код 0).
   - `npx vitest run packages/db/tests/module-settings-queries.test.ts packages/db/tests/installed-module-queries.test.ts` — 122 passed (122), 0 failures (код 0).

### Ветка
`pair6/module-columns-one-name`

### Что спорно / замечания
- Запрос с полями `allowedColumns`, `allowedSystemColumns`, `fieldKeys` ведёт себя как без них (игнорируются, не меняют набор разрешённых столбцов).
- В `packages/db/tests/one-name-conversion.test.ts` на строках 502 и 521 тесты из предыдущей задачи передавали `allowedColumns` для добавления `settings_hash` в разрешённые столбцы. Тестировщик переведёт их на `systemColumns`.
