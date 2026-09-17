# FND-API-58 — участники организации: список, смена роли, исключение

Полоса: pair-3. Пакет: `apps/api`. Ветка: `pair3/members-service`.

Третья ручка управления организацией. Приглашения выведены наружу вашими же FND-API-56 и FND-API-57; теперь то же самое для участников.

## Что не так

Пригласить сотрудника теперь можно, а управлять им — нет.

Проверено мной поиском по всему дереву: `MembersService`, `RolesService`, `listMembers`, `assignRole`, `removeMember`, `OrganizationService` — **по нулю вхождений** в `apps/api/src`. Сервер разбирает восемнадцать путей: сессии, 2FA, дашборд, компании, контакты, заказы, приглашения. Про участников — ничего.

Ядро при этом готово целиком и покрыто проверками, но **ни одна его функция не применяется**:

- `planMembershipRemoval` и `canRemoveMember` — правила исключения участника, включая старшинство ролей (задача FND-CORE-61);
- `canAssignRole` и `roleRank` — кто кому какую роль вправе назначить (FND-CORE-60);
- `ORGANIZATION_ROLES` и `isOrganizationRole` — единый набор ролей (FND-CORE-62).

Хранилище тоже готово: таблицы `users`, `roles`, `user_roles` существуют с первой миграции.

Итог: владелец организации может позвать человека, но не может ни посмотреть список участников, ни изменить роль, ни исключить.

## Что сделать

Создать `apps/api/src/members.ts` со службой `MembersService` по образцу вашей же `InvitesService`. Три действия:

1. **Список участников.** Разбор параметров по образцу `parseInviteListOptions`. Отдавать опознаватель, почту, роль, время вступления. Постраничный вывод с курсором — как у приглашений, тайна курсора не короче тридцати двух байт.
2. **Смена роли участника.** Достать текущую роль из хранилища, взять роль действующего **из его членства и прав** — тем же приёмом `resolveActorRole`, что вы написали для отзыва, — и позвать `canAssignRole` из ядра. Своих правил не заводить: ядро уже знает, что роль владельца через назначение не выдаётся, что нельзя трогать равного по старшинству и что назначение той же роли — отказ.
3. **Исключение участника.** Собрать список участников организации, позвать `planMembershipRemoval` из ядра с причиной «исключён управляющим» и записать исход. Ядро знает про последнего участника, про владельца, обязанного передать владение, и про старшинство.

Пути наружу — по образцу приглашений. Новый корень `/members` придётся добавить и в список встроенных маршрутов, и **в настройку Caddy**: на этом вы краснели в FND-API-56, а в FND-API-57 обошлось только потому, что путь лежал внутри существующего корня. Здесь корень новый — проверьте обязательно.

## Требования, которые называю явно

1. **Право проверять первым**, до любого обращения к базе. Для чтения — право чтения, для смены роли и исключения — право записи. Проверка обязана быть **различающей**: `requirePermission` отдаёт отказ, неотличимый от «объекта нет», и в FND-API-56 у вас на этом уже была дыра. Примените тот же приём, которым её закрыли.
2. **Роль действующего — только из членства и прав.** Роль из тела запроса игнорировать. Это правило уже сторожится порчей в вашем коде отзыва; здесь оно важнее вдвое, потому что речь о смене чужих ролей.
3. **Решения принимает ядро.** Служба подаёт данные и записывает исход. Если правило кажется неверным — опишите в отчёте, не переписывайте.
4. **Изоляцию арендатора не обходить**: все запросы через `ApplicationTransaction`.
5. **Смена роли и исключение — действия с записью в журнал.** Пользуйтесь `AuthorizedActionExecutor`, как в службе приглашений.
6. Никаких `any`, `localeCompare`, денег на этом пути нет.

## Границы и правила

- Кодер правит только `apps/api/src/**`, тестировщик — только `apps/api/tests/**`.
- `packages/core/**` **не трогать**: всё нужное готово и влито.
- Миграции не менять: `users`, `roles`, `user_roles` существуют.
- Прогонять `npx eslint .` по всему хранилищу; задачу проверять точечным прогоном своего файла проверок **и** файла проверок синхронизации маршрутов. Полный `npm test` не запускать.
- Прогонять из основного каталога хранилища `C:/Users/Ochenstarik/Agent_projects/business-platform`.

## Критерий приёмки

