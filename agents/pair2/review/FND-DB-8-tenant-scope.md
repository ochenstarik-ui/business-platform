# FND-DB-8 — buildTenantScope: условие принадлежности арендатору

> Полоса `pair2`. Пакет `packages/db` без хозяина — он ваш на эту задачу.
> Кодер — `packages/db/src/**`, тестер — `packages/db/tests/**`.
> Импорты только через `@krona/core`.

- **Новый файл:** `packages/db/src/tenant-scope.ts`
- **Тесты:** `packages/db/tests/tenant-scope.test.ts` (пишет тестер)

## Зачем это нужно

В `packages/db` нет ни одного упоминания арендатора — проверено поиском по всему пакету.
Строители запросов умеют фильтровать, сортировать, считать и листать, но ни один из них
не знает, что данные разных организаций лежат в одних таблицах.

Пока условие по арендатору вписывает вызывающий, оно рано или поздно будет забыто в одном
месте из двадцати. Цена такой забывчивости не «показали лишнее»: это выдача данных чужой
организации — контактов, счетов, переписки. Отличить это от нормальной работы по логам
почти невозможно, потому что запрос формально корректен.

**Честная оговорка о границах задачи.** Отдельная функция, которую надо не забыть позвать,
сама по себе ничего не гарантирует. Она — кирпич; принуждение к её использованию на уровне
сборки запроса будет отдельной задачей после приёмки этой. Не считайте, что после FND-DB-8
проблема закрыта: закрыт только первый её слой.

## Сигнатура (кодер публикует первым коммитом)

```ts
import { type Result, ValidationError } from '@krona/core';

export interface TenantScopeOptions {
  /** Имя колонки арендатора, обычно 'tenant_id'. */
  readonly column: string;
  readonly allowedColumns: readonly string[];
  /** Номер плейсхолдера для значения арендатора, ≥ 1. */
  readonly placeholderStart: number;
}

export interface TenantScope {
  /** Например: "tenant_id" = $1 */
  readonly clause: string;
  /** Всегда 1. */
  readonly parameterCount: number;
}

export function buildTenantScope(options: unknown): Result<TenantScope, ValidationError>;
```

## Требования (тестер проверяет их по этому тексту)

1. Строение — **как у только что принятого `buildKeysetWhere` в соседнем файле**. Прочитайте
   его целиком до первой строки кода: те же проверки, тот же порядок, `quoteIdentifier` для
   имени колонки. Повторяющийся стиль здесь важнее оригинальности: эти файлы читают рядом.
2. `options` не объект или массив → `err({field:'options', reason:'invalid_type'})`.
3. `allowedColumns` не массив, пустой или содержит не-строку →
   `{field:'allowedColumns', reason:'invalid_type'}`.
4. `column` не строка или отсутствует в `allowedColumns` →
   `{field:'column', reason:'column_not_allowed'}`.
5. `placeholderStart` — целое число не меньше 1 (`Number.isSafeInteger`), иначе
   `{field:'placeholderStart', reason:'invalid_value'}`. Дробное, отрицательное, ноль, `NaN`,
   `Infinity`, строка отвергаются **до** любого использования.
6. Сравнение строго `=`. Никаких `IN`, никаких списков арендаторов: запрос обслуживает одного,
   и возможность передать несколько — это возможность случайно передать двух.
7. **Значение арендатора в SQL не попадает вовсе** — только плейсхолдер. Идентификатор
   арендатора приходит из сессии, и его подстановка в текст запроса была бы внедрением SQL
   ровно в том месте, где оно опаснее всего.
8. Ошибка содержит только `{field, reason}` — без имени колонки и без значения.
9. Результат заморожен, вход не мутируется, `throw` нет — только `Result`.
10. `parameterCount` всегда `1`.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.

