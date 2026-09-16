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

---

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/membership-removal`
- **Что сделано:**
  1. Реализован модуль ``packages/core/src/membership-removal.ts``:
     - Импортирован существующий тип ``OrganizationMember`` из ``./ownership-transfer.js``.
     - Экспортированы типы:
       - ``RemovalCause`` = `'left' | 'removed_by_admin' | 'account_deleted'`
       - ``MembershipRemoval`` = `Readonly<{ members: readonly OrganizationMember[]; removedUserId: string; cause: RemovalCause; reassignedOwnerId: string | null; }>`
     - Реализована функция ``planMembershipRemoval``:
       - Строгий порядок проверок входных данных:
         1. `members` не массив либо запись неверной формы / дубликат `userId` — `{ field: 'members', reason: 'invalid_type' }`.
         2. `actorUserId` не непустая строка — `{ field: 'actorUserId', reason: 'invalid_type' }`; то же для `targetUserId`.
         3. `cause` не входит в список допустимых значений — `{ field: 'cause', reason: 'invalid_value' }`.
         4. Действующего нет среди участников — `{ field: 'actorUserId', reason: 'not_found' }`.
         5. Исключаемого нет среди участников — `{ field: 'targetUserId', reason: 'not_found' }`.
       - Проверка бизнес-правил:
         - Причина `left`: действующий и исключаемый обязаны совпадать (`actorUserId === targetUserId`), иначе `{ field: 'cause', reason: 'invalid_value' }`.
         - Причина `removed_by_admin`: действующий и исключаемый совпадать не должны, иначе `{ field: 'cause', reason: 'invalid_value' }`.
         - Роль действующего при `removed_by_admin` обязана быть `owner` либо `admin`, иначе `{ field: 'actorUserId', reason: 'not_allowed' }`.
         - Управляющий (`admin`) не может исключить владельца (`owner`) — `{ field: 'targetUserId', reason: 'not_allowed' }`.
         - Защита последнего участника: если в списке ровно один участник — `{ field: 'members', reason: 'last_member' }`.
         - Владелец не может уйти сам (`left`) либо быть исключён при `account_deleted` — `{ field: 'targetUserId', reason: 'owner_must_transfer' }`.
       - Формирование результата:
         - Новый замороженный список (`Object.freeze`) без исключённого пользователя, порядок остальных сохранён, исходный массив не изменяется, каждый элемент заморожен.
         - Поле `reassignedOwnerId` установлено в `null`.
         - Результирующий объект `MembershipRemoval` заморожен.
     - Реализована функция ``canRemoveMember``:
       - Возвращает ошибку проверки входных данных (`ValidationError`), если ввод некорректен.
       - Возвращает `ok(false)`, если отказ связан с бизнес-правилами (роли, владелец, последний участник).
       - Возвращает `ok(true)`, если удаление разрешено.
  2. Добавлены экспорты в ``packages/core/src/index.ts``:
     - ``RemovalCause``, ``MembershipRemoval``, ``planMembershipRemoval``, ``canRemoveMember``.
  3. **Оркестрация двумя моделями:**
     - Черновик: Flash (high).
     - Доработка и аудит краевых случаев и инвариантов: Gemini Pro (high).
  4. **Дисциплина ролей (PAIRED-TESTING):**
     - Кодер работал строго в ``packages/core/src/**`` своего пакета.
     - Файлы тестов не исследовались и не изменялись.
- **Гейт (локальный прогон):**
  - `npx eslint .` — **ПРОЙДЕН** (0 ошибок по всему репозиторию).
  - `npx tsc --noEmit -p packages/core` — **ПРОЙДЕН** (0 ошибок).
  - `npm run test:boundaries` — **ПРОЙДЕН** (4 из 4 проверок пройдены).
  - `npx vitest run packages/core` — **ПРОЙДЕН** (50 файлов тестов, 2573 теста успешно).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны).
- **Что спорно:**
  - Вопросов и разночтений нет, реализация строго соответствует спецификации.


---

## Отчёт тестировщика (agy-test)

- **Ветка:** `pair/membership-removal`
- **Что проверено:**
  1. Разработан независимый тестовый набор по тексту спецификации (без подглядывания в реализацию): [`packages/core/tests/membership-removal.test.ts`](file:///home/agy-test/business-platform/packages/core/tests/membership-removal.test.ts) (63 теста).
  2. Проверены все требования спецификации и контракты:
     - **Экспортируемые типы и функции:**
       - Экспортированы типы `RemovalCause`, `MembershipRemoval`.
       - Функции `planMembershipRemoval`, `canRemoveMember` экспортированы из `@krona/core`.
     - **Порядок проверок входных данных в `planMembershipRemoval` (строгий 1..5):**
       - 1. `members` не массив, содержит недопустимые элементы, запись неверной формы либо дубликаты `userId` — `{ field: 'members', reason: 'invalid_type' }`.
       - 2. `actorUserId` не непустая строка — `{ field: 'actorUserId', reason: 'invalid_type' }`; то же для `targetUserId`. Приоритет проверок соблюдён.
       - 3. `cause` не входит в `'left' | 'removed_by_admin' | 'account_deleted'` — `{ field: 'cause', reason: 'invalid_value' }`.
       - 4. Действующего нет среди участников — `{ field: 'actorUserId', reason: 'not_found' }`.
       - 5. Исключаемого нет среди участников — `{ field: 'targetUserId', reason: 'not_found' }`.
     - **Бизнес-правила выхода и исключения:**
       - Защита последнего участника организации (длина списка 1) — `{ field: 'members', reason: 'last_member' }`.
       - Причина `left`:
         - Требует совпадения действующего и исключаемого (`actorUserId === targetUserId`), иначе `{ field: 'cause', reason: 'invalid_value' }`.
         - Владелец не может уйти сам — `{ field: 'targetUserId', reason: 'owner_must_transfer' }`.
         - Управляющий (`admin`), участник (`member`), гость (`guest`) успешно выходят при совпадении с действующим.
       - Причина `removed_by_admin`:
         - Запрещено исключать самого себя (`actorUserId === targetUserId`) — `{ field: 'cause', reason: 'invalid_value' }`.
         - Роль действующего обязана быть `owner` либо `admin`, иначе `{ field: 'actorUserId', reason: 'not_allowed' }`.
         - Управляющий (`admin`) не может исключить владельца (`owner`) — `{ field: 'targetUserId', reason: 'not_allowed' }`.
         - Владелец может исключить администратора, участника, гостя.
         - Администратор может исключить другого администратора, участника, гостя.
       - Причина `account_deleted`:
         - Разрешена при совпадении и несовпадении действующего и исключаемого.
         - Разрешена при любой роли действующего (включая `guest` и `member`).
         - Запрещает исключение владельца — `{ field: 'targetUserId', reason: 'owner_must_transfer' }`.
     - **Иммутабельность и форма результата:**
       - Возвращается замороженный объект `MembershipRemoval` (`Object.isFrozen`).
       - Список `members` заморожен, все его элементы заморожены.
       - Исходный массив участников не изменяется, порядок оставшихся участников строго сохраняется.
       - Поле `reassignedOwnerId` всегда равно `null`.
     - **Предикат `canRemoveMember`:**
       - Ошибки входных данных (1..5) возвращаются как `ValidationError` (`isErr(result)`).
       - Отказ по бизнес-правилам (роли, владелец, последний участник, несовпадение участников для `left`/`removed_by_admin`) возвращается как `ok(false)`.
       - Разрешённое действие возвращается как `ok(true)`.
     - **Мутационная устойчивость (все 6 мутаций критериев приёмки):**
       - 1. Запрет на выход владельца снят (`owner_must_transfer`).
       - 2. Управляющему разрешено исключать владельца (`targetUserId: not_allowed`).
       - 3. Проверка роли действующего при исключении снята (`actorUserId: not_allowed`).
       - 4. Защита последнего участника снята (`members: last_member`).
       - 5. Причина `left` перестала требовать совпадения действующего и исключаемого (`cause: invalid_value`).
       - 6. Причина `account_deleted` начала позволять исключение владельца (`targetUserId: owner_must_transfer`).
     - **Отдельные проверки критериев приёмки:**
       - Организация ровно из одного участника.
       - Попытка исключить самого себя с причиной исключения.
       - Попытка уйти с причиной исключения.
       - Участник в списке дважды не встречается.
  3. Все 63 теста задачи в [`packages/core/tests/membership-removal.test.ts`](file:///home/agy-test/business-platform/packages/core/tests/membership-removal.test.ts) успешно пройдены.
  4. **Дисциплина ролей (PAIRED-TESTING):**
     - Тестировщик работал исключительно в каталоге `packages/core/tests/**` и файлах отчётов `agents/pair/**`.
     - Файлы реализации `packages/core/src/**` не исследовались и не модифицировались.
- **Гейт (полный прогон на ветке `pair/membership-removal`):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок по всему репозиторию).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (201 passed, 1 skipped; 9405 passed, 0 failed).
  - `npm run test:boundaries` — **ПРОЙДЕН** (4/4 проверки пройдены).
  - `npx vitest run packages/core/tests/membership-removal.test.ts` — **ПРОЙДЕН** (63 из 63 тестов зелёные).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны успешно).
