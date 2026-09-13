# Post-merge audit — grok — 90eb645f

- **Аналитик:** grok
- **Диапазон:** `24149a33966e4c91f99d23fce3bcbcfe62478b17..90eb645faadae5f5016bb0f7b69dc546fbefc1ff`
- **Короткий SHA:** `90eb645f`
- **Merge tip:** 90eb645 — chore inbox FE-SHELL-1 (#248) + feat WORKER-2 loadWorkerConfig (#247) + feat FND-DB-4 buildCustomFieldColumns (#246)
- **Объём diff:** `apps/worker` (worker-config + export + tests), `packages/db` (custom-field-columns + export + tests), agents chore / VALIDATION-REPORT
- **Дата:** 2026-09-14 (UTC+7)
- **Инструменты:** ручной разбор `git diff` диапазона; semgrep OSS (`--config=auto`) по `worker-config.ts` / `custom-field-columns.ts` — без находок; `npm test` не перезапускался (статический разбор тестов)

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Низкая — `shutdownGraceMs` заявлен от 0, но через `parseDuration` ноль недостижим

**Суть:** спецификация WORKER-2 и код (`MIN_SHUTDOWN_GRACE_MS = 0`, describe `[0 .. 600000]`) допускают нулевой grace. Интервалы разбираются только через принятый `parseDuration`, который отклоняет нулевые значения (`0s` / `0ms` → `invalid_value`, field `duration`). Нижняя граница 0 недостижима любым строковым env; фактически минимум — 1ms. Тесты проверяют только верхнюю границу grace и не фиксируют приём `0`, маскируя разрыв спеки/рантайма.
**Место:** `apps/worker/src/worker-config.ts` ~19–20, ~77–82; `apps/worker/src/parse-duration.ts` (zero-reject); `apps/worker/tests/worker-config.test.ts` describe `shutdownGraceMs: [0 .. 600000]` ~384–407
**Сценарий отказа:** оператор ставит `KRONA_WORKER_SHUTDOWN_GRACE=0ms` ожидая мгновенный shutdown по спеке; получает ValidationError с `field:'duration'` вместо валидного конфига с `shutdownGraceMs: 0`. Документированный диапазон врёт.
**Уверенность:** подтверждено (контракт parseDuration + отсутствие теста нижней границы)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- Денежных путей в diff нет. `batchSize` / `concurrency` разбираются через regex `^[1-9]\d*$` + `BigInt`, затем `Number` только после верхней границы ≤ 10_000 / 256 (safe integer). `parseFloat` / `toFixed` / IEEE-арифметика по суммам отсутствуют. В `custom-field-columns.ts` нет Number/parseFloat/toFixed — соответствует FND-DB-4 п.9.

### Изоляция / SQL / RLS / секреты / XSS

- `buildCustomFieldColumns`: ключи `^[a-z][a-z0-9_]{0,59}$`, колонки `cf_<key>`, каждое имя прогоняется через `quoteIdentifier`; collision с системной `cf_*` → `column_conflict`. Белый список для `build*Query` без сырого SQL из пользовательских ключей. Сквозной тест с `buildSelectQuery` подтверждает отказ вне allowlist.
- Ошибки без reflection ввода (в т.ч. тест на `secret_password` в reason).
- RLS/tenant SQL, секреты, XSS/ReDoS в code diff не появились; worker читает только переданный `env`, не `process.env` (есть тест).

### Локали / TZ / сортировка

- Сортировка ключей через `<`/`>`, не `localeCompare`; ASCII-воспроизводимость покрыта тестом. Зависимости от пояса/локали хоста в diff нет.

### Worker config (WORKER-2)

- Prototype-safe `hasOwnProperty.call`; пустой ключ → defaults; диапазоны poll/batch/concurrency и инвариант `concurrency ≤ batchSize` согласованы со спекой; ошибки `parseDuration` пробрасываются как есть (по требованию).
- `Object.freeze` результата; вход не мутируется.

### FND-DB-4 custom-field-columns

- Дубликаты system/fieldKeys, invalid_key, column_conflict, порядок system + sorted custom, deep freeze, первая ошибка — покрыты. Длина ключа 60 → колонка 63 байт ASCII — в лимите PostgreSQL.

### Регрессии и вакуум

- В `worker-config.test.ts` / `custom-field-columns.test.ts` нет `skip` / `it.fails` / `todo` / `xit` / пустых catch (статический разбор).
- Единственный вакуумный запах: блок grace `[0 .. 600000]` без теста нижней границы (см. находку 1) — не скрывает падающий assert, а обходит неудобный кейс.
- Agents chore (inbox FE-SHELL-1) и VALIDATION-REPORT — вне code-risk поверхности.

### semgrep

- `--config=auto` по `apps/worker/src/worker-config.ts` и `packages/db/src/custom-field-columns.ts` — чисто (exit 0).

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-90eb645f` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-90eb645f.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) либо разрешить grace `0` отдельной веткой до parseDuration (напр. явный sentinel), либо поднять MIN до 1 и поправить спеку/describe; (2) добавить тест нижней достижимой границы grace |
| Prior | нет открытых prior по этому SHA от grok |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 1            | 0          |

Код приложения не менялся. PR не открывался.
