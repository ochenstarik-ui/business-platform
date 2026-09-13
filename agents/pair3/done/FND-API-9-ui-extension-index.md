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

## Отчёт кодера (2026-09-14)
- **Ветка:** `pair3/ui-extensions`
- **Что сделано:**
  1. Опубликована поверхность в первом коммите (сигнал тестеру):
     - В `apps/api/src/ui-extensions.ts` добавлены интерфейсы `UiExtensionDeclaration`, `SlotContribution`, `UiExtensionIndex` и сигнатура функции `buildUiExtensionIndex` со stub-телом (`throw new Error('не реализовано')`).
     - Запушена ветка `pair3/ui-extensions` в `origin` (коммит `7b67e5b`).
  2. Полностью реализована функция `buildUiExtensionIndex` (коммит `82f1bdf`):
     - Требование 1: не-массив во входе -> `err(field: 'modules', reason: 'invalid_type')`. Пустой массив `[]` -> `ok({ slots: [] })`.
     - Требование 2: валидация `moduleId` по reverse-DNS `^ru\.krona\.[a-z0-9]+(?:\.[a-z0-9]+)*$` (строчные, >=3 сегмента), иначе `err(field: 'moduleId', reason: 'invalid_id')`. Дубликат `moduleId` -> `err(field: 'moduleId', reason: 'duplicate_module_id')`. Отсутствующий или пустой `uiExtensions` трактуется как пустой массив без ошибок.
     - Требование 3: валидация `slot` по регулярному выражению `^[a-z0-9]+(?:\.[a-z0-9_]+)+$` (непустая строка, >=2 сегмента), иначе -> `err(field: 'slot', reason: 'invalid_slot')`.
     - Требование 4: валидация `component` — непустая строка без пробелов (`/\s/.test(rawComponent)`), иначе -> `err(field: 'component', reason: 'invalid_component')`.
     - Требование 5: дублирование слота одним модулем проверяется через `moduleSeenSlots`, возвращает `err(reason: 'duplicate_slot_contribution')`. Разные модули в один слот разрешены и аккумулируются.
     - Требование 6: сортировка слотов по возрастанию `slot`, а внутри каждого слота — по `moduleId` с использованием безопасного `compareAsc` на операторах `<`/`>` (строго без `localeCompare`, полная независимость от локали хоста и воспроизводимость).
     - Требование 7: глубокая заморозка результата через `Object.freeze` (корневой объект, массив `slots`, каждый объект слота, массив `contributions`, каждый объект вклада). Входные данные не мутируются. Prototype-safe проверки через `hasOwn` (`Object.prototype.hasOwnProperty.call`) и `Map`/`Set`.
     - Требование 8: возврат первой встреченной ошибки. Без `throw` в рабочем коде — только `Result`. Ошибки строго формата `{ field, reason }` или `{ reason }`, без reflected-ввода.
     - Требование 9: денежные вычисления отсутствуют; `Number`, `parseFloat`, `toFixed` не используются.
  3. Дисциплина ролей (PAIRED-TESTING): изменения велись строго в `apps/api/src/ui-extensions.ts`. Файлы тестов (`tests/**`) не создавались, не модифицировались и не просматривались. Другие файлы ядра/API (`server.ts`, `module-host.ts`, `module-events.ts`) не изменялись.
  4. Оркестрация двумя моделями: черновой проход выполнен Flash (high), проверка краевых случаев, инвариантов и чистоты контракта — Gemini Pro (high).
  5. Локальный гейт:
     - `npm run lint` — ОК (0 ошибок).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (123 passed, 1 skipped, 3283 passed, 0 failed).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов собраны успешно).
- **Что спорно:**
  - Спорных моментов нет. Спецификация FND-API-9 полностью реализована.

## Отчёт тестировщика (2026-09-14)
- **Ветка:** `pair3/ui-extensions`
- **Тесты:** `apps/api/tests/ui-extensions.test.ts` (127 тестов по спецификации FND-API-9).
- **Результаты гейта:**
  - `npm run lint` — **ОК** (0 ошибок).
  - `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок).
  - `npm test` (`vitest run`) — **ОК** (124 passed, 1 skipped, 3410 passed, 0 failed). Все 127 тестов в `ui-extensions.test.ts` зелёные.
  - `npm run build` (`turbo run build`) — **ОК** (все 15 пакетов монорепозитория успешно собраны, FULL TURBO).
- **Дисциплина ролей (PAIRED-TESTING):**
  - Кодер изменял только `apps/api/src/ui-extensions.ts`.
  - Тестировщик создал и изменял только `apps/api/tests/ui-extensions.test.ts`.
  - Заглушки отсутствуют, реализация полностью функциональна.
- **Статус:** принято в `done`.
