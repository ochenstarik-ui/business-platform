# Пост-мерж аудит: 8aa3bb0e (agy-analitiks)

- **Диапазон аудита:** `1cfbe8994aff2ce38879e4cecf828f0d7a017409..8aa3bb0e74d311437e23d7d177ce377ebb8cbf42`
- **Короткий SHA:** `8aa3bb0e`
- **Merge commits в диапазоне:**
  - `6840f01` (#215) Merge pull request 'feat(config): diffSettingsValues (FND-CFG-3)' from pair2/settings-diff into main
  - `8aa3bb0` (#216) Merge pull request 'feat(api): buildModulePermissionRegistry (FND-API-3)' from pair3/module-permissions into main
- **Затронутые файлы с кодом/контрактами:**
  - `packages/config/src/settings-diff.ts` (реализация `diffSettingsValues`)
  - `packages/config/src/index.ts` (экспорт `diffSettingsValues` в точке входа `@krona/config`)
  - `packages/config/tests/settings-diff.test.ts` (модульные тесты `diffSettingsValues`)
  - `apps/api/src/module-permissions.ts` (реализация `buildModulePermissionRegistry`)
  - `apps/api/tests/module-permissions.test.ts` (модульные тесты `buildModulePermissionRegistry`)
  - `agents/pair2/done/FND-CFG-3-diff-settings-values.md` (отчёт кодера и задание FND-CFG-3)
  - `agents/pair3/done/FND-API-3-build-module-permission-registry.md` (отчёты кодера и тестера FND-API-3)
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-13

---

## 1. Резюме

В аудитном диапазоне `1cfbe899..8aa3bb0e` влиты две ключевые задачи фундамента платформы:
1. **FND-CFG-3 (`packages/config/src/settings-diff.ts`)**: Реализация серверной функции `diffSettingsValues`, вычисляющей change-set между прежними и новыми значениями настроек модуля. Функция разработана в соответствии с жестким требованием безопасности: **нулевая утечка значений** (zero value leakage) — в результирующий change-set попадают только `key` и `change` (`'added'`, `'removed'`, `'changed'`), без каких-либо значений, их фрагментов или длин. Реализовано строгое сравнение без приведения типов, сравнение multiselect-массивов по составу без учета порядка, детерминированная сортировка ключей и глубокая заморозка результата (`Object.freeze`).
2. **FND-API-3 (`apps/api/src/module-permissions.ts`)**: Реализация функции построения реестра разрешений модулей `buildModulePermissionRegistry`. Главная задача функции — обеспечение критического инварианта безопасности: **изоляция пространств имён прав** (Namespace Isolation). Модуль вправе регистрировать права исключительно в своем пространстве имен (первый сегмент права обязан совпадать с коротким именем модуля из последнего сегмента reverse-DNS). Предотвращается присвоение чужих или системных прав, блокируются дубликаты прав как внутри модуля, так и между модулями, результат детерминированно сортируется и замораживается.

По результатам детального рассуждения и проверки граничных условий выявлены следующие дефекты и архитектурные риски:

1. **API-PERM-1 (Info / Архитектурный дрифт экспортов):** Функция `buildModulePermissionRegistry` и интерфейсы `ModulePermissionDeclaration`, `RegisteredPermission`, `ModulePermissionRegistry` не экспортированы из корневой точки входа `@krona/api` (`apps/api/src/index.ts`). Из-за строгой декларации `"exports": { ".": ... }` в `apps/api/package.json` внешний импорт этих контрактов за пределами пакета `apps/api` невозможен. (Аналогично находке API-MOUNT-4 прошлого аудита).
2. **API-PERM-2 (Low / Маскирование ошибок):** Вакуумное маскирование исключений в верхнеуровневом блоке `catch` в `buildModulePermissionRegistry` (`apps/api/src/module-permissions.ts:127-129`). Любой непредвиденный сбой выполнения (например, выбрасывающий геттер в объекте) безусловно возвращает `{ field: 'modules', reason: 'invalid_type' }`, ложно информируя, что входной параметр не является массивом.
3. **API-PERM-3 (Low / Граничные условия безопасности):** Отсутствие блокировки зарезервированных системных пространств имён ядра (`core`, `system`, `krona`, `auth`) в `buildModulePermissionRegistry`. В спецификации декларируется цель «модуль `ru.krona.staff` может объявить `staff.read`, но не `core.admin.all`... иначе сторонний модуль присвоит себе права ядра». Однако функция вычисляет префикс исключительно по последнему сегменту `moduleId`. Если модуль зарегистрируется с идентификатором `ru.krona.core` или `ru.krona.platform.core`, его короткое имя станет `core`, что позволит ему объявить права вида `core.admin.all`.
4. **CFG-DIFF-1 (Low / Маскирование ошибок):** Вакуумное маскирование исключений в верхнеуровневом блоке `catch` в `diffSettingsValues` (`packages/config/src/settings-diff.ts:161-163`). Любое непредвиденное исключение при доступе к свойствам возвращает `{ field: 'values', reason: 'invalid_type' }`, скрывая истинную причину сбоя и не указывая конкретный проблемный вход (`previous` или `next`).
5. **CFG-DIFF-2 (Low / Валидация входных данных):** Отсутствие валидации формата ключей настроек в `diffSettingsValues`. Функция допускает пустые строки `""`, пробельные ключи и спецсимволы в качестве имен настроек, передавая их напрямую в change-set аудита и шины событий при автономном использовании функции без предварительного вызова `validateSettingsValues`.

Критерии безопасности по обращению с деньгами/количествами, отсутствию утечек секретов в change-set, отсутствию SQL-инъекций и независимости от локали хоста соблюдены полностью.

---

## 2. Деньги и количества (Money & Precision)

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. В `packages/config/src/settings-diff.ts` финансовые и количественные настройки передаются строками целых минорных единиц (в соответствии с инвариантом спецификации FND-CFG-3 §9).
  2. Функция `areValuesEqual` сравнивает такие значения исключительно как строки:
     ```ts
     return a === b;
     ```
     Никаких преобразований через `Number()`, `parseFloat()`, `parseInt()`, `.toFixed()` не производится.
     Строгое сравнение гарантирует, что `'100'` !== `'100.0'`, `'01'` !== `'1'`, а сверхбольшие числа за пределами `Number.MAX_SAFE_INTEGER` сравниваются без потери точности (покрыто явными тестами в `packages/config/tests/settings-diff.test.ts:641-660`).
  3. В `apps/api/src/module-permissions.ts` денежные вычисления и числовые типы полностью отсутствуют. Идентификаторы модулей и разрешений являются символьными токенами.

---

## 3. Безопасность, изоляция арендаторов, SQL и секреты

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. **Секреты в диффе:** Тщательно проверен весь дифф изменений. Никаких хардкод-секретов, паролей, токенов доступа или приватных ключей не добавлено.
  2. **Zero Value Leakage (Ключевой инвариант безопасности):**
     В `packages/config/src/settings-diff.ts` объекты изменений формируются строго в формате:
     ```ts
     Object.freeze({
       key,
       change: 'added' | 'removed' | 'changed',
     })
     ```
     В результирующий объект `SettingsDiff` физически не включаются поля `value`, `before`, `after`, `previous`, `next`, `diff` или `length`. Это исключает утечку чувствительных параметров (пароли SMTP, API-ключи, токены интеграций) в журнал аудита и шину событий. Тестовый комплект (`settings-diff.test.ts:663-712`) подтверждает отсутствие подстрок секретов в сериализованном JSON.
  3. **Изоляция пространств имён прав (Namespace Isolation):**
     В `apps/api/src/module-permissions.ts` реализован строгий контроль:
     ```ts
     const lastDotIndex = rawModuleId.lastIndexOf('.');
     const shortName = rawModuleId.slice(lastDotIndex + 1);
     ...
     const firstDotIndex = rawPerm.indexOf('.');
     const permFirstSegment = rawPerm.slice(0, firstDotIndex);
     if (permFirstSegment !== shortName) {
       return err(new ValidationError({ field: 'permissions', reason: 'permission_out_of_namespace' }));
     }
     ```
     Модуль не может заявить права с префиксом другого модуля или произвольного сегмента. Дубликаты прав между разными модулями и внутри одного модуля отклоняются ошибкой `{ reason: 'duplicate_permission' }`.
  4. **Отражение непроверенного ввода (Untrusted Input Reflection):**
     Проверены все возвращаемые экземпляры `ValidationError`. Сырой пользовательский ввод (значения настроек, имена пермишенов, недопустимые символы) нигде не конкатенируется в сообщения или детали ошибок. Возвращаются только константные токены причин (`invalid_type`, `invalid_id`, `duplicate_module_id`, `invalid_permission`, `permission_out_of_namespace`, `duplicate_permission`, `invalid_value`).
  5. **Prototype Safety и Иммутабельность:**
     - Обращение к свойствам объектов выполняется через безопасную функцию `hasOwn` (`Object.prototype.hasOwnProperty.call`). Унаследованные свойства из цепочки прототипов игнорируются.
     - Входные объекты и массивы не мутируются (в `settings-diff.ts` массивы копируются через спред `[...a]` перед сортировкой).
     - Результирующие контейнеры и все вложенные элементы глубоко заморожены (`Object.freeze`).

---

## 4. Локализация и окружение (i18n & Environment)

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. **Детерминированность сортировки:**
     В обоих модулях сортировка реализована через прямое посимвольное сравнение символов операторами `<` / `>`:
     - В `settings-diff.ts`:
       ```ts
       function compareKeys(a: string, b: string): number {
         if (a < b) return -1;
         if (a > b) return 1;
         return 0;
       }
       ```
     - В `module-permissions.ts`:
       ```ts
       registeredPermissions.sort((a, b) => {
         if (a.permission < b.permission) return -1;
         if (a.permission > b.permission) return 1;
         return 0;
       });
       ```
     Использование `String.prototype.localeCompare`, зависящего от локали операционной системы сервера (`LANG`, `LC_ALL`), отсутствует. Порядок следования ключей и разрешений детерминирован и одинаков на любых окружениях (подтверждено тестами воспроизводимости).
  2. **Пользовательские строки и локализация:**
     Функции оперируют машинными структурами данных. Пользовательских сообщений интерфейса не формируется, ключи парной локализации ru/en не затрагиваются.
  3. **Часовые пояса:**
     Код не использует `Date` или работу с временными зонами.

---

## 5. Регрессии и вакуумные тесты (Vacuum Tests & Coverage)

- **Статус:** Проверено, чисто (с замечаниями по маскированию ошибок и граничным случаям).
- **Анализ:**
  1. **Проверка тестовых комплектов:**
     - В `apps/api/tests/module-permissions.test.ts` (109 тестов) и `packages/config/tests/settings-diff.test.ts` (41 тест) полностью отсутствуют маркеры пропуска `skip`, `todo`, `it.fails`, `xit`, `xdescribe`, `fit`.
     - Блоки `catch` в тестах отсутствуют, проглоченных исключений нет.
  2. **Глобальные проверки кодовой базы:**
     - `npm run lint` (`eslint .`) — 0 ошибок.
     - `npm run typecheck` (`tsc --build`) — 0 ошибок.
     - `npm run test:boundaries` (`vitest run tests/boundaries.test.ts`) — 4/4 passed (архитектурные границы монорепозитория соблюдены).
     - `npx redocly lint api/openapi.yaml` — спецификация API валидна.
     - Тестовый прогон измененных файлов — 150/150 тестов завершились успешно.

---

## 6. Детальные находки

### API-PERM-1. Отсутствие экспорта `buildModulePermissionRegistry` в корневой точке входа `@krona/api`

- **Файл:** [`apps/api/src/index.ts`](file:///srv/projects/wt-analyst-agy-analitiks/apps/api/src/index.ts), [`apps/api/package.json:8-13`](file:///srv/projects/wt-analyst-agy-analitiks/apps/api/package.json#L8-L13)
- **Severity:** Info
- **Уверенность:** Подтверждено

1. **Суть:**
   В файле реализации `apps/api/src/module-permissions.ts` экспортированы функция `buildModulePermissionRegistry` и типы `ModulePermissionDeclaration`, `RegisteredPermission`, `ModulePermissionRegistry`.
   Однако в публичной точке входа пакета `@krona/api` (`apps/api/src/index.ts`) реэкспорт этих символов отсутствует.
   В `apps/api/package.json` зафиксирован единственный экспорт точки входа:
   ```json
   "exports": {
     ".": {
       "import": "./src/index.ts",
       "types": "./src/index.ts"
     }
   }
   ```
   В результате внешний потребитель (например, сервисы хоста ядра, оркестратор плагинов или внешние тесты), пытающийся импортировать реестр:
   ```ts
   import { buildModulePermissionRegistry } from '@krona/api';
   ```
   получит ошибку компиляции TypeScript `Module '@krona/api' has no exported member 'buildModulePermissionRegistry'`. Импорт через подпуть `@krona/api/module-permissions.js` также блокируется декларацией `exports`.
   *(Примечание: в аналогичной задаче FND-CFG-3 разработчики своевременно добавили экспорт в `packages/config/src/index.ts`)*.

2. **Рекомендация:**
   Внести реэкспорт функции и интерфейсов в `apps/api/src/index.ts`:
   ```ts
   export {
     buildModulePermissionRegistry,
     type ModulePermissionDeclaration,
     type RegisteredPermission,
     type ModulePermissionRegistry,
   } from './module-permissions.js';
   ```

---

### API-PERM-2. Вакуумное маскирование исключений в верхнеуровневом блоке `catch`

- **Файл:** [`apps/api/src/module-permissions.ts:127-129`](file:///srv/projects/wt-analyst-agy-analitiks/apps/api/src/module-permissions.ts#L127-L129)
- **Severity:** Low
- **Уверенность:** Подтверждено

1. **Суть:**
   Вся логика функции обернута в широкий блок `try..catch`:
   ```ts
   export function buildModulePermissionRegistry(
     input: unknown,
   ): Result<ModulePermissionRegistry, ValidationError> {
     try {
       ...
     } catch {
       return err(new ValidationError({ field: 'modules', reason: 'invalid_type' }));
     }
   }
   ```
   Если при выполнении функции возникает непредвиденное программное исключение (например, выбрасывающий геттер в объекте `moduleId` или `permissions`, сбой при обращении к прокси-объекту или внутренняя ошибка рантайма), функция безусловно возвращает ошибку `{ field: 'modules', reason: 'invalid_type' }`.
   Это ложно указывает на то, что переданный параметр `input` не являлся массивом, даже когда `input` был валидным массивом, искажая диагностику и маскируя реальный сбой.

2. **Сценарий отказа:**
   - Вызывающий код передает валидный массив деклараций `[ { get moduleId() { throw new TypeError('DB connection lost'); } } ]`.
   - Вместо диагностируемой ошибки или отказа конкретного элемента вызывающий код получает сообщение `{ field: 'modules', reason: 'invalid_type' }` («вход не является массивом модулей»).
   - Разработчик или администратор ищет проблему в сериализации списка модулей вместо исправления геттера/состояния элемента.

3. **Рекомендация:**
   Избегать широкого перехвата всех ошибок без разбора, либо выполнять безопасную валидацию типов на входе без сокрытия фатальных программных исключений.

---

### API-PERM-3. Отсутствие защиты от присвоения зарезервированных системных пространств имён (Reserved Namespaces)

- **Файл:** [`apps/api/src/module-permissions.ts:77-97`](file:///srv/projects/wt-analyst-agy-analitiks/apps/api/src/module-permissions.ts#L77-L97)
- **Severity:** Low
- **Уверенность:** Подтверждено

1. **Суть:**
   Спецификация FND-API-3 в обосновании инварианта безопасности фиксирует:
   > «Модуль объявляет свои права в манифесте. Host обязан проверить, что модуль заявляет права только в собственном пространстве имён: модуль `ru.krona.staff` может объявить `staff.employee.read`, но НЕ `core.admin.all` и НЕ `billing.invoice.write`. Иначе сторонний модуль присвоит себе права ядра или чужого модуля. Этот инвариант — главное, что здесь проверяется.»
   
   В текущей реализации пространство имен вычисляется строго как последний сегмент `moduleId`:
   ```ts
   const lastDotIndex = rawModuleId.lastIndexOf('.');
   const shortName = rawModuleId.slice(lastDotIndex + 1);
   ```
   При этом регулярное выражение `MODULE_ID_RE = /^ru\.krona\.[a-z0-9]+(?:\.[a-z0-9]+)*$/` разрешает любые идентификаторы с префиксом `ru.krona.`.
   Если сторонний или вредоносный модуль заявит `moduleId: 'ru.krona.core'` или `ru.krona.platform.core`, его вычисленный `shortName` будет равен `'core'`.
   Функция признает валидными и зарегистрирует права ядра вида `core.admin.all`, `core.system.write`, нарушая декларированную цель изоляции прав ядра.

2. **Сценарий отказа:**
   - Модуль-плагин загружается с манифестом:
     ```json
     {
       "moduleId": "ru.krona.core",
       "permissions": ["core.admin.all", "core.users.impersonate"]
     }
     ```
   - `buildModulePermissionRegistry` успешно валидирует манифест, признает пространство имен `'core'` легитимным и возвращает `ok`.
   - Плагин регистрирует системные права суперпользователя ядра платформы без прав на это.

3. **Рекомендация:**
   Добавить проверку на зарезервированные системные идентификаторы модулей и пространств имен (`core`, `krona`, `system`, `auth`, `admin`), запретив их объявление сторонними модулями, либо явно передавать набор разрешенных системных модулей в параметрах реестра.

---

### CFG-DIFF-1. Вакуумное маскирование исключений в верхнеуровневом блоке `catch` в `diffSettingsValues`

- **Файл:** [`packages/config/src/settings-diff.ts:161-163`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-diff.ts#L161-L163)
- **Severity:** Low
- **Уверенность:** Подтверждено

1. **Суть:**
   Функция `diffSettingsValues` оборачивает расчет изменений в широкий `try..catch`:
   ```ts
   export function diffSettingsValues(
     previous: unknown,
     next: unknown,
   ): Result<SettingsDiff, ValidationError> {
     try {
       ...
     } catch {
       return err(new ValidationError({ field: 'values', reason: 'invalid_type' }));
     }
   }
   ```
   Если при чтении свойств входных объектов возникает ошибка (например, геттер выбрасывает исключение или объект имеет недопустимые дескрипторы свойств), функция возвращает `{ field: 'values', reason: 'invalid_type' }`.
   Поле `field: 'values'` не соответствует спецификации контракта (в требованиях 1–2 предусмотрены только поля `'previous'`, `'next'` и `<key>`), что маскирует локализацию ошибки.

2. **Рекомендация:**
   Устранить сокрытие исключений или формировать ошибку с привязкой к конкретному объекту, вызвавшему сбой.

---

### CFG-DIFF-2. Отсутствие валидации формата ключей настроек в `diffSettingsValues`

- **Файл:** [`packages/config/src/settings-diff.ts:89-112`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-diff.ts#L89-L112)
- **Severity:** Low
- **Уверенность:** Подтверждено

1. **Суть:**
   В `diffSettingsValues` выполняется строгая проверка значений (`isValidSettingsValue`), однако формат самих строковых ключей не валидируется:
   ```ts
   const prevKeys = Object.keys(previous)
     .filter((k) => hasOwn(previous, k))
     .sort(compareKeys);
   ```
   Функция принимает ключи вида `""` (пустая строка), ключи из одних пробелов, ключи с управляющими символами (`\0`, `\n`) или переносами строк.
   При автономном использовании функции без предварительного вызова `validateSettingsValues` такие некорректные ключи попадут в результирующий массив `changes`:
   `[{ key: "", change: "added" }]` или `[{ key: "smtp\npassword", change: "added" }]`, что создает риски при логировании и парсинге аудит-логов внешними системами.

2. **Рекомендация:**
   Добавить проверку формата ключа (например, непустая строка без пробелов и управляющих символов: `KEY_RE = /^[a-zA-Z0-9_.-]+$/`).

---

## 7. Сводная таблица находок

| ID | Название | Файл:Строка | Severity | Уверенность |
|---|---|---|---|---|
| `API-PERM-1` | Отсутствие публичного экспорта `buildModulePermissionRegistry` в `@krona/api` | `apps/api/src/index.ts`<br>`apps/api/package.json:8-13` | Info | Подтверждено |
| `API-PERM-2` | Вакуумное маскирование исключений в верхнеуровневом блоке `catch` | `apps/api/src/module-permissions.ts:127-129` | Low | Подтверждено |
| `API-PERM-3` | Отсутствие защиты от присвоения зарезервированных системных пространств имён | `apps/api/src/module-permissions.ts:77-97` | Low | Подтверждено |
| `CFG-DIFF-1` | Вакуумное маскирование исключений в блоке `catch` с фиктивным полем `'values'` | `packages/config/src/settings-diff.ts:161-163` | Low | Подтверждено |
| `CFG-DIFF-2` | Отсутствие валидации формата ключей настроек при вычислении diff | `packages/config/src/settings-diff.ts:89-112` | Low | Подтверждено |

---

## 8. Сдача работы

- **Файл отчёта:** `agents/agy-analitiks/done/audit-8aa3bb0e.md` (валидный UTF-8).
- **Код приложения:** НЕ изменялся (только файл аудита).
- **Ветка:** `agy-analitiks/audit-8aa3bb0e` отправляется в репозиторий (`git push -u origin HEAD`).
- **PR:** Не открывается в соответствии с регламентом `POST-MERGE-AUDIT.md` (ветку забирает ревьюер).
