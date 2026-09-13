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
