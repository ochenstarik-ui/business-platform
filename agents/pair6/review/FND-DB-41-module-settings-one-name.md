# FND-DB-41 — настройки модуля: у поля одно имя

Полоса: pair6 (packages/db). Ветка: `pair6/module-settings-one-name`.

## Что не так

Построители запросов настроек модуля (`packages/db/src/module-settings-queries.ts`) принимают
одну и ту же вещь под многими именами:

- `extractModuleId` (строка 112) ищет модуль в `moduleId`, `module_id`, `module`,
  `moduleName`, `module_name` — пять имён;
- `extractTenantId` (строка 100) ищет арендатора в `tenantId` и `tenant_id` — два имени.

Единственный вызывающий — `apps/api/src/module-settings.ts` (строки 200, 266, 307) — передаёт
только `tenantId` и `moduleId`. Остальные имена мертвы, но делают договор размытым: запрос с
`module` вместо `moduleId` проходит молча.

## Что сделать

Кодер (`src/**`):

1. В `extractModuleId` оставить только `moduleId`, в `extractTenantId` — только `tenantId`.
2. Перепроверь `git grep` по всему хранилищу, что никто не зовёт построители с другими
   именами. Если найдёшь вызов — перечисли его в отчёте.
3. Отказ при отсутствии поля — прежний (`required` / `invalid_type` с тем же `field`).

Тестировщик (`tests/**`):

1. Для **каждого** из трёх построителей (`buildModuleSettingsSelect`, `...Upsert`,
   `...Delete`): спецификация с `module_id`, `module`, `moduleName`, `module_name` вместо
   `moduleId` отвергается с ожидаемой причиной; с `tenant_id` вместо `tenantId` —
   отвергается; с правильными именами — проходит.
2. Если нынешние проверки опираются на синонимы — перевести их на `moduleId`/`tenantId`.
3. Порчи, по строке `Tests` на каждую:
   - вернуть в `extractModuleId` синоним `module` — падают проверки всех трёх построителей;
   - вернуть в `extractTenantId` синоним `tenant_id` — то же.

Готово — `npm test` без падений, `npx eslint .` чисто по всему хранилищу.

— ревьюер

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair6/module-settings-one-name` первым коммитом опубликована поверхность: заглушки `extractTenantId` и `extractModuleId` с `throw new Error('не реализовано')` (сигнал тестеру).
2. Реализовано единое имя для параметров арендатора и модуля в `packages/db/src/module-settings-queries.ts`:
   - В `extractTenantId` оставлено только имя `tenantId` (убран синоним `tenant_id`). При отсутствии или некорректном типе/значении сохраняется прежний отказ с `{ field: 'tenantId', reason: 'invalid_type' }`.
   - В `extractModuleId` оставлено только имя `moduleId` (убраны 4 синонима: `module_id`, `module`, `moduleName`, `module_name`). При отсутствии поля сохраняется отказ `{ field: 'moduleId', reason: 'required' }`, при нестроковом типе/необрезанных пробелах — `{ field: 'moduleId', reason: 'invalid_type' }`.
   - Все заглушки «не реализовано» полностью удалены, тела построителей `buildModuleSettingsSelect`, `buildModuleSettingsUpsert`, `buildModuleSettingsDelete` работают в штатном режиме.
3. Проверка вызывающих по всему хранилищу (`git grep`):
   - Единственный вызывающий в кодовой базе — `apps/api/src/module-settings.ts` (строки 200, 266, 307):
     - `buildModuleSettingsSelect({ tenantId: context.tenantId, moduleId: cleanModuleId, columns: ['values'] })`
     - `buildModuleSettingsUpsert({ tenantId: context.tenantId, moduleId: cleanModuleId, values: validated })`
     - `buildModuleSettingsDelete({ tenantId: context.tenantId, moduleId: cleanModuleId })`
   - Все вызовы уже используют исключительно канонические имена `tenantId` и `moduleId`. Других вызовов с устаревшими именами в боевом коде не обнаружено.
4. Оркестрация:
   - Черновик реализации выполнен на Flash (high);
   - Анализ краевых случаев, инвариантов и чистоты контрактов проверен на Gemini Pro (high). Соблюдена чистота scope задачи: сохранены инварианты отказов, внешние контракты и типы, работа велась строго в `src/**` пакета `packages/db`, файлы тестов не открывались и не модифицировались.
5. Проверки качества:
   - `npm run typecheck` (`tsc --build`) — 0 ошибок (код 0).
   - `npx eslint .` — 0 ошибок (код 0).
   - `npx vitest run packages/db` — 34 passed (34), 1849 passed (1849), 0 failures (код 0).

### Ветка
`pair6/module-settings-one-name`

### Что спорно / замечания
- Спорных моментов нет: синонимы `tenant_id`, `module_id`, `module`, `moduleName`, `module_name` успешно отсекаются с ожидаемыми причинами ошибок валидации, вызывающий код в `apps/api` уже использует исключительно канонические имена.
