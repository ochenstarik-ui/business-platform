# Пост-мерж аудит: 1e0ffe6b (FND-CORE-1: coerceFieldValue)

- **Аналитик:** `agy-analitiks`
- **Диапазон аудита:** `c542111e46203a4e073836d38798c724c7429b4e`..`1e0ffe6b368fb3f40d324efe337711acb154fedb`
- **Короткий SHA:** `1e0ffe6b`
- **Merge commits в диапазоне:**
  - `1e0ffe6` Merge pull request 'feat(core): coerceFieldValue (FND-CORE-1)' (#225) from grok/field-coerce into main
  - `93e8a75` Merge pull request 'chore(agents): сборочные задачи — createModuleHost и createSettingsEngine' (#226) from dispatch/round5 into main
- **Затронутые файлы с кодом и контрактами:**
  - `packages/core/src/field-coerce.ts` (новый файл, реализация коэрции по типам Entity Engine)
  - `packages/core/src/index.ts` (экспорт `coerceFieldValue` и `CoreFieldType`)
  - `packages/core/tests/field-coerce.test.ts` (новый файл, 20 модульных тестов)
  - `agents/grok/done/FND-CORE-1-coerce-field-value.md` (отчёт исполнителя)
  - `agents/pair2/coder-inbox/FND-CFG-6-settings-engine.md` (сборочное задание `SettingsEngine`)
  - `agents/pair3/coder-inbox/FND-API-6-create-module-host.md` (сборочное задание `ModuleHost`)
  - `VALIDATION-REPORT.md` (пересчёт статистики документации)
- **Дата:** 2026-09-13

---

## 1. Резюме

В рассматриваемом диапазоне влита реализация фундаментальной функции ядра платформы `coerceFieldValue` в пакете `@krona/core` (задача `FND-CORE-1`), выполняющая приведение и валидацию строковых значений к типизированным сущностям рантайма Entity Engine (`text`, `integer`, `boolean`, `date`, `datetime`, `money`, `json`).

Также в диапазон вошли сборочные задания для смежных пар (`FND-CFG-6` для `pair2` и `FND-API-6` для `pair3`) и обновление статистики документов.

По результатам независимого анализа:
- **Требования по деньгам (Money & Precision):** соблюдены полностью. В `field-coerce.ts` деньги обрабатываются строго через `bigint` минорных единиц (`/^[+-]?\d+$/`), любые дробные формы отсекаются, функции `number`/`parseFloat`/`toFixed` отсутствуют.
- **Безопасность и отражение ввода:** соблюдены. Ошибки возвращаются через объект `ValidationError({ field, reason })` без интерполяции сырого пользовательского ввода (`raw`), что исключает утечки секретов и отражённые инъекции. Секретов в диффе нет.
- **Независимость от локали и часового пояса:** соблюдена. Разбор даты и времени выполняется строго в UTC (требуется суффикс смещения `Z` или `±HH:MM`), зависимость от `process.env.TZ` или системной локали хоста отсутствует.
- **Выявленные дефекты:**
  1. **FND-CORE-DT-1 (Severity: High, Подтверждено):** Тихий перенос некорректных календарных дат в `coerceDateTime`. `Date.parse(raw)` не проверяет валидность дней месяца по григорианскому календарю и молча переносит несуществующие даты (например, `2024-02-30T12:00:00Z` → `2024-03-01T12:00:00.000Z`, `2023-02-29T00:00:00Z` → `2023-03-01T00:00:00.000Z`), приводя к тихому искажению бизнес-данных и рассинхронизации с `coerceDate`.
  2. **FND-CORE-DATE-1 (Severity: Low, Подтверждено):** Ошибочное отклонение дат с годами `0000..0099` в `coerceDate`. Из-за легаси-поведения `Date.UTC(0..99)` в JavaScript годы первого века преобразуются в `1900..1999`, вызывая ложное срабатывание проверки `probe.getUTCFullYear() !== year` и отказ с `invalid_date`.
  3. **FND-CORE-TEST-1 (Severity: Low / Quality, Подтверждено):** Пробел в тестах (Coverage gap / Вакуумный тест). Для `date` в тестах присутствует проверка недопустимого календаря (`2024-02-30` → `invalid_date`), однако для `datetime` аналогичная проверка полностью опущена, что скрыло дефект календарного переноса от CI.

---

## 2. Проверка обязательных направлений

### 2.1. Деньги и количества (Money & Precision)
**Статус: Проверено, чисто.**

- Для типа `money` коэрция реализована строго через целочисленный разбор минорных единиц:
  ```ts
  const MONEY_RE = /^[+-]?\d+$/;
  // ...
  case 'money': {
    if (!MONEY_RE.test(raw)) {
      return fail('value', 'invalid_money');
    }
    try {
      return ok(BigInt(raw));
    } catch {
      return fail('value', 'invalid_money');
    }
  }
  ```
- Никаких операций с типом `number`, вызовов `parseFloat`, `parseInt`, `toFixed`, `Math.round` на денежном пути нет.
- Поддерживаются знаковые целые суммы (`-99` → `-99n`, `+1500` → `1500n`), сверхдлинные значения `bigint` (например, `9007199254740993n`).
- Любые дробные разделители (`15.50`, `12.00`), экспоненциальная запись (`1e3`) и нечисловые символы корректно и строго отвергаются регулярным выражением с ошибкой `invalid_money`.
- Пустые строки отсекаются общим предварительным гейтом с кодом `empty`.

### 2.2. Изоляция арендаторов, RLS, SQL-инъекции, секреты и отражение ввода
**Статус: Проверено, чисто.**

- **Секреты:** Дифф проверен полностью — никаких паролей, токенов интеграций, приватных ключей или тестовых учётных записей не добавлено.
- **Изоляция арендаторов и SQL:** Код пакета `@krona/core` представляет собой чистые функции преобразования данных в памяти, прямых запросов к базе данных и манипуляций с контекстом тенанта здесь нет.
- **Отражение непроверенного ввода (Reflected Input / Secret Leakage):**
  - Во всех ветках ошибок вызывается вспомогательная функция `fail(field, reason)`, создающая `ValidationError({ field, reason })`.
  - Исходная строка `raw` ни при каких условиях не помещается в `details` или `message` ошибки.
  - В блоке обработки `case 'json':` при выбросе синтаксической ошибки штатным парсером `JSON.parse(raw)` сообщение парсера V8 (которое может содержать фрагменты входных данных) полностью перехватывается, и вызывающей стороне возвращается строго константный код `fail('value', 'invalid_json')`.
- **Защита от загрязнения прототипа (Prototype Pollution):** В `case 'json':` при успехе парсинга возвращается исходная строка `raw`, объектная десериализация в память приложения на этом этапе не производится, мутации прототипов отсутствуют.

### 2.3. Локализация и независимость от окружения хоста
**Статус: Проверено, чисто (за исключением найденных календарных дефектов).**

- **Строки интерфейса:** В коде отсутствуют пользовательские UI-строки; используются исключительно машиночитаемые технические коды ошибок. Парные словари ru/en не затрагивались.
- **Временные пояса:**
  - `coerceDate` использует исключительно методы UTC (`Date.UTC`, `getUTCFullYear`, `getUTCMonth`, `getUTCDate`), исключая влияние часового пояса сервера.
  - `coerceDateTime` требует обязательного указания таймзоны в суффиксе (`Z` или `[+-]\d{2}:\d{2}`). При наличии таймзоны `Date.parse` вычисляет абсолютный UTC-инстант, а `toISOString()` сериализует результат в формате UTC.
  - Проверена независимость от переменной среды `TZ`: при `TZ=America/New_York`, `TZ=Asia/Tokyo` и `TZ=UTC` результаты коэрции идентичны.

### 2.4. Регрессии и вакуумные тесты
**Статус: Обнаружен пробел в тестовом покрытии (см. FND-CORE-TEST-1).**

- Все 20 тестов в `packages/core/tests/field-coerce.test.ts` проходят успешно.
- В тестах отсутствуют маркеры пропуска (`.skip`, `.only`, `it.fails`).
- Однако обнаружен критический пробел в проверках: в тестах `datetime` проверялся формат и наличие таймзоны, но полностью отсутствовала проверка существования календарных дат (проверка на переполнение дней месяца), что привело к пропуску ошибки silent rollover в main.

---

## 3. Детальные находки

### FND-CORE-DT-1. Тихий перенос некорректных календарных дат в `coerceDateTime` (Silent Date Rollover)

- **Файл:** [`packages/core/src/field-coerce.ts:74-83`](file:///srv/projects/wt-analyst-agy-analitiks/packages/core/src/field-coerce.ts#L74-L83)
- **Severity:** High
- **Уверенность:** Подтверждено (воспроизведено в рантайме)

1. **Суть:**
   В функции `coerceDateTime` валидация выполняется через проверку регулярным выражением `DATETIME_RE` и последующий вызов `Date.parse(raw)`:
   ```ts
   function coerceDateTime(raw: string): Result<string | bigint | boolean, ValidationError> {
     if (!DATETIME_RE.test(raw)) {
       return fail('value', 'invalid_datetime');
     }
     const ms = Date.parse(raw);
     if (Number.isNaN(ms)) {
       return fail('value', 'invalid_datetime');
     }
     return ok(new Date(ms).toISOString());
   }
   ```
   В отличие от `coerceDate`, где компоненты `year`, `month`, `day` дополнительно сверяются с полученным календарным объектом (`probe.getUTCFullYear() !== year || ...`), в `coerceDateTime` проверка гражданского календаря отсутствует.
   
   В JavaScript движок `Date.parse()` при разборе ISO-строк с некорректным количеством дней в месяце (например, 30 или 31 февраля, 31 апреля, 29 февраля невисокосного года) **не возвращает `NaN`**, а автоматически переносит избыточные дни на следующий месяц.
   
   В результате функция `coerceDateTime` вместо возврата ошибки валидации `err(ValidationError { reason: 'invalid_datetime' })` молча изменяет введенную дату и возвращает `ok(...)` со смещённым значением.

2. **Сценарий отказа (доказательство):**
   ```ts
   // Пользователь или интеграция передает дату дедлайна/платежа: 30 февраля 2024 года
   const invalidDate = '2024-02-30';
   const invalidDateTime = '2024-02-30T12:00:00Z';

   // 1. Проверка через тип 'date':
   const rDate = coerceFieldValue(invalidDate, 'date');
   // Результат: ok: false, error: ValidationError (reason: 'invalid_date') — КОРРЕКТНО

   // 2. Проверка через тип 'datetime':
   const rDateTime = coerceFieldValue(invalidDateTime, 'datetime');
   // Результат: ok: true, value: '2024-03-01T12:00:00.000Z' — ОШИБКА!
   // Несуществующая дата принята и молча подменена на 1 марта.

   // Аналогично для невисокосного года:
   coerceFieldValue('2023-02-29T00:00:00Z', 'datetime');
   // Результат: ok: true, value: '2023-03-01T00:00:00.000Z'

   // Аналогично для 31 апреля:
   coerceFieldValue('2024-04-31T00:00:00Z', 'datetime');
   // Результат: ok: true, value: '2024-05-01T00:00:00.000Z'
   ```

3. **Последствия:**
   - Невалидные данные беспрепятственно проходят валидацию Entity Engine.
   - Искажение финансовой и операционной отчетности (платеж или операция, назначенные на 30 февраля, без ведома пользователя фиксируются мартом).
   - Рассинхронизация поведения смежных типов полей `date` и `datetime`.

4. **Рекомендация:**
   Валидировать компоненты даты в `coerceDateTime` перед вычислением инстанта, либо проверять соответствие компонентов после разбора:
   ```ts
   const datePart = raw.slice(0, 10);
   if (!coerceDate(datePart).ok) {
     return fail('value', 'invalid_datetime');
   }
   ```

---

### FND-CORE-DATE-1. Ошибочное отклонение годов `0000..0099` в `coerceDate` из-за легаси-поведения `Date.UTC`

- **Файл:** [`packages/core/src/field-coerce.ts:60-69`](file:///srv/projects/wt-analyst-agy-analitiks/packages/core/src/field-coerce.ts#L60-L69)
- **Severity:** Low
- **Уверенность:** Подтверждено (воспроизведено в рантайме)

1. **Суть:**
   В функции `coerceDate` календарная валидация выполняется следующим образом:
   ```ts
   const year = Number(m[1]);
   const month = Number(m[2]);
   const day = Number(m[3]);
   const probe = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
   if (
     probe.getUTCFullYear() !== year ||
     probe.getUTCMonth() !== month - 1 ||
     probe.getUTCDate() !== day
   ) {
     return fail('value', 'invalid_date');
   }
   ```
   Согласно спецификации ECMAScript (раздел Date.UTC), если переданный аргумент `year` удовлетворяет условию `0 <= year <= 99`, он интерпретируется как `1900 + year`.
   
   Поэтому при передаче валидной даты первого века нашей эры (например, `'0025-01-01'`) переменная `year` равна `25`, но `Date.UTC(25, ...)` создает дату `1925-01-01`. Проверка `probe.getUTCFullYear() !== year` (`1925 !== 25`) оказывается истинной, и функция возвращает ошибку `invalid_date`.
   
   При этом для года `0100` (`'0100-01-01'`) проверка проходит успешно, так как `year >= 100`. Также `coerceDateTime` со значением `'0025-01-01T00:00:00Z'` успешно проходит проверку, так как `Date.parse` парсит четырехзначные года корректно.

2. **Сценарий отказа (доказательство):**
   ```ts
   const res = coerceFieldValue('0025-01-01', 'date');
   // Фактический результат:
   // { ok: false, error: ValidationError { details: { field: 'value', reason: 'invalid_date' } } }
   // При этом:
   const dtRes = coerceFieldValue('0025-01-01T00:00:00Z', 'datetime');
   // dtRes: { ok: true, value: '0025-01-01T00:00:00.000Z' }
   ```

3. **Рекомендация:**
   Использовать `probe.setUTCFullYear(year)` для предотвращения смещения годов 0..99:
   ```ts
   const probe = new Date(Date.UTC(2000, month - 1, day, 12, 0, 0));
   probe.setUTCFullYear(year);
   ```

---

### FND-CORE-TEST-1. Вакуум в тестовом покрытии валидации `datetime`

- **Файл:** [`packages/core/tests/field-coerce.test.ts:102-108`](file:///srv/projects/wt-analyst-agy-analitiks/packages/core/tests/field-coerce.test.ts#L102-L108)
- **Severity:** Low / Quality
- **Уверенность:** Подтверждено

1. **Суть:**
   В тестовом наборе для типа `date` присутствует проверка:
   ```ts
   it('rejects invalid calendar and format', () => {
     expect(reasonOf('date', '2024-02-30')).toBe('invalid_date');
     // ...
   });
   ```
   Однако в блоке `describe('datetime')` проверяются только синтаксические ошибки формата:
   ```ts
   it('rejects date-only and garbage', () => {
     expect(reasonOf('datetime', '2026-09-05')).toBe('invalid_datetime');
     expect(reasonOf('datetime', 'not-a-date')).toBe('invalid_datetime');
     expect(reasonOf('datetime', '2026-09-05 12:00:00')).toBe('invalid_datetime');
   });
   ```
   Проверка недопустимых календарных дат (февраль 30/31, апрель 31 и т.д.) в тесты для `datetime` не была включена. Этот вакуум в тестах позволил дефекту FND-CORE-DT-1 остаться незамеченным при зелёном CI.

2. **Рекомендация:**
   Расширить тестовый блок `datetime` проверками граничных календарных значений:
   ```ts
   expect(reasonOf('datetime', '2024-02-30T12:00:00Z')).toBe('invalid_datetime');
   expect(reasonOf('datetime', '2023-02-29T00:00:00Z')).toBe('invalid_datetime');
   expect(reasonOf('datetime', '2024-04-31T00:00:00Z')).toBe('invalid_datetime');
   ```
