# FND-CTR-13 — buildModuleCatalogEntry: что о модуле узнаёт control-center

> Полоса `pair` (первая пара). Кодер — `packages/contracts/src/**`, тестер — `packages/contracts/tests/**`.
> Импорты только через `@krona/core`.

- **Новый файл:** `packages/contracts/src/catalog-entry.ts`
- **Тесты:** `packages/contracts/tests/catalog-entry.test.ts` (пишет тестер)

Ориентир — `docs/FOUNDATION-BUILD-PLAN.md`, пункт 7: ядро эмитит события реестра модулей,
control-center потребляет их в проекцию. Событие о смене состояния уже есть
(`module-registry-event` в `apps/api`). Не хватает самой проекции — что control-center
показывает о модуле в каталоге.

## Зачем это нужно

Каталог видят владельцы организаций — не владелец сервиса, а клиенты. Им нужно понять,
что модуль делает и стоит ли его подключать. Им **не нужно** знать, как он устроен внутри.

Разница существенная. Название и описание — то, зачем каталог существует. Список прав,
которые модуль требует, — тоже: подключая модуль, клиент передаёт ему доступ, и он вправе
видеть объём этого доступа. А вот имена событий, которые модуль публикует и слушает, имена
сущностей и префикс API — это внутреннее устройство платформы. По ним составляется карта того,
как устроена система, и в каталоге, открытом клиентам, им места нет.

Поэтому правило то же, что в `module-snapshot` и планах установки: **наружу количества,
внутрь имена** — с одним осознанным исключением для прав.

## Сигнатура (кодер публикует первым коммитом)

```ts
import { type Result, ValidationError } from '@krona/core';

export interface ModuleCatalogEntry {
  readonly moduleId: string;
  readonly name: string;
  /** Версия как объявлена; пустая строка, если не объявлена. */
  readonly version: string;
  /** Права, которые модуль запрашивает — по возрастанию. Имена видны намеренно. */
  readonly requestedPermissions: readonly string[];
  readonly entityCount: number;
  readonly emittedEventCount: number;
  readonly consumedEventCount: number;
  readonly uiSlotCount: number;
  /** true, если у модуля есть настройки (схема или путь к ней). */
  readonly configurable: boolean;
  /** Идентификаторы модулей, без которых он не работает — по возрастанию. */
  readonly requiredModuleIds: readonly string[];
}

export function buildModuleCatalogEntry(
  manifest: unknown,
): Result<ModuleCatalogEntry, ValidationError>;
```

## Требования (тестер проверяет их по этому тексту)

1. `manifest` прогоняется через существующий `validateBlockManifest`. Непрошедший →
   `err({field:'manifest', reason:'invalid_manifest'})`. Своей проверки не писать.
2. `requestedPermissions` — имена прав из манифеста, по возрастанию через `<`/`>`, без
   повторов. **`localeCompare` не применять**: каталог обязан выглядеть одинаково у клиентов
   с разными локалями, иначе два человека увидят разный порядок и решат, что видят разное.
3. `requiredModuleIds` — только `dependencies`. `optionalDependencies` сюда **не входят**:
   они не требуются для работы, и показывать их как требования значит отпугивать клиента
   зависимостями, которых нет.
4. Счётчики: `entityCount` по `entities`, `emittedEventCount` по `eventsEmitted`,
   `consumedEventCount` по `eventsConsumed`, `uiSlotCount` по числу **различных** слотов
   в `uiExtensions` (не по числу вкладов: два компонента в одном слоте — это одна точка
   расширения). Отсутствующее поле — ноль, не ошибка.
5. `configurable` истинно, когда `settingsSchema` задан — хоть объектом, хоть строкой-путём.
6. **Ни имён сущностей, ни имён событий, ни `apiPrefix`, ни путей в результат не попадает.**
   Это проверяется отдельным тестом: в сериализованном результате не должно встречаться ни
   одно имя сущности и ни одно имя события из исходного манифеста.
