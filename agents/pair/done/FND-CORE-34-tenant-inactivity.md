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

---

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/tenant-inactivity`
- **Что сделано:**
  1. Реализован модуль [packages/core/src/tenant-inactivity.ts](../../../packages/core/src/tenant-inactivity.ts):
     - Экспортированы константы:
       - `INACTIVITY_LIMIT_UNPAID_MS = 30 * 24 * 60 * 60 * 1000` (2 592 000 000 мс)
       - `INACTIVITY_LIMIT_PAID_MS = 90 * 24 * 60 * 60 * 1000` (7 776 000 000 мс)
       - `INACTIVITY_WARNING_BEFORE_MS = 7 * 24 * 60 * 60 * 1000` (604 800 000 мс)
     - Экспортирован тип `TenantLifecycleStatus`:
       - `{ readonly status: 'active'; readonly deleteAt: Date }`
       - `{ readonly status: 'warning'; readonly deleteAt: Date; readonly remainingMs: number }`
       - `{ readonly status: 'due_for_deletion'; readonly deleteAt: Date }`
     - Реализована чистая функция `resolveTenantLifecycle(input)`:
       - Проверка входных данных строго по спецификации:
         1. `input` не объект (null, примитив или массив) → `ValidationError({ field: 'input', reason: 'invalid_type' })`.
         2. `hasPaid` не `boolean` → `ValidationError({ field: 'hasPaid', reason: 'invalid_type' })`.
         3. `lastActivityAt` не `Date` или `Date` с `NaN` → `ValidationError({ field: 'lastActivityAt', reason: 'invalid_type' })`.
         4. `now` не `Date` или `Date` с `NaN` → `ValidationError({ field: 'now', reason: 'invalid_type' })`.
       - Вычисление срока удаления: `deleteAtMs = lastActivityAt.getTime() + (hasPaid ? INACTIVITY_LIMIT_PAID_MS : INACTIVITY_LIMIT_UNPAID_MS)`.
       - Определение статуса:
         - `now >= deleteAt` → `status: 'due_for_deletion'`
         - `now >= deleteAt - INACTIVITY_WARNING_BEFORE_MS` → `status: 'warning'`, `remainingMs = deleteAt - now`
         - иначе → `status: 'active'` (включая случай даты активности в будущем относительно `now`)
       - Чистота и иммутабельность: результат и вложенный `deleteAt` заморожены (`Object.freeze`), `Date.now()` внутри не вызывается, входные объекты `Date` не мутируются.
       - JSDoc содержит обязательную строку: `due_for_deletion означает «пора удалять», а не «удалено»: сама чистка — дело вызывающего, и она обязана быть в одной транзакции с проверкой.`
  2. Модуль экспортирован из [packages/core/src/index.ts](../../../packages/core/src/index.ts).
  3. **Двухмодельная оркестрация:**
     - Черновик: Flash (high).
     - Доработка и верификация: Gemini Pro (high) — порядок отказов, границы времени (миллисекундная точность), иммутабельность (`deleteAt` и объект результата заморожены), независимость от часового пояса хоста (только `getTime()`), отсутствие скрытых обращений к системному времени.
  4. **Дисциплина ролей (PAIRED-TESTING):**
     - Кодер работал строго в `packages/core/src/**`.
     - Файлы тестов (`tests/**`, `packages/core/tests/**`) не исследовались и не изменялись.
- **Гейт (локальный прогон):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test -- packages/core` — **ПРОЙДЕН** (42 файла, 1770 тестов, 0 падений).
  - `npm run test:boundaries` — **ПРОЙДЕН** (4/4 проверки пройдены).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны успешно).
- **Что спорно:**
  - Вопросов и спорных моментов нет, реализация строго соответствует спецификации.

---

## Отчёт тестировщика (agy-test)

- **Ветка:** `pair/tenant-inactivity`
- **Что проверено:**
  1. Разработан независимый тестовый набор по тексту спецификации (без подглядывания в реализацию): [packages/core/tests/tenant-inactivity.test.ts](../../../packages/core/tests/tenant-inactivity.test.ts).
  2. Проверены все требования спецификации и контракты:
     - **Константы и экспорт:**
       - `INACTIVITY_LIMIT_UNPAID_MS` = `2 592 000 000` (ровно 30 суток по 24 часа в мс).
       - `INACTIVITY_LIMIT_PAID_MS` = `7 776 000 000` (ровно 90 суток по 24 часа в мс).
       - `INACTIVITY_WARNING_BEFORE_MS` = `604 800 000` (ровно 7 суток по 24 часа в мс).
       - `resolveTenantLifecycle` экспортирована как функция от 1 аргумента.
     - **Проверка входа и строгий приоритет отказов (`ValidationError`, `{ field, reason }`):**
       - 1. `input` не объект (`null`, `undefined`, числа, строки, булевы, функции, символы) → `{ field: 'input', reason: 'invalid_type' }`.
       - 2. `hasPaid` не boolean (`null`, `undefined`, числа 0/1, строки `'true'`/`'false'`, объекты, массивы) → `{ field: 'hasPaid', reason: 'invalid_type' }`.
       - 3. `lastActivityAt` не `Date` или `Date` с `NaN` (`new Date(NaN)`, строки, числа, объекты) → `{ field: 'lastActivityAt', reason: 'invalid_type' }`.
       - 4. `now` не `Date` или `Date` с `NaN` (`new Date(NaN)`, строки, числа, объекты) → `{ field: 'now', reason: 'invalid_type' }`.
       - Приоритет отказов проверен на комбинациях невалидных полей (input отсекается первым; при невалидных hasPaid, lastActivityAt и now первым возвращается hasPaid; при валидном hasPaid и невалидных датах первым возвращается lastActivityAt).
     - **Неоплаченная организация (`hasPaid: false`):**
       - `deleteAt` вычисляется строго как `lastActivityAt + 30 дней` в миллисекундах (`getTime()`).
       - В момент `lastActivityAt` и через 22 дня статус `'active'`.
       - За 1 мс до начала недели предупреждения (`23 дня - 1 мс`) статус `'active'`.
       - **Ключевое требование:** в момент `lastActivityAt + 23 дня` письмо не опаздывает — статус уже `'warning'`, `remainingMs = 604 800 000` (7 дней).
       - За 1 мс до `deleteAt` (`30 дней - 1 мс`) статус `'warning'`, `remainingMs = 1`.
       - Ровно в `deleteAt` (`now == deleteAt`) статус `'due_for_deletion'`, поле `remainingMs` отсутствует.
       - Через 1 мс после `deleteAt` и далее статус `'due_for_deletion'`.
     - **Оплаченная организация (`hasPaid: true`):**
       - `deleteAt` вычисляется строго как `lastActivityAt + 90 дней` в миллисекундах (`getTime()`).
       - **Ключевое требование:** на 61-й день оплаченная организация активна (`status: 'active'`), тогда как неоплаченная уже подлежит удалению (`status: 'due_for_deletion'`).
       - На 82-й день статус `'active'`.
       - За 1 мс до 83 дней статус `'active'`.
       - Ровно в 83 дня (`90 дней - 7 дней`) статус `'warning'`, `remainingMs = 604 800 000`.
       - За 1 мс до 90 дней статус `'warning'`, `remainingMs = 1`.
       - Ровно в 90 дней (`now == deleteAt`) и позже статус `'due_for_deletion'`.
     - **Инварианты `remainingMs` в статусе `'warning'`:**
       - Всегда strictly `> 0` и `<= INACTIVITY_WARNING_BEFORE_MS` (не больше недели).
       - Точно равен `deleteAt.getTime() - now.getTime()`.
     - **Дата активности в будущем относительно `now` (рассинхронизация часов):**
       - Возвращает `status: 'active'` без ошибок как для оплаченной, так и для неоплаченной организации.
     - **Чистая миллисекундная арифметика:**
       - Не зависит от длины календарного месяца (февраль 28 дней / 29 дней против 31 дня).
       - Не зависит от переходов на летнее/зимнее время (DST) и часового пояса хоста.
     - **Иммутабельность и изоляция объектов:**
       - Объект результата заморожен (`Object.isFrozen === true`) для всех трёх статусов (`active`, `warning`, `due_for_deletion`).
       - Вложенный объект `deleteAt` является новым экземпляром `Date`, не равен по ссылке `lastActivityAt` или `now`.
       - Входные объекты `lastActivityAt` и `now` не мутируются. Последующее изменение входных объектов через `.setTime()` не влияет на возвращённый `deleteAt`.
     - **Устойчивость к мутациям (все 93 теста):**
       - Задержка предупреждения (наступление позже 23 дней) гарантированно валит тесты.
       - Использование строгого неравенства `now > deleteAt` вместо `>=` гарантированно валит тесты.
       - Использование календаря вместо точных миллисекунд гарантированно валит тесты.
       - Ошибки порядка валидации полей гарантированно валят тесты.
       - Отсутствие `Object.freeze` гарантированно валит тесты.
       - Мутация входных дат гарантированно валит тесты.
  3. Все 93 теста в [packages/core/tests/tenant-inactivity.test.ts](../../../packages/core/tests/tenant-inactivity.test.ts) успешно пройдены (93 passed, 0 failed).
  4. **Дисциплина ролей (PAIRED-TESTING):**
     - Тестировщик работал исключительно в каталоге `packages/core/tests/**` и файле отчёта.
     - Файлы реализации `packages/core/src/**` не исследовались и не изменялись.
- **Гейт (полный прогон на ветке `pair/tenant-inactivity`):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (183 passed, 1 skipped; 7387 passed, 0 failed).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны успешно).
  - `npm run test:boundaries` — **ПРОЙДЕН** (4/4 проверки пройдены, 0 нарушений).