Тесты обязаны бить по веткам отказа: не объект; массив; `column` вне `allowedColumns`; пустой
`allowedColumns`; `allowedColumns` с не-строкой; `placeholderStart` равный 0, отрицательный,
дробный, `NaN`, `Infinity`, строкой; имя колонки с кавычкой внутри не ломает экранирование;
номер плейсхолдера подставляется переданный, а не всегда `$1`; в `clause` нет ничего, кроме
экранированного имени, оператора и плейсхолдера.

Отдельный тест, который должен падать, если кто-то решит «улучшить» функцию: значение
арендатора никаким способом не попадает в строку `clause`.

## Границы

Только `packages/db/src/tenant-scope.ts` плюс экспорт из `packages/db/src/index.ts` и тесты.
`keyset-where.ts`, `where-equals.ts`, `select-query.ts`, `count-query.ts` **не менять** —
подключение к ним будет отдельной задачей. Ветка `pair2/tenant-scope`.

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/tenant-scope`
- **Что сделано:**
  1. **Поверхность (первый коммит):**
     - Объявлены интерфейсы `TenantScopeOptions`, `TenantScope` и сигнатура функции `buildTenantScope(options: unknown): Result<TenantScope, ValidationError>`.
     - Функция и типы экспортированы из `packages/db/src/index.ts`.
     - Опубликован первый коммит с поверхностью в ветку `pair2/tenant-scope` и отправлен в remote `origin` как сигнал тестировщику.
  2. **Реализация (оркестрация Flash + Gemini Pro):**
     - Черновик подготовлен Flash (high), проверка краевых случаев, инвариантов и чистоты проведена Gemini Pro (high).
     - Строение и порядок проверок воспроизведены строго по аналогии с `buildKeysetWhere`.
     - Валидация входных `options`: не объект или массив → `err(new ValidationError({ field: 'options', reason: 'invalid_type' }))`.
     - Валидация `allowedColumns`: проверяется массив непустой длины, состоящий строго из строк, иначе `err(new ValidationError({ field: 'allowedColumns', reason: 'invalid_type' }))`.
     - Валидация `column`: проверяется тип string и принадлежность к `allowedColumns`, иначе `err(new ValidationError({ field: 'column', reason: 'column_not_allowed' }))`.
     - Имя колонки экранируется через `quoteIdentifier`. Ошибки валидации идентификатора пробрасываются напрямую.
     - Валидация `placeholderStart`: строго безопасное целое число ≥ 1 (`Number.isSafeInteger(opts.placeholderStart) && opts.placeholderStart >= 1`), иначе `err(new ValidationError({ field: 'placeholderStart', reason: 'invalid_value' }))` до любого использования.
     - Условие строго на равенство (`${quoteResult.value} = $${opts.placeholderStart}`). Никаких `IN` и списков.
     - Значение арендатора в SQL не попадает — только плейсхолдер `$N`.
     - `parameterCount` всегда равен `1`.
     - Ошибки содержат строго `{ field, reason }` без пользовательских значений и имен колонок.
     - Результат заморожен через `Object.freeze`. Входные параметры не мутируются.
     - `throw` отсутствует, возврат только через `Result` (`ok`/`err`).
     - Правила по отсутствию `number`/`parseFloat`/`toFixed` на денежном пути соблюдены.
  3. **Локальный гейт:**
     - `npm run lint` — зелёный (0 ошибок).
     - `npm run typecheck` — зелёный (0 ошибок).
     - `npm test` — зелёный (141 сьют прошёл, 1 skipped; 4230 тестов пройдено, 1 skipped, 0 падений).
     - `npm run build` — зелёный (все 15 пакетов монорепозитория успешно собраны через Turbo).
  4. **Границы ролей:**
     - Работал исключительно в `packages/db/src/**` (`tenant-scope.ts`, `index.ts`).
     - Файлы тестов не модифицировались и не просматривались.

- **Спорные моменты:**
  - Отсутствуют. Все требования спецификации FND-DB-8 выполнены в полном объёме.