7. `name` и `version` берутся как объявлены; отсутствующая версия — пустая строка, не `null`
   и не `undefined`: у поля один тип, и вызывающему не приходится проверять три состояния.
8. Ошибка содержит только `{field, reason}` без отражения манифеста.
9. Результат заморожен вглубь, вход не мутируется, `throw` нет. Чтение свойств — только
   собственные.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.

Тесты обязаны бить по веткам отказа: невалидный манифест; манифест без необязательных полей
(все счётчики нули, `configurable` ложно, списки пусты); повторы в правах схлопываются;
порядок прав и зависимостей не зависит от порядка в манифесте; `optionalDependencies`
отсутствуют в `requiredModuleIds` — отдельный тест; два вклада в один слот дают `uiSlotCount`
равный единице; `configurable` истинно и для объекта, и для строки; **в результате нет имён
сущностей и событий** — отдельный тест; результат заморожен.

## Границы

Только `packages/contracts/src/catalog-entry.ts` плюс экспорт из `index.ts`.
`validate-manifest.ts` и `BlockContract.ts` не менять. Ветка `pair/catalog-entry`.

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/catalog-entry`
- **Что сделано:**
  1. Опубликована поверхность первым коммитом (`d77b596`):
     - Создан файл `packages/contracts/src/catalog-entry.ts` с интерфейсом `ModuleCatalogEntry`, сигнатурой `buildModuleCatalogEntry(manifest: unknown): Result<ModuleCatalogEntry, ValidationError>` и временной заглушкой `throw new Error('не реализовано')`;
     - Экспортированы `ModuleCatalogEntry` и `buildModuleCatalogEntry` из `packages/contracts/src/index.ts`;
     - Ветка `pair/catalog-entry` отправлена в `origin` как сигнал тестировщику.
  2. Проведена оркестрация двумя моделями:
     - Черновик реализации на Flash (high): написана проекция каталога модулей с валидацией через `validateBlockManifest`, сортировкой, фильтрацией и счётчиками.
     - Доработка, верификация краевых случаев, инвариантов и чистоты на Gemini Pro (high): проверена валидация манифеста через существующий `validateBlockManifest` с возвратом унифицированной ошибки `err(new ValidationError({ field: 'manifest', reason: 'invalid_manifest' }))` без отражения манифеста; сортировка `requestedPermissions` по возрастанию строго через `<`/`>` без `localeCompare` с дедупликацией; сбор `requiredModuleIds` только из `dependencies` (исключая `optionalDependencies`) по возрастанию через `<`/`>` с дедупликацией; корректный подсчёт `uiSlotCount` по числу различных слотов в `uiExtensions`; подсчёт `entityCount`, `emittedEventCount`, `consumedEventCount` с безопасным дефолтом 0; установка `configurable: true` при наличии `settingsSchema` (как объекта, так и строки-пути); полное отсутствие утечки имён сущностей, событий, `apiPrefix` и путей в результат; поддержка пустой строки для отсутствующей `version`; глубокая заморозка результата через `deepFreeze`; безопасное чтение собственных свойств (`hasOwn`) без прототипных атак; защита от исключений через `try-catch` с гарантией отсутствия `throw`.
  3. Полностью реализована функция `buildModuleCatalogEntry` в `packages/contracts/src/catalog-entry.ts`, все временные заглушки устранены.
  4. Дисциплина ролей (PAIRED-TESTING): файлы тестов (`tests/**`) не создавались, не модифицировались и не просматривались.
  5. Пройден локальный гейт:
     - `npm run lint` — **ОК** (0 ошибок, 0 предупреждений);
     - `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок);
     - `npm test` — **ОК** (152 test files passed, 1 skipped, 4840 passed, 0 failed);
     - `npm run build` (`turbo run build`) — **ОК** (все 15 пакетов собраны успешно).
- **Что спорно:** Спорных моментов нет. Все требования спецификации FND-CTR-13 выполнены в точности.
