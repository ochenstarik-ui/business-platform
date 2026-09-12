# FND-API-1 — matchModuleRoute: резолв владельца пути по манифестам модулей

> Полоса `pair3` (пакет `apps/api`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 (Module Loader / mount). Чистая функция; подключение в server.ts — отдельно.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/module-route.ts`
- **Тесты:** `apps/api/tests/module-route.test.ts`

По входящему пути и списку смонтированных модулей определить, какой модуль владеет путём (по `api_prefix`)
и доступен ли он (lifecycle). Это ядро роутинга host — чистая функция, `server.ts` НЕ трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface MountedModule {
  readonly id: string;        // 'ru.krona.staff'
  readonly apiPrefix: string; // '/api/v1/staff'
  readonly enabled: boolean;  // из lifecycle (disable → 503)
}

export type ModuleRouteMatch =
  | { readonly kind: 'match'; readonly moduleId: string; readonly rest: string }
  | { readonly kind: 'disabled'; readonly moduleId: string }
  | { readonly kind: 'none' };

export function matchModuleRoute(pathname: string, modules: readonly MountedModule[]): Result<ModuleRouteMatch, ValidationError>;
```

## Требования (тестер проверяет их)
1. `'/api/v1/staff/employees'` при `staff` (`/api/v1/staff`, enabled) → `ok({ kind:'match', moduleId:'ru.krona.staff', rest:'/employees' })`.
2. Точное совпадение префикса: `'/api/v1/staff'` → `rest:''` (или `/`); `'/api/v1/staffx/...'` НЕ матчится (граница сегмента, не подстрока).
3. Модуль найден по префиксу, но `enabled:false` → `ok({ kind:'disabled', moduleId })` (host ответит 503).
4. Ни один префикс не подходит → `ok({ kind:'none' })`.
5. При пересечении префиксов выбирается **самый длинный** совпавший `api_prefix` (специфичный побеждает).
6. Пустой/не-строковый `pathname` → `err(field:'path', reason:'invalid_path')`. Дубликат `apiPrefix` среди модулей → `err(reason:'duplicate_prefix')`.
7. Без `throw` — только `Result`. Коды ошибок без reflected-ввода.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.

## Границы
Только `apps/api/src/module-route.ts` + тесты. `server.ts` не трогать. Ветка `pair3/module-route`.
