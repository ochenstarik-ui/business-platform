# Post-merge audit — grok — 3353e2e2

- **Аналитик:** grok
- **Диапазон:** `868210e5882234fdd808729eb2d5e403e44f6033..3353e2e28e8d0ccafa032793b913bb3c20ad0d6b`
- **Короткий SHA:** `3353e2e2`
- **Merge tip:** 3353e2e — FND-CONTRACT-3 `buildPromoteTargetIndex` (#237) + chore dispatch UI-слоты/DELETE/индекс (#238)
- **Объём diff (код):** `packages/contracts/src/promote-index.ts` (новый), экспорт в `packages/contracts/src/index.ts` (в т.ч. снят BOM), `packages/contracts/tests/promote-index.test.ts`; остальное — agents inbox/done + VALIDATION-REPORT (вне code-scope аудита)
- **Дата:** 2026-09-13 (UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO`; semgrep OSS (`--config=auto`) по `promote-index.ts` / тестам — без находок; npm test в этом тике не перезапускался (статический разбор тестов)

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Средняя — коллизия short-name модулей: first-wins без ошибки

**Суть:** индекс `manifestsByShortName` кладёт только первый манифест с данным последним сегментом `id` (`if (!manifestsByShortName.has(shortName)) set(...)`). Полные `id` при этом дедуплицируются (`duplicate_module_id`), а совпадение **коротких** имён — нет. Regex и тесты допускают multi-segment `ru.krona.<…>.<block>` (пример в тесте: `ru.krona.sub.billing`). При одновременной установке `ru.krona.plugin.crm` и `ru.krona.crm` резолв `crm.*` всегда идёт в первого по порядку входа; второй молча игнорируется для маршрутизации.
**Место:** `packages/contracts/src/promote-index.ts:93-97` (pass 1); использование `packages/contracts/src/promote-index.ts:172-201`
**Сценарий отказа:**
1. В наборе сначала `ru.krona.plugin.crm` без `Deal`, затем `ru.krona.crm` с `Deal`. Promote `crm.Deal` → ложный `unknown_target_entity` (конфиг «сломан», хотя целевой блок есть).
2. Или первый имеет другую сущность/команду-хост: UI получает `targetModuleId` не того модуля → вызов команды не того блока.
**Уверенность:** подтверждено (код first-wins; теста на коллизию short-name нет; `duplicate_module_id` ловит только полный id)
**Severity:** средняя
**Рекомендация:** при повторном short-name возвращать явную ValidationError (например `duplicate_short_name`) либо резолвить только уникальные short-name и документировать инвариант `ru.krona.<block>` = уникальный последний сегмент; добавить тест на коллизию.

### 2. Низкая — нет регрессионного теста на short-name collision

**Суть:** suite покрывает multi-segment id → short name (`ru.krona.sub.billing`), но не два разных полных id с одним последним сегментом. Регресс first-wins / будущий строгий reject не будет пойман.
**Место:** `packages/contracts/tests/promote-index.test.ts` (Requirement 5); пробел относительно `promote-index.ts:95-97`
**Сценарий отказа:** изменение политики резолва (или случайный порядок манифестов в host) остаётся зелёным в CI.
**Уверенность:** подтверждено (покрытие по diff)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежных путей; `Number` / `parseFloat` / `toFixed` в `promote-index.ts` отсутствуют (соответствует FND-CONTRACT-3 §12).

### RLS / tenant / SQL / секреты

- Чистая функция над манифестами; SQL, RLS, секретов в diff нет. Ошибки без reflected input в `reason` (тест Requirement 11).

### XSS / ReDoS

- `label` / `command` пробрасываются как opaque строки (контракт `PromoteTarget` — подпись для UI). Исполнения/рендера здесь нет; поверхность XSS — у UI-потребителя. Регэкспы `MODULE_ID_RE` / `TARGET_*` простые, без катастрофического backtracking. semgrep — чисто.

### Локали / хост

- Сортировка через `<` / `>` без `localeCompare` (Requirement 9) — независимо от локали хоста; тесты на порядок есть.
- `label` по `BlockContract` — свободная UI-подпись, не ключ i18n; это контракт типа, не регрессия этого diff.

### Вакуумные тесты / регрессии

- В новом `promote-index.test.ts` нет `skip` / `it.fails` / `todo` / `xit`.
- Early `if (!isOk) return` после `expect(isOk).toBe(true)` — сужение типов, не вакуум.
- Покрыты: invalid_type, invalid_id, duplicate_module_id, invalid_target (shape + format), unavailable vs routes, unknown_target_entity, duplicate_promote_target, self-promote, freeze/immutability, null-prototype, first-error, export.
- BOM снят с `packages/contracts/src/index.ts` — гигиена, без смены API.

### Agents chore (#238)

- Только раздача заданий / перенос done; исполняемого кода приложения нет.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-3353e2e2` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-3353e2e2.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) явная ошибка или документированный инвариант уникальности short-name + тест коллизии `ru.krona.a.crm` vs `ru.krona.crm` |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 1            | 0          |
| низкая     | 1            | 0          |

Код приложения не менялся. PR не открывался.
