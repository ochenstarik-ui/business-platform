# FND-CORE-11 — пятнадцать экспортов ядра не упомянуты в тестах ни разу

> Исполнитель — `grok` (соло). Ветка `grok/uncovered-exports`.
> **Перед работой прочитай `agents/TASK-CHECKLIST.md`.**

- **Правятся:** файлы тестов в `packages/core/tests/**`
- **`packages/core/src/**` не трогать.** Причина — та же, что в FND-CORE-10, и она ниже.

## Что найдено

Я сверил список экспортируемых функций `packages/core/src/*.ts` с упоминаниями в
`packages/core/tests/`. Эти пятнадцать не встречаются в тестах **ни разу** — ни по имени,
ни через реэкспорт:

| Файл | Функции |
|---|---|
| `time-scheduling.ts` | `workIntervalOnDate`, `intervalFromInstants`, `intervalDurationMs`, `isEmptyInterval`, `localDatesEqual`, `compareLocalDate` |
| `audit-trail.ts` | `sortAuditEvents`, `extractFieldChanges`, `fieldPresenceEquals` |
| `money-ops.ts` | `roundMoney`, `validateRational` |
| `money.ts` | `parseCurrencyCode` |
| `inventory.ts` | `parseUnitCode` |
| `identity.ts` | `normalizeName` |
| `outbox.ts` | `validateRetryPolicy` |

Оговорка, чтобы ты не потратил время зря: «не упомянуты» не значит «не исполняются» —
часть из них зовётся изнутри других функций, и те покрыты. Но собственный договор этих
функций не закреплён ничем: границы входа, форма отказа, поведение на краю никем не
проверяются, и менять их можно как угодно, тесты останутся зелёными.

## Что сделать

Написать тесты на каждую из пятнадцати. Не «по одному вызову на функцию для галочки»,
а по договору: нормальный вход, границы, отказ.

Особое внимание — три места, где у нас уже были находки:

1. **Порядок.** `sortAuditEvents` и `compareLocalDate` — сравнение обязано идти через
   `<` / `>`, а не через `localeCompare`: локаль меняет порядок между машинами.
   Если увидишь `localeCompare` в `src` — **не правь**, опиши в отчёте.
   Проверь устойчивость: равные ключи не должны менять относительный порядок.
2. **Деньги.** `roundMoney`, `validateRational`, `parseCurrencyCode` — только целые
   минорные единицы и `bigint`. Ни `Number`, ни `parseFloat`, ни `toFixed`.
   Обязательно случай выше `Number.MAX_SAFE_INTEGER`: именно там подмена на `number`
   перестаёт быть незаметной.
3. **Разбор кодов.** `parseCurrencyCode`, `parseUnitCode`, `normalizeName` — вход
   недоверенный. Пустая строка, пробелы, другой регистр, буквы за пределами латиницы,
   слишком длинный вход, `__proto__` как значение. Ключи вида `__proto__` подавать
   через `JSON.parse`, а не литералом объекта.

Негативные проверки — точной сверкой `field` и `reason`, как в FND-CORE-10. Без списков
допустимых значений, без одного `toThrow(ValidationError)` на весь случай.

## Главное правило — то же, что в прошлый раз

**Ожидание пишется из договора, а не из того, что вернул код.** Сначала формулируешь,
что функция ДОЛЖНА сделать на этом входе, потом запускаешь.

Расхождение — находка, а не помеха:

- `src/` не править, даже если очевидно как;
- ожидание под факт не подгонять;
- чтобы ветка осталась зелёной, для этого одного случая оставь проверку послабее
  с комментарием `// FND-CORE-11: расхождение, см. отчёт`;
- случай описать в отчёте: файл, вход, что ожидал, что получил, почему считаешь
  ожидание верным.

В прошлый раз расхождений не нашлось, и это был честный результат. Здесь функции
никогда не проверялись напрямую — вероятность найти настоящий дефект заметно выше.
Найдёшь — это лучший исход задачи, а не срыв.

## Границы

Только `packages/core/tests/**`. Не трогать:
- `packages/core/src/**` — ничего;
- `packages/core/tests/paging.test.ts` и `access-paging.test.ts` — их правит полоса `pair`;
- `agents/assignments.yaml`.

Новые файлы тестов называй по имени модуля, например `time-scheduling.test.ts`.
Где для модуля файл уже есть (`money-rounding.test.ts` для `money-ops.ts`) — дополняй его,
не заводи второй.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.

## Отчёт

