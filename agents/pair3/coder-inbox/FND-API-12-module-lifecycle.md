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
