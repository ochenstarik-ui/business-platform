# Post-merge audit — grok — 4eebe5c3

- **Аналитик:** grok
- **Диапазон:** `a72dee05c751a14d58cec310e040b9a8910174bb..4eebe5c339c055eb8785c4118a80ce48ba7b8eea`
- **Короткий SHA:** `4eebe5c3`
- **Merge tip:** 4eebe5c3 — feat(worker) parseDuration WORKER-1 (#231) + feat(api) buildModuleEventRoutes FND-API-7 (#230)
- **Объём diff:** `apps/worker/src/parse-duration.ts` (+ export в `index.ts`), `apps/worker/tests/parse-duration.test.ts`; `apps/api/src/module-events.ts`, `apps/api/tests/module-events.test.ts`; agents chore (WORKER-1 / FND-API-7 → done)
- **Дата:** 2026-09-13 (UTC+7)
- **Инструменты:** ручной разбор `git diff FROM..TO`; semgrep OSS (`--config=auto`) по `parse-duration.ts` и `module-events.ts` — 0 findings; `npx vitest run` на оба тест-файла — 159/159 passed (через symlink `node_modules` с `/workspace/business-platform`)

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались. Код приложения не менялся.

## Находки

### 1. Низкая — lookup единиц в `Object.freeze({…})` пропускает унаследованные ключи `__proto__` / `constructor`

**Суть:** `UNIT_MULTIPLIERS[unitLower]` на обычном объекте: для единиц `__proto__` и `constructor` проверка `multiplier === undefined` ложна (наследуются с `Object.prototype`), затем `count * multiplier` бросает `TypeError`, внешний `catch` мапит это в `invalid_duration`. Спека / req.4 для неизвестной единицы требуют `invalid_unit`. Обход в `ok(...)` невозможен — fail-closed, но код причины врёт и маскирует исключение пустым catch.
**Место:** `apps/worker/src/parse-duration.ts:73-76` (lookup), `:87` (умножение), `:94-96` (catch).
**Сценарий отказа:** конфиг/джоба с длительностью `5__proto__` или `1constructor` получает `reason: 'invalid_duration'` вместо `'invalid_unit'`. Мониторинг/алерты по коду причины врут; для остальных мусорных единиц (`5foo`) путь корректный.
**Уверенность:** подтверждено (ручная проверка lookup + ветка catch)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В `module-events.ts` нет `Number` / `parseFloat` / `toFixed` (денег нет по спеке FND-API-7 §12).
- `parseDuration` намеренно возвращает `number` мс (WORKER-1 §7: «НЕ деньги»); промежуточный счёт на `bigint`, overflow `> Number.MAX_SAFE_INTEGER` → `overflow`.
- Множители единиц — `bigint` литералы; финальный `Number(totalMs)` только после проверки safe integer.

### Изоляция / RLS / SQL / секреты / XSS / namespace

- SQL/RLS/HTML/XSS в code diff нет. Обе функции — чистые in-memory валидаторы.
- **ИНВАРИАНТ FND-API-7:** публикация чужого namespace → `event_out_of_namespace` (первый сегмент события = shortName `moduleId`). Слушать чужие — можно. Два издателя одного события → `duplicate_emitter`. Паттерн совпадает с `buildModulePermissionRegistry`.
- Prototype-safe: `hasOwn` через `Object.prototype.hasOwnProperty.call`; хранение в `Map`/`Set`. Тесты на `Object.create(null)` и подмену `hasOwnProperty`.
- Секреты в ошибках не отражаются (тесты с dummy token/event). Реальных секретов в diff нет.
- semgrep auto — чисто.

### Локали / TZ

- Сортировка `routes` / `consumedBy` / `danglingConsumed` через `<`/`>` (`compareAsc`), без `localeCompare` — по спеке §9.
- UI-строк / зависимости от TZ хоста в diff нет.

### Регрессии и вакуум

- В обоих тест-файлах нет `skip` / `it.fails` / `xit` / `todo` / `.only`.
- 159 тестов зелёные локально (28 parse-duration + 131 module-events).
- Пустые `catch` в обоих src — контракт «никогда не throw» (Result); не вакуум тестов. Для `__proto__`-единиц catch маскирует TypeError (см. находку 1).
- `startWorker` / host (`server.ts`, `module-host.ts`) не трогались — только surface export `parseDuration`.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-4eebe5c3` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-4eebe5c3.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) заменить `UNIT_MULTIPLIERS` на `Map` или `Object.create(null)` + `Object.hasOwn`, чтобы неизвестная единица всегда давала `invalid_unit` без TypeError/catch |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 1            | 0          |

Код приложения не менялся. PR не открывался.
