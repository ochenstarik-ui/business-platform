# Post-merge audit — grok — cba12f42

- **Аналитик:** grok
- **Диапазон:** `529dd1f4497c1789349026ccafa1bceb91784cba..cba12f42bb022ee84bb6429ddf6e0b31499c2401`
- **Короткий SHA:** `cba12f42`
- **Merge tip:** cba12f4 — Merge PR #407 refactor(api): один разбор Accept-Language (FND-API-39); в диапазоне также #405 FND-CORE-20 password policy и #406 park FND-DB-20
- **Объём diff:** `apps/api/src/accept-language.ts`; тесты `accept-language` / `locale-negotiation`; `packages/core/src/password-policy.ts` + export в `index.ts` + `password-policy.test.ts`; pair/agent docs (FND-API-39/40, FND-CORE-20, FND-DB-20)
- **Дата:** 2026-09-15 (UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` в worktree `/home/box/krona/wt-grok-analyst`; логическая проба overrides `minLength`/`maxLength` (`NaN`/отрицательные); просмотр call sites `checkPasswordPolicy` / `negotiateLocale`. Сканеры в этом тике не гонялись.

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Низкая — overrides политики пароля принимают любой `number`, включая `NaN` и отрицательные

**Суть:** `checkPasswordPolicy` выбирает `minLength`/`maxLength` проверкой `typeof … === 'number'`. В JavaScript `typeof NaN === 'number'`, а сравнения `length < NaN` / `length > NaN` всегда ложны — длина фактически не проверяется. Отрицательный `minLength` тоже отключает `too_short`. Остальные boolean-флаги при битых значениях падают на DEFAULT (строже), но длина — нет.
**Место:** `packages/core/src/password-policy.ts` ~72–80, ~140–145
**Сценарий отказа:** будущий caller передаёт `policy: { minLength: Number(req.body.min) }` или конфиг с `NaN`/опечаткой → короткие пароли проходят без `too_short`/`too_long`, хотя DEFAULT 12…200. Сейчас call site в `apps/**` нет (только export) — риск отложенный, но API поверхности уже публичный из `@krona/core`.
**Уверенность:** подтверждено (логика `typeof` + проба `NaN`/`-1`)
**Severity:** низкая

### 2. Низкая — нет раннего обрыва на сверхдлинном пароле до полного прохода

**Суть:** Цикл по code points всегда проходит всю строку, собирая классы символов, и только потом выставляет `too_long`. При `maxLength: 200` по умолчанию злоумышленник может подать мегабайты в будущий HTTP-handler и заставить CPU пройти весь буфер до отказа.
**Место:** `packages/core/src/password-policy.ts` ~99–119, ~143–145
**Сценарий отказа:** регистрация/смена пароля без лимита размера body → `checkPasswordPolicy('a'.repeat(2e6), …)` отрабатывает полный скан (~десятки мс на 2e6, линейно растёт) вместо мгновенного `too_long` после `maxLength+1`.
**Уверенность:** подтверждено (код + замер итерации 2e6)
**Severity:** низкая (пока функция не на горячем публичном пути; при wiring без лимита body — поднять)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, `parseFloat`/`toFixed`/`number` на money-путях. Только locale header parse и password policy.

### Изоляция арендаторов / RLS / SQL / секреты

- SQL, RLS, tenant filters, session handlers в diff нет.
- Секретов/токенов в добавленных файлах нет. Тест «password never recorded in output» проверяет, что `path`/`reason`/JSON issues не содержат plaintext пароля — ок для библиотеки.
- `checkPasswordPolicy` пока только экспортируется из `packages/core`; в `apps/api` callers нет — поверхность заявлена (FND-CORE-20), wiring в auth ещё впереди.

### XSS / отражение

- `negotiateLocale` возвращает строку из `options.supported` (или канонический fallback из того же списка), не сырой tag из заголовка — отражения attacker-controlled Accept-Language в ответ через этот helper нет.
- HTML/шаблоны в diff не добавлялись.

### Локали / хост TZ

- Разбор `q` через `Number(...)` (locale-independent для plain decimals). Сравнение тегов через `toLowerCase()` / `getPrimarySubtag`, не `toLocaleLowerCase` — от пояса/локали хоста не зависит.
- Рефакторинг FND-API-39: общий `parseAllAcceptLanguageRanges` кормит и `parseAcceptLanguage` (фильтр `q > 0`), и `negotiateLocale` (нужны `q === 0` для reject) — дублирующий второй проход убран; семантика q=0 / duplicate tags / fallback casing покрыта новыми тестами.

### Accept-Language регрессии

- После объединения парсеров `parseAcceptLanguage` по-прежнему всегда `ok(...)` (err-путь не использовался и раньше).
- Invalid `q` (напр. `abc`) по-прежнему даёт `1` — поведение до merge, этим диффом не ухудшено.
- Тесты FND-API-39 на q=0-only, дубликаты весов, casing fallback — с конкретными expected value, не «просто ok».

### Вакуумные тесты

- В новых блоках нет `skip` / `it.fails` / пустых `catch`.
- `password-policy.test.ts` — плотные точные `toEqual` по reasons/order, Unicode length, identity, privacy.
- В locale/accept-language после `expect(isOk)` стоит `if (result.ok) { expect(value)… }` — сужение типа, не вакуум: при fail падает уже на isOk.

### Гигиена / docs-only в диапазоне

- #406 только паркует FND-DB-20 в backlog pair-2 — кода нет, аудиту нечего ловить.
- Agent done/inbox markdown на FND-API-39/40 / FND-CORE-20 — вне code-risk.

## Сводка severity

| Severity | Count |
|----------|------:|
| критическая | 0 |
| высокая | 0 |
| средняя | 0 |
| низкая | 2 |

## Handoff ревьюеру

1. При следующем wiring парольной политики в API: валидировать `policy` (`Number.isFinite`, целые, `min ≤ max`, нижние границы) и резать body/пароль до `maxLength` (или обрывать цикл после `maxLength+1`).
2. FND-API-39 рефакторинг выглядит корректным; отдельных блокеров по locale merge нет.
3. Код аналитик не менял; PR не открывал — ветка `grok/audit-cba12f42`, файл ниже.
