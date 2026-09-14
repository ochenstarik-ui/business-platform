# Отчёт: FND-CORE-17 — расширенный набор пропускаемых пробелов перед формулой

- **Задание:** `../inbox/FND-CORE-17-whitespace-set.md` (удалён из inbox в этом коммите)
- **Агент:** grok
- **Дата:** 2026-09-15
- **Ветка / коммиты:** `grok/whitespace-set` / tip SHA в сдаче агента (`git rev-parse HEAD`)
- **PR:** не открывался (по протоколу)

## Что сделано

1. **`packages/core/src/data-export.ts`**
   - Расширен явный набор `LEADING_WHITESPACE` (не Unicode `\s`): к space / TAB / LF / CR / NBSP добавлены form feed (`\f`), vertical tab (`\v`), типографские пробелы U+2000–U+200A, line separator U+2028, paragraph separator U+2029, BOM U+FEFF.
   - Комментарий обновлён: это skippable leading junk, не dangerous starters. `FORMULA_START` и формат префикса (`'` + исходная строка) не менялись.
   - `stripExportSafetyPrefix` уже использует тот же `LEADING_WHITESPACE` — зеркальность сохранена автоматически.
   - JSDoc `neutralizeFormulaInjection` / `stripExportSafetyPrefix` кратко упоминают расширенный skippable set.

2. **`packages/core/tests/data-export.test.ts`**
   - Новый `describe('FND-CORE-17 expanded leading whitespace set')`:
     - для каждого добавленного символа: `char + '='` → префикс `'`;
     - значение только из символа → без префикса;
     - обратимость `strip(neutralize(v)) === v` на полном расширенном наборе + кейсы FND-CORE-16;
     - полный export→parse→strip (`roundTripCells`) для `\f=`, `\v=`, `\u2003=`, `\u2028=`, `\u2029=`, `\uFEFF=`;
     - принятое поведение FND-CORE-16 без регрессии.
   - TDD: сначала красные тесты (prefix не ставился), затем минимальное расширение набора → зелёные.

## Как проверено

```text
npm run lint       — green (eslint .)
npm run typecheck  — green (tsc --build)
npm test           — green (5562 passed | 1 skipped)
npm run build      — green (turbo, 15/15)
```

Точечно: `npx vitest run packages/core/tests/data-export.test.ts` — 56 passed.

Перед сдачей: `git fetch origin main` — ветка уже up to date с main.

## Что не сделано

- PR не открывался (по заданию).
- `assignments.yaml` не трогался (FND-*).
- `data-import.ts` не менялся.
- Обходных правок escape/parse не потребовалось: U+2028 / U+2029 / BOM в roundtrip через W-40 прошли без поломки.

## Замечено рядом

Нет. Символы `\u2028` / `\u2029` не ломают экранирование поля и разбор при текущем контракте (значение с префиксом `'…` уходит в quoted field при LF/CR в escape; сами LS/PS не входят в условие quote, но roundtrip через parseTabularData + strip восстановил оригинал).

## Вопросы к приёмке

Нет.
