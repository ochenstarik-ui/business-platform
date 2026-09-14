# Отчёт: FND-CORE-18 — пропускаемые символы по Unicode-категории

- **Задание:** `agents/grok/inbox/FND-CORE-18-whitespace-by-category.md` (удалён из inbox в этом коммите)
- **Агент:** grok
- **Дата:** 2026-09-15
- **Ветка / коммиты:** `grok/whitespace-by-category` / `63568f5` (`63568f5020ae7740008584d596cad14cd644ee1c`)
- **PR:** не открывался (по протоколу)

## Что сделано

1. **`packages/core/src/data-export.ts`**
   - Удалён явный набор `LEADING_WHITESPACE`.
   - Добавлено общее правило `isSkippableLeadingChar`: символ пропускается, если это Unicode `White_Space` **или** Format (`Cf`) — `/^[\p{White_Space}\p{Cf}]$/u`.
   - `needsFormulaNeutralization` и `stripExportSafetyPrefix` используют одно и то же правило; проверка опасности (`FORMULA_START` / апостроф) идёт **раньше** пропускаемых, чтобы TAB/CR оставались опасными стартами.
   - Значение из одних пропускаемых символов префикса не получает.
   - Итерация по кодовым точкам (`for...of`), не по UTF-16 единицам.

2. **`packages/core/tests/data-export.test.ts`**
   - Новый `describe('FND-CORE-18 whitespace by Unicode category')`:
     - U+200B / U+3000 / U+202F / U+205F + `=` → префикс;
     - только невидимые → без префикса;
     - `a=1` без префикса (правило не слишком широкое);
     - обратимость `strip(neutralize(v)) === v`;
     - export→parse→strip для представителей категорий;
     - регрессия FND-CORE-16 / FND-CORE-17 без правок старых кейсов.

## Как проверено

```text
npm run lint       — green (eslint .)
npm run typecheck  — green (tsc --build)
npm test           — green (5575 passed | 1 skipped)
npm run build      — green (turbo, 15/15)
```

Точечно: `npx vitest run packages/core/tests/data-export.test.ts` — 62 passed.

Перед сдачей: `origin/main` в предках ветки (fast-forward не потребовался).

## Что не сделано

- PR не открывался (по заданию).
- `assignments.yaml` не трогался (FND-*).
- `data-import.ts` не менялся.
- Правило не сужалось: среди `Cf` не встретился кейс, где таблицы явно **не** игнорируют символ; если приёмка найдёт такой — нужно решение постановщика (см. задание).

## Замечено рядом

Нет.

## Вопросы к приёмке

Нет.