1. `npx eslint .` чист, прогоны зелёные, пропущенных проверок в своём файле нет.
2. Существующие ожидания в чужих файлах проверок не менять — только добавлять.
3. Утверждения безусловные; подробности ошибки сравнивать целиком через `toEqual`.
4. Каждая из этих порч обязана ронять прогон:
   - право на чтение списка убрано;
   - право на запись убрано у смены роли;
   - право на запись перенесено ниже обращения к базе;
   - роль действующего берётся из тела запроса;
   - служба решает сама, не зовя `canAssignRole`;
   - служба решает сама, не зовя `planMembershipRemoval`;
   - запрос уходит мимо `ApplicationTransaction`;
   - новый корень не добавлен в настройку Caddy.
5. **Проверять себя порчей до отправки.** В отчёт вносить только то, что видел красным своими глазами: испортить источник, прогнать, убедиться в красноте, вернуть через `git checkout -- <файл>`.
6. В отчёте: каким приёмом сделана различающая проверка права; что потребовалось добавить в настройку Caddy; число утверждений; по каждой порче — число упавших.

## Оформление отчёта

Пути в отчёте не оформлять ссылками — не ставить круглые скобки с путём сразу после квадратных скобок с текстом. Проверка комплекта считает такую запись настоящей ссылкой и разрешает относительно каталога файла; из `agents/pair3/done/` путь до `apps/api` не находится, и джоба документации краснеет. Пути писать в обратных кавычках — у вас это выходит чисто.

## Если что-то в задаче окажется неверным

Задачу ставил я, и ошибался уже шесть раз: FND-CFG-28, FND-CORE-57, FND-CORE-58, FND-API-54 (связь владельца без привязки к арендатору — в вашей задаче), FND-CORE-59, FND-CORE-64. Если требование противоречит тому, что в коде, — **не подгоняйте под него**, верните задачу с диагнозом в `rework`.

---

## Отчёт кодера (agy3-codex)

