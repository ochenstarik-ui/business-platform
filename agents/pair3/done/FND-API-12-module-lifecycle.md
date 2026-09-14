# FND-API-12 — applyModuleLifecycleTransition: переходы состояний модуля

> Полоса `pair3`. Кодер — `apps/api/src/**`, тестер — `apps/api/tests/**`.
> Импорты только через `@krona/core`.

- **Новый файл:** `apps/api/src/module-lifecycle.ts`
- **Тесты:** `apps/api/tests/module-lifecycle.test.ts` (пишет тестер)

Ориентир — `docs/FOUNDATION-BUILD-PLAN.md`, пункт 2 раздела «Что достроить в ядре»:
«закрыть 404/503 при disable».

## Зачем это нужно

Маршрутизация уже умеет отвечать 404 и 503 в зависимости от того, включён модуль или нет
(`module-route.ts` возвращает `kind: 'disabled'`, `module-http.ts` отдаёт коды). Но само
состояние сейчас — булево `enabled`, и никаких правил перехода нет: любой вызов может
переключить модуль в любую сторону.

Для хоста с подключаемыми модулями этого мало. Модуль, упавший при монтировании, обязан
остаться в состоянии отказа и **не включаться повторно сам по себе** — иначе цикл «упал →
включился → упал» будет крутиться без вмешательства человека. И наоборот: выключение обязано
срабатывать из любого рабочего состояния немедленно, потому что это аварийный рычаг
администратора.

## Сигнатура (кодер публикует первым коммитом)

```ts
import { type Result, ValidationError } from '@krona/core';

export type ModuleState = 'installed' | 'enabled' | 'disabled' | 'failed';

export type ModuleAction = 'enable' | 'disable' | 'fail' | 'recover' | 'uninstall';

export interface LifecycleTransition {
  readonly from: ModuleState;
  readonly action: ModuleAction;
  readonly to: ModuleState;
  /** true, если действие ничего не меняет (уже в целевом состоянии). */
  readonly noop: boolean;
}

export function applyModuleLifecycleTransition(
  current: unknown,
  action: unknown,
): Result<LifecycleTransition, ValidationError>;
```

Функция **чистая**: никакого ввода-вывода, никакого `Date.now()`, никакого состояния между
вызовами. Она только отвечает, допустим ли переход и к чему он приводит.

## Требования (тестер проверяет их по этому тексту)

1. `current` не входит в `ModuleState` → `err({field:'current', reason:'invalid_state'})`.
   `action` не входит в `ModuleAction` → `{field:'action', reason:'invalid_action'}`.
   Проверять строгим сравнением со списком, а не приведением типов.
2. Таблица переходов, других переходов нет:
   - `installed` + `enable` → `enabled`
   - `enabled` + `disable` → `disabled`
   - `disabled` + `enable` → `enabled`
   - любое состояние, кроме `failed`, + `fail` → `failed`
   - `failed` + `recover` → `disabled` (**не** `enabled`)
   - `disabled` + `uninstall` → `installed`
   - `failed` + `uninstall` → `installed`
3. **`failed` + `enable` запрещено** → `err({field:'action', reason:'transition_not_allowed'})`.
   Это главное правило задачи: упавший модуль поднимается только через `recover`, и попадает
   при этом в `disabled`, а не сразу в работу. Человек включает его отдельным действием,
   осознанно.
4. `enabled` + `uninstall` запрещено → `transition_not_allowed`. Сначала выключить.
   Снятие работающего модуля оборвало бы запросы, которые он уже обслуживает.
5. Повтор того же действия — **не ошибка**, а `noop: true` с `to === from`:
   `enabled` + `enable`, `disabled` + `disable`, `failed` + `fail`. Идемпотентность нужна,
   потому что действия приходят из панели и могут дублироваться.
6. Ошибка содержит только `{field, reason}` — без отражения значений из входа.
7. Результат заморожен, вход не мутируется, `throw` нет — только `Result`.
8. Никаких зависимостей от текущего времени, локали и часового пояса хоста.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.

