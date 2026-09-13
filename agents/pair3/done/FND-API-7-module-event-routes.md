# FND-API-7 — buildModuleEventRoutes: маршруты событий между модулями с изоляцией пространств имён

> Полоса `pair3` (пакет `apps/api`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 **п.6 (Event bus)** — последний нетронутый компонент host'а.
> Чистая функция. `server.ts`, `module-host.ts` и прочее — НЕ трогать.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/module-events.ts`
- **Тесты:** `apps/api/tests/module-events.test.ts`

Модуль в манифесте объявляет `eventsEmitted` (что публикует) и `eventsConsumed` (что слушает).
Host должен один раз построить таблицу «событие → кто его слушает», проверив при этом, что модуль
**публикует только события своего пространства имён**.

## ИНВАРИАНТ БЕЗОПАСНОСТИ (главное здесь)
Модуль `ru.krona.staff` может публиковать `staff.employee.hired`, но **не** `finance.invoice.paid`.
Иначе сторонний модуль сможет подделывать события чужого модуля и провоцировать его обработчики —
это обход бизнес-логики. Правило ровно как у прав в `buildModulePermissionRegistry`: первый сегмент
имени события обязан совпадать с короткой частью `moduleId` (последний сегмент reverse-DNS:
`ru.krona.staff` → `staff`).
**Слушать (`eventsConsumed`) чужие события — можно и нужно**, это нормальная интеграция. Ограничение только на публикацию.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface ModuleEventDeclaration {
  readonly moduleId: string;
  readonly eventsEmitted: readonly string[];
  readonly eventsConsumed: readonly string[];
}

export interface EventRoute {
  readonly event: string;
  readonly emittedBy: string;                    // moduleId издателя
  readonly consumedBy: readonly string[];        // moduleId слушателей, по возрастанию
}

export interface ModuleEventRoutes {
  readonly routes: readonly EventRoute[];        // по возрастанию event
  /** события, которые кто-то слушает, но никто не публикует */
  readonly danglingConsumed: readonly string[];
}

export function buildModuleEventRoutes(input: unknown): Result<ModuleEventRoutes, ValidationError>;
```

## Требования (тестер проверяет их)
1. `input` не массив → `err(field:'modules', reason:'invalid_type')`. Пустой массив → `ok({ routes: [], danglingConsumed: [] })`.
2. `moduleId` не строка в reverse-DNS `ru.krona.<segment>` (строчные, ≥3 сегмента) → `err(field:'moduleId', reason:'invalid_id')`.
   Дубликат `moduleId` → `err(field:'moduleId', reason:'duplicate_module_id')`.
   `eventsEmitted`/`eventsConsumed` не массивы → `err(field:<имя>, reason:'invalid_type')`. Пустые массивы допустимы.
3. Формат имени события: `^[a-z0-9]+(?:\.[a-z0-9_]+)+$`, **≥2 сегмента**. Иначе → `err(field:'events', reason:'invalid_event')`.
4. **ИНВАРИАНТ:** первый сегмент каждого события из `eventsEmitted` обязан совпадать с короткой частью `moduleId`,
   иначе → `err(field:'eventsEmitted', reason:'event_out_of_namespace')`. На `eventsConsumed` это НЕ распространяется.
5. Одно и то же событие публикуют два модуля → `err(field:'eventsEmitted', reason:'duplicate_emitter')`
   (у события должен быть ровно один владелец).
6. Повтор события внутри `eventsEmitted` или `eventsConsumed` одного модуля → `err(reason:'duplicate_event')`.
7. `routes` содержит запись на каждое **опубликованное** событие, даже если слушателей нет (`consumedBy: []`).
   Модуль, слушающий собственное событие, в `consumedBy` попадает — это допустимо.
8. `danglingConsumed` — события, встречающиеся в `eventsConsumed`, но отсутствующие среди опубликованных.
   Это НЕ ошибка (модуль может быть не установлен), а информация для host'а.
9. Порядок: `routes` по `event`, `consumedBy` и `danglingConsumed` по возрастанию — всё через `<`/`>`,
   **НЕ `localeCompare`** (не зависеть от локали хоста). Тест на воспроизводимость.
10. Результат заморожен (`Object.freeze`, включая вложенные массивы), вход не мутируется. Prototype-safe.
11. Возвращать **первую** ошибку. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`, без reflected-ввода.
12. Деньги здесь не участвуют; `Number`/`parseFloat`/`toFixed` в файле быть не должно.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.
Тесты обязательно включают: публикация чужого события → `event_out_of_namespace`; два издателя одного события →
`duplicate_emitter`; слушатель чужого события → нормально; висящий слушатель → в `danglingConsumed`, не ошибка;
воспроизводимость порядка.

## Границы
Только `apps/api/src/module-events.ts` + тесты. Ветка `pair3/module-events`.

## Отчёт кодера (2026-09-13)
- **Ветка:** `pair3/module-events`
- **Что сделано:**
  1. Опубликована поверхность в первом коммите (сигнал тестеру):
     - Экспортированы интерфейсы `ModuleEventDeclaration`, `EventRoute`, `ModuleEventRoutes` и сигнатура функции `buildModuleEventRoutes(input: unknown): Result<ModuleEventRoutes, ValidationError>` в `apps/api/src/module-events.ts`.
     - Запушена ветка `pair3/module-events` в `origin` (коммит `9a2ed7b`).
  2. Полностью реализована чистая функция `buildModuleEventRoutes` (коммит `1cc96c4`):
     - Требование 1: валидация `input` на массив. Если не массив -> `err(new ValidationError({ field: 'modules', reason: 'invalid_type' }))`. Пустой массив -> `ok({ routes: [], danglingConsumed: [] })` с замороженными пустыми массивами.
     - Требование 2: валидация `moduleId` по reverse-DNS `ru.krona.<segment>` (строчные буквы/цифры/точки, ≥3 сегментов). Если некорректно или отсутствует -> `err(new ValidationError({ field: 'moduleId', reason: 'invalid_id' }))`. Дубликат `moduleId` -> `err(new ValidationError({ field: 'moduleId', reason: 'duplicate_module_id' }))`. Валидация массивов `eventsEmitted` и `eventsConsumed` -> `err(new ValidationError({ field: <имя>, reason: 'invalid_type' }))`.
     - Требование 3: формат имени события `^[a-z0-9]+(?:\.[a-z0-9_]+)+$` (≥2 сегментов). При несовпадении -> `err(new ValidationError({ field: 'events', reason: 'invalid_event' }))`.
     - Требование 4 (ИНВАРИАНТ): первый сегмент каждого события из `eventsEmitted` обязан совпадать с короткой частью `moduleId` (последний сегмент reverse-DNS). При несовпадении -> `err(new ValidationError({ field: 'eventsEmitted', reason: 'event_out_of_namespace' }))`. На `eventsConsumed` ограничение не распространяется.
     - Требование 5: два модуля не могут публиковать одно и то же событие -> `err(new ValidationError({ field: 'eventsEmitted', reason: 'duplicate_emitter' }))`.
     - Требование 6: повтор события внутри `eventsEmitted` или `eventsConsumed` одного модуля -> `err(new ValidationError({ reason: 'duplicate_event' }))`.
     - Требование 7: `routes` содержит запись на каждое опубликованное событие (даже если `consumedBy: []`). Модуль, слушающий собственное событие, попадает в `consumedBy`.
     - Требование 8: `danglingConsumed` собирает уникальные события, которые встречаются в `eventsConsumed`, но не имеют издателя в `eventsEmitted`.
     - Требование 9: детерминированная сортировка без зависимости от локали хоста (`<`/`>`, без `localeCompare`): `routes` по `event`, `consumedBy` и `danglingConsumed` по возрастанию.
     - Требование 10 & 11: результат глубоко заморожен (`Object.freeze`), вход не мутируется. Prototype-safe (`hasOwn` через `Object.prototype.hasOwnProperty.call`, `Map`/`Set` для хранения). Возврат только `Result` без `throw`. Детали ошибок содержат только `{ field, reason }` / `{ reason }`, без reflected-ввода. Все заглушки «не реализовано» убраны.
     - Требование 12: денежные расчеты отсутствуют, `Number`/`parseFloat`/`toFixed` в коде нет.
  3. Дисциплина ролей (PAIRED-TESTING): работа велась исключительно в `apps/api/src/module-events.ts`. Файлы тестов (`tests/**`) не создавались, не модифицировались и не просматривались. Файлы хоста (`server.ts`, `module-host.ts` и др.) не менялись.
  4. Оркестрация двумя моделями: черновой проход выполнен Flash (high), проверка краевых случаев, инвариантов и чистоты контракта — Gemini Pro (high).
  5. Локальный гейт:
     - `npm run lint` — ОК (0 ошибок).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (119 passed, 1 skipped, 3026 passed, 0 failed).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов собраны).
- **Что спорно:**
  - Спорных моментов нет. Спецификация FND-API-7 реализована строго по требованиям.
