# FND-CORE-45 — события журнала действий над участниками

Полоса: pair-1. Пакет: `packages/core`. Ветка: `pair/membership-events`.

Приглашение, передача владения, выход и исключение участника уже реализованы отдельными задачами. Ни одно из этих действий не оставляет следа: понять постфактум, кто кого исключил и когда, нечем. Эта задача закрывает построение событий журнала.

Важно: в ядре уже есть готовый механизм событий — `packages/core/src/events.ts` с типом `DomainEvent`, функцией `createDomainEvent` и ключами идемпотентности. Строить нужно поверх него, ничего не дублируя.

## Что сделать

Новый файл `packages/core/src/membership-events.ts` и строка экспорта в `packages/core/src/index.ts`.

### Виды событий

```
export const MEMBERSHIP_EVENT_TYPES: Readonly<{
  invited: 'membership.invited';
  accepted: 'membership.accepted';
  left: 'membership.left';
  removed: 'membership.removed';
  ownershipTransferred: 'membership.ownership_transferred';
  roleChanged: 'membership.role_changed';
}>;
```

### Полезная нагрузка

Для каждого вида своя, все поля обязательны, все объекты замораживаются:

- `invited`: `email` (уже нормализованный), `role`, `invitedBy`;
- `accepted`: `userId`, `role`, `inviteId`;
- `left`: `userId`, `previousRole`;
- `removed`: `userId`, `previousRole`, `removedBy`, `cause` — одно из значений причины исключения из `membership-removal.js`, переиспользуй существующий тип, не заводи свой;
- `ownershipTransferred`: `fromUserId`, `toUserId`;
- `roleChanged`: `userId`, `fromRole`, `toRole`.

Роли берутся из существующего типа участника в `ownership-transfer.js`.

### `buildMembershipEvent`

```
export function buildMembershipEvent(input: {
  readonly kind: unknown;
  readonly payload: unknown;
  readonly tenantId: unknown;
  readonly actorId: unknown;
  readonly eventId: unknown;
  readonly occurredAt: unknown;
  readonly requestId: unknown;
}): Result<DomainEvent, ValidationError>
```

Проверки в строгом порядке:

1. `kind` не один из шести видов — `{ field: 'kind', reason: 'invalid_value' }`.
2. `payload` не объект либо массив — `{ field: 'payload', reason: 'invalid_type' }`.
3. Полезная нагрузка не соответствует виду события: отсутствует обязательное поле либо есть лишнее — `{ field: 'payload', reason: 'invalid_value' }`. Лишние поля запрещены намеренно: журнал не должен нечаянно унести в себе то, чего в нём быть не должно.
4. Роли и причина исключения вне допустимых значений — ошибка с полем `payload` и причиной `invalid_value`.
5. Остальное отдаётся в `createDomainEvent`, и его ошибка возвращается как есть — не подменяй её своей.

Версия схемы события всегда 1. Тип события получается из вида через карту.

### `isMembershipEvent`

```
export function isMembershipEvent(value: unknown): boolean
```

Истина, когда значение похоже на событие журнала участников: это объект события и его тип входит в шесть известных. Никаких исключений не бросает.

### Отдельное правило про почту

В полезной нагрузке `invited` адрес хранится в открытом виде, но функция `describeMembershipEvent` должна отдавать его замаскированным:

```
export function describeMembershipEvent(event: unknown): Result<string, ValidationError>
```

Короткое человекочитаемое описание события по-русски, где адрес проходит через существующий `maskLoginEmail` из ядра. Опознаватели пользователей в описание не подставляются целиком: бери первые восемь знаков. Это нужно, чтобы описание можно было показывать в интерфейсе, не раскрывая лишнего.

## Границы и правила

- Кодер правит только `packages/core/src/membership-events.ts` и строку экспорта в `index.ts`. Каталог `packages/core/tests/**` — зона тестировщика.
- Переиспользовать существующее: `createDomainEvent`, тип роли из `ownership-transfer.js`, причину исключения из `membership-removal.js`, `maskLoginEmail`. Ничего не дублировать.
- Сравнение строк без `localeCompare`, возвращаемые значения замораживать, никаких `any` и новых зависимостей.
- Перед отправкой прогонять `npx eslint .` по всему репозиторию, задачу проверять точечным прогоном своего файла тестов; полный `npm test` не запускать.

## Критерий приёмки

1. `npx tsc --noEmit -p packages/core`, `npx eslint .` и прогон своего файла тестов — чисто.
2. Каждая из этих мутаций обязана ронять прогон:
   - запрет лишних полей в полезной нагрузке снят;
   - проверка обязательных полей ослаблена для любого одного вида события;
   - маскирование адреса в описании убрано;
   - опознаватели в описании перестали обрезаться;
   - версия схемы изменена;
   - ошибка от `createDomainEvent` подменяется своей.
3. Отдельно закрыты: все шесть видов событий по разу, лишнее поле в нагрузке, пустая нагрузка, неверная роль и неверная причина исключения.
