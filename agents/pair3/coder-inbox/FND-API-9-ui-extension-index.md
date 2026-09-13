# FND-API-9 — buildUiExtensionIndex: что модули кладут в слоты интерфейса

> Полоса `pair3` (пакет `apps/api`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/109` (`UiExtension { slot, component }`), `docs/34-MODULE-SYSTEM`.
> Чистая функция. `server.ts`, `module-host.ts`, `module-events.ts` — НЕ трогать.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/ui-extensions.ts`
- **Тесты:** `apps/api/tests/ui-extensions.test.ts`

Модуль объявляет `uiExtensions: { slot, component }[]` — куда в интерфейсе он подставляет свой компонент
(слот `settings.module` уже обслуживает принятый `PlatformGeneratedSettings`). Host должен один раз
собрать индекс «слот → что в него кладут», чтобы оболочка знала, что рисовать.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface UiExtensionDeclaration {
  readonly moduleId: string;
  readonly uiExtensions: readonly { readonly slot: string; readonly component: string }[];
}

export interface SlotContribution {
  readonly moduleId: string;
  readonly component: string;
}

export interface UiExtensionIndex {
  readonly slots: readonly {
    readonly slot: string;
    readonly contributions: readonly SlotContribution[];
  }[];
}

export function buildUiExtensionIndex(input: unknown): Result<UiExtensionIndex, ValidationError>;
```

## Требования (тестер проверяет их)
1. Не массив → `err(field:'modules', reason:'invalid_type')`. Пустой → `ok({ slots: [] })`.
2. `moduleId` не reverse-DNS `ru.krona.<segment>` (строчные, ≥3 сегмента) → `err(field:'moduleId', reason:'invalid_id')`.
   Дубликат `moduleId` → `duplicate_module_id`. Отсутствующий или пустой `uiExtensions` — нормально.
3. `slot` — непустая строка вида `^[a-z0-9]+(?:\.[a-z0-9_]+)+$` (≥2 сегмента), иначе → `err(field:'slot', reason:'invalid_slot')`.
4. `component` — непустая строка без пробелов, иначе → `err(field:'component', reason:'invalid_component')`.
5. Один модуль дважды заявляет **один и тот же** слот → `err(reason:'duplicate_slot_contribution')`.
   Разные модули в один слот — **допустимо**: оболочка отрисует несколько вкладов.
6. Порядок: слоты по возрастанию `slot`, внутри — по `moduleId`; сравнение через `<`/`>`,
   **НЕ `localeCompare`** (не зависеть от локали хоста). Тест на воспроизводимость.
7. Результат заморожен (`Object.freeze`, включая вложенные массивы), вход не мутируется, prototype-safe.
8. Возвращать **первую** ошибку. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`, без reflected-ввода.
9. Денег здесь нет; `Number`/`parseFloat`/`toFixed` в файле быть не должно.

## Гейт
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.
Тесты: несколько модулей в один слот; повтор слота одним модулем → ошибка; кривой `slot`/`component`;
пустой набор; воспроизводимость порядка.

## Границы
Только `apps/api/src/ui-extensions.ts` + тесты. Ветка `pair3/ui-extensions`.
