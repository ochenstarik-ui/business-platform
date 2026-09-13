# Post-merge audit — grok — a72dee05

- **Аналитик:** grok
- **Диапазон:** `dee0b26f6d9bf22f2c9c7c09645bddba9be1c61e..a72dee05c751a14d58cec310e040b9a8910174bb`
- **Короткий SHA:** `a72dee05`
- **Merge tip:** a72dee05 — Event bus dispatch pair-3 (#229) + feat(config) createSettingsEngine FND-CFG-6 (#228)
- **Объём diff:** `packages/config/src/settings-engine.ts` (новый), реэкспорт в `packages/config/src/index.ts`, тесты `packages/config/tests/settings-engine.test.ts`; agents chore (FND-CFG-6 → done, WORKER-1 → pair2, inbox FND-API-7); счётчик в `VALIDATION-REPORT.md`
- **Дата:** 2026-09-13 (UTC+7)
- **Инструменты:** ручной разбор `git diff FROM..TO`; semgrep OSS (`--config=auto`) по новым файлам config — без находок; `npx vitest run packages/config/tests/settings-engine.test.ts` — 28/28 passed

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались. Код приложения не менялся.

## Находки

### 1. Средняя — `store` / `load` / `changes` не привязаны к схеме движка, деньги могут уйти в БД в обход `accept`

**Суть:** `createSettingsEngine` нормализует схему один раз и валидирует money/integer как строки минорных единиц только в `accept` (через `applySettingsDefaults` + `validateSettingsValues`). Методы `store` и `load` — тонкие обёртки `serializeSettingsValues` / `parseSettingsValues`: принимают любой plain object со значениями `string | boolean | string[]`, без проверки ключей схемы и без `MONEY_REGEX` (`^\d+$`). Комментарий интерфейса позиционирует их как «строка для БД и обратно». Хост, который пишет `engine.store(payload)` без предварительного `accept`, сохранит невалидные money/integer и неизвестные ключи.
**Место:** `packages/config/src/settings-engine.ts:53-61` (`changes` / `store` / `load`); контраст с `accept` на `:40-51`.
**Сценарий отказа:** tenant payload `{ subscription_fee: "12.50" }` или `{ subscription_fee: "-1" }` / лишний ключ проходит `store` → JSON в БД; `load` возвращает те же строки. Позже график/биллинг читает «минорные единицы», получает нецелое или отрицательное money. Спека FND-CFG-6 явно просила тонкие обёртки — это дыра композиции нового host-facing API, не регрессия хелперов.
**Уверенность:** подозрение (спека так написана; реалистичный misuse хоста)
**Severity:** средняя

### 2. Низкая — `Object.freeze` мелкий: выданная `schema` остаётся мутабельной и сидит в замыкании методов

**Суть:** `normalizeSettingsSchema` возвращает свежий `{ groups: normalizedGroups }` без freeze (поля/группы — обычные объекты и массивы). Движок делает `Object.freeze({ schema, defaults, accept, ... })` — замораживается только верхний объект. Методы закрываются по ссылке `schema`, которая же отдана наружу как `engine.schema`. Мутация `engine.schema.groups[0].fields` (type/required/options) меняет последующие `defaults()` / `accept()`, хотя тест «нормализация один раз» проверяет только мутацию входного `rawSchema`. В пакете уже есть `freezeDeep`, в этом файле не использован (спека требовала `Object.freeze` движка).
**Место:** `packages/config/src/settings-engine.ts:33-36`; `packages/config/src/settings-schema.ts:208` (`return ok({ groups: normalizedGroups })`).
**Сценарий отказа:** in-process код (модуль/хост) после создания движка меняет `field.type` money→text или снимает `required` — валидация и дефолты начинают пропускать то, что схема на create запрещала. Tenant isolation этим не ломается, но инвариант «схема фиксируется при create» — да.
**Уверенность:** подтверждено (shallow freeze + незамороженный объект нормализатора)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В новом `settings-engine.ts` нет `Number` / `parseFloat` / `parseInt` / `toFixed`.
- `accept` гоняет integer/money через существующие хелперы: строки, `INTEGER_REGEX` `^-?\d+$`, `MONEY_REGEX` `^\d+$` (без минуса у money).
- Тесты держат значения выше `Number.MAX_SAFE_INTEGER` (`9007199254740993`, `100000000000`) как строки на accept/store/load.
- Дефолты money/integer — `'0'` (строка), не number.

### Изоляция / SQL / RLS / секреты / XSS

- В code diff нет SQL, RLS, HTML/XSS, ReDoS. Движок in-memory, server-only (`index.ts`, не `index.browser.ts`).
- Реальных секретов в diff нет; тесты с dummy token проверяют, что `ValidationError` не отражает значения. `changes` отдаёт только `{ key, change }`.
- Prototype: `accept` отклоняет чужие ключи через `applySettingsDefaults` (`unknown_key`, плюс явная ветка `__proto__` в хелпере). Тест «prototype pollution» слабый (Object.create inherited, не ключ `__proto__`) — покрытие неполное, дыры в новом файле не видно.

### Локали / TZ

- UI-строк в движке нет (лейблы только в фикстурах тестов). Зависимости от пояса/локали хоста в diff нет (`localeCompare` в новых файлах нет).

### Регрессии и вакуум

- В `settings-engine.test.ts` нет `skip` / `it.fails` / `xit` / `todo` / empty `catch`.
- 28 тестов зелёные локально.
- `#229` — только agents (перенос WORKER-1 на pair2, inbox FND-API-7); кода runtime нет.

### semgrep

- semgrep auto по `settings-engine.ts`, `index.ts`, `settings-engine.test.ts` — чисто.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-a72dee05` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-a72dee05.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) `store`/`load` (и при желании `changes`) прогонять через schema/`accept`, либо явно запретить host'у persist без `accept`; (2) `freezeDeep(schema)` до выдачи движка, чтобы «нормализация один раз» держалась и для выданной `schema` |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 1          |
| низкая     | 1            | 0          |

Код приложения не менялся. PR не открывался.
