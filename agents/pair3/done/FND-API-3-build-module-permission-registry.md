# FND-API-3 — buildModulePermissionRegistry: регистрация прав модулей с изоляцией пространств имён

> Полоса `pair3` (пакет `apps/api`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 п.3 (Permission registry) + `docs/10-PERMISSIONS`.
> НЕ дублировать `hasPermission` (`@krona/core`) и `requirePermission` (`apps/api/src/authorization.ts`) —
> те проверяют права АКТОРА. Эта задача про другое: собрать реестр того, какие права вообще существуют
> и какому модулю они принадлежат. Чистая функция, `server.ts` и `authorization.ts` НЕ трогать.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/module-permissions.ts`
- **Тесты:** `apps/api/tests/module-permissions.test.ts`

## Зачем (инвариант безопасности)
Модуль объявляет свои права в манифесте (`permissions[]`, `docs/109` §3). Host обязан проверить, что модуль
заявляет права **только в собственном пространстве имён**: модуль `ru.krona.staff` может объявить
`staff.employee.read`, но НЕ `core.admin.all` и НЕ `billing.invoice.write`. Иначе сторонний модуль присвоит
себе права ядра или чужого модуля. Этот инвариант — главное, что здесь проверяется.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface ModulePermissionDeclaration {
  readonly moduleId: string;              // 'ru.krona.staff'
  readonly permissions: readonly string[]; // ['staff.employee.read', ...]
}

export interface RegisteredPermission {
  readonly permission: string;
  readonly moduleId: string;
}

export interface ModulePermissionRegistry {
  readonly permissions: readonly RegisteredPermission[]; // отсортированы по permission ↑
}

export function buildModulePermissionRegistry(
  input: unknown,
): Result<ModulePermissionRegistry, ValidationError>;
```

## Требования (тестер проверяет их)
1. `input` не массив → `err(field:'modules', reason:'invalid_type')`. Пустой массив → `ok({ permissions: [] })`.
2. Элемент не объект, либо `moduleId` не строка в reverse-DNS `ru.krona.<segment>` (строчные, ≥3 сегмента) →
   `err(field:'moduleId', reason:'invalid_id')`. `permissions` не массив → `err(field:'permissions', reason:'invalid_type')`.
   Пустой `permissions` у модуля — допустимо (модуль без прав).
3. Формат права: строчные сегменты через точку, `^[a-z0-9]+(?:\.[a-z0-9_]+)+$`, **≥2 сегмента**.
   Не строка / не матч → `err(field:'permissions', reason:'invalid_permission')`.
4. **ИНВАРИАНТ ПРОСТРАНСТВА ИМЁН:** первый сегмент права обязан совпадать с короткой частью `moduleId`
   (последний сегмент reverse-DNS: `ru.krona.staff` → `staff`; `ru.krona.help.desk` → `desk`).
   Иначе → `err(field:'permissions', reason:'permission_out_of_namespace')`.
5. Повтор одного и того же права (в пределах модуля ИЛИ между разными модулями) → `err(reason:'duplicate_permission')`.
6. Дубликат `moduleId` среди элементов → `err(field:'moduleId', reason:'duplicate_module_id')`.
7. Результат отсортирован по `permission` по возрастанию через `<`/`>` (НЕ `localeCompare` — не зависеть от
   локали хоста), детерминированно — тест на воспроизводимость. Результат заморожен (`Object.freeze`), вход не мутируется.
8. Prototype-safe (`Object.prototype.hasOwnProperty.call`, не читать из прототипа). Лишние поля элементов отбрасываются.
9. Возвращать **первую** ошибку. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`,
   **без отражения сырого ввода** (не вставлять имя права/модуля в reason).

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.
Тесты мутационно-чувствительные; обязательно отдельные кейсы на инвариант: `ru.krona.staff` заявляет
`core.admin.all` → `permission_out_of_namespace`; два модуля заявляют одно право → `duplicate_permission`;
порядок результата воспроизводим.

## Границы
Только `apps/api/src/module-permissions.ts` + тесты. `authorization.ts`, `module-route.ts`, `module-mount.ts`,
`server.ts` не трогать. Ветка `pair3/module-permissions`.

## Отчёт кодера (2026-09-13)
- **Ветка:** `pair3/module-permissions`
- **Что сделано:**
  1. Опубликована поверхность в первом коммите (сигнал тестеру):
     - Экспортированы интерфейсы `ModulePermissionDeclaration`, `RegisteredPermission`, `ModulePermissionRegistry` и функция `buildModulePermissionRegistry(input: unknown): Result<ModulePermissionRegistry, ValidationError>` в `apps/api/src/module-permissions.ts`.
     - Запушена ветка `pair3/module-permissions` в `origin` (коммит `3b3c6a6`).
  2. Полностью реализована функция `buildModulePermissionRegistry` (коммит `fbdc157`):
     - Требование 1: не-массив во входе возвращает `err(field: 'modules', reason: 'invalid_type')`. Пустой массив возвращает `ok({ permissions: [] })`.
     - Требование 2: для каждого элемента проверяется, что это объект (не null, не массив), и валидируется `moduleId` (строка reverse-DNS `ru.krona.<segment>`, строчные буквы и цифры, ≥3 сегмента по `MODULE_ID_RE`). При несовпадении возвращается `err(field: 'moduleId', reason: 'invalid_id')`. Массив `permissions` проверяется на тип `Array`, при отсутствии или неверном типе возвращается `err(field: 'permissions', reason: 'invalid_type')`. Пустой массив `permissions` допустим.
     - Требование 3: формат каждого права валидируется по регулярному выражению `/^[a-z0-9]+(?:\.[a-z0-9_]+)+$/` (строчные сегменты через точку, ≥2 сегмента, первый сегмент без подчеркиваний). Не-строка или несовпадение возвращает `err(field: 'permissions', reason: 'invalid_permission')`.
     - Требование 4 (инвариант пространства имён): первый сегмент права обязан совпадать с короткой частью `moduleId` (последний сегмент reverse-DNS, например `ru.krona.staff` → `staff`, `ru.krona.help.desk` → `desk`). При расхождении возвращается `err(field: 'permissions', reason: 'permission_out_of_namespace')`.
     - Требование 5: проверка на повтор одного и того же права как внутри одного модуля, так и между разными модулями возвращает `err(reason: 'duplicate_permission')` без поля field.
     - Требование 6: проверка на дубликаты `moduleId` среди элементов возвращает `err(field: 'moduleId', reason: 'duplicate_module_id')`.
     - Требование 7: результат отсортирован по возрастанию `permission` через операторы `<`/`>` (детерминированно, без `localeCompare`, без зависимости от локали хоста). Результирующий объект, массив permissions и каждый зарегистрированный пермишен заморожены через `Object.freeze`. Входной массив и его объекты не мутируются.
     - Требование 8: prototype-safe чтение свойств через `Object.prototype.hasOwnProperty.call`. Лишние поля элементов отбрасываются.
     - Требование 9: возвращается первая обнаруженная ошибка строго в порядке обхода. Ошибки не отражают сырой ввод. Исключения перехватываются безопасным `try/catch`. Все `throw`-заглушки убраны.
  3. Дисциплина ролей (PAIRED-TESTING): изменен исключительно файл реализации `apps/api/src/module-permissions.ts`. Файлы тестов (`tests/**`) не создавались, не редактировались и не просматривались. Файлы `authorization.ts`, `module-route.ts`, `module-mount.ts`, `server.ts` не затрагивались.
  4. Оркестрация двумя моделями: черновик реализации выполнен Flash (high), доработка краевых случаев, инвариантов и чистоты проверена и подтверждена Gemini Pro (high).
  5. Локальный гейт:
     - `npm run lint` — ОК (0 ошибок).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (110 test files passed, 2609 passed, 0 failed, 1 skipped).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов успешно собраны).
- **Что спорно:**
  - Спорных моментов нет, все 9 требований спецификации FND-API-3 выполнены в точности.


## Отчёт тестировщика (2026-09-13)
- **Ветка:** `pair3/module-permissions`
- **Что сделано:**
  1. Создан тестовый комплект в `apps/api/tests/module-permissions.test.ts` строго по спецификации FND-API-3, без просмотра и изменения файлов реализации (`src/**`).
  2. Покрыты все 9 требований:
     - Требование 1: отказ для всех не-массивов с ошибкой `err(field: 'modules', reason: 'invalid_type')`, пустой массив `[]` возвращает `ok({ permissions: [] })`.
     - Требование 2: валидация формата `moduleId` (reverse-DNS `ru.krona.<segment>`, >=3 сегмента, строчные) с ошибкой `err(field: 'moduleId', reason: 'invalid_id')`; проверка, что `permissions` массив с ошибкой `err(field: 'permissions', reason: 'invalid_type')`; пустой `permissions` у модуля разрешён.
     - Требование 3: формат права (строчные сегменты через точку `^[a-z0-9]+(?:\.[a-z0-9_]+)+$`, >=2 сегмента) с ошибкой `err(field: 'permissions', reason: 'invalid_permission')`.
     - Требование 4 (инвариант пространства имён): первый сегмент права обязан совпадать с короткой частью `moduleId` (последний сегмент reverse-DNS, например `ru.krona.staff` → `staff`, `ru.krona.help.desk` → `desk`), иначе `err(field: 'permissions', reason: 'permission_out_of_namespace')`.
     - Требование 5: повтор одного и того же права внутри модуля или между модулями возвращает `err(reason: 'duplicate_permission')`.
     - Требование 6: дубликат `moduleId` среди элементов возвращает `err(field: 'moduleId', reason: 'duplicate_module_id')`.
     - Требование 7: сортировка результата по `permission` по возрастанию через `<`/`>` (детерминированно, без `localeCompare`), результат заморожен (`Object.freeze`), вход не мутируется.
     - Требование 8: prototype-safe (проверка отсутствия чтения из прототипа, безопасность прототипа), лишние поля отбрасываются.
     - Требование 9: возврат первой ошибки в порядке обхода, отсутствие `throw`, возвращается `ValidationError` с `{ field, reason }`, отсутствие отражения сырых данных в ошибке.
- **Результаты гейта:**
  - `npm run lint` — **ОК** (0 ошибок).
  - `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок).
  - `npm test` (`vitest run`) — **ОК** (111 test files passed, 1 skipped, 2718 passed, **0 failed**):
    - `apps/api/tests/module-permissions.test.ts` — 109 passed, 0 failed.
    - `tests/boundaries.test.ts` — 4 passed, 0 failed.
  - `npm run build` (`turbo run build`) — **ОК** (15 successful, 0 failed).
- **Дисциплина ролей:**
  - Тестировщик создал исключительно файл `apps/api/tests/module-permissions.test.ts` в `tests/**`.
  - Файлы реализации `src/**` не просматривались и не изменялись.
- **Статус:** Всё зелёное (0 фейлов, реальный прогон гейта подтверждён, заглушек нет). Задача перенесена в `agents/pair3/done/`.
