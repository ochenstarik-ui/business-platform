# FND-CORE-34 — когда организация считается брошенной

> Полоса `pair` (это pair-1; каталог `agents/pair/`, без цифры).
> Пакет `packages/core`. Ветка: `pair/tenant-inactivity`.
> Кодер — только `packages/core/src/**`, тестировщик — только `packages/core/tests/**`.

## Зачем

Владелец решил 2026-09-15: организация, в которую никто не заходит, удаляется вместе
с данными. Срок зависит от того, платили ли за неё:

- **не платили ни разу — через месяц** бездействия. Это отсекает тех, кто зарегистрировался
  посмотреть и не вернулся;
- **платили — через три месяца**;
- **за неделю до удаления уходит письмо-предупреждение**.

Решение одно, а мест, где оно понадобится, будет много: ночная задача удаления, экран
администратора, письмо-предупреждение, ответ при входе в организацию на грани удаления.
Если каждый посчитает срок сам, кто-то удалит данные раньше письма.

Проверено поиском: `inactive`, `purge`, `retention`, `deleteAfter` в `packages/*/src`
и `apps/*/src` в этом смысле не встречаются (единственное совпадение — отсрочка второго
фактора, это другое).

## Что сделать

Новый файл `packages/core/src/tenant-inactivity.ts`, экспорт из `packages/core/src/index.ts`.

```
export const INACTIVITY_LIMIT_UNPAID_MS = 30 * 24 * 60 * 60 * 1000;
export const INACTIVITY_LIMIT_PAID_MS = 90 * 24 * 60 * 60 * 1000;
export const INACTIVITY_WARNING_BEFORE_MS = 7 * 24 * 60 * 60 * 1000;

export type TenantLifecycleStatus =
  | { readonly status: 'active'; readonly deleteAt: Date }
  | { readonly status: 'warning'; readonly deleteAt: Date; readonly remainingMs: number }
  | { readonly status: 'due_for_deletion'; readonly deleteAt: Date };

export function resolveTenantLifecycle(input: {
  readonly lastActivityAt: unknown;
  readonly hasPaid: unknown;
  readonly now: unknown;
}): Result<TenantLifecycleStatus, ValidationError>;
```

### Проверка входа

Отказы — `{ field, reason }`, в этом порядке:

1. `input` не объект — `{ field: 'input', reason: 'invalid_type' }`.
2. `hasPaid` не `boolean` — `invalid_type`.
3. `lastActivityAt` не `Date` или `Date` с `NaN` — `invalid_type`.
4. `now` не `Date` или `Date` с `NaN` — `invalid_type`.

### Решение

- `deleteAt` = `lastActivityAt` + предел: **ровно 30 × 24 часа** без оплаты и **90 × 24 часа**
  с оплатой, в миллисекундах, без календаря и часовых поясов.
- `now` **не раньше** `deleteAt` (то есть `now >= deleteAt`) — **`due_for_deletion`**.
- `now` не раньше момента `deleteAt − INACTIVITY_WARNING_BEFORE_MS` — **`warning`**,
  `remainingMs` = `deleteAt − now`.
- Иначе — **`active`**.

`due_for_deletion` означает «пора удалять», а не «удалено»: сама чистка — дело вызывающего,
и она обязана быть в одной транзакции с проверкой. Одной строкой в JSDoc.

Дата активности в будущем относительно `now` — не ошибка (часы разъезжаются): тогда до срока
далеко и ответ `active`.

Результат и вложенные `Date` — новые объекты, результат заморожен, входные `Date` не мутировать.

## Чего не делать

- Само удаление, письма, базу, тарифы и оплату — не делать.
- `Date.now()` внутри не вызывать: время приходит в `now`.
- Признак оплаты не вычислять: он приходит готовым `boolean`.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. Закрепить:

- **главное — письмо не опаздывает**: для неоплаченной организации в момент
  `lastActivityAt + 23 дня` ответ уже `warning`, а не `active`;
- границы без оплаты: за 1 мс до `deleteAt` — `warning`; ровно в `deleteAt` — `due_for_deletion`;
- границы предупреждения: за 1 мс до начала недели предупреждения — `active`, ровно в начале — `warning`;
- оплаченная организация в тот же момент, что и неоплаченная, живёт дольше: на 61-й день
  без оплаты — `due_for_deletion`, с оплатой — `active`;
- `deleteAt` равен `lastActivityAt` плюс 30 или 90 суток по `getTime()`;
- `remainingMs` в `warning` считается до удаления и не больше недели;
- дата активности в будущем — `active`, без отказа;
- `new Date(NaN)`, строка вместо даты, `'true'` вместо `true` — `invalid_type` с правильным
  полем, в порядке из раздела «Проверка входа»;
- величины: 2 592 000 000, 7 776 000 000 и 604 800 000 миллисекунд;
- результат заморожен, входные `Date` не изменились.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../packages/core/...`).
