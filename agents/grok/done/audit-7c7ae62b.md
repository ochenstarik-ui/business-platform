# Post-merge audit — grok — 7c7ae62b

- **Аналитик:** grok
- **Диапазон:** `b3af6b354877e88263b8725bad9aa159140bf148..7c7ae62bf9d7d66dea0ff7e82ad16415e1ae05d6`
- **Короткий SHA:** `7c7ae62b`
- **Merge tip:** 7c7ae62b — цепочка до Merge PR #222 (agents chore); код-мерж — PR #219 `feat(config): serializeSettingsValues / parseSettingsValues (FND-CFG-4)` (`c804252` / `pair2/settings-storage`)
- **Объём diff:** `packages/config/src/settings-storage.ts` (+163), `packages/config/tests/settings-storage.test.ts` (+571), экспорт в `packages/config/src/index.ts`; плюс agents chore (pair2 done/inbox, pair3/pair2 dispatch, grok inbox cleanup, FND-CORE-1 → grok)
- **Дата:** 2026-09-13 (UTC+7)
- **Инструменты:** ручной разбор `git diff` по `packages/config/**`; semgrep OSS (`--config=auto`) по `settings-storage.ts` — 0 findings; `vitest`/`npm test` не запускались (нет установленного vitest/`node_modules` в worktree) — выводы по тестам статические

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Низкая — ветка `unsafe_key` в `serializeSettingsValues` без тестов

**Суть:** `serializeSettingsValues` отклоняет ключи `__proto__` / `constructor` / `prototype` с `reason: 'unsafe_key'` (строки 73–76), но в `settings-storage.test.ts` все кейсы `unsafe_key` сидят только под `parseSettingsValues` (Requirement 7). Serialize-ветка защитная (в ТЗ FND-CFG-4 явный denylist для serialize не требовался, его добавил кодер) — регрессия, удаляющая этот check, suite не поймает.
**Место:** `packages/config/src/settings-storage.ts:73-76`; `packages/config/tests/settings-storage.test.ts` (нет serialize/`unsafe_key`)
**Сценарий отказа:** объект с own enumerable `__proto__` (через `defineProperty` / необычный ввод) после удаления check уйдёт в канонический JSON с опасным ключом; парсер на чтении ещё спасёт, но симметрия serialize↔parse и «первая ошибка» на записи сломаются незаметно.
**Уверенность:** подтверждено (код есть, тестов на serialize-путь нет)
**Severity:** низкая

### 2. Низкая — результат `parse` на `{}`, ключи `toString`/`valueOf` не в denylist

**Суть:** ТЗ разрешает `Object.create(null)` **или** `Object.defineProperty`; реализация собирает `const result: Record<...> = {}` и вешает own enumerable свойства. Denylist только `__proto__`/`constructor`/`prototype`. Валидная карта `{ toString: "x" }` (или `valueOf`) проходит `parseSettingsValues`; затем `String(result)` / шаблоны, ожидающие метод, дают `TypeError`.
**Место:** `packages/config/src/settings-storage.ts:148-157`; denylist `:19-21`
**Сценарий отказа:** тенант/интеграция сохраняет настройку с ключом `toString`; consumer делает `String(values)` / неаккуратный `+ values` → падение вместо строки. Риск только при «свободных» ключах настроек без схемы; при жёстком schema allowlist (FND-CFG-2) — ниже.
**Уверенность:** подозрение (в рамках FND-CFG-4 формально допустимо; footgun на границе consumer)
**Severity:** низкая

### 3. Низкая — нет верхней границы размера карты / строк / массивов

**Суть:** после type-check сразу полный обход ключей, ручная сборка JSON и копирование массивов. Лимитов на число ключей, длину строк или `string[]` нет (в отличие от parse-лимитов ядра в других модулях).
**Место:** `packages/config/src/settings-storage.ts:69-89`, `:137-157`
**Сценарий отказа:** если `parseSettingsValues` когда-либо кормят непроверенным огромным blob из БД/импорта, процесс упрётся в CPU/память при формально «валидных» string/boolean/string[].
**Уверенность:** подозрение (для чистого storage-слоя по FND-CFG-4 лимит не требовался; риск на недоверенной границе)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- `SettingsValue = string | boolean | readonly string[]` — `number`/`bigint` отвергаются (`invalid_value`); в исходнике нет `parseFloat` / `parseInt` / `toFixed` / денежной арифметики на `number`.
- Минорные суммы как строки (`'100500'`, `'0'`, `'-500'`) сохраняются и крутятся roundtrip — покрыто Requirement 11.
- `compareKeys(...): number` — только компаратор сортировки ключей, не денежный путь.

### Изоляция / RLS / tenant / SQL / секреты / XSS

- Чистые serialize/parse без БД/SQL/HTTP/env; tenant-scoping остаётся на caller/DB — в этом diff не регрессирует.
- Секретов/credential в diff нет. Ошибки — `{ field, reason }` без отражения value (тест Requirement 12 на token в nested object / numeric secret).
- XSS/HTML — вне слоя (строки не экранируются и не должны); UI в diff нет.
- Prototype pollution: parse — reviver + повторный denylist + `Object.defineProperty`; serialize — own keys + denylist; semgrep — чисто.
- Экспорт только в server `index.ts`, не в `index.browser.ts` — соответствует «server-only / @krona/core».

### Локали / UI-строки

- Пользовательских строк и locale keys нет; reason-коды машинные.

### Регрессии и вакуум тестов

- Статический разбор `settings-storage.test.ts`: нет `skip` / `it.fails` / `todo` / `xit` / `describe.only`.
- Покрытие: типы входа, invalid_value (number/null/nested/bigint/symbol/mixed arrays), canonical `<`/`>` sort (не localeCompare), детерминизм, immutability, inherited keys, `Object.create(null)`, invalid JSON, unsafe keys на **parse**, safe construction, roundtrip, minor-unit strings, no-throw / no value leak — в целом мутационно-чувствительное.
- Единственный явный вакуум: serialize×`unsafe_key` (находка 1).
- Живой `npm test` в этом прогоне не гонялся.

### Agents chore в диапазоне

- Переносы inbox→done / dispatch pair-2/3 / cleanup grok inbox / reassign FND-CORE-1 — на runtime `packages/config` не влияют.

### semgrep

- `semgrep --config=auto` по `packages/config/src/settings-storage.ts` — 0 findings.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-7c7ae62b` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-7c7ae62b.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) тесты serialize на `__proto__`/`constructor`/`prototype` → `unsafe_key`; (2) рассмотреть `Object.create(null)` для результата parse или расширить denylist (`toString`/`valueOf`); (3) лимит размера на границе, где blob недоверенный |
| Prior | N/A для этого SHA |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 1            | 2          |

Код приложения не менялся. PR не открывался.
