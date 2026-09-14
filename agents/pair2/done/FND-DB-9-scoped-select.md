# FND-DB-9 — buildScopedSelectQuery: выборку без арендатора собрать нельзя

> Полоса `pair2`. Пакет `packages/db` — ваш на эту задачу.
> Кодер — `packages/db/src/**`, тестер — `packages/db/tests/**`.
> Импорты только через `@krona/core`.

- **Новый файл:** `packages/db/src/scoped-select.ts`
- **Тесты:** `packages/db/tests/scoped-select.test.ts` (пишет тестер)

Второй слой поверх принятой FND-DB-8. В задании на неё я написал прямо: «отдельная функция,
которую надо не забыть позвать, сама по себе ничего не гарантирует… принуждение к её
использованию на уровне сборки запроса будет отдельной задачей». Это она.

## Зачем это нужно

`buildTenantScope` существует, но `buildSelectQuery` о нём не знает. Значит забыть арендатора
по-прежнему можно — просто вызвав обычную выборку. Ничто в типах не мешает.

Задача — сделать так, чтобы **невозможно было собрать выборку и не указать арендатора**.
Не «нужно не забыть», а «нельзя не указать»: обязательное поле в описании, без которого
функция не вызывается и код не компилируется.

Разница принципиальная. Проверка, которую можно обойти, защищает ровно до первого спешащего
разработчика; ограничение, встроенное в тип, не обходится по невнимательности.

## Сигнатура (кодер публикует первым коммитом)

```ts
import { type Result, ValidationError } from '@krona/core';
import { type SortSpec } from './order-by.js';

export interface ScopedSelectSpec {
  readonly table: string;
  readonly columns: readonly string[];
  readonly allowedColumns: readonly string[];
  /** ОБЯЗАТЕЛЬНО. Колонка арендатора; значение подставляется первым параметром. */
  readonly tenantColumn: string;
  readonly whereEquals?: readonly string[];
  readonly orderBy?: readonly SortSpec[];
  readonly limit?: number;
  readonly offset?: number;
}

export interface ScopedSelect {
  readonly sql: string;
  /** Порядок параметров: сначала арендатор, затем whereEquals. */
  readonly parameterOrder: readonly string[];
}

export function buildScopedSelectQuery(spec: unknown): Result<ScopedSelect, ValidationError>;
```

`tenantColumn` **не необязательное поле**. В этом вся задача.

## Требования (тестер проверяет их по этому тексту)

1. Собирать из принятых кирпичей: `buildTenantScope` из `./tenant-scope.js` для условия
   арендатора, `buildSelectQuery` из `./select-query.js` либо его составные части для
   остального. Своей сборки SQL с нуля не писать — иначе появится второй способ строить
   выборку, и правило «арендатор обязателен» будет действовать только в одном из них.
2. `spec` не объект или массив → `err({field:'spec', reason:'invalid_type'})`.
3. `tenantColumn` отсутствует, не строка или пустая →
   `{field:'tenantColumn', reason:'required'}`. Отдельная причина, не общая `invalid_type`:
   это самая частая ошибка, и она должна называться своим именем.
4. `tenantColumn` обязана входить в `allowedColumns`, иначе `column_not_allowed`.
5. `tenantColumn` **не может** одновременно присутствовать в `whereEquals` →
   `{field:'whereEquals', reason:'tenant_column_duplicated'}`. Два условия по одной колонке
   означают, что вызывающий сам фильтрует по арендатору, и одно из значений окажется чужим.
6. Условие арендатора идёт **первым** в `WHERE` и получает плейсхолдер `$1`. Остальные условия
   нумеруются следом. `parameterOrder` начинается с `tenantColumn` и продолжается `whereEquals`
   в исходном порядке — это инвариант, обязательный к отдельной проверке.
7. `WHERE` присутствует **всегда**, даже когда `whereEquals` пуст: арендатор — не опция.
8. Остальные правила наследуются от `buildSelectQuery`: колонки только из `allowedColumns`,
   имена через экранирование, значения только плейсхолдерами, сортировка и постраничность
   как были. Существующее поведение не менять.
