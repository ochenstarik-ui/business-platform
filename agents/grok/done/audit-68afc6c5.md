# Post-merge audit — grok — 68afc6c5

- **Аналитик:** grok
- **Диапазон:** `c0a763e8a8137f24300514e533df5b95c7d3afa0..68afc6c52d6d8f590ed8701c49ae279b0e896771`
- **Короткий SHA:** `68afc6c5`
- **Merge tip:** 68afc6c — Merge PR #430 `feat(core): … transliteration / tenant domain slug (FND-CORE-24)` from `pair/tenant-domain-slug`
- **Объём diff:** `packages/core/src/tenant-domain-slug.ts` (новый), экспорт в `packages/core/src/index.ts`, `packages/core/tests/tenant-domain-slug.test.ts` (+495); secondary — `agents/pair` FND-CORE-24 inbox→done, FND-CORE-25 stub, `agents/pair2` FND-DB-20 finding, `agents/pair3` FND-API-43 inbox, `VALIDATION-REPORT.md`
- **Дата:** 2026-09-16 (UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` в worktree `/home/box/krona/wt-grok-analyst`; сверка делегирования с `normalizeTenantDomain` (`packages/core/src/tenant-domain.ts`); локальная реплика пайплайна slug в Node для NFC/NFD и zero-width; `vitest run packages/core/tests/tenant-domain-slug.test.ts` (45/45 pass). Сканеры SAST в этом тике не гонялись.

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) по этому SHA не читались.

## Кратко о merge

FND-CORE-24 добавляет чистую функцию `slugifyTenantDomain`: non-string → `invalid_type`; `toLowerCase()`; таблица `CYRILLIC_TO_LATIN` (33 буквы, `ъ`/`ь` → пусто); всё кроме `[a-z0-9]` → один `-`, края обрезаются; результат передаётся в уже существующий `normalizeTenantDomain` (длина 3..63, hyphen rules, reserved). Публичный экспорт `CYRILLIC_TO_LATIN` + `slugifyTenantDomain`. Вызовов из apps/api в диапазоне нет — только unit-тесты. Уникальность/генерация адреса арендатора остаётся на FND-CORE-25.

## Находки

### 1. Низкая — канонически эквивалентные Unicode-формы одного имени дают разные slug (нет NFC перед классификацией)

**Суть:** Пайплайн не нормализует строку (`NFC`/`NFKC`) до шага «не `[a-z0-9]` → `-`». Поэтому визуально одинаковые имена в precomposed и decomposed форме расходятся: precomposed `café` (U+00E9) теряет `é` как «разделитель» → `caf`, а NFD `cafe` + combining acute (U+0301) оставляет `cafe` после trim trailing hyphen от combining mark. Аналогично турецкая `İ` (U+0130): `toLowerCase()` даёт `i` + combining dot (U+0307) → slug `i-stanbul`, тогда как ASCII `ISTANBUL` → `istanbul` (покрыто тестом). Для кириллицы риск ниже (буквы обычно precomposed), но латинские диакритики и `İ` в названиях компаний — реальный вход.
**Место:** `packages/core/src/tenant-domain-slug.ts:64-68` (порядок `toLowerCase` → translit → `[^a-z0-9]+`); контраст тестов accented Latin `tenant-domain-slug.test.ts` (~229–241) ожидает именно «диакритика = delimiter» для NFC, без кейсов NFD/`İ`.
**Сценарий отказа:** два оператора / две системы вводят одно и то же «Café» разными Unicode-формами → получают разные домены (`caf` vs `cafe`); либо турецкое «İstanbul» становится `i-stanbul` вместо ожидаемого латиницей `istanbul`. Коллизии reserved/`admin` через ZWSP на краях по-прежнему схлопываются в `admin`→reserved (проверено репликой); mid-ZWSP даёт `ad-min` — иной label, не обход reserved.
**Уверенность:** подтверждено (реплика пайплайна в Node на этом тике; поведение согласовано с текстом шагов ТЗ, но NFC не специфицирован и не тестирован)
**Severity:** низкая (корректность UX/стабильность slug; не RLS/money/secret; уникальность доменов всё равно снаружи)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, `number` / `parseFloat` / `toFixed` / графиков. Только строковый slug и делегирование в `normalizeTenantDomain`.

### Изоляция / SQL / RLS / секреты / XSS

- Чистая функция `@krona/core`, без SQL, без DB, без HTTP. Tenant isolation не затрагивается этим merge (уникальность domain / INSERT — вне диапазона; FND-CORE-25 / FND-API-43 в inbox).
- Секретов в diff нет. Выход после нормализации ограничен `[a-z0-9-]` — XSS/HTML reflection через сам slug маловероятен; экранирование в UI по-прежнему на вызывающем коде (вызовов в apps в этом merge нет).
- ReDoS: шаблоны `/[а-яё]/gu`, `/[^a-z0-9]+/gu`, `/^-+|-+$/g` линейные, без катастрофического backtracking.
- Lookup `CYRILLIC_TO_LATIN[char]` только для матчей кириллического класса — не `__proto__` / prototype pollution.
- `Object.freeze` на таблице транслитерации.

### Локали / TZ хоста

- Используется `String.prototype.toLowerCase()` (не `toLocaleLowerCase`) — без зависимости от locale/TZ хоста для ASCII/`I`→`i`, как в контракте FND-CORE-22/24. Кириллический upper→lower до lookup в таблице — покрыто тестами (`МОСКВА`, `ЩУКА`, `ЁЖ`).
- Отдельный нюанс `İ`/NFD зафиксирован в находке #1, не как host-locale leak.

### Вакуумные тесты / регрессии

- `vitest`: 45/45 pass на `packages/core/tests/tenant-domain-slug.test.ts`.
- `skip` / `it.fails` / `.todo` / пустые `catch` в новом тесте не найдены.
- Покрыты: invalid_type, таблица 33 букв + freeze, примеры владельца, ъ/ь без сепаратора, collapse/trim, reserved через транслит (`Крона`→`krona`), too_short/too_long (в т.ч. ровно 63/64), порядок lower→translit.
- Регрессий money/RLS/API в диапазоне нет; agents/* — задание/отчёты pair, не runtime.

## Handoff

- Единственная находка — отсутствие Unicode NFC (и явного решения по `İ`) перед классификацией символов; на путь `main` для RU-кириллических happy-path не ломает приёмку FND-CORE-24.
- Имеет смысл учесть при FND-CORE-25 (генератор адреса): нормализовать NFC на входе slugify или зафиксировать в ТЗ «диакритика/NFD = delimiter» и добавить регрессионные кейсы NFD/`İ`.
- Reserved/length/hyphen инварианты корректно делегированы в `normalizeTenantDomain`; обхода reserved через edge ZWSP нет.

## Сводка severity

| Severity | Count |
|----------|------:|
| критическая | 0 |
| высокая | 0 |
| средняя | 0 |
| низкая | 1 |
| info | 0 |
