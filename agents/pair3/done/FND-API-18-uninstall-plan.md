# FND-API-18 — buildModuleUninstallPlan: что сломается, если модуль убрать

> Полоса `pair3`. Кодер — `apps/api/src/**`, тестер — `apps/api/tests/**`.
> Импорты только через `@krona/core` и `@krona/contracts`.

- **Новый файл:** `apps/api/src/module-uninstall-plan.ts`
- **Тесты:** `apps/api/tests/module-uninstall-plan.test.ts` (пишет тестер)

Зеркало принятой FND-API-16. Там считали последствия установки; здесь — снятия.

## Зачем это нужно

Установка и снятие несимметричны по цене ошибки. Неудачная установка отклоняется планом
и ничего не меняет. Неудачное снятие **уже случилось**: маршруты сняты, права отозваны,
и модули, которые на этот зависели, обнаруживают пропажу в рантайме — по одному, в момент
первого обращения.

Администратор должен увидеть это заранее: кто зависит от снимаемого модуля, какие права
исчезнут, какие события останутся без публикатора.

## Сигнатура (кодер публикует первым коммитом)

```ts
import { type Result, ValidationError } from '@krona/core';
import { type ModuleMountTable } from './module-mount.js';
import { type ModulePermissionRegistry } from './module-permissions.js';
import { type ModuleEventRoutes } from './module-events.js';

export interface UninstallImpact {
  /** 'dependent_modules' | 'permissions_revoked' | 'events_orphaned' | 'routes_removed' */
  readonly kind: string;
  readonly count: number;
}

export interface ModuleUninstallPlan {
  readonly moduleId: string;
  readonly impacts: readonly UninstallImpact[];
  /** true, если ни один установленный модуль не зависит от снимаемого. */
  readonly safe: boolean;
  /** true, если модуля нет в таблице — снимать нечего. */
  readonly notInstalled: boolean;
}

export function buildModuleUninstallPlan(
  moduleId: unknown,
  table: ModuleMountTable,
  registry: ModulePermissionRegistry,
  eventRoutes: ModuleEventRoutes,
  manifests: readonly unknown[],
): Result<ModuleUninstallPlan, ValidationError>;
```

`manifests` — манифесты **установленных** модулей: по ним определяется, кто зависит
от снимаемого. Каждый прогоняется через `validateBlockManifest` из `@krona/contracts`.

## Требования (тестер проверяет их по этому тексту)

1. `moduleId` не строка или не проходит `MODULE_ID_RE` (импортировать из
   `./module-permissions.js`, **своего объявления не заводить**) →
   `err({field:'moduleId', reason:'invalid_id'})`.
2. `table`, `registry`, `eventRoutes` не той формы → `{field:<имя>, reason:'invalid_type'}`.
   `manifests` не массив → `{field:'manifests', reason:'invalid_type'}`; невалидный элемент →
   `{field:'manifests', reason:'invalid_manifest'}`.
3. Модуля нет в `table` → `notInstalled: true`, `impacts` пуст, `safe: true`.
   Это не ошибка: снимать то, чего нет, — безвредная операция, и падать на ней незачем.
4. Виды последствий:
   - **`dependent_modules`** — сколько установленных модулей держат снимаемый в своих
     `dependencies`. Считать только жёсткие зависимости: `optionalDependencies` на то и
     необязательные, что их пропажу модуль переживает.
   - **`permissions_revoked`** — сколько прав снимаемого зарегистрировано в реестре.
   - **`events_orphaned`** — сколько событий, которые он публикует, после снятия останутся
     без публикатора, **и при этом их кто-то потребляет**. Событие, которое никто не слушает,
     последствием не является.
   - **`routes_removed`** — сколько маршрутов снимается вместе с ним.
   Вид с нулевым количеством в `impacts` **не попадает**.
5. `safe` истинно тогда и только тогда, когда `dependent_modules` отсутствует или нулевой.
   Отзыв прав и потеря маршрутов — ожидаемые последствия снятия, а не препятствие.
   Зависимые модули — препятствие: они перестанут работать.
   Не выводить `safe` через отрицание остальных видов.
6. `impacts` содержит **вид и количество, без имён**: ни идентификаторов зависимых модулей,
   ни имён прав, ни событий, ни префиксов. Правило то же, что в `module-snapshot` и
   `module-install-plan`: по плану нельзя составлять карту установленного.
7. `impacts` отсортированы по `kind` по возрастанию через `<`/`>`. `localeCompare` не применять.
8. Функция чистая: ничего не снимает и не меняет, только считает. Ни времени, ни локали.
9. Ошибка содержит только `{field, reason}`. Результат заморожен вглубь, вход не мутируется,
   `throw` нет.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.

