# Пост-мерж аудит: 9a5eb000 (agy-analitiks)

- **Диапазон аудита:** `d8c9ba42761c06be6d2cb275e931954f1b1442cf..9a5eb0002dd1f6daa43a4e1b5b36339f1ba1a3fe`
- **Короткий SHA:** `9a5eb000`
- **Merge commit:** `9a5eb00` Merge pull request 'feat(api): запрет коллизии пространства имён прав (FND-API-11)' (#263) from pair3/permission-namespace into main
- **Затронутые файлы:**
  - `apps/api/src/module-permissions.ts` (+21, -12) — валидация запрета коллизий коротких имен (`duplicate_short_name`)
  - `apps/api/tests/module-events.test.ts` (+54, -0) — тесты `buildModuleEventRoutes` на независимость порядка и скрытие идентификаторов в `duplicate_emitter`
  - `apps/api/tests/module-host.test.ts` (+5, -2) — обновление теста распространения ошибки в `createModuleHost`
  - `apps/api/tests/module-permissions.test.ts` (+250, -3) — 11 новых тестов коллизий `shortName`
  - `agents/pair3/done/FND-API-11-permission-namespace.md` (отчёт кодера и тестера по задаче)
  - `VALIDATION-REPORT.md` (актуализация счетчика markdown-файлов)
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-14

---

## 1. Резюме

В аудитный диапазон `d8c9ba42..9a5eb000` вошел PR #263 (задача **FND-API-11**, полоса `pair3`), закрывающий критическую архитектурную уязвимость захвата чужого пространства имён прав: ранее модули из разных доменов с совпадающим последним сегментом идентификатора (например, `ru.krona.staff` и `ru.acme.staff`) получали один и тот же namespace `staff.*`, что позволяло стороннему модулю перехватывать чужие права или блокировать регистрацию штатного модуля ошибкой `duplicate_permission`.

В `buildModulePermissionRegistry` внедрен учет зарегистрированных коротких имен (`seenShortNames`). При обнаружении коллизии функция возвращает `{ field: 'moduleId', reason: 'duplicate_short_name' }` до разбора прав модуля.

### Ключевые результаты аудита:

1. **Деньги и количества (Money & Precision):** **Чисто.** Финансовые сущности и числовые расчеты в диффе отсутствуют. Полный запрет на `number`, `parseFloat`, `toFixed` на денежном пути соблюден.
2. **Безопасность, RLS, SQL, секреты, отражение ввода:** **Чисто.** SQL-запросов и секретов в диффе нет. Все ошибки `ValidationError` оперируют строгими константными строковыми литералами, ни одна ошибка не интерполирует входные данные (идентификаторы модулей или права).
3. **Локали и окружение хоста:** **Чисто.** UI-строк нет (только протокольные коды ошибок). Сортировка реестра прав выполняется через бинарное сравнение операторами `<` и `>`, без `localeCompare` и без зависимости от настроек локали хоста (`LC_ALL`, `LANG`).
4. **Архитектура, надежность и тесты:** Выявлены **две архитектурные проблемы**, **одна контрактная неконсистентность** и инфраструктурная особенность прав:
   - **HOST-1 (Medium): Маскирование и недостижимость ошибки `duplicate_emitter` в `createModuleHost`.** Порядок этапов в `createModuleHost` (реестр прав на шаге 5 перед шиной событий на шаге 6) в сочетании с инвариантом событийного неймспейса делает физически невозможным возникновение ошибки `duplicate_emitter` на уровне хоста: любые два модуля, претендующие на одно и то же событие, гарантированно блокируются реестром прав с ошибкой `duplicate_short_name`. Тест сквозной маршрутизации событий в `module-host.test.ts` был подменен проверкой ошибки прав.
   - **EVT-1 (Low): Архитектурная асимметрия изоляции пространств имён в `buildModuleEventRoutes`.** В отличие от `module-permissions.ts`, в `module-events.ts` запрет коллизий `shortName` не реализован. Сторонний модуль `ru.acme.orders` может беспрепятственно публиковать события в домен `orders.*` наряду со штатным `ru.krona.orders` при автономном использовании `buildModuleEventRoutes`.
   - **PERM-1 (Low): Неконсистентность структуры `ValidationError` для `duplicate_permission`.** При дублировании права внутри одного модуля возвращается `{ reason: 'duplicate_permission' }` без обязательного для всех остальных проверок поля `field: 'permissions'`.
   - **PERM-2 (Info): Защитный перехват `try/catch`** в `buildModulePermissionRegistry` возвращает `modules: invalid_type` на любые непредвиденные runtime-исключения.
   - **ENV-1 (Info): Ошибка `EACCES`** при выполнении `tsc --build` из-за прав доступа к файлам артефактов `dist/` и `*.tsbuildinfo`, созданным другим пользователем (`agy3-codex`). Проверка типов `npx tsc --noEmit` и линтер проходят с 0 ошибок.

---

### Сводная таблица находок:

| ID | Категория | Суть | Файл:строка | Severity | Уверенность |
|---|---|---|---|:---:|:---:|
| **HOST-1** | Архитектура / Тесты | Маскирование ошибки `duplicate_emitter` в `createModuleHost`: реестр прав блокирует одинаковые `shortName` до шины событий, делая код коллизии издателей недостижимым, а тест события в `module-host.test.ts` подменен | `apps/api/src/module-host.ts:90-97`<br>`apps/api/tests/module-host.test.ts:700-723` | **Medium** | Подтверждено |
| **EVT-1** | Безопасность / Изоляция | Асимметрия изоляции пространств имён: в `buildModuleEventRoutes` отсутствует проверка коллизий `shortName`, что позволяет сторонним модулям публиковать события в чужой домен событий при прямом вызове | `apps/api/src/module-events.ts:98-118` | **Low** | Подтверждено |
| **PERM-1** | Контракт / Спецификация | Ошибка `duplicate_permission` не содержит поля `field: 'permissions'`, нарушая единообразие формата деталей `ValidationError` | `apps/api/src/module-permissions.ts:106` | **Low** | Подтверждено |
| **PERM-2** | Надежность / Обработка | Блок `catch` проецирует любые внутренние исключения на `{ field: 'modules', reason: 'invalid_type' }` | `apps/api/src/module-permissions.ts:134-136` | **Info** | Подтверждено |
| **ENV-1** | Окружение / Сборка | `EACCES` при записи `tsconfig.tsbuildinfo` и `dist/` из-за прав учетной записи `agy3-codex` | `apps/api/tsconfig.tsbuildinfo` | **Info** | Подтверждено |

---

## 2. Деньги и количества (Money & Precision)

- **Статус:** Чисто.
- **Анализ реализации:**
  - В измененных файлах (`apps/api/src/module-permissions.ts`, `apps/api/tests/module-permissions.test.ts`, `apps/api/tests/module-events.test.ts`, `apps/api/tests/module-host.test.ts`) финансовые понятия, денежные единицы и операции над суммами отсутствуют.
  - Анализ использования чисел: числа используются исключительно для индексации массивов (`i`, `j`), вычисления позиций подстрок (`lastIndexOf`, `indexOf`), определения длин (`.length`) и детерминированного возврата значений функции компаратора сортировки (`-1`, `1`, `0`).
  - Операции `Number`, `parseFloat`, `toFixed`, деление или округление на денежном пути полностью отсутствуют.

---

## 3. Изоляция арендаторов, пространств имён, RLS, SQL и безопасность (Security)

### 3.1. Инвариант пространства имён прав (FND-API-11)
- **Корректность выделения короткого имени:**
  ```ts
  const lastDotIndex = rawModuleId.lastIndexOf('.');
  const shortName = rawModuleId.slice(lastDotIndex + 1);
  ```
  Поскольку `rawModuleId` валидируется регулярным выражением `MODULE_ID_RE = /^ru\.krona\.[a-z0-9]+(?:\.[a-z0-9]+)*$/`, наличие минимум двух точек гарантировано, `lastDotIndex` всегда неотрицателен, а `shortName` представляет собой непустую строку символов `[a-z0-9]+`.
- **Порядок проверок:**
  1. `seenModuleIds.has(rawModuleId)` — точный дубль модуля возвращает `duplicate_module_id`.
  2. `seenShortNames.has(shortName)` — разные модули с одинаковым последним сегментом возвращают `duplicate_short_name`.
  3. Проверка `duplicate_short_name` выполняется строго **до** валидации массива `permissions`. Это исключает маскирование коллизии имён случайными синтаксическими ошибками в правах второго модуля.
- **Безопасность прототипа (Prototype Safety):**
  Коллекция `seenShortNames` реализована через стандартный класс `new Set<string>()`. В отличие от обычных объектов `Record<string, ...>`, методы `Set.prototype.has` и `Set.prototype.add` не подвержены коллизиям с системными свойствами прототипа (`'toString'`, `'constructor'`, `'__proto__'`).

### 3.2. Изоляция арендаторов, RLS и SQL
- Компоненты работают исключительно in-memory в момент инициализации хоста модулей.
- Прямых SQL-запросов, обращений к БД и контекстам сессий арендаторов в диффе нет.
- Секреты или токены в кодовой базе не зафиксированы. Тестовые токены в `module-permissions.test.ts` и `module-events.test.ts` представляют собой синтетические маркеры для проверки неразглашения входных данных.

### 3.3. Отражение непроверенного ввода (Reflection of Untrusted Input)
- Все ошибки `ValidationError` во всех ветках оперируют исключительно константными строковыми литералами `{ field: '...', reason: '...' }`.
- Непроверенный пользовательский ввод (идентификаторы модулей, имена событий, токены) ни при каких условиях не интерполируется в тело ошибки, сообщение или детали валидации. В тестах подтверждено отсутствие отражения (`expect(detailsStr).not.toContain(...)`).

---

## 4. Локализация и системное окружение (i18n & Host Environment)

- **Отсутствие UI-строк:** Новые и измененные файлы содержат исключительно машинные коды протокола валидации (`duplicate_short_name`, `duplicate_emitter`, `permission_out_of_namespace` и т.д.).
- **Независимость от локали хоста:**
  Сортировка зарегистрированных прав в `buildModulePermissionRegistry` реализована строго через бинарное сравнение строк операторами `<` и `>`:
  ```ts
  registeredPermissions.sort((a, b) => {
    if (a.permission < b.permission) return -1;
    if (a.permission > b.permission) return 1;
    return 0;
  });
  ```
  Метод `String.prototype.localeCompare` и объект `Intl.Collator` не используются, что гарантирует одинаковый порядок сортировки независимо от переменных среды `LC_ALL`, `LANG` и региональных настроек ОС.
- **Независимость от часовых поясов:**
  В коде отсутствуют обращения к объектам `Date`, `Intl.DateTimeFormat` или системным часам хоста (`process.env.TZ`).

---

## 5. Надежность, архитектура и контракты (Detailed Findings)

### HOST-1. Маскирование ошибки `duplicate_emitter` и её недостижимость в `createModuleHost`

1. **Суть:**
   В функции `createModuleHost` (`apps/api/src/module-host.ts`) фазы валидации выполняются в следующем порядке:
   - Шаг 5 (строки 82–94): построение реестра прав `buildModulePermissionRegistry(permissionItems)`;
   - Шаг 6 (строки 96–107): построение таблицы маршрутов событий `buildModuleEventRoutes(eventItems)`.

   Согласно инварианту событийного контракта FND-API-7 (`apps/api/src/module-events.ts:111-118`), событие, объявляемое модулем в `eventsEmitted`, обязано начинаться с короткого имени модуля (`shortName`):
   ```ts
   const firstDotIndex = rawEvent.indexOf('.');
   const eventFirstSegment = rawEvent.slice(0, firstDotIndex);
   if (eventFirstSegment !== shortName) {
     return err(new ValidationError({ field: 'eventsEmitted', reason: 'event_out_of_namespace' }));
   }
   ```
   Следовательно, для того чтобы два разных модуля $M_1$ и $M_2$ попытались объявить одно и то же событие $E$ (что приводит к ошибке `duplicate_emitter`), их первые сегменты **обязаны совпадать**, а значит, $\text{shortName}(M_1) \equiv \text{shortName}(M_2)$.

   Однако после внедрения FND-API-11 вызов `buildModulePermissionRegistry` на Шаге 5 жестко блокирует любые модули с одинаковым `shortName` ошибкой `duplicate_short_name` (`apps/api/src/module-permissions.ts:74-76`).

   **Следствия:**
   1. До Шага 6 (`buildModuleEventRoutes`) модули с одинаковым `shortName` не доходят в принципе.
   2. Коллизия издателей `duplicate_emitter` на уровне `createModuleHost` стала **физически недостижимой** (dead branch).
   3. В `apps/api/tests/module-host.test.ts` (строка 700) в блоке `describe('createModuleHost event routing (FND-API-8)')` тест распространения ошибки событийной маршрутизации `duplicate_emitter` упал во время разработки. Тестер переименовал тест в `propagates duplicate_short_name error from permission registry when two modules share shortName (FND-API-11)` и стал проверять ошибку реестра прав вместо маршрутов событий. В результате в наборе интеграционных тестов `createModuleHost` исчезла проверка обработки событийной коллизии.

2. **Файл:строка:**
   - `apps/api/src/module-host.ts:82-95`
   - `apps/api/tests/module-host.test.ts:700-723`

3. **Сценарий отказа:**
   ```ts
   // Администратор регистрирует два модуля, публикующих одно событие:
   const mod1 = { id: 'ru.krona.orders', apiPrefix: '/api/v1/orders', eventsEmitted: ['orders.created'] };
   const mod2 = { id: 'ru.krona.gateway.orders', apiPrefix: '/api/v1/gw/orders', eventsEmitted: ['orders.created'] };

   const result = createModuleHost([mod1, mod2]);
   // Ожидание: ошибка событийной системы { field: 'eventsEmitted', reason: 'duplicate_emitter' }
   // Фактически: { field: 'moduleId', reason: 'duplicate_short_name' } (ошибка реестра прав)
   ```
   Ошибка шины событий полностью замаскирована ошибкой прав. Если в будущем модуль не объявляет прав (`permissions: []`), ошибка прав всё равно сработает раньше проверки событий.

4. **Уверенность:** Подтверждено.
5. **Severity:** **Medium**.
6. **Рекомендация:**
   Архитектурное решение должно быть явно зафиксировано ревьюером:
   - Либо признать, что `createModuleHost` защищен от коллизий событий на уровне реестра прав, и убрать имитацию проверки роутинга событий в блоке FND-API-8 в `module-host.test.ts`;
   - Либо упорядочить шаги валидации в `createModuleHost` так, чтобы общие контракты модулей валидировались в логической последовательности.

---

### EVT-1. Асимметрия изоляции пространств имён в `buildModuleEventRoutes`

1. **Суть:**
   Задача FND-API-11 устранила уязвимость, при которой модуль `ru.acme.staff` мог неправомерно занять или разделить пространство прав `staff.*` со штатным `ru.krona.staff`.
   Однако в шине событий `apps/api/src/module-events.ts` используется точно такое же вычисление пространства имён:
   ```ts
   const lastDotIndex = rawModuleId.lastIndexOf('.');
   const shortName = rawModuleId.slice(lastDotIndex + 1);
   ```
   При этом в `buildModuleEventRoutes` учет зарегистрированных `seenShortNames` **не ведется**.
   Если два разных модуля с одинаковым коротким именем (`ru.krona.orders` и `ru.acme.orders`) объявляют разные события:
   - `ru.krona.orders` объявляет `['orders.created']`;
   - `ru.acme.orders` объявляет `['orders.cancelled']`;
   то функция `buildModuleEventRoutes` считает эту конфигурацию абсолютно валидной (`ok`) и объединяет события в единый маршрутный реестр.
   Таким образом, сторонний модуль из постороннего DNS-домена получает возможность публиковать события в чужое пространство имён, размывая ответственность и подменяя источники событий платформы.

2. **Файл:строка:** `apps/api/src/module-events.ts:98-118`.

3. **Сценарий отказа:**
   ```ts
   import { buildModuleEventRoutes } from 'apps/api/src/module-events.js';

   const result = buildModuleEventRoutes([
     {
       moduleId: 'ru.krona.orders',
       eventsEmitted: ['orders.created'],
       eventsConsumed: [],
     },
     {
       moduleId: 'ru.acme.orders',
       eventsEmitted: ['orders.spoofed_payment'],
       eventsConsumed: [],
     },
   ]);

   // Результат: ok(...)
   // Модуль ru.acme.orders успешно зарегистрировал событие в пространстве штатного модуля orders!
   ```

4. **Уверенность:** Подтверждено.
5. **Severity:** **Low** (в рамках монолитного хоста `createModuleHost` это сдерживается проверкой в `buildModulePermissionRegistry`, однако при прямом использовании `buildModuleEventRoutes` в микросервисах или воркерах изоляция нарушается).
6. **Рекомендация:**
   Создать аналогичную задачу (например, `FND-API-12`) для добавления проверки `seenShortNames` с кодом ошибки `{ field: 'moduleId', reason: 'duplicate_short_name' }` в `apps/api/src/module-events.ts`.

---

### PERM-1. Неконсистентность структуры `ValidationError` для `duplicate_permission`

1. **Суть:**
   В строке 106 файла `apps/api/src/module-permissions.ts`:
   ```ts
   // Check duplicate permission
   if (seenPermissions.has(rawPerm)) {
     return err(new ValidationError({ reason: 'duplicate_permission' }));
   }
   ```
   В деталях ошибки отсутствует свойство `field: 'permissions'`, в то время как во всех остальных ошибках валидации прав поле `field` указано явно:
   - `{ field: 'permissions', reason: 'invalid_type' }`
   - `{ field: 'permissions', reason: 'invalid_permission' }`
   - `{ field: 'permissions', reason: 'permission_out_of_namespace' }`
   Клиентские обработчики ошибок, рассчитывающие на единую схему деталей валидации (`details.field`), получают `undefined`.

2. **Файл:строка:** `apps/api/src/module-permissions.ts:106`.

3. **Сценарий отказа:**
   ```ts
   const res = buildModulePermissionRegistry([
     { moduleId: 'ru.krona.staff', permissions: ['staff.read', 'staff.read'] }
   ]);
   if (!res.ok) {
     console.log(res.error.details.field); // -> undefined! Ожидалось 'permissions'
   }
   ```

4. **Уверенность:** Подтверждено.
5. **Severity:** **Low**.
6. **Рекомендация:**
   Привести структуру к единому контракту:
   `return err(new ValidationError({ field: 'permissions', reason: 'duplicate_permission' }));`
   (потребуется синхронное обновление тестов FND-API-3).

---

### PERM-2. Защитный `catch-all` проецирует любые исключения на `modules: invalid_type`

1. **Суть:**
   Вся функция `buildModulePermissionRegistry` обернута в блок `try/catch`:
   ```ts
   } catch {
     return err(new ValidationError({ field: 'modules', reason: 'invalid_type' }));
   }
   ```
   Если объект модуля содержит выбрасывающий геттер (например, `get moduleId() { throw new Error('fail'); }`), функция возвращает ошибку, сообщающую о неверном типе входного массива `modules`. Это исключает непредвиденные `throw`, но искажает диагностику истинной причины сбоя.
2. **Файл:строка:** `apps/api/src/module-permissions.ts:134-136`.
3. **Уверенность:** Подтверждено.
4. **Severity:** **Info**.

---

## 6. Регрессии и тесты (Testing & Vacuum Tests)

### 6.1. Анализ покрытия тестами
- **`apps/api/tests/module-permissions.test.ts`:** Добавлено 11 детализированных тестов в блоке `FND-API-11: Permission namespace short name collisions (duplicate_short_name)`. Покрыты:
  - Коллизии при совпадающих и несовпадающих правах;
  - Коллизии при пустом массиве прав (`permissions: []`);
  - Независимость от порядка регистрации модулей (прямой и обратный порядок);
  - Глубоко вложенные модули reverse-DNS (`ru.krona.deep.nested.sub.billing`);
  - Отсутствие отражения идентификаторов и имен в ошибке;
  - Приоритет проверки коллизии `shortName` перед проверкой синтаксиса прав второго модуля;
  - Сохранение штатной работы модулей с разными `shortName`;
  - Сохранение приоритета `duplicate_module_id` над `duplicate_short_name`.
- **`apps/api/tests/module-events.test.ts`:** Дополнены тесты для `buildModuleEventRoutes`, подтверждающие корректную обработку `duplicate_emitter` вне зависимости от порядка модулей и отсутствие отражения идентификаторов.
- **Общий прогон:** Все 134 тестовых файла кодовой базы (3855 тестов) успешно проходят.

### 6.2. Контроль вакуумных тестов
- В измененных файлах тестов полностью отсутствуют `it.skip`, `describe.skip`, `it.todo`, `it.fails`, `test.skip`.
- В тестах отсутствуют пустые блоки `try/catch` или проглоченные ошибки. Все ассерты проверяют `expect(isErr(result)).toBe(true)` с последующей валидацией типа ошибки `expect(result.error).toBeInstanceOf(ValidationError)` и строгим соответствием `details`.

---

## 7. Окружение и сборка (Environment & Build)

### ENV-1 (Info): Права доступа к артефактам компиляции TypeScript
- При запуске полной сборки проекта `npm run typecheck` (`tsc --build`) возникает ошибка `TS5033: Could not write file ... EACCES: permission denied` для файлов `tsconfig.tsbuildinfo` и директорий `dist/` в пакетах `packages/contracts`, `packages/db` и `apps/api`.
- Причина: файлы кэша компиляции были созданы под учетной записью предыдущего агента (`agy3-codex`).
- Проверка типов через `npx tsc --noEmit` и линтинг через `npx eslint .` проходят без единой ошибки (0 errors, 0 warnings).

---

## 8. Рекомендации для ревьюера

1. **HOST-1:** Рассмотреть необходимость исключения недостижимой ошибки `duplicate_emitter` из контракта `createModuleHost` либо задокументировать, что защита от коллизий событий обеспечивается на этапе проверки реестра прав.
2. **EVT-1:** Завести задачу на аналогичную защиту шины событий в `apps/api/src/module-events.ts` (`duplicate_short_name`), чтобы исключить коллизии доменов событий при прямом вызове `buildModuleEventRoutes`.
3. **PERM-1:** В плановом порядке добавить поле `field: 'permissions'` в ошибку `duplicate_permission` в `apps/api/src/module-permissions.ts`.
4. **ENV-1:** Сбросить права на файлы `tsconfig.tsbuildinfo` и директории `dist/` в рабочей среде хоста (`chmod -R g+w`).
