# Пост-мерж аудит: b3af6b35 (agy-analitiks)

- **Диапазон аудита:** `049a6e173915fb1f16144e811b366c8c4f5860b6..b3af6b354877e88263b8725bad9aa159140bf148`
- **Короткий SHA:** `b3af6b35`
- **Merge commit в диапазоне:**
  - `b3af6b3` (#218) Merge pull request 'feat(api): resolveModuleRequest (FND-API-4)' from pair3/module-request into main
- **Затронутые файлы с кодом/контрактами:**
  - `apps/api/src/module-request.ts` (реализация `resolveModuleRequest`, типы `ModuleRequestInput`, `ModuleDecision`)
  - `apps/api/tests/module-request.test.ts` (модульный комплект тестов `resolveModuleRequest`)
  - `agents/pair3/done/FND-API-4-resolve-module-request.md` (отчёты кодера и тестировщика FND-API-4)
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-13

---

## 1. Резюме

В аудитном диапазоне `049a6e17..b3af6b35` влит мерж задачи **FND-API-4 (`apps/api/src/module-request.ts`)**:
Реализация функции `resolveModuleRequest`, выполняющей роль единого шлюза (host decision aggregator) для входящих HTTP-запросов к подключаемым модулям платформы Krona. Функция агрегирует и координирует ранее принятые компоненты:
1. `matchModuleRoute` (`apps/api/src/module-route.ts`) — сопоставление префиксов путей и проверка жизненного цикла;
2. `ModuleMountTable` (`apps/api/src/module-mount.ts`) — нормализованная таблица монтирования модулей;
3. `ModulePermissionRegistry` (`apps/api/src/module-permissions.ts`) — реестр прав с изоляцией пространств имён.

Ключевой инвариант безопасности функции — **Fail Closed**: любая неясность (маршрут не найден, модуль отключен, право не зарегистрировано, право заявлено за чужим модулем, право отсутствует у актора, передан невалидный вход) безусловно блокирует доступ (`not_found`, `unavailable`, `forbidden` или `ValidationError`), предотвращая несанкционированную диспетчеризацию к данным тенанта.

По результатам детального анализа кода, граничных условий и тестового комплекта сформулированы следующие выводы:

1. **API-REQ-1 (Info / Архитектурный дрифт экспортов):** Функция `resolveModuleRequest` и сопутствующие типы `ModuleRequestInput`, `ModuleDecision` не экспортированы из корневой точки входа `@krona/api` (`apps/api/src/index.ts`). Из-за строгой декларации `"exports": { ".": ... }` в `apps/api/package.json` внешний импорт этих контрактов за пределами пакета `apps/api` невозможен (аналогично находкам API-MOUNT-4 и API-PERM-1 прошлых аудитов).
2. **API-REQ-2 (Low / Асимметрия схемы валидации):** Несогласованность имени поля и кода ошибки при валидации свойства `pathname`. В то время как отсутствие или неверный тип `table`, `registry`, `grantedPermissions`, `requiredPermission` возвращает `{ field: '<propertyName>', reason: 'invalid_type' }`, отсутствие или неверный тип `pathname` возвращает `{ field: 'path', reason: 'invalid_path' }`, так как проверка неявно делегирована `matchModuleRoute`.
3. **API-REQ-3 (Low / Маскирование ошибок):** Вакуумное маскирование исключений в верхнеуровневом блоке `catch` в `resolveModuleRequest` (`apps/api/src/module-request.ts:137-139`). Любой непредвиденный сбой выполнения (например, выбрасывающий геттер в глубоко вложенном свойстве `table.modules` или `registry.permissions`) безусловно возвращает `{ field: 'input', reason: 'invalid_type' }`, скрывая истинный источник ошибки.
4. **API-REQ-4 (Info / Предостережение интеграции безопасности):** Потенциальный риск обхода явных запретов прав (`deniedPermissions`) модели `ActorContext` при наивной передаче `actor.permissions` в плоский массив `grantedPermissions`. Интерфейс `ModuleRequestInput` не оперирует `deniedPermissions`, поэтому серверный связующий слой обязан передавать исключительно эффективный набор прав.
5. **API-REQ-5 (Info / Семантика путей):** Сохранение `rest` в виде пустой строки `""` при совпадении без завершающего слэша (`/api/v1/staff`) и `'/'` при наличии завершающего слэша (`/api/v1/staff/`). Модульным обработчикам необходимо учитывать оба варианта.

Критерии по обращению с деньгами/количествами, отсутствию SQL-инъекций, отсутствию утечек секретов и независимости от локали хоста соблюдены полностью.

---

## 2. Деньги и количества (Money & Precision)

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. В `apps/api/src/module-request.ts` денежные типы, расчеты сумм, балансов, цен или количеств полностью отсутствуют.
  2. Функция оперирует исключительно путями (`pathname`, `rest`), символьными идентификаторами (`moduleId`, `permission`) и флагами жизненного цикла.
  3. Использование `number`, `parseFloat`, `parseInt`, `.toFixed()` на путях выполнения отсутствует (числовой тип задействован исключительно как индекс цикла `for (let i = 0; i < grantedPermissions.length; i++)`).
  4. Потеря точности исключена.

---

## 3. Безопасность, изоляция арендаторов, SQL и секреты

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. **Секреты в диффе:** Дифф `049a6e17..b3af6b35` тщательно проверен. Никаких токенов, приватных ключей, паролей или конфигурационных секретов не добавлено.
  2. **SQL-инъекции:** Функция является чистым маршрутизатором запросов, обращений к БД и формирования SQL не содержит.
  3. **Принцип Fail Closed (Защита изоляции данных арендатора):**
     - Если маршрут не зарегистрирован в `table` → `not_found` (`kind: 'not_found'`).
     - Если модуль отключен через `lifecycle` (`enabled: false`) → `unavailable` (`kind: 'unavailable'`).
     - Если маршрут требует право (`requiredPermission !== undefined`), доступ разрешается исключительно при одновременном выполнении 3 условий:
       1. Право объявлено в `registry.permissions`;
       2. Право зарегистрировано **именно за тем модулем**, чей префикс совпал (`registered.moduleId === match.moduleId`);
       3. Право присутствует в наборе прав актора `grantedPermissions.includes(requiredPermission)`.
     - При невыполнении любого из условий, либо если запрошено неизвестное/чужое право, возвращается `forbidden` (`kind: 'forbidden'`). Доступ к обработчику модуля не предоставляется.
  4. **Защита от присвоения чужих прав (Stolen Permission Defense):**
     Проверка `registered.moduleId !== match.moduleId` (строки 122-124) надёжно предотвращает атаку, при которой модуль пытается защитить свой маршрут правом другого модуля, либо атакующий пытается применить валидное право от модуля `billing` к маршруту модуля `staff`.
  5. **Отражение непроверенного ввода (Untrusted Input Reflection):**
     Проверены все возвращаемые экземпляры `ValidationError`. Сырые данные запроса (`pathname`, элементы `grantedPermissions`, значения свойств) нигде не конкатенируются в детали ошибок или сообщения. Возвращаются только константные токены (`invalid_type`, `invalid_path`, `duplicate_prefix`). Это подтверждено тестом XSS/Injection payload (`apps/api/tests/module-request.test.ts:116-132`).
  6. **Prototype Pollution Safety & Иммутабельность:**
     - Чтение свойств верхнего уровня объекта `input` выполняется через хелпер `hasOwn` (`Object.prototype.hasOwnProperty.call`).
     - Унаследованные свойства из прототипов не воспринимаются как валидные поля ввода (покрыто тестами `module-request.test.ts:311-367`).
     - Входные объекты и массивы не мутируются.
     - Все возвращаемые объекты решений глубоко заморожены (`Object.freeze`).

---

## 4. Локализация и окружение (i18n & Environment)

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. **Пользовательские строки:** Функция возвращает машинные дискриминированные структуры `ModuleDecision` и `ValidationError`. Генерации пользовательских текстов интерфейса нет, ключи локализации `ru/en` не затрагиваются.
  2. **Зависимость от локали хоста:** В коде отсутствуют вызовы `localeCompare` или локалезависимые регулярные выражения. Сопоставление маршрутов и разрешений выполняется операторами строгого равенства `===` и методом `String.prototype.startsWith`.
  3. **Часовые пояса:** Работа с датами (`Date`, `Intl`) отсутствует, зависимость от таймзоны хоста отсутствует.

---

## 5. Регрессии и вакуумные тесты (Vacuum Tests & Coverage)

- **Статус:** Проверено, чисто (с замечанием по асимметрии валидации).
- **Анализ:**
  1. **Тестовый комплект `apps/api/tests/module-request.test.ts`:**
     - 88 тестов, охватывающих все требования спецификации FND-API-4.
     - Полностью отсутствуют маркеры пропуска и подавления: `.skip`, `.todo`, `.only`, `it.fails`, `xit`, `xdescribe`, `fit`.
     - Все тесты содержат строгие утверждения (`expect(isOk(res)).toBe(true)`, `expect(res.value).toEqual(...)`, `expect(Object.isFrozen(...)).toBe(true)`). Тестов без проверок («вакуумных тестов») не обнаружено.
     - Отдельно проверен порядок проверок (Requirement 6): приоритет 404 (`not_found`) над 503 (`unavailable`), и приоритет 503 (`unavailable`) над 403 (`forbidden`).
  2. **Глобальный статус репозитория:**
     - `npm run lint` (`eslint .`) — 0 ошибок.
     - `npm run typecheck` (`tsc --build`) — 0 ошибок.
     - `npm test -- tests/boundaries.test.ts` — 4/4 passed (архитектурные границы монорепозитория соблюдены).
     - `npm test -- apps/api/tests/module-request.test.ts` — 88/88 passed.

---

## 6. Детальные находки

### API-REQ-1. Отсутствие экспорта `resolveModuleRequest` в публичной точке входа `@krona/api`

- **Файл:** [`apps/api/src/index.ts`](file:///srv/projects/wt-analyst-agy-analitiks/apps/api/src/index.ts), [`apps/api/package.json:8-13`](file:///srv/projects/wt-analyst-agy-analitiks/apps/api/package.json#L8-L13)
- **Severity:** Info
- **Уверенность:** Подтверждено

1. **Суть:**
   В файле `apps/api/src/module-request.ts` реализована и экспортирована функция `resolveModuleRequest` и сопутствующие интерфейсы `ModuleRequestInput`, `ModuleDecision`. Однако в корневом модуле пакета `apps/api/src/index.ts` реэкспорт данных символов отсутствует.
   В `apps/api/package.json` зафиксировано:
   ```json
   "exports": {
     ".": {
       "import": "./src/index.ts",
       "types": "./src/index.ts"
     }
   }
   ```
   В результате любой потребитель пакета `@krona/api` за пределами внутренней директории `apps/api/src/` не имеет возможности импортировать `resolveModuleRequest`.
2. **Сценарий отказа:**
   Внешний сервис или интеграционный тест пытается импортировать функцию согласно стандартному контракту монорепозитория:
   ```ts
   import { resolveModuleRequest } from '@krona/api';
   ```
   Сборка завершается ошибкой TypeScript:
   `Module '"@krona/api"' has no exported member 'resolveModuleRequest'`.
   Попытка глубокого импорта:
   ```ts
   import { resolveModuleRequest } from '@krona/api/module-request';
   ```
   Завершается ошибкой рантайма Node.js:
   `Error [ERR_PACKAGE_PATH_NOT_EXPORTED]: Package subpath './module-request' is not defined by "exports" in apps/api/package.json`.
3. **Рекомендация:**
   При подключении агрегатора к HTTP-серверу (`server.ts`) или публикации во внешний API добавить в `apps/api/src/index.ts`:
   ```ts
   export {
     resolveModuleRequest,
     type ModuleDecision,
     type ModuleRequestInput,
   } from './module-request.js';
   ```

---

### API-REQ-2. Асимметрия схемы валидации входных данных для поля `pathname`

- **Файл:** [`apps/api/src/module-request.ts:79-88`](file:///srv/projects/wt-analyst-agy-analitiks/apps/api/src/module-request.ts#L79-L88)
- **Severity:** Low
- **Уверенность:** Подтверждено

1. **Суть:**
   Все свойства входного объекта `input` валидируются в теле `resolveModuleRequest` на наличие собственного свойства (`hasOwn`) и соответствие типа с возвратом ошибки `{ field: '<name>', reason: 'invalid_type' }`:
   - `table` → `field: 'table', reason: 'invalid_type'`
   - `registry` → `field: 'registry', reason: 'invalid_type'`
   - `grantedPermissions` → `field: 'grantedPermissions', reason: 'invalid_type'`
   - `requiredPermission` → `field: 'requiredPermission', reason: 'invalid_type'`

   Однако свойство `pathname` не проходит проверку наличия и типа в `resolveModuleRequest`. Значение извлекается через тернарный оператор:
   ```ts
   const rawPathname = hasOwn(input, 'pathname')
     ? (input as Record<string, unknown>).pathname
     : undefined;

   const matchResult = matchModuleRoute(
     rawPathname as string,
     (table as ModuleMountTable).modules,
   );
   ```
   Если `pathname` отсутствует или имеет некорректный тип (число, булево значение), `matchModuleRoute` возвращает собственную ошибку:
   `ValidationError({ field: 'path', reason: 'invalid_path' })`.
2. **Сценарий отказа:**
   Клиентский код вызывает `resolveModuleRequest` с пропущенным или неверным `pathname`:
   ```ts
   const res = resolveModuleRequest({
     table,
     registry,
     grantedPermissions: [],
   });
   ```
   Ожидание клиента (согласно схеме `ModuleRequestInput`): ошибка валидации поля `pathname` (`field: 'pathname'`, `reason: 'invalid_type'`).
   Фактический результат: `{ field: 'path', reason: 'invalid_path' }`.
   Потребитель, обрабатывающий ошибки по именам полей интерфейса `ModuleRequestInput` (например, для маппинга ошибок на форму или контекст запроса), не находит поле `'path'` в своей схеме полей.
3. **Рекомендация:**
   Для полной консистентности контракта проверять свойство `pathname` до вызова `matchModuleRoute`:
   ```ts
   if (!hasOwn(input, 'pathname') || typeof (input as Record<string, unknown>).pathname !== 'string') {
     return err(new ValidationError({ field: 'pathname', reason: 'invalid_type' }));
   }
   ```

---

### API-REQ-3. Вакуумное маскирование исключений в верхнеуровневом блоке `catch`

- **Файл:** [`apps/api/src/module-request.ts:137-139`](file:///srv/projects/wt-analyst-agy-analitiks/apps/api/src/module-request.ts#L137-L139)
- **Severity:** Low
- **Уверенность:** Подтверждено

1. **Суть:**
   В строках 137-139 расположен блок-ловушка:
   ```ts
   } catch {
     return err(new ValidationError({ field: 'input', reason: 'invalid_type' }));
   }
   ```
   Любое непредвиденное исключение во время исполнения функции (например, выбрасывающий геттер в глубоко вложенном объекте `registry.permissions`, переполнение стека при рекурсивных структурах или ошибка в прототипе) безусловно перехватывается и возвращает ошибку, будто сам входной аргумент `input` не является объектом.
2. **Сценарий отказа:**
   В вызывающей системе передан валидный `input`, но объект внутри `table` или `registry` содержит прокси/геттер, выбрасывающий внутреннюю системную ошибку (например, `Error("Database connection lost")` при ленивой загрузке сущностей).
   Вместо контролируемого отслеживания или информативного сообщения система сообщает:
   `ValidationError: { field: 'input', reason: 'invalid_type' }`.
   Разработчик видит, что `typeof input === 'object'`, и дефект ошибочно квалифицируется как сбой валидатора в `apps/api`.
3. **Рекомендация:**
   Хотя блок `catch` необходим для соблюдения требования FND-API-4 §7 («Без throw — только Result»), в будущем целесообразно дифференцировать ошибки либо сохранять исходный класс/причину сбоя во внутреннем контексте (internal cause).

---

### API-REQ-4. Архитектурное предостережение: риск обхода `deniedPermissions` при интеграции с `ActorContext`

- **Файл:** [`apps/api/src/module-request.ts:6-12, 126-128`](file:///srv/projects/wt-analyst-agy-analitiks/apps/api/src/module-request.ts#L6-L12), [`packages/core/src/actor.ts:42-51`](file:///srv/projects/wt-analyst-agy-analitiks/packages/core/src/actor.ts#L42-L51)
- **Severity:** Info
- **Уверенность:** Подтверждено (предостережение для разработчиков хоста/сервера)

1. **Суть:**
   Модель авторизации ядра `@krona/core` (`ActorContext`) поддерживает явный запрет разрешений (`deniedPermissions`), имеющий абсолютный приоритет над разрешением:
   ```ts
   function isAllowed(actor: ActorContext, perm: Permission): boolean {
     if (isDenied(actor, perm)) return false;
     return actor.permissions.includes(perm);
   }
   ```
   Контракт `ModuleRequestInput` принимает плоский список:
   ```ts
   readonly grantedPermissions: readonly string[];
   ```
   И проверка выполняется как:
   ```ts
   if (!grantedPermissions.includes(requiredPermission)) {
     return ok(Object.freeze({ kind: 'forbidden' }));
   }
   ```
2. **Сценарий отказа:**
   При подключении `resolveModuleRequest` к HTTP-пайплайну в `server.ts` разработчик передаёт список прав напрямую из контекста актора:
   ```ts
   const decision = resolveModuleRequest({
     pathname: req.pathname,
     table,
     registry,
     requiredPermission: route.permission,
     grantedPermissions: req.actor.permissions, // ОШИБКА: переданы сырые permissions без учёта deniedPermissions!
   });
   ```
   Если у пользователя право `staff.employee.read` присутствует в `actor.permissions`, но было явно отозвано/запрещено через `actor.deniedPermissions`, `grantedPermissions.includes(...)` вернёт `true`. Запрос получит решение `kind: 'dispatch'` вместо положенного `forbidden`.
3. **Рекомендация:**
   В документации контракта `ModuleRequestInput` явно зафиксировать требование: `grantedPermissions` обязан содержать **эффективный** набор прав (с предварительно вычтенными `deniedPermissions`). Либо в последующих ревизиях передавать в функцию полный объект `ActorContext`.

---

### API-REQ-5. Семантика остатка пути `match.rest` при наличии завершающего слэша

- **Файл:** [`apps/api/src/module-request.ts:105, 134`](file:///srv/projects/wt-analyst-agy-analitiks/apps/api/src/module-request.ts#L105), [`apps/api/src/module-route.ts:44-46`](file:///srv/projects/wt-analyst-agy-analitiks/apps/api/src/module-route.ts#L44-L46)
- **Severity:** Info
- **Уверенность:** Подтверждено

1. **Суть:**
   В зависимости от наличия завершающего слэша в URI запроса, функция `matchPrefix` возвращает разные значения `rest`:
   - `/api/v1/staff` → `rest: ''`
   - `/api/v1/staff/` → `rest: '/'`
   - `/api/v1/staff/sub` → `rest: '/sub'`
2. **Сценарий:**
   Если внутренний роутер подключаемого модуля ожидает, что подпуть всегда начинается со слэша (например, `path.startsWith('/')`), запрос вида `/api/v1/staff` с `rest: ''` может не сопоставиться с корневым обработчиком модуля `router.get('/', ...)`.
3. **Рекомендация:**
   Учесть в соглашении о разработке модулей (`109-PLATFORM-BLOCK-CONTRACT.md`), что корневой маршрут модуля должен обрабатывать как пустую строку `""`, так и `"/"`.

---

## 7. Сводная таблица находок

| ID | Название | Файл:Строка | Уверенность | Severity |
| :--- | :--- | :--- | :--- | :--- |
| **API-REQ-1** | Отсутствие экспорта `resolveModuleRequest` в `@krona/api` | `apps/api/src/index.ts:1-88` | Подтверждено | Info |
| **API-REQ-2** | Асимметрия схемы валидации (`field: 'path'` vs `pathname`) | `apps/api/src/module-request.ts:79-88` | Подтверждено | Low |
| **API-REQ-3** | Вакуумное маскирование исключений в верхнеуровневом `catch` | `apps/api/src/module-request.ts:137-139` | Подтверждено | Low |
| **API-REQ-4** | Предостережение обхода `deniedPermissions` при вызове host | `apps/api/src/module-request.ts:6-12` | Подтверждено | Info |
| **API-REQ-5** | Семантика завершающего слэша в `rest` (`""` vs `"/"`) | `apps/api/src/module-request.ts:105, 134` | Подтверждено | Info |

---

## 8. Заключение

Merge pull request #218 (`b3af6b35`) признан **качественным и безопасным для ядра платформы**:
- Критический инвариант **Fail Closed** реализован безупречно: все пути отказов и неопределенностей завершаются блокировкой доступа (`forbidden` / `not_found` / `unavailable`);
- Защита от присвоения чужих прав (`stolen permission`) работает корректно;
- Архитектурный порядок приоритета проверок (404 -> 503 -> 403) строго соблюден;
- Тестовое покрытие (88 тестов) мутационно-устойчиво и не содержит пропусков;
- Нарушений правил обращения с финансами, локалями и изоляцией арендаторов не выявлено;
- Выявленные замечания носят характер интеграционных и интерфейсных рекомендаций (Low / Info) и не требуют отката мерджа.
