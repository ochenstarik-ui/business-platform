# FND-CORE-2 — diffEntitySchema: что меняется в сущности и что при этом теряется

> Полоса `pair` (первая пара). Кодер — `packages/core/src/**`, тестер — `packages/core/tests/**`.

- **Новый файл:** `packages/core/src/entity-schema-diff.ts`
- **Тесты:** `packages/core/tests/entity-schema-diff.test.ts` (пишет тестер)

Продолжение принятой FND-CORE-1. Схема сущности собирается; теперь нужно уметь сравнить
две её версии.

## Зачем это нужно

Когда модуль обновляется, набор кастомных полей сущности меняется. Применять новую схему
вслепую нельзя: **исчезнувшее поле — это данные, которые перестанут быть доступны**, а
сменившийся тип — данные, которые перестанут читаться так, как записаны.

Разница с обновлением модуля в целом (`diffBlockManifests`, уже принят) в том, что там речь
о декларациях, а здесь — о хранимых значениях клиента. Поэтому главное требование не
«перечислить изменения», а **отделить безопасные от разрушительных** и не дать второму
притвориться первым.

## Сигнатура (кодер публикует первым коммитом)

```ts
import { type Result, ValidationError } from '@krona/core';
import { type EntitySchema } from './entity-schema.js';

export interface FieldChange {
  readonly key: string;
  /** 'added' | 'removed' | 'type_changed' | 'required_added' */
  readonly kind: string;
}

export interface EntitySchemaDiff {
  readonly entity: string;
  /** Все изменения, по возрастанию key, затем по kind. */
  readonly changes: readonly FieldChange[];
  /** true, если есть removed или type_changed — значения станут недоступны или нечитаемы. */
  readonly destructive: boolean;
  /** true, если поле стало обязательным: существующие записи без значения перестанут проходить проверку. */
  readonly requiresBackfill: boolean;
}

export function diffEntitySchema(
  previous: unknown,
  next: unknown,
): Result<EntitySchemaDiff, ValidationError>;
```

## Требования (тестер проверяет их по этому тексту)

1. Аргументы — объекты формы `EntitySchema` с полями `entity` и `fields`. Не тот вид →
   `err({field:'previous'|'next', reason:'invalid_type'})`.
2. `previous.entity !== next.entity` → `{field:'entity', reason:'entity_mismatch'}`.
   Сравнивать схемы разных сущностей бессмысленно и опасно.
3. Виды изменений, по ключу поля:
   - есть только в `next` → `added`;
   - есть только в `previous` → `removed`;
   - есть в обеих, но `definition.type` различается → `type_changed`;
   - есть в обеих, тип совпал, `required` был `false`, стал `true` → `required_added`.
   Поле, не изменившееся ни по одному признаку, в `changes` не попадает.
4. **Системные поля не сравниваются на добавление и удаление.** Их набор задаёт ядро, и
   расхождение там означает ошибку вызывающего, а не изменение схемы модуля:
   если множества ключей системных полей не совпадают →
   `{field:'fields', reason:'system_fields_mismatch'}`.
5. `destructive` истинно тогда и только тогда, когда есть хотя бы одно `removed` или
   `type_changed`. Не выводить его через отрицание других видов: при добавлении нового вида
   изменения такое условие молча соврёт.
6. `requiresBackfill` истинно тогда и только тогда, когда есть хотя бы одно `required_added`.
7. Порядок `changes` — по возрастанию `key`, при совпадении ключа по возрастанию `kind`,
   сравнение через `<`/`>`. **`localeCompare` не применять**: план обновления обязан выглядеть
   одинаково на любой машине, иначе два администратора увидят разные списки для одного обновления.
8. Ошибка содержит только `{field, reason}` — **без ключа поля**. Ключи задаёт администратор
   клиента, им нечего делать в логах платформы.
9. Без `throw` — только `Result`. Вход не мутируется, результат заморожен вглубь.
10. Чтение свойств — только собственные (`Object.prototype.hasOwnProperty`).

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.

