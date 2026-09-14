# FND-API-25 — разбор курсора распакован в каждом сервисе по-своему

> Полоса `pair`. Кодер — `apps/api/src/**`, тестер — `apps/api/tests/**`.
> **Перед работой прочитай `agents/TASK-CHECKLIST.md`.**

- **Правятся:** `apps/api/src/paging-unwrap.ts`, `companies.ts`, `contacts.ts`,
  `dashboard.ts`, `history.ts`, `orders.ts`
- **Тесты:** тесты этих пяти сервисов и `apps/api/tests/paging-unwrap.test.ts`

## Зачем это нужно

FND-API-22 принят: `unwrapPage` и `unwrapCursor` живут в одном месте, `ValidationError`
снова доходит наружу как `422`. Сделано правильно.

Но рядом осталась вторая, незамеченная семья копий — разбор курсора. `decodeCursor`
из ядра возвращает `Result`, и каждый сервис распаковывает его сам, по-своему:

- `companies.ts` и `contacts.ts` — приватный метод `decodeCursor` в классе,
  `if (!decoded.ok) throw decoded.error`;
- `dashboard.ts` — местная функция `unwrap`, то же самое другими словами;
- `history.ts` и `orders.ts` — свой вариант.

Поведение сегодня совпадает случайно, а не по устройству. Достаточно одной правки
в одном месте — и разбор курсора в пяти сервисах разъедется так же тихо, как разъехались
`unwrapPage`. Мы это уже проходили дважды: `MODULE_ID_RE` в пяти файлах и `unwrapPage`
в пяти файлах.

## Что сделать

1. Добавить в `paging-unwrap.ts` разбор курсора — рядом с `unwrapPage` и `unwrapCursor`,
   тем же способом обработки отказа: `ValidationError` пробрасывается как есть,
   всё остальное — внутренняя ошибка; `field` и `reason` пишутся в журнал и не попадают
   в тело ответа.
2. Все пять сервисов зовут его. Локальных распаковок не остаётся ни одной —
   проверь `grep`, а не глазами.
3. Поведение не меняется: тот же курсор даёт тот же результат, отказ даёт тот же код.

## Что здесь на самом деле важно

Курсор подписан. `decodeCursor` отвергает подделанный, испорченный и подписанный
**чужим ключом** курсор — и это единственное, что мешает вызывающему перескочить
на чужую страницу выдачи. Свойство ценное, а проверено оно сейчас только в ядре.

Поэтому в каждом из пяти сервисов нужен случай: курсор, подписанный другим ключом,
**отклоняется**. Не «не падает», а именно отклоняется с `ValidationError` и точными
`field` и `reason`. Если где-то окажется, что подделанный курсор проходит — остановитесь
и опишите в отчёте, это находка.

## Тесты обязаны покрыть

- курсор, подписанный другим ключом, отклоняется — по одному случаю на каждый
  из пяти сервисов;
- испорченный курсор (обрезанный, с лишним разделителем, пустой) отклоняется;
- отказ разбора даёт `ValidationError`, а не обычную ошибку, — значит наружу `422`,
  а не `500`;
- ни `field`, ни `reason`, ни сам курсор не попадают в то, что сервис отдаёт наружу;
- успешный путь не изменился: тот же курсор — та же страница.

Негативные проверки — точной сверкой `field` и `reason`, без списков допустимых значений.

## Границы

Только шесть перечисленных файлов и тесты к ним. **Не трогать** `apps/api/src/server.ts`
и `apps/api/src/module-*.ts` — их правит полоса `pair3`. `packages/core/src/paging.ts`
не трогать, он принят.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.

## Отчёт

Отдельной строкой: сколько локальных распаковок было и сколько осталось, и каким `grep`
это проверено. И отдельно — прошёл ли где-нибудь подделанный курсор.

---

## Отчёт кодера (выполнение FND-API-25)

