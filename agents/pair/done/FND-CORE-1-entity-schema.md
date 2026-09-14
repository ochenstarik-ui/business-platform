# FND-CORE-1 — buildEntitySchema: системные и кастомные поля в одной схеме

> Полоса `pair` (первая пара). Кодер — `packages/core/src/**`, тестер — `packages/core/tests/**`.
> Это ваш исходный пакет; `packages/contracts` на этой задаче не трогаем.

- **Новый файл:** `packages/core/src/entity-schema.ts`
- **Тесты:** `packages/core/tests/entity-schema.test.ts` (пишет тестер)

Ориентир — `docs/FOUNDATION-BUILD-PLAN.md`, пункт 4: Entity Engine как рантайм ядра.

## Зачем это нужно

Кирпичи уже есть: `validateFieldDefinition` проверяет одно поле, `coerceFieldValue` приводит
значение, `buildCustomFieldColumns` в `@krona/db` раскладывает кастомные поля по колонкам
`cf_<key>`. Чего нет — **сборки целой схемы сущности** из системных и кастомных полей.

Пока каждый вызывающий складывает их сам, и рано или поздно сложит по-своему. Два места,
где это опасно:

**Затенение системных полей.** `field-definition.ts` уже запрещает ключи `id`, `tenant_id`,
`created_at`, `updated_at`, `deleted_at`, `version` через `RESERVED_KEYS`. Но список системных
полей **конкретной сущности** шире зарезервированных, и кастомное поле с таким же ключом
затенит системное в собранной схеме. Пользователь увидит своё поле там, где система ожидает
своё, и запись уйдёт не туда.

**Порядок.** Схема идёт в форму и в выгрузку. Если порядок зависит от того, в каком порядке
модули регистрировались, одна и та же сущность на двух установках покажет поля по-разному,
и сверить выгрузки будет нельзя.

## Сигнатура (кодер публикует первым коммитом)

```ts
import { type Result, ValidationError } from '@krona/core';
import { type FieldDefinition } from './field-definition.js';

export interface EntitySchemaField {
  readonly key: string;
  readonly definition: FieldDefinition;
  /** true — поле ядра, false — добавлено модулем. */
  readonly system: boolean;
}

export interface EntitySchema {
  readonly entity: string;
  /** Системные поля в исходном порядке, затем кастомные по возрастанию ключа. */
  readonly fields: readonly EntitySchemaField[];
}

export function buildEntitySchema(
  entity: unknown,
  systemFields: unknown,
  customFields: unknown,
): Result<EntitySchema, ValidationError>;
```

Импорт внутри пакета — относительным путём (`./field-definition.js`), это свой пакет.
Тип `Result` и `ValidationError` — как обычно.

## Требования (тестер проверяет их по этому тексту)

1. `entity` — непустая строка без пробелов по краям, иначе
   `err({field:'entity', reason:'invalid_value'})`.
2. `systemFields` и `customFields` — массивы, иначе `{field:<имя>, reason:'invalid_type'}`.
   Пустой `customFields` допустим: сущность без кастомных полей — обычное дело.
   Пустой `systemFields` — **нет**: сущность без единого системного поля бессмысленна,
   `{field:'systemFields', reason:'empty'}`.
3. Каждый элемент обоих массивов прогоняется через существующий `validateFieldDefinition`.
   Непрошедший → ошибка с полем `systemFields` или `customFields` и причиной
   `invalid_definition`. Свою проверку полей не писать.
4. **Затенение запрещено.** Ключ из `customFields`, совпадающий с ключом любого системного
   поля, → `{field:'customFields', reason:'shadows_system_field'}`. Это главное требование
   задачи: молча победивший кастом здесь означает запись не в то поле.
5. Дубликаты внутри `customFields` → `{field:'customFields', reason:'duplicate_key'}`.
   Дубликаты внутри `systemFields` → `{field:'systemFields', reason:'duplicate_key'}`.
6. Порядок в `fields`: сначала системные **в том порядке, в каком переданы** — это порядок,
   заданный ядром, и менять его нельзя; затем кастомные **по возрастанию ключа**, сравнение
   через `<`/`>`. **`localeCompare` не применять**: схема уходит в форму и выгрузку, и порядок
   обязан совпадать на любой машине и в любой локали.
