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
