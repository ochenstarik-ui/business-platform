# FND-API-4 — resolveModuleRequest: единое решение host'а по входящему запросу к модулю

> Полоса `pair3` (пакет `apps/api`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 пп.2–3 (Route mount + Permission registry).
> Это **агрегатор** уже принятых функций — последний чистый кусок перед подключением к серверу.
> Чистая функция. `server.ts`, `module-route.ts`, `module-mount.ts`, `module-permissions.ts`, `authorization.ts` — НЕ трогать, только импортировать.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/module-request.ts`
- **Тесты:** `apps/api/tests/module-request.test.ts`

Собрать из трёх принятых кирпичей одно решение: кому отдать запрос, и можно ли вообще.
Переиспользовать: `matchModuleRoute` (`./module-route.js`), тип `ModuleMountTable` (`./module-mount.js`),
тип `ModulePermissionRegistry` (`./module-permissions.js`). Логику матчинга/валидации НЕ дублировать.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';
import { type ModuleMountTable } from './module-mount.js';
import { type ModulePermissionRegistry } from './module-permissions.js';

export interface ModuleRequestInput {
  readonly pathname: string;
  readonly table: ModuleMountTable;
  readonly registry: ModulePermissionRegistry;
  readonly requiredPermission?: string;            // право, объявленное маршрутом модуля
  readonly grantedPermissions: readonly string[];  // права актора
}

export type ModuleDecision =
  | { readonly kind: 'dispatch'; readonly moduleId: string; readonly rest: string }
  | { readonly kind: 'unavailable'; readonly moduleId: string }  // lifecycle disabled → 503
  | { readonly kind: 'forbidden' }                                // нет права → закрываем
  | { readonly kind: 'not_found' };

export function resolveModuleRequest(input: unknown): Result<ModuleDecision, ValidationError>;
```

## Требования (тестер проверяет их)
1. Невалидный `input` (не объект, нет `table`/`registry`, `grantedPermissions` не массив строк) → `err(field:<имя>, reason:'invalid_type')`.
2. Путь разрешается через `matchModuleRoute(pathname, input.table.modules)`. Если та вернула `err` — вернуть её ошибку как есть (не переоборачивать).
3. `kind:'none'` от матчера → `ok({ kind:'not_found' })`. `kind:'disabled'` → `ok({ kind:'unavailable', moduleId })`.
4. Совпадение есть и `requiredPermission` **не задан** → `ok({ kind:'dispatch', moduleId, rest })`.
5. `requiredPermission` задан — **fail closed**, разрешаем только если выполнено ВСЁ:
   - право присутствует в `registry.permissions`;
   - оно зарегистрировано **именно за этим** `moduleId` (если право принадлежит другому модулю → `forbidden`; это защита от присвоения чужих прав);
   - оно есть в `grantedPermissions`.
   Иначе → `ok({ kind:'forbidden' })`. Неизвестное право → тоже `forbidden`, НЕ `dispatch`.
6. Порядок проверок: сначала маршрут (404), затем lifecycle (503), затем права (forbidden). Отключённый модуль даёт `unavailable` даже если прав нет — lifecycle важнее.
7. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`, без reflected-ввода. Результат заморожен (`Object.freeze`), входы не мутируются. Prototype-safe.

## Почему fail closed
Это решение стоит перед данными тенанта. Любая неясность (право не найдено, принадлежит не тому модулю, набор прав пуст) трактуется как **запрет**, а не как разрешение. Тестер обязан покрыть это отдельными кейсами.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.
Тесты мутационно-чувствительные: 404 / 503 / forbidden / dispatch, право чужого модуля, неизвестное право, приоритет lifecycle над правами.

## Границы
Только `apps/api/src/module-request.ts` + тесты. Ветка `pair3/module-request`.