Тесты обязаны покрывать **всю** таблицу переходов, а не выборочно: каждый допустимый переход,
каждый запрещённый (особенно `failed` + `enable` и `enabled` + `uninstall`), каждый noop,
невалидное состояние, невалидное действие, `null`/`undefined`/число/объект на обоих аргументах.
Отдельный тест: два вызова с одинаковыми аргументами дают идентичный результат.

## Границы

Только `apps/api/src/module-lifecycle.ts` плюс экспорт из `apps/api/src/index.ts`, если он там
собирается. `module-host.ts`, `module-route.ts`, `module-http.ts` и `module-mount.ts`
**не трогать** — подключение состояний к маршрутизации будет отдельной задачей, после приёмки
этой. Ветка `pair3/module-lifecycle`.

## Отчёт кодера (2026-09-14)
- **Ветка:** `pair3/module-lifecycle`
- **Что сделано:**
  1. Опубликована поверхность в первом коммите (сигнал тестеру, коммит `77ba697`):
     - В `apps/api/src/module-lifecycle.ts` объявлены типы `ModuleState`, `ModuleAction`, интерфейс `LifecycleTransition` и сигнатура чистой функции `applyModuleLifecycleTransition` со stub-телом (`throw new Error('не реализовано')`).
     - Запушена ветка `pair3/module-lifecycle` в `origin`.
  2. Полностью реализована функция `applyModuleLifecycleTransition` (коммит `12660f7`):
     - Требование 1: Строгая валидация типов состояний и действий через `VALID_STATE_SET` (`Set<unknown>`) и `VALID_ACTION_SET` (`Set<unknown>`) с проверкой строгого вхождения без приведения типов. Невалидное состояние возвращает `err(new ValidationError({ field: 'current', reason: 'invalid_state' }))`. Невалидное действие возвращает `err(new ValidationError({ field: 'action', reason: 'invalid_action' }))`.
     - Требование 2: Таблица переходов реализована декларативно в замороженном объекте `TRANSITIONS`:
       - `installed` + `enable` → `enabled` (`noop: false`)
       - `enabled` + `disable` → `disabled` (`noop: false`)
       - `disabled` + `enable` → `enabled` (`noop: false`)
       - любое состояние, кроме `failed`, + `fail` → `failed` (`noop: false`)
       - `failed` + `recover` → `disabled` (`noop: false`, строго не `enabled`)
       - `disabled` + `uninstall` → `installed` (`noop: false`)
       - `failed` + `uninstall` → `installed` (`noop: false`)
     - Требование 3: Переход `failed` + `enable` запрещён — возвращает `err(new ValidationError({ field: 'action', reason: 'transition_not_allowed' }))`.
     - Требование 4: Переход `enabled` + `uninstall` запрещён — возвращает `err(new ValidationError({ field: 'action', reason: 'transition_not_allowed' }))`.
     - Требование 5: Повторные действия реализованы как идемпотентные `noop: true` с `to === from`:
       - `enabled` + `enable` → `enabled` (`noop: true`)
       - `disabled` + `disable` → `disabled` (`noop: true`)
       - `failed` + `fail` → `failed` (`noop: true`)
     - Все остальные неразрешённые переходы (`installed` + `disable`, `installed` + `recover`, `installed` + `uninstall`, `enabled` + `recover`, `disabled` + `recover`, `failed` + `disable`) возвращают `err(new ValidationError({ field: 'action', reason: 'transition_not_allowed' }))`.
     - Требование 6: Все детали ошибок содержат строго `{ field, reason }` и не содержат отражения значений из входа.
     - Требование 7: Результат полностью иммутабелен (все объекты и возвращаемые структуры заморожены через `Object.freeze`), входные аргументы не мутируются, функция не бросает исключений (`throw`), результат возвращается исключительно через тип `Result`.
     - Требование 8: Функция абсолютно детерминирована и чиста — никаких обращений к системному времени, таймерам, часовым поясам или локали хоста.
  3. Дисциплина ролей (PAIRED-TESTING):
     - Изменения производились строго в `apps/api/src/module-lifecycle.ts`.
     - Файлы тестов (`tests/**`) не модифицировались и не просматривались.
     - Соседние модули (`module-host.ts`, `module-route.ts`, `module-http.ts`, `module-mount.ts` и т.д.) не изменялись.
  4. Оркестрация двумя моделями:
     - Черновик реализации выполнен Flash (high).
     - Доработка и глубокий аудит краевых случаев, инвариантов и чистоты контракта проведены Gemini Pro (high).
  5. Локальный гейт:
     - `npm run lint` — зелёный (0 ошибок).
     - `npm run typecheck` (`tsc --build`) — зелёный (0 ошибок).
     - `npm run build` (`turbo run build`) — зелёный (15 из 15 пакетов собраны успешно).
     - `npm test` (`vitest run`) — 134 файла тестов, 3899 тестов зелёные (0 фейлов).
