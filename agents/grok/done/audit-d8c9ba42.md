# Post-merge audit — grok — d8c9ba42

- **Аналитик:** grok
- **Диапазон:** `fd36041def122ef07607e00010a14f4ba929828e..d8c9ba42761c06be6d2cb275e931954f1b1442cf`
- **Короткий SHA:** `d8c9ba42`
- **Merge tip:** d8c9ba4 — Merge PR #262 chore(agents) FND-API-11; code-surface merge — `03f9bc4` feat(config): migrateSettingsValues (FND-CFG-7) (#259)
- **Объём diff (код):** `packages/config/src/settings-migrate.ts` (new, +236), `packages/config/src/index.ts` (+1 export), `packages/config/tests/settings-migrate.test.ts` (new, +1124). Agents/inbox markdown в объём аудита не входили.
- **Дата:** 2026-09-14T00:11:03Z (UTC) / 2026-09-14 ~07:11 Asia/Novosibirsk
- **Инструменты:** полный разбор `settings-migrate.ts` + импортов (`settings-schema`, `settings-defaults`, `freeze-deep`); статическая проверка тестов; локальная симуляция Node (`__proto__` assign, accessor vacuum); `npx vitest run tests/settings-migrate.test.ts` — suite fail (нет резолва `@krona/core`, deps worktree не установлены)

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/**`, `agents/codex/**`) не читались. Спека `agents/pair2/done/FND-CFG-7-settings-migrate.md` использована только как эталон требований FND-CFG-7.

## Находки

### 1. Средняя — ключ поля `__proto__` теряется при присвоении в промежуточный `nextValues` (нет фильтра unsafe keys)

**Суть:** `extractFields` / запись `nextValues[key] = …` не отфильтровывают `__proto__` / `constructor` / `prototype`, в отличие от `extractSettingsDefaults` (`isUnsafeKey`). Присвоение `nextValues['__proto__'] = val` в V8 **не создаёт own-property**, а меняет `[[Prototype]]` промежуточного объекта; `Object.keys(nextValues)` затем **не видит** ключ → `defineProperty`-сборка `finalValues` **молча теряет** поле. Если `val` — объект, на время построения появляется наследуемое «загрязнение» промежуточного объекта.
**Место:** `packages/config/src/settings-migrate.ts:55–72` (`extractFields`), `:115–116`, `:125–126`, `:141–142`, `:165–166`, `:185–186`, `:195–196` (assign); контраст: `packages/config/src/settings-defaults.ts:20–22`, `:66–68`
**Сценарий отказа:**
1. Модуль/админ публикует нормализованную схему с `field.key === '__proto__'` (normalizeSettingsSchema не блокирует такое имя).
2. Миграция «успешна» (`ok`), но ключ отсутствует в `values`; carried/defaulted могут числить ключ, а значения нет — рассинхрон отчёта и payload.
3. При object-значении — временное наследование свойств на `nextValues` до финальной пересборки.
**Уверенность:** подтверждено (чтение кода + симуляция assign/`Object.keys`/`hasOwn` в Node)
**Severity:** medium (нужен патологический ключ схемы; не RCE из обычных values — values уже защищены `hasOwn`; но молчаливая потеря настройки + расхождение с defaults-фильтром)

### 2. Низкая — вакуум-тест «accessor errors»: assert не проверяет `err`, getter не вызывается

**Суть:** тест `catches accessor errors gracefully without throwing` создаёт getter на `title`, но гоняет `baseSchema`, где поля — `app_title` и др. Getter **никогда не читается**; `hasOwn` по чужим ключам throw не даёт. Assert только `expect(res).toBeDefined()` — проходит и на `ok`, и на `err`, не фиксируя `migration_failed` / отсутствие throw при реальном accessor-сбое.
**Место:** `packages/config/tests/settings-migrate.test.ts:997–1007`
**Сценарий отказа:** регрессия (например, убрали try/catch или throw прорвался) не поймается этим тестом; заявленное «gracefully without throwing» не доказано. Симуляция: цикл по ключам baseSchema по объекту с getter `title` → throw = false; getter на `app_title` → throw при чтении.
**Уверенность:** подтверждено
**Severity:** low (гигиена тестов / покрытие req 11; прод-путь с try/catch всё же есть)

### 3. Низкая / info — `now_required` не считает whitespace-only пустым

**Суть:** пустота = `!hasOwn | undefined | null | ''`. Строка из пробелов (`'   '`) для обязательного `text`/`date`/`datetime` → **carried**, без конфликта `now_required`. Спека FND-CFG-7 п.8 говорит только «нет или пустая строка».
**Место:** `packages/config/src/settings-migrate.ts:177–189`
**Сценарий отказа:** поле стало required, старое значение `'   '` — миграция без конфликта; последующий validate может отвергнуть или принять «пустой» с точки зрения UX ввод.
**Уверенность:** подтверждено (код); соответствие спеке — ок; UX-gap — подозрение на намеренность
**Severity:** low (info→low: спека буквально соблюдена; риск только если trim ожидается на этом слое)

## Проверенные области — чисто / закрыто

### Деньги / qty (integer minor units)

- Поле `money` переносится как есть (string), без `Number` / `parseFloat` / `parseInt` / `toFixed` / `/100` в `settings-migrate.ts` — **чисто**.
- Тест Requirement 10: 36-значная строка минорных единиц байт-в-байт — согласован со спекой п.10.
- Умолчание money через `extractSettingsDefaults` → `'0'` (строка), не number.
- Замечание (не дефект слоя): если в хранилище уже лежит **number**, код перенесёт number «как есть» без конверсии — это не parseFloat-округление; валидация типа — зона `settings-values`, не migrate.

### RLS / tenant isolation

- `tenant_id` / tenant-scoped SQL / RLS в diff **отсутствуют**. Чистый `@krona/config` helper. **Чисто.**

### SQL injection / string-built queries

- SQL, query builders, шаблонные запросы в diff **нет**. **Чисто.**

### Secrets

- Секретов, токенов, credential-литералов в трёх code-файлах diff **нет**. **Чисто.**

### XSS / reflection

- Нет HTML/DOM/шаблонов; ошибки — `ValidationError` с `{field, reason}` / `migration_failed`, без отражения сырого входа в message. Тест prototype/`__proto__` в values проверяет отсутствие pollution `Object.prototype`. **Чисто** для XSS-поверхности.

### Locale / TZ / host env

- Сортировка через `compareStrings` (`<` / `>`), **без** `localeCompare` — спека п.9. **Чисто.**
- Нет `Date` parse/format, `toLocale*`, `process.env`, TZ-зависимостей; date/datetime — opaque strings. **Чисто.**

### Correctness migrateSettingsValues (defaults / coercion / missing / date)

- Умолчания **только** из `extractSettingsDefaults(nextSchema)` — своей матрицы нет (rework по приёмке).
- Required `text` / `date` / `datetime` без дефолта → при conflict/defaulted ключ **опускается** из `values` (`defVal === undefined`) — согласовано с defaults и обновлёнными тестами Req 8.
- Integer/boolean/money/select/multiselect/json при `now_required`/type_changed получают дефолты defaults — покрыто тестами.
- Нет тихой type-coercion при `type_changed` (конфликт + default) — спека «не подменять молча».
- Missing keys в previousValues для полей обеих схем → defaulted (или now_required conflict если required).
- Extra keys в previousValues вне схем — игнорируются (не в dropped) — по спеке dropped = поля только старой схемы.
- New-only field: значение из previousValues под тем же ключом **не** подхватывается (defaulted) — по спеке п.4, ожидаемо.
- Пустые схемы — покрыты тестами Gate edge cases.

### Vacuum / тест-гигиена

- `skip` / `it.fails` / `todo` / `xit` / `xdescribe` в тест-файле **нет**.
- Пустой `catch` в **проде** (`settings-migrate.ts:233–234` → `migration_failed`) — осознанно под Result/req 11; диагностика теряется (info, не поднимал отдельной находкой).
- Единственный явный вакуум assert — находка 2 (accessor).
- Покрытие `__proto__` в **values** есть; сценарий `__proto__` как **field.key схемы** тестами не покрыт — согласуется с находкой 1.

### Export surface

- `packages/config/src/index.ts` реэкспортирует `./settings-migrate.js` — ок.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | (по OPS: только этот md; **без PR**, без правок application code) |
| Путь отчёта | `agents/grok/done/audit-d8c9ba42.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) в `settings-migrate` фильтровать unsafe keys как в `settings-defaults` / писать в `nextValues` только через `defineProperty` или `Object.create(null)`; (2) починить accessor-тест: getter на ключ из схемы + `expect(isErr)` / `migration_failed`; (3 опц.) решить, нужен ли trim для `now_required` |
| Prior | FND-CFG-7 rework (не изобретать `''` для required text/date/datetime) в коде отражён; тесты Req 8 обновлены под приёмку |
| Vitest | запускался; **не прошёл** из‑за `Cannot find package '@krona/core'` (worktree без установленных workspace deps) — логический разбор тестов выполнен статически |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 1            | 0          |
| низкая     | 1            | 1 (whitespace/now_required — скорее info) |

**Вердикт панели:** merge FND-CFG-7 (`migrateSettingsValues`) по деньгам/SQL/RLS/XSS/locale чист; блокеров нет. Средняя — unsafe schema key `__proto__` (потеря значения); низкая — вакуум accessor-теста. Можно раздавать следующие задачи; follow-up в бэклог config.
