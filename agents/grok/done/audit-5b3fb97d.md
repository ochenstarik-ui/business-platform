# Post-merge audit — grok — 5b3fb97d

- **Аналитик:** grok
- **Диапазон:** `214cf5d1d372d941d2d28cfb06dd136fe6da0ec6..5b3fb97da24ff2a027cdc615801208674caf8539`
- **Короткий SHA:** `5b3fb97d`
- **Merge tip:** 5b3fb97d — feat(contracts): validateBlockManifest (FND-CONTRACT-2) + resolveModuleLoadOrder (FND-CONTRACT-1) (#207/#208)
- **Объём diff (код):** `packages/contracts/src/load-order.ts`, `validate-manifest.ts`, `index.ts`, `index.browser.ts`, `package.json` exports.browser; тесты `load-order.test.ts`, `validate-manifest.test.ts`. Docs/agents chore в диапазоне не в runtime-поверхности.
- **Дата:** 2026-09-12 (UTC+7)
- **Инструменты:** ручной разбор diff; node-пробы edge-cases через локальный mock `@krona/core` + tsx на tip `5b3fb97d`. Vitest в worktree не гонялся (`node_modules` отсутствует).

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Средняя — `validateBlockManifest` объявляет полный `BlockManifest`, но не проверяет часть полей типа

**Суть:** при `ok` возвращается `input as BlockManifest` без проверки `version`, `settingsSchema`, `uiExtensions`, `apiPrefix`, `routes` (и любых лишних ключей). Мусорные типы на этих полях проходят валидацию.
**Место:** `packages/contracts/src/validate-manifest.ts` финальный `return ok(input as BlockManifest)` (~180); контраст с интерфейсом `BlockContract.ts` (~91–112). Подтверждено пробами: `settingsSchema: 123`, `uiExtensions: 'nope'`, `version: 42`, `evilExtra: true` → `ok`.
**Сценарий отказа:** манифест из JSON/registry с битой `settingsSchema` / `uiExtensions` проходит `validateBlockManifest`; UI Configuration Engine или загрузчик расширений падает позже или ведёт себя непредсказуемо, хотя Result уже «зелёный».
**Уверенность:** подтверждено
**Severity:** средняя

### 2. Средняя — элементы string-массивов: пустые и пробельные строки принимаются

**Суть:** `readRequiredStringArray` / `readOptionalStringArray` проверяют только `typeof === 'string'`, не non-empty/trim. `dependencies: ['']`, `['   ']`, `['  ru.krona.core  ']`, `permissions: ['']`, `entities: ['']` — все `ok`.
**Место:** `packages/contracts/src/validate-manifest.ts` `readRequiredStringArray` / `readOptionalStringArray` (~48–84). Пробы на tip.
**Сценарий отказа:** (a) hard-dep с пробелами/`''` → validate ok, `resolveModuleLoadOrder` → `missing_dependency` (рассинхрон контрактов); (b) пустой `permissions`/`entities` элемент уходит в authz/метаданные как легальный id; (c) `entities: ['']` + `configurableEntities: ['']` проходит subset-проверку.
**Уверенность:** подтверждено
**Severity:** средняя

### 3. Низкая — id зависимостей не валидируются как reverse-DNS `ru.krona.*`

**Суть:** `MODULE_ID_RE` применяется только к `manifest.id`. Элементы `dependencies` / `optionalDependencies` — любые строки (в т.ч. `not-a-module-id`).
**Место:** `packages/contracts/src/validate-manifest.ts` проверка id (~145–148) vs массивы зависимостей без regex; комментарий в `BlockContract.ts` про id модулей.
**Сценарий отказа:** опечатка/чужой namespace в зависимостях проходит validate; ошибка всплывает только на load-order или в рантайме загрузчика модулей.
**Уверенность:** подтверждено (проба `dependencies: ['not-a-module-id']` → ok)
**Severity:** низкая

### 4. Подозрение низкое — `promoteTargets.label` / `command` без ограничений на HTML/длину

**Суть:** label предназначен для UI (`BlockContract.ts` ~81–82). Валидатор принимает произвольную non-empty string, включая HTML/`<img onerror=...>`. Сам пакет UI не рендерит.
**Место:** `packages/contracts/src/validate-manifest.ts` `readPromoteTargets` (~86–122); проба с HTML-label → ok.
**Сценарий отказа:** вредоносный манифест с HTML в label → XSS, если потребитель вставит label как HTML без escape.
**Уверенность:** подозрение (нет call-site рендера в этом diff)
**Severity:** низкая

### 5. Низкая (гигиена) — цикл через optional помечается полем `dependencies`

**Суть:** self-edge и циклы из `optionalDependencies` возвращают `ValidationError.field === 'dependencies'`, а не `optionalDependencies`.
**Место:** `packages/contracts/src/load-order.ts` ветки optional (~70–77) и финальный cycle (~108–110).
**Сценарий отказа:** диагностика/телеметрия путает hard vs optional при разборе ошибки.
**Уверенность:** подтверждено
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Topo-sort / load-order

- Kahn + stable tie-break по исходному индексу: пустой ввод, цепочки, optional только если модуль в сете, missing hard dep, hard/optional циклы, duplicate id, детерминизм независимых модулей — логика согласована с тестами; пробы diamond/dup-edges/input-order ок.
- Самозависимость hard/optional коротко замыкается в `dependency_cycle`.

### Browser entry / `@krona/core`

- `index.browser.ts` намеренно без `load-order` / `validate-manifest` — снимает `node:crypto` из Vite admin. `exports["."].browser` корректен для принятой доработки.

### Prototype / reflection

- `hasOwn` на полях манифеста; унаследованные id/name считаются отсутствующими (тест есть).
- Ошибки отдают только `field`+`reason`, без отражения сырого ввода (тест есть).

### Money / bigint / RLS / SQL / secrets / locales

- В code-diff нет денежных путей, SQL, RLS, секретов, i18n-ключей. Чисто для этого merge.

### XSS (кроме label выше)

- Нет DOM/шаблонов в diff. ReDoS на `MODULE_ID_RE` / `PROMOTE_TARGET_RE` не выглядит катастрофическим (якоря, простые классы).

### Regression / vacuum tests

- В новых тестах нет `skip` / `it.fails` / `xit` / пустых `catch`.
- Покрытие плотное по заявленным reasons; пробел: нет негативных кейсов на пустые/пробельные элементы массивов и на невалидные `settingsSchema`/`uiExtensions` (находки 1–2). Это gap покрытия, не «проглоченный» дефект через skip.

## Handoff

- Branch: `grok/audit-5b3fb97d` (только отчёт; PR не открывался)
- Path: `agents/grok/done/audit-5b3fb97d.md`
- App code этим аудитом не менялся
- Follow-up: (1) либо сузить контракт («валидируем обязательный скелет»), либо довалидировать/отбрасывать `settingsSchema`/`uiExtensions`/…; (2) non-empty (+ ideally trim или reject padded) для элементов string-массивов; (3) `MODULE_ID_RE` на dependency ids; (4) escape-контракт для promote label на UI-стороне; (5) field=`optionalDependencies` для optional-циклов

## Summary

- critical confirmed/suspicion: 0/0
- high confirmed/suspicion: 0/0
- medium confirmed/suspicion: 2/0
- low confirmed/suspicion: 2/1