Тесты обязаны бить по веткам отказа: невалидный `moduleId`; не та форма каждого из трёх
аргументов-структур; `manifests` не массив и с битым элементом; модуль не установлен
(`notInstalled`, пустые последствия, `safe`); каждый из четырёх видов по отдельности;
нулевой вид отсутствует в `impacts`; **необязательная зависимость не делает модуль
зависимым** — отдельный тест; событие без потребителей не считается осиротевшим —
отдельный тест; `safe` ложно только при наличии зависимых; в `impacts` нет имён;
порядок не зависит от порядка входных данных; результат заморожен.

## Границы

Только `apps/api/src/module-uninstall-plan.ts` плюс экспорт, если он собирается в `index.ts`.
`module-install-plan.ts`, `module-permissions.ts`, `module-events.ts`, `module-mount.ts`
**не менять** — они приняты. Ветка `pair3/uninstall-plan`.

## Отчёт кодера (2026-09-14)
- **Ветка:** `pair3/uninstall-plan`
- **Что сделано:**
  1. Опубликована контрактная поверхность первым коммитом (`74255d4`) как сигнал тестировщику:
     - Интерфейсы `UninstallImpact`, `ModuleUninstallPlan`.
     - Сигнатура функции `buildModuleUninstallPlan(moduleId, table, registry, eventRoutes, manifests): Result<ModuleUninstallPlan, ValidationError>`.
     - Запушена ветка `pair3/uninstall-plan` в origin.
  2. Полностью реализована функция `buildModuleUninstallPlan` в `apps/api/src/module-uninstall-plan.ts` (коммит `7570864`):
     - **Требование 1:** Валидация `moduleId` (строка, соответствие регулярному выражению `MODULE_ID_RE`, импортированному из `./module-permissions.js` без создания локальной копии). При несовпадении возвращается `{ field: 'moduleId', reason: 'invalid_id' }`.
     - **Требование 2:** Валидация формы параметров-структур `table`, `registry`, `eventRoutes` с возвратом `{ field: <имя>, reason: 'invalid_type' }`. Валидация `manifests`: не-массив возвращает `{ field: 'manifests', reason: 'invalid_type' }`, невалидный элемент через `validateBlockManifest` из `@krona/contracts` возвращает `{ field: 'manifests', reason: 'invalid_manifest' }`.
     - **Требование 3:** Проверка наличия модуля в `table`. Если модуль отсутствует в таблице монтирования — возвращается `ok({ moduleId, impacts: [], safe: true, notInstalled: true })`.
     - **Требование 4:** Подсчёт всех четырёх видов последствий:
       - `dependent_modules`: количество установленных модулей из `manifests`, имеющих `moduleId` в `dependencies` (только строгие зависимости, `optionalDependencies` не учитываются);
       - `permissions_revoked`: количество прав снимаемого модуля, зарегистрированных в `registry.permissions`;
       - `events_orphaned`: количество событий, публикуемых снимаемым модулем, у которых после снятия остаются потребители (`consumedBy.some(c => c !== moduleId)`); события без потребителей не включаются;
       - `routes_removed`: количество маршрутов, снимаемых вместе с модулем (по записям в `table` и маршрутам манифеста).
       - Виды с нулевым количеством в `impacts` не попадают.
     - **Требование 5:** `safe` вычисляется строго как `dependentModulesCount === 0`.
     - **Требование 6:** Объекты `impacts` содержат строго `kind` и `count` без имен сущностей, идентификаторов модулей, прав, событий или префиксов.
     - **Требование 7:** Сортировка `impacts` строго по возрастанию `kind` через операторы `<`/`>` без использования `localeCompare`.
     - **Требование 8:** Функция чистая и детерминированная: без времени, локалей хоста, случайных величин или мутаций входных параметров.
     - **Требование 9:** Ошибки содержат только `{ field, reason }`, результат глубоко заморожен через `Object.freeze`, исключения не выбрасываются (`throw` нет), возврат строго через `Result`.
  3. Дисциплина ролей (PAIRED-TESTING):
     - Работа велась исключительно в `apps/api/src/module-uninstall-plan.ts`.
     - Файлы тестов (`tests/**`) не создавались, не модифицировались и не просматривались.
     - Файлы `module-install-plan.ts`, `module-permissions.ts`, `module-events.ts`, `module-mount.ts` не изменялись.
  4. Оркестрация двумя моделями:
     - Черновик реализации выполнен Flash (high).
     - Доработка краевых случаев, типизация `noUncheckedIndexedAccess`, инварианты `safe` и глубокая заморозка выполнены Gemini Pro (high).
  5. Локальный гейт:
     - `npm run lint` — зелёный (0 ошибок, 0 предупреждений).
     - `npm run typecheck` (`tsc --build`) — зелёный (0 ошибок).
     - `npm test` (`vitest run`) — зелёный (149 файлов тестов passed, 1 skipped; 4641 тест passed, 0 failed).
     - `npm run build` (`turbo run build`) — зелёный (все 15 пакетов собраны).
