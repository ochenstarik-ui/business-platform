# FND-CORE-29 — обязателен ли второй фактор этому пользователю прямо сейчас

> Полоса `pair` (это pair-1; каталог `agents/pair/`, без цифры).
> Пакет `packages/core`. Ветка: `pair/mfa-requirement`.
> Кодер — только `packages/core/src/**`, тестировщик — только `packages/core/tests/**`.

## Зачем

Владелец решил 2026-09-15 про второй фактор:

- каждый пользователь **сам** включает его себе;
- администратор может **потребовать** его для всей организации — «так требует политика
  организации»; с момента требования у пользователей **7 дней** на подключение;
- администратор может **сбросить** второй фактор у отдельного пользователя.

В базе под это уже лежат `tenants.mfa_required` и `tenants.mfa_required_since` (FND-API-42).
Код проверки кода — FND-CORE-28. Не хватает одного решения, которое будет нужно и шагу входа,
и экрану профиля, и экрану администратора: **в каком положении этот пользователь сейчас**.
Если его посчитать в трёх местах по-разному, пользователь увидит «у вас ещё 3 дня», а вход его
не пустит. Поэтому — одна чистая функция в ядре.

Проверено поиском: `mfa`, `grace`, `enroll`, «second factor», «two factor» в `packages/*/src`
и `apps/*/src` в этом смысле не встречаются.

## Что сделать

Новый файл `packages/core/src/mfa-requirement.ts`, экспорт из `packages/core/src/index.ts`.

```
export const MFA_GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;

export type MfaRequirement =
  | { readonly status: 'enabled' }
  | { readonly status: 'optional' }
  | { readonly status: 'grace'; readonly deadline: Date; readonly remainingMs: number }
  | { readonly status: 'enrollment_required'; readonly deadline: Date };

export function resolveMfaRequirement(input: {
  readonly tenantMfaRequired: unknown;
  readonly tenantMfaRequiredSince: unknown;
  readonly userMfaEnabled: unknown;
  readonly now: unknown;
}): Result<MfaRequirement, ValidationError>;
```

### Проверка входа

Отказы `{ field, reason }`, где `field` — имя поля входа. Порядок:

1. `input` не объект — `{ field: 'input', reason: 'invalid_type' }`.
2. `tenantMfaRequired` не `boolean` — `invalid_type`.
3. `userMfaEnabled` не `boolean` — `invalid_type`.
4. `now` не `Date` или `Date` с `NaN` внутри — `invalid_type`.
5. `tenantMfaRequiredSince` не `null` и не корректная `Date` — `invalid_type`.
6. `tenantMfaRequired === true`, а `tenantMfaRequiredSince === null` —
   `{ field: 'tenantMfaRequiredSince', reason: 'required' }`: требование без даты — порча данных,
   молча выбирать «сейчас» или «давно» нельзя.

### Решение — порядок важен

1. `userMfaEnabled` — **`enabled`**, что бы ни требовала организация.
2. Организация не требует — **`optional`**. Дата требования в этом случае не смотрится,
   даже если заполнена (требование сняли, дата осталась).
3. Требует: `deadline` = `tenantMfaRequiredSince` + `MFA_GRACE_PERIOD_MS` — **ровно 7 × 24 часа
   в миллисекундах**, без календаря и часовых поясов.
   - `now` **раньше** `deadline` — **`grace`**, `remainingMs = deadline − now`;
   - `now` **не раньше** `deadline` (то есть `now >= deadline`) — **`enrollment_required`**.

`enrollment_required` значит «при входе сразу провести подключение», а не «запретить вход» —
одной строкой в JSDoc. Сброс администратором — это `userMfaEnabled: false` у вызывающего;
отдельного состояния для него нет.

Результат и вложенные `Date` — новые объекты, результат заморожен. Входные `Date` не мутировать.

## Чего не делать

- Хранение, экраны, шаг входа, письма о сроке — не делать.
- `Date.now()` внутри не вызывать: время приходит в `now`.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. Закрепить:

- **главное — граница срока**: `now` на 1 мс раньше `since + 7×24 ч` — `grace` с `remainingMs = 1`;
  ровно `since + 7×24 ч` — `enrollment_required`;
- `userMfaEnabled: true` при требовании с истёкшим сроком — `enabled`;
- требование снято, дата осталась — `optional`;
- требование есть, даты нет — отказ `tenantMfaRequiredSince` / `required`;
- `deadline` в `grace` и `enrollment_required` равен `since + 7×24 ч` по `getTime()`;
- дата требования в будущем относительно `now` — `grace` с `remainingMs` больше 7×24 ч
  (так и есть: срок ещё не начался), без отказа;
