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
