# Post-merge audit — grok — cafe2239

- **Аналитик:** grok
- **Диапазон:** `3353e2e28e8d0ccafa032793b913bb3c20ad0d6b..cafe2239367de4a26dffe553d29a8fd401f13894`
- **Короткий SHA:** `cafe2239`
- **Merge tip:** cafe2239 — Merge #239 `buildDeleteQuery` (FND-DB-3); в диапазоне также #240 `buildUiExtensionIndex` (FND-API-9), #241 `buildEntityIndex` (FND-CONTRACT-4), #242 revive pairs
- **Объём code diff:** `packages/db/src/delete-query.ts` (+tests), `packages/contracts/src/entity-index.ts` (+tests/export), `apps/api/src/ui-extensions.ts` (+tests); agents chore / VALIDATION-REPORT
- **Дата:** 2026-09-14 (UTC+7 / Asia/Novosibirsk)
- **Инструменты:** ручной разбор `git diff` диапазона; статический разбор тестов; semgrep OSS (--config=auto) по трём новым src — без находок; npm test в этом тике не гонялся

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Низкая — `qualified` в entity-index не глобально уникален при совпадении последнего DNS-сегмента

**Суть:** `buildEntityIndex` строит `qualified` как `<последний сегмент moduleId>.<Entity>`. `MODULE_ID_RE` допускает глубину >3 (`ru.krona…`), поэтому `ru.krona.crm` и `ru.krona.partner.crm` с сущностью `Deal` оба дают `crm.Deal`. Спека явно разрешает одинаковые имена сущностей в разных модулях и сортирует с фолбэком по `moduleId`, но **не** запрещает коллизию самого `qualified`. Потребитель, индексирующий только по `qualified` (в т.ч. паттерн `Map(entities.map(e => [e.qualified, e]))` уже есть в тестах этого же diff), молча потеряет одну запись.
**Место:** `packages/contracts/src/entity-index.ts:118-131` (shortName / qualified); контракт интерфейса `EntityOwner.qualified` ~строки 8–12; тест-паттерн Map-по-qualified: `packages/contracts/tests/entity-index.test.ts:304`
**Сценарий отказа:** в индекс попадают два манифеста с общим последним сегментом id и одной entity-именем → в массиве две записи с одним `qualified`, разный `moduleId`; lookup/`Map` по `qualified` оставляет только последнюю; права/маршрутизация/UI по ключу `crm.Deal` смотрят не на тот модуль.
**Уверенность:** подтверждено (логика shortName + regex глубины; коллизия воспроизводится на бумаге; глобальной дедупликации/ошибки нет)
**Severity:** низкая

## Проверенные области — чисто

### Деньги / bigint

- В code diff нет денежных путей, `number`/`parseFloat`/`toFixed` на суммах, графиков денег. N/A → чисто.

### SQL / RLS / tenant / секреты (`buildDeleteQuery`)

- `whereEquals` обязателен и непустой → `empty_where` (защита от `DELETE` без WHERE); покрыто тестами.
- Колонки WHERE/RETURNING только из `allowedColumns`; идентификаторы через `quoteQualifiedIdentifier` / `quoteIdentifier`; значения только `$n` через `buildWhereEquals` — SQL-инъекция через значения невозможна в рамках билдера.
- Паттерн совпадает с `buildInsertQuery` / `buildUpdateQuery` (тот же allowlist + quoting).
- Билдер **не** навязывает `tenant_id` в WHERE (как и update) — изоляция арендатора остаётся на вызывающем + RLS в БД; в diff нет ослабления RLS/политик.
- Секретов в diff нет; ошибки ValidationError не отражают сырой ввод.

### XSS / reflection (`buildUiExtensionIndex`)

- Ошибки валидации не отражают сырой `slot`/`component`/`moduleId` (есть явные тесты).
- `component` по спеке: непустая строка без `\s` — без HTML/path allowlist; риск XSS только если ниже по стеку строка вставится в HTML/динамический import без своей проверки. В рамках этого билдера — чисто относительно заявленной спеки.

### Локали / хост

- Сортировки в `entity-index` и `ui-extensions` через `<`/`>`, не `localeCompare` — независимость от локали хоста соблюдена; тесты это фиксируют.
- UI-строк / i18n-ключей в diff нет.

### Вакуумные тесты / регрессии

- В `delete-query.test.ts`, `entity-index.test.ts`, `ui-extensions.test.ts` нет `skip` / `it.fails` / `xit` / `todo` / пустых `catch`.
- Покрытие по спекам выглядит плотным (empty_where, allowlist, quoting/escaping, prototype/`Object.create(null)`, детерминированный порядок, duplicate_* причины).
- Agents chore (переносы inbox→done, revive pair-1/5) на рантайм не влияет.

### semgrep

- `--config=auto` по `packages/db/src/delete-query.ts`, `packages/contracts/src/entity-index.ts`, `apps/api/src/ui-extensions.ts` — без находок.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-cafe2239` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-cafe2239.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) либо отклонять коллизии `qualified` между модулями (`duplicate_qualified`), либо документировать, что ключ поиска = `(qualified, moduleId)` / полный `moduleId`; (2) добавить регрессионный тест на пару `ru.krona.crm` + `ru.krona.x.crm` |
| Приоритет триажа | низкая находка #1 — одиночная, калибровка на усмотрение владельца |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 1            | 0          |

Код приложения не менялся. PR не открывался.
