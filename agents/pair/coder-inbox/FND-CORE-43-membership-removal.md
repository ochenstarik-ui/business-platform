# FND-CORE-43 — выход и исключение участника из организации

Полоса: pair-1. Пакет: `packages/core`. Ветка: `pair/membership-removal`.

Передача владения уже закрыта отдельной задачей, приглашение новых участников тоже. Не хватает обратного действия: как участник уходит сам и как его исключают. Правила чистые, без базы и без HTTP.

## Что сделать

Новый файл `packages/core/src/membership-removal.ts` и строка экспорта в `packages/core/src/index.ts`.

### Типы

Тип участника берём тот же, что в `ownership-transfer.ts` — не заводи второй такой же, импортируй существующий.

```
export type RemovalCause = 'left' | 'removed_by_admin' | 'account_deleted';

export type MembershipRemoval = Readonly<{
  members: readonly OrganizationMember[];
  removedUserId: string;
  cause: RemovalCause;
  reassignedOwnerId: string | null;
}>;
```

### `planMembershipRemoval`

```
export function planMembershipRemoval(input: {
  readonly members: unknown;
  readonly actorUserId: unknown;
  readonly targetUserId: unknown;
  readonly cause: unknown;
}): Result<MembershipRemoval, ValidationError>
```

Порядок проверок строгий:

1. `members` не массив либо любая запись неверной формы — `{ field: 'members', reason: 'invalid_type' }`.
2. `actorUserId` не непустая строка — `{ field: 'actorUserId', reason: 'invalid_type' }`; то же для `targetUserId`.
3. `cause` не одно из трёх значений — `{ field: 'cause', reason: 'invalid_value' }`.
4. Действующего нет среди участников — `{ field: 'actorUserId', reason: 'not_found' }`.
5. Исключаемого нет среди участников — `{ field: 'targetUserId', reason: 'not_found' }`.

Правила:

- Причина `left` означает, что человек уходит сам: действующий и исключаемый обязаны совпадать, иначе `{ field: 'cause', reason: 'invalid_value' }`.
- Причина `removed_by_admin` означает исключение: действующий и исключаемый совпадать не должны, иначе та же ошибка. Роль действующего обязана быть `owner` либо `admin`, иначе `{ field: 'actorUserId', reason: 'not_allowed' }`.
- Управляющий не может исключить владельца: если роль исключаемого `owner`, а действующего `admin` — `{ field: 'targetUserId', reason: 'not_allowed' }`.
- Владелец не может уйти сам, пока владеет организацией: причина `left` при роли исключаемого `owner` — `{ field: 'targetUserId', reason: 'owner_must_transfer' }`. Сначала передача владения, потом выход.
- Причина `account_deleted` обходит проверку совпадения действующего и исключаемого и разрешена при любой роли действующего, но владельца всё равно исключить нельзя: при роли исключаемого `owner` — `{ field: 'targetUserId', reason: 'owner_must_transfer' }`.
- Последнего участника исключить нельзя: если в списке ровно один участник — `{ field: 'members', reason: 'last_member' }`.

Результат: новый замороженный список без исключённого, порядок остальных сохраняется, исходный массив не изменяется. Поле `reassignedOwnerId` всегда `null` — передача владения это отдельный сценарий, здесь она не выполняется; поле нужно, чтобы вызывающий не догадывался сам.

### `canRemoveMember`

```
export function canRemoveMember(input: {
  readonly members: unknown;
  readonly actorUserId: unknown;
  readonly targetUserId: unknown;
  readonly cause: unknown;
}): Result<boolean, ValidationError>
```

Возвращает истину, когда `planMembershipRemoval` завершился бы успешно, и ложь, когда отказ связан с правилами (роли, владелец, последний участник). Ошибки проверки входных данных возвращаются как ошибки, а не как ложь: неверный ввод и запрещённое действие это разные вещи.

## Границы и правила

- Кодер правит только `packages/core/src/membership-removal.ts` и строку экспорта в `index.ts`. Каталог `packages/core/tests/**` — зона тестировщика.
- Тип участника переиспользовать из `ownership-transfer.ts`, не дублировать.
- Сравнение строк без `localeCompare`, возвращаемые значения замораживать, никаких `any` и новых зависимостей.
- Перед отправкой прогонять `npx eslint .` по всему репозиторию, задачу проверять точечным прогоном своего файла тестов; полный `npm test` не запускать.

## Критерий приёмки

1. `npx tsc --noEmit -p packages/core`, `npx eslint .` и прогон своего файла тестов — чисто.
2. Каждая из этих мутаций обязана ронять прогон:
   - запрет на выход владельца снят;
   - управляющему разрешено исключать владельца;
   - проверка роли действующего при исключении снята;
   - защита последнего участника снята;
   - причина `left` перестала требовать совпадения действующего и исключаемого;
   - причина `account_deleted` начала позволять исключение владельца.
3. Отдельно закрыты: организация ровно из одного участника, попытка исключить самого себя с причиной исключения, попытка уйти с причиной исключения, участник в списке дважды не встречается.
