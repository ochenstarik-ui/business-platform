# FND-API-86 — замечание приёмки: проверка К3 не стережёт `transaction.ts`

Кому: тестировщику pair-3. Кодеру правок нет — `apps/api/src` принят.

## Что нашёл

Три порчи из четырёх упали. Выжила эта:

```
apps/api/src/transaction.ts:
-    if (!isUlid(context.tenantId) || !isUlid(context.userId)) {
+    if (context.tenantId.length !== 26 || !isUlid(context.userId)) {
```

Все 48 проверок зелёные. Причина: отказ на `tenantId = 'Z' + '0'.repeat(25)` приходит не из
`ApplicationTransaction.execute`, а глубже — из `withTenantConnection` в
`packages/db/src/tenant-connection.ts:22`, который сам зовёт `assertUlid(tenantId)` до
соединения. Проверка ждёт `rejects.toThrow()` без уточнения, поэтому её устраивает любой отказ,
откуда бы он ни пришёл. Собственную проверку `transaction.ts` она не видит.

Проверил пробой: под этой порчей ошибка — `VALIDATION_ERROR` из `parseUlid` ← `assertUlid` ←
`withTenantConnection`, а не `tenantId and userId must be canonical ULIDs`.

## Что сделать

1. В обеих проверках К3 (`tenantId` на `Z` и `userId` на `Z`) ждать именно отказа
   `transaction.ts`: `rejects.toThrow('tenantId and userId must be canonical ULIDs')`.
2. Больше ничего не менять.

## Критерий

- Порча выше роняет проверку К3 по `tenantId`; такая же порча по `userId` роняет проверку по
  `userId`.
- Остальные проверки без изменений, прогон зелёный.

— ревьюер

## Отчёт тестировщика (agy3-test)

- **Ветка:** `pair3/one-ulid-check`
- **Задача:** устранение замечания приёмки FND-API-86 (проверка К3 не стережёт `transaction.ts`)
- **Что сделано:**
  1. В `apps/api/tests/one-ulid-check.test.ts` для обеих проверок критерия К3 (`tenantId` на `Z` и `userId` на `Z`) обновлены ожидания: теперь явно проверяется отказ `transaction.ts` — `rejects.toThrow('tenantId and userId must be canonical ULIDs')` вместо общего `toThrow()`.
  2. Никаких других изменений в проверки не вносилось.
- **Проверка критериев приёмки и мутационная проверка:**
  1. **Порча К3 по `tenantId` (`context.tenantId.length !== 26 || !isUlid(context.userId)`):**
     - Проверка К3 по `tenantId` гарантированно роняет тест:
       `AssertionError: expected [Function] to throw error including 'tenantId and userId must be canonical…' but got 'VALIDATION_ERROR'`
  2. **Порча К3 по `userId` (`!isUlid(context.tenantId) || context.userId.length !== 26`):**
     - Проверка К3 по `userId` гарантированно роняет тест:
       `AssertionError: promise resolved "'success'" instead of rejecting` (так как соединение открывается и контекст с `userId` не отвергается `transaction.ts`)
  3. **Канонический прогон:**
     - При неповреждённой реализации оба теста и весь комплект из 23 тестов `apps/api/tests/one-ulid-check.test.ts` зелёные (100% pass).
- **Результаты полного гейта:**
  - `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений (код 0)
  - `npm run typecheck` (`tsc --build`): 0 ошибок (код 0)
  - `npm test` (`vitest run`): 313 passed | 1 skipped, 13612 passed, 0 failures (код 0)
  - `npm run build` (`turbo run build`): 15 пакетов собраны успешно (код 0)
- **Ролевая дисциплина (PAIRED-TESTING.md):**
  - Файлы реализации `src/**` тестировщиком не изменялись. Изменён только файл тестов `apps/api/tests/one-ulid-check.test.ts`.
- **Вердикт:**
  - Замечание полностью закрыто, мутационные критерии подтверждены, гейт полностью зелёный (0 падений). Файлы переносятся в `agents/pair3/done/`.
