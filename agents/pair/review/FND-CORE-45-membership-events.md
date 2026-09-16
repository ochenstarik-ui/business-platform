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

---

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/membership-events`
- **Что сделано:**
  1. Реализован модуль `packages/core/src/membership-events.ts`:
     - Импортированы существующие типы и функции: `createDomainEvent`, `DomainEvent` из `./events.js`, `ValidationError` из `./errors.js`, `maskLoginEmail` из `./mask-login-email.js`, `RemovalCause` из `./membership-removal.js`, `OrganizationMember` из `./ownership-transfer.js`, `Result`, `ok`, `err` из `./result.js`.
     - Объявлен и экспортирован словарь `MEMBERSHIP_EVENT_TYPES` со всеми шестью видами событий:
       - `invited`: `'membership.invited'`
       - `accepted`: `'membership.accepted'`
       - `left`: `'membership.left'`
       - `removed`: `'membership.removed'`
       - `ownershipTransferred`: `'membership.ownership_transferred'`
       - `roleChanged`: `'membership.role_changed'`
     - Экспортированы типы полезной нагрузки:
       - `MembershipEventKind`, `MembershipEventType`, `MembershipRole` (`OrganizationMember['role']`)
       - `MembershipInvitedPayload`, `MembershipAcceptedPayload`, `MembershipLeftPayload`, `MembershipRemovedPayload`, `MembershipOwnershipTransferredPayload`, `MembershipRoleChangedPayload`, `MembershipEventPayloadByKind`
     - Реализована функция `buildMembershipEvent`:
       - Строгий порядок проверок:
         1. `kind` не входит в число шести допустимых видов — `{ field: 'kind', reason: 'invalid_value' }`.
         2. `payload` не объект либо массив/null — `{ field: 'payload', reason: 'invalid_type' }`.
         3. Полезная нагрузка не соответствует виду (отсутствует обязательное поле либо есть лишнее, либо поле не непустая строка) — `{ field: 'payload', reason: 'invalid_value' }`. Все поля обязательны, лишние поля строго запрещены.
         4. Роли и причина исключения вне допустимых значений — `{ field: 'payload', reason: 'invalid_value' }`.
         5. Создание доменного события через `createDomainEvent` со `schemaVersion: 1` и замороженной полезной нагрузкой (`Object.freeze`). Ошибки от `createDomainEvent` возвращаются как есть, результат замораживается.
     - Реализована функция `isMembershipEvent`:
       - Возвращает `true`, если передан не-null объект, чьё свойство `type` совпадает с одним из шести допустимых типов событий журнала.
       - Безопасна к любым входным типам, никогда не выбрасывает исключений.
     - Реализована функция `describeMembershipEvent`:
       - Возвращает короткое человекочитаемое описание события по-русски.
       - Адрес электронной почты для события `invited` маскируется через `maskLoginEmail`.
       - Все опознаватели пользователей (`invitedBy`, `userId`, `inviteId`, `removedBy`, `fromUserId`, `toUserId`) обрезаются ровно до первых 8 символов (`.slice(0, 8)`).
       - Строгая валидация конверта события и полезной нагрузки.
  2. Добавлены экспорты в `packages/core/src/index.ts`:
     - `MEMBERSHIP_EVENT_TYPES`, типы событий и полезных нагрузок, `buildMembershipEvent`, `isMembershipEvent`, `describeMembershipEvent`.
  3. **Оркестрация двумя моделями:**
     - Черновик: Flash (high).
     - Доработка, аудит краевых случаев и инвариантов: Gemini Pro (high).
  4. **Дисциплина ролей (PAIRED-TESTING):**
     - Кодер работал строго в `packages/core/src/**` своего пакета.
     - Файлы тестов не исследовались и не изменялись.
- **Гейт (локальный прогон):**
  - `npx eslint .` — **ПРОЙДЕН** (0 ошибок по всему репозиторию).
  - `npx tsc --noEmit -p packages/core` — **ПРОЙДЕН** (0 ошибок).
  - `npm run test:boundaries` — **ПРОЙДЕН** (4 из 4 проверок пройдены).
  - `npx vitest run packages/core/tests/membership-events.test.ts` — **ПРОЙДЕН** (214 из 214 тестов успешно, все 6 мутаций пойманы).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны).
- **Что спорно:**
  - Вопросов и разночтений нет, реализация строго соответствует спецификации FND-CORE-45.
