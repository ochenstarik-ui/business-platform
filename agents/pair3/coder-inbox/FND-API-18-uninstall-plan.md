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
