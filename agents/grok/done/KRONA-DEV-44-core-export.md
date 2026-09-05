# Отчёт: KRONA-DEV-44 — выгрузка данных (W-44)

- **Задание:** `../inbox/KRONA-DEV-44-core-export.md`
- **Агент:** grok
- **Дата:** 2026-09-05
- **Ветка:** `grok/krona-dev-44-core-export`
- **PR:** не открывался (по CRON-AUTONOMY); compare:
  https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...grok/krona-dev-44-core-export
- **Commit:** 6f73826b70889298ccb88357ac2ce281475b9259

## Что сделано

Чистая механика в `packages/core/src/data-export.ts`. Без файлов, сети, БД и внешних библиотек.

1. **`exportTabular` / `exportTabularToString`** — колонки задаются данными (`key` + `header`), порядок фиксирован; значения через `stringifyExportValue` (без локали).
2. **RFC 4180** — `escapeTabularField`: кавычки при разделителе/`"`/CR/LF, внутренние `"` удваиваются.
3. **Поток** — генератор отдаёт по одной готовой строке (header + каждая запись); миллион записей не собирается в один буфер на стороне API.
4. **Формулы** — см. ниже.
5. Экспорт из `packages/core/src/index.ts`; тесты: `packages/core/tests/data-export.test.ts` (11 cases), круговой прогон через `parseTabularData` (W-40).

### Как обезврежены формулы и почему обратное чтение не страдает

| Шаг | Что происходит |
|---|---|
| Выгрузка | Если значение начинается с `=`, `+`, `-`, `@`, TAB, CR **или** уже с `'`, в начало ставится ASCII-апостроф `'` (OWASP CSV Injection). |
| Табличный редактор | Ячейка с ведущим `'` не исполняется как формула. |
| Разбор W-40 | Апостроф — не пробел, переживает `trim: true` по умолчанию (в отличие от голого TAB). |
| Восстановление | `stripExportSafetyPrefix` снимает ровно один ведущий `'`, если следующий символ — опасный стартер или ещё один `'`. |

Круговой тест: `export → parseTabularData → stripExportSafetyPrefix` на каждой ячейке → исходные строки, включая `=HYPERLINK(...)`, `+1234`, `'=kept`. Значения, которые изначально начинались с `'`, префиксуются повторно (`'=x` → `''=x`), поэтому один `strip` возвращает оригинал без порчи.

Вызывающий, который хочет логические значения после импорта выгрузки, обязан прогнать ячейки через `stripExportSafetyPrefix` (парный API модуля). Сырой CSV после выгрузки безопасен для открытия в Excel/Sheets.

Локализация намеренно отсутствует: ядро отдаёт машинные `true`/`false`/десятичную точку JS `String(number)`.

## Verified

```text
eslint . + tsc --build + vitest run (532, +11 export) + turbo build — green
```

## Not done

- Forgejo PR (compare URL only; ревьюер забирает ветку сам)
- Шрифт для воспроизводимого `og-image` из замечания к W-41 — вне границ W-44 (`packages/core` only)
- Outside `packages/core` except report + assignments

## Questions

Нет.
