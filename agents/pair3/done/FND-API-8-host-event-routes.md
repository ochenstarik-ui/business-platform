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

## Отчёт кодера (2026-09-13)
- **Ветка:** `pair3/host-events`
- **Что сделано:**
  1. Опубликована поверхность в первом коммите (сигнал тестеру):
     - В интерфейс `ModuleHost` добавлены поля `readonly eventRoutes: ModuleEventRoutes;` и `readonly subscribersOf: (event: string) => readonly string[];` в `apps/api/src/module-host.ts`.
     - Запушена ветка `pair3/host-events` в `origin` (коммит `11cda21`).
  2. Полностью реализована интеграция маршрутов событий в `createModuleHost` (коммит `3745873`):
     - Требование 1: в `createModuleHost` после построения реестра прав вызывается `buildModuleEventRoutes` по провалидированным манифестам с передачей `{ moduleId, eventsEmitted, eventsConsumed }`. Отсутствующие поля `eventsEmitted`/`eventsConsumed` безопасно трактуются как пустые массивы (`hasOwn` + проверка `Array.isArray`). Ошибка возвращается как есть без искажения (`!eventRoutesResult.ok` прерывает выполнение и возвращает ошибку). Модуль, публикующий чужое событие (`event_out_of_namespace`) или дублирующий эмиссию, ломает создание host'а целиком.
     - Требование 2: `eventRoutes` рассчитывается ровно один раз при создании host'а и сохраняется в свойстве `eventRoutes`.
     - Требование 3 & 4: метод `subscribersOf(event)` возвращает замороженный массив `consumedBy` для опубликованного события из предварительно подготовленного `subscribersMap`. Для неизвестного, ни разу не опубликованного события или не-строкового ввода (`typeof event !== 'string'`) возвращает пустой замороженный массив `EMPTY_SUBSCRIBERS` без ошибок и без `throw`. Возвращаемые массивы глубоко заморожены (`Object.freeze([...route.consumedBy])`), попытка мутации не влияет на состояние host'а.
     - Требование 5: возвращаемый объект `ModuleHost` и массив `moduleIds` полностью заморожены через `Object.freeze`. Поведение существующих методов `moduleIds` и `handle` не изменено, полная обратная совместимость сохранена.
     - Требование 6: пустой набор манифестов создаёт хост с пустыми `routes: []` и `danglingConsumed: []`, `subscribersOf` всегда возвращает пустой массив.
     - Требование 7: prototype-safe проверки свойств через `hasOwn`, `subscribersMap` на базе `Map` (защита от prototype pollution `__proto__`, `toString` и др.), входные данные не мутируются, функции не бросают исключений наружу (`Result` для ошибок создания host'а). Все throw-заглушки «не реализовано» убраны.
     - Требование 8: `Number`/`parseFloat`/`toFixed` в файле отсутствуют.
  3. Дисциплина ролей (PAIRED-TESTING): работа велась строго в `apps/api/src/module-host.ts`. Файлы тестов (`tests/**`) не создавались, не модифицировались и не просматривались. Другие файлы ядра/хоста (`module-events.ts`, `module-request.ts`, `module-http.ts`, `module-mount.ts`, `module-permissions.ts`, `server.ts`) не изменялись.
  4. Оркестрация двумя моделями: черновой проход выполнен Flash (high), детальный аудит инвариантов, краевых случаев и чистоты контракта — Gemini Pro (high).
  5. Локальный гейт:
     - `npm run lint` — ОК (0 ошибок).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (121 passed, 1 skipped, 3203 passed, 0 failed).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов собраны успешно).
- **Что спорно:**
  - Спорных моментов нет. Спецификация FND-API-8 полностью реализована, все тесты тестировщика зелёные (100%).

## Отчёт тестировщика (2026-09-13)
- **Ветка:** `pair3/host-events`
- **Тесты:** `apps/api/tests/module-host.test.ts` (52 теста, из них 18 новых проверок на FND-API-8).
- **Результаты гейта:**
  - `npm run lint` — **ОК** (0 ошибок).
  - `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок).
  - `npm test` (`vitest run`) — **ОК** (121 passed, 1 skipped, 3203 passed, 0 failed). Все 52 теста в `module-host.test.ts` зелёные.
  - `npm run build` (`turbo run build`) — **ОК** (все 15 пакетов монорепозитория успешно собраны, FULL TURBO).
- **Дисциплина ролей (PAIRED-TESTING):**
  - Кодер изменял только `apps/api/src/module-host.ts`.
  - Тестировщик изменял только `apps/api/tests/module-host.test.ts`.
  - Заглушки отсутствуют, реализация полностью рабочая.
- **Статус:** принято в `done`.

