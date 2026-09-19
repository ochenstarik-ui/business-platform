# Post-merge audit — grok — d4d8b997

- **Аналитик:** grok
- **Диапазон:** `2cae12c5769026f890ee978fa44d19cf8b254b20..d4d8b9977df7da019d093f24cea1e2e39b395cf7`
- **Короткий SHA:** `d4d8b997`
- **Merge tip:** d4d8b997 — Merge pull request 'FND-API-77 — назначить сотруднику должность, заведённую владельцем' (#714) from acc-api77 into main
- **Объём diff:** `apps/api/src/members.ts`, `apps/api/tests/members.test.ts`; `packages/core/src/role-assignment.ts`, `packages/core/src/membership-removal.ts` + их тесты; docs/отчёт pair3 FND-API-77; `VALIDATION-REPORT.md`
- **Дата:** 2026-09-19 (UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` в worktree `/home/box/krona/wt-grok-analyst`; сверка вызовов `canAssignRole` / `planMembershipRemoval` / `roleRank`; чтение соседнего `RolesService.create` / `WRITE_ROLES` / `ALL_API_PERMISSIONS` (вне diff) только чтобы оценить поверхность прав должности. Сканеры в этом тике не гонялись.

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`, `agents/pair3/done`) не читались.

## Находки

### 1. Высокая — назначение должности смотрит только на имя/ранг, не на набор прав роли

**Суть:** FND-API-77 вводит `tenantRoleNames` и ставит любую заведённую должность на ступень `member` (2). `canAssignRole` разрешает owner/admin назначить такое имя, если оно есть в списке; `MembersService.assignRole` передаёт только `roles.map(name)` и пишет `role_id` без чтения `roles.permissions`. Правило «не выше своего ранга» для кастомной должности всегда истинно (2 < 3/4), поэтому админ может выдать гостю/участнику должность, чьи permissions шире, чем у встроенного `admin` (например `organization:write`, `settings:write` или почти весь `ALL_API_PERMISSIONS`). Имя `owner` по-прежнему нельзя назначить через этот путь, но должность с тем же набором прав и другим именем — можно. Создание таких ролей уже открыто через `RolesService.create` + `WRITE_ROLES` (`members:write` | `organization:write`) и `normalizeRolePermissions` без потолка относительно актора (соседний код, не в diff); этот merge делает их **раздаваемыми** по лестнице «как member».
**Место:** `packages/core/src/role-assignment.ts` ~34–37, ~70–115 (`ladderRank` / `canAssignRole`); `apps/api/src/members.ts` ~136–142, ~517–535 (`tenantRoles` без permissions, вызов `canAssignRole`); контраст вне diff: `apps/api/src/roles.ts` ~42–44, ~191–205, ~427–468.
**Сценарий отказа:** админ (или владелец) с `members:write` уже создал роль «Суперкассир» с `organization:write` + `settings:write` (или полным списком API) → `assignRole(guestId, 'Суперкассир')` → 200 → сессия гостя получает права выше встроенного admin/member, хотя лестница считала назначение «на ступень member».
**Уверенность:** подтверждено (код назначения не читает permissions; ранг кастомной роли зафиксирован как member; create принимает любой поднабор ALL_API)
**Severity:** высокая

### 2. Низкая — `resolveActorRole` берёт `context.roles[0]`, если нет встроенной роли

**Суть:** при отсутствии built-in в `context.roles` функция возвращает первый элемент массива. Порядок в контексте не специфицирован; при нескольких кастомных ролях у одного пользователя выбранная «акторская» должность зависит от порядка выдачи токена/контекста. На `canAssignRole` это почти не влияет (любая кастомная → `not_allowed` для назначения), но на `planMembershipRemoval` подмена роли актора на `roles[0]` вместо строки из БД может расходиться с фактической `user_roles` строкой, если массивы когда-либо разъедутся.
**Место:** `apps/api/src/members.ts` ~188–196; использование при remove ~605–612.
**Сценарий отказа:** контекст несёт `['Грузчик','Кассир']` без built-in → актор считается «Грузчик»; при ином порядке — «Кассир». Пока обе на одной ступени, правило исключения совпадает; при будущем разном ранге кастомных ролей поведение станет недетерминированным.
**Уверенность:** подозрение (сейчас все кастомные равны member; баг проявится при усложнении лестницы)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, `number`/`parseFloat`/`toFixed`, графиков.

### Изоляция арендаторов / RLS / SQL / секреты

- `tenantRoles`: `SELECT id, name FROM roles WHERE tenant_id = $1` — параметризовано, без конкатенации имён.
- Назначение чужого имени («Грузчик» другого tenant) → `invalid_role` / нет UPDATE; тест покрывает.
- Секретов в diff нет.

### XSS / отражение

- Нового HTML-рендера нет; имена ролей уходят в JSON. UI вне diff.

### Локали / хост TZ

- Имена должностей — свободные строки (в т.ч. «Кассир»); сравнение точное, без `toLowerCase`/`localeCompare` хоста. Зависимостей от TZ нет.

### Иерархия / исключение (кроме находки 1)

- Держатель кастомной должности не назначает никого (`actorRole !== owner|admin` → `not_allowed`); permissions не поднимают его до admin, пока в `context.roles` есть имя должности — покрыто тестами.
- Исключение: кастомная должность валидна в `planMembershipRemoval` при переданном списке; без списка — `invalid_type`; holder не может remove-by-admin.
- `owner` по-прежнему только через ownership transfer; admin не трогает admin/owner.
- Матрица 64 комбинаций built-in с переданным списком совпадает с прежней (тест).

### Вакуумные тесты

- Добавлены отказные кейсы (чужой tenant, неизвестное имя, cashier + members:write не назначает, spy на передачу списка имён). `skip`/`it.fails` на дефекте не видно. Отказы проверяют `ValidationError.details` и отсутствие UPDATE — не вакуум.

### Регрессии API

- Тип `Member.role: string` согласован с свободными именами; invite-путь по-прежнему зовёт `roleRank` без `tenantRoleNames` (built-in only) — вне этого merge, регрессии FND-API-77 не видно.

## Сводка severity

| Severity | Count |
|----------|------:|
| критическая | 0 |
| высокая | 1 |
| средняя | 0 |
| низкая | 1 |
