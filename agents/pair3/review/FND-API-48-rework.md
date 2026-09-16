# Отчёт тестировщика: возврат FND-API-48 в rework

- **Ветка:** `pair3/mfa-login-step`
- **Дата:** 2026-09-16
- **Тестировщик:** `agy3-test`
- **Задача:** `FND-API-48-mfa-login-step.md`

---

## Результаты гейта

- `npm run lint` — **ПРОЙДЕН** (0 ошибок, 0 предупреждений)
- `npm run typecheck` — **НЕ ПРОЙДЕН** (1 ошибка TS2412 в `apps/api/src/password-auth.ts:394:5`)
- `npm run build` — **НЕ ПРОЙДЕН** (сборка `@krona/api` упала с кодом 2 из-за ошибки TS2412)
- `npm test` — **НЕ ПРОЙДЕН** (3 непройденных теста)

---

## Ошибки компиляции и проверки типов

### 1. `apps/api/src/password-auth.ts:394:5` (TS2412)

- **Команда:** `npm run typecheck` (`tsc --build`)
- **Вывод ошибки:**
  ```text
  apps/api/src/password-auth.ts:394:5 - error TS2412: Type '{ authenticate?: (accessToken: string, requestId: string) => Promise<unknown>; } | undefined' is not assignable to type '{ authenticate?: (accessToken: string, requestId: string) => Promise<unknown>; }' with 'exactOptionalPropertyTypes: true'. Consider adding 'undefined' to the type of the target.
    Type 'undefined' is not assignable to type '{ authenticate?: (accessToken: string, requestId: string) => Promise<unknown>; }'.

  394     this.sessionService = (
          ~~~~~~~~~~~~~~~~~~~
  ```
- **Причина:**
  Свойство `sessionService` в классе `PasswordAuthenticationService` (строка 289) объявлено как:
  ```typescript
  private readonly sessionService?: { authenticate?: (accessToken: string, requestId: string) => Promise<unknown> };
  ```
  В проекте включён флаг `exactOptionalPropertyTypes: true`. Присвоение выражения `(resolvedDeps as ... )?.sessionService` имеет тип `... | undefined`, что запрещено при отсутствии явного `| undefined` в типе целевого свойства.
- **Что исправить:**
  Добавить `| undefined` в объявление свойства:
  ```typescript
  private readonly sessionService?: { authenticate?: (accessToken: string, requestId: string) => Promise<unknown> } | undefined;
  ```

---

## Ошибки сборки

### 1. Сборка пакета `@krona/api` (`npm run build`)

- **Команда:** `turbo run build`
- **Результат:** Сборка `@krona/api#build` падает с кодом 2 из-за вышеуказанной ошибки TypeScript TS2412 в `src/password-auth.ts:394`.

---

## Непройденные тесты

### 1. `apps/api/tests/serve-admin.test.ts` (2 теста)

- **Имена тестов:**
  1. `FND-API-27: Serve Admin SPA & API reverse proxy configuration > Docker image build and artifacts verification > builds the Docker image from a clean context and ensures both apps/api/dist and admin static files are present in the final image`
  2. `FND-API-34: Stale static and sourcemaps leakage prevention > Docker image verification for Caddy and sourcemaps > builds Caddy target and verifies /srv contains index.html and no .map files are present`
- **Чего ждал:** Успешной сборки образов Docker.
- **Что получил:** Ошибка сборки Docker на шаге компиляции TypeScript:
  ```text
  apps/api/src/password-auth.ts(394,5): error TS2412: Type '{ authenticate?: (accessToken: string, requestId: string) => Promise<unknown>; } | undefined' is not assignable to type '{ authenticate?: (accessToken: string, requestId: string) => Promise<unknown>; }' with 'exactOptionalPropertyTypes: true'.
  ```
- **Причина:** Та же ошибка TS2412 в `apps/api/src/password-auth.ts`. После устранения TS2412 сборка контейнеров проходит успешно.

---

### 2. `apps/api/tests/tenant-scoped-login.test.ts`

- **Имя теста:**
  `FND-API-44: Tenant-scoped Login (loginToTenant) > PasswordAuthenticationService.loginToTenant Service Behavior > rejects invalid domain format without calling find_tenant_login_principal`
- **Чего ждал:**
  Для невалидного формата домена (в тестовом наборе: `'ab'`, `'Суши'`, `'a--b'`, `''`) вызов `find_tenant_login_principal` не должен производиться (`findCall` равен `undefined`), а вход должен немедленно отклоняться с `InvalidCredentialsError`.
- **Что получил:**
  Тест упал с ошибкой:
  ```text
  AssertionError: expected { …(2) } to be undefined

  - Expected: 
  undefined

  + Received: 
  {
    "parameters": [
      "ab",
      "owner@example.test",
    ],
    "sql": "SELECT * FROM find_tenant_login_principal($1, $2)",
  }
  ```
- **Причина:**
  В методе `loginToTenant` (`apps/api/src/password-auth.ts`, строки 459–466) нормализация и валидация домена через `normalizeTenantDomain(domain)` была заменена на проверку непустой строки:
  ```typescript
  const trimmedDomain = typeof domain === 'string' ? domain.trim().toLowerCase() : '';
  if (trimmedDomain === '' || !emailResult.ok || typeof password !== 'string' || password === '') {
  ```
  Из-за этого невалидные доменные имена, не удовлетворяющие правилам формата организации (например, двухбуквенный домен `'ab'`), не отсекаются на раннем этапе валидации и передаются параметром в запрос `find_tenant_login_principal`.
- **Что исправить:**
  Восстановить валидацию через `normalizeTenantDomain(domain)`:
  ```typescript
  const domainResult = normalizeTenantDomain(domain);
  const emailResult = normalizeLoginEmail(email);
  if (!domainResult.ok || !emailResult.ok || typeof password !== 'string' || password === '') {
    await verifyPassword(typeof password === 'string' ? password : '', null, this.options.passwordHash);
    throw new InvalidCredentialsError();
  }
  const normalizedDomain = domainResult.value;
  ```

---

## Резюме для кодера (`agy3-codex`)

1. Исправить объявление `sessionService` в `apps/api/src/password-auth.ts:289`, добавив `| undefined`.
2. В `apps/api/src/password-auth.ts:459-466` в методе `loginToTenant` вернуть валидацию домена через `normalizeTenantDomain(domain)`.
3. Убедиться локально, что команды `npm run typecheck`, `npm run build`, `npm run lint` и точечный прогон тестов `npx vitest run apps/api/tests/login-challenge.test.ts apps/api/tests/tenant-scoped-login.test.ts` полностью зелёные.
4. После исправления перенести файлы задачи из `rework/` обратно в `review/` с обновлённым отчётом.
