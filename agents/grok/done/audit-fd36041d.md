# Post-merge audit — grok — fd36041d

- **Аналитик:** grok
- **Диапазон:** `cacf7dcb925c15dff4a41e99e5832b9a1fffd5f4..fd36041def122ef07607e00010a14f4ba929828e`
- **Короткий SHA:** `fd36041d`
- **Merge tip:** fd36041 — Merge PR #258 feat(contracts): строгая проверка манифеста (FND-CTR-6) from `pair/manifest-strict`
- **Объём diff (код):** `packages/contracts/src/validate-manifest.ts` (+~62/−14), `packages/contracts/tests/validate-manifest.test.ts` (+353). Agents: перенос `FND-CTR-6-manifest-strict.md` в `pair/done`.
- **Дата:** 2026-09-14 (UTC+7)
- **Инструменты:** ручной разбор `git diff` диапазона; semgrep OSS (`--config=auto`) по `validate-manifest.ts` — без находок; vitest в worktree не гонялся (зависимости не ставились) — статический разбор тестов + локальная симуляция хелперов

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Низкая — ведущие/замыкающие пробелы в скалярах и полях uiExtensions/promoteTargets принимаются

**Суть:** строковые массивы отвергают pad (`isNonEmptyString(item) || item.trim() !== item` → фактически оба условия), а новые/смежные скаляры и вложенные строки — нет: достаточно `isNonEmptyString` (`trim().length > 0`). Итог: `"  header  "`, `"  1.0.0  "`, `"  /api/v1  "`, label/command с пробелами по краям **проходят** валидацию.
**Место:** `packages/contracts/src/validate-manifest.ts` — `readUiExtensions` ~152–154; проверка `version`/`apiPrefix` ~181–190; `readPromoteTargets` label/command ~113; контраст с `readRequiredStringArray`/`readOptionalStringArray` ~64–65, ~83–84
**Сценарий отказа:**
1. Манифест с `uiExtensions: [{ slot: '  header  ', component: 'Comp' }]` → `ok` — UI-слот с другим каноническим именем, чем ожидалось у хоста.
2. `apiPrefix: '  /api/v1'` vs канонический `'/api/v1'` → оба «валидны», но `diffBlockManifests` увидит смену префикса / ломающее удаление по строковому сравнению.
3. `version: '  1.0.0  '` проходит при заявленной «непустой строке», хотя массивы в том же коммите уже отвергают pad.
**Уверенность:** подтверждено (чтение кода + симуляция `isNonEmptyString` / array-правила; тесты покрывают только whitespace-*only*, не pad)
**Severity:** низкая (контрактный слой; эксплуатация — мусорные/коллизионные идентификаторы и шум в diff, не RCE)

### 2. Низкая — reason для плохого promoteTargets.target не по спеке FND-CTR-6

**Суть:** задача п.2 требует `{field:'promoteTargets', reason:'invalid_promote_target'}` при провале `PROMOTE_TARGET_RE`. Код по-прежнему отдаёт `invalid_type` (в этом диффе только перенос строк). Новый тест принимает оба reason через OR — гейт зелёный при несоответствии тексту задачи.
**Место:** `packages/contracts/src/validate-manifest.ts` ~116–119; `packages/contracts/tests/validate-manifest.test.ts` ~414 (`['invalid_promote_target', 'invalid_type']`)
**Сценарий отказа:** вызывающий/мониторинг, завязанный на канонический `invalid_promote_target`, не увидит ожидаемый reason; отладка и triage по reason-кодам расходятся со спекой.
**Уверенность:** подтверждено (код + текст `agents/pair/done/FND-CTR-6-manifest-strict.md` п.2 + ослабленный assert)
**Severity:** низкая (контракт reason-кодов, не дыра в приёме/отказе входа)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- Денежных путей в diff нет. `number` / `parseFloat` / `toFixed` по суммам отсутствуют.

### Изоляция / SQL / RLS / секреты / XSS

- Чистый contracts-пакет: SQL/RLS/tenant не затрагиваются.
- Ошибки по-прежнему `{field, reason}` без отражения сырого входа; новый тест «evilPayload / alert» фиксирует отсутствие отражения для uiExtensions/version/apiPrefix/routes/dependencies.
- Секретов в code-diff нет.

### Локали / TZ

- Зависимости от пояса/локали хоста нет (`localeCompare` / `Date` / `toLocale*` в diff отсутствуют).

### FND-CTR-6 — закрытие prior

- **Закрыто prior grok `audit-ed4bc2fe` находка 1 (apiPrefix type-check):** при наличии `apiPrefix` непустая строка обязательна (п. 5а) — число/`null`/объект → `invalid_type`. Аналогично `version`.
- Добавлены: `uiExtensions`, `routes` в optional string arrays, ужесточение элементов строковых массивов (empty/whitespace/pad), subset `configurableEntities` ⊆ `entities`, `undefined` на optional трактуется как отсутствие.
- Отклонение reason `unknown_configurable_entity` vs текст задачи `unknown_entity` — осознанная совместимость со старыми тестами (отмечено в отчёте кодера); отдельной находкой не поднимаю. Тесты FND-CTR-6 принимают оба.

### Регрессии и вакуум

- В новом блоке тестов нет `skip` / `it.fails` / `todo` / `xit` / пустых catch (статический разбор).
- **Ослабленные assert’ы (гигиена, не дефект приёма):** promoteTargets и configurableEntities — OR по reason; цикл whitespace по string-array полям проверяет лишь «reason — непустая строка», не конкретный код. Не вакуум (отказ всё же требуется), но калибровка reason слабее спеки — см. находку 2.
- Pad-пробелы у uiExtensions/version/apiPrefix **не покрыты** тестами — согласуется с находкой 1.
- Agents chore (перенос задачи в done) — вне code-risk поверхности.

### semgrep

- `--config=auto` по `packages/contracts/src/validate-manifest.ts` — чисто.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-fd36041d` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-fd36041d.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) для `version`/`apiPrefix`/`uiExtensions.slot|component`/`promoteTargets.label|command` — то же правило pad, что у string arrays (`trim() === raw`); (2) выровнять reason провала `PROMOTE_TARGET_RE` на `invalid_promote_target` и ужесточить тест |
| Prior | prior `audit-ed4bc2fe` §apiPrefix **закрыт** этим merge; новых критических/высоких нет |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 2            | 0          |

**Вердикт панели:** merge FND-CTR-6 существенно ужесточает validate (включая 5а apiPrefix). Блокеров на раздачу следующих задач нет; две низкие — калибровка pad/reason, можно в бэклог контрактов.
