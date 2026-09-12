# Пост-мерж аудит: 206af77f (agy-analitiks)

- **Диапазон аудита:** `37cf5c4b00c60b76add4e74405b18633abfc0b7b..206af77fefc61388e1129800145a555ef7e1b163`
- **Короткий SHA:** `206af77f`
- **Merge commits в диапазоне:**
  - `695a15c` (#203) feat(api): matchModuleRoute (FND-API-1)
  - `206af77` (#204) feat(config): normalizeSettingsSchema (FND-CFG-1)
- **Затронутые файлы с кодом/контрактами:**
  - `apps/api/src/module-route.ts`
  - `apps/api/tests/module-route.test.ts`
  - `packages/config/src/index.ts`
  - `packages/config/src/settings-schema.ts`
  - `packages/config/tests/settings-schema.test.ts`
  - `agents/pair3/done/FND-API-1-match-module-route.md`
  - `agents/pair2/done/FND-CFG-1-normalize-settings-schema.md`
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-12

---

## 1. Резюме

В аудитном диапазоне влиты две фундаментальные задачи платформы (Foundation Build Plan §2):
1. **FND-API-1 (`apps/api`):** Чистая функция `matchModuleRoute` для определения модуля-владельца входящего маршрута по `apiPrefix` и статуса доступности (`enabled`).
2. **FND-CFG-1 (`packages/config`):** Функция валидации и нормализации дескрипторов схемы настроек модулей `normalizeSettingsSchema` (`settings.schema.json`) для построения UI настроек.

В ходе независимого анализа выявлены следующие замечания:
- **API-ROUTE-1 (Medium):** Пустой или пробельный `apiPrefix: ""` непреднамеренно нормализуется в корневой префикс `'/'` (`cleanPrefix`). Смонтированный модуль с пустым префиксом превращается в глобальный catch-all маршрутизатор; если он отключён (`enabled: false`), блокируются все неперехваченные запросы хоста (503 / `kind: 'disabled'`).
- **API-ROUTE-2 (Low / Robustness):** Несогласованное поведение при передаче относительного пути без ведущего слэша (`pathname`): для корневого модуля (`apiPrefix: '/'`) сопоставление срабатывает, а для всех остальных префиксов возвращается `kind: 'none'`.
- **CFG-SCHEMA-1 (Low):** Отсутствие проверки уникальности `options[].value` в полях типа `select` и `multiselect`.
- **CFG-SCHEMA-2 (Low / Robustness):** Сохранение концевых пробелов в идентификаторах `group.key` и `field.key`, позволяющее обходить проверку на дубликаты и создающее риски рассинхронизации при последующем доступе через dot-path.

По требованиям финансовой точности (bigint), изоляции тенантов, защите от инъекций и отсутствию reflected-ввода реализация чистая.

---

## 2. Деньги и количества (Money & Precision)

### Проверено, чисто:
- **Денежный путь в `apps/api`:** Функция `matchModuleRoute` занимается исключительно сопоставлением строковых префиксов URL и жизненного цикла модулей (`MountedModule.enabled`). Финансовые типы и вычисления отсутствуют.
- **Денежный путь в `packages/config`:** Тип `'money'` включён в перечень допустимых типов полей `FIELD_TYPES = ['text', 'integer', 'boolean', 'date', 'datetime', 'money', 'select', 'multiselect', 'json']`. Функция `normalizeSettingsSchema` выполняет валидацию метаданных схемы полей (дескриптора UI), не оперирует рантайм-значениями, не производит вычислений и не использует `number`/`parseFloat`/`toFixed` на денежном пути.

---

## 3. Маршрутизация модулей (`apps/api` / FND-API-1)

### API-ROUTE-1. Непреднамеренная нормализация пустого `apiPrefix` в корневой wildcard `'/'`
1. **Суть:** В функции `cleanPrefix` (строки 14–27 `apps/api/src/module-route.ts`):
   ```ts
   function cleanPrefix(raw: string): string {
     if (typeof raw !== 'string') {
       return '';
     }
     let p = raw.trim();
     if (!p.startsWith('/')) {
       p = '/' + p;
     }
     p = p.replace(/\/+$/, '');
     if (p === '') {
       p = '/';
     }
     return p;
   }
   ```
   Если `raw` является пустой строкой `""` или состоит только из пробелов `"   "`:
   - `p = raw.trim()` становится `""`.
   - `!p.startsWith('/')` истинно $\rightarrow$ `p` становится `"/"`.
   - `p.replace(/\/+$/, '')` обрезает концевой слэш $\rightarrow$ `p` снова `""`.
   - `if (p === '') p = '/'` возвращает `"/"`.
   
   В результате модуль, у которого `apiPrefix` задан пустым (например, если модуль не предоставляет HTTP API, или префикс не был указан), превращается в модуль, смонтированный в корень `'/'`.
2. **Файл:строка:** `apps/api/src/module-route.ts:18-26, 72-77, 94-96`.
3. **Сценарий отказа:**
   - В хост передаётся список смонтированных модулей, включающий модуль без HTTP-роутов, но временно отключённый администратором:
     ```ts
     const modules: MountedModule[] = [
       { id: 'ru.krona.audit-worker', apiPrefix: '', enabled: false },
       { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff', enabled: true },
     ];
     ```
   - Поступает запрос к любому системному эндпоинту или другому модулю, не попавшему под префикс `/api/v1/staff` (например, `/api/v1/auth/login`, `/health`, `/metrics`):
     ```ts
     const res = matchModuleRoute('/api/v1/auth/login', modules);
     ```
   - Модуль `ru.krona.audit-worker` нормализуется с префиксом `'/'`.
   - `matchPrefix('/api/v1/auth/login', '/')` возвращает `{ matched: true, rest: '/api/v1/auth/login' }`.
   - Так как других совпадений нет, `bestMatch` выбирает `ru.krona.audit-worker`.
   - Поскольку `enabled === false`, функция возвращает:
     ```ts
     ok({ kind: 'disabled', moduleId: 'ru.krona.audit-worker' })
     ```
   - Хост отвечает кодом `503 Service Unavailable` на все остальные запросы платформы, для которых нет более длинного префикса.
4. **Уверенность:** подтверждено.
5. **Severity:** Medium.
6. **Рекомендация:**
   В цикле проверки модулей отклонять пустые/пробельные префиксы или возвращать для них ошибку валидации:
   ```ts
   if (mod.apiPrefix.trim().length === 0) {
     return err(new ValidationError({ reason: 'invalid_prefix' }));
   }
   ```
   Либо в `cleanPrefix` возвращать `''`, если `raw.trim().length === 0`, и не монтировать такие модули в корень.

---

### API-ROUTE-2. Несогласованное сопоставление путей без ведущего слэша при корневом модуле
1. **Суть:** В функции `matchPrefix` для `prefix === '/'`:
   ```ts
   if (prefix === '/') {
     if (path === '/') {
       return { matched: true, rest: '' };
     }
     return { matched: true, rest: path };
   }
   ```
   В `matchModuleRoute` путь `pathname` проверяется только на непустую строку:
   ```ts
   if (typeof pathname !== 'string' || pathname.trim().length === 0) {
     return err(new ValidationError({ field: 'path', reason: 'invalid_path' }));
   }
   ```
   Если передан путь без ведущего слэша (например, `"health"` или `"v1/resource"`):
   - Для всех стандартных модулей (например, с префиксом `"/api/v1/staff"`) проверка `path.startsWith(prefix + '/')` вернёт `false`, результат — `kind: 'none'`.
   - Для модуля с корневым префиксом `prefix === '/'` условие сработает, и вернётся `kind: 'match', rest: 'health'`.
2. **Файл:строка:** `apps/api/src/module-route.ts:33-38, 56`.
3. **Сценарий отказа:**
   - Вызов `matchModuleRoute('api/v1/staff', [staffModule])` (префикс `"/api/v1/staff"`) возвращает `{ kind: 'none' }` (путь не сопоставлен).
   - Вызов `matchModuleRoute('api/v1/staff', [rootModule])` (префикс `"/"`) возвращает `{ kind: 'match', moduleId: 'root', rest: 'api/v1/staff' }`.
   Поведение роутера зависит от наличия корневого модуля в списке.
4. **Уверенность:** подтверждено.
5. **Severity:** Low.
6. **Рекомендация:** Добавить в `matchModuleRoute` проверку структуры `pathname`:
   ```ts
   if (!path.startsWith('/')) {
     return err(new ValidationError({ field: 'path', reason: 'invalid_path' }));
   }
   ```

---

## 4. Схема настроек модуля (`packages/config` / FND-CFG-1)

### CFG-SCHEMA-1. Отсутствие проверки уникальности `options[].value` в полях `select` / `multiselect`
1. **Суть:** В функции `normalizeSettingsSchema` валидируется структура массива `options`:
   ```ts
   for (const rawOpt of rawField.options) {
     if (
       !isPlainObject(rawOpt) ||
       !hasOwn(rawOpt, 'value') ||
       !isNonEmptyString(rawOpt.value) ||
       !hasOwn(rawOpt, 'label') ||
       !isNonEmptyString(rawOpt.label)
     ) {
       return err(new ValidationError({ field: 'options', reason: 'missing_options' }));
     }
     normalizedOptions.push({
       value: rawOpt.value,
       label: rawOpt.label,
     });
   }
   ```
   Проверка уникальности значений `value` среди элементов `options` отсутствует (в отличие от проверки уникальности ключей групп и полей).
2. **Файл:строка:** `packages/config/src/settings-schema.ts:165-181`.
3. **Сценарий отказа:**
   - Модуль передаёт в манифесте схему настроек с дублирующимся `value`:
     ```json
     {
       "key": "mode",
       "type": "select",
       "label": "Режим",
       "options": [
         { "value": "auto", "label": "Автоматический" },
         { "value": "auto", "label": "Авто (повтор)" }
       ]
     }
     ```
   - `normalizeSettingsSchema` признаёт схему валидной (`ok`).
   - При рендеринге интерфейса настроек (`apps/admin`) в компонентах выпадающего списка React генерирует предупреждение о коллизии ключей (`Encountered two children with the same key`), а выбор в UI становится неоднозначным.
4. **Уверенность:** подтверждено.
5. **Severity:** Low.
6. **Рекомендация:** Добавить `Set<string>` для значений опций поля:
   ```ts
   const seenOptionValues = new Set<string>();
   for (const rawOpt of rawField.options) {
     ...
     if (seenOptionValues.has(rawOpt.value)) {
       return err(new ValidationError({ field: 'options', reason: 'duplicate_option_value' }));
     }
     seenOptionValues.add(rawOpt.value);
   }
   ```

---

### CFG-SCHEMA-2. Сохранение ненормализованных пробелов в `group.key` и `field.key`
1. **Суть:** Предикат `isNonEmptyString` проверяет `val.trim().length > 0`, но сами ключи сохраняются без вызова `.trim()`:
   ```ts
   // packages/config/src/settings-schema.ts:96
   const groupKey = rawGroup.key;
   // packages/config/src/settings-schema.ts:129
   const fieldKey = rawField.key;
   ```
2. **Файл:строка:** `packages/config/src/settings-schema.ts:96, 129`.
3. **Сценарий отказа:**
   - Если входной JSON содержит ключи с концевыми пробелами:
     - Группа 1: `key: 'notifications'`.
     - Группа 2: `key: 'notifications '`.
   - `seenGroupKeys.has('notifications ')` возвращает `false`, проверка на дубликат обходится, обе группы попадают в итоговую схему.
   - При сохранении или чтении значений настроек через `getConfigPath(settings, 'notifications.channel')` доступ к полям с концевыми пробелами завершается неудачей (`undefined`), так как стандартные механизмы работы с путями не предполагают пробелов вокруг идентификаторов.
4. **Уверенность:** подтверждено.
5. **Severity:** Low.
6. **Рекомендация:** Либо нормализовать ключи через `.trim()`, либо добавить строгую валидацию формата идентификатора ключей (например, `/^[a-z0-9_]+$/`).

---

## 5. Изоляция арендаторов, RLS, SQL и безопасность (Security)

### Проверено, чисто:
- **Изоляция арендаторов / RLS:** В изменённых файлах нет обращений к базе данных, контексту арендаторов (`TenantContext`) или хранилищам данных.
- **SQL Injection:** SQL-запросы в диффе отсутствуют.
- **Отражение непроверенного ввода / XSS:**
  - В `matchModuleRoute` все возвращаемые ошибки используют статичные литералы: `{ field: 'path', reason: 'invalid_path' }` и `{ reason: 'duplicate_prefix' }`. Входные строки в детали ошибок не подмешиваются (проверено тестом со строкой `<script>alert("xss")</script>`).
  - В `normalizeSettingsSchema` все ошибки используют статичные коды (`invalid_type`, `invalid_group`, `invalid_field`, `invalid_field_type`, `duplicate_group_key`, `duplicate_field_key`, `missing_options`). Сырой ввод пользователя нигде не отражается.
- **Безопасность прототипов (Prototype Safety):**
  - Чтение свойств входных объектов везде защищено вспомогательной функцией `hasOwn` (`Object.prototype.hasOwnProperty.call(obj, prop)`).
  - Свойства из прототипной цепочки игнорируются, объекты с `Object.create(null)` и объекты с переопределённым `hasOwnProperty` обрабатываются корректно.
  - Накопление ключей для проверки уникальности производится в структурах `Set<string>`, защищённых от prototype pollution.
- **Изоляция сервер/браузер (Module Boundaries):**
  - Файл `packages/config/src/settings-schema.ts` импортирует `@krona/core` и помечен комментарием `/* eslint-disable boundaries/dependencies */`.
  - Модуль экспортирован строго в серверном входном файле `packages/config/src/index.ts`. В браузерной точке входа `packages/config/src/index.browser.ts` экспорт отсутствует.
  - Тест архитектурных границ `tests/boundaries.test.ts` полностью зелёный.
- **Секреты:** Секреты, токены или учётные данные в диффе отсутствуют.

---

## 6. Локализация и системное окружение (i18n & Host Environment)

### Проверено, чисто:
- **Локализация:** Коды ошибок ядра и API используют исключительно нейтральные машинные идентификаторы на английском языке (согласно архитектурному каталогу ошибок). Пользовательские строки в ядро и конфигурационный движок не добавлялись.
- **Зависимость от хоста:** Вычисления не зависят от локали сервера, системного часового пояса (`process.env.TZ`) или вызовов системного времени (`Date.now()`). Функции являются детерминированными и чистыми.

---

## 7. Регрессии и тесты (Testing & Vacuum Tests)

### Проверено:
- **Статический анализ и компиляция:**
  - `npm run lint` — 0 ошибок (ESLint зелёный по всему монорепозиторию).
  - `npm run typecheck` — 0 ошибок компиляции TypeScript во всех проектах.
  - `npm run build` — все 15 пакетов собраны успешно.
- **Тестовое покрытие:**
  - `apps/api/tests/module-route.test.ts`: 29 тестов, все проходят успешно. Покрыты контракты `Result`, сопоставление по префиксу, точное совпадение, сегментные границы, отключённые модули, выбор самого специфичного префикса, проверка на дубликаты.
  - `packages/config/tests/settings-schema.test.ts`: 41 тест, все проходят успешно. Детально проверены все 7 требований спецификации FND-CFG-1, включая все 9 типов полей, иммутабельность, отбрасывание лишних ключей и prototype-safety.
  - Общий прогон Vitest: 106 тестовых файлов прошли успешно, 2456 тестов зелёные. Единственный пропущенный тест (`orders on PostgreSQL with RLS`) находится в `tests/orders-pg.test.ts` и пропускается штатно при отсутствии запущенного инстанса PostgreSQL.
- **Вакуумные тесты:**
  - В новых тестовых файлах отсутствуют заглушки, проглоченные исключения, конструкции `it.skip`, `describe.skip`, `it.todo` или `it.fails`.
  - Все тесты содержат строгие ассерты (`toBe`, `toEqual`, `toMatchObject`).

---

## 8. Сводная таблица находок

| ID | Область | Суть находки | Файл:строка | Severity | Уверенность |
|---|---|---|---|---|---|
| **API-ROUTE-1** | Маршрутизация / Отказоустойчивость | Пустой `apiPrefix: ""` превращается в `'/'` в `cleanPrefix`, перехватывая все запросы платформы | `apps/api/src/module-route.ts:18-26, 72-77, 94-96` | **Medium** | Подтверждено |
| **API-ROUTE-2** | Маршрутизация / Робастность | Пути без ведущего слэша матчатся при корневом модуле (`'/'`), но игнорируются остальными | `apps/api/src/module-route.ts:33-38, 56` | **Low** | Подтверждено |
| **CFG-SCHEMA-1** | Конфигурация / UI | Отсутствие валидации уникальности `options[].value` в полях `select` / `multiselect` | `packages/config/src/settings-schema.ts:165-181` | **Low** | Подтверждено |
| **CFG-SCHEMA-2** | Конфигурация / Надежность | Необрезанные концевые пробелы в `group.key` и `field.key` обходят проверку дубликатов | `packages/config/src/settings-schema.ts:96, 129` | **Low** | Подтверждено |
