# Пост-мерж аудит: 1cfbe899 (agy-analitiks)

- **Диапазон аудита:** `15f02b5389e3aa2fe0dc15756239c17df8147843..1cfbe8994aff2ce38879e4cecf828f0d7a017409`
- **Короткий SHA:** `1cfbe899`
- **Merge commits в диапазоне:**
  - `346fc2f` (#211) Merge pull request 'feat(api): buildModuleMountTable (FND-API-2)' from pair3/module-mount into main
  - `9afc0ea` (#212) Merge pull request 'chore(agents): раздать pair-2 задачу FND-CFG-3 (diffSettingsValues)' from dispatch/cfg3 into main
  - `06005fe` (#213) Merge pull request 'chore(agents): раздать pair-3 задачу FND-API-3 (реестр прав модулей)' from dispatch/api3 into main
  - `1cfbe89` (#214) Merge pull request 'fix(cron): вызывать agy через прокси (гео-блок Google на вызове модели)' from fix/agy-proxy-passthrough into main
- **Затронутые файлы с кодом/контрактами:**
  - `apps/api/src/module-mount.ts` (реализация `buildModuleMountTable`)
  - `apps/api/tests/module-mount.test.ts` (модульные тесты `buildModuleMountTable`)
  - `agents/audit/cron/analyst-tick.sh` (проброс прокси для аналитика)
  - `agents/pair/cron/pair-coder-tick.sh` (проброс прокси для кодера)
  - `agents/pair/cron/pair-tester-tick.sh` (проброс прокси для тестера)
  - `agents/pair3/done/FND-API-2-build-module-mount-table.md` (отчёты кодера и тестера)
  - `agents/pair2/coder-inbox/FND-CFG-3-diff-settings-values.md` (задание FND-CFG-3)
  - `agents/pair3/coder-inbox/FND-API-3-build-module-permission-registry.md` (задание FND-API-3)
  - `VALIDATION-REPORT.md` (счётчик документов)
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-13

---

## 1. Резюме

В аудитном диапазоне `15f02b53..1cfbe899` влиты следующие ключевые изменения:
1. **FND-API-2 (`apps/api/src/module-mount.ts`)**: Реализация функции построения и валидации реестра смонтированных модулей `buildModuleMountTable` на базе контрактов `Result` и `ValidationError` из `@krona/core`. Функция валидирует reverse-DNS идентификаторы модулей, нормализует пути `apiPrefix`, дедуплицирует модули, выполняет устойчивую детерминированную сортировку по длине префикса (longest-prefix first) и гарантирует иммутабельность через `Object.freeze`.
2. **Крон-скрипты агентов (`agents/*/cron/*.sh`)**: Добавлен прозрачный экспорт настроек прокси (`http_proxy`, `https_proxy`, `HTTP_PROXY`, `HTTPS_PROXY`, `no_proxy`, `NO_PROXY`) для предотвращения гео-блокировки вызовов Google API моделями агентов (`FAILED_PRECONDITION: User location is not supported`).
3. **Диспетчеризация задач**: Зафиксированы задания фундамента FND-CFG-3 и FND-API-3.

По результатам детального рассуждения и проверки граничных условий выявлены следующие дефекты и риски:

1. **API-MOUNT-1 (Low / Неполная валидация контракта):** Отсутствие валидации допустимых символов и сегментов в `apiPrefix`. Функция `buildModuleMountTable` выполняет только `trim()`, удаление хвостовых слэшей и нормализацию ведущего слэша. При этом не проверяются допустимые символы URL-пути: принимаются query-параметры (`?`), фрагменты (`#`), относительные переходы (`..`), внутренние множественные слэши (`//`), пробелы и управляющие символы. При последующей маршрутизации запросов в `matchModuleRoute` (`apps/api/src/module-route.ts`), работающей по точному совпадению `startsWith`, такие модули становятся **полностью и молчаливо недостижимыми** для реальных HTTP-запросов.
2. **API-MOUNT-2 (Low / Вакуумное тестирование):** Полное отсутствие тестов на отказ при невалидном типе поля `enabled`. В `module-mount.ts:82-84` реализована ветка `typeof rawEnabled !== 'boolean' -> err(field: 'enabled', reason: 'invalid_type')`. Однако в `apps/api/tests/module-mount.test.ts` (строки 240–280) протестированы только позитивные значения (`true`, `false`, `undefined`, пропуск). Значения `null`, числа (`1`, `0`), строки (`'true'`) не проверены тестами, создавая риск незамеченной регрессии при рефакторинге.
3. **API-MOUNT-3 (Low / Маскирование ошибок):** Вакуумное маскирование исключений в верхнеуровневом блоке `catch`. Любая непредвиденная ошибка времени выполнения в `module-mount.ts:117-119` безусловно возвращает `{ field: 'modules', reason: 'invalid_type' }`, вводя вызывающий код в заблуждение, будто передан не массив, даже если сбой произошел внутри логики сортировки или доступа к элементам.
4. **API-MOUNT-4 (Info / Архитектурный дрифт экспортов):** Функция `buildModuleMountTable` и интерфейс `ModuleMountTable` (а также ранее созданная функция `matchModuleRoute`) не экспортированы из корневой точки входа `@krona/api` (`apps/api/src/index.ts`). Из-за строгой декларации `"exports": { ".": ... }` в `apps/api/package.json` внешний импорт этих фундаментальных функций за пределами `apps/api` невозможен.
5. **CRON-PROXY-1 (Info / Зависимость окружения):** В крон-скриптах дефолтный адрес `KRONA_PROXY` установлен в `http://127.0.0.1:10818`, а список `no_proxy` не включает внутренний хост `git.ochenstarik.ru`. В текущей конфигурации git работает по протоколу SSH (порт 2222), поэтому не аффектится HTTP-прокси, однако при обращении к внутренним HTTP-сервисам требуется явная настройка `KRONA_NO_PROXY`.

Критерии безопасности (деньги/количества, SQL, изоляция тенантов, отсутствие секретов, независимость от локали хоста) соблюдены полностью.

---

## 2. Деньги и количества (Money & Precision)

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. В изменённых модулях (`apps/api/src/module-mount.ts`, крон-скриптах и заданиях) финансовые расчёты, денежные единицы и операции округления **полностью отсутствуют**.
  2. Единственная математическая операция в коде — вычисление разницы длин строковых префиксов:
     ```ts
     const lenDiff = b.apiPrefix.length - a.apiPrefix.length;
     ```
     Операция выполняется строго над целыми положительными числами (длинами строк) и используется исключительно для сортировки элементов массива.
  3. Никаких вызовов `Number()`, `parseFloat()`, `parseInt()`, `.toFixed()` на денежном пути не используется.

---

## 3. Безопасность, изоляция арендаторов, SQL и секреты

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. **Секреты в диффе:** Проверены все изменённые файлы. Секреты, приватные ключи, токены и пароли отсутствуют. Значения прокси `http://127.0.0.1:10818` указывают на локальный адрес без учетных данных.
  2. **SQL-инъекции и RLS:** В модуле `module-mount.ts` отсутствует взаимодействие с базами данных, SQL-клиентами или шиной событий. Это изолированная детерминированная функция в памяти.
  3. **Отражение непроверенного ввода (Untrusted Input Reflection):**
     Тщательно проверены все возвращаемые ошибки `ValidationError`:
     - `field: 'modules', reason: 'invalid_type'` (строки 18, 118);
     - `field: 'id', reason: 'invalid_id'` (строки 36, 41, 45);
     - `reason: 'duplicate_module_id'` (строка 50);
     - `field: 'apiPrefix', reason: 'invalid_prefix'` (строки 55, 59, 63, 68);
     - `reason: 'duplicate_prefix'` (строка 74);
     - `field: 'enabled', reason: 'invalid_type'` (строка 83).
     Ни в одном сценарии пользовательский сырой ввод не конкатенируется в `message` или `details`. Данное поведение дополнительно подтверждено тестом с передачей секретного токена в `id` (`does not leak raw sensitive values into error details`).
  4. **Иммутабельность и Prototype Safety:**
     - Проверка свойств входных объектов производится через безопасный хелпер `hasOwn` (`Object.prototype.hasOwnProperty.call(obj, prop)`), что исключает чтение унаследованных свойств из прототипа (покрыто тестами `Object.create(null)` и прототипного загрязнения).
     - Посторонние поля входных элементов (токены, метаданные, сторонние флаги) полностью отсекаются: в результирующий объект включаются только `{ id, apiPrefix, enabled }`.
     - Все сформированные объекты модулей и результирующий контейнер таблицы заморожены через `Object.freeze`.

---

## 4. Локализация и окружение (i18n & Environment)

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. **Независимость от системной локали:**
     Сортировка модулей при одинаковой длине `apiPrefix` выполнена строго через операторы прямого сравнения символов:
     ```ts
     if (a.id < b.id) return -1;
     if (a.id > b.id) return 1;
     return 0;
     ```
     Вызовы `String.prototype.localeCompare`, зависящие от локали операционной системы сервера, отсутствуют. Сортировка детерминирована и основана на UTF-16 code units.
  2. **Коды ошибок:** Применяются исключительно машиночитаемые токены (`invalid_id`, `duplicate_module_id`, `invalid_prefix`, `duplicate_prefix`, `invalid_type`). Пользовательские UI-строки не формируются.
  3. **Зависимость от часовых поясов:** В коде отсутствуют операции с датами и временем.

---

## 5. Регрессии и вакуумные тесты (Vacuum Tests & Coverage)

- **Статус:** Замечания по охвату граничных условий (см. детальные находки).
- **Анализ:**
  1. **Отсутствие пропущенных тестов:** В `apps/api/tests/module-mount.test.ts` полностью отсутствуют маркеры `skip`, `todo`, `it.fails`, `xit`, `xdescribe`. Все 87 модульных тестов активны и выполняются успешно.
  2. **Пробел тестирования типа `enabled`:** Тестовый файл содержит 4 теста на свойство `enabled`, но все они проверяют исключительно валидные значения. Ветка генерации ошибки `field: 'enabled', reason: 'invalid_type'` не покрыта ни одним тестом (дефект API-MOUNT-2).
  3. **Глобальные проверки репозитория:**
     - `tsc --build` — 0 ошибок.
     - `eslint .` — 0 ошибок.
     - `vitest run tests/boundaries.test.ts` — 4/4 passed (архитектурные границы монорепозитория соблюдены).
     - `redocly lint api/openapi.yaml` — спецификация API валидна.

---

## 6. Детальные находки

### API-MOUNT-1. Отсутствие валидации допустимых символов и сегментов в `apiPrefix`

- **Файл:** [`apps/api/src/module-mount.ts:61-70`](file:///srv/projects/wt-analyst-agy-analitiks/apps/api/src/module-mount.ts#L61-L70)
- **Severity:** Low
- **Уверенность:** Подтверждено

1. **Суть:**
   Нормализация `apiPrefix` в модуле `module-mount.ts` реализована следующим образом:
   ```ts
   const trimmed = rawPrefix.trim();
   if (trimmed.length === 0 || !trimmed.startsWith('/')) {
     return err(new ValidationError({ field: 'apiPrefix', reason: 'invalid_prefix' }));
   }
   const stripped = trimmed.replace(/\/+$/, '');
   const cleanBody = stripped.replace(/^\/+/, '');
   if (cleanBody.length === 0) {
     return err(new ValidationError({ field: 'apiPrefix', reason: 'invalid_prefix' }));
   }
   const normalizedPrefix = '/' + cleanBody;
   ```
   В отличие от строгой валидации `id` по регулярному выражению `MODULE_ID_RE = /^ru\.krona\.[a-z0-9]+(?:\.[a-z0-9]+)*$/`, поле `apiPrefix` проверяется исключительно на то, что это непустая строка, начинающаяся со слэша.
   В результате функция признает валидными и возвращает `ok` для префиксов следующего вида:
   - Префиксы с параметрами запроса или фрагментами: `'/api/v1/staff?tenant=1'`, `'/api/v1/billing#section'`.
   - Префиксы с directory traversal: `'/api/v1/../admin'`.
   - Префиксы со множественными слэшами в середине: `'/api//v1///staff'`.
   - Префиксы с пробелами и спецсимволами: `'/api/v1/staff hr'`, `'/api/v1/staff\0admin'`.

2. **Сценарий отказа (Тихая недостижимость роутов модуля):**
   - **Контекст:** Таблица монтирования модулей создается при инициализации сервера и передается в маршрутизатор `matchModuleRoute` (`apps/api/src/module-route.ts`).
   - **Действие:** Модуль регистрируется с префиксом:
     ```ts
     buildModuleMountTable([
       { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff?v=1' }
     ]);
     ```
     Функция `buildModuleMountTable` возвращает статус `ok`.
   - **Маршрутизация:** При поступлении реального входящего HTTP-запроса `GET /api/v1/staff/employees` сервер извлекает `pathname = '/api/v1/staff/employees'`.
   - **Сбой:** Функция `matchModuleRoute` проверяет соответствие:
     ```ts
     if (path === prefix || path.startsWith(prefix + '/'))
     ```
     Поскольку `prefix` содержит `'?v=1'`, условие `'/api/v1/staff/employees'.startsWith('/api/v1/staff?v=1/')` **никогда не будет истинным**.
   - **Результат:** Модуль числится успешно смонтированным, но все его эндпоинты становятся недостижимыми (сервер возвращает 404/none).

3. **Рекомендация:**
   Добавить проверку формата `apiPrefix` по регулярному выражению допустимых сегментов URL-пути (например, `/^\/[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)*$/`), запретив пробелы, `..`, query-строки и управляющие символы.

---

### API-MOUNT-2. Вакуумное тестирование — отсутствие тестов на невалидный тип `enabled`

- **Файл:** [`apps/api/src/module-mount.ts:82-84`](file:///srv/projects/wt-analyst-agy-analitiks/apps/api/src/module-mount.ts#L82-L84), [`apps/api/tests/module-mount.test.ts:240-280`](file:///srv/projects/wt-analyst-agy-analitiks/apps/api/tests/module-mount.test.ts#L240-L280)
- **Severity:** Low
- **Уверенность:** Подтверждено

1. **Суть:**
   В файле реализации присутствует явная логика валидации типа `enabled`:
   ```ts
   if (rawEnabled !== undefined) {
     if (typeof rawEnabled !== 'boolean') {
       return err(new ValidationError({ field: 'enabled', reason: 'invalid_type' }));
     }
     enabled = rawEnabled;
   }
   ```
   В то же время в тестовом наборе `apps/api/tests/module-mount.test.ts` блок `describe('Requirement 2: enabled property handling')` проверяет только 4 сценария:
   - `defaults enabled to true when not provided`
   - `defaults enabled to true when explicitly undefined`
   - `preserves enabled: true`
   - `preserves enabled: false`
   Ни одного теста на отклонение не-boolean значений (`null`, `1`, `0`, `'true'`, `{}`, `[]`) нет.

2. **Сценарий отказа:**
   Если в ходе будущего рефакторинга разработчик случайно заменит строгую проверку на приведение типов:
   ```ts
   enabled = Boolean(rawEnabled);
   ```
   или сделает ошибочный fallback для `null`:
   ```ts
   enabled = rawEnabled === null ? false : rawEnabled;
   ```
   все существующие 87 тестов продолжат успешно проходить, а контракт ошибок `err(field: 'enabled', reason: 'invalid_type')` будет нарушен в рантайме при получении невалидных манифестов.

3. **Рекомендация:**
   Добавить в `apps/api/tests/module-mount.test.ts` параметризованный тест:
   ```ts
   it.each([null, 1, 0, 'true', 'false', {}, []])(
     'returns err(field: "enabled", reason: "invalid_type") for non-boolean enabled: %s',
     (badEnabled) => {
       const result = buildModuleMountTable([
         { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff', enabled: badEnabled },
       ]);
       expect(isErr(result)).toBe(true);
       if (!result.ok) {
         expect(result.error.details).toMatchObject({
           field: 'enabled',
           reason: 'invalid_type',
         });
       }
     },
   );
   ```

---

### API-MOUNT-3. Вакуумное маскирование исключений в верхнеуровневом блоке catch

- **Файл:** [`apps/api/src/module-mount.ts:117-119`](file:///srv/projects/wt-analyst-agy-analitiks/apps/api/src/module-mount.ts#L117-L119)
- **Severity:** Low
- **Уверенность:** Подтверждено

1. **Суть:**
   Тело функции полностью обернуто в широкий блок `try..catch`:
   ```ts
   export function buildModuleMountTable(input: unknown): Result<ModuleMountTable, ValidationError> {
     try {
       ...
     } catch {
       return err(new ValidationError({ field: 'modules', reason: 'invalid_type' }));
     }
   }
   ```
   Перехват любого неожиданного исключения маскируется под ошибку `{ field: 'modules', reason: 'invalid_type' }`. Это ложно указывает на то, что входной параметр `input` не являлся массивом, даже если `input` был корректным массивом, но сбой произошел в глубине логики (например, бросок ошибки из нестандартного геттера объекта, сбой при сортировке или исчерпание ресурсов).

2. **Рекомендация:**
   Дифференцировать перехват ошибок либо избегать широкого `try..catch` вокруг всей функции, полагаясь на строгую защитную проверку типов и свойств без сокрытия непредвиденных программных исключений.

---

### API-MOUNT-4. Отсутствие экспорта `buildModuleMountTable` в публичной точке входа `@krona/api`

- **Файл:** [`apps/api/src/index.ts`](file:///srv/projects/wt-analyst-agy-analitiks/apps/api/src/index.ts), [`apps/api/package.json:8-13`](file:///srv/projects/wt-analyst-agy-analitiks/apps/api/package.json#L8-L13)
- **Severity:** Info
- **Уверенность:** Подтверждено

1. **Суть:**
   В `apps/api/package.json` зафиксирован единственный публичный экспорт:
   ```json
   "exports": {
     ".": {
       "import": "./src/index.ts",
       "types": "./src/index.ts"
     }
   }
   ```
   В файле `apps/api/src/index.ts` реэкспортируются сервисы, утилиты и типы, однако функции `buildModuleMountTable` и `matchModuleRoute`, а также интерфейсы `ModuleMountTable`, `MountedModule` отсутствуют.
   Любой внешний потребитель монорепозитория, пытающийся использовать реестр монтирования модулей:
   ```ts
   import { buildModuleMountTable } from '@krona/api';
   ```
   получит ошибку компилятора TypeScript `Module '@krona/api' has no exported member 'buildModuleMountTable'`. Импорт через подпуть `@krona/api/module-mount.js` также невозможен из-за закрытой секции `exports`.

2. **Рекомендация:**
   Добавить реэкспорт `buildModuleMountTable`, `ModuleMountTable`, `matchModuleRoute`, `MountedModule`, `ModuleRouteMatch` в `apps/api/src/index.ts`.

---

### CRON-PROXY-1. Настройка прокси по умолчанию и отсутствие внутренних хостов в `no_proxy`

- **Файл:** [`agents/audit/cron/analyst-tick.sh:16-22`](file:///srv/projects/wt-analyst-agy-analitiks/agents/audit/cron/analyst-tick.sh#L16-L22), [`agents/pair/cron/pair-coder-tick.sh:16-22`](file:///srv/projects/wt-analyst-agy-analitiks/agents/pair/cron/pair-coder-tick.sh#L16-L22), [`agents/pair/cron/pair-tester-tick.sh:16-22`](file:///srv/projects/wt-analyst-agy-analitiks/agents/pair/cron/pair-tester-tick.sh#L16-L22)
- **Severity:** Info
- **Уверенность:** Подтверждено

1. **Суть:**
   В крон-скриптах реализован блок проброса прокси:
   ```bash
   KRONA_PROXY="${KRONA_PROXY-http://127.0.0.1:10818}"
   if [ -n "$KRONA_PROXY" ]; then
     no_proxy="${KRONA_NO_PROXY:-localhost,127.0.0.1,::1,192.168.1.0/24}"
     export http_proxy="$KRONA_PROXY" https_proxy="$KRONA_PROXY"
     export HTTP_PROXY="$KRONA_PROXY" HTTPS_PROXY="$KRONA_PROXY"
     export no_proxy NO_PROXY="$no_proxy"
   fi
   ```
   - При пустом `KRONA_PROXY=""` прокси корректно отключается (`[ -n "$KRONA_PROXY" ]` дает `false`).
   - Если переменная `KRONA_PROXY` не задана, по умолчанию используется `http://127.0.0.1:10818`. В средах без локального прокси это вызовет ошибку соединения для любых HTTP-запросов подсистем.
   - Список `no_proxy` не содержит доменное имя внутреннего git-сервера `git.ochenstarik.ru`. В настоящий момент git обращается через SSH (порт 2222), но при наличии HTTPS-запросов к внутренней инфраструктуре они будут перенаправлены в прокси.

2. **Рекомендация:**
   Добавить внутренний домен `git.ochenstarik.ru` (и при необходимости `.local`, `.internal`) в значение по умолчанию переменной `no_proxy`.

---

## 7. Сводная таблица находок

| ID | Название | Файл:Строка | Severity | Уверенность |
|---|---|---|---|---|
| `API-MOUNT-1` | Отсутствие валидации допустимых символов/сегментов в `apiPrefix` | `apps/api/src/module-mount.ts:61-70` | Low | Подтверждено |
| `API-MOUNT-2` | Вакуумное тестирование: нет тестов на невалидный тип `enabled` | `apps/api/src/module-mount.ts:82-84`<br>`apps/api/tests/module-mount.test.ts:240-280` | Low | Подтверждено |
| `API-MOUNT-3` | Вакуумное маскирование внутренних исключений в блоке `catch` | `apps/api/src/module-mount.ts:117-119` | Low | Подтверждено |
| `API-MOUNT-4` | Отсутствие публичного экспорта функций монтирования в `@krona/api` | `apps/api/src/index.ts`<br>`apps/api/package.json:8-13` | Info | Подтверждено |
| `CRON-PROXY-1` | Настройка дефолтного прокси и отсутствие внутренних хостов в `no_proxy` | `agents/audit/cron/analyst-tick.sh:16-22` | Info | Подтверждено |

---

## 8. Сдача работы

- **Отчёт подготовлен:** `agents/agy-analitiks/done/audit-1cfbe899.md` (валидный UTF-8).
- **Код приложения:** НЕ изменялся.
- **Ветка:** `agy-analitiks/audit-1cfbe899` отправляется в репозиторий (`git push -u origin HEAD`).
- **PR:** Не открывается в соответствии с регламентом (ветка забирается ревьюером).