- `new Date(NaN)` в `now` и в `tenantMfaRequiredSince`, строка вместо `Date`, `'true'` вместо `true` —
  `invalid_type` с правильным `field`, в порядке из раздела «Проверка входа»;
- результат заморожен, изменение возвращённого `deadline` не меняет повторный результат,
  входные `Date` не изменились;
- `MFA_GRACE_PERIOD_MS === 604800000`.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../packages/core/...`).

---

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/mfa-requirement`
- **Что сделано:**
  1. Создан модуль [packages/core/src/mfa-requirement.ts](../../../packages/core/src/mfa-requirement.ts):
     - Экспортирована константа `MFA_GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000` (604 800 000 мс).
     - Экспортирован тип `MfaRequirement` (статусы `'enabled'`, `'optional'`, `'grace'`, `'enrollment_required'`).
     - Реализована чистая функция `resolveMfaRequirement(input)` со строгой валидацией входных данных:
       1) `input` не объект (включая `null` и массивы) -> `ValidationError({ field: 'input', reason: 'invalid_type' })`.
       2) `tenantMfaRequired` не `boolean` -> `ValidationError({ field: 'tenantMfaRequired', reason: 'invalid_type' })`.
       3) `userMfaEnabled` не `boolean` -> `ValidationError({ field: 'userMfaEnabled', reason: 'invalid_type' })`.
       4) `now` не `Date` или `Date(NaN)` -> `ValidationError({ field: 'now', reason: 'invalid_type' })`.
       5) `tenantMfaRequiredSince` не `null` и не корректная `Date` -> `ValidationError({ field: 'tenantMfaRequiredSince', reason: 'invalid_type' })`.
       6) `tenantMfaRequired === true` и `tenantMfaRequiredSince === null` -> `ValidationError({ field: 'tenantMfaRequiredSince', reason: 'required' })`.
     - Реализована логика принятия решений в строгом порядке:
       1) `userMfaEnabled === true` -> `{ status: 'enabled' }`.
       2) `tenantMfaRequired === false` -> `{ status: 'optional' }`.
       3) Вычисление `deadline = sinceMs + MFA_GRACE_PERIOD_MS`:
          - если `nowMs < deadlineMs` -> `{ status: 'grace', deadline, remainingMs: deadlineMs - nowMs }`.
          - если `nowMs >= deadlineMs` -> `{ status: 'enrollment_required', deadline }`.
     - Защита от мутаций: возвращаемый объект результата и `deadline` заморожены (`Object.freeze`), возвращается новый экземпляр `Date`, входные объекты `Date` не мутируются.
     - JSDoc содержит пояснение, что `enrollment_required` означает немедленное подключение при входе, а не запрет входа, а сброс администратором — это `userMfaEnabled: false` у вызывающего.
  2. В [packages/core/src/index.ts](../../../packages/core/src/index.ts) добавлены публичные экспорты: `MFA_GRACE_PERIOD_MS`, `MfaRequirement`, `resolveMfaRequirement`.
  3. Оркестрация двумя моделями:
     - Черновик реализации: Flash (high).
     - Доработка и проверка краевых случаев: Gemini Pro (high) — аудит инвариантов времени, строгой последовательности валидаций, защиты от мутаций и отсутствия скрытых источников времени (`Date.now()`).
  4. Дисциплина ролей (PAIRED-TESTING):
     - Работа велась исключительно в `packages/core/src/**`.
     - Файлы тестов не исследовались и не изменялись.
- **Гейт (локальный прогон):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (170 test files, 6412 passed, 0 failed).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны успешно через turborepo).
- **Спорные вопросы:**
  - Отсутствуют. Все требования спецификации FND-CORE-29 выполнены.

---

## Отчёт тестировщика (agy-test)

