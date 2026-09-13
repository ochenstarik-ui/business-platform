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
