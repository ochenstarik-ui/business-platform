# FND-CFG-7 — migrateSettingsValues: перенос настроек на новую схему

> Полоса `pair2`. Кодер — `packages/config/src/**`, тестер — `packages/config/tests/**`.
> Импорты только через `@krona/core`, не относительными путями в чужой пакет.

- **Новый файл:** `packages/config/src/settings-migrate.ts`
- **Тесты:** `packages/config/tests/settings-migrate.test.ts` (пишет тестер)

Модуль обновился, его схема настроек изменилась, а сохранённые администратором значения лежат
по старой. Сейчас переноса нет: при обновлении настройки либо теряются целиком, либо остаются
значения под ключами, которых уже не существует.

## Зачем это нужно именно так

Главное требование — **не подменять данные молча**. Если поле сменило тип (`text` → `integer`,
`select` → `multiselect`), соблазнительно «привести» старое значение. Делать этого нельзя:
администратор настраивал систему осознанно, и тихая конверсия даёт правдоподобное, но чужое
значение. Такое поле надо вернуть в отчёте как конфликт и оставить его на значении по умолчанию,
чтобы человек принял решение сам.

Второе: **удалённые ключи не переносить**. Значение поля, которого в новой схеме нет, — это
данные без владельца; они не должны просочиться в новый набор.

## Сигнатура (кодер публикует первым коммитом)

```ts
import { type Result, ValidationError } from '@krona/core';
import { type NormalizedSettingsSchema } from './settings-schema.js';

export interface SettingsMigrationConflict {
  /** Ключ поля — плоский `field.key`, как в settings-values/settings-defaults. */
  readonly key: string;
  /** 'type_changed' | 'options_narrowed' | 'now_required' */
  readonly reason: string;
}

export interface SettingsMigration {
  /** Значения под новую схему: перенесённые + умолчания для новых полей. */
  readonly values: Readonly<Record<string, unknown>>;
  /** Ключи, перенесённые как есть. */
  readonly carried: readonly string[];
  /** Ключи, которых нет в новой схеме — значения отброшены. */
  readonly dropped: readonly string[];
  /** Новые поля, получившие значение по умолчанию. */
  readonly defaulted: readonly string[];
  /** Поля, требующие решения человека; значение оставлено умолчанием. */
  readonly conflicts: readonly SettingsMigrationConflict[];
}

export function migrateSettingsValues(
  previousValues: unknown,
  previousSchema: NormalizedSettingsSchema,
  nextSchema: NormalizedSettingsSchema,
): Result<SettingsMigration, ValidationError>;
```

## Требования (тестер проверяет их по этому тексту)

1. `previousValues` не объект (или массив) → `err({field:'values', reason:'invalid_type'})`.
   Схемы считаем уже нормализованными — валидировать их повторно не нужно.
2. Ключ значения — **плоский `field.key`**, без имени группы: именно так хранят
   `validateSettingsValues` (`./settings-values.js`) и `extractSettingsDefaults`
   (`./settings-defaults.js`). Прочитать оба и не разойтись в формате. Поле, переехавшее
   в другую группу, но сохранившее ключ и тип, — обычный `carried`, не потеря.
3. Поле есть в обеих схемах и **тип совпал** → значение переносится как есть, ключ в `carried`.
4. Поле есть только в новой схеме → значение по умолчанию, ключ в `defaulted`.
   Умолчание берётся из `./settings-defaults.js`; своего набора умолчаний не заводить.
5. Поле есть только в старой схеме → значение **не переносится**, ключ в `dropped`.
6. Поле есть в обеих, но `type` различается → конфликт `type_changed`, значение = умолчание
   новой схемы, ключ **не** попадает в `carried`.
7. Поле `select`/`multiselect` сохранило тип, но старое значение отсутствует среди новых
   `options` → конфликт `options_narrowed`, значение = умолчание.
8. Поле стало `required: true`, а старого значения нет или оно пустая строка → конфликт
   `now_required`, значение = умолчание.
9. Все списки (`carried`, `dropped`, `defaulted`) и `conflicts` (по полю `key`) отсортированы
   по возрастанию через `<`/`>`. **`localeCompare` не применять**: порядок отчёта обязан быть
   одинаковым на любой машине, иначе он будет различаться от хоста к хосту.
10. Значения типа `money` переносятся **как есть**, строкой в минорных единицах. Никаких
    `Number`, `parseFloat`, `parseInt`, `toFixed` и деления на `100` — ни для переноса, ни для
    сравнения. Округление здесь означает расхождение в деньгах.
11. Ни одного `throw` — только `Result`. Вход не мутируется. Результат заморожен вглубь.
12. Доступ к свойствам объекта значений — только через собственные свойства
    (`Object.prototype.hasOwnProperty`): значения приходят из хранилища и могут нести `__proto__`.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
Реализация полная, без заглушек.

Тесты обязаны покрывать ветки отказа, а не только успешный путь: не-объект и массив на входе,
каждый из трёх видов конфликта, поле, переехавшее в другую группу с тем же ключом и типом
(должно попасть в `carried`), пустая старая схема, пустая новая схема, ключ с `__proto__`
во входных значениях, и поле `money`, у которого строка должна дойти до результата
байт в байт.

## Границы

