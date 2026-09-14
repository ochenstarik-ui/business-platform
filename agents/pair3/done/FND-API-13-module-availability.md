# FND-API-13 — resolveModuleAvailability: состояние модуля → ответ маршрутизатора

> Полоса `pair3`. Кодер — `apps/api/src/**`, тестер — `apps/api/tests/**`.
> Импорты только через `@krona/core`.

- **Новый файл:** `apps/api/src/module-availability.ts`
- **Тесты:** `apps/api/tests/module-availability.test.ts` (пишет тестер)

Продолжение FND-API-12. Та задача описала переходы состояний; эта отвечает на вопрос,
что маршрутизатор делает с каждым состоянием.

## Зачем это нужно

`module-route.ts` сейчас решает по булеву полю: `if (!bestMatch.module.enabled)` → `disabled`
(строка 112). После FND-API-12 состояний четыре, и булево их не различает. Важнее всего то,
что **`failed` неотличим от `disabled`**: упавший модуль выглядит для маршрутизатора так же,
как намеренно выключенный.

Разница существенная. Выключенный модуль выключил человек — это нормальное состояние, и 503
с обещанием «вернётся» уместно. Упавший модуль не работает не по чьему-то решению, и трафик
к нему идти не должен ни при каких условиях, пока человек не разберётся. Смешивая их, мы
теряем единственный сигнал, по которому можно отличить аварию от планового отключения.

Второй случай — `installed`. Модуль установлен, но никогда не включался: его маршруты не
смонтированы. Отвечать 503 значит утверждать, что такой путь существует и временно недоступен.
Честный ответ — 404: для внешнего мира этого пути нет.

## Сигнатура (кодер публикует первым коммитом)

```ts
import { type Result, ValidationError } from '@krona/core';
import { type ModuleState } from './module-lifecycle.js';

export type ModuleAvailability =
  | { readonly kind: 'serve' }
  | { readonly kind: 'unavailable'; readonly statusCode: 503; readonly reason: string }
  | { readonly kind: 'hidden'; readonly statusCode: 404 };

export function resolveModuleAvailability(state: unknown): Result<ModuleAvailability, ValidationError>;
```

`ModuleState` **импортировать** из `./module-lifecycle.js`, своего списка состояний не заводить:
два расходящихся перечисления — это гарантированное расхождение поведения.

## Требования (тестер проверяет их по этому тексту)

1. `state` не входит в `ModuleState` → `err({field:'state', reason:'invalid_state'})`.
   Строгое сравнение со списком, без приведения типов.
2. Таблица, других вариантов нет:
   - `enabled` → `{kind:'serve'}`
   - `disabled` → `{kind:'unavailable', statusCode:503, reason:'module_disabled'}`
   - `failed` → `{kind:'unavailable', statusCode:503, reason:'module_failed'}`
   - `installed` → `{kind:'hidden', statusCode:404}`
3. `reason` различает `module_disabled` и `module_failed` — именно ради этого различия задача
   и существует. Один общий код причины обесценивает её целиком.
4. `reason` — **внутренний** код для логов и панели. В теле HTTP-ответа он оказаться не должен:
   наружу уходит только статус. Отдельного кода для этого здесь не пишем, но и не делаем
   ничего, что подталкивало бы вызывающего отдать `reason` клиенту.
5. Результат заморожен, без `throw` — только `Result`. Функция чистая: ни времени, ни локали,
   ни состояния между вызовами.
6. Ошибка содержит только `{field, reason}` без отражения значения из входа.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.

Тесты обязаны покрывать все четыре состояния, различие `module_disabled` и `module_failed`
отдельной проверкой, невалидный вход (`null`, `undefined`, число, объект, пустая строка,
строка с другим значением), заморозку результата и повторный вызов с тем же аргументом.

## Границы

Только `apps/api/src/module-availability.ts` плюс экспорт, если он собирается в `index.ts`.
`module-route.ts`, `module-http.ts` и `module-lifecycle.ts` **не менять** — подключение этой
функции к маршрутизации будет отдельной задачей после приёмки. Ветка `pair3/module-availability`.

