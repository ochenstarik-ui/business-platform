# Post-merge audit — grok — 40bef466

- **Аналитик:** grok
- **Диапазон:** `c80283186599a2b96dbc1e4d5f11ae83215bdbdc..40bef466f5d92e823ef18088f0d71ac64e23bb96`
- **Короткий SHA:** `40bef466`
- **Merge tip:** 40bef466 — Merge pull request 'FND-CORE-71 — опознаватель из человеческого названия' (#702) from pair/slugify-identifier into main
- **Объём diff:** `packages/core/src/slugify-identifier.ts` (new), `packages/core/src/index.ts` (exports), `packages/core/tests/slugify-identifier.test.ts` (new); перенос pair-отчёта FND-CORE-71
- **Дата:** 2026-09-19 (UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` в worktree `/home/box/krona/wt-grok-analyst`; сверка с `CYRILLIC_TO_LATIN` / `slugifyTenantDomain` в `tenant-domain-slug.ts`; локальный прогон `vitest run packages/core/tests/slugify-identifier.test.ts` (64/64 green); точечные пробы `uniqueIdentifier` на усечении и Unicode `İ`. Сканеры в этом тике не гонялись.

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Средняя — `uniqueIdentifier` при длине у базы ≈63 даёт одну и ту же свободную метку разным основаниям

**Суть:** при занятом `base` кандидат строится как `base.slice(0, 63 - len(suffix)) + '_' + n`. Разные основания, у которых совпадает префикс после усечения, получают **один и тот же** первый свободный кандидат, если его ещё нет в `taken`. Контракт «уникальность относительно taken» ломается: два вызова с разными `base` и одним и тем же `taken` возвращают одинаковую строку.
**Место:** `packages/core/src/slugify-identifier.ts:71-90` (`uniqueIdentifier`)
**Сценарий отказа:** `taken = ['a'.repeat(63), 'a'.repeat(61)+'xy']`; `uniqueIdentifier('a'.repeat(63), taken)` и `uniqueIdentifier('a'.repeat(61)+'xy', taken)` оба дают `'a'.repeat(61)+'_2'`. На практике длинные кириллические названия после `щ→shch` и обрезки до 63 легко сходятся к общему префиксу — два entity/field slug'а коллизят до записи в БД/индекс.
**Уверенность:** подтверждено (локальная проба на тех же правилах, что в коде; тесты покрывают только «один base + суффиксы», не кросс-base после truncate)
**Severity:** средняя

### 2. Низкая — заглавная турецкая `İ` (U+0130) превращается в `i_…`, а не в `i…`

**Суть:** шаг `toLowerCase()` (без локали хоста — правильно против `toLocaleLowerCase`) для U+0130 даёт `i` + combining dot U+0307. Следующий `replace(/[^a-z0-9]+/gu, '_')` меняет точку на `_`, поэтому `İstanbul` → `i_stanbul`, тогда как `Istanbul` → `istanbul`. Тест `ISTANBUL_CITY` закрывает только латинскую `I`.
**Место:** `packages/core/src/slugify-identifier.ts:36-39`
**Сценарий отказа:** название с турецкой `İ` в UI → slug с лишним `_` и иной uniqueness-веткой, чем у визуально того же «Istanbul».
**Уверенность:** подтверждено (поведение JS `String#toLowerCase` + шаги функции)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В diff нет денежной арифметики, `number`/`parseFloat`/`toFixed`, графиков. Только строковый slug/identifier в `@krona/core`.

### Изоляция арендаторов / RLS / SQL / секреты

- SQL, RLS, tenant filters, auth в diff нет. Переиспользуется уже существующая таблица `CYRILLIC_TO_LATIN` из tenant-domain slug — без новых секретов и без SQL.
- `slugifyIdentifier` / `uniqueIdentifier` пока только экспортируются; вызовов в `apps/**` в этом диапазоне нет.

### XSS / отражение

- HTML/DOM/шаблонов нет. Идентификатор — латиница/`_`/`0-9` после нормализации; отражения пользовательского ввода в разметку этот merge не добавляет.

### Локали / хост TZ

- Явного `toLocaleLowerCase` / `localeCompare` / зависимости от TZ хоста нет (как в FND-CORE-24). Остаточный Unicode-кейс `İ` зафиксирован находкой 2; обычная латиница/кириллица в тестах ведёт себя стабильно.

### Вакуумные тесты / регрессии

- `packages/core/tests/slugify-identifier.test.ts`: 64 теста, без `skip`/`it.fails`/пустых `catch` на месте дефекта; есть mutation safeguards (транслит, `_` vs `-`, префикс `x`, лимит 63, taken). Прогон vitest — green.
- Пробел покрытия: нет кейса кросс-base коллизии после truncate (находка 1) и нет `İ` (находка 2) — это дыры в матрице, не вакуум «проглотить баг».

### Прочее по реализации (без severity)

- Порядок slugify (тип → lower → translit → `_` → leading `x` → truncate → strip trailing `_` → pattern) согласован с комментариями ТЗ и зеркалит tenant-domain slug (там дефис).
- `invalid_value` после своих же шагов практически недостижим для честной строки — защитный хвост, не дефект.
- `uniqueIdentifier` не валидирует `base` (доверяет выходу `slugifyIdentifier`) — по контракту задания приемлемо, пока вызывают парой.

## Сводка severity

| Severity | Count |
|----------|------:|
| критическая | 0 |
| высокая | 0 |
| средняя | 1 |
| низкая | 1 |

## Для ревьюера

1. Сначала триаж находки 1: нужна ли семантика «уникальный среди taken даже после усечения» (например, учитывать уже занятые префиксы / хеш-хвост / отказ вместо молчаливой коллизии).
2. Находка 2 — по желанию: NFKC/явная карта для U+0130 или тест-регрессия, если турецкие имена в scope.
