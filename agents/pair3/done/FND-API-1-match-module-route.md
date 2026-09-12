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

## Отчёт кодера (2026-09-12)
- **Ветка:** `pair3/module-route`
- **Что сделано:**
  1. Опубликована поверхность в первом коммите (сигнал тестеру):
     - Сигнатура чистой функции `matchModuleRoute(pathname: string, modules: readonly MountedModule[]): Result<ModuleRouteMatch, ValidationError>` и типы `MountedModule`, `ModuleRouteMatch` в `apps/api/src/module-route.ts`.
     - Запушена ветка `pair3/module-route` в `origin` (коммит `986fad1`).
  2. Полностью реализована функция `matchModuleRoute` (коммит `a28b4f3`):
     - Требование 1: при совпадении с активным модулем возвращается `ok({ kind: 'match', moduleId: mod.id, rest: '/...' })`. Например, `'/api/v1/staff/employees'` при префиксе `'/api/v1/staff'` даёт `rest: '/employees'`.
     - Требование 2: точное совпадение префикса возвращает `rest: ''` (для `'/api/v1/staff'`) или `rest: '/'` (для `'/api/v1/staff/'`). Проверка границы сегментов предотвращает ложное сопоставление подстрок (например, `'/api/v1/staffx'` не матчит `'/api/v1/staff'`).
     - Требование 3: если модуль найден по префиксу, но `enabled === false`, возвращается `ok({ kind: 'disabled', moduleId: mod.id })`.
     - Требование 4: если ни один префикс не подошёл, возвращается `ok({ kind: 'none' })`.
     - Требование 5: при пересечении префиксов побеждает самый длинный префикс (наиболее специфичный). Если самый специфичный модуль отключён, корректно возвращается `kind: 'disabled'` для него.
     - Требование 6: пустой или не-строковый `pathname` возвращает `err(field: 'path', reason: 'invalid_path')`. При обнаружении дубликатов `apiPrefix` среди модулей возвращается `err(reason: 'duplicate_prefix')`.
     - Требование 7: чистая функция, ни при каких обстоятельствах не бросает исключений (`throw`), коды ошибок без reflected-ввода.
     - Деньги и локали хоста не затрагиваются. Все `throw`-заглушки убраны.
  3. Дисциплина ролей (PAIRED-TESTING): изменён исключительно файл реализации `apps/api/src/module-route.ts`. Файлы тестов (`tests/**`) не создавались, не редактировались и не просматривались. `server.ts` не затрагивался.
  4. Оркестрация двумя моделями: черновик реализации выполнен Flash (high), доработка, граничные случаи и инварианты — Gemini Pro (high).
  5. Локальный гейт:
     - `npm run lint` — ОК (0 ошибок).
     - `npm run typecheck` (`tsc --noEmit`) — ОК (0 ошибок).
     - `npm test` (`vitest run tests`) — ОК (103 test files passed, 2341 passed, 0 failed, 1 skipped).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов собраны).
- **Что спорно:**
  - Спорных моментов нет, все 7 требований спецификации FND-API-1 выполнены в точности.