## Отчёт кодера (2026-09-14)
- **Ветка:** `pair3/module-availability`
- **Что сделано:**
  1. Опубликована поверхность в первом коммите (сигнал тестеру, коммит `22ab93b`):
     - В `apps/api/src/module-availability.ts` объявлен тип `ModuleAvailability`, реэкспорт `ModuleState` из `./module-lifecycle.js` и сигнатура чистой функции `resolveModuleAvailability(state: unknown): Result<ModuleAvailability, ValidationError>` со stub-телом (`throw new Error('не реализовано')`).
     - Запушена ветка `pair3/module-availability` в `origin`.
  2. Полностью реализована функция `resolveModuleAvailability` (коммит `00557e3`):
     - Требование 1: Строгая валидация `state` без приведения типов (проверка строгого равенства с `'enabled'`, `'disabled'`, `'failed'`, `'installed'`). Невалидный вход (`null`, `undefined`, число, объект, массив, пустая строка, строка с пробелами, строка в другом регистре, неизвестная строка) возвращает `err(new ValidationError(Object.freeze({ field: 'state', reason: 'invalid_state' })))`.
     - Требование 2: Таблица соответствий реализована в иммутабельной структуре:
       - `enabled` → `{ kind: 'serve' }`
       - `disabled` → `{ kind: 'unavailable', statusCode: 503, reason: 'module_disabled' }`
       - `failed` → `{ kind: 'unavailable', statusCode: 503, reason: 'module_failed' }`
       - `installed` → `{ kind: 'hidden', statusCode: 404 }`
     - Требование 3: Поле `reason` строго различает `module_disabled` (плановое отключение) и `module_failed` (аварийный сбой модуля).
     - Требование 4: `reason` является внутренним кодом для логов и панели, в теле HTTP-ответа наружу уходит только статус.
     - Требование 5: Результат полностью заморожен (`Object.freeze`), функция чистая (без времени, локали, внешнего состояния, детерминирована, без `throw`).
     - Требование 6: Детали ошибки содержат строго `{ field: 'state', reason: 'invalid_state' }` без отражения сырых значений из входа.
  3. Дисциплина ролей (PAIRED-TESTING):
     - Изменения производились исключительно в `apps/api/src/module-availability.ts`.
     - Файлы тестов (`tests/**`) не модифицировались и не просматривались.
     - Соседние файлы (`module-route.ts`, `module-http.ts`, `module-lifecycle.ts`) не изменялись.
  4. Оркестрация двумя моделями:
     - Черновик реализации выполнен Flash (high).
     - Доработка, аудит краевых случаев, инвариантов и чистоты контракта выполнены Gemini Pro (high).
  5. Локальный гейт:
     - `npm run lint` — зелёный (0 ошибок).
     - `npm run typecheck` (`tsc --build`) — зелёный (0 ошибок).
     - `npm run build` (`turbo run build`) — зелёный (15 из 15 пакетов собраны успешно).
     - `npm test` (`vitest run`) — 135 файлов тестов, 3957 тестов зелёные (0 фейлов).
- **Что спорно:**
  - Вопросов и спорных моментов нет, спецификация задачи выполнена строго и полностью.

## Отчёт тестировщика (2026-09-14)
- **Ветка:** `pair3/module-availability`
- **Тесты:** `apps/api/tests/module-availability.test.ts` (23 теста по спецификации FND-API-13).
- **Покрытие требований спецификации:**
  - Сигнатура и контракт: чистая функция `resolveModuleAvailability(state: unknown): Result<ModuleAvailability, ValidationError>`, отсутствие `throw`, результат строго через `Result`.
  - Требование 1: строгая валидация `state` без приведения типов; возврат `err` с `ValidationError({ field: 'state', reason: 'invalid_state' })` для `undefined`, `null`, чисел, булевых значений, объектов, массивов, функций, символов, bigint, а также пустых строк, строк с пробелами, неверным регистром и неизвестными состояниями.
  - Требование 2: таблица соответствий:
    - `'enabled'` → `{ kind: 'serve' }`
    - `'disabled'` → `{ kind: 'unavailable', statusCode: 503, reason: 'module_disabled' }`
    - `'failed'` → `{ kind: 'unavailable', statusCode: 503, reason: 'module_failed' }`
    - `'installed'` → `{ kind: 'hidden', statusCode: 404 }`
  - Требование 3: строгое различие `module_disabled` (плановое отключение) и `module_failed` (авария) отдельным тестом.
  - Требование 4: изоляция внутренних свойств (только требуемые поля для каждого kind, отсутствие утечки внутренних полей).
  - Требование 5: глубокая заморозка результата (`Object.isFrozen`), детерминизм при повторных вызовах с тем же аргументом, независимость от времени и локали.
  - Требование 6: детали ошибки содержат строго `{ field: 'state', reason: 'invalid_state' }` без отражения сырых значений или чувствительных данных.
- **Результаты гейта:**
  - `npm run lint` — **ОК** (0 ошибок, 0 предупреждений).
  - `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок).
  - `npm test` (`vitest run`) — **ОК** (136 passed, 1 skipped, 3980 passed, 0 failed). Все 23 теста в `module-availability.test.ts` зелёные.
  - `npm run build` (`turbo run build`) — **ОК** (все 15 пакетов собраны успешно, 14 cached, 1 build).
- **Дисциплина ролей (PAIRED-TESTING):**
  - Кодер изменял только `apps/api/src/module-availability.ts`.
  - Тестировщик создал и изменял только `apps/api/tests/module-availability.test.ts`. Файлы реализации `src/**` не изменялись и не просматривались.
  - Заглушки отсутствуют, реализация полностью функциональна.
- **Статус:** принято в `done`.

