# FND-CORE-36 — смена почты входа с подтверждением

Полоса: pair-1. Пакет: `packages/core`. Ветка: `pair/login-email-change`.

Сейчас в ядре есть разбор и нормализация почты (`login-email.ts`), её маскирование (`mask-login-email.ts`) и одноразовые секреты (`one-time-secret.ts`), но нет самого сценария смены почты входа. Эта задача его закрывает — чистыми правилами, без базы и без HTTP.

## Что сделать

Новый файл `packages/core/src/login-email-change.ts` и строка экспорта в `packages/core/src/index.ts`.

### Срок жизни запроса

```
export const LOGIN_EMAIL_CHANGE_TTL_MS = 24 * 60 * 60 * 1000;
```

### Типы

```
export type LoginEmailChangeRequest = Readonly<{
  currentEmail: string;      // уже нормализованная
  newEmail: string;          // уже нормализованная
  secretHash: string;        // отпечаток одноразового секрета
  requestedAt: Date;
  confirmedAt: Date | null;
}>;

export type LoginEmailChangeState = 'pending' | 'confirmed' | 'expired';
```

### `requestLoginEmailChange`

```
export function requestLoginEmailChange(input: {
  readonly currentEmail: unknown;
  readonly newEmail: unknown;
  readonly secretHash: unknown;
  readonly now: unknown;
}): Result<LoginEmailChangeRequest, ValidationError>
```

Порядок проверок строгий, каждая даёт свою причину:

1. `currentEmail` — прогнать через `normalizeLoginEmail`; при ошибке вернуть её как есть, но с полем `currentEmail`.
2. `newEmail` — то же самое, поле `newEmail`.
3. Если нормализованные адреса совпали — `{ field: 'newEmail', reason: 'same_as_current' }`.
4. `secretHash` — строка ровно из 64 знаков `[0-9a-f]`, иначе `{ field: 'secretHash', reason: 'invalid_type' }`.
5. `now` — `Date` без NaN, иначе `{ field: 'now', reason: 'invalid_type' }`.

Результат: замороженный объект с `confirmedAt: null` и `requestedAt`, равным `now`.

### `resolveLoginEmailChangeState`

```
export function resolveLoginEmailChangeState(input: {
  readonly request: unknown;
  readonly now: unknown;
}): Result<LoginEmailChangeState, ValidationError>
```

Правила, ровно в этом приоритете: если `confirmedAt` не `null` — `confirmed`; иначе если `now` не раньше `requestedAt + LOGIN_EMAIL_CHANGE_TTL_MS` — `expired`; иначе `pending`. Границу проверять как «не раньше», то есть ровно в момент истечения запрос уже просрочен.

### `confirmLoginEmailChange`

```
export function confirmLoginEmailChange(input: {
  readonly request: unknown;
  readonly secretHash: unknown;
  readonly now: unknown;
}): Result<LoginEmailChangeRequest, ValidationError>
```

- Состояние `confirmed` — `{ field: 'request', reason: 'already_confirmed' }`.
- Состояние `expired` — `{ field: 'request', reason: 'expired' }`.
- Несовпадение отпечатка — `{ field: 'secretHash', reason: 'mismatch' }`. Сравнение постоянное по времени: никаких ранних выходов, сравнивать все 64 знака (образец есть в `one-time-secret.ts`, повторить приём).
- Успех — новый замороженный объект с `confirmedAt = now`; исходный объект не изменять.

Важно: причина `mismatch` не должна раскрывать, какая часть отпечатка не сошлась, а текст ошибки не должен содержать ни сам секрет, ни адреса почты.

## Границы и правила

- Трогать только `packages/core/src/login-email-change.ts` и строку экспорта в `index.ts`. Каталог `packages/core/tests/**` — зона тестировщика, кодеру туда нельзя.
- Переиспользовать существующие `normalizeLoginEmail`, `Result`, `ok`, `err`, `ValidationError`; ничего не дублировать.
- Сравнение строк без `localeCompare`.
- Возвращаемые объекты замораживать.
- Никаких `any` и никаких новых зависимостей.

## Критерий приёмки

1. `npx tsc --noEmit -p packages/core` и `npx eslint packages/core/src/login-email-change.ts` — чисто.
2. Тесты тестировщика зелёные, и при этом каждая из мутаций роняет прогон:
   - `LOGIN_EMAIL_CHANGE_TTL_MS` уменьшен на час;
   - граница просрочки «не раньше» заменена на «строго позже»;
   - проверка совпадения адресов (пункт 3) убрана;
   - постоянное по времени сравнение заменено на обычное `===` с ранним выходом (эта мутация должна быть поймана проверкой на отказ при несовпадении, а не на скорость).
3. Порядок проверок соблюдён: при одновременно неверных `newEmail` и `secretHash` возвращается ошибка по `newEmail`.