- сколько проверок добавлено, по функциям;
- перечень расхождений по форме выше, либо явное «расхождений нет»;
- отдельно: функции, договор которых не удалось однозначно вывести из кода и комментариев.
  Это не твоя недоработка, а признак того, что функцию писали без описания — такие
  я разберу отдельно.

Файл задачи перенеси в `agents/grok/done/`, из inbox убери сам. PR не открывай — приму сам.


---

## Отчёт исполнителя (grok)

- **Ветка:** `grok/uncovered-exports`
- **Состояние:** `in_review`
- **PR:** не открывал (по протоколу)
- **Доска:** `agents/assignments.yaml` не трогал (FND inbox-only)
- **`packages/core/src/**`:** не трогал

### Сколько проверок добавлено (по функциям)

Считаются отдельные `expect(...)` / негативные пары `field`+`reason` в новых блоках FND-CORE-11.

| Функция | Файл теста | Проверок (≈) | Комментарий |
|---------|------------|--------------|-------------|
| `compareLocalDate` | `time-scheduling.test.ts` | **7** | порядок year/month/day через `<`/`>`; равенство |
| `localDatesEqual` | `time-scheduling.test.ts` | **4** | true только при полном совпадении |
| `isEmptyInterval` | `time-scheduling.test.ts` | **3** | empty / degenerate / range |
| `intervalDurationMs` | `time-scheduling.test.ts` | **3** | range length; 0 для empty/degenerate |
| `intervalFromInstants` | `time-scheduling.test.ts` | **6** | happy range; degenerate; `range`/`start_after_end` |
| `workIntervalOnDate` | `time-scheduling.test.ts` | **10** | weekend empty; holiday; Mon 09–18; transfer |
| `fieldPresenceEquals` | `audit-trail.test.ts` | **12** | absent; Object.is (NaN/−0); deep JSON canonicalize |
| `extractFieldChanges` | `audit-trail.test.ts` | **22** | missing→[]; not_array; from/to; legacy; empty field; incomplete pair; invalid change |
| `sortAuditEvents` | `audit-trail.test.ts` | **6** | occurredAt+id через `<`/`>`; stable equal keys; no mutate |
| `validateRational` | `money-rounding.test.ts` | **9** | happy + huge bigint; zero/neg numerator; den≤0 → `rate.denominator`/`non_positive_denominator` |
| `roundMoney` | `money-rounding.test.ts` | **18** | modes; >MAX_SAFE_INTEGER bigint; `factorDenom`/`non_positive_factor`; invalid mode |
| `parseCurrencyCode` | `money-parse.test.ts` | **16** | A-Z{3}; empty/ws/case/non-Latin/long; `__proto__` via JSON.parse |
| `parseUnitCode` | `inventory.test.ts` | **12** | as-is; empty_unit; long/`__proto__`; non-string |
| `normalizeName` | `identity-matching.test.ts` | **10** | trim/lower/collapse; empty; Cyrillic/long; `__proto__` JSON |
| `validateRetryPolicy` | `outbox.test.ts` | **20** | happy+bounds; base/max/attempts/jitter exact field+reason |
| **Итого** | 7 файлов | **≈158** | новых `it`-кейсов: 49 (5211 passed vs ~5162 до задачи) |

### Расхождения

**Расхождений нет.** Все ожидания, сформулированные из JSDoc/контракта в `src` (READ ONLY) до прогона, совпали с фактом. Слабые проверки с комментарием `// FND-CORE-11: расхождение, см. отчёт` не понадобились.

Отдельно по порядку: `compareLocalDate` и `sortAuditEvents` / `compareEvents` сравнивают через `<` / `>`, **не** через `localeCompare` — дефекта locale в этих местах нет.

### Функции с неоднозначным договором

**Нет критичных.** Для всех пятнадцати договор выводится из сигнатур, JSDoc и тел валидации (`field`/`reason`). Замечания низкой тяжести (не расхождения):

1. **`parseUnitCode`** — отклоняет только пустую/пробельную строку; регистр, не-латиница, длина и `__proto__` принимаются as-is (без нормализации/trim значения). Это следует из кода, но в комментарии к `UnitCode` не сказано явно про «accept anything non-empty».
2. **`normalizeName`** — нет `Result`/ошибок: любой string → string; отказ не моделируется.
3. **`validateRational`** — проверяет только `denominator > 0`; отрицательный numerator допускается на этом уровне (отсекается выше в tax/FX).

### Гейт (проверено)

- `npm run lint` — ок
- `npm run typecheck` — ок
- `npm test` — 5211 passed, 1 skipped (155 files passed | 1 skipped)
- `npm run build` — ок (turbo 15/15)