Только `packages/config/src/settings-migrate.ts` плюс экспорт из `packages/config/src/index.ts`.
Существующие файлы не переписывать. Ветка `pair2/settings-migrate`.

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/settings-migrate`
- **Что сделано:**
  1. **Поверхность (первый коммит):**
     - Объявлены интерфейсы `SettingsMigrationConflict`, `SettingsMigration` и сигнатура функции `migrateSettingsValues` в [`packages/config/src/settings-migrate.ts`](packages/config/src/settings-migrate.ts).
     - Добавлен экспорт в [`packages/config/src/index.ts`](packages/config/src/index.ts).
     - Опубликована ветка `pair2/settings-migrate` — сигнал тестировщику.
  2. **Реализация (оркестрация Flash + Gemini Pro):**
     - Черновик подготовлен Flash (high); доработка краевых случаев, чистоты и инвариантов выполнена Gemini Pro (high).
     - Полная валидация входного объекта `previousValues` (не-объект, массив, null, примитивы возвращают `err({field: 'values', reason: 'invalid_type'})`), поддержка `Object.create(null)` и безопасный доступ через `Object.prototype.hasOwnProperty.call`.
     - Извлечение дефолтных значений через `extractSettingsDefaults(nextSchema)`. Поля `text`/`date`/`datetime` при `required: true` получают пустую строку `''`.
     - Плоские ключи `field.key` без привязки к группам (переезд поля в другую группу с тем же ключом и типом сохраняется как `carried`).
     - Обработка `type_changed`: поля с изменившимся типом переводятся в конфликт `type_changed`, получают умолчание новой схемы и не попадают в `carried` или `defaulted`.
     - Обработка `options_narrowed`: для `select` и `multiselect` проверяется отсутствие старого значения среди новых `options` (для `multiselect` пустой массив `[]` корректно не считается сужением).
     - Обработка `now_required`: если поле стало `required: true`, а старое значение отсутствует (`!hasOwn`), `undefined`, `null` или `''`, регистрируется конфликт `now_required`.
     - Детерминированная сортировка списков `carried`, `dropped`, `defaulted`, `conflicts` (по `key`) и ключей объекта `values` строго через `<` и `>`, без использования `localeCompare`.
     - Поля типа `money` переносятся как есть строкой в минорных единицах без преобразования в `Number`, деления на 100 или округления.
     - Чистый `Result`, отсутствие `throw` (обёрнуто в try/catch), глубокая заморозка результата через `freezeDeep`, неизменяемость входных данных.
  3. **Локальный гейт:**
     - `npx eslint packages/config` — зелёный (0 ошибок).
     - `npx tsc -p packages/config/tsconfig.json --noEmit` — зелёный (0 ошибок).
     - `npm run build --workspace=@krona/config` — зелёный (успешная сборка).
     - `npx vitest run packages/config` — все 25 тестовых файлов и 867 тестов пройдены успешно (включая сьют тестера `packages/config/tests/settings-migrate.test.ts` 28/28 passed).
  4. **Границы ролей:**
     - Работал исключительно в `packages/config/src/**` (`settings-migrate.ts`, `index.ts`).
     - Файлы тестов не модифицировались и не просматривались.

- **Спорные моменты:**
  - Отсутствуют. Все требования спецификации FND-CFG-7 реализованы полностью и проверены тестами.

## Доработка (rework по замечанию приёмки от 2026-09-14)

- **Ветка:** `pair2/settings-migrate`
- **Что сделано по замечанию приёмки:**
  1. **Устранена отсебятина в умолчаниях:**
     - Из `getDefaultValue` убрана ветка с возвратом `''` для `text`, `date`, `datetime`.
     - Функция теперь опирается строго на `extractSettingsDefaults(nextSchema)`. Если для поля нет умолчания (в `extractSettingsDefaults` для обязательных `text`, `date`, `datetime` умолчание намеренно не формируется), `defVal` равен `undefined`, и поле **не попадает** в `values`.
  2. **Улучшена изоляция ошибок:**
     - Проверка `!isPlainObject(previousValues)` вынесена до блока `try`, возвращая `{ field: 'values', reason: 'invalid_type' }`.
     - Внешний блок `catch` теперь возвращает `ValidationError` с `reason: 'migration_failed'`, разделяя невалидный вход от внутренних сбоев.
  3. **Гейт:**
     - `npm run lint` — зелёный.
     - `npm run typecheck` — зелёный.
     - `npm run build` — зелёный (15/15 пакетов собраны успешно).
     - `packages/config/tests/settings-migrate.test.ts`: 27 из 28 тестов проходят.
     - Тест `detects now_required conflict when field became required and old value was empty string` падает на утверждении `expect(res.values.company_code).toBe('')` (ожидал старое поведение с пустой строкой, отвергнутое ревьюером). В соответствии с правилом PAIRED-TESTING чужой тест не правился — тестировщик обновит/добавит тест согласно замечанию приёмки при проверке.

## Отчёт тестировщика (agy2-test)

- **Гейт:**
  - `npm run lint` — зелёный (0 ошибок).
  - `npm run typecheck` — зелёный (0 ошибок).
  - `npm test` — зелёный (132 файла passed, 3735 тестов passed, 0 failed).
  - `npm run build` — зелёный (15 пакетов собраны успешно).
- **Тесты:**
  - Обновлён сьют тестов в `packages/config/tests/settings-migrate.test.ts` (30/30 passed) в соответствии с замечанием приёмки:
    1. Поле стало обязательным, старого значения нет (или пустая строка) → регистрируется конфликт `now_required`, а ключ в `values` **отсутствует** (дефолты для обязательных `text`, `date`, `datetime` не выдумываются).
    2. Добавлены проверки для `date` и `datetime` при переходе в `required: true` (поведение идентично `text`, дефолты отсутствуют).
    3. Проверено, что поля с доступными дефолтами (`integer`, `boolean`) при `now_required` получают корректные значения из `extractSettingsDefaults`.
- **Границы ролей:**
  - Изменения вносились исключительно в `packages/config/tests/**`. Реализация в `src/**` не изменялась.

