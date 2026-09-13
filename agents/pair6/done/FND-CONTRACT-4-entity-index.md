# FND-CONTRACT-4 — buildEntityIndex: кто владеет какой сущностью

> Полоса `pair6` (пакет `packages/contracts`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/109` §3 (`entities`, `configurableEntities`).
> Нотация `<block>.<Entity>` — та же, что в принятом `promote-index.ts`.
> `BlockContract.ts`, `load-order.ts`, `validate-manifest.ts`, `promote-index.ts` — НЕ менять.

- **Пакет:** `packages/contracts`
- **Новый файл:** `packages/contracts/src/entity-index.ts`
- **Тесты:** `packages/contracts/tests/entity-index.test.ts`
- **Экспорт:** дополнить `packages/contracts/src/index.ts`.

Entity Engine должен знать, какая сущность какому модулю принадлежит и в какие из них разрешено
добавлять кастом-поля. Индекс строится один раз по манифестам.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface EntityOwner {
  readonly qualified: string;      // '<block>.<Entity>', напр. 'crm.Deal'
  readonly entity: string;         // 'Deal'
  readonly moduleId: string;       // 'ru.krona.crm'
  readonly configurable: boolean;  // можно ли добавлять кастом-поля
}

export interface EntityIndex {
  readonly entities: readonly EntityOwner[];  // по возрастанию qualified
}

export function buildEntityIndex(manifests: unknown): Result<EntityIndex, ValidationError>;
```

## Требования (тестер проверяет их)
1. Не массив → `err(field:'manifests', reason:'invalid_type')`. Пустой → `ok({ entities: [] })`.
2. `id` не reverse-DNS `ru.krona.<segment>` (строчные, ≥3 сегмента) → `err(field:'id', reason:'invalid_id')`;
   дубликат `id` → `duplicate_module_id`. `entities` не массив → `err(field:'entities', reason:'invalid_type')`;
   пустой массив — допустимо.
3. Имя сущности — `^[A-Z][A-Za-z0-9]*$` (с заглавной буквы). Иначе → `err(field:'entities', reason:'invalid_entity')`.
4. `qualified` = короткая часть `id` (последний сегмент reverse-DNS: `ru.krona.crm` → `crm`) + `.` + имя сущности.
5. Повтор сущности внутри одного модуля → `err(reason:'duplicate_entity')`.
   Одинаковые имена в **разных** модулях допустимы: `crm.Contact` и `staff.Contact` — разные сущности.
6. `configurableEntities`, если задан: каждый элемент обязан входить в `entities` того же модуля,
   иначе → `err(field:'configurableEntities', reason:'unknown_configurable_entity')`; повтор → `duplicate_entity`.
   Такие сущности получают `configurable: true`, остальные — `false`.
7. Порядок по `qualified` через `<`/`>`, **НЕ `localeCompare`** (не зависеть от локали хоста).
   Тест на воспроизводимость.
8. Результат заморожен (`Object.freeze`, включая элементы), вход не мутируется, prototype-safe.
9. Возвращать **первую** ошибку. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`,
   без reflected-ввода (имя сущности в reason не вставлять).
10. Денег здесь нет; `Number`/`parseFloat`/`toFixed` в файле быть не должно.

## Гейт
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.
Тесты: одинаковые имена в разных модулях; повтор внутри модуля; `configurableEntities` не из `entities`;
корректный флаг `configurable`; пустой набор; воспроизводимость порядка.

## Границы
Только `packages/contracts/src/entity-index.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair6/entity-index`.

## Отчёт кодера (agy6-codex)
- **Ветка:** `pair6/entity-index`
- **Что сделано:**
  1. Опубликованы интерфейсы `EntityOwner`, `EntityIndex` и сигнатура функции `buildEntityIndex` в `packages/contracts/src/entity-index.ts`, а также экспорты в `packages/contracts/src/index.ts` первым коммитом как сигнал тестеру (`feat(contracts): add buildEntityIndex surface`).
  2. Реализована функция `buildEntityIndex(manifests)` в `packages/contracts/src/entity-index.ts`:
     - Валидация входного значения: если не массив → `err(field: 'manifests', reason: 'invalid_type')`; если пустой массив → `ok({ entities: [] })` (замороженный).
     - Для каждого элемента `manifests`:
       - Проверка на объект (не null, не массив) и наличие собственного строкового `id` формата reverse-DNS `ru.krona.<segment>` (≥3 сегментов, строчные буквы/цифры/точки) → `err(field: 'id', reason: 'invalid_id')`.
       - Проверка уникальности `id` среди модулей → `err(field: 'id', reason: 'duplicate_module_id')`.
       - Проверка поля `entities`: обязательное наличие собственного свойства, массив → `err(field: 'entities', reason: 'invalid_type')`.
       - Валидация каждого имени сущности: строка, строго формат `^[A-Z][A-Za-z0-9]*$` → `err(field: 'entities', reason: 'invalid_entity')`.
       - Проверка отсутствия дубликатов сущностей внутри одного модуля → `err(field: 'entities', reason: 'duplicate_entity')`. Одинаковые сущности в разных модулях разрешены.
       - Валидация `configurableEntities` (если задан и не undefined): проверка, что является массивом → `err(field: 'configurableEntities', reason: 'invalid_type')`; каждый элемент обязан присутствовать в `entities` текущего модуля → `err(field: 'configurableEntities', reason: 'unknown_configurable_entity')`; проверка на отсутствие дубликатов → `err(field: 'configurableEntities', reason: 'duplicate_entity')`.
       - Формирование короткого имени модуля (последний сегмент `id`) и `qualified = '<shortName>.<Entity>'`.
       - Проставление флага `configurable: true` для сущностей из `configurableEntities`, `false` для остальных.
     - Детерминированная сортировка списка сущностей по возрастанию `qualified` через операторы `<` и `>` (с фолбэком по `moduleId`), строго без `localeCompare` для независимости от локали хоста.
     - Полная глубокая заморозка результата (`Object.freeze` на корневом объекте, массиве `entities` и каждом объекте `EntityOwner`).
     - Prototype-safety через `hasOwn` (`Object.prototype.hasOwnProperty.call`), входные данные не мутируются.
     - Возврат первой ошибки через `Result<EntityIndex, ValidationError>` без `throw`, без reflected-ввода в `reason`.
     - Денежных вычислений нет; `Number`, `parseFloat`, `toFixed` отсутствуют.
  3. Двухмодельная оркестрация: черновик Flash (high) + верификация и аудит краевых случаев Gemini Pro (high).
  4. Локальный гейт:
     - `npm run lint` — 0 ошибок.
     - `npm run typecheck --workspace=@krona/contracts` — 0 ошибок.
     - `npm test` — 124 passed (включая все 33 теста в `packages/contracts/tests/entity-index.test.ts`), 0 failed.
     - `npm run build --workspace=@krona/contracts` — успешно собрано.
- **Спорные моменты:** отсутствуют, реализация строго следует контракту и спецификации.
