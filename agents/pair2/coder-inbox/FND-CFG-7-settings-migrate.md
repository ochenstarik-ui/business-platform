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
