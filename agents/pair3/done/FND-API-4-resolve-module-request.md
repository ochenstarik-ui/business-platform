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

## Отчёт кодера (2026-09-13)
- **Ветка:** `pair3/module-request`
- **Что сделано:**
  1. Опубликована поверхность в первом коммите (сигнал тестеру):
     - Экспортированы интерфейсы `ModuleRequestInput`, `ModuleDecision` и сигнатура функции `resolveModuleRequest(input: unknown): Result<ModuleDecision, ValidationError>` в `apps/api/src/module-request.ts`.
     - Запушена ветка `pair3/module-request` в `origin` (коммит `7cf0bba`).
  2. Полностью реализована функция `resolveModuleRequest` (коммит `a2c7879`):
     - Требование 1: валидация `input` на объект (не null, не массив), наличие и структуру `table` (`modules` массив) и `registry` (`permissions` массив) -> `err(field:<имя>, reason:'invalid_type')`. Валидация `grantedPermissions` на массив строк -> `err(field:'grantedPermissions', reason:'invalid_type')`. Валидация опционального `requiredPermission` -> `err(field:'requiredPermission', reason:'invalid_type')` при не-строке.
     - Требование 2: разрешение пути через `matchModuleRoute(rawPathname, table.modules)` без дублирования логики валидации путей. Ошибки матчера возвращаются как есть без переоборачивания.
     - Требование 3: при `match.kind === 'none'` возвращается `ok({ kind: 'not_found' })`. При `match.kind === 'disabled'` возвращается `ok({ kind: 'unavailable', moduleId: match.moduleId })`.
     - Требование 4: при успешном совпадении, если `requiredPermission` не задан (`undefined`), возвращается `ok({ kind: 'dispatch', moduleId, rest })`.
     - Требование 5: fail-closed проверка при заданном `requiredPermission`: проверяется наличие в `registry.permissions`, принадлежность именно найденному `match.moduleId` (защита от присвоения чужих прав) и наличие в `grantedPermissions`. При невыполнении любого условия или неизвестном праве возвращается `ok({ kind: 'forbidden' })`.
     - Требование 6: строгий порядок проверок: сначала маршрут (not_found), затем lifecycle (unavailable), затем права (forbidden). Отключённый модуль всегда возвращает `unavailable`, даже если у актора нет прав.
     - Требование 7: чистая функция без `throw`, только `Result`. Ошибки только `{ field, reason }`, без reflected-ввода. Все возвращаемые объекты решений заморожены через `Object.freeze`. Входы не мутируются. Prototype-safe чтение свойств через `Object.prototype.hasOwnProperty.call`. Все `throw`-заглушки убраны.
  3. Дисциплина ролей (PAIRED-TESTING): кодер работал исключительно в `src/**` (`apps/api/src/module-request.ts`). Файлы тестов (`tests/**`) не создавались, не редактировались и не просматривались. Файлы `server.ts`, `module-route.ts`, `module-mount.ts`, `module-permissions.ts`, `authorization.ts` не модифицировались.
  4. Оркестрация двумя моделями: черновик реализации выполнен Flash (high), доработка и аудит краевых случаев/инвариантов проведены Gemini Pro (high).
  5. Локальный гейт:
     - `npm run lint` — ОК (0 ошибок).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (112 test files passed, 1 skipped, 2759 passed, 0 failed).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов собраны успешно).
- **Что спорно:**
  - Спорных моментов нет, все 7 требований спецификации FND-API-4 реализованы в точности.


## Отчёт тестировщика (2026-09-13)
- **Ветка:** `pair3/module-request`
- **Что сделано:**
  1. Создан тестовый комплект в `apps/api/tests/module-request.test.ts` (88 тестов) строго по тексту спецификации FND-API-4, без просмотра и изменения файлов реализации (`src/**`).
  2. Покрыты все 7 требований:
     - Требование 1: отказ для не-объектов (`null`, `undefined`, примитивы, массивы, функции, символы) с ошибкой `err(field: 'input', reason: 'invalid_type')`; валидация `table` и `table.modules` (`field: 'table'`), `registry` и `registry.permissions` (`field: 'registry'`), `grantedPermissions` (`field: 'grantedPermissions'`), не-строкового `requiredPermission` (`field: 'requiredPermission'`); prototype-safe проверки отсутствия чтения из прототипа.
     - Требование 2: разрешение пути через `matchModuleRoute(pathname, table.modules)`; сквозная передача ошибок матчера (невалидный `pathname`, дубликаты префиксов) без переоборачивания.
     - Требование 3: `kind: 'none'` от матчера транслируется в `ok({ kind: 'not_found' })`; `kind: 'disabled'` транслируется в `ok({ kind: 'unavailable', moduleId })`.
     - Требование 4: при успешном совпадении и не заданном `requiredPermission` (отсутствует или `undefined`) возвращается `ok({ kind: 'dispatch', moduleId, rest })` независимо от состава `grantedPermissions`.
     - Требование 5 (fail-closed проверка прав): при заданном `requiredPermission` разрешается `dispatch` только если право есть в `registry.permissions`, зарегистрировано именно за найденным `moduleId`, и присутствует в `grantedPermissions` актора. При неизвестном праве, чужом праве другого модуля (stolen permission attack), отсутствии права у актора или пустом наборе прав возвращается `ok({ kind: 'forbidden' })`.
     - Требование 6 (приоритет проверок): строгий порядок маршрут (404 / not_found) -> lifecycle (503 / unavailable) -> права (forbidden). Отключённый модуль возвращает `unavailable` даже если у актора нет прав или право чужое/неизвестное.
     - Требование 7: чистая функция без `throw`, только `Result<ModuleDecision, ValidationError>`; все возвращаемые решения заморожены (`Object.freeze`); входы (`input`, массивы, объекты) не мутируются; лишние поля во входном объекте отбрасываются.
- **Результаты гейта:**
  - `npm run lint` — **ОК** (0 ошибок).
  - `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок).
  - `npm test` (`vitest run`) — **ОК** (113 test files passed, 1 skipped, 2847 passed, **0 failed**):
    - `apps/api/tests/module-request.test.ts` — 88 passed, 0 failed.
    - `tests/boundaries.test.ts` — 4 passed, 0 failed.
  - `npm run build` (`turbo run build`) — **ОК** (15 из 15 пакетов собраны успешно).
- **Дисциплина ролей:**
  - Тестировщик создал исключительно файл `apps/api/tests/module-request.test.ts` в `tests/**`.
  - Файлы реализации `src/**` не просматривались и не изменялись.
- **Статус:** Всё зелёное (0 фейлов, реальный прогон гейта подтверждён, заглушек нет). Задача перенесена в `agents/pair3/done/`.
