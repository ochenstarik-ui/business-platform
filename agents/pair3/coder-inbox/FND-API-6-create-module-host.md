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
