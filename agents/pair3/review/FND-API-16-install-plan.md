# FND-API-16 — buildModuleInstallPlan: что произойдёт, если поставить этот модуль

> Полоса `pair3`. Кодер — `apps/api/src/**`, тестер — `apps/api/tests/**`.
> Импорты только через `@krona/core`.

- **Новый файл:** `apps/api/src/module-install-plan.ts`
- **Правится попутно:** `apps/api/src/module-permissions.ts` — **только** добавление `export`
  к существующему `MODULE_ID_RE` (см. шаг 0)
- **Тесты:** `apps/api/tests/module-install-plan.test.ts` (пишет тестер)

## Шаг 0 — устранить дублирование, которое создал я

В `module-registry-event.ts` (принят) объявлено собственное `MODULE_ID_RE`, побайтово совпадающее
с тем, что в `module-permissions.ts:18`. Это моя вина: задание FND-API-15 требовало переиспользовать
выражение и **одновременно** запрещало менять файл, где оно лежит без `export`. Выполнить оба
условия было невозможно.

Сделайте так:
1. В `module-permissions.ts` заменить `const MODULE_ID_RE` на `export const MODULE_ID_RE`.
   Больше в этом файле **ничего** не трогать — он принят, его поведение меняться не должно.
2. В `module-registry-event.ts` удалить локальную копию и импортировать из
   `./module-permissions.js`.
3. В новом файле этой задачи тоже импортировать, а не объявлять.

Одно выражение на три файла. Две копии сегодня идентичны, но расходятся они всегда одинаково:
кто-то правит одну и не знает про вторую.

## Зачем нужна сама задача

`createModuleHost` умеет собрать хост из набора манифестов и отвергнуть набор целиком, если
что-то не сходится. Чего нет — ответа на вопрос «что будет, если добавить **вот этот** модуль
к тому, что уже работает».

Без такого ответа установка превращается в попытку: поставили, хост пересобрался, что-то
сломалось — откатывай. Администратор должен видеть последствия **до** установки: какие
маршруты появятся, какие права зарегистрируются, с чем именно конфликт.

## Сигнатура (кодер публикует первым коммитом)

```ts
import { type Result, ValidationError } from '@krona/core';
import { type ModuleMountTable } from './module-mount.js';
import { type ModulePermissionRegistry } from './module-permissions.js';

export interface InstallConflict {
  /** 'duplicate_module_id' | 'duplicate_short_name' | 'api_prefix_conflict' | 'permission_taken' */
  readonly kind: string;
  /** Сколько сущностей затронуто — без имён. */
  readonly count: number;
}

export interface ModuleInstallPlan {
  readonly moduleId: string;
  /** Префикс, под которым смонтируются маршруты; '' если модуль его не объявляет. */
  readonly apiPrefix: string;
  readonly permissionCount: number;
  readonly emittedEventCount: number;
  readonly conflicts: readonly InstallConflict[];
  /** true, если конфликтов нет и установка возможна. */
  readonly installable: boolean;
}

export function buildModuleInstallPlan(
  manifest: unknown,
  table: ModuleMountTable,
  registry: ModulePermissionRegistry,
): Result<ModuleInstallPlan, ValidationError>;
```

## Требования (тестер проверяет их по этому тексту)

1. `manifest` прогоняется через `validateBlockManifest` из `@krona/contracts`. Непрошедший →
   `err({field:'manifest', reason:'invalid_manifest'})`. Импорт чужого пакета **только через
   публичный вход** `@krona/contracts`, не относительным путём в его `src`.
2. `table` и `registry` не той формы → `{field:'table'|'registry', reason:'invalid_type'}`.
3. Виды конфликтов:
   - `moduleId` уже есть в `table` → `duplicate_module_id`;
   - короткое имя (последний сегмент `moduleId`) совпадает с коротким именем уже
     установленного модуля → `duplicate_short_name` (то же правило, что в реестре прав);
   - `apiPrefix` совпадает с уже смонтированным или является его префиксом либо продолжением
     (`/api/v1/staff` и `/api/v1/staff/reports` конфликтуют) → `api_prefix_conflict`;
   - право модуля уже зарегистрировано за другим модулем → `permission_taken`.
4. **Конфликты собираются все**, а не первый попавшийся: администратор должен увидеть полную
   картину за один раз, а не чинить по одному и переустанавливать.
5. `installable` истинно тогда и только тогда, когда `conflicts` пуст. Не выводить через
   отрицание отдельных видов.
6. `InstallConflict` содержит **вид и количество, но не имена**. Ни идентификатора чужого
   модуля, ни имени права, ни префикса. План читает администратор устанавливаемого модуля,
   и он не должен по нему составлять карту того, что уже стоит в системе, — это то же правило,
   по которому построен `module-snapshot`.
7. `conflicts` отсортированы по `kind` по возрастанию через `<`/`>`. `localeCompare` не применять.
8. Функция чистая: ни времени, ни локали, ни обращений к состоянию. Ничего не устанавливает
   и ничего не меняет — только считает.
9. Ошибка содержит только `{field, reason}` без отражения входа. Результат заморожен вглубь,
   вход не мутируется, `throw` нет.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.

