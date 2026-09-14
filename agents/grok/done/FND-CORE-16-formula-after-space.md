# Отчёт: FND-CORE-16 — защита от формул не видит пробел перед знаком

- **Задание:** `../inbox/FND-CORE-16-formula-after-space.md` (перенесён в done)
- **Агент:** grok
- **Дата:** 2026-09-15
- **Ветка / коммиты:** `grok/formula-after-space` / `a4bb0ba165bff9810e6e323344220d38b10bd1f8`
- **PR:** не открывался (по протоколу)

## Что сделано

1. **`packages/core/src/data-export.ts`**
   - Добавлен явный набор `LEADING_WHITESPACE`: пробел, TAB, LF, CR, NBSP (`\u00A0`) — без Unicode `\s`.
   - `needsFormulaNeutralization` сканирует ведущие символы из этого набора и смотрит первый значимый: `FORMULA_START` или `'`. TAB/CR остаются опасными стартерами через `FORMULA_START` (проверка до «continue» по whitespace). Строка из одних пробелов / LF / NBSP префикса не получает.
   - `stripExportSafetyPrefix` — обратная: снимает ведущий `'` если следующий **непробельный** (тот же набор) символ ∈ `FORMULA_START` или ещё один `'`. Формат префикса не менялся (`'` + исходная строка), круг `strip(neutralize(v)) === v` держится, в том числе для `' =1+1`.
   - JSDoc обновлён под новый договор.

2. **`packages/core/tests/data-export.test.ts`**
   - Жёсткие ожидания по новому договору вместо soft-gap из FND-CORE-15.
   - Блок `FND-CORE-16`: пробел/`@`/LF/NBSP перед формулой → префикс; all-spaces / empty → без префикса; `a =1` без изменений; обратимость; слой `'` / strip; полный export→parse→strip для space-before-formula.
   - Расширен property-loop обратимости из FND-CORE-15.

## Как проверено

```text
npm run lint       — green (eslint .)
npm run typecheck  — green (tsc --build)
npm test           — green (5507 passed | 1 skipped)
npm run build      — green (turbo, 15/15)
```

Точечно: `npx vitest run packages/core/tests/data-export.test.ts` — 51 passed.

## Что не сделано

- PR не открывался (по заданию).
- `assignments.yaml` не трогался (FND-*).
- `data-import.ts` не менялся.

## Замечено рядом

Нет отдельных дефектов вне границ. Поведение «апостроф после ведущего whitespace» (` 'hello`) теперь тоже получает префикс (первый непробельный — `'`) — согласовано с новым сканом и обратимо через strip; в задании явно не требовалось, но из договора «первый непробельный» следует естественно.

## Вопросы к приёмке

Нет. Обратная функция согласована без смены формата префикса.