- **Ветка:** `pair/mfa-requirement`
- **Что сделано и проверено:**
  1. В модуле [packages/core/tests/mfa-requirement.test.ts](../../../packages/core/tests/mfa-requirement.test.ts) реализован полный набор тестов (102 проверки), составленный строго по тексту спецификации FND-CORE-29 без обращения к коду реализации:
     - **Константы и экспорты:**
       - `MFA_GRACE_PERIOD_MS === 7 * 24 * 60 * 60 * 1000` (`604800000`).
       - `resolveMfaRequirement` экспортирована как функция.
     - **Валидация входных данных и строгий порядок проверок:**
       - Проверка 1: `input` не объект (`null`, `undefined`, строки, числа, `NaN`, `boolean`, `Symbol`, функции) -> отказ `{ field: "input", reason: "invalid_type" }`.
       - Проверка 2: `tenantMfaRequired` не `boolean` (`null`, `undefined`, строки 'true'/'false', числа, объекты, массивы) -> отказ `{ field: "tenantMfaRequired", reason: "invalid_type" }`. Приоритет над невалидными `userMfaEnabled` и `now`.
       - Проверка 3: `userMfaEnabled` не `boolean` -> отказ `{ field: "userMfaEnabled", reason: "invalid_type" }`. Приоритет над невалидными `now` и `tenantMfaRequiredSince`.
       - Проверка 4: `now` не `Date` или `Date(NaN)` -> отказ `{ field: "now", reason: "invalid_type" }`. Приоритет над невалидным `tenantMfaRequiredSince`.
       - Проверка 5: `tenantMfaRequiredSince` не `null` и не валидная `Date` (`Date(NaN)`, строки, числа, объекты) -> отказ `{ field: "tenantMfaRequiredSince", reason: "invalid_type" }` (как при `tenantMfaRequired: true`, так и при `tenantMfaRequired: false`). Значение `null` и валидные даты принимаются без ошибок.
       - Проверка 6: `tenantMfaRequired === true` и `tenantMfaRequiredSince === null` -> отказ `{ field: "tenantMfaRequiredSince", reason: "required" }`. Проверяется даже при `userMfaEnabled: true` (валидация предшествует логике вычисления). Ошибка `invalid_type` проверки 5 предшествует ошибке `required` проверки 6.
     - **Логика вычисления и порядок правил:**
       - Правило 1: `userMfaEnabled: true` -> всегда статус 'enabled' независимо от требований организации и истечения сроков.
       - Правило 2: `tenantMfaRequired: false` -> всегда статус 'optional' независимо от наличия даты требования в базе.
       - Правило 3: требование организации включено (`tenantMfaRequired: true`), у пользователя MFA не включён:
         - Срок `deadline = since + MFA_GRACE_PERIOD_MS` (ровно 7×24 ч в миллисекундах, без календарей и поясов).
         - `now` строго раньше `deadline`: статус 'grace' с точным `remainingMs = deadline - now`.
         - Граничный случай: `now` на 1 мс раньше дедлайна -> статус 'grace', `remainingMs === 1`.
         - Граничный случай: `now` на 2 мс раньше дедлайна -> статус 'grace', `remainingMs === 2`.
         - Случай: `since` в будущем относительно `now` -> статус 'grace', `remainingMs > MFA_GRACE_PERIOD_MS`.
         - Граничный случай: `now === deadline` (ровно момент наступления дедлайна) -> статус 'enrollment_required', поле `remainingMs` отсутствует.
         - Граничный случай: `now` на 1 мс позже дедлайна -> статус 'enrollment_required'.
         - Просрочка: `now` намного позже дедлайна -> статус 'enrollment_required'.
     - **Иммутабельность, чистота и безопасность объектов:**
       - Возвращаемое значение заморожено (`Object.isFrozen`) для всех четырёх исходов.
       - `deadline` возвращается как новый экземпляр `Date`, а не ссылка на входной объект.
       - Входные объекты `Date` (`now` и `since`) не мутируются.
       - Изменение входного объекта `Date` после вызова не влияет на возвращённый результат.
       - Изменение возвращённого объекта `deadline` не влияет на повторные вызовы.
       - Повторные вызовы с одинаковыми входными данными возвращают независимые экземпляры `Date`.
     - **Статический анализ кода и JSDoc:**
       - В исполняемом коде [packages/core/src/mfa-requirement.ts](../../../packages/core/src/mfa-requirement.ts) отсутствуют вызовы `Date.now()` и `Math.random()`.
       - JSDoc содержит пояснение назначения `enrollment_required` (требование подключить при входе, а не запрет входа) и сброса администратором (`userMfaEnabled: false`).
  2. Все 102 теста в [packages/core/tests/mfa-requirement.test.ts](../../../packages/core/tests/mfa-requirement.test.ts) успешно пройдены.
  3. Дисциплина ролей (PAIRED-TESTING):
     - Изменения тестировщика производились исключительно в `packages/core/tests/**`.
     - Исходный код реализации (`packages/core/src/**`) не исследовался и не модифицировался.
- **Гейт (полный локальный прогон на ветке pair/mfa-requirement):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (171 test files passed, 1 skipped; 6514 passed, 0 failed).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны успешно через turborepo).
- **Спорные вопросы:**
  - Отсутствуют. Задание FND-CORE-29 реализовано в точном соответствии со спецификацией.

