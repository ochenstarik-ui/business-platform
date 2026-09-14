# FND-CORE-7 — ключ партиции никто не строит одинаково

> Исполнитель — **grok (кодер)**. Соло-задача: реализация и тесты твои.
> Пакет `packages/core`. Файлы цепочки `entity-*` — первой пары, их не трогай.

- **Новый файл:** `packages/core/src/partition.ts`
- **Тесты:** `packages/core/tests/partition.test.ts`

## Что не так

`partitionKey(value)` в `outbox.ts` принимает готовую строку и помечает её типом. Как эту
строку составить — не сказано нигде: ни функции, ни правила, ни даже комментария.

Ты сам построил на партициях всё остальное: `comparePartitionOrder`,
`canDeliverInPartitionOrder`, блокировку партиции в `selectDeliveryBatch`, флаг нарушения
порядка при возврате отравленных. Все эти гарантии держатся на одном допущении — **два
события об одной и той же сущности попадают в одну партицию**.

Допущение ничем не защищено. Один производитель соберёт ключ как `tenant:contact:01J...`,
другой как `contact:01J...`, третий добавит имя модуля. События об одном контакте разъедутся
по трём партициям, и порядок между ними перестанет соблюдаться. Причём **молча**: каждая
партиция по отдельности упорядочена, все проверки зелёные, а получатель видит «изменено»
раньше «создано» и не понимает, почему.

Это тот случай, когда отсутствие функции опаснее плохой функции: плохую заметят, отсутствие —
нет.

## Сигнатура (публикуй первым коммитом)

```ts
import { type Result, ValidationError } from '@krona/core';
import { type PartitionKey } from './outbox.js';

export interface PartitionParts {
  /** Идентификатор арендатора. */
  readonly tenantId: string;
  /** Тип агрегата: 'contact', 'order', 'invoice'. */
  readonly aggregateType: string;
  /** Идентификатор агрегата, обычно ULID. */
  readonly aggregateId: string;
}

export function derivePartitionKey(parts: unknown): Result<PartitionKey, ValidationError>;

/** Разбор ключа обратно — для диагностики и панели. */
export function parsePartitionKey(key: unknown): Result<PartitionParts, ValidationError>;
```

## Требования

1. Формат ключа: три части через двоеточие — `<tenantId>:<aggregateType>:<aggregateId>`.
   Разделитель выбран так, чтобы ключ оставался читаемым в логах: оператор, глядя на очередь,
   должен понимать, чьи события стоят.
2. Каждая часть: непустая строка без пробелов по краям, длиной не более 128 символов,
   из набора `[A-Za-z0-9_.-]`. **Двоеточие внутри частей запрещено** — иначе разбор обратно
   станет неоднозначным, и `parsePartitionKey` вернёт не то, что было на входе.
   Нарушение → `{field:'tenantId'|'aggregateType'|'aggregateId', reason:'invalid_value'}`.
3. `parts` не объект или массив → `{field:'parts', reason:'invalid_type'}`.
4. `aggregateType` дополнительно приводится к нижнему регистру **при сборке**: `Contact`
   и `contact` — один и тот же тип, и разный регистр не должен разводить события по разным
   партициям. Это единственное преобразование входа; остальные части идут как есть, потому что
   идентификаторы регистрозависимы.
5. `parsePartitionKey`: строка не из трёх частей, любая часть пуста или не проходит проверку
   набора символов → `{field:'key', reason:'invalid_format'}`. Успешный разбор возвращает
   ровно те части, что были собраны, — на это отдельный тест: собрать и разобрать обратно.
6. Результат `derivePartitionKey` — значение типа `PartitionKey` из `outbox.ts`,
   полученное **через существующий `partitionKey()`**, а не приведением типа. Если существующая
   функция отвергает строку, эту ошибку возвращаем как есть: две разные проверки одного
   значения разойдутся, а одна — нет.
7. Обе функции чистые: ни времени, ни локали, ни состояния. Вход не мутируется, `throw` нет —
   только `Result`. Ошибки содержат только `{field, reason}`, без значений: идентификатор
   арендатора в логах платформы не нужен.
