# Post-merge audit — grok — 9647f32d

- **Аналитик:** grok
- **Диапазон:** `903fea31ad3a07fb723ff909fcbe58495ada5431..9647f32dc850778273fea6e273858786c04a1002`
- **Короткий SHA:** `9647f32d`
- **Merge tip:** 9647f32 — Merge PR #378 `chore(agents): замечание приёмки FND-API-31`; в диапазоне также влиты FND-CFG-10 (`theme.test.ts` nested media blocks), архив audit-903fea31, метаданные VALIDATION-REPORT
- **Объём diff (apps/ + packages/):** только `packages/config/tests/theme.test.ts` (+83/−части старого regex-разбора). Остальное — docs/agents (`agents/pair2/done/FND-CFG-10-*`, `agents/pair3/coder-inbox/FND-API-31-REVIEW-FINDING.md`, `agents/grok/done/audit-903fea31.md`, `VALIDATION-REPORT.md`)
- **Дата:** 2026-09-15 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO`; сверка с `packages/config/src/theme/tokens.ts` (`generateThemeCss` / `renderCssBlock`); локальный `node` smoke хелпера `extractDeclarationBlocks` на malformed media CSS и edge `{` в значении; coder done `agents/pair2/done/FND-CFG-10-media-block-check.md` (спека задачи, не чужой audit). `vitest`/`node_modules` в worktree нет — прогон тестов не выполнялся; опора на статический разбор + гейт мержа

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались. Prior grok audits — только как образец формата.

## Находки

Подтверждённых дефектов в code-diff нет.

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В диапазоне нет денежной арифметики, qty, `parseFloat` / `Number(...)` / `toFixed` на money-путях. Изменение только в CSS-theme тестах.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- SQL, RLS, auth, tenant_id, секреты в code-diff отсутствуют.
- Регекс `/^\s+(--krona-[a-z0-9-]+):/gm` — узкий класс символов, ReDoS-риск пренебрежимый.
- HTML/XSS-поверхностей нет (разбор строк CSS в тесте, не в рантайме UI).

### Локали / хост

- UI-строк / `localeCompare` / зависимости от TZ хоста diff не добавляет. Сравнение ключей через `<` и `compareTokenKeys` (code units) — детерминировано, не через locale.

### Регрессии и вакуум (FND-CFG-10)

- **До:** `/([^{]+)\{([^}]+)\}/g` обрывался на первой `}` внутри `@media`, поэтому вложенные блоки media не попадали в сортировку; порог `totalBlocksChecked >= 4` закрывался четырьмя top-level блоками — зелёный вакуум (ровно задача FND-CFG-10 / prior audit 9931d573).
- **После:** стек по `{`/`}` извлекает declaration-блоки с `--krona-*`, включая два вложенных в `@media (prefers-color-scheme: dark)`.
- Селекторы жёстко сверены с `generateThemeCss()` в `tokens.ts`: `:root`, soft-light, light, dark + nested `:root:not([data-theme="light"]):not([data-theme="soft-light"])` и `[data-theme="system"]` — ровно 6.
- Порог `blocks.length === 6` и `totalBlocksChecked === 6` (каждый блок с `varLines.length > 1`) — молчаливое проседание числа блоков или «пустой» блок ломает гейт.
- Негатив: malformed media CSS с `--krona-warning` перед `--krona-ai` (нарушенный порядок) → `expect(...).toThrow()`; локальный smoke подтвердил `warning < ai === false` и что парсер достаёт вложенный селектор.
- В изменённом тест-файле нет `skip` / `it.fails` / `todo` / `xit` / `describe.skip` / `.only` (статика).
- Прод-код `tokens.ts` в диапазоне **не** менялся — порядок в media по-прежнему через `compareTokenKeys`; правка только теста.

### Замечания без severity (не дефекты сдачи)

1. Парсер не экранирует `{`/`}` внутри значений CSS: при `--krona-a: {` ошибочно открывает блок. Для текущего `generateThemeCss` (hex/простые значения без braces) не проявляется; риск только если генератор начнёт класть braces в значения без обновления теста.
2. Соседний тест `themeCss matches generateThemeCss()…` по-прежнему берёт только `:root \{([^}]+)\}` — корневой блок; покрытие media закрыто новым тестом, не регрессия этого мержа.
3. Docs: `FND-API-31-REVIEW-FINDING.md` в inbox pair3 — замечание приёмки, без code-diff API в этом диапазоне; вне объёма проверки рантайма.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-9647f32d` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-9647f32d.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | Нет обязательных. Опционально позже: усилить парсер против braces в values, если генератор расширится. |
| Prior | вакуум FND-CFG-9 (audit 9931d573) — **закрыт** FND-CFG-10 в этом диапазоне |

## Итог

FND-CFG-10 закрывает заявленный вакуум проверки сортировки CSS-переменных внутри `@media`: вложенные блоки реально разбираются, порог точный (6), негатив на перестановку ключей есть. Подтверждённых security/correctness находок по code-diff нет. Severity counts: высокая 0 / средняя 0 / низкая 0.