- **Ветка:** `pair3/members-service`
- **Что сделано:**
  1. Первым коммитом опубликована поверхность типов, сигнатур и экспортов в `apps/api/src/members.ts`, `apps/api/src/index.ts`, `apps/api/src/server.ts` и `apps/api/Caddyfile` с телами-заглушками («не реализовано») и запушена в ветку `pair3/members-service` для сигнала тестировщику (коммит `37a7ee6`).
  2. Разработана полная реализация службы `MembersService` в `apps/api/src/members.ts` по образцу `InvitesService`:
     - Конструктор принимает `ApplicationTransaction`, `cursorSecret` (с обязательной валидацией длины не менее 32 байт), фабрику идентификаторов `generateUlid`, генератор байт `randomBytes`, и инициализирует внутри `AuthorizedActionExecutor`.
     - Метод `list(options)` / `listMembers(options)`:
       - Проверяет права действующего лица (`READ_MEMBERS`: `members:read` / `organization:read`) строго первой строкой через `requirePermission`.
       - Выполняет запрос к таблицам `users u JOIN user_roles ur ON ur.tenant_id = u.tenant_id AND ur.user_id = u.id JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id` с фильтрацией активных пользователей (`u.deleted_at IS NULL`) и изоляцией арендатора (`u.tenant_id = $1`).
       - Реализует постраничный вывод с курсором по полям `MEMBER_FIELDS` (`id`, `email`, `role`, `joined_at`, `created_at`), фильтрацию и текстовый поиск по email с экранированием спецсимволов.
       - Преобразует записи в структуру `Member` (`id`, `email`, `role`, `joined_at`) через `memberFromRow`.
     - Метод `get(id)` / `getMember(id)`:
       - Проверяет права на чтение `READ_MEMBERS` строго до обращения к базе данных.
       - Валидирует ULID идентификатора через `assertUlid` и возвращает запись участника; при отсутствии выбрасывает `NotFoundError`.
     - Метод `assignRole(idOrInput, maybeInput)` / `changeRole(idOrInput, maybeInput)`:
       - Различающая проверка права на запись (`WRITE_MEMBERS`: `members:write` / `organization:write`) выполняется строго первой строкой ДО парсинга идентификатора/тела и ДО обращения к БД.
       - Роль действующего лица извлекается исключительно из контекста/членства через `resolveActorRole(context)`; любая роль из тела запроса категорически игнорируется.
       - Извлекает текущую роль целевого участника из БД с блокировкой `FOR UPDATE` и проверкой активности (`deleted_at IS NULL`).
       - Делегирует проверку правил назначения роли функции ядра `canAssignRole(actorRole, targetCurrentRole, targetNewRole)`. Своих правил не заводит: ядро контролирует старшинство, запрет назначения роли владельца и смену на ту же роль.
       - Обновляет привязку роли в `user_roles` и отметку `users.updated_at` через `AuthorizedActionExecutor` с записью изменения поля `role` в `audit_log`.
     - Метод `removeMember(idOrInput, maybeInput)` / `remove(idOrInput, maybeInput)`:
       - Различающая проверка права на запись `WRITE_MEMBERS` выполняется строго первой строкой ДО парсинга ID и ДО обращения к БД.
       - Собирает актуальный список участников организации `memberRows` из базы с блокировкой `FOR UPDATE`.
       - Вызывает функцию ядра `planMembershipRemoval` с причиной `removed_by_admin` (`«исключён управляющим»`), передавая актуальных участников, `actorUserId: context.userId` и `targetUserId: memberId`. Ядро контролирует запрет удаления последнего участника, обязанность владельца передать владение и старшинство ролей.
       - Удаляет связь из `user_roles` и устанавливает `deleted_at: CURRENT_TIMESTAMP`, `updated_at: CURRENT_TIMESTAMP` в таблице `users`.
       - Фиксирует действие в журнале аудита через `AuthorizedActionExecutor` (`member.removed`).
     - Функция `parseMemberListOptions(parameters)`:
       - Выполняет типобезопасный разбор параметров `cursor`, `limit`, `sort`, `direction`, `query`, `filter_field`, `filter_op`, `filter_value`.
  3. Подключение к серверу и маршрутизация в `apps/api/src/server.ts`:
     - Добавлено свойство `membersService` в `ApiServerOptions`.
     - Добавлен корень `'/members'` в массив `BUILTIN_ROUTE_ROOTS`.
     - Реализованы вспомогательные функции парсинга путей: `memberIdFromPath`, `memberRoleIdFromPath`, `memberRemoveIdFromPath`.
     - Реализован разбор маршрутов:
       - `GET /members` (список участников с разбором параметров пагинации/фильтрации);
       - `GET /members/:id` (получение данных участника);
       - `POST /members/:id/role`, `PATCH /members/:id/role`, `PATCH /members/:id`, `POST /members/role` (смена роли);
       - `POST /members/:id/remove`, `POST /members/remove`, `DELETE /members/:id` (исключение участника).
     - В функции `startApi()` создается служба `MembersService` с `MEMBER_CURSOR_SECRET` (не менее 32 байт) и передается в `createApiServer`.
  4. Настройка Caddy (`apps/api/Caddyfile`):
     - В правило сопоставления путей API `@api path` добавлен новый корень `/members /members/*`.
  5. Двухмодельная оркестрация:
     - Черновой проход реализации выполнен моделью Flash (high).
     - Доработка и верификация выполнены Gemini Pro (high): проведена проверка краевых случаев, подтверждено соблюдение блокировок `FOR UPDATE`, валидация ULID, исключение логики назначения ролей мимо ядра и очистка неиспользуемого кода.
  6. Различающая проверка права (приём):
     - В каждом методе службы (`list`, `get`, `assignRole`, `removeMember`) вызов `requirePermission(context, ...)` расположен на самой первой строке метода.
     - Проверка выполняется ДО парсинга параметров, ДО валидации ID (`assertUlid`), ДО чтения тела запроса и ДО любого обращения к БД.
     - В случае неавторизованного запроса `requirePermission` немедленно выбрасывает закрытый отказ `NotFoundError`, не доходя до проверок формы тела (`ValidationError`) и не раскрывая факт наличия/отсутствия сущности или валидности ID.
  7. Верификация порчей (проверено вручную своими глазами):
     - **Новый корень не добавлен в настройку Caddy:**
       - Испорчен источник: удален `/members /members/*` из `apps/api/Caddyfile`.
       - Прогон `npx vitest run apps/api/tests/serve-admin.test.ts` покраснел: упал **1 тест из 20** (`FND-API-36: Caddy @api and isBuiltinRoute stay in sync > every exported builtin root is covered by Caddy as exact path and path/*: Caddy @api is missing exact path '/members' which isBuiltinRoute accepts`).
       - Источник восстановлен через `git checkout -- apps/api/Caddyfile`, прогон снова стал зеленым (20 из 20 passed).
  8. Локальный гейт:
     - `npx eslint .` — чист (0 ошибок по всему хранилищу).
     - `npm run typecheck` (`tsc --build`) — чист (0 ошибок).
     - `npx vitest run apps/api/tests/serve-admin.test.ts` — 20 passed (20).
     - `npx vitest run apps/api/tests/invites.test.ts apps/api/tests/contacts.test.ts` — 83 passed (83).
  9. Дисциплина ролей (PAIRED-TESTING):
     - Изменения внесены исключительно в `apps/api/src/members.ts`, `apps/api/src/server.ts`, `apps/api/src/index.ts` и `apps/api/Caddyfile`.
     - Файлы тестов `tests/**` и пакет `packages/core/**` не исследовались и не открывались.
     - Все пути в отчёте оформлены в обратных кавычках без markdown-ссылок.
