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

## Отчёт кодера (2026-09-14)
- **Ветка:** `pair3/module-snapshot`
- **Что сделано:**
  1. Опубликована поверхность в первом коммите (сигнал тестеру):
     - В `apps/api/src/module-snapshot.ts` определены интерфейсы `ModuleSnapshotEntry`, `ModuleSnapshot`, `ModuleSnapshotInput` и сигнатура функции `buildModuleSnapshot` со stub-телом (`throw new Error('не реализовано')`).
     - Запушена ветка `pair3/module-snapshot` в `origin` (коммит `cdf91bc`).
  2. Полностью реализована функция `buildModuleSnapshot` (коммит `7247e39`):
     - Требование 1: Строгая валидация структуры входного объекта (`table`, `registry`, `eventRoutes`, `uiExtensions`). При не-объекте входных данных или отсутствии/неверной форме любого из полей возвращается `err(field: <name>, reason: 'invalid_type')` без reflected-ввода.
     - Требование 2: Записи формируются строго по модулям из `table.modules` (`moduleId`, `apiPrefix`, `enabled`). Поддерживается извлечение `moduleId` как из поля `moduleId`, так и из `id` (совместимость с `MountedModule`).
     - Требование 3:
       - `permissionCount` — точный подсчёт количества прав модуля в `registry.permissions`.
       - `emittedEventCount` — подсчёт маршрутов в `eventRoutes.routes` с `emittedBy === moduleId`.
       - `uiSlotCount` — количество уникальных слотов в `uiExtensions.slots`, в которые модуль вносит вклад (вклад нескольких компонентов модуля в один и тот же слот засчитывается как 1 слот).
     - Требование 4: Модули, присутствующие в реестре прав, событиях или слотах UI, но отсутствующие в `table.modules`, в снимок не включаются.
     - Требование 5: `totalModules` вычисляется как длина массива `modules`; `enabledModules` — число модулей с `enabled === true`; `danglingConsumedCount` — длина массива `eventRoutes.danglingConsumed`.
     - Требование 6: Детерминированная сортировка записей по возрастанию `moduleId` с использованием безопасного `compareAsc` на операторах `<`/`>` (строго без `localeCompare`, полная независимость от локали и часового пояса хоста).
     - Требование 7: Пустые входные структуры корректно обрабатываются с возвратом нулевых счётчиков и пустого списка модулей без ошибок.
     - Требование 8: Результат глубоко заморожен через `Object.freeze` (корневой объект, массив `modules`, каждая запись `ModuleSnapshotEntry`). Входные данные не мутируются. Prototype-safe проверки через `hasOwn` (`Object.prototype.hasOwnProperty.call`).
     - Требование 9: Без `throw` в рабочем коде — только `Result`. Ошибки строго типизированы через `ValidationError` (`{ field, reason }`), без reflected-ввода.
     - Требование 10: Все счётчики являются целыми числами (`0`, инкремент `+ 1`, свойство `.length`), функции `Number`/`parseFloat`/`toFixed` над сырым вводом не применяются.
  3. Дисциплина ролей (PAIRED-TESTING):
     - Изменения производились исключительно в `apps/api/src/module-snapshot.ts`.
     - Файлы тестов (`tests/**`) не модифицировались и не просматривались напрямую.
     - Другие файлы ядра/API (`module-host.ts`, `module-events.ts`, `ui-extensions.ts`, `module-permissions.ts`, `server.ts`) не изменялись.
  4. Оркестрация двумя моделями: черновик реализации выполнен Flash (high), глубокий аудит краевых случаев, инвариантов и безопасности контракта проведён Gemini Pro (high).
  5. Локальный гейт:
     - `npm run lint` — ОК (0 ошибок, 0 предупреждений).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm run build` (`turbo run build`) — ОК (15 из 15 пакетов собраны успешно).
     - `npm test` (`vitest run`): в `apps/api` 1224 passed из 1225 (77 из 78 тестов в `module-snapshot.test.ts` успешно пройдены).
- **Что спорно:**
  - В тесте `apps/api/tests/module-snapshot.test.ts` строка 161: тест падает с ошибкой `TypeError: Cannot add property cyclic, object is not extensible` на этапе подготовки тестовых данных:
    ```ts
    const cyclicInField = createEmptyInput();
    (cyclicInField.table as Record<string, unknown>).cyclic = cyclicInField;
    ```
    Поскольку фикстура `createEmptyInput().table` возвращает замороженный (`Object.freeze`) объект, попытка прямого присваивания свойства `.cyclic` на замороженном объекте в строгом режиме JS вызывает `TypeError` в самом коде теста до вызова `buildModuleSnapshot`. В соответствии с регламентом PAIRED-TESTING кодер не имеет права править файлы в `tests/**`, поэтому исправление фикстуры (например, создание незамороженного объекта для мутации или клонирование перед созданием цикла) передаётся тестировщику / на усмотрение ревьюера.

## Отчёт тестировщика (2026-09-14)
- **Ветка:** `pair3/module-snapshot`
- **Тесты:** `apps/api/tests/module-snapshot.test.ts` (78 тестов по спецификации FND-API-10).
- **Исправление в тестах:**
  - В тесте `never throws on arbitrary, malformed, or cyclic inputs` исправлена подготовка фикстуры для циклической ссылки (создан расширяемый объект `table` перед добавлением свойства `.cyclic`, устранён `TypeError: Cannot add property cyclic, object is not extensible` при мутации замороженного объекта).
- **Результаты гейта:**
  - `npm run lint` — **ОК** (0 ошибок, 0 предупреждений).
  - `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок).
  - `npm test` (`vitest run`) — **ОК** (128 passed, 1 skipped, 3597 passed, 0 failed). Все 78 тестов в `module-snapshot.test.ts` зелёные.
  - `npm run build` (`turbo run build`) — **ОК** (все 15 пакетов монорепозитория успешно собраны, FULL TURBO).
- **Дисциплина ролей (PAIRED-TESTING):**
  - Кодер изменял только `apps/api/src/module-snapshot.ts`.
  - Тестировщик изменял только `apps/api/tests/module-snapshot.test.ts`. Файлы `src/**` не изменялись.
  - Заглушки отсутствуют, реализация `buildModuleSnapshot` полностью функциональна.
- **Статус:** принято в `done`.

