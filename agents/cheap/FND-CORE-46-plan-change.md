# FND-CORE-46 — правила смены тарифа организации

Полоса: дешёвая. Пакет: `packages/core`. Ветка: `cheap/plan-change`.

Тариф организации в ядре уже есть — тип `TenantPlan` из `tenant-domain-change.ts`, всего два значения: `free` и `max`. От тарифа уже зависит место хранения: `STORAGE_QUOTA_BYTES_BY_PLAN` и `STORAGE_QUOTA_FILES_BY_PLAN` из `storage-quota.ts` (эту задачу делала эта же полоса, она принята и влита). Чего нет — правил самой смены тарифа: можно ли переходить, когда и при каких условиях переход запрещён. Эта задача закрывает только правила. Списание денег, счета и пропорциональный пересчёт в задачу НЕ входят и в этот файл не добавляются.

## Что сделать

Новый файл `packages/core/src/plan-change.ts` и строка экспорта в `packages/core/src/index.ts`.

### Срок выдержки между сменами

```
export const PLAN_CHANGE_COOLDOWN_MS = 24 * 60 * 60 * 1000;
```

### Вид перехода

```
export type PlanChangeKind = 'upgrade' | 'downgrade';
```

`free` → `max` это `upgrade`, `max` → `free` это `downgrade`.

### Решение

```
export type PlanChangeVerdict =
  | Readonly<{ allowed: true; kind: PlanChangeKind; effectiveAt: number }>
  | Readonly<{ allowed: false; reason: PlanChangeRefusal }>;
```

Причины отказа: `same_plan`, `cooldown_active`, `usage_exceeds_target_quota`, `files_exceed_target_quota`.

### `evaluatePlanChange`

```
export function evaluatePlanChange(input: {
  readonly currentPlan: unknown;
  readonly targetPlan: unknown;
  readonly usage: unknown;
  readonly requestedAt: unknown;
  readonly lastChangeAt: unknown;
}): Result<PlanChangeVerdict, ValidationError>
```

`usage` — это `StorageUsage` из `storage-quota.js`, переиспользуй существующий тип, свой не заводи. `lastChangeAt` — либо число, либо `null`, когда тариф ещё ни разу не меняли.

Проверки значений в строгом порядке, каждая даёт `ValidationError` с полем и причиной:

1. `currentPlan` не `free` и не `max` — `{ field: 'currentPlan', reason: 'invalid_value' }`.
2. `targetPlan` не `free` и не `max` — `{ field: 'targetPlan', reason: 'invalid_value' }`.
3. `usage` не объект, либо `usedBytes` не целое неотрицательное `bigint`, либо `fileCount` не целое неотрицательное число — `{ field: 'usage', reason: 'invalid_type' }`.
4. `requestedAt` не конечное целое число — `{ field: 'requestedAt', reason: 'invalid_type' }`.
5. `lastChangeAt` не `null` и не конечное целое число — `{ field: 'lastChangeAt', reason: 'invalid_type' }`; `lastChangeAt` больше `requestedAt` — `{ field: 'lastChangeAt', reason: 'invalid_value' }`.

Дальше — решение (оно возвращается как `ok`, отказ в смене тарифа это НЕ ошибка разбора):

1. Тарифы совпадают — отказ `same_plan`.
2. Выдержка: если `lastChangeAt` не `null` и прошло **меньше** `PLAN_CHANGE_COOLDOWN_MS`, отказ `cooldown_active`. Ровно сутки — уже можно, это граница включительно.
3. Только для понижения: если занятое место **больше** квоты целевого тарифа — отказ `usage_exceeds_target_quota`; иначе если число файлов **больше** предела целевого тарифа — отказ `files_exceed_target_quota`. Порядок причин именно такой. Ровно равное квоте значение переходу не мешает.
4. Иначе разрешено: `kind` по направлению, `effectiveAt` равен `requestedAt` для повышения и `requestedAt` для понижения тоже — тариф меняется сразу, отложенных переходов в этой задаче нет.

Повышение тарифа занятым местом никогда не ограничивается: квота только растёт.

### `describePlanChangeRefusal`

```
export function describePlanChangeRefusal(reason: unknown): Result<string, ValidationError>
```

Короткое пояснение по-русски для каждой из четырёх причин; неизвестная причина — `{ field: 'reason', reason: 'invalid_value' }`. Никаких чисел квот в текст не подставлять.

## Границы и правила

- Кодер правит только `packages/core/src/plan-change.ts` и строку экспорта в `index.ts`. Каталог `packages/core/tests/**` — зона тестировщика.
- Место сравнивать в `bigint`, не переводить в обычные числа: квота `max` это 500 ГБ, и подсчёт числами теряет точность. `Number`, `parseFloat`, `toFixed` в сравнениях запрещены.
- Переиспользовать существующее: `TenantPlan`, `StorageUsage`, `STORAGE_QUOTA_BYTES_BY_PLAN`, `STORAGE_QUOTA_FILES_BY_PLAN`. Ничего не дублировать, величины квот в этот файл не переписывать.
- Сравнение строк без `localeCompare`, возвращаемые объекты замораживать, никаких `any` и новых зависимостей.
- Перед отправкой прогонять `npx eslint .` по всему репозиторию, задачу проверять точечным прогоном своего файла тестов; полный `npm test` не запускать.
- Тесты прогонять из основного каталога репозитория `C:/Users/Ochenstarik/Agent_projects/business-platform` — в отдельной рабочей копии зависимостей нет и прогон не заведётся. Непрогнанные тесты не отправлять.

## Критерий приёмки

1. `npx tsc --noEmit -p packages/core`, `npx eslint .` и прогон своего файла тестов — чисто.
2. Каждая из этих мутаций обязана ронять прогон:
   - срок выдержки изменён;
   - в выдержке «меньше» заменено на «не больше» (сутки ровно перестают проходить);
   - при понижении сравнение места «больше квоты» заменено на «не меньше квоты»;
   - порядок причин переставлен: предел файлов проверяется раньше места;
   - ограничение по месту применяется и к повышению тарифа;
   - сравнение места переведено с `bigint` на обычные числа.
3. Отдельно закрыты: оба направления перехода; совпадающие тарифы; `lastChangeAt` равен `null`; ровно сутки с прошлой смены; занятое место ровно равно квоте целевого тарифа; число файлов ровно равно пределу; понижение при переполнении и по месту, и по числу файлов разом.