- **Что спорно:**
  - Вопросов и спорных моментов нет, спецификация задачи выполнена строго и полностью.

## Отчёт тестировщика (2026-09-14)
- **Ветка:** `pair3/module-lifecycle`
- **Тесты:** `apps/api/tests/module-lifecycle.test.ts` (46 тестов по спецификации FND-API-12).
- **Покрытие требований спецификации:**
  - Сигнатура чистой функции `applyModuleLifecycleTransition`, отсутствие бросания исключений (`throw`), результат строго через `Result`.
  - Требование 1: строгая валидация типов состояний `ModuleState` ('installed' | 'enabled' | 'disabled' | 'failed') и действий `ModuleAction` ('enable' | 'disable' | 'fail' | 'recover' | 'uninstall'). Невалидные типы (null, undefined, числа, булевы, объекты, массивы, функции, символы, bigint) и строки (пустые, с пробелами, разный регистр, неизвестные значения) возвращают `ValidationError` с `{ field: 'current', reason: 'invalid_state' }` или `{ field: 'action', reason: 'invalid_action' }`. При невалидности обоих полей приоритет у валидации `current`.
  - Требование 2: все разрешённые переходы (`installed` + `enable` → `enabled`, `enabled` + `disable` → `disabled`, `disabled` + `enable` → `enabled`, любое состояние кроме `failed` + `fail` → `failed`, `failed` + `recover` → `disabled` (строго не `enabled`), `disabled` + `uninstall` → `installed`, `failed` + `uninstall` → `installed`) возвращают `noop: false`.
  - Требование 3: запрет перехода `failed` + `enable` (`transition_not_allowed`), восстановление возможно только через двухшаговый переход (`recover` → `disabled`, затем `enable` → `enabled`).
  - Требование 4: запрет перехода `enabled` + `uninstall` (`transition_not_allowed`), снятие возможно только после выключения (`disable` → `disabled`, затем `uninstall` → `installed`).
  - Требование 5: повтор действия идемпотентен (`noop: true`, `to === from`) для `enabled` + `enable`, `disabled` + `disable`, `failed` + `fail`.
  - Исчерпывающая матрица состояний и переходов: протестированы все 20 комбинаций (4 состояния × 5 действий), каждый недопустимый переход возвращает `transition_not_allowed`.
  - Требование 6: детали ошибок содержат строго `{ field, reason }` без отражения сырых значений аргументов или конфиденциальных данных.
  - Требование 7: иммутабельность — возвращаемый объект перехода заморожен (`Object.isFrozen`), входные аргументы не мутируются.
  - Требование 8: функция чистая и детерминированная — повторные вызовы с одинаковыми аргументами возвращают идентичный результат, независимость от времени хоста и локали.
- **Результаты гейта:**
  - `npm run lint` — **ОК** (0 ошибок, 0 предупреждений).
  - `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок).
  - `npm test` (`vitest run`) — **ОК** (135 passed, 1 skipped, 3945 passed, 0 failed). Все 46 тестов в `module-lifecycle.test.ts` зелёные.
  - `npm run build` (`turbo run build`) — **ОК** (все 15 пакетов монорепозитория успешно собраны, 14 cached, 1 build).
- **Дисциплина ролей (PAIRED-TESTING):**
  - Кодер изменял только `apps/api/src/module-lifecycle.ts`.
  - Тестировщик создал и изменял только `apps/api/tests/module-lifecycle.test.ts`. Файлы `src/**` не изменялись и не просматривались.
  - Заглушки отсутствуют, реализация `applyModuleLifecycleTransition` полностью функциональна.
- **Статус:** принято в `done`.
