# Post-merge audit — grok — a3aed374

- **Аналитик:** grok
- **Диапазон:** `5e20838750331ab1aff808dbb302cb23a4e790eb..a3aed374ef9aeefde225b2c73182c2b421637006`
- **Короткий SHA:** `a3aed374`
- **Merge tip:** a3aed37 — Merge PR #286 `chore(agents): раздать pair FND-CORE-3 + архив отчётов` from `dispatch/core3` (в диапазоне код-мерж #285 FND-DB-8 `buildTenantScope`)
- **Объём diff (код):** `packages/db/src/tenant-scope.ts` (новый), экспорт в `packages/db/src/index.ts`, тесты `packages/db/tests/tenant-scope.test.ts`. Agents: inbox→done FND-DB-8, новый FND-CORE-3, архив двух grok-отчётов, VALIDATION-REPORT.
- **Дата:** 2026-09-14 (UTC+7)
- **Инструменты:** ручной разбор `git diff` диапазона; локальная симуляция `buildTenantScope`/`quoteIdentifier` (allowlist, плейсхолдеры, кавычки, Object.prototype pollution); semgrep OSS (`--config=auto`) по `tenant-scope.ts` + `index.ts` — без находок; vitest в worktree не гонялся (зависимости не ставились) — статический разбор тестов

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Низкая — поля `options` читаются по цепочке прототипа без `Object.hasOwn`

**Суть:** `buildTenantScope` берёт `column` / `allowedColumns` / `placeholderStart` обычным доступом к свойствам объекта (`opts.column` и т.д.) без проверки own-property. Из-за этого:
1. `Object.create({ column, allowedColumns, placeholderStart })` с пустыми own-полями принимается и строит clause по унаследованным значениям.
2. После отравления `Object.prototype` (`column` / `allowedColumns` / `placeholderStart`) даже литерал `{}` проходит валидацию и отдаёт clause по атакующей колонке (значение арендатора по-прежнему только через плейсхолдер `$N`, в текст SQL не попадает).
Порядок проверок и стиль совпадают с уже принятым `buildKeysetWhere` — дефект паттерна, а не случайный промах этой задачи. Тест «prototype safety» покрывает только `Object.create(null)` как позитивный кейс и не ловит pollution / inherited props.
**Место:** `packages/db/src/tenant-scope.ts` ~24–51 (чтение `opts.*`); контраст с заявленной «prototype safety» в тестах ~851–858
**Сценарий отказа:**
1. Где-то в процессе есть gadget отравления `Object.prototype` → вызов `buildTenantScope({})` внезапно Ok с чужой колонкой в allowlist на прототипе.
2. Либо вызывающий передаёт options с неожиданным прототипом без own-полей → clause строится не из того, что «лежит на объекте», а из прототипа.
**Уверенность:** подтверждено (локальная симуляция mirror-логики: `{}` до pollution → `allowedColumns/invalid_type`; после pollution → Ok `"hacked" = $1`; `Object.create(proto)` с пустыми own → Ok)
**Severity:** низкая (нужен отдельный pollution gadget или странный прототип; tenant value всё равно параметризован; паттерн уже в `keyset-where.ts`)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- Денежных путей в diff нет. `number` / `parseFloat` / `toFixed` по суммам отсутствуют. `placeholderStart` — индекс плейсхолдера, не деньги; режется через `Number.isSafeInteger` и `>= 1`.

### Изоляция / SQL / RLS / секреты / XSS

- Колонка только из `allowedColumns` (strict `includes`, case-sensitive) + обязательный `quoteIdentifier` (экранирование `"`, отказ empty/control/too_long).
- Сравнение строго `=`; значение арендатора в `clause` не попадает — только `$N` (покрыто dedicated-тестами с лишними полями `tenantId`/`value` и SQL-инъекционными строками).
- `parameterCount` всегда `1`.
- Ошибки валидации — `{ field, reason }` без имени колонки/значения (тест на confidential column name в JSON/message).
- XSS/HTML в diff нет. Секретов в code-diff нет.
- Честная граница задачи (из спеки FND-DB-8): хелпер сам не вшивает tenant в select/count/write — принуждение на сборке запроса отдельной задачей; в этом диапазоне интеграции в query-builders нет (и не должны быть по границам).

### Локали / TZ

- `localeCompare` / `Date` / `toLocale*` / зависимость от TZ хоста в diff отсутствуют.

### FND-DB-8 — соответствие контракту

- Сигнатура и порядок валидации зеркалят `buildKeysetWhere` (options → allowedColumns → column → quoteIdentifier → placeholderStart → freeze).
- Экспорт из `packages/db/src/index.ts` типов + функции — ок.
- Ошибки `quoteIdentifier` пробрасываются as-is (`field: 'identifier'`).

### Регрессии и вакуум

- В `tenant-scope.test.ts` нет `skip` / `it.fails` / `todo` / `xit` / пустых `catch` (статический разбор; ~47 `it(...)`).
- Ветки отказа покрыты: не-объект, массив, пустой/`non-string` allowedColumns, column вне allowlist, placeholderStart 0/neg/float/NaN/Infinity/string/unsafe int, кавычка в имени, подстановка переданного `$N`, freeze, no-throw на мусоре.
- Слабость калибровки (не вакуум дефекта): тест «never IN/LIKE/…» режет подстроки `in`/`>`/`<` по готовому clause — хрупко к именам колонок с этими буквами/символами; реализация при этом хардкодит ` = $`, так что дефект оператора этим тестом ловится, а ложные срабатывания — на будущих фикстурах.
- Agents chore (FND-CORE-3 inbox, архив отчётов, VALIDATION-REPORT) — вне code-risk поверхности.

### semgrep

- `--config=auto` по `packages/db/src/tenant-scope.ts` и затронутому экспорту в `index.ts` — чисто.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-a3aed374` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-a3aed374.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) читать поля options через `Object.hasOwn` (или эквивалент) в `buildTenantScope` и симметрично в `buildKeysetWhere`; (2) добавить негативный тест: `Object.create(poisonedProto)` / polluted `Object.prototype` → Err, не Ok; (3) отдельной задачей — принуждение tenant-scope на сборке select/count/write (как в оговорке FND-DB-8) |
| Prior | критических/высоких в диапазоне нет; FND-DB-8 как кирпич изоляции выглядит аккуратно (allowlist + quote + parameterized `=`) |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| critical   | 0            | 0          |
| high       | 0            | 0          |
| medium     | 0            | 0          |
| low        | 1            | 0          |
| info       | 0            | 0          |

**Вердикт:** код-мерж FND-DB-8 (`buildTenantScope`) закрывает заявленный слой: allowlist колонки, `quoteIdentifier`, строгое `=`, tenant value только через плейсхолдер, freeze/Result без throw, тесты без вакуума. Одна низкая находка — чтение options по прототипу без `hasOwn` (общий паттерн с `buildKeysetWhere`); к утечке данных арендатора само по себе не приводит.