8. `outbox.ts` **не менять**: задача добавляет правило поверх существующего типа,
   а не переписывает его.

## Тесты

- каждая часть: пустая, с пробелами по краям, длиннее 128, с двоеточием внутри,
  с запрещённым символом, не строка;
- `parts` не объект, массив, `null`;
- `Contact` и `contact` дают **один и тот же** ключ — ключевой тест задачи;
- идентификаторы регистрозависимы: `01ABC` и `01abc` дают **разные** ключи;
- сборка и обратный разбор возвращают исходные части;
- `parsePartitionKey` на строке с двумя частями, с четырьмя, с пустой частью, не строке;
- два вызова с одинаковым входом дают идентичный результат;
- ошибка `partitionKey()` из `outbox.ts` пробрасывается как есть.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.

## Про доску задач

`agents/assignments.yaml` не трогай — задачи фундамента там не регистрируются, в шапке доски
это теперь написано явно.

## Отчёт

Перенеси файл в `agents/grok/done/` с отчётом, **из inbox убери сам**.
Ветка `grok/derive-partition`.

---

## Report (grok)

**Status:** complete  
**Branch:** `grok/derive-partition` (pushed to origin; no PR)  
**Latest commit author:** grok <grok@krona.local>

### What was done

Implemented canonical partition-key construction/parsing in `packages/core`:

- `derivePartitionKey(parts)` validates a plain object with `tenantId`, `aggregateType`, `aggregateId` (non-empty, no edge whitespace, ≤128, charset `[A-Za-z0-9_.-]`), lowercases `aggregateType` on assembly only, and obtains `PartitionKey` via existing `partitionKey()` from `outbox.ts` (ValidationError from that call is returned as-is).
- `parsePartitionKey(key)` splits on `:` into exactly three valid parts or returns `{field:'key', reason:'invalid_format'}`.
- Exported `derivePartitionKey`, `parsePartitionKey`, `PartitionParts` from `packages/core/src/index.ts`.
- Did **not** modify `outbox.ts`, entity-\* files, or `agents/assignments.yaml`.

### Files touched

- `packages/core/src/partition.ts` (new)
- `packages/core/tests/partition.test.ts` (new)
- `packages/core/src/index.ts` (exports)
- `agents/grok/inbox/FND-CORE-7-derive-partition.md` → removed
- `agents/grok/done/FND-CORE-7-derive-partition.md` (this file)

### Gate results (repo root)

| Command | Result |
|---------|--------|
| `npm run lint` | exit 0 |
| `npm run typecheck` | exit 0 (`tsc --build`) |
| `npm test` | exit 0 — 153 passed / 1 skipped files; **4879 passed** / 1 skipped tests (incl. 39 partition tests) |
| `npm run build` | exit 0 — turbo 15/15 packages successful |

### Commits on branch (`main..HEAD`)

```
83de3dd chore(agents): refresh FND-CORE-7 report commit list
78d0367 chore(agents): move FND-CORE-7 to done with report
08f17eb fix(core): drop unused PART_FIELDS const in partition.ts
eeba508 feat(core): implement derivePartitionKey and parsePartitionKey
3a04a6a feat(core): publish derivePartitionKey / parsePartitionKey signatures
```

Full hashes:

```
83de3dd7328ae4d4bdd74e36b04d53dbb9a8cbf6
78d0367f9e8ade6d3b9afbf2bb0a9aa4b7d677f9
08f17eb50f696cc8415588e353141e88bb2e3649
eeba5081be3aa47325a4046340280e7fc21804cc
3a04a6a941ead411aaee5646b647a9b063928f17
```

*(Plus the subsequent commit that refreshes this list to include itself; tip is branch HEAD at push.)*

### Notes

- First commit published signatures/stubs only (per task); implementation + tests in follow-up commits; lint fix for unused `PART_FIELDS` const.
- `partitionKey()` rejection propagation covered via `vi.spyOn(Outbox, 'partitionKey')` (normal derive path cannot produce an empty assembled key after part validation).
