# FND-CTR-5 — diffBlockManifests: что меняется при обновлении модуля

> Полоса `pair` (первая пара: agy-codex + agy-test). Кодер — `packages/contracts/src/**`, тестер — `packages/contracts/tests/**`.
> Импорты только через `@krona/core`, не относительными путями в чужой пакет.

- **Новый файл:** `packages/contracts/src/manifest-diff.ts`
- **Тесты:** `packages/contracts/tests/manifest-diff.test.ts` (пишет тестер)

Модуль уже установлен, приходит новая версия. Прежде чем её накатить, хост обязан показать
администратору, что именно изменится. Сейчас такого расчёта нет: обновление применяется вслепую.

## Зачем это нужно именно так

Опасность в **правах**. Если новая версия добавляет `permissions`, которых не было, — это
расширение полномочий, и оно должно попасть в отчёт отдельной строкой, а не потеряться среди
переименований. Обратное тоже важно: исчезнувшее из манифеста право могло остаться выданным
ролям, и хост должен знать, что его пора отзывать. Молчаливое обновление прав — это тихое
повышение привилегий, ровно то, что мы не имеем права допустить.

Вторая опасность — **сущности и apiPrefix**. Исчезнувшая сущность означает, что данные модуля
остаются без владельца; сменившийся `apiPrefix` рвёт уже смонтированные маршруты.

## Сигнатура (кодер публикует первым коммитом)

```ts
import { type Result, ValidationError } from '@krona/core';
import { type BlockManifest } from './BlockContract.js';

export type ManifestChangeKind = 'added' | 'removed';

export interface ManifestListDiff {
  readonly added: readonly string[];
  readonly removed: readonly string[];
}

export interface ManifestDiff {
  readonly moduleId: string;
  /** Версии как они записаны в манифестах; отсутствие — пустая строка. */
  readonly fromVersion: string;
  readonly toVersion: string;
  readonly permissions: ManifestListDiff;
  readonly entities: ManifestListDiff;
  readonly eventsEmitted: ManifestListDiff;
  readonly eventsConsumed: ManifestListDiff;
  readonly dependencies: ManifestListDiff;
  /** null, если префикс не менялся. */
  readonly apiPrefixChanged: { readonly from: string; readonly to: string } | null;
  /** true, если появились новые права — обновление требует явного подтверждения. */
  readonly requiresReconsent: boolean;
  /** true, если что-то исчезло: права к отзыву, сущности без владельца, порванные маршруты. */
  readonly hasBreakingRemovals: boolean;
}

export function diffBlockManifests(
  prev: unknown,
  next: unknown,
): Result<ManifestDiff, ValidationError>;
```

## Требования (тестер проверяет их по этому тексту)

1. Оба аргумента прогоняются через `validateBlockManifest` из `./validate-manifest.js`.
   Невалидный `prev` → `err({field:'prev', reason:'invalid_manifest'})`, невалидный `next` →
   `{field:'next', reason:'invalid_manifest'}`. Внутрь ошибки **не** попадает содержимое входа.
2. `prev.id !== next.id` → `err({field:'id', reason:'module_mismatch'})`. Считать diff между
   разными модулями бессмысленно и опасно.
3. Для каждого списка (`permissions`, `entities`, `eventsEmitted`, `eventsConsumed`,
   `dependencies`): `added` — то, что есть в `next` и нет в `prev`; `removed` — наоборот.
   Отсутствующее необязательное поле считается пустым списком, не ошибкой.
4. Повторы во входных списках не должны давать повторов в результате.
5. Порядок в `added`/`removed` — возрастающий по значению, сравнение через `<`/`>`.
   **`localeCompare` не применять**: порядок обязан быть одинаковым на любой машине и локали,
   иначе отчёт об обновлении будет различаться от хоста к хосту.
6. `apiPrefixChanged` — `null`, если префикс совпадает или отсутствует в обоих; иначе
   `{from, to}`, где отсутствующий префикс представлен пустой строкой.
7. `requiresReconsent` — `true` тогда и только тогда, когда `permissions.added` непуст.
8. `hasBreakingRemovals` — `true`, если непуст хотя бы один из: `permissions.removed`,
   `entities.removed`, либо `apiPrefixChanged !== null`. Удаление события ломающим не считается.
