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
