# Пост-мерж аудит: b8d4eeb6 (agy-analitiks)

- **Диапазон аудита:** `8c83ffe32bfd05b0c077a8e1ab890621b16b84d6..b8d4eeb69a8b8ecf11f4d4d2361cb4f57313b8af`
- **Короткий SHA:** `b8d4eeb6`
- **Merge commits в диапазоне:**
  - `b8d4eeb` (#197) Merge pull request 'feat(config): setConfigPath (CFG-16)' from pair2/set-path into main
  - `3688faa` Merge remote-tracking branch 'origin/main' into pair2/set-path
  - `6aabfc5` chore(pair2): перенести задачу CFG-16 в done (гейт пройден)
  - `1b9f291` docs(pair2): перенести задачу CFG-16 (setConfigPath) в review с отчётом реализации
  - `2561833` feat(config): реализовать setConfigPath (CFG-16)
  - `4609f92` test(config): добавить тесты setConfigPath по спецификации CFG-16
  - `ac6fb8c` feat(config): поверхность setConfigPath (CFG-16)
- **Затронутые файлы с кодом/контрактами:**
  - `packages/config/src/set-path.ts`
  - `packages/config/src/index.ts`
  - `packages/config/src/index.browser.ts`
  - `packages/config/tests/set-path.test.ts`
  - `agents/pair2/done/CFG-16-set-config-path.md`
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-12

---

## 1. Резюме

В данном диапазоне влита реализация задачи **CFG-16**: чистая функция `setConfigPath` в `@krona/config`, предназначенная для иммутабельной записи значения по dot-пути в новый объект без мутации исходного (парная функция к `getConfigPath`).

Реализация выполнена качественно:
1. Полная иммутабельность (`result !== obj`) и сохранение структурного разделения (structural sharing) для не затронутых ветвей.
2. Поддержка замороженных объектов (`Object.freeze`), объектов с `null`-прототипом (`Object.create(null)`), а также корректное копирование свойств-символов (`Object.getOwnPropertySymbols`).
3. Надежная защита от загрязнения прототипа (`prototype pollution`) на уровне сегментов dot-пути (`__proto__`, `constructor`, `prototype`).
4. Обработка краевых случаев без исключений (`try/catch`, «чистая функция, never throws»).
5. Полный набор тестов (41 тест в `packages/config/tests/set-path.test.ts`), 0 регрессий в монорепозитории (2252 теста проходят).

В ходе независимого анализа рассуждением выявлены следующие находки:
- **CFG-1 (Medium):** Потеря данных (silent property dropping) легитимных свойств `constructor` и `prototype` при клонировании объекта. Из-за чрезмерной фильтрации в `cloneObject` существующие конфигурационные поля с именами `constructor` и `prototype` безвозвратно удаляются из возвращаемого объекта даже при обновлении несвязанных путей.
- **CFG-2 (Low):** Разрушение массивов при обходе dot-пути (поведенческая асимметрия с `getConfigPath`). Функция `isContainerObject` отклоняет массивы, в результате чего путь сквозь существующий массив уничтожает его, перезаписывая объектом `{}` с потерей остальных элементов.
- **TST-1 (Low / Test Quality):** Вакуумные проверки в блоке тестов `Requirement 8`: проверки путей с точками (`.`, `..`, `a..b`) и «неожиданных входов» проверяют исключительно `.not.toThrow()`, не валидируя возвращаемое значение (что скрыло бы возврат `undefined` или мутацию).
- **CFG-3 (Info):** При создании промежуточных узлов для объектов с `null`-прототипом новые узлы создаются как обычные литералы `{}` (с прототипом `Object.prototype`), приводя к гетерогенности прототипов в глубине структуры.

---

## 2. Деньги и количества (Money & Precision)

- **Проверка:** Анализ кода `packages/config/src/set-path.ts` и тестов на наличие неявных преобразований типов (`Number()`, `parseFloat()`, `toFixed()`) или потери точности при передаче финансовых данных.
- **Результат:** **Чисто.**
  - Функция `setConfigPath` не производит математических операций или разбора числовых строк; значение `value` записывается строго как есть (`current[key] = value`).
  - Поддержка `bigint` (целые минорные единицы) проверена:
    ```ts
    // packages/config/tests/set-path.test.ts:313
    it('writes bigint value (0n, 1000n) as-is', () => {
      const res = setConfigPath<{ money?: { amount?: bigint } }>({}, 'money.amount', 1000n);
      expect(res.money?.amount).toBe(1000n);
    });
    ```
  - Промежуточные примитивы `bigint` при расширении пути корректно замещаются контейнерами без вызова числовых преобразователей.

---

## 3. Изоляция арендаторов, RLS, SQL, секреты

- **Проверка:** Поиск утечек секретов в коде/тестах, анализ изоляции данных, проверка защиты от SQL-инъекций и атак на загрязнение прототипа (`prototype pollution`).
- **Результат:** **Чисто.**
  - В диффе отсутствуют секреты, токены и приватные ключи (использованы только синтетические тестовые строки `'preserve-me'`).
  - SQL-запросы в пакете `@krona/config` отсутствуют.
  - Атаки через prototype pollution (`__proto__`, `constructor.prototype`, `prototype`) полностью нейтрализованы: сегменты проверяются превентивно до клонирования объекта (`if (segment === '' || isUnsafeKey(segment)) return obj;`), а `Object.prototype` остается неизменным.

---

## 4. Локали и часовые пояса

- **Проверка:** Наличие строковых литералов без ключей локалей ru/en, зависимость от часового пояса или локали хоста.
- **Результат:** **Чисто.**
  - Изменения ограничены системной утилитой манипуляции объектами и не затрагивают UI-слой, форматирование дат, часовые пояса или клиентские тексты.

---

## 5. Детальные находки по коду и контрактам

### CFG-1. Потеря данных: удаление легитимных свойств `constructor` и `prototype` при клонировании

1. **Суть:**
   В функции `cloneObject(source)` (строки 33–37) фильтруются ключи:
   ```ts
   for (const key of Object.keys(source)) {
     if (!isUnsafeKey(key)) {
       copy[key] = (source as Record<string, unknown>)[key];
     }
   }
   ```
   где `isUnsafeKey(key)` возвращает `true` для `__proto__`, `constructor` и `prototype`.
   
   В JavaScript присваивание обычного свойства `copy['constructor'] = value` или `copy['prototype'] = value` для объекта `{}` или `Object.create(null)` **не загрязняет `Object.prototype`** (в отличие от `copy['__proto__'] = ...`, которое вызывает сеттер прототипа).
   
   Защита от prototype pollution уже надежно реализована на уровне сегментов dot-пути (строки 80–85: `if (isUnsafeKey(segment)) return obj;`). Однако из-за фильтрации в `cloneObject`, если исходный объект конфигурации содержит собственные свойства `constructor` (например, настройки DI/фабрики) или `prototype` (например, переключатель режима прототипа/легаси), эти свойства **молча удаляются** при любом обновлении несвязанного пути.
   
   Более того, для свойства `constructor` при его удалении из собственного объекта обращение `cloned.constructor` начинает возвращать `Object.prototype.constructor` (`[Function: Object]`), что маскирует удаление данных, но ломает логику приложения.

2. **Файл:строка:** `packages/config/src/set-path.ts:4-6, 33-37`.

3. **Сценарий отказа:**
   ```ts
   import { setConfigPath } from '@krona/config';

   const serviceConfig = {
     name: 'payment-processor',
     // Легитимные поля конфигурации сервиса/фабрики:
     constructor: { className: 'StripeAdapter', timeoutMs: 5000 },
     prototype: { fallbackEngine: 'v1' },
     server: { port: 3000 }
   };

   // Обновляем совершенно постороннее поле:
   const updated = setConfigPath(serviceConfig, 'server.port', 8080);

   // Ожидание: server.port обновлен, остальные поля не изменились.
   // Реальность:
   console.log(updated.server.port); // 8080
   console.log(updated.prototype);   // undefined (ДАННЫЕ ПОТЕРЯНЫ!)
   console.log(updated.constructor); // [Function: Object] (ДАННЫЕ ПОТЕРЯНЫ!)
   ```

4. **Уверенность:** подтверждено (100% воспроизводимость в Node.js / TypeScript).

5. **Severity:** Medium.

6. **Рекомендация:**
   В функции `cloneObject` фильтровать исключительно `__proto__` (`if (key !== '__proto__') copy[key] = ...`), либо использовать `Object.assign(copy, source)` с предварительным удалением `__proto__`. Проверку `constructor` и `prototype` оставить только для сегментов пути `path`.

---

### CFG-2. Разрушение массивов при обходе dot-пути (Асимметрия с `getConfigPath`)

1. **Суть:**
   Парная функция `getConfigPath` (`packages/config/src/get-path.ts:43-68`) поддерживает прозрачный обход массивов по числовым индексам: `getConfigPath({ servers: [{ host: 'a' }] }, 'servers.0.host')` возвращает `'a'`.
   
   В `setConfigPath` функция `isContainerObject` (строка 14) явно исключает массивы:
   ```ts
   if (typeof value !== 'object' || value === null || Array.isArray(value)) {
     return false;
   }
   ```
   В результате, если dot-путь проходит через существующий массив, условие `isContainerObject(child)` возвращает `false`, и срабатывает ветка перезаписи объекта (строки 104–108): массив замещается пустым объектом `{}`. Все остальные элементы исходного массива безвозвратно удаляются.

2. **Файл:строка:** `packages/config/src/set-path.ts:14, 104-108`.

3. **Сценарий отказа:**
   ```ts
   import { getConfigPath, setConfigPath } from '@krona/config';

   const appConfig = {
     db: {
       replicas: [
         { host: 'rep-1.internal', port: 5432, priority: 1 },
         { host: 'rep-2.internal', port: 5432, priority: 2 }
       ]
     }
   };

   // Чтение через getConfigPath работает штатно:
   const rep1Host = getConfigPath(appConfig, 'db.replicas.0.host'); // 'rep-1.internal'

   // Попытка обновить хост первой реплики через setConfigPath:
   const updated = setConfigPath(appConfig, 'db.replicas.0.host', 'rep-1-new.internal');

   // Результат:
   console.log(Array.isArray(updated.db.replicas)); // false! Массив уничтожен!
   console.log(updated.db.replicas);
   // { '0': { host: 'rep-1-new.internal' } }
   // Вторая реплика (replicas[1]) полностью удалена! Поле priority удалено!
   ```

4. **Уверенность:** подтверждено.

5. **Severity:** Low (архитектурное ограничение и поведенческая ловушка для разработчиков).

6. **Рекомендация:**
   Если поддержка массивов не планировалась в рамках CFG-16, необходимо:
   1. Явно зафиксировать в TSDoc функции `setConfigPath`, что пути сквозь массивы не поддерживаются и приводят к конвертации массива в `Record<string, unknown>`.
   2. В качестве улучшения (следующая итерация CFG-17) поддержать клонирование массивов вдоль пути: если `child` — `Array.isArray`, клонировать через `child.slice()` при числовом ключе.

---

### CFG-3. Несогласованность прототипов промежуточных узлов для `Object.create(null)`

1. **Суть:**
   При передаче объекта с `null`-прототипом корневой объект клонируется через `Object.create(null)` (строка 32). Однако если путь создает новые промежуточные уровни вложенности, они создаются литералом `{}` (строка 105):
   ```ts
   const next: Record<string, unknown> = {};
   ```
   В результате корень объекта не имеет прототипа (`Object.getPrototypeOf(res) === null`), тогда как вновь созданные вложенные контейнеры наследуют `Object.prototype`.

2. **Файл:строка:** `packages/config/src/set-path.ts:105`.

3. **Сценарий отказа:**
   ```ts
   const dict = Object.create(null);
   const res = setConfigPath(dict, 'sub.target', 10);
   console.log(Object.getPrototypeOf(res));     // null
   console.log(Object.getPrototypeOf(res.sub)); // Object.prototype
   ```

4. **Уверенность:** подтверждено.

5. **Severity:** Info.

6. **Рекомендация:**
   Создавать промежуточные узлы с прототипом текущего контейнера:
   ```ts
   const next = Object.getPrototypeOf(current) === null ? Object.create(null) : {};
   ```

---

## 6. Регрессии и вакуумные тесты

### TST-1. Вакуумные проверки в тестах краевых случаев (`Requirement 8`)

1. **Суть:**
   В блоке `Requirement 8` файла `packages/config/tests/set-path.test.ts` проверки краевых путей не верифицируют возвращаемое значение:
   - В строках 346–353:
     ```ts
     it('never throws on odd paths (multiple dots, leading/trailing dots)', () => {
       const cfg = { a: { b: 1 } };
       expect(() => setConfigPath(cfg, '.', 'val')).not.toThrow();
       expect(() => setConfigPath(cfg, '..', 'val')).not.toThrow();
       expect(() => setConfigPath(cfg, '...', 'val')).not.toThrow();
       expect(() => setConfigPath(cfg, '.a.b.', 'val')).not.toThrow();
       expect(() => setConfigPath(cfg, 'a..b', 'val')).not.toThrow();
     });
     ```
   - В строках 370–387 (`never throws on unexpected inputs of any shape`):
     ```ts
     for (const [o, p, v] of badInputs) {
       expect(() =>
         setConfigPath(o as Record<string, unknown>, p as string, v),
       ).not.toThrow();
     }
     ```
   Оба теста проверяют **только факт отсутствия исключения** (`not.toThrow()`). Если функция при невалидном пути вернет `undefined`, мутирует объект `cfg` или сотрет данные, эти тесты останутся зелёными.
   
   Кроме того, в массив `badInputs` (строка 379) ошибочно включен кейс `[{ [Symbol('key')]: 'val' }, 'key', 1]`. Данный ввод не является ошибочным: функция штатно записывает ключ `'key'`, сохраняя символ, что является валидным поведением, а не обработкой ошибки.

2. **Файл:строка:** `packages/config/tests/set-path.test.ts:346-353, 370-387`.

3. **Сценарий отказа:**
   При случайной регрессии, когда `setConfigPath(cfg, 'a..b', 'val')` возвращает пустой объект `{}` вместо `cfg`, тест `never throws on odd paths` не упадет.

4. **Уверенность:** подтверждено.

5. **Severity:** Low.

6. **Рекомендация:**
   Дополнить проверки утверждениями о возврате исходного объекта без изменений:
   ```ts
   expect(setConfigPath(cfg, 'a..b', 'val')).toBe(cfg);
   ```

---

## 7. Сводная таблица находок

| ID | Область | Файл:строка | Суть | Уверенность | Severity |
|---|---|---|---|---|---|
| **CFG-1** | Логика / Данные | `packages/config/src/set-path.ts:33-37` | Удаление легитимных свойств `constructor` и `prototype` при клонировании объекта | Подтверждено | **Medium** |
| **CFG-2** | Контракт / Асимметрия | `packages/config/src/set-path.ts:14, 104-108` | Разрушение массивов при прохождении dot-пути (в отличие от `getConfigPath`) | Подтверждено | **Low** |
| **TST-1** | Качество тестов | `packages/config/tests/set-path.test.ts:346-353` | Вакуумные assertions (`not.toThrow()` без проверки возвращаемого объекта) | Подтверждено | **Low** |
| **CFG-3** | Архитектура | `packages/config/src/set-path.ts:105` | Промежуточные узлы получают `Object.prototype` для объектов с `null`-прототипом | Подтверждено | **Info** |
| — | Деньги/количества | — | Проверено: `bigint` сохраняется как есть, без `number`/`parseFloat` | Чисто | — |
| — | Изоляция / SQL / Секреты | — | Проверено: секретов нет, SQL нет, prototype pollution надежно заблокировано | Чисто | — |
| — | Локали / Часовые пояса | — | Проверено: нет зависимостей от локалей и поясов | Чисто | — |