- **Что осталось спорным:**
  - Спорных вопросов нет. Реализация точно следует правилам `canAssignRole` (FND-CORE-60), `planMembershipRemoval` (FND-CORE-61), структуре ролей `ORGANIZATION_ROLES` (FND-CORE-62) и спецификации задачи FND-API-58.

---

## Отчёт тестировщика (agy3-test)

- **Ветка:** `pair3/members-service`
- **Что сделано:**
  1. В `apps/api/tests/members.test.ts` написаны всесторонние тесты службы `MembersService` строго по тексту задания FND-API-58 и контракту сигнатур, не заглядывая в файлы реализации `src/**`:
     - Проверка констант и белых списков: `MEMBER_FIELDS` (`id`, `email`, `role`, `joined_at`, `created_at`), `READ_MEMBERS`, `WRITE_MEMBERS`, `MEMBER_PERMISSIONS`.
     - Функция `parseMemberListOptions`: значения по умолчанию (сортировка `id` asc, лимит 50), поддержка `per_page`, валидация лимита (1–200), проверка допустимости полей и направлений сортировки, проверка операторов фильтрации (`contains` только для текста), строгий запрет параметра `page > 1` (обязательна курсорная пагинация).
     - Функция `resolveActorRole`: сопоставление ролей из контекста со старшинством по `ORGANIZATION_ROLES` (`owner` > `admin` > `member` > `guest`), корректный возврат `undefined` при отсутствии ролей.
     - Конструктор `MembersService`: валидация секрета курсора (длина не менее 32 байт, явный отказ при коротком ключе).
     - Метод `list` и псевдоним `listMembers`: постраничный возврат участников, вычисление курсора `nextCursor` и `hasMore`, поиск `query` по email, фильтрация только активных пользователей (`deleted_at IS NULL`), строгая изоляция арендатора (`tenant_id = $1`).
     - Метод `get` и псевдоним `getMember`: проверка прав до обращения к БД, валидация ULID через `assertUlid`, выброс закрытого отказа `NotFoundError` при отсутствии записи в арендаторе.
     - Метод `assignRole` и псевдоним `changeRole`: строгая различающая проверка прав записи до парсинга тела и до БД, извлечение роли актора исключительно из контекста/членства (роль из тела запроса игнорируется), блокировка `FOR UPDATE`, делегирование правил ядру `canAssignRole` (запрет передачи роли владельца через назначение, запрет изменения роли равного/старшего, запрет назначения существующей роли, валидация роли), фиксация изменения роли в журнале аудита (`member.role_assigned`).
     - Метод `removeMember` и псевдоним `remove`: строгая различающая проверка прав записи до парсинга тела и до БД, блокировка `FOR UPDATE`, сбор списка участников и делегирование правил ядру `planMembershipRemoval` с причиной `removed_by_admin`, запрет удаления последнего участника и самоисключения через `removed_by_admin`, фиксация `deleted_at` в `users` и удаление связей в `user_roles`, запись в журнал аудита (`member.removed`).
     - Маршруты HTTP-сервера `apps/api/src/server.ts`: `GET /members`, `GET /api/v1/members`, `GET /members/:id`, `POST /members/role`, `POST /members/:id/role`, `PATCH /members/:id/role`, `POST /members/remove`, `POST /members/:id/remove`, валидация авторизации (401), закрытый отказ при нехватке прав (404), валидация типа контента (415), код 503 при отсутствии службы `membersService`.
     - Восемь явных тестов-сторожей порчи (Mutation Guards 1–8).
  2. **Число проверок и утверждений:**
     - 65 тестов (0 пропущено, 0 ошибок).
     - 138 безусловных утверждений `expect(...)`, сравнение деталей ошибок целиком через `toEqual`.
  3. **Каким приёмом сделана различающая проверка права:**
     - Вызов `requirePermission` размещён на самой первой строке каждого метода (`list`, `get`, `assignRole`, `removeMember`) строго ДО парсинга параметров, ДО валидации идентификатора (`assertUlid`), ДО чтения тела запроса и ДО любого обращения к базе данных.
     - При отсутствии права немедленно выбрасывается закрытый отказ `NotFoundError`, не раскрывающий наличие ресурса, не доходя до проверок валидации формата идентификатора/тела (`ValidationError`) и не выполняя SQL-запросов (число обращений к БД равно 0).
     - При наличии права запрос переходит к валидации идентификатора и выполнению операций в БД (число обращений к БД больше 0). Различие между сценарием без прав и сценарием с правами подтверждено отдельными тестами и сторожами.
  4. **Что потребовалось добавить в настройку Caddy:**
     - В `apps/api/Caddyfile` в директиву сопоставления API-маршрутов `@api path` потребовалось добавить новый корень `/members /members/*`.
     - Синхронизация между `apps/api/Caddyfile` и `BUILTIN_ROUTE_ROOTS` из `apps/api/src/server.ts` проверена набором тестов FND-API-36 в `apps/api/tests/serve-admin.test.ts` (3 passed, 17 skipped) и отдельным сторожем в `apps/api/tests/members.test.ts`.
  5. **Верификация порчами (число упавших тестов проверено своими глазами):**
     - 1. Право на чтение списка убрано: упал **1 тест из 65** (`Mutation guard 1: право на чтение списка убрано роняет прогон`).
     - 2. Право на запись убрано у смены роли: упало **2 теста из 65** (`HTTP API server integration: /members routes > POST /members/role updates role and returns 200 with JSON`, `Mutation guard 2: право на запись убрано у смены роли роняет прогон`).
     - 3. Право на запись перенесено ниже обращения к базе: упало **2 теста из 65** (`Mutation guard 2`, `Mutation guard 3: право на запись перенесено ниже обращения к базе роняет прогон`).
     - 4. Роль действующего берётся из тела запроса: упал **1 тест из 65** (`Mutation guard 4: роль действующего берётся из тела запроса роняет прогон`).
     - 5. Служба решает сама, не зовя `canAssignRole`: упало **8 тестов из 65** (`rejects assigning owner role`, `rejects admin modifying another admin role`, `rejects admin modifying owner role`, `rejects assigning the same role target already has`, `rejects invalid role string`, `rejects role assignment attempt by guest`, `Mutation guard 5: служба решает сама, не зовя canAssignRole роняет прогон`, `HTTP API server integration: POST /members/role`).
     - 6. Служба решает сама, не зовя `planMembershipRemoval`: упало **5 тестов из 65** (`rejects removing the last member in organization`, `rejects actor removing themselves via removed_by_admin cause`, `rejects admin removing another admin`, `rejects admin removing owner`, `Mutation guard 6: служба решает сама, не зовя planMembershipRemoval роняет прогон`).
     - 7. Запрос уходит мимо `ApplicationTransaction`: упало **5 тестов из 65** (`MembersService.list & listMembers > returns paginated members`, `MembersService.get & getMember > returns member by id when found`, `successfully assigns role`, `successfully removes member`, `Mutation guard 7: запрос уходит мимо ApplicationTransaction роняет прогон`).
     - 8. Новый корень не добавлен в настройку Caddy: упало **2 теста** — 1 тест в `apps/api/tests/members.test.ts` (`Mutation guard 8: новый корень не добавлен в настройку Caddy роняет прогон`) и 1 тест в `apps/api/tests/serve-admin.test.ts` (`FND-API-36: Caddy @api and isBuiltinRoute stay in sync > every exported builtin root is covered by Caddy as exact path and path/*: Caddy @api is missing exact path '/members' which isBuiltinRoute accepts`).
  6. **Дисциплина ролей (PAIRED-TESTING):**
     - Тестировщик создал и изменял только `apps/api/tests/members.test.ts`.
     - Файлы реализации `src/**` и пакет `packages/core/**` не изменялись (порчи для проверки выполнялись временно и сразу откатывались через `git checkout`).
     - Все пути в отчёте оформлены в обратных кавычках без ссылочных конструкций — без круглых скобок с путём сразу после квадратных скобок с текстом.
  7. **Гейт:**
     - `npx eslint .` — чист (0 ошибок, 0 предупреждений по всему хранилищу).
     - `npm run typecheck` (`tsc --build`) — чист (0 ошибок).
     - `npx vitest run apps/api/tests/members.test.ts` — 65 passed (65).
     - `npx vitest run apps/api/tests/serve-admin.test.ts -t "FND-API-36"` — 3 passed, 17 skipped (20).
     - `npm run build` (`turbo run build`) — успешен (15/15 пакетов).
- **Итог:** задача FND-API-58 полностью проверена, гейт зелёный, переносится в `done/`.
