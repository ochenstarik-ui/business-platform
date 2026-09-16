# FND-CORE-41 — передача владения организацией

Полоса: pair-1. Пакет: `packages/core`. Ветка: `pair/ownership-transfer`.

В задаче про приглашения роль владельца сознательно нельзя выдать по ссылке: владелец назначается только передачей организации. Самой передачи в ядре нет — эта задача её закрывает. Правила чистые, без базы и без HTTP.

## Что сделать

Новый файл `packages/core/src/ownership-transfer.ts` и строка экспорта в `packages/core/src/index.ts`.

### Значения

```
export const OWNERSHIP_TRANSFER_TTL_MS = 72 * 60 * 60 * 1000;
```

### Типы

```
export type OrganizationMember = Readonly<{
  userId: string;
  role: 'owner' | 'admin' | 'member' | 'guest';
  active: boolean;
  mfaEnabled: boolean;
}>;

export type OwnershipTransfer = Readonly<{
  fromUserId: string;
  toUserId: string;
  requestedAt: Date;
  confirmedAt: Date | null;
  cancelledAt: Date | null;
}>;

export type OwnershipTransferState = 'pending' | 'confirmed' | 'cancelled' | 'expired';
```

### `requestOwnershipTransfer`

```
export function requestOwnershipTransfer(input: {
  readonly members: unknown;
  readonly fromUserId: unknown;
  readonly toUserId: unknown;
  readonly now: unknown;
}): Result<OwnershipTransfer, ValidationError>
```

Порядок проверок строгий:

1. `members` не массив — `{ field: 'members', reason: 'invalid_type' }`.
2. Любая запись неверной формы (нет непустого `userId`, роль вне четырёх значений, `active` или `mfaEnabled` не булевы) — `{ field: 'members', reason: 'invalid_type' }`.
3. `fromUserId` не непустая строка — `{ field: 'fromUserId', reason: 'invalid_type' }`; то же для `toUserId`.
4. `now` не `Date` либо `Date` с NaN — `{ field: 'now', reason: 'invalid_type' }`.
5. Передача самому себе — `{ field: 'toUserId', reason: 'same_as_current' }`.
6. Отправителя нет среди участников либо его роль не `owner` — `{ field: 'fromUserId', reason: 'not_owner' }`.
7. Получателя нет среди участников — `{ field: 'toUserId', reason: 'not_found' }`.
8. Получатель не активен — `{ field: 'toUserId', reason: 'inactive' }`.
9. Роль получателя `guest` — `{ field: 'toUserId', reason: 'role_not_allowed' }`: владение передаётся только тем, кто уже состоит в организации на правах участника или управляющего.
10. У получателя не включён второй фактор — `{ field: 'toUserId', reason: 'mfa_required' }`. Это защита: владелец обязан иметь второй фактор.

Результат заморожен, `confirmedAt` и `cancelledAt` равны `null`, `requestedAt` равен `now`.

### `resolveOwnershipTransferState`

```
export function resolveOwnershipTransferState(input: {
  readonly transfer: unknown;
  readonly now: unknown;
}): Result<OwnershipTransferState, ValidationError>
```

Приоритет строгий: `cancelledAt` не `null` — `cancelled`; иначе `confirmedAt` не `null` — `confirmed`; иначе `now` не раньше `requestedAt + OWNERSHIP_TRANSFER_TTL_MS` — `expired`; иначе `pending`. Граница «не раньше».

### `applyOwnershipTransfer`

```
export function applyOwnershipTransfer(input: {
  readonly members: unknown;
  readonly transfer: unknown;
  readonly now: unknown;
}): Result<readonly OrganizationMember[], ValidationError>
```

- Состояние не `pending` — ошибка с полем `transfer` и причиной, совпадающей с состоянием: `cancelled`, `confirmed` либо `expired`.
- Проверки участников те же, что при выпуске; отправитель обязан по-прежнему быть владельцем, иначе `{ field: 'transfer', reason: 'not_owner' }`.
- Результат: новый замороженный список, где получатель стал `owner`, а прежний владелец — `admin`. Остальные записи не меняются. Порядок записей сохраняется, исходный массив не изменяется.
- Владелец в организации ровно один: если после применения владельцев оказалось бы больше одного, это ошибка построения — проверь это явно и верни `{ field: 'members', reason: 'invalid_state' }`.

## Границы и правила

- Кодер правит только `packages/core/src/ownership-transfer.ts` и строку экспорта в `index.ts`. Каталог `packages/core/tests/**` — зона тестировщика.
- Сравнение строк без `localeCompare`, только по кодам знаков.
- Возвращаемые объекты и массивы замораживать, никаких `any` и новых зависимостей.
- Перед отправкой прогонять `npx eslint .` по всему репозиторию и проверять задачу точечным прогоном своего файла тестов, полный `npm test` не запускать.

## Критерий приёмки

1. `npx tsc --noEmit -p packages/core`, `npx eslint .` и прогон своего файла тестов — чисто.
2. Каждая из этих мутаций обязана ронять прогон:
   - срок жизни запроса уменьшен на час;
   - требование второго фактора у получателя снято;
   - запрет на передачу гостю снят;
   - проверка активности получателя снята;
   - граница просрочки «не раньше» заменена на «строго позже»;
   - прежний владелец после применения остаётся владельцем вместо понижения до управляющего.
3. Отдельно закрыты: передача самому себе, отправитель не владелец, получателя нет в списке, применение к уже подтверждённой передаче.
