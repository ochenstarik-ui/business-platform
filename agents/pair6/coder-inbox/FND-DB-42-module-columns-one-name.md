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