9. Ошибка содержит только `{field, reason}` — без имени колонки и без значения.
10. Результат заморожен, вход не мутируется, `throw` нет — только `Result`.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.

Тесты обязаны бить по веткам отказа: `tenantColumn` отсутствует, пустой, не строка, вне
`allowedColumns`, продублирован в `whereEquals`; `WHERE` есть при пустом `whereEquals`;
нумерация плейсхолдеров при нуле, одном и двух дополнительных условиях; `parameterOrder`
начинается с арендатора; сортировка и постраничность не съехали; результат заморожен.

Отдельный тест-инвариант: **в собранном SQL нет ни одного пути, где отсутствует условие по
`tenantColumn`** — проверить на всех сочетаниях необязательных полей.

## Границы

Только `packages/db/src/scoped-select.ts` плюс экспорт из `packages/db/src/index.ts` и тесты.
`select-query.ts`, `tenant-scope.ts`, `where-equals.ts` **не менять** — они приняты
и переиспользуются как есть. Ветка `pair2/scoped-select`.

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/scoped-select`
- **Что сделано:**
  1. **Поверхность (первый коммит):**
     - Опубликованы интерфейсы `ScopedSelectSpec`, `ScopedSelect` и сигнатура `buildScopedSelectQuery(spec: unknown): Result<ScopedSelect, ValidationError>`.
     - Функция и типы экспортированы из `packages/db/src/index.ts`.
     - Опубликован первый коммит поверхностных сигнатур в ветку `pair2/scoped-select` и отправлен в remote `origin` как сигнал тестировщику.
  2. **Реализация (оркестрация Flash + Gemini Pro):**
     - Черновик реализации подготовлен моделью Flash (high), проверка краевых случаев, инвариантов и доработка проведены Gemini Pro (high).
     - Построение собрано из принятых кирпичей: `buildTenantScope` из `./tenant-scope.js` для условия арендатора и `buildSelectQuery` из `./select-query.js` для выборки, колонок, таблиц, сортировки и постраничности.
     - Валидация `spec`: если не объект или массив → `err(new ValidationError({ field: 'spec', reason: 'invalid_type' }))`.
     - Валидация `tenantColumn`: обязательное поле, если отсутствует, не строка или пустая (включая пробелы) → `err(new ValidationError({ field: 'tenantColumn', reason: 'required' }))`.
     - Валидация `allowedColumns`: `tenantColumn` обязана входить в `allowedColumns`, иначе `err(new ValidationError({ field: 'tenantColumn', reason: 'column_not_allowed' }))`.
     - Валидация `whereEquals`: если определено, но не массив → `err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }))`; если содержит `tenantColumn` → `err(new ValidationError({ field: 'whereEquals', reason: 'tenant_column_duplicated' }))`.
     - Условие арендатора гарантированно идёт первым в `WHERE` и получает плейсхолдер `$1`. Последующие условия нумеруются следом (`$2`, `$3`, ...).
     - `parameterOrder` начинается с `tenantColumn`, за которым следуют колонки из `whereEquals` в исходном порядке.
     - `WHERE` всегда присутствует в результирующем SQL даже при отсутствии или пустом `whereEquals`.
     - Ошибки содержат строго `{ field, reason }` без отражения значений или имён колонок.
     - Результат `ScopedSelect` и массив `parameterOrder` заморожены через `Object.freeze`. Входные параметры не мутируются. `throw` отсутствует, возврат только через `Result`.
     - Денежные/количественные величины отсутствуют, строковых зависимостей от локали/таймзоны хоста нет.
  3. **Локальный гейт:**
     - `npm run lint` — зелёный (0 ошибок).
     - `npm run typecheck` — зелёный (0 ошибок).
     - `npm test` — зелёный (144 файла прошли, 1 skipped; 4354 теста прошли, 1 skipped, 0 падений).
     - `npm run build` — зелёный (все 15 пакетов собраны успешно через Turbo).
  4. **Границы ролей:**
     - Изменения производились строго в `packages/db/src/**` (`scoped-select.ts`, `index.ts`).
     - Файлы тестов не модифицировались и не просматривались.

- **Спорные моменты:**
  - Отсутствуют. Все требования спецификации FND-DB-9 выполнены в полном объёме.

