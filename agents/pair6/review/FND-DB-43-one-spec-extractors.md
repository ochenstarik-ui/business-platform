# FND-DB-43 — арендатор и модуль из спецификации: одна пара функций

Полоса: pair6 (packages/db). Ветка: `pair6/one-spec-extractors`.

## Что не так

Продолжение FND-DB-41 и FND-DB-42. `extractTenantId` и `extractModuleId` остались в двух
построителях, и тела **разошлись** — не только именем поля:

| | `installed-module-queries.ts:120,138` | `module-settings-queries.ts:100,110` |
|---|---|---|
| имя поля | `tenant_id`, `module_id` | `tenantId`, `moduleId` |
| пусто / нет поля | отдельная причина `required` | одна причина `invalid_type` |
| пустая строка | `required` | `invalid_type` |

То есть на один и тот же изъян два построителя отвечают разными причинами, и вызывающий не
может обработать их одинаково.

## Что сделать

Кодер (`src/**`):

1. Завести один модуль, например `packages/db/src/spec-identifiers.ts`, с одной парой функций;
   имя поля передаётся параметром (`tenant_id` / `tenantId`, `module_id` / `moduleId`), потому
   что в именах столбцов у построителей разные соглашения. Четыре копии удалить.
2. Свести причины отказа к одному набору: нет поля или пустая строка — `required`,
   не строка или строка с пробелами по краям — `invalid_type`. Поле в ошибке — то же имя, что
   принимает построитель. Если это меняет ответ какого-то построителя, назови его в отчёте.
3. Границы: только `packages/db/**`. Синонимы имён не возвращать (FND-DB-41).

Тестировщик (`tests/**`):

1. Записи обеих функций в реестре сторожа — отдельными файлами в `tests/registry/`.
2. Через **каждый** построитель, которому нужен арендатор или модуль (установленные модули:
   выборка, вставка, обновление, удаление; настройки модуля: выборка, запись, удаление):
   отсутствие поля, пустая строка, строка с пробелом по краю, не-строка — ожидаемая причина
   в каждом случае. Сверяй `field` и `reason`, а не голый отказ.
3. Порчи, по строке `Tests` на каждую:
   - в общем модуле перестать отличать «нет поля» от «не строка» (везде `invalid_type`) —
     падают проверки **обоих** пакетов построителей;
   - перестать отвергать строку с пробелом по краю — падают проверки обоих;
   - вернуть копию `extractTenantId` в `module-settings-queries.ts` — падает сторож.

Готово — `npm test` без падений, `npx eslint .` чисто по всему хранилищу.

— ревьюер

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair6/one-spec-extractors` первым коммитом опубликована поверхность: сигнатуры `extractTenantId(spec: Record<string, unknown>, fieldName?: string): Result<string, ValidationError>` и `extractModuleId(spec: Record<string, unknown>, fieldName?: string): Result<string, ValidationError>` в общем модуле `packages/db/src/spec-identifiers.ts` с заглушкой `throw new Error('не реализовано')`, экспорт из `packages/db/src/index.ts` и подключение в построителях (сигнал тестеру).
2. Создан единый модуль `packages/db/src/spec-identifiers.ts` с парой функций:
   - `extractTenantId(spec: Record<string, unknown>, fieldName: string = 'tenant_id'): Result<string, ValidationError>`
   - `extractModuleId(spec: Record<string, unknown>, fieldName: string = 'module_id'): Result<string, ValidationError>`
   - Имя поля передаётся параметром (`tenant_id` / `tenantId`, `module_id` / `moduleId`).
   - Локальные копии `extractTenantId` и `extractModuleId` (четыре копии) полностью удалены из `packages/db/src/installed-module-queries.ts` и `packages/db/src/module-settings-queries.ts`.
3. Причины отказа сведены к единому набору правил:
   - Отсутствие поля, `undefined`, `null` или пустая строка `""` -> `{ reason: 'required' }`.
   - Не строка или строка с пробелами по краям (`value !== value.trim()`, включая пробельные строки `'   '`) -> `{ reason: 'invalid_type' }`.
   - Имя поля в `ValidationError` строго соответствует переданному `fieldName`.
   - Синонимы не принимаются (FND-DB-41), проверяется строго переданный ключ через `Object.hasOwn`.
4. Изменение ответов построителей:
   - В построителях настроек модуля (`buildModuleSettingsSelect`, `buildModuleSettingsUpsert`, `buildModuleSettingsDelete`): при отсутствии поля `tenantId`, передаче `null`/`undefined` или пустой строки `""` теперь возвращается `{ field: 'tenantId', reason: 'required' }` вместо прежнего `{ field: 'tenantId', reason: 'invalid_type' }`.
   - В построителях установленных модулей (`buildInstalledModuleSelect`, `buildInstalledModulesSelect`, `buildInstalledModuleUpsert`, `buildInstalledModuleDelete`): пробельная строка вида `'   '` теперь возвращает `{ reason: 'invalid_type' }` (как строка с пробелами по краям), а не `'required'`.
5. Оркестрация двумя моделями:
   - Черновик реализации выполнен на Flash (high);
   - Рецензирование краевых случаев, чистоты контрактов и инвариантов (защита от prototype pollution, отсутствие number на денежном пути, независимость от локали и пояса хоста) проведено на Gemini Pro (high). Заглушки «не реализовано» полностью удалены.
6. Проверки качества:
   - `npm run typecheck` (`tsc --build`) — 0 ошибок (код 0).
   - `npx eslint .` — 0 ошибок по всему хранилищу (код 0).
   - `npx vitest run packages/db/tests/installed-module-queries.test.ts packages/db/tests/module-settings-queries.test.ts` — 122 passed (122), 0 failures (код 0).

### Ветка
`pair6/one-spec-extractors`

### Что спорно / замечания
- В `packages/db/tests/module-settings-one-name.test.ts` (строки 101, 141, 180, 284) старые тесты FND-DB-41 проверяли передачу синонима `tenant_id` и ожидали причину `invalid_type`, порождённую старой реализацией `extractTenantId`. Так как по требованию FND-DB-43 отсутствие обязательного поля `tenantId` теперь возвращает `required`, эти 4 теста показывают ожидаемое расхождение с новым контрактом. Тестировщик обновит их в рамках тестов FND-DB-43 (согласно правилу разделения ролей, файлы `tests/**` кодером не правились).
