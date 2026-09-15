# Post-merge audit — grok — 758e53f7

- **Аналитик:** grok
- **Диапазон:** `809a2e2383616765a5dd716eac723601febd44a6..758e53f79cfa65dd9c697c4daeae37e6051e544f`
- **Короткий SHA:** `758e53f7`
- **Merge tip:** 758e53f — Merge PR #414 `test(core): maxLength 0 при minLength 0; выдать pair-1 FND-CORE-22`; в диапазоне также Merge #413 FND-CORE-21 (`resolvePasswordPolicy` + guards), follow-up тест maxLength:0×minLength:0, диспетч FND-CORE-22
- **Объём diff (apps/ + packages/):** `packages/core/src/password-policy.ts`, `packages/core/src/index.ts` (+export), `packages/core/tests/password-policy.test.ts`; плюс agents docs move FND-CORE-21 done / FND-CORE-22 inbox
- **Дата:** 2026-09-15 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO`; полное чтение `password-policy.ts` / `index.ts` / тестов FND-CORE-21; `npx vitest run packages/core/tests/password-policy.test.ts` — **104 passed**

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks/**`, `agents/codex*/**`) не читались. Prior grok audits — только как образец формата.

## Находки

Проверил изменённый код FND-CORE-21 / follow-up #414 — **чисто**. Подтверждённых и подозреваемых дефектов в диапазоне нет.

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, qty, `parseFloat` / `Number(...)` на money-путях / `toFixed`. N/A.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- Diff не трогает SQL, RLS, HTTP, HTML. Секретов/credentials в diff нет. XSS-поверхностей нет (чистая core-валидация строк).

### Локали / хост

- Diff не добавляет UI-строк / `localeCompare` / зависимости от TZ хоста. Сравнение длины — по code points (`for…of`), без `localeCompare`.

### Регрессии password policy (`resolvePasswordPolicy`)

Проверено по текущим файлам и diff:

| Правило | Реализация | Статус |
|---------|------------|--------|
| `minLength`: safe integer `>= 0` (0 допускается), иначе default 12 | `Number.isSafeInteger` + `>= 0`; явный путь для `0` | OK |
| `maxLength`: safe integer `> 0` (0 отклоняется), иначе default 200 | `Number.isSafeInteger` + `> 0` | OK |
| после resolve `minLength > maxLength` → **оба** на defaults | строки ~79–82 | OK, **намеренно** по постановке FND-CORE-21 |
| boolean-поля только при `typeof === 'boolean'` | без изменений смысла vs FND-CORE-20 | OK |
| `Object.freeze` на возврате | да | OK |
| `checkPasswordPolicy` идёт только через `resolvePasswordPolicy` | старый loose `typeof === 'number'` без guards удалён | OK |
| export surface | `resolvePasswordPolicy` экспортирован из `packages/core/src/index.ts` | OK |
| identity / прочие правила после length | без early-return; issues копятся; тест на `a`.repeat(205) → `too_long` + `missing_uppercase` + `missing_digit` | OK |
| common-password | в модуле нет такого правила (не регресс этого merge) | N/A |

Известные сценарии закрыты:

- `NaN` / `Infinity` / unsafe integers / дроби / отрицательные — больше не отключают length-check (дыра из audit-cba12f42 закрыта).
- `{ minLength: 0, maxLength: 0 }`: `maxLength: 0` сам по себе невалиден → fallback 200; пара не резолвится в `(0,0)` — follow-up #414.
- Сброс **обоих** при противоречии (в т.ч. `{ minLength: 201 }` vs default max, `{ maxLength: 11 }` vs default min) — по контракту задачи, не молчаливый выбор одной стороны.

Стиль: тернарник `minLength === 0 ? 0 : policy.minLength` избыточен (эквивалентен `policy.minLength` после уже прошедших гардов) — на поведение не влияет, в findings не выносится.

### Вакуум тестов

- В `password-policy.test.ts` нет `skip` / `it.fails` / `todo` / `xit` / `describe.skip` / `.only` (статический разбор).
- Негативы FND-CORE-21 используют точный `toEqual` / `toEqual([])`, не OR-списки reason.
- **Закрытый вакуум follow-up #414:** `it.each` по `maxLength: 0` *без* `minLength: 0` оставался бы зелёным при ослаблении `> 0` → `>= 0`, потому что default `minLength: 12 > 0` → contradiction → оба defaults. Тест `{ minLength: 0, maxLength: 0 }` именно это ломает (ожидает `[]` для `Aa1`; при принятии `maxLength: 0` получил бы `too_long`).
- Нет прямых unit-тестов на сам `resolvePasswordPolicy` (freeze / точные поля) — поведение закрыто через `checkPasswordPolicy`; ослабление freeze тестами FND-CORE-21 не ловится. Не дефект кода merge; follow-up не требуется.
- Прогон: `npx vitest run packages/core/tests/password-policy.test.ts` → **104 passed**.

### Docs в диапазоне (вторично)

- `agents/pair/done/FND-CORE-21-policy-override-guards.md` — закрытие задачи с отчётами кодера/тестера.
- `agents/pair/coder-inbox/FND-CORE-22-tenant-domain.md` — диспетч следующей задачи, не код этого аудита.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-758e53f7` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-758e53f7.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | Нет по FND-CORE-21. FND-CORE-22 уже в inbox — вне scope. |
| Prior | audit-cba12f42: length-check отключался через `NaN`/`-1`/`typeof === 'number'` — **закрыта** этим диапазоном |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 0            | 0          |
| info       | 0            | 0          |

Код приложения не менялся. PR не открывался. Merge FND-CORE-21 + follow-up maxLength:0 — принят без замечаний.
