# Post-merge audit — grok — b1ae4932

- **Аналитик:** grok
- **Диапазон:** `90eb645faadae5f5016bb0f7b69dc546fbefc1ff..b1ae49326a0667df012fdd0998c5e08a48c90989`
- **Короткий SHA:** `b1ae4932`
- **Merge tip:** b1ae493 — feat(api) buildModuleSnapshot FND-API-10 (#249) + chore dispatch FND-CTR-5 / FND-CFG-7 (#250) + fix pair lane FND-CTR-5 (#251)
- **Объём diff:** `apps/api/src/module-snapshot.ts`, `apps/api/tests/module-snapshot.test.ts`, agents pair*/inbox|done, VALIDATION-REPORT
- **Дата:** 2026-09-14 (UTC+7)
- **Инструменты:** ручной разбор `git diff` диапазона; semgrep OSS (`--config=auto`) по `module-snapshot.ts` — без находок; `npm test` в worktree не перезапускался (нет `@krona/core` в локальном resolve); статический разбор 78 тестов + отчёт гейта в `agents/pair3/done/FND-API-10-module-snapshot.md` (зелёный на merge)

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

Нет подтверждённых или подозрительных дефектов в code-diff диапазона.

## Проверенные области — чисто / закрыто

### Деньги / bigint

- Денежных путей в diff нет. Счётчики (`permissionCount`, `emittedEventCount`, `uiSlotCount`, `totalModules`, `enabledModules`, `danglingConsumedCount`) — обычные целые через `.length` и инкремент `+ 1` (FND-API-10 п.10). `Number` / `parseFloat` / `toFixed` над сырым вводом в `module-snapshot.ts` отсутствуют (в тестах только `Number.isInteger` для проверки типа счётчиков).

### Изоляция / SQL / RLS / секреты / XSS

- Чистая проекция уже собранных структур; сеть/БД/SQL не затрагиваются. RLS/tenant SQL в diff не появились.
- Снимок содержит только идентификаторы модулей, `apiPrefix`, флаги и **количества** — без имён прав, событий и UI-компонентов (требование безопасности FND-API-10). Покрыто тестом сериализации (`confidential.internal.finance.write` / event / component не попадают в `JSON.stringify`).
- Ошибки `ValidationError` с `{ field, reason }` без reflected-ввода; есть тест на секрет в невалидном `table`.
- `buildModuleSnapshot` пока не подключён к HTTP-роутам в этом диапазоне (только builder + тесты) — поверхность утечки через API этим мержем не расширена.
- XSS/ReDoS: серверный TS без рендера HTML; regex в новом коде нет.

### Локали / TZ / сортировка

- Сортировка `moduleId` через `compareAsc` на `<`/`>`, не `localeCompare`; ASCII-кейс (`Zebra` перед `alpha`) и воспроизводимость при разном порядке входа покрыты тестами. Зависимости от пояса/локали хоста нет.

### FND-API-10 buildModuleSnapshot

- Валидация четырёх полей (`table` / `registry` / `eventRoutes` / `uiExtensions`) и вложенных массивов; prototype-safe `hasOwn`.
- Записи только из `table.modules`; fallback `moduleId` ← `id` совместим с `MountedModule` из `buildModuleMountTable` (интеграционный тест с реальными билдерами).
- `uiSlotCount` — число **уникальных слотов** с вкладом модуля (Set по `moduleId` внутри слота), не число contributions.
- Немонтированные модули из registry/events/UI в снимок не попадают; disabled учитываются в `totalModules`, не в `enabledModules`.
- Пустые входы → нули; результат и записи заморожены; вход не мутируется; без `throw` (catch → `invalid_type`).
- Дубликаты `moduleId` в hand-crafted `table.modules` не режутся на уровне snapshot — «как есть» по п.2; штатный `buildModuleMountTable` уже отвергает `duplicate_module_id`. Риска регрессии на каноническом пути нет.

### Регрессии и вакуум

- В `module-snapshot.test.ts` нет `skip` / `it.fails` / `todo` / `xit` / пустых catch.
- Единственный `describe.skipIf` в `apps/api/tests` — `orders-isolation.test.ts` (env-gated), вне этого diff.
- Мягкая проверка `field ∈ {input, table}` для non-object корня не маскирует падающий assert по reason; контракт `invalid_type` сохраняется.
- Agents chore (FND-CTR-5 / FND-CFG-7 inbox, pair3 done) и bump счётчика markdown в VALIDATION-REPORT — вне code-risk поверхности.

### semgrep

- `--config=auto` по `apps/api/src/module-snapshot.ts` — чисто (0 findings, exit 0).

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-b1ae4932` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-b1ae4932.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | нет по этому SHA |
| Prior | нет открытых prior по этому SHA от grok |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 0            | 0          |

Код приложения не менялся. PR не открывался.