7. `system: true` у системных, `false` у кастомных — по происхождению, а не по имени ключа.
8. Без `throw` — только `Result`. Вход не мутируется, результат заморожен вглубь.
9. Ошибка содержит только `{field, reason}` — **без ключа поля и без значений**. Ключи полей
   задаёт администратор клиента, и им нечего делать в логах платформы.
10. Чтение свойств — только собственные (`Object.prototype.hasOwnProperty`).

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.

Тесты обязаны бить по веткам отказа: `entity` пустой и с пробелами по краям; не-массивы;
пустой `systemFields`; битое определение в каждом из массивов; кастомное поле с ключом
системного (**обязательно** — это суть задачи); дубликаты в каждом массиве; порядок
кастомных полей не зависит от порядка передачи; порядок системных сохраняется как передан;
результат заморожен; повторный вызов с тем же входом даёт идентичный результат.

## Границы

Только `packages/core/src/entity-schema.ts` плюс экспорт из `packages/core/src/index.ts`.
`field-definition.ts` и `field-coerce.ts` не менять — они приняты и переиспользуются как есть.
Ветка `pair/entity-schema`.

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/entity-schema`
- **Что сделано:**
  1. Опубликована поверхность первым коммитом (`46f025a`): типы `EntitySchemaField`, `EntitySchema`, сигнатура `buildEntitySchema` в `packages/core/src/entity-schema.ts` (с временным throw 'не реализовано'), экспорт из `packages/core/src/index.ts`. Ветка `pair/entity-schema` запушена в `origin` как сигнал тестировщику.
  2. Проведена оркестрация двумя моделями: черновик Flash (high) и доработка Gemini Pro (high) по инвариантам, безопасности prototype pollution, работе со sparse-массивами, глубокой рекурсивной заморозке `deepFreeze` и краевым случаям.
  3. Полностью реализована функция `buildEntitySchema(entity, systemFields, customFields)`:
     - Валидация `entity`: непустая строка без пробелов по краям (`{field: 'entity', reason: 'invalid_value'}`).
     - Валидация `systemFields` и `customFields`: проверка на массивы (`{field: ..., reason: 'invalid_type'}`).
     - Проверка `systemFields`: запрет пустого массива (`{field: 'systemFields', reason: 'empty'}`). Допустим пустой `customFields`.
     - Делегирование валидации каждого поля существующей функции `validateFieldDefinition`. При неуспехе возвращается `{field: ..., reason: 'invalid_definition'}` без дублирования проверок.
     - Защита от затенения системных полей: кастомное поле с ключом системного возвращает `{field: 'customFields', reason: 'shadows_system_field'}`.
     - Проверка дубликатов ключей: внутри `systemFields` (`{field: 'systemFields', reason: 'duplicate_key'}`) и внутри `customFields` (`{field: 'customFields', reason: 'duplicate_key'}`).
     - Порядок полей: системные поля сохраняются в переданном порядке, кастомные сортируются строго по возрастанию ключа через `<`/`>` (без `localeCompare`).
     - Маркировка происхождения: `system: true` для системных, `system: false` для кастомных.
     - Чистый Result-контракт: без `throw`, возвращается `Result<EntitySchema, ValidationError>`.
     - Ошибки валидации содержат только `{field, reason}` (без клиентских ключей и значений).
     - Безопасное чтение свойств: только собственные свойства (`Object.prototype.hasOwnProperty`).
     - Иммутабельность: входные массивы не мутируются, весь результат глубоко заморожен через `deepFreeze`.
     - Файлы тестов не просматривались и не редактировались.
  4. Пройден локальный гейт:
     - `npm run lint` — ОК (0 errors, 0 warnings).
     - `npm run typecheck` — ОК (0 errors).
     - `npm test` — ОК (137 test files passed, 4027 tests passed, 0 failed).
     - `npm run build` — ОК (все 15 пакетов собраны успешно).
- **Что спорно:** Спорных моментов нет. Спецификация FND-CORE-1 соблюдена полностью.

