# Post-merge audit — grok — 06005fee

- **Аналитик:** grok
- **Диапазон:** `15f02b5389e3aa2fe0dc15756239c17df8147843..06005feefc9fa0230c48055f75997e287d8adb78`
- **Короткий SHA:** `06005fee`
- **Merge tip:** 06005fee — FND-API-2 `buildModuleMountTable` (#211) + dispatch FND-CFG-3 / FND-API-3 (#212/#213)
- **Объём diff:** `apps/api/src/module-mount.ts` (+), `apps/api/tests/module-mount.test.ts` (+), agents pair2/pair3 inbox/done, VALIDATION-REPORT.md
- **Дата:** 2026-09-13 (UTC+7)
- **Инструменты:** ручной разбор `git diff FROM..TO`; логический replay валидации на краевых префиксах; `vitest run apps/api/tests/module-mount.test.ts` — 87/87 passed

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Низкая — `apiPrefix` без whitelist сегментов (принимает `..`, `//`, `?`/`#`, `\0`, пробелы)

**Суть:** нормализация только `trim`, один ведущий `/`, срез хвостовых `/`. Символы внутри тела префикса не ограничены. Принимаются литералы вроде `/api/v1/../admin`, `/api//v1/staff`, `/api/v1/staff?x=1`, `/api/v1/staff#frag`, `/api/v1/st\0aff`, `/api/v1/staff hr`, `/api/v1/%2e%2e/admin`. Спека FND-API-2 этого не запрещает явно, но реестр монтирования кормит `matchModuleRoute` (literal `startsWith`), поэтому кривой конфиг модулей даёт неочевидные mount'ы.
**Место:** `apps/api/src/module-mount.ts` блок нормализации `apiPrefix` (~53–70)
**Сценарий отказа:** в сырой регистрации модуля попадает префикс с `..` / query / null-byte → таблица `ok`; маршрутизация матчит только экзотический литерал или путает оператора при отладке mount-таблицы. Риск выше при будущем потреблении префикса вне literal match (логи, URL-сборка).
**Уверенность:** подтверждено (replay нормализации на tip `06005fee`)
**Severity:** низкая

### 2. Низкая — вакуум: нет тестов на невалидный `enabled`

**Суть:** код отклоняет non-boolean `enabled` (`null`, `1`, `'true'`) с `err(field:'enabled', reason:'invalid_type')`, но в `module-mount.test.ts` покрыты только omit / `undefined` / `true` / `false`. Ветка ошибки не закреплена мутационно-чувствительным тестом — регрессия «принять truthy» или «считать null как false» может пройти suite.
**Место:** `apps/api/src/module-mount.ts` ~78–87; `apps/api/tests/module-mount.test.ts` describe «enabled property handling» (~240–278)
**Сценарий отказа:** будущий рефактор ослабляет `typeof !== 'boolean'` → `enabled: 1` / `'false'` проходит в таблицу; disabled-модуль ошибочно считается включённым (или наоборот) до 503-гейта.
**Уверенность:** подтверждено (статический разбор тестов + replay: null/1/'true' → invalid_type)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Контракт FND-API-2 / Result

- Не-массив → `modules/invalid_type`; `[]` → ok пустая таблица.
- `id`: reverse-DNS `ru.krona.<segment…>`, ≥3 сегмента, `[a-z0-9]`, без отражения сырого ввода в `ValidationError.details` (есть тест с secret token).
- Дубликаты `id` / нормализованного `apiPrefix` (в т.ч. после trailing-slash) — ok.
- Сортировка: длина `apiPrefix` desc, tie-break по `id` через `<`/`>` (без `localeCompare` / host locale).
- Вход не мутируется; лишние поля отбрасываются; `Object.create(null)` / prototype pollution через inherited props не протекают в результат (`hasOwn` + freeze).
- `try/catch` → Result, без throw наружу.

### Деньги / bigint / RLS / SQL / секреты / XSS / локали

- В code diff нет money-path, SQL, RLS, UI-строк, i18n-ключей, секретов.
- Ошибки — только `{ field, reason }` / `{ reason }`.

### Регрессии и вакуум (остальное)

- В `module-mount.test.ts` нет `skip` / `it.fails` / `todo` / `xit` / `describe.skip`.
- Vitest по файлу: **87 passed / 0 failed**.
- Agents chore (перенос FND-API-2 в done, раздача FND-CFG-3 / FND-API-3) вне runtime-поверхности.

### Согласованность с `matchModuleRoute`

- Тип `MountedModule` переиспользован из `module-route.ts` (импорт).
- Nested prefixes (`/api/v1` + `/api/v1/staff`) допускаются — нужно для longest-prefix; сортировка longest-first согласована с замыслом FND-API-1/2.
- `module-route.ts` / `server.ts` в diff не менялись.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-06005fee` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-06005fee.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) опциональный whitelist сегментов `apiPrefix` (`/^\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+$/` или аналог) + reject `..` / `?` / `#` / `\0`; (2) добавить it.each на `enabled: null \| 1 \| 'true' \| []` → `enabled/invalid_type` |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 2            | 0          |

Код приложения не менялся. PR не открывался.
