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
