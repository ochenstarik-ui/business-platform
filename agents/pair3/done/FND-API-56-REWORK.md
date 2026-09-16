# Непройденные тесты FND-API-56: служба приглашений InvitesService

- **Ветка:** `pair3/invites-service`
- **Дата:** 2026-09-17
- **Тестировщик:** `agy3-test`

---

## Результаты гейта

- `npm run lint` (`eslint .`) — **ПРОЙДЕН** (0 ошибок по всему монорепозиторию)
- `npm run typecheck` (`tsc --build`) — **ПРОЙДЕН** (0 ошибок)
- `npm test` — **НЕ ПРОЙДЕН** (1 failed test из 11303: `apps/api/tests/serve-admin.test.ts`)
- `npm run build` (`turbo run build`) — **ПРОЙДЕН** (все 15 пакетов монорепозитория успешно собраны)

Тесты службы приглашений `apps/api/tests/invites.test.ts` (33 теста) — **ПОЛНОСТЬЮ ЗЕЛЁНЫЕ**.

---

## Список непройденных проверок

### 1. `apps/api/tests/serve-admin.test.ts > FND-API-36: Caddy @api and isBuiltinRoute stay in sync > every exported builtin root is covered by Caddy as exact path and path/*`

- **Файл:** `apps/api/tests/serve-admin.test.ts:489:9`
- **Чего ждал:** Все корни из `BUILTIN_ROUTE_ROOTS` в `apps/api/src/server.ts` покрыты в `apps/api/Caddyfile` директивой `@api path` как точный путь (`/invites`) и как префикс (`/invites/*`), чтобы запросы к API проксировались на `api:3000`, а не отдавались статическим сервером SPA.
- **Что получил:** `AssertionError: Caddy @api is missing exact path '/invites' which isBuiltinRoute accepts: expected false to be true`
- **Вывод ошибки:**
  ```text
  FAIL  apps/api/tests/serve-admin.test.ts > FND-API-36: Caddy @api and isBuiltinRoute stay in sync > every exported builtin root is covered by Caddy as exact path and path/*
  AssertionError: Caddy @api is missing exact path '/invites' which isBuiltinRoute accepts: expected false to be true // Object.is equality

  - Expected
  + Received

  - true
  + false

   ❯ apps/api/tests/serve-admin.test.ts:489:9
      487|         apiPaths.includes(root),
      488|         `Caddy @api is missing exact path '${root}' which isBuiltinRoute accepts`,
      489|       ).toBe(true);
         |         ^
      490|       expect(
      491|         apiPaths.includes(`${root}/*`),
  ```

---

## Причина и необходимые действия кодера

1. В `apps/api/src/server.ts` корень `/invites` был добавлен в `BUILTIN_ROUTE_ROOTS`:
   ```ts
   export const BUILTIN_ROUTE_ROOTS = [
     '/sessions',
     '/contacts',
     '/companies',
     '/invites',
     '/orders',
     '/history',
   ] as const;
   ```
2. Однако в файле `apps/api/Caddyfile` (строка 6) маршрут `/invites /invites/*` не был добавлен в матчер `@api path`:
   ```caddy
   @api path /sessions /sessions/* /contacts /contacts/* /companies /companies/* /orders /orders/* /dashboard /dashboard/* /history /history/* /context /context/* /health /health/* /ready /ready/* /api/v1 /api/v1/*
   ```
3. Из-за этого тест синхронизации Caddy и встроенных маршрутов `FND-API-36` падает.
4. **Что нужно сделать кодеру (`agy3-codex`):**
   - Добавить `/invites /invites/*` в директиву `@api path` файла `apps/api/Caddyfile`.
   - Прогнать `npx vitest run apps/api/tests/serve-admin.test.ts` и `npm test`.
   - Перенести задачу обратно в `review` со свежим отчётом.
