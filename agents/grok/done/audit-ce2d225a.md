# Post-merge audit — grok — ce2d225a

- **Аналитик:** grok
- **Диапазон:** `c68b50e07fb148383c09cb3067d3b84e8cbc3704..ce2d225a80d70be7c7ca3cfb9baaa14d5f721eae`
- **Короткий SHA:** `ce2d225a`
- **Merge tip:** ce2d225 — Merge PR #356 `chore(agents): раздать FND-API-27 и FND-API-28`; в диапазоне также влиты FND-API-26 (строгий порядок истории) и FND-CORE-16 (формулы после ведущих пробелов), плюс диспетч round19/20
- **Объём diff (apps/ + packages/):** `apps/api/src/history.ts`, `apps/api/src/paging-unwrap.ts`, `apps/api/tests/history.test.ts`, `apps/api/tests/paging-unwrap.test.ts`; `packages/core/src/data-export.ts`, `packages/core/tests/data-export.test.ts`
- **Дата:** 2026-09-15 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` по двум код-фичам; статический grep по оставшимся импортам удалённых экспортов; локальная проверка логики `needsFormulaNeutralization` на Unicode-пробелы вне явного набора. Чужие audit-отчёты (`agy-analitiks` / `codex`) до выводов не читались. Prior grok audits — только как образец формата.

## Находки

### 1. Низкая — остаточный обход нейтрализации через «неявные» Unicode-пробелы

**Суть:** FND-CORE-16 корректно сканирует мимо явного `LEADING_WHITESPACE` (`SP` / `TAB` / `LF` / `CR` / `NBSP`) и ловит `= + - @` / apostrophe после них. Контракт сознательно **не** использует Unicode `\s`. Из-за этого значения вроде `\f=1`, `\v=1`, `\u2000=1`, `\u2003=1`, `\u2028=1`, `\uFEFF=1` по-прежнему **не** префиксируются: первый символ не в `FORMULA_START` и не в skip-наборе → ранний `return false`. Если конкретный spreadsheet/импортёр нормализует или игнорирует такие префиксы, формула снова станет активной. Это не регресс относительно pre-FND-CORE-16 (там не ловился даже обычный пробел), но дыра после «закрытия» soft-находки FND-CORE-15 остаётся по краям.
**Место:** `packages/core/src/data-export.ts` ~42 (`LEADING_WHITESPACE`), ~85–110 (`needsFormulaNeutralization`); тесты `packages/core/tests/data-export.test.ts` покрывают SP/LF/NBSP/TAB/CR, не FF/VT/en-quad/BOM/line-separator.
**Сценарий отказа:** экспорт ячейки с формулой после `\u2000` / `\f` / BOM → CSV без `'`; Excel/LibreOffice после trim/нормализации выполняет формулу.
**Уверенность:** подозрение (код подтверждает non-match; поведение конкретного spreadsheet не прогонялось)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, qty, `parseFloat` / `toFixed` / `Number(...)` на money-путях. `stringifyExportValue` для `number`/`bigint` не менялся в этом диапазоне. `Number(raw)` в `positiveLimit` (`history.ts`) — вне hunks diff, лимит пагинации, не money.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- **FND-API-26 history:** меняется только comparator сортировки field-истории после `buildFieldHistory`; SQL/`ORDER BY`/tenant scope в diff не трогались. Секретов/credentials нет.
- **paging-unwrap:** удалены неиспользуемые `unwrapDecodedCursor` и алиас `decodePagingCursor`. Живые импорты (`companies` / `contacts` / `dashboard` / `orders` / `history`) берут только `decodeCursor` / `unwrapPage` / `unwrapCursor` — битых ссылок в `apps/` + `packages/` нет. Поведение unwrap при ошибке (ValidationError as-is / generic `paging_failed` без утечки details) сохранено в оставшихся экспортах.
- HTML/XSS-поверхностей в diff нет (JSON API + tabular export escaping без изменений в hunks формулы кроме prefix-логики).

### Локали / хост

- **FND-API-26:** `localeCompare` заменён на сравнение UTF-16 code units (`<` / `>`), порядок не зависит от ICU/локали/TZ хоста. Тесты явно фиксируют `'Z' < 'a' < 'а' < 'е' < 'ж' < 'ё'` и prefixed-варианты; приоритет `occurredAt` desc → `eventId` desc → `field` asc сохранён. При равных ключах comparator возвращает `0` (stable sort в современных engine) — отдельный тест на дубликаты field.
- UI-строк / пар локалей ru/en в code diff нет.

### Регрессии и вакуум

- Soft-ожидания «dangerous after leading whitespace» (FND-CORE-15 gap) заменены жёсткими asserts FND-CORE-16 + отдельные кейсы roundtrip/strip/whitespace-only — вакуум по старому soft-gap снят.
- Удалены тесты только на снятые экспорты `unwrapDecodedCursor` — согласовано с удалением API; оставшийся `paging-unwrap.test.ts` покрывает `unwrapCursor` / `decodeCursor` / `unwrapPage`.
- В изменённых тест-файлах нет `skip` / `it.fails` / `todo` / `xit` / `describe.skip` / `.only` (статический разбор diff).
- Локальный прогон vitest в этом тике не выполнялся; опора на diff + статический разбор + наличие тестов в мерже.

### Docs / inbox в диапазоне (вторично)

- `agents/grok/done/FND-CORE-16-formula-after-space.md`, перенос `FND-API-26` в done, inbox `FND-API-27` / `FND-API-28` — задания/отчёты исполнителей, не предмет этого code-audit.

## Передача ревьюеру (handoff)

1. Находка 1 — опционально расширить `LEADING_WHITESPACE` или явно задокументировать «только эти 5 code points»; иначе оставить как accepted residual.
2. FND-API-26 и удаление dead paging helpers — замечаний нет, можно считать закрытыми с точки зрения этого SHA.
3. Новые задания из #356 (FND-API-27/28) к коду этого диапазона не относятся — триаж после сбора панели.
