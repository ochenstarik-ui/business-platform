# Пост-мерж аудит: 214cf5d1 (agy-analitiks)

- **Диапазон аудита:** `3d94eaa9615f7baa22d18390f9c12942c77d93e2..214cf5d1d372d941d2d28cfb06dd136fe6da0ec6`
- **Короткий SHA:** `214cf5d1`
- **Merge commits в диапазоне:**
  - `214cf5d` (#206) Merge pull request 'feat(admin): PlatformGeneratedSettings (FE-SHELL-1)' from codex/platform-generated-settings into main
- **Затронутые файлы с кодом/контрактами:**
  - `apps/admin/src/index.ts`
  - `apps/admin/src/platform/PlatformGeneratedSettings.tsx`
  - `apps/admin/src/platform/PlatformGeneratedSettings.test.tsx`
  - `agents/codex/done/FE-SHELL-1-platform-generated-settings.md`
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-12

---

## 1. Резюме

В аудитном диапазоне влит компонент `PlatformGeneratedSettings` (`apps/admin`), реализующий динамический рендер настроек модулей из схемы-дескриптора (`NormalizedSettingsSchema`, задача FE-SHELL-1 / Foundation Build Plan §2/§5).

В ходе независимого анализа влитого кода выявлены критические дефекты и расхождения с архитектурными требованиями платформы:

1. **VAC-TEST-1 (High / Вакуумный тест):** Файл тестов `apps/admin/src/platform/PlatformGeneratedSettings.test.tsx` размещен в директории `src/**`, которая не включена в корневую конфигурацию `vitest.config.ts`. В результате запуск `npm test` и CI-пайплайн полностью пропускают тесты данного компонента (выполняется 0 тестов из файла). CI зеленый вхолостую. Исполнитель зафиксировал факт несовместимости с конфигом в отчете, но не перенес файл в `apps/admin/tests/`.
2. **MONEY-PREC-1 (High / Деньги и точность):** Функция `inputValue` в `PlatformGeneratedSettings.tsx` проверяет только `typeof value === 'string' || typeof value === 'number'`. Значения типа `bigint` (целочисленные минорные единицы, принятые в платформе для денег и счетчиков) отбрасываются и возвращают пустую строку `""`. При открытии формы денежные поля с `bigint` отображаются пустыми, что приводит к потере или перезаписи финансовых настроек. Одновременно разрешен тип `number`, допускающий неточные float-значения.
3. **SEC-PROTO-1 (Medium / Безопасность и стабильность):** Небезопасное чтение свойств из объектов `errors[field.key]` и `values[field.key]` без проверки прототипа (`hasOwn` / prototype-safety). Если в схеме модуля присутствует поле с ключом из `Object.prototype` (например, `'__proto__'`, `'toString'`, `'valueOf'`), React падает с фатальной ошибкой рендера (`Objects are not valid as a React child` / `Functions are not valid as a React child`), приводя к белому экрану приложения.
4. **I18N-HARDCODE-1 (Medium / Локализация):** Строка `'Minor units'` и тексты пустого состояния (`"No settings"`, `"This module has no configurable settings."`) захардкожены на английском языке без использования словарей `locales` и хуков `t(...)`. В русской локали интерфейс отображает непереведенные строки.
5. **UI-SELECT-1 (Medium / Целостность данных в UI):** В контрол `Select` передан `placeholder=""`, что подавляет рендер невыбранного состояния `<option value="" disabled>`. При неинициализированном значении (`undefined`) браузер визуально отображает первую опцию списка, хотя `onChange` не вызывался и значение в состоянии не сохранено. Пользователь вводится в заблуждение и не может выбрать первую опцию кликом.
6. **ROBUST-VALUES-1 (Low / Устойчивость к сбоям):** Проп `values` не имеет значения по умолчанию (`values = {}`). Передача `undefined` или `null` (например, при асинхронной загрузке настроек) вызывает `TypeError: Cannot read properties of undefined (reading '...')`.
7. **STYLE-IMPORT-1 (Low / Качество кода):** Операторы `import` в `PlatformGeneratedSettings.tsx` размещены в самом конце файла (строки 231–232) после функций и экспортов.
8. **TEST-COV-1 (Low / Качество тестов):** Обработчик `onChange` протестирован только для 3 типов из 9 (`text`, `boolean`, `multiselect`). Для `money`, `integer`, `select`, `date`, `datetime`, `json` вызовы `onChange` тестами не покрыты.

---

## 2. Деньги и количества (Money & Precision)

### MONEY-PREC-1. Сброс `bigint`-сумм в пустую строку и пропуск `number` (float) на денежном пути

1. **Суть:**
   В `apps/admin/src/platform/PlatformGeneratedSettings.tsx:35-37`:
   ```ts
   function inputValue(value: unknown): string | number {
     return typeof value === 'string' || typeof value === 'number' ? value : '';
   }
   ```
   В `apps/admin/src/platform/PlatformGeneratedSettings.tsx:158-168`:
   ```tsx
   case 'integer':
   case 'money':
     return (
       <Input
         {...common}
         type="number"
         step="1"
         value={inputValue(value)}
         onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
           onChange(field.key, event.currentTarget.value)
         }
       />
     );
   ```
   В соответствии с инвариантами платформы Krona:
   *«деньги/количества: целые минорные / рациональные на bigint; никаких number/parseFloat/toFixed на денежном пути, ВКЛЮЧАЯ графики»*.
   В рантайме значения сумм и точных целочисленных счетчиков представляются типом `bigint` (либо объектом `MoneyTransport` / строкой).
   Функция `inputValue` проверяет исключительно типы `'string'` и `'number'`. Для любого значения типа `bigint` выражение `typeof value === 'bigint'` возвращает `false`, и функция возвращает пустую строку `""`.

2. **Файл:строка:** `apps/admin/src/platform/PlatformGeneratedSettings.tsx:35-37, 158-168`.

3. **Сценарий отказа:**
   - Модуль (например, биллинг или CRM) загружает из API/БД текущие настройки с финансовыми лимитами в минорных единицах `bigint`:
     ```ts
     const currentValues = {
       min_order_amount: 15000000n, // 150 000.00 RUB в минорных единицах
       max_discount_minor: 50000n,
     };
     ```
   - Компонент рендерится:
     `<PlatformGeneratedSettings schema={schema} values={currentValues} onChange={handleChange} />`
   - Для поля `min_order_amount`:
     `inputValue(15000000n)` возвращает `""`.
   - В UI администратор видит пустое поле ввода цены/лимита.
   - Администратор сохраняет форму. В обработчик `onChange` не попадает существующее значение, либо отправляется пустая строка/`undefined`, стирая установленные финансовые лимиты модуля.
   - Наоборот: если в `values` передано значение `number` (например, `199.95`), `inputValue` возвращает его как `number`, передавая в `<input type="number">`, что прямо противоречит запрету `number` на денежном пути.

4. **Уверенность:** подтверждено.

5. **Severity:** High.

6. **Рекомендация:**
   Поддерживать `bigint` в `inputValue` с явным преобразованием в строку:
   ```ts
   function inputValue(value: unknown): string {
     if (typeof value === 'bigint') return value.toString();
     if (typeof value === 'string') return value;
     if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
     return '';
   }
   ```

---

## 3. Тесты, вакуумные проверки и целостность CI (Vacuum Tests & CI Integrity)

### VAC-TEST-1. Файл теста исключен из vitest.config.ts (ложно-зеленый CI)

1. **Суть:**
   Тест компонента был написан в файле `apps/admin/src/platform/PlatformGeneratedSettings.test.tsx`.
   Корневой конфигурационный файл Vitest (`vitest.config.ts:7-16`) содержит следующее правило включения:
   ```ts
   include: [
     'tests/**/*.test.ts',
     'tests/**/*.test.tsx',
     'packages/**/__tests__/**/*.test.ts',
     'packages/**/tests/**/*.test.ts',
     'packages/**/tests/**/*.test.tsx',
     'apps/**/__tests__/**/*.test.ts',
     'apps/**/tests/**/*.test.ts',
     'apps/**/tests/**/*.test.tsx',
   ],
   ```
   В шаблонах поиска отсутствуют тесты из `apps/**/src/**`.
   Все остальные 12 тестов админки находятся строго в `apps/admin/tests/` (`AppShell.test.tsx`, `BulkActions.test.tsx`, `ContactsScreen.test.tsx` и т.д.).

2. **Файл:строка:**
   - `apps/admin/src/platform/PlatformGeneratedSettings.test.tsx:1-187`
   - `vitest.config.ts:7-16`
   - `agents/codex/done/FE-SHELL-1-platform-generated-settings.md:20-22`

3. **Сценарий отказа:**
   - Запуск команды `npm test` в репозитории:
     Vitest собирает 106 тестовых файлов (2456 тестов). Файл `PlatformGeneratedSettings.test.tsx` **не запускается вовсе**.
   - Прямой запуск:
     `npx vitest run apps/admin/src/platform/PlatformGeneratedSettings.test.tsx`
     Завершается с ошибкой:
     `No test files found, exiting with code 1`.
   - В CI (`.github/workflows/validate.yml`, шаг `Unit tests: npm run test`) проверка рапортует об успешном прохождении («зеленый CI»), скрывая любые возможные сбои или регрессии в данном компоненте.
   - Исполнитель codex в финальном отчете признал:
     *«Корневой vitest.config.ts не включает тесты из apps/admin/src/**, поэтому тест компонента дополнительно запускался временной конфигурацией без изменения репозитория.»*
     Однако вместо переноса файла в канонический путь `apps/admin/tests/PlatformGeneratedSettings.test.tsx` дефект был зафиксирован в `main`.

4. **Уверенность:** подтверждено.

5. **Severity:** High.

6. **Рекомендация:**
   Перенести файл теста в `apps/admin/tests/PlatformGeneratedSettings.test.tsx` (согласно структуре всех остальных тестов `apps/admin`).

---

### TEST-COV-1. Неполнота и поверхностность покрытия `onChange` для типов полей

1. **Суть:**
   Постановка задачи (`FE-SHELL-1`, требование 39) требовала:
   *«Реализуй полностью, тесты — на каждый тип поля + onChange + errors + disabled.»*
   В тесте `PlatformGeneratedSettings.test.tsx:162-185` проверяется вызов `onChange` только для 3 типов полей из 9: `title` (`text`), `enabled` (`boolean`) и `channels` (`multiselect`).
   Остальные 6 типов полей:
   - `integer`
   - `money`
   - `select`
   - `date`
   - `datetime`
   - `json`
   не имеют тестов на вызов `onChange`.
   Кроме того, тесты не монтируют компонент в виртуальный DOM (JSDOM / Testing Library), а вызывают функцию компонента напрямую и дергают пропсы `element.props.onChange`, что скрывает проблемы реальных DOM-событий в браузере.

2. **Файл:строка:** `apps/admin/src/platform/PlatformGeneratedSettings.test.tsx:162-185`.

3. **Сценарий отказа:**
   При изменении реализации полей `money`, `date` или `select` (например, возврата значения через `target.valueAsNumber` или расхождения в синтетических событиях) тесты продолжают быть зелеными из-за отсутствия тестовых проверок для этих контролов.

4. **Уверенность:** подтверждено.

5. **Severity:** Low.

---

## 4. Безопасность, изоляция тенантов и устойчивость (Security & Robustness)

### SEC-PROTO-1. Небезопасное чтение свойств из `errors` и `values` (падение React при ключах из `Object.prototype`)

1. **Суть:**
   В `apps/admin/src/platform/PlatformGeneratedSettings.tsx`:
   ```tsx
   {group.fields.map((field) => (
     <GeneratedField
       key={field.key}
       groupKey={group.key}
       field={field}
       value={values[field.key]}
       error={errors[field.key]}
       disabled={disabled}
       onChange={onChange}
     />
   ))}
   ```
   В постановке фундаментальных задач было зафиксировано строгое требование: *«Prototype-safe (не читать из прототипа)»*.
   В JavaScript любой обычный объект (`{}`) наследует свойства `Object.prototype`: `toString`, `valueOf`, `constructor`, `isPrototypeOf`, `__proto__`.
   Если в схеме модуля определено поле с ключом, совпадающим с именем метода/свойства прототипа (что допустимо валидатором `normalizeSettingsSchema`, проверяющим только непустую строку):
   - При `errors = {}`: `errors['toString']` возвращает функцию `[Function: toString]`.
   - `errors['__proto__']` возвращает `Object.prototype`.
   При передаче `error` в дочерние компоненты (`<div className="krona-error-text" role="alert">{error}</div>` или `Input.tsx:69`):
   React 19 не может отрендерить функцию или объект как дочерний JSX-узел и выбрасывает фатальную ошибку.

2. **Файл:строка:** `apps/admin/src/platform/PlatformGeneratedSettings.tsx:219-220, 88, 108-112`.

3. **Сценарий отказа:**
   - Модуль регистрирует схему настроек логирования или сериализации:
     ```json
     {
       "groups": [{
         "key": "formatting",
         "label": "Formatting",
         "fields": [{ "key": "__proto__", "type": "text", "label": "Custom Prototype" }]
       }]
     }
     ```
   - Форма открывается в интерфейсе администратора без ошибок: `errors = {}`.
   - При рендере `errors['__proto__']` вычисляется в `Object.prototype`.
   - React пытается отрендерить `{error}` в разметку ошибки.
   - Рендер немедленно падает:
     `Crash with __proto__: Objects are not valid as a React child (found: object with keys {})`.
   - Для ключа `'toString'`: клиентский React падает с ошибкой:
     `Functions are not valid as a React child. This may happen if you return toString instead of <toString />`.
   - Экран настроек полностью ломается (Uncaught Error Boundary / белый экран).

4. **Уверенность:** подтверждено (воспроизведено тестом в Node.js / React 19).

5. **Severity:** Medium.

6. **Рекомендация:**
   Читать ошибки и значения только как собственные свойства:
   ```ts
   const error = Object.prototype.hasOwnProperty.call(errors, field.key) ? errors[field.key] : undefined;
   const value = Object.prototype.hasOwnProperty.call(values, field.key) ? values[field.key] : undefined;
   ```

---

### ROBUST-VALUES-1. Отсутствие дефолтного значения для пропа `values`

1. **Суть:**
   Сигнатура компонента:
   ```ts
   export function PlatformGeneratedSettings({
     schema,
     values,
     onChange,
     errors = {},
     disabled = false,
   }: PlatformGeneratedSettingsProps)
   ```
   В отличие от `errors = {}` и `disabled = false`, для `values` отсутствует значение по умолчанию (`values = {}`).
   Требование 6 гласит: *«Значения берутся из `values[key]`; отсутствующее — пустой контрол (без падения)»*.

2. **Файл:строка:** `apps/admin/src/platform/PlatformGeneratedSettings.tsx:198-202, 220`.

3. **Сценарий отказа:**
   Если родительский контейнер настроек передает `values={data}` до завершения загрузки по сети (`data === undefined` или `null`), вызов `values[field.key]` падает с `TypeError: Cannot read properties of undefined (reading 'title')`.

4. **Уверенность:** подтверждено.

5. **Severity:** Low.

6. **Рекомендация:**
   Добавить значение по умолчанию: `values = {}`.

---

### Проверено, чисто (Изоляция тенантов, RLS, SQL, секреты):
- Компонент является презентационным компонентом SPA (`apps/admin`). Прямых сетевых запросов, обращений к БД, SQL-запросов и логики тенантов не содержит.
- Секретов и токенов в диффе не обнаружено.
- Отражение ввода безопасно: все текстовые свойства (`label`, `description`, `error`, `group.label`) экранируются React при рендере в DOM (без `dangerouslySetInnerHTML`).

---

## 5. Локализация и интернационализация (Locales & i18n)

### I18N-HARDCODE-1. Захардкоженные англоязычные строки интерфейса

1. **Суть:**
   В `apps/admin/src/platform/PlatformGeneratedSettings.tsx`:
   - Строка 74:
     ```ts
     const helperText =
       field.type === 'money'
         ? [field.description, 'Minor units'].filter(Boolean).join(' · ')
         : field.description;
     ```
   - Строки 204–206:
     ```tsx
     if (schema.groups.length === 0) {
       return (
         <EmptyState title="No settings" description="This module has no configurable settings." />
       );
     }
     ```
   В коде захардкожены литералы `'Minor units'`, `'No settings'`, `'This module has no configurable settings.'`. В проекте действует строгое правило:
   *«строки интерфейса — ключами локалей ru/en парно; без зависимости от пояса/локали хоста»*.

2. **Файл:строка:** `apps/admin/src/platform/PlatformGeneratedSettings.tsx:73-75, 204-206`.

3. **Сценарий отказа:**
   - Пользователь с русской локалью интерфейса (`ru`) открывает модуль без настроек. Вместо локализованного сообщения он видит английский текст: *«No settings / This module has no configurable settings.»*.
   - При просмотре денежного поля с русским описанием *«Минимальная сумма заказа»* отображается смешанный текст: *«Минимальная сумма заказа · Minor units»*.

4. **Уверенность:** подтверждено.

5. **Severity:** Medium.

6. **Рекомендация:**
   Использовать `t('settings.generated.minorUnits')` и `t('settings.generated.emptyTitle')` из `@krona/config/i18n` с добавлением ключей в `locales/ru/settings.json` и `locales/en/settings.json`.

---

## 6. UX и целостность формы (UI / Form Integrity)

### UI-SELECT-1. `placeholder=""` скрывает пустую опцию в `Select`, вызывая ложный выбор первого элемента

1. **Суть:**
   В `apps/admin/src/platform/PlatformGeneratedSettings.tsx:122`:
   ```tsx
   case 'select':
     return (
       <Select
         {...common}
         options={[...(field.options ?? [])]}
         placeholder=""
         value={inputValue(value)}
         onChange={(event: React.ChangeEvent<HTMLSelectElement>) =>
           onChange(field.key, event.currentTarget.value)
         }
       />
     );
   ```
   В компоненте `Select` из `@krona/ui/src/components/Select.tsx:50, 84-88`:
   ```tsx
   const defaultPlaceholder = placeholder ?? t('ui.select.placeholder');
   ...
   {defaultPlaceholder && (
     <option value="" disabled>
       {defaultPlaceholder}
     </option>
   )}
   ```
   Передача `placeholder=""` делает `defaultPlaceholder` пустой строкой (falsy). Опция `<option value="" disabled>` не рендерится.
   Если значение поля в `values` еще не задано (`undefined`), `inputValue` возвращает `""`.
   По стандарту HTML, если у `<select>` нет опции с `value=""`, браузер автоматически отображает первую опцию из списка `options`.

2. **Файл:строка:** `apps/admin/src/platform/PlatformGeneratedSettings.tsx:122, 134`.

3. **Сценарий отказа:**
   - Модуль имеет настройку `log_level` со значениями `['info', 'warn', 'error']`. В `values` значение отсутствует (`undefined`).
   - Администратор открывает страницу. В выпадающем списке `Select` браузер отображает `'info'`.
   - Администратор видит `'info'`, считает, что значение уже установлено, и нажимает кнопку «Сохранить».
   - Событие `onChange` не возникало. В сохраняемый объект настройка `log_level` не попадает (остается `undefined`).
   - Если администратор пытается кликнуть на выпадающий список и выбрать `'info'`, браузер считает этот пункт уже выбранным и не генерирует событие `change`. Выбрать первый пункт невозможно без предварительного переключения на другой пункт.

4. **Уверенность:** подтверждено.

5. **Severity:** Medium.

6. **Рекомендация:**
   Не передавать `placeholder=""`. Позволить `Select` использовать плейсхолдер по умолчанию из словаря (`t('ui.select.placeholder')`), либо явно передавать локализованный плейсхолдер.

---

### STYLE-IMPORT-1. Операторы `import` в конце файла

1. **Суть:**
   В `apps/admin/src/platform/PlatformGeneratedSettings.tsx:231-232`:
   ```tsx
   229:   );
   230: }
   231: import React from 'react';
   232: import { Card, Checkbox, EmptyState, Input, Select, Textarea } from '@krona/ui';
   ```
   Импорты библиотеки React и UI-компонентов помещены в самом низу файла после функции `PlatformGeneratedSettings`.
   Это грубое нарушение стиля и конвенций TypeScript/ESLint (правило `import/first`), снижающее читаемость и повышающее риск регрессий при бандлинге.

2. **Файл:строка:** `apps/admin/src/platform/PlatformGeneratedSettings.tsx:231-232`.

3. **Уверенность:** подтверждено.

4. **Severity:** Low.

---

## 7. Сводная таблица находок

| ID | Область | Описание | Файл:строка | Уверенность | Severity |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **VAC-TEST-1** | Тесты / CI | Тест `PlatformGeneratedSettings.test.tsx` не виден Vitest и не исполняется в CI | `apps/admin/src/platform/PlatformGeneratedSettings.test.tsx:1`, `vitest.config.ts:7` | Подтверждено | **High** |
| **MONEY-PREC-1** | Деньги / Точность | `inputValue` сбрасывает `bigint` в `""`; пропускает `number` на денежном пути | `apps/admin/src/platform/PlatformGeneratedSettings.tsx:35-37` | Подтверждено | **High** |
| **SEC-PROTO-1** | Безопасность / Prototype | Небезопасное чтение `errors[field.key]` крашит React при совпадении с `Object.prototype` | `apps/admin/src/platform/PlatformGeneratedSettings.tsx:219-220` | Подтверждено | **Medium** |
| **I18N-HARDCODE-1** | Локализация | Хардкод строк `'Minor units'` и `EmptyState` на английском языке | `apps/admin/src/platform/PlatformGeneratedSettings.tsx:74, 205` | Подтверждено | **Medium** |
| **UI-SELECT-1** | UI / Форма | `placeholder=""` скрывает пустую опцию, вызывая ложный выбор первого пункта | `apps/admin/src/platform/PlatformGeneratedSettings.tsx:122` | Подтверждено | **Medium** |
| **ROBUST-VALUES-1** | Устойчивость | Отсутствует дефолт `values = {}` (падение при `values == null`) | `apps/admin/src/platform/PlatformGeneratedSettings.tsx:198` | Подтверждено | **Low** |
| **TEST-COV-1** | Качество тестов | `onChange` не покрыт тестами для 6 типов полей из 9; нет DOM-рендера | `apps/admin/src/platform/PlatformGeneratedSettings.test.tsx:162` | Подтверждено | **Low** |
| **STYLE-IMPORT-1** | Качество кода | Импорты `React` и `@krona/ui` вынесены в самый конец файла | `apps/admin/src/platform/PlatformGeneratedSettings.tsx:231-232` | Подтверждено | **Low** |

---

## 8. Заключение

Пулл-реквест `#206` влил реализацию `PlatformGeneratedSettings` с **ложно-зеленым CI**: тесты компонента не запускались стандартным `npm test` из-за некорректного расположения файла.
В коде содержатся критические дефекты обработки денег (`bigint` стирается), стабильности (краш React из-за `Object.prototype`), локализации и UX формы `Select`.
Рекомендуется отправить на доработку исполнителю.
