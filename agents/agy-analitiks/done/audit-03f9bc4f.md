# Пост-мерж аудит: 03f9bc4f (agy-analitiks)

- **Диапазон аудита:** `fd36041def122ef07607e00010a14f4ba929828e..03f9bc4f0fecbc33086277a5cb616f7bf14be746`
- **Короткий SHA:** `03f9bc4f`
- **Merge commit:** `03f9bc4` Merge pull request 'feat(config): migrateSettingsValues (FND-CFG-7)' (#259) from pair2/settings-migrate into main
- **Затронутые файлы:**
  - `packages/config/src/settings-migrate.ts` (новый файл, 237 строк)
  - `packages/config/src/index.ts` (экспорт `migrateSettingsValues`, `SettingsMigration`, `SettingsMigrationConflict`)
  - `packages/config/tests/settings-migrate.test.ts` (новый файл тестов, 1125 строк, 30 тестов)
  - `VALIDATION-REPORT.md` (обновление счетчика markdown-файлов)
  - `agents/pair2/done/FND-CFG-7-settings-migrate.md` (отчёт и спецификация задачи)
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-14

---

## 1. Резюме

В аудитный диапазон `fd36041d..03f9bc4f` вошел PR #259 (задача **FND-CFG-7**, полоса `pair2`), реализующий функцию `migrateSettingsValues` для безопасного переноса сохраненных значений конфигурации модуля на новую нормализованную схему (`NormalizedSettingsSchema`).

### Ключевые результаты проверки:
1. **Деньги и количества (Money & Precision):** **Чисто.** Поля типа `money` переносятся строго байт-в-байт в виде строковых минорных единиц без вычислений с плавающей точкой (`Number`, `parseFloat`, `toFixed`, `parseInt`, деления/умножения нет). Дефолтные значения извлекаются из `extractSettingsDefaults` как `'0'`. Покрытие включает проверку 36-значных сумм, превышающих `Number.MAX_SAFE_INTEGER`.
2. **Безопасность, RLS, SQL, секреты, отражение ввода:** **Чисто.** Изменения затрагивают сугубо in-memory логику конфигурации, SQL-запросы отсутствуют. Секретов в диффе нет. Prototype-safety соблюдена через `hasOwn` (`Object.prototype.hasOwnProperty.call`) и `isPlainObject`. Ошибки возвращают статические литералы `{ field, reason }`, сырые входные значения не отражаются.
3. **Локали и часовые пояса:** **Чисто.** Сортировка массивов и ключей (`carried`, `dropped`, `defaulted`, `conflicts`, `values`) выполнена детерминированно через операторы `<` и `>` в функции `compareStrings` без использования `localeCompare` или `Intl.Collator`. Зависимости от системных часов хоста отсутствуют.
4. **Качество тестов и логика миграции:** Обнаружен **вакуумный тест** `catches accessor errors gracefully without throwing` (тестировалось несуществующее в схеме свойство `title`, из-за чего геттер не вызывался, функция возвращала `ok`, а вакуумный ассерт `expect(res).toBeDefined()` скрывал неработоспособность проверки), а также **две контрактно-логические ошибки**:
   - Некорректный перенос пустой строки `''` для необязательных полей `select` в обход конфликта `options_narrowed` из-за избыточного условия `&& oldVal !== ''`.
   - Добавление новых обязательных полей без дефолта в список `defaulted`, при фактическом отсутствии значения в результирующем объекте `values` и отсутствии предупреждения в `conflicts`.

---

### Сводная таблица находок:

| ID | Категория | Суть | Файл:строка | Severity | Уверенность |
|---|---|---|---|:---:|:---:|
| **SELECT-EMPTY-STRING-BYPASS** | Логика / Контракт | Избыточный guard `&& oldVal !== ''` в проверке `select` пропускает пустую строку в `carried`, оставляя невалидное значение в `values` вместо регистрации `options_narrowed` | [`settings-migrate.ts:138`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-migrate.ts#L138) | **Medium** | Подтверждено |
| **NEW-REQUIRED-DEFAULTED-HOLE** | Контракт / Спецификация | Новые обязательные поля без дефолта (`text`, `date`, `datetime`) помечаются как `defaulted`, но отсутствуют в `values` и не попадают в `conflicts` | [`settings-migrate.ts:113-118`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-migrate.ts#L113-L118) | **Medium** | Подтверждено |
| **TEST-VACUUM-ACCESSOR** | Тесты / Вакуумные проверки | Тест на исключение в аксессоре обращается к несуществующему полю `title` вместо `app_title`; функция возвращает `ok`, а `expect(res).toBeDefined()` маскирует непроверенную ветку | [`settings-migrate.test.ts:997-1007`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/tests/settings-migrate.test.ts#L997-L1007) | **Medium** | Подтверждено |
| **UNSET-FIELD-REPORTED-AS-DEFAULTED** | Контракт / Семантика | Поля, присутствующие в обеих схемах, но не заданные в `previousValues`, заносятся в массив `defaulted` («новые поля»), нарушая семантическое определение контракта | [`settings-migrate.ts:198`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-migrate.ts#L198) | **Low** | Подтверждено |
| **INTERMEDIATE-PROTO-ASSIGNMENT** | Безопасность / Краевой случай | Промежуточный словарь `nextValues` создан как `{}` вместо `Object.create(null)`; при наличии в схеме ключа `'__proto__'` прямое присваивание изменит прототип и потеряет ключ при экспорте | [`settings-migrate.ts:98, 196, 213`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-migrate.ts#L98) | **Low** | Подозрение |

---

## 2. Деньги и количества (Money & Precision)

- **Статус:** Чисто.
- **Требование ТЗ (п. 10 FND-CFG-7):** Значения типа `money` переносятся **как есть**, строкой в минорных единицах; никаких `Number`, `parseFloat`, `parseInt`, `toFixed` и деления на 100.
- **Анализ реализации:**
  - В файле [`packages/config/src/settings-migrate.ts`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-migrate.ts) математические операции, округления и преобразования типов полностью отсутствуют.
  - Перенос сохраненных значений выполняется прямым присвоением:
    ```ts
    // packages/config/src/settings-migrate.ts:195-196
    const val = (previousValues as Record<string, unknown>)[key];
    nextValues[key] = Array.isArray(val) ? [...val] : val;
    ```
  - Дефолтные значения извлекаются из `extractSettingsDefaults(nextSchema)`: для полей типа `money` функция возвращает `'0'` (строковый литерал).
  - В тесте [`packages/config/tests/settings-migrate.test.ts:886-909`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/tests/settings-migrate.test.ts#L886-L909) проверена сохранность 36-значной строки `'987654321098765432109876543210987654'`, существенно превышающей `Number.MAX_SAFE_INTEGER`: значение переносится строго байт-в-байт с проверкой `typeof res.values.large_amount === 'string'`.

---

## 3. Изоляция арендаторов, RLS, SQL, секреты, отражение ввода

- **Статус:** Чисто.
- **Секреты:** В диффе отсутствуют токены, пароли, приватные ключи и учетные данные.
- **SQL / RLS / Доступ к данным:** Пакет `@krona/config` не выполняет обращений к базе данных или сетевых вызовов (чистая in-memory валидация и трансформация структур данных).
- **Отражение непроверенного ввода (No Reflected Input):**
  - Все ошибки формируются через `ValidationError` со статическими литералами:
    - `{ field: 'values', reason: 'invalid_type' }` ([строка 81](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-migrate.ts#L81));
    - `{ reason: 'migration_failed' }` ([строка 234](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-migrate.ts#L234));
    - ошибки нормализации дефолтов из `extractSettingsDefaults` ([строка 87](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-migrate.ts#L87)).
  - Значения пользовательских полей никогда не конкатенируются в сообщения об ошибках, что предотвращает утечки данных и XSS/инъекции.
- **Prototype Safety и иммутабельность:**
  - Входной параметр проверяется через `isPlainObject(previousValues)` ([строки 31-38](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-migrate.ts#L31-L38)), отсекая примитивы, `null`, массивы и специализированные классы.
  - Доступ к свойствам `previousValues` защищен через `hasOwn(previousValues, key)` ([строка 27](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-migrate.ts#L27)), использующий `Object.prototype.hasOwnProperty.call`. Наличие `__proto__` во входном объекте безопасно игнорируется и не загрязняет глобальный прототип.
  - Результирующая структура `SettingsMigration` подвергается глубокой заморозке через `freezeDeep` ([строка 232](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-migrate.ts#L232)), а свойства `values` дополнительно определяются как `writable: false, configurable: false`.

---

## 4. Локали, таймзоны и окружение хоста

- **Статус:** Чисто.
- **Детерминизм сортировки (п. 9 ТЗ):**
  - Сортировка выходных массивов `carried`, `dropped`, `defaulted`, `conflicts` и ключей `values` реализована функцией `compareStrings`:
    ```ts
    // packages/config/src/settings-migrate.ts:49-53
    function compareStrings(a: string, b: string): number {
      if (a < b) return -1;
      if (a > b) return 1;
      return 0;
    }
    ```
  - Сравнение производится строго по кодовым единицам UTF-16 через операторы `<` и `>`.
  - Вызовы `localeCompare` и `Intl.Collator` отсутствуют. Порядок ключей и отчётов гарантированно совпадает на любых платформах независимо от переменных окружения `LANG`, `LC_ALL` и локали хоста.
- **Зависимости от времени:** В `settings-migrate.ts` отсутствуют вызовы `Date`, `Intl` или манипуляции с системным временем. Значения дат (`date`, `datetime`) переносятся строками без парсинга в локальный часовой пояс.
- **Интерфейсные строки:** Библиотечный код конфигурации не содержит пользовательских интерфейсных сообщений; локализационные словари `ru`/`en` не затрагиваются.

---

## 5. Регрессии и вакуумные тесты

- **Прогон тестов:** Монорепозиторий полностью зеленый: 133 тестовых файла (3809 тестов passed, 0 failed, 1 skipped — существующий сьют `apps/admin`). Линтер (`eslint .`) и тайпчек (`tsc --build`) чистые (0 ошибок).
- **Анализ тестового покрытия FND-CFG-7:** Новый тестовый файл [`packages/config/tests/settings-migrate.test.ts`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/tests/settings-migrate.test.ts) содержит 30 тестов. Пропущенных тестов (`skip`), фиктивных прогонов (`fails`, `todo`) нет.
- **Выявленный дефект тестирования (вакуумный тест):**
  - В тесте `catches accessor errors gracefully without throwing` ([строки 997-1007](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/tests/settings-migrate.test.ts#L997-L1007)) объект `throwingValues` объявляет геттер `get title()`. Однако в тестовой схеме `baseSchema` поле называется `app_title`! В итоге геттер вообще не вызывался, ошибка не выбрасывалась, а утверждение `expect(res).toBeDefined()` успешно прошло на объекте `ok(...)`, создав ложную видимость тестирования ветки перехвата исключений (детали в находке `TEST-VACUUM-ACCESSOR`).

---

## 6. Детальный разбор находок

### Находка 1. Пропуск пустой строки `''` для `select` в `options_narrowed` и перенос невалидного значения

- **Категория:** Логика / Контракт
- **Файл:строка:** [`packages/config/src/settings-migrate.ts:136-147`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-migrate.ts#L136-L147)
- **Уверенность:** Подтверждено
- **Severity:** Medium

#### Суть дефекта:
В блоке проверки сужения опций для полей типа `select` написано:
```ts
if (nextField.type === 'select') {
  if (hasOwn(previousValues, key)) {
    const oldVal = (previousValues as Record<string, unknown>)[key];
    if (oldVal !== undefined && oldVal !== null && oldVal !== '') {
      if (typeof oldVal !== 'string' || !newOptions.has(oldVal)) {
        conflicts.push({ key, reason: 'options_narrowed' });
        if (defVal !== undefined) {
          nextValues[key] = defVal;
        }
        continue;
      }
    }
  }
}
```
Условие `if (oldVal !== undefined && oldVal !== null && oldVal !== '')` содержит избыточную проверку `&& oldVal !== ''`.
В платформе Krona поле типа `select` **никогда не может иметь значение `''`** (согласно `normalizeSettingsSchema`, значения `options[].value` обязаны быть непустыми строками, а в `extractSettingsDefaults` дефолтом `select` всегда является `options[0].value`).

Если в `previousValues` по какой-либо причине находилась пустая строка `''` (например, результат сериализации невыбранного селекта в UI-форме), а в новой схеме поле является необязательным (`required: false`), происходят следующие шаги:
1. `oldVal !== ''` вычисляется как `false`, проверка `options_narrowed` пропускается.
2. Проверка `now_required` (строка 177) не срабатывает, так как `nextField.required === false`.
3. В строке 193 срабатывает ветка `if (hasOwn(previousValues, key))`: ключ помещается в `carried`, а `nextValues[key]` становится равным `''`.
4. В результате функция миграции переносит недопустимое значение `''` в новую конфигурацию и не сообщает администратору о конфликте.
5. При первой же попытке валидации результирующего объекта через `validateSettingsValues` возникает отказ:
   ```ts
   // packages/config/src/settings-values.ts:189
   if (typeof val !== 'string' || !allowed.has(val)) {
     return err(new ValidationError({ field: field.key, reason: 'value_not_in_options' }));
   }
   ```

#### Сценарий отказа:
1. **Входные данные:**
   ```ts
   const prevSchema: NormalizedSettingsSchema = {
     groups: [{
       key: 'ui', label: 'UI',
       fields: [{
         key: 'theme', type: 'select', label: 'Theme', required: false,
         options: [{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]
       }]
     }]
   };
   const nextSchema = prevSchema;
   const previousValues = { theme: '' };
   ```
2. **Результат работы `migrateSettingsValues(previousValues, prevSchema, nextSchema)`:**
   - `res.value.carried` = `['theme']`
   - `res.value.conflicts` = `[]`
   - `res.value.values` = `{ theme: '' }`
3. **Отказ системы:**
   Валидация `validateSettingsValues(nextSchema, res.value.values)` падает с ошибкой:
   `ValidationError: { field: 'theme', reason: 'value_not_in_options' }`.
   Хотя согласно требованию п. 7 ТЗ старое значение `''` отсутствует в `options`, должен был быть зафиксирован конфликт `options_narrowed`, а значение переведено на дефолт `'dark'`.

---

### Находка 2. Новые обязательные поля без дефолта (`text`, `date`, `datetime`) помечаются как `defaulted`, но отсутствуют в `values` и не попадают в `conflicts`

- **Категория:** Контракт / Спецификация
- **Файл:строка:** [`packages/config/src/settings-migrate.ts:113-118`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-migrate.ts#L113-L118), [`FND-CFG-7-settings-migrate.md:37-47`](file:///srv/projects/wt-analyst-agy-analitiks/agents/pair2/done/FND-CFG-7-settings-migrate.md#L37-L47)
- **Уверенность:** Подтверждено
- **Severity:** Medium

#### Суть дефекта:
При обработке новых полей, присутствующих только в `nextSchema` (`!prevField`):
```ts
// packages/config/src/settings-migrate.ts:113-118
if (!prevField) {
  defaulted.push(key);
  if (defVal !== undefined) {
    nextValues[key] = defVal;
  }
  continue;
}
```
По замечанию ревьюера (коммит `ab98006`), кодер убрал из `getDefaultValue` придумывание пустых дефолтов `''` для обязательных `text`, `date` и `datetime`. Для них `extractSettingsDefaults(nextSchema)` намеренно не возвращает значений, поэтому `defVal === undefined`.

Однако в блоке `if (!prevField)` кодер безусловно добавляет ключ в `defaulted.push(key)` и делает `continue`:
1. Ключ попадает в массив `defaulted` («Новые поля, получившие значение по умолчанию»).
2. В объект `nextValues` ключ **не добавляется** (`if (defVal !== undefined)` ложно).
3. В массив `conflicts` поле не попадает, так как проверка конфликтов находится ниже по коду.
4. В результате миграция отчитывается об успехе без конфликтов (`conflicts: []`), утверждая, что новое обязательное поле получило дефолтное значение (`defaulted: ['api_key']`).
5. На самом деле результирующий объект `values` пуст по этому ключу. Модуль, запустившись с такими настройками, упадет при первой же валидации через `validateSettingsValues(nextSchema, values)` с ошибкой `{ field: 'api_key', reason: 'required' }`.
6. По контракту поля, требующие вмешательства человека, обязаны попадать в `conflicts` (`/** Поля, требующие решения человека; значение оставлено умолчанием. */`). Новое обязательное поле, у которого нет дефолта, требует ручной настройки администратором.

#### Сценарий отказа:
1. **Входные данные:**
   - Предыдущая схема модуля не содержала поля `webhook_secret`.
   - В новой схеме разработчик добавил поле `webhook_secret: { type: 'text', label: 'Webhook Secret', required: true }`.
   - `previousValues = {}`.
2. **Результат работы `migrateSettingsValues`:**
   - `res.value.conflicts` = `[]` (администратор уверен, что миграция прошла без проблем).
   - `res.value.defaulted` = `['webhook_secret']`.
   - `res.value.values.webhook_secret` = `undefined` (ключа нет в объекте).
3. **Отказ:**
   Вызов `validateSettingsValues(nextSchema, res.value.values)` завершается отказом:
   `ValidationError: { field: 'webhook_secret', reason: 'required' }`.

---

### Находка 3. Вакуумный тест и неверное имя поля в тесте на исключение в аксессоре

- **Категория:** Тесты / Вакуумные проверки
- **Файл:строка:** [`packages/config/tests/settings-migrate.test.ts:997-1007`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/tests/settings-migrate.test.ts#L997-L1007)
- **Уверенность:** Подтверждено
- **Severity:** Medium

#### Суть дефекта:
В тесте на проверку устойчивости к выбрасывающим ошибки геттерам написано:
```ts
it('catches accessor errors gracefully without throwing', () => {
  const throwingValues = {
    get title() {
      throw new Error('Getter failed');
    },
  };

  // Even if accessing throws, it should return Result.err instead of uncaught exception
  const res = migrateSettingsValues(throwingValues, baseSchema, baseSchema);
  expect(res).toBeDefined();
});
```
Здесь присутствуют сразу две критические ошибки:
1. **Неверный ключ поля:** В объекте `throwingValues` объявлен геттер `title`. Однако схема `baseSchema` (строки 39-77) **не содержит поля `title`** — там объявлено поле `app_title`! Функция `migrateSettingsValues` обходит только поля схемы (`nextFields`), поэтому свойство `throwingValues.title` **никогда не считывается**, и геттер не выбрасывает ошибку.
2. **Вакуумное утверждение:** Функция `migrateSettingsValues` завершается успешно и возвращает объект `ok(...)` (так как все поля `baseSchema` просто перешли в дефолты/now_required). Утверждение `expect(res).toBeDefined()` истинно для любого результата (и `ok`, и `err`), скрывая тот факт, что ветка перехвата исключения (`catch { return err(...) }`) в тесте даже не была затронута.

#### Сценарий отказа:
Если в коде `migrateSettingsValues` удалить блок `catch` или если при считывании реального поля произойдет необработанный сбой, данный тест всё равно останется зеленым.

---

### Находка 4. Поля, существующие в обеих схемах, но отсутствующие в `previousValues`, попадают в `defaulted`

- **Категория:** Контракт / Семантика
- **Файл:строка:** [`packages/config/src/settings-migrate.ts:193-202`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-migrate.ts#L193-L202)
- **Уверенность:** Подтверждено
- **Severity:** Low

#### Суть дефекта:
В строках 193-202:
```ts
if (hasOwn(previousValues, key)) {
  carried.push(key);
  const val = (previousValues as Record<string, unknown>)[key];
  nextValues[key] = Array.isArray(val) ? [...val] : val;
} else {
  defaulted.push(key);
  if (defVal !== undefined) {
    nextValues[key] = defVal;
  }
}
```
Если поле существовало в старой схеме (`prevField !== undefined`) и сохранилось в новой схеме с тем же типом, но администратор ранее не сохранял для него значение (например, необязательное поле с дефолтом, которое не сохранялось в кастомные настройки), при миграции ключ добавляется в `defaulted.push(key)`.

Согласно определению интерфейса `SettingsMigration`:
```ts
/** Новые поля, получившие значение по умолчанию. */
readonly defaulted: readonly string[];
```
и требованию п. 4 ТЗ («Поле есть только в новой схеме → значение по умолчанию, ключ в defaulted»), массив `defaulted` предназначен исключительно для **новых полей**, появившихся в новой схеме. Старое неинициализированное поле семантически не является новым, однако рапортуется как появившееся.

---

### Находка 5. Незащищенность промежуточного объекта `nextValues` от ключа `__proto__`

- **Категория:** Безопасность / Краевой случай
- **Файл:строка:** [`packages/config/src/settings-migrate.ts:98, 116, 126, 142, 166, 186, 196, 200`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-migrate.ts#L98)
- **Уверенность:** Подозрение
- **Severity:** Low

#### Суть дефекта:
Промежуточный словарь `nextValues` объявлен как обычный объект:
```ts
const nextValues: Record<string, unknown> = {};
```
Если в схеме появится поле с ключом `'__proto__'` (что не запрещено `normalizeSettingsSchema`), операция `nextValues[key] = val` в среде JavaScript вызовет сеттер `Object.prototype.__proto__`, изменив прототип объекта `nextValues`, вместо создания собственного свойства.
В результате:
1. `Object.keys(nextValues)` в строке 213 не вернет ключ `'__proto__'`.
2. Значение поля будет утеряно при формировании `finalValues`.
Для предотвращения таких краевых аномалий промежуточный объект должен создаваться через `Object.create(null)`.

---

## 7. Рекомендации для ревьюера (claude)

1. **Исправление `options_narrowed` для `select`:** В строке 138 [`packages/config/src/settings-migrate.ts`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-migrate.ts) убрать условие `&& oldVal !== ''`. Любое значение поля `select`, отсутствующее в `newOptions` (включая `''`), должно приводить к конфликту `options_narrowed` и установке дефолтного значения.
2. **Обработка новых обязательных полей:** В строках 113-118 для `!prevField`: если `nextField.required && defVal === undefined`, поле не должно молча отправляться в `defaulted`. Его необходимо заносить в `conflicts` (например, с причиной `now_required` или отдельным статусом неразрешимого обязательного поля), чтобы администратор был уведомлен о необходимости ручной настройки.
3. **Исправление вакуумного теста:** В [`packages/config/tests/settings-migrate.test.ts:999`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/tests/settings-migrate.test.ts#L999) переименовать геттер `title` в `app_title` (или использовать локальную однополевую схему с полем `title`) и заменить assertion на проверку ошибки:
   ```ts
   expect(isErr(res)).toBe(true);
   if (isErr(res)) {
     expect(res.error.details?.reason ?? (res.error as any).reason).toBe('migration_failed');
   }
   ```
4. **Безопасная инициализация словаря:** Инициализировать `const nextValues = Object.create(null)` для полной изоляции от цепочки прототипов при любых именах ключей полей.
