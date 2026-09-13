# Post-merge audit — grok — 3d94eaa9

- **Аналитик:** grok
- **Диапазон:** `37cf5c4b00c60b76add4e74405b18633abfc0b7b..3d94eaa9615f7baa22d18390f9c12942c77d93e2`
- **Короткий SHA:** `3d94eaa9`
- **Merge tip:** 3d94eaa9 — FND-API-1 matchModuleRoute (#203) + FND-CFG-1 normalizeSettingsSchema (#204) + grok contract-imports chore (#205)
- **Объём diff (код):** `apps/api/src/module-route.ts`, `apps/api/tests/module-route.test.ts`, `packages/config/src/settings-schema.ts`, `packages/config/tests/settings-schema.test.ts`, `packages/config/src/index.ts` (+ agents inbox/done, VALIDATION-REPORT)
- **Дата:** 2026-09-12 (UTC+7)
- **Инструменты:** ручной разбор diff; node-реплика `cleanPrefix`/`matchModuleRoute` для edge-cases; статический разбор тестов (vitest в worktree не найден — `vitest: not found` / у `@krona/config` нет script `test`)

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Средняя — пустой / whitespace-only `apiPrefix` становится catch-all `/`

**Суть:** `cleanPrefix('')` и `cleanPrefix('   ')` дают `'/'`. Ветка `prefix === '/'` в `matchPrefix` матчит **любой** pathname. Модуль с пустым или пробельным `apiPrefix` забирает все пути, для которых нет более длинного префикса (health, ready, чужие модули без mount). Два таких префикса (`''` и `'/'`) ловятся как `duplicate_prefix` — хорошо; один — нет.
**Место:** `apps/api/src/module-route.ts` `cleanPrefix` (~14–27) + `matchPrefix` (~33–37); подтверждено node-пробой на логике tip.
**Сценарий отказа:** манифест с `api_prefix: ""` или опечаткой-пробелами → `matchModuleRoute('/health', …)` / `'/api/v1/other'` → `kind:'match'` на «битый» модуль; host отдаёт чужой handler или 503 при `enabled:false` на весь unmatched surface.
**Уверенность:** подтверждено
**Severity:** средняя
**Follow-up:** отклонять пустой/`/` (или только явно разрешённый root) на этапе mount/manifest; добавить тест на empty/whitespace `apiPrefix`.

### 2. Низкая — pathname с `..` не нормализуется до матча

**Суть:** `/api/v1/staff/../billing` матчится на staff с `rest:'/../billing'`, а не на billing, хотя семантически путь после normalize — `/api/v1/billing`. Функция чистая и спека FND-API-1 этого не требует; риск проявится, если caller передаст сырой path без `path.posix.normalize` / URL pathname cleanup.
**Место:** `apps/api/src/module-route.ts` `matchModuleRoute` (~80–105); проба на реплике.
**Сценарий отказа:** будущий host без нормализации path → неверный module owner / обход ожидания longest-prefix между соседними mounts.
**Уверенность:** подозрение (server.ts в этом diff не трогали; контракт caller ещё не зафиксирован)
**Severity:** низкая

### 3. Низкая — ключи/лейблы settings с ведущими/хвостовыми пробелами проходят и сохраняются as-is

**Суть:** `isNonEmptyString` проверяет `trim().length > 0`, но в результат пишется исходная строка. `"foo"` и `" foo "` — разные ключи для `duplicate_field_key` / `duplicate_group_key`.
**Место:** `packages/config/src/settings-schema.ts` `isNonEmptyString` (~47–49) и присвоение `fieldKey`/`groupKey` (~96–97, ~129).
**Сценарий отказа:** два поля с визуально одинаковыми ключами в schema JSON → оба принимаются; UI/хранилище настроек расходятся.
**Уверенность:** подтверждено
**Severity:** низкая
**Follow-up:** trim при нормализации или reject whitespace-padded keys.

### 4. Подозрение низкое — дубликаты `options[].value` в select/multiselect не запрещены

**Суть:** спека требует непустые `{value,label}`, но уникальность `value` внутри options не проверяется. Два пункта с одним value проходят.
**Место:** `packages/config/src/settings-schema.ts` цикл options (~165–180)
**Сценарий отказа:** UI select с двумя одинаковыми value → неоднозначный выбор / тихая перезапись.
**Уверенность:** подозрение (не в требованиях FND-CFG-1; зависит от UI)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### matchModuleRoute (FND-API-1)

- Segment boundary: `/api/v1/staff` не матчит `/api/v1/staffx` — корректно (`prefix + '/'`).
- Longest prefix wins; disabled на самом специфичном → `kind:'disabled'` — по спеке.
- Ошибки только `{field,reason}` / `duplicate_prefix` без reflected pathname.
- Не-массив `modules` → `none` (мягче валидации path; не дефект безопасности).
- Тесты: плотное покрытие req 1–7; `skip`/`it.fails`/`only` в новом файле нет (статически).

### normalizeSettingsSchema (FND-CFG-1)

- `money` — только тип поля в дескрипторе; парсинга значений / `number`/`parseFloat`/`toFixed` нет. Денежный путь значений здесь не открыт.
- Prototype-safe: `hasOwn` + `isPlainObject`; не читает groups/fields с прототипа (по коду и тестам req 7).
- Surplus keys stripped; input не мутируется; select options с пустым value отклоняются.
- Экспорт только через `packages/config/src/index.ts`, не через `index.browser.ts` — server-only соблюдён.
- Тесты: 41 кейсов по отчёту тестера; вакуумных skip/fails в файле нет (статически).

### Money / bigint / RLS / SQL / XSS / secrets / locales

- Нет SQL, RLS, tenant isolation, XSS, cookie/header reflection в код-диффе.
- Секреты в ошибках не светятся.
- Labels в schema — display-строки по примеру `docs/109` §4 (не i18n-ключи); для этого слоя ожидаемо, не регрессия локалей.
- Agents chore (#205 note) и переносы pair2/pair3 done — вне runtime.

### Regression / vacuum

- Новые тесты не глотают ошибки через skip/fails.
- vitest в этом worktree не запускался (бинарник отсутствует); выводы по статике + реплике.

## Handoff

- Branch: `grok/audit-3d94eaa9` (report only; no pull request)
- Path: `agents/grok/done/audit-3d94eaa9.md`
- App code unchanged by this audit
- Follow-up: (1) reject empty/whitespace/`/` apiPrefix unless explicit root policy; (2) normalize or document pathname before match; (3) trim/reject padded settings keys; (4) optional unique option values

## Summary

- critical confirmed/suspicion: 0/0
- high confirmed/suspicion: 0/0
- medium confirmed/suspicion: 1/0
- low confirmed/suspicion: 1/2