9. Никаких `throw` — только `Result`. Вход не мутируется, результат заморожен вглубь
   (`ManifestDiff` и все вложенные массивы).
10. Работа с объектами — только через собственные свойства (`Object.prototype.hasOwnProperty`),
    манифест приходит извне и может нести `__proto__`.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
Реализация полная, без заглушек.

Тесты обязаны покрывать ветки отказа, а не только успешный путь: невалидный `prev`, невалидный
`next`, несовпадение `id`, отсутствие необязательных полей в обоих манифестах, дубликаты во
входных списках, смена `apiPrefix` в обе стороны (появление и исчезновение), случай «ничего не
изменилось» (все списки пусты, оба флага `false`), и отдельный тест на то, что порядок
не зависит от локали.

## Границы

Только `packages/contracts/src/manifest-diff.ts` плюс экспорт из `packages/contracts/src/index.ts`.
Существующие файлы не переписывать. Ветка `pair/manifest-diff`.

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/manifest-diff`
- **Что сделано:**
  1. Опубликована поверхность: типы `ManifestChangeKind`, `ManifestListDiff`, `ManifestDiff` и сигнатура функции `diffBlockManifests(prev, next)` в `packages/contracts/src/manifest-diff.ts` с экспортом в `packages/contracts/src/index.ts`. Первым коммитом (`f2103d6`) опубликована поверхность с заглушкой («не реализовано») и запушена ветка `pair/manifest-diff` в `origin` как сигнал тестировщику.
  2. Реализована функция `diffBlockManifests` согласно требованиям FND-CTR-5:
     - Обе входные сущности валидируются через `validateBlockManifest`: невалидный `prev` возвращает `err(field: 'prev', reason: 'invalid_manifest')`, невалидный `next` возвращает `err(field: 'next', reason: 'invalid_manifest')`. Внутрь ошибки не попадает содержимое входа.
     - Проверяется совпадение идентификаторов модулей: при `prev.id !== next.id` возвращается `err(field: 'id', reason: 'module_mismatch')`.
     - Сравнение списков (`permissions`, `entities`, `eventsEmitted`, `eventsConsumed`, `dependencies`):
       - `added` — элементы, присутствующие в `next` и отсутствующие в `prev`.
       - `removed` — элементы, присутствующие в `prev` и отсутствующие в `next`.
       - Отсутствующие необязательные списки считаются пустыми массивами.
       - Дубликаты во входных данных дедуплицируются через `Set`.
       - Сортировка списков выполнена строго лексикографически по `<`/`>`, без использования `localeCompare`, обеспечивая независимость от хоста/локали.
     - `fromVersion` и `toVersion` берутся из собственных свойств манифестов как строки (при отсутствии — пустая строка `''`).
     - `apiPrefixChanged`: возвращает `null`, если префиксы совпадают или отсутствуют в обоих манифестах; иначе `{ from, to }` (где отсутствующий префикс представлен `''`), заморожен через `Object.freeze`.
     - `requiresReconsent`: `true`, если `permissions.added.length > 0`.
     - `hasBreakingRemovals`: `true`, если `permissions.removed.length > 0 || entities.removed.length > 0 || apiPrefixChanged !== null`.
     - Без исключений (throw) — только `Result`.
     - Prototype-safety: все обращения к свойствам выполняются строго через `Object.prototype.hasOwnProperty.call`, безопасно при наличии `__proto__` или объектов без прототипа (`Object.create(null)`).
     - Глубокая заморозка (`Object.freeze` применён к выходному объекту `ManifestDiff`, всем структурам `ManifestListDiff`, массивам `added`/`removed` и объекту `apiPrefixChanged`).
     - Правила проекта соблюдены: никаких `number`/`parseFloat`/`toFixed` на денежном пути, независимость от локали/пояса, файлы тестов не просматривались и не модифицировались.
  3. Проведена оркестрация: черновик Flash (high) и доработка по краевым случаям и чистоте инвариантов.
  4. Пройден полный локальный гейт:
     - `npm run lint` — ОК (0 errors, 0 warnings).
     - `npm run typecheck` — ОК (0 errors).
     - `npm test` — ОК (132 файла тестов, 3734 теста пройдено, 0 ошибок).
     - `npm run build` — ОК (все 15 пакетов собраны успешно).
- **Что спорно:** Спорных моментов нет.
