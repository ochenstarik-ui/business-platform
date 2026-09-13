# FND-API-8 — включить маршруты событий в createModuleHost

> Полоса `pair3` (пакет `apps/api`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 п.6. Достройка уже принятого `createModuleHost`
> (FND-API-6) маршрутами событий из `buildModuleEventRoutes` (FND-API-7).
> **Это единственное задание, которое РАЗРЕШАЕТ править `module-host.ts`** — раньше он был закрыт.
> `server.ts` по-прежнему НЕ трогать.

- **Пакет:** `apps/api`
- **Меняем:** `apps/api/src/module-host.ts`
- **Тесты:** дополнить `apps/api/tests/module-host.test.ts`

Сейчас host умеет маршрутизировать HTTP-запросы, но ничего не знает о событиях, хотя функция для этого
уже принята. Надо достроить: host должен при создании один раз посчитать маршруты событий и отдавать их,
а также уметь отвечать на вопрос «кто слушает это событие».

## Что переиспользовать
`buildModuleEventRoutes` из `./module-events.js` (НЕ менять его и не дублировать логику).
Остальная сборка в `module-host.ts` остаётся как есть — только дополняем.

## Изменения в поверхности
```ts
import { type ModuleEventRoutes } from './module-events.js';

export interface ModuleHost {
  readonly moduleIds: readonly string[];
  readonly handle: (
    pathname: string,
    requiredPermission: string | undefined,
    grantedPermissions: readonly string[],
  ) => Result<ModuleHttpOutcome, ValidationError>;

  /** НОВОЕ: маршруты событий, посчитанные один раз при создании host'а */
  readonly eventRoutes: ModuleEventRoutes;
  /** НОВОЕ: кто слушает данное событие (пустой массив, если никто или событие неизвестно) */
  readonly subscribersOf: (event: string) => readonly string[];
}
```

## Требования (тестер проверяет их)
1. В `createModuleHost` после построения реестра прав вызвать `buildModuleEventRoutes` по уже
   провалидированным манифестам, передавая `{ moduleId, eventsEmitted, eventsConsumed }`.
   Отсутствующие в манифесте `eventsEmitted`/`eventsConsumed` трактовать как пустые массивы.
   Ошибку вернуть **как есть** — то есть модуль, публикующий чужое событие, ломает создание host'а целиком
   (`event_out_of_namespace`). Отдельный тест на это.
2. `eventRoutes` считается **один раз** при создании, а не на каждый вызов — как таблица монтирования и реестр прав.
3. `subscribersOf(event)`: для опубликованного события возвращает его `consumedBy`; для неизвестного или
   ни разу не опубликованного — **пустой замороженный массив**, без ошибки и без `throw`.
   Не-строка на входе → тоже пустой массив (не падать).
4. `subscribersOf` не должен позволять испортить внутреннее состояние: возвращаемый массив заморожен,
   мутация полученного массива не влияет на host. Отдельный тест.
5. Весь `ModuleHost` по-прежнему заморожен; существующее поведение `moduleIds` и `handle` **не меняется** —
   прежние тесты `module-host.test.ts` должны остаться зелёными без правок (если придётся их менять — значит
   сломана совместимость, так делать нельзя).
6. Пустой набор манифестов → `eventRoutes` с пустыми `routes` и `danglingConsumed`, `subscribersOf` всегда пустой.
7. Без `throw` — только `Result` там, где он уже есть. Prototype-safe, входы не мутируются.
8. `Number`/`parseFloat`/`toFixed` в файле быть не должно.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.
Тесты: два модуля, один слушает событие другого → `subscribersOf` находит слушателя; публикация чужого
события → создание host'а падает; висящий слушатель попадает в `danglingConsumed`; мутация результата
`subscribersOf` ничего не ломает; старые тесты host'а не тронуты.

## Границы
Только `apps/api/src/module-host.ts` и его тесты. `module-events.ts`, `module-request.ts`, `module-http.ts`,
`module-mount.ts`, `module-permissions.ts`, `server.ts` — НЕ менять. Ветка `pair3/host-events`.