Тесты обязаны бить по веткам отказа: невалидный манифест; не та форма `table` и `registry`;
каждый из четырёх видов конфликта по отдельности; **несколько конфликтов сразу** — все в
результате; конфликт префиксов в обе стороны (новый длиннее существующего и наоборот);
`installable` ложно при любом конфликте и истинно на чистой установке; в `conflicts` нет имён;
порядок не зависит от порядка входных данных; результат заморожен.

Отдельный тест шага 0: `MODULE_ID_RE` импортируется, а не объявляется заново —
после правок в репозитории остаётся ровно одно его объявление.

## Границы

`apps/api/src/module-install-plan.ts`, одна строка в `module-permissions.ts` (добавить `export`),
удаление копии выражения в `module-registry-event.ts`, тесты. Ничего больше.
Ветка `pair3/install-plan`.

## Отчёт кодера (2026-09-14)
- **Ветка:** `pair3/install-plan`
- **Что сделано:**
  1. Шаг 0 — устранено дублирование `MODULE_ID_RE`:
     - В `apps/api/src/module-permissions.ts` добавлено ключевое слово `export` к `MODULE_ID_RE` (остальной код файла не менялся).
     - В `apps/api/src/module-registry-event.ts` удалена локальная копия выражения, `MODULE_ID_RE` импортирован из `./module-permissions.js`.
     - В новом файле `apps/api/src/module-install-plan.ts` выражение `MODULE_ID_RE` импортировано из `./module-permissions.js` без повторного объявления.
  2. Первым коммитом (`8ba4031`) опубликована контрактная поверхность: интерфейсы `InstallConflict`, `ModuleInstallPlan` и функция `buildModuleInstallPlan` (с throw-заглушкой). Ветка `pair3/install-plan` запушена в origin как сигнал тестировщику.
  3. Полностью реализована функция `buildModuleInstallPlan` в `apps/api/src/module-install-plan.ts` (коммит `d9bc1e4`):
     - Требование 1: Валидация `manifest` через публичный вход `validateBlockManifest` из `@krona/contracts`. При непрохождении возвращается `{ field: 'manifest', reason: 'invalid_manifest' }`.
     - Требование 2: Валидация формы `table` и `registry` с возвратом `{ field: 'table' | 'registry', reason: 'invalid_type' }`.
     - Требование 3: Полный сбор всех 4 видов конфликтов:
       - `duplicate_module_id`: совпадение `id` с уже зарегистрированным модулем в `table`;
       - `duplicate_short_name`: совпадение короткого имени (последнего сегмента reverse-DNS) при различающихся `moduleId` с модулями в `table`;
       - `api_prefix_conflict`: пересечение префиксов маршрутов в обе стороны (совпадение, один префикс является продолжением другого по границе сегментов пути) с модулями в `table`;
       - `permission_taken`: права модуля, уже занятые другим модулем (`perm.moduleId !== manifest.id`) в `registry`.
     - Требование 4: Собираются все конфликты, а не только первый встретившийся.
     - Требование 5: `installable` вычисляется строго как `conflicts.length === 0`.
     - Требование 6: `InstallConflict` содержит строго `kind` и `count` без имен сущностей (инвариант сокрытия топологии).
     - Требование 7: Сортировка `conflicts` по возрастанию `kind` через операторы `<`/`>` без использования `localeCompare`.
     - Требование 8: Функция чистая, детерминированная, без обращения к системному времени хоста, локали или внешнему состоянию.
     - Требование 9: Ошибки содержат строго `{ field, reason }`, результат глубоко заморожен через `Object.freeze`, вход не мутируется, исключений не выбрасывается (`throw` нет), возврат через `Result` (`ok`/`err`).
  4. Дисциплина ролей (PAIRED-TESTING):
     - Работа велась строго в `src/**` пакета `apps/api`. Файлы тестов (`tests/**`) не создавались, не модифицировались и не просматривались.
     - Затрагивались только разрешенные файлы границ (`apps/api/src/module-install-plan.ts`, `apps/api/src/module-permissions.ts`, `apps/api/src/module-registry-event.ts`).
  5. Оркестрация двумя моделями:
     - Черновик реализации выполнен Flash (high).
     - Доработка, проверка инвариантов, краевых случаев (типизация, сегментные префиксы, `stage`-обработка в catch) выполнены Gemini Pro (high).
  6. Локальный гейт:
     - `npm run lint` — зелёный (0 ошибок, 0 предупреждений).
     - `npm run typecheck` (`tsc --build`) — зелёный (0 ошибок).
     - `npm test` (`vitest run`) — зелёный (144 файла тестов, 4354 теста passed, 0 failed).
     - `npm run build` (`turbo run build`) — зелёный (все 15 пакетов собраны успешно).
- **Что спорно:**
  - Нормализация `apiPrefix`: если модуль объявляет `apiPrefix` без ведущего слэша или с замыкающим слэшем (например, `/api/v1/staff/`), префикс приводится к стандартному виду (`/api/v1/staff`), под которым он монтируется в хосте. При отсутствии `apiPrefix` в манифесте в плане выставляется `''`.

