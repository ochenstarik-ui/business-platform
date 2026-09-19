# Непройденные тесты FND-WRK-12: общий доступ к базе в packages/db

- Полоса: pair-6
- Ветка: pair6/shared-db-access
- Задача: FND-WRK-12
- Тестировщик: agy6-test

---

## Результаты проверочного гейта

- `npm run lint`: ПРОЙДЕН (0 ошибок, 0 предупреждений по всему монорепозиторию)
- `npm run typecheck`: ПРОЙДЕН (0 ошибок компиляции TypeScript)
- `npm test`: НЕ ПРОЙДЕН (1 failed test в `apps/api/tests/module-host-env.test.ts`)
- `npm run build`: ПРОЙДЕН (15 из 15 пакетов собраны через Turbo)

Тесты задачи `packages/db/tests/shared-db-access.test.ts` (13 тестов, включая сторожа единственности реализации и 4 мутационных теста) — ВСЕ ЗЕЛЁНЫЕ (13 passed, 0 failed).
Тесты `apps/worker` — ВСЕ ЗЕЛЁНЫЕ (9 тестовых файлов, 274 passed, 0 failed).
Тесты `packages/db` — ВСЕ ЗЕЛЁНЫЕ (31 тестовый файл, 1731 passed, 0 failed).

---

## Непройденный тест

### 1. `apps/api/tests/module-host-env.test.ts` > Module host environment configuration (FND-API-31 & FND-API-35) > startApi startup lifecycle > initializes application with module host when valid MODULES_CONFIG is provided, and without host when unset

- Файл: `apps/api/tests/module-host-env.test.ts:831:15`
- Чего ждал: `startApi` инициализирует приложение и успешно создаёт пул базы через `createDatabasePool(databaseUrl)` без выброса исключения загрузки драйвера `pg`.
- Что получил: `Error: pg driver could not be loaded`
- Стек вызова:
  ```text
  FAIL apps/api/tests/module-host-env.test.ts > Module host environment configuration (FND-API-31 & FND-API-35) > startApi startup lifecycle > initializes application with module host when valid MODULES_CONFIG is provided, and without host when unset
  Error: pg driver could not be loaded
   ❯ loadPg packages/db/src/database-pool.ts:60:9
       58|   }
       59| 
       60|   throw new Error('pg driver could not be loaded');
         |         ^
       61| }
       62| 
   ❯ createDatabasePool packages/db/src/database-pool.ts:64:20
   ❯ startApi apps/api/src/server.ts:2153:16
   ❯ apps/api/tests/module-host-env.test.ts:831:15
  ```

---

## Причина падения и что исправить кодеру

1. **Диагноз:**
   При выносе `createDatabasePool` в `packages/db/src/database-pool.ts` функция `loadPg()` перебирает кандидатов поиска `pg`:
   ```ts
   const candidates = [
     new URL('../../../apps/api/runtime/package.json', import.meta.url),
     new URL('../../../../../apps/api/runtime/package.json', import.meta.url),
     new URL('../../../../apps/api/runtime/package.json', import.meta.url),
     new URL('../../api/runtime/package.json', import.meta.url),
     new URL('../runtime/package.json', import.meta.url),
   ];
   ```
   Из `packages/db/src/database-pool.ts` относительный путь к рантайму апи — два уровня вверх до корня репозитория (`../..`), а затем `apps/api/runtime/package.json`:
   `new URL('../../apps/api/runtime/package.json', import.meta.url)`

   В текущем списке кандидатов:
   - указано три уровня вверх `../../../apps/api/runtime/package.json` (выход за пределы репозитория);
   - указано два уровня вверх, но без папки `apps`: `../../api/runtime/package.json`.

   В результате ни один кандидат не совпадает с реальным расположением `apps/api/runtime/package.json`, и при вызове `createDatabasePool` в рантайме выбрасывается ошибка `pg driver could not be loaded`.

2. **Что сделать кодеру:**
   В `packages/db/src/database-pool.ts` в функции `loadPg()` добавить в массив `candidates` путь:
   `new URL('../../apps/api/runtime/package.json', import.meta.url)`
   (и при необходимости `new URL('../apps/api/runtime/package.json', import.meta.url)` для скомпилированного `dist`).

3. После исправления убедиться, что `npx vitest run apps/api/tests/module-host-env.test.ts` проходит (все 47 тестов файла зелёные), прогнать полный гейт и вернуть задачу в `review/`.
