# FND-API-6 — createModuleHost: собрать host модулей из готовых кирпичей (без правки server.ts)

> Полоса `pair3` (пакет `apps/api`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 пп.1–3. Это **сборка**, а не новый примитив:
> всё нужное уже принято в main, надо соединить в один переиспользуемый объект.
> `server.ts` НЕ трогать — подключение туда будет отдельной задачей; здесь только чистая композиция.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/module-host.ts`
- **Тесты:** `apps/api/tests/module-host.test.ts`

## Что переиспользовать (ничего не дублировать!)
Из `@krona/contracts`: `validateBlockManifest`, `resolveModuleLoadOrder` (пакет уже в зависимостях `apps/api`).
Локально: `buildModuleMountTable` (`./module-mount.js`), `buildModulePermissionRegistry` (`./module-permissions.js`),
`resolveModuleRequest` (`./module-request.js`), `toModuleHttpResponse` (`./module-http.js`).
Если `eslint-plugin-boundaries` заругается на импорт `@krona/contracts` — построчный
`eslint-disable boundaries/dependencies`, как принято в `packages/config/src/settings-values.ts`.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';
import { type ModuleHttpOutcome } from './module-http.js';

export interface ModuleHost {
  /** id модулей в корректном порядке загрузки */
  readonly moduleIds: readonly string[];
  /** решение по входящему запросу, уже в виде HTTP-исхода */
  readonly handle: (
    pathname: string,
    requiredPermission: string | undefined,
    grantedPermissions: readonly string[],
  ) => Result<ModuleHttpOutcome, ValidationError>;
}

export function createModuleHost(manifests: unknown): Result<ModuleHost, ValidationError>;
```

## Что делает `createModuleHost` (порядок важен)
1. `manifests` не массив → `err(field:'manifests', reason:'invalid_type')`. Пустой массив → валидный host без модулей (`moduleIds: []`, `handle` всегда даёт `not_found`).
2. Каждый элемент прогнать через `validateBlockManifest`. Первая ошибка — вернуть её **как есть**, не переоборачивая.
3. Порядок загрузки — через `resolveModuleLoadOrder` по уже проверенным манифестам. Ошибку вернуть как есть.
   `moduleIds` в результате — именно этот порядок.
4. Построить таблицу монтирования через `buildModuleMountTable` из `{ id, apiPrefix, enabled }` каждого манифеста
   (`apiPrefix` берётся из манифеста; `enabled` — `true`, если в манифесте не указано иное). Ошибку вернуть как есть.
5. Построить реестр прав через `buildModulePermissionRegistry` из `{ moduleId, permissions }` каждого манифеста. Ошибку вернуть как есть.
6. Таблица и реестр строятся **один раз** при создании host'а, а не на каждый запрос — отдельный тест:
   повторные вызовы `handle` не пересобирают их (например, проверить, что `handle` работает и после
   заморозки входного массива, либо что мутация исходного массива манифестов после создания host'а
   на поведение `handle` не влияет).
7. `handle(pathname, requiredPermission, granted)` = `resolveModuleRequest(...)` → результат передать в
   `toModuleHttpResponse(...)`. Ошибки любого из них возвращать как есть.

## Требования к результату
8. Возвращаемый `ModuleHost` заморожен (`Object.freeze`), `moduleIds` — замороженный массив.
   Входной массив манифестов не мутируется.
9. Без `throw` — только `Result`, в том числе если `handle` получил мусор. Ошибка — только `{ field, reason }`,
   без reflected-ввода. Prototype-safe.
10. Никакой работы с деньгами здесь нет; `Number`/`parseFloat`/`toFixed` в файле быть не должно.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.
Тесты: два модуля с разными префиксами → правильный выбор по пути; отключённый модуль → 503;
нет права → 404 (неотличимо от отсутствия маршрута); циклическая зависимость манифестов → ошибка от
`resolveModuleLoadOrder`; невалидный манифест → ошибка от `validateBlockManifest`; пустой набор → `not_found`.

## Границы
Только `apps/api/src/module-host.ts` + тесты. `server.ts`, `module-route.ts`, `module-mount.ts`,
`module-permissions.ts`, `module-request.ts`, `module-http.ts` — НЕ менять. Ветка `pair3/module-host`.

## Отчёт кодера (2026-09-13)
- **Ветка:** `pair3/module-host`
- **Что сделано:**
  1. Опубликована поверхность в первом коммите (сигнал тестеру):
     - Экспортированы типы `ModuleHost` и сигнатура функции `createModuleHost(manifests: unknown): Result<ModuleHost, ValidationError>` в `apps/api/src/module-host.ts`.
     - Запушена ветка `pair3/module-host` в `origin` (коммит `516cfde`).
  2. Полностью реализована функция `createModuleHost` и интерфейс `ModuleHost` (коммит `8373ce6`):
     - Пункт 1: валидация `manifests` на массив. Если не массив -> `err(new ValidationError({ field: 'manifests', reason: 'invalid_type' }))`. При пустом массиве манифестов создается валидный хост без модулей (`moduleIds: []`), чей метод `handle` возвращает `not_found` (HTTP 404 `{ status: 'not_found' }`).
     - Пункт 2: валидация каждого элемента через `validateBlockManifest`. Первая возникшая ошибка возвращается немедленно как есть.
     - Пункт 3: определение порядка загрузки модулей через `resolveModuleLoadOrder` по проверенным манифестам. Ошибка возвращается как есть. Порядок сохранен в замороженном массиве `moduleIds`.
     - Пункт 4: построение таблицы монтирования через `buildModuleMountTable` из `{ id, apiPrefix, enabled }` каждого манифеста (`apiPrefix` берется из манифеста; `enabled` по умолчанию `true`, если в манифесте не указано иное). Ошибка возвращается как есть.
     - Пункт 5: построение реестра прав через `buildModulePermissionRegistry` из `{ moduleId, permissions }` каждого манифеста. Ошибка возвращается как есть.
     - Пункт 6: таблица монтирования и реестр прав строятся ровно один раз при вызове `createModuleHost` и используются в замыкании `handle`. Повторные вызовы `handle` не пересобирают их. Исходный массив манифестов не мутируется.
     - Пункт 7: метод `handle(pathname, requiredPermission, grantedPermissions)` вызывает `resolveModuleRequest(...)` и передает результат в `toModuleHttpResponse(...)`. Ошибки любого из шагов возвращаются как есть.
     - Пункт 8 & 9: возвращаемый объект `ModuleHost` и массив `moduleIds` заморожены через `Object.freeze`. Никаких `throw` — только `Result`. Prototype-safe проверки (`hasOwn` через `Object.prototype.hasOwnProperty.call`). Детали ошибок содержат только `{ field, reason }`, без reflected-ввода. Все заглушки «не реализовано» убраны.
     - Пункт 10: работа с денежными суммами и числами с плавающей точкой отсутствует (`number`/`parseFloat`/`toFixed` на денежном пути нет).
  3. Дисциплина ролей (PAIRED-TESTING): работа велась исключительно в `apps/api/src/module-host.ts`. Файлы тестов (`tests/**`) не создавались, не модифицировались и не просматривались. Файлы `server.ts`, `module-route.ts`, `module-mount.ts`, `module-permissions.ts`, `module-request.ts`, `module-http.ts` не модифицировались.
  4. Оркестрация двумя моделями: черновой проход выполнен Flash (high), проверка краевых случаев, инвариантов и чистоты контракта — Gemini Pro (high).
  5. Локальный гейт:
     - `npm run lint` — ОК (0 ошибок).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run tests`) — ОК (116 test files passed, 1 skipped, 2944 passed, 0 failed).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов собраны успешно).
- **Что спорно:**
  - Спорных моментов нет. Вся спецификация задачи FND-API-6 реализована строго по требованиям.