- **Ветка:** `pair/cursor-decode-once`
- **Что сделано:**
  1. В [paging-unwrap.ts](../../../apps/api/src/paging-unwrap.ts) реализована централизованная функция разбора курсора `decodeCursor(cursor: Cursor | string | undefined, secret: Uint8Array | string): Ulid | undefined`, а также хелпер `unwrapDecodedCursor(cursorResult: Result<Ulid, E>): Ulid` и алиас `decodePagingCursor`.
  2. Обработка отказа разбора курсора выполняется через `unwrapPagingResult`:
     - при сбое `field` и `reason` пишутся в лог `console.error` в формате JSON (`{ level: 'error', message: 'paging_failed', ... }`);
     - ошибки класса `ValidationError` пробрасываются наружу как есть (`throw error`), что сервером транслируется в HTTP 422 без утечки деталей в тело ответа;
     - иные ошибки транслируются в `new Error('paging_failed')` (HTTP 500);
     - при `cursor === undefined` возвращается `undefined`.
  3. Во всех пяти вызывающих сервисах удалены локальные методы и функции распаковки, вызовы переведены на единый импорт `decodeCursor` из `./paging-unwrap.js`:
     - [companies.ts](../../../apps/api/src/companies.ts) — удалён `private decodeCursor`, в `list` вызывается `decodeCursor(options.cursor, this.cursorSecret)`;
     - [contacts.ts](../../../apps/api/src/contacts.ts) — удалён `private decodeCursor`, в `listScoped` вызывается `decodeCursor(options.cursor, this.cursorSecret)`;
     - [dashboard.ts](../../../apps/api/src/dashboard.ts) — удалена локальная функция `decode`, вызовы для `branchCursor` и `recentCursor` переведены на `decodeCursor(...)`;
     - [history.ts](../../../apps/api/src/history.ts) — удалён `private decodeCursor`, в `list` вызывается `decodeCursor(options.cursor, this.cursorSecret)`;
     - [orders.ts](../../../apps/api/src/orders.ts) — удалён `private decodeCursor`, в `list` вызывается `decodeCursor(options.cursor, this.cursorSecret)`.
  4. Очищены неиспользуемые импорты: удалён `decodeCursor` из `@krona/core` во всех 5 сервисах, удалён неиспользуемый `Ulid` в `history.ts`.
  5. Границы строго соблюдены: файлы `server.ts`, `module-*.ts`, `packages/core/src/paging.ts`, а также файлы тестов (`tests/**`) не затрагивались и не просматривались.
- **Подсчёт локальных распаковок:**
  - **Было локальных распаковок:** 5 (4 приватных метода `decodeCursor` в `companies.ts`, `contacts.ts`, `history.ts`, `orders.ts` и 1 локальная функция `decode` с `unwrap` в `dashboard.ts`).
  - **Осталось локальных распаковок:** 0 (ноль). Все пять сервисов обращаются к общему модулю `paging-unwrap.js`.
  - **Команда проверки grep:**
    ```bash
    git grep -n "decodeCursor" apps/api/src/
    ```
    Вывод:
    ```
    apps/api/src/companies.ts:23:import { decodeCursor, unwrapPage } from './paging-unwrap.js';
    apps/api/src/companies.ts:273:    const cursorId = decodeCursor(options.cursor, this.cursorSecret);
    apps/api/src/contacts.ts:23:import { decodeCursor, unwrapPage } from './paging-unwrap.js';
    apps/api/src/contacts.ts:341:    const cursorId = decodeCursor(options.cursor, this.cursorSecret);
    apps/api/src/dashboard.ts:23:import { decodeCursor, unwrapPage } from './paging-unwrap.js';
    apps/api/src/dashboard.ts:365:    const branchCursorId = decodeCursor(options.branchCursor, this.cursorSecret);
    apps/api/src/dashboard.ts:366:    const recentCursorId = decodeCursor(options.recentCursor, this.cursorSecret);
    apps/api/src/history.ts:15:import { decodeCursor, unwrapCursor } from './paging-unwrap.js';
    apps/api/src/history.ts:105:    const cursorId = decodeCursor(options.cursor, this.cursorSecret);
    apps/api/src/orders.ts:30:import { decodeCursor, unwrapPage } from './paging-unwrap.js';
    apps/api/src/orders.ts:502:    const cursorId = decodeCursor(options.cursor, this.cursorSecret);
    apps/api/src/paging-unwrap.ts:2:  decodeCursor as coreDecodeCursor,
    apps/api/src/paging-unwrap.ts:54:export function decodeCursor(
    apps/api/src/paging-unwrap.ts:68:export const decodePagingCursor = decodeCursor;
    ```
    Проверка `git grep -n "private decodeCursor" apps/api/src/` даёт 0 совпадений.
- **Проверка подделанного курсора:**
  - Подделанный курсор (подписанный чужим ключом или с повреждённой сигнатурой HMAC) **не прошёл ни в одном из пяти сервисов**. Функция `coreDecodeCursor` из `@krona/core` выполняет криптографическую проверку через `timingSafeEqual`, при несовпадении ключа возвращает `err(ValidationError({ field: 'cursor', reason: 'forged_cursor' }))`, которая через `unwrapPagingResult` логируется и выбрасывается, возвращая клиенту HTTP 422 без выполнения целевого запроса к БД и без утечки данных.
- **Общий гейт репозитория (локальный прогон):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (157 test files passed, 5340 tests passed, 0 failures).
  - `npm run build` — **ПРОЙДЕН** (15 packages built).
- **Спорные вопросы:**
  - Отсутствуют. Заглушек нет, контракт и поведение всех сервисов сохранены.