Тесты обязаны бить по веткам отказа: не объект в каждом аргументе; разные `entity`;
несовпадающие системные поля; каждый из четырёх видов изменения по отдельности; поле без
изменений отсутствует в `changes`; `destructive` ложно при одних только `added`;
`destructive` истинно при `removed` и отдельно при `type_changed`; `requiresBackfill` истинно
только при `required_added`; порядок не зависит от порядка полей во входе; результат заморожен;
две одинаковые схемы дают пустой `changes` и оба флага ложными.

## Границы

Только `packages/core/src/entity-schema-diff.ts` плюс экспорт из `packages/core/src/index.ts`.
`entity-schema.ts` и `field-definition.ts` не менять — они приняты.
Ветка `pair/schema-diff`.

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/schema-diff`
- **Что сделано:**
  1. Опубликована поверхность первым коммитом (`54916e6`): типы `FieldChange`, `EntitySchemaDiff`, сигнатура `diffEntitySchema` в `packages/core/src/entity-schema-diff.ts` (с временным throw 'не реализовано'), экспорт из `packages/core/src/index.ts`. Ветка `pair/schema-diff` запушена в `origin` как сигнал тестировщику.
  2. Оркестрация двумя моделями: черновик Flash (high) и доработка/верификация Gemini Pro (high) по инвариантам, защите от prototype pollution, глубокой рекурсивной заморозке `deepFreeze`, проверкам структуры входных объектов и краевым случаям.
  3. Полностью реализована функция `diffEntitySchema(previous, next)`:
     - Валидация входа: оба аргумента проверяются на принадлежность к форме `EntitySchema` (объект с непустым строковым полем `entity` и массивом `fields`, где каждый элемент содержит `key`, `system: boolean`, `definition.type: string`). При несоответствии возвращается `err(new ValidationError({ field: 'previous' | 'next', reason: 'invalid_type' }))`.
     - Несовпадение сущностей: `previous.entity !== next.entity` возвращает `err(new ValidationError({ field: 'entity', reason: 'entity_mismatch' }))`.
     - Системные поля: проверка равенства множеств ключей системных полей (`system: true`). Любое расхождение возвращает `err(new ValidationError({ field: 'fields', reason: 'system_fields_mismatch' }))`. Системные поля не сравниваются на добавление/удаление.
     - Виды изменений кастомных полей:
       * `added` — поле есть только в `next`;
       * `removed` — поле есть только в `previous`;
       * `type_changed` — поле есть в обеих схемах, но `definition.type` различается;
       * `required_added` — поле есть в обеих схемах, `definition.type` совпадает, `required` был `false` (или отсутствовал), стал `true`.
       * Неизменившиеся поля в `changes` не включаются.
     - Флаги:
       * `destructive` — `true` тогда и только тогда, когда есть хотя бы одно `removed` или `type_changed` (прямая проверка без отрицания других видов).
       * `requiresBackfill` — `true` тогда и только тогда, когда есть хотя бы одно `required_added`.
     - Детерминированный порядок: `changes` отсортирован по возрастанию `key`, при совпадении ключа — по возрастанию `kind` через операторы `<`/`>` (без `localeCompare`).
     - Безопасность и контракты: без `throw`, только `Result<EntitySchemaDiff, ValidationError>`. Ошибки содержат строго `{field, reason}` без ключей полей. Чтение свойств только через собственные свойства (`hasOwn`). Вход не мутируется, весь результат глубоко заморожен (`deepFreeze`).
     - Дисциплина ролей (PAIRED-TESTING): работа велась строго в `packages/core/src/**`. Файлы тестов (`tests/**`) не создавались, не модифицировались и не просматривались.
  4. Пройден локальный гейт:
     - `npm run lint` — **ОК** (0 errors, 0 warnings);
     - `npm run typecheck` (`tsc --build`) — **ОК** (0 errors);
     - `npm test` — **ОК** (139 test files passed, 1 skipped, 4136 passed, 0 failed);
     - `npm run build` (`turbo run build`) — **ОК** (все 15 пакетов собраны успешно).
- **Что спорно:** Спорных моментов нет. Спецификация FND-CORE-2 реализована в точном соответствии с требованиями.

