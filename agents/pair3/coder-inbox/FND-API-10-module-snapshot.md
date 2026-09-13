# FND-API-10 — buildModuleSnapshot: сводка состояния host для панели и диагностики

> Полоса `pair3` (пакет `apps/api`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 (порт к control-center).
> Собирает воедино уже принятое. `module-host.ts`, `module-events.ts`, `ui-extensions.ts`,
> `module-permissions.ts`, `server.ts` — НЕ менять, только импортировать типы.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/module-snapshot.ts`
- **Тесты:** `apps/api/tests/module-snapshot.test.ts`

Оператору и панели управления нужен ответ на вопрос «что сейчас поднято»: какие модули смонтированы,
по каким префиксам, сколько у них прав, событий и вкладов в интерфейс. Это чистая проекция уже собранного
состояния — без обращений к сети и БД.

## ТРЕБОВАНИЕ БЕЗОПАСНОСТИ
Снимок предназначен для операторской панели, но может утечь в логи и в ответы API.
Поэтому **никаких значений настроек, секретов и содержимого прав** — только идентификаторы и **количества**.
Список конкретных разрешений не выводить: по нему можно понять, что именно защищено.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';
import { type ModuleMountTable } from './module-mount.js';
import { type ModulePermissionRegistry } from './module-permissions.js';
import { type ModuleEventRoutes } from './module-events.js';
import { type UiExtensionIndex } from './ui-extensions.js';

export interface ModuleSnapshotEntry {
  readonly moduleId: string;
  readonly apiPrefix: string;
  readonly enabled: boolean;
  readonly permissionCount: number;
  readonly emittedEventCount: number;
  readonly uiSlotCount: number;
}

export interface ModuleSnapshot {
  readonly modules: readonly ModuleSnapshotEntry[]; // по возрастанию moduleId
  readonly totalModules: number;
  readonly enabledModules: number;
  readonly danglingConsumedCount: number;           // события без издателя
}

export function buildModuleSnapshot(input: unknown): Result<ModuleSnapshot, ValidationError>;
```

Вход — объект `{ table, registry, eventRoutes, uiExtensions }` с уже построенными структурами.

## Требования (тестер проверяет их)
1. Вход не объект, либо отсутствует/не той формы любое из четырёх полей → `err(field:<имя>, reason:'invalid_type')`.
2. Записи собираются по модулям из `table.modules`: `moduleId`, `apiPrefix`, `enabled` — как есть.
3. `permissionCount` — сколько прав в `registry.permissions` принадлежит этому модулю.
   `emittedEventCount` — сколько маршрутов в `eventRoutes.routes` имеют `emittedBy === moduleId`.
   `uiSlotCount` — в скольких слотах `uiExtensions.slots` есть вклад этого модуля.
4. Модуль, присутствующий в реестре прав или событиях, но **отсутствующий** в таблице монтирования,
   в снимок не попадает — это не ошибка (он мог быть выгружен).
5. `totalModules` = длина `modules`; `enabledModules` — сколько с `enabled: true`;
   `danglingConsumedCount` = длина `eventRoutes.danglingConsumed`.
6. Порядок по `moduleId` через `<`/`>`, **НЕ `localeCompare`**. Тест на воспроизводимость.
7. Пустые входы → снимок с нулями и пустым списком, без ошибки.
8. Результат заморожен (включая записи), входы не мутируются, prototype-safe.
9. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`, без reflected-ввода.
10. Все счётчики — обычные целые. `Number`/`parseFloat`/`toFixed` над сырым вводом не применять;
    длина массива через `.length`.

## Гейт
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.
Тесты: счётчики по нескольким модулям; модуль из реестра прав, которого нет в таблице — не попадает;
отключённый модуль учитывается в `totalModules`, но не в `enabledModules`; пустые входы;
отдельный тест, что в сериализованном снимке **нет** имён конкретных прав и событий.

## Границы
Только `apps/api/src/module-snapshot.ts` + тесты. Ветка `pair3/module-snapshot`.