- **Что спорно:**
  - Спорных моментов нет. Реализация полностью зеркальна контракту `module-install-plan` и строго следует требованиям FND-API-18.

## Отчёт тестировщика (2026-09-14)
- **Ветка:** `pair3/uninstall-plan`
- **Что сделано:**
  1. Разработан и подключен исчерпывающий тестовый набор в `apps/api/tests/module-uninstall-plan.test.ts` (121 тест) строго по спецификации FND-API-18:
     - Контракт поверхности: экспорт функции `buildModuleUninstallPlan`, возврат `Result<ModuleUninstallPlan, ValidationError>`, отсутствие `throw` на любых типах входа (null, undefined, числа, строки, булевы значения, символы, bigint, функции, массивы, циклические ссылки), отсутствие утечки сырых чувствительных данных в ошибках, валидация деталей ошибки строго `{ field, reason }`.
     - Шаг 0: подтверждение единого объявления `MODULE_ID_RE` в `module-permissions.ts` и импорта в `module-uninstall-plan.ts` без локального дублирования регулярного выражения.
     - Требование 1: валидация `moduleId` (отклонение не-строк и невалидных форматов, проверка формата reverse-DNS `ru.krona.<slug>`).
     - Требование 2: валидация формы параметров-структур `table`, `registry`, `eventRoutes` с возвратом `{ field: <имя>, reason: 'invalid_type' }`. Валидация `manifests`: не-массив возвращает `{ field: 'manifests', reason: 'invalid_type' }`, невалидный элемент (через `validateBlockManifest`) возвращает `{ field: 'manifests', reason: 'invalid_manifest' }`.
     - Требование 3: модуль не установлен в `table` -> `ok({ moduleId, notInstalled: true, impacts: [], safe: true })`.
     - Требование 4: изолированный и совместный подсчет каждого из 4 видов последствий (`dependent_modules`, `permissions_revoked`, `events_orphaned`, `routes_removed`). Виды с нулевым количеством строго исключаются из `impacts`.
     - Тест по гейту: необязательные зависимости (`optionalDependencies`) не делают модуль зависимым и сохраняют `safe: true`.
     - Тест по гейту: опубликованные события без активных потребителей (`consumedBy: []`) не считаются осиротевшими (`events_orphaned`).
     - Требование 5: флаг `safe` истинен тогда и только тогда, когда `dependent_modules` отсутствует или равен нулю (отзыв прав, потеря маршрутов и осиротевшие события не делают `safe` ложным).
     - Требование 6: информационная безопасность `impacts` — объекты содержат исключительно `kind` и `count`, без имён модулей, прав, событий и префиксов.
     - Требование 7: строгая детерминированная сортировка `impacts` по возрастанию `kind` (`<`/`>`) независимо от порядка входных коллекций.
     - Требование 8: функция чистая, не мутирует входные объекты, не зависит от времени или системной локали/часового пояса хоста.
     - Требование 9: глубокая заморозка результата (`Object.isFrozen` для плана, массива `impacts` и каждого объекта последствий).
  2. Прогон полного гейта на ветке:
     - `npm run lint` — **ОК** (0 ошибок, 0 предупреждений).
     - `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок).
     - `npm test` (`vitest run`) — **ОК** (150 файлов тестов passed, 1 skipped; 4762 теста passed, 1 skipped, **0 failed**; сьют `apps/api/tests/module-uninstall-plan.test.ts` 121/121 passed, `tests/boundaries.test.ts` 4/4 passed).
     - `npm run build` (`turbo run build`) — **ОК** (все 15 пакетов собраны успешно).
- **Дисциплина ролей (PAIRED-TESTING):**
  - Тестировщик создал исключительно файл `apps/api/tests/module-uninstall-plan.test.ts` в `tests/**`.
  - Файлы реализации `src/**` не модифицировались и не просматривались.
- **Статус:** Всё зелёное (0 фейлов, полный гейт пройден). Перенесено в `agents/pair3/done/`.

