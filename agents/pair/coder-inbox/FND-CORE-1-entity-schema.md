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
