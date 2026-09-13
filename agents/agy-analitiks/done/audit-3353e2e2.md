# Пост-мерж аудит: 3353e2e2 (agy-analitiks)

- **Диапазон аудита:** `0b1a507e5a3138c28a2b4b40f69d8050a405d8a2..3353e2e28e8d0ccafa032793b913bb3c20ad0d6b`
- **Короткий SHA:** `3353e2e2`
- **Merge commits в диапазоне:**
  - `868210e` (#236) feat(api): маршруты событий в createModuleHost (FND-API-8) from pair3/host-events into main
  - `0bf2958` (#237) feat(contracts): buildPromoteTargetIndex (FND-CONTRACT-3) from pair6/promote-index into main
  - `3353e2e` (#238) chore(agents): раздать три рабочие полосы (UI-слоты, DELETE, индекс сущностей) from dispatch/round8 into main
- **Затронутые файлы с кодом/контрактами:**
  - `apps/api/src/module-host.ts`
  - `apps/api/tests/module-host.test.ts`
  - `packages/contracts/src/index.ts`
  - `packages/contracts/src/promote-index.ts`
  - `packages/contracts/tests/promote-index.test.ts`
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-14

---

## 1. Резюме

В аудитный диапазон `0b1a507e..3353e2e2` вошли два ключевых функциональных инкремента фундамента и диспетчеризация новых задач:
1. **FND-API-8 (`apps/api`):** Интеграция маршрутов событий `buildModuleEventRoutes` в `createModuleHost`, вычисление `eventRoutes` при инициализации хоста и метод запроса слушателей `subscribersOf(event)`.
2. **FND-CONTRACT-3 (`packages/contracts`):** Новая чистая функция `buildPromoteTargetIndex`, строящая индекс допустимых кросс-блочных переводов объектов (`PromoteTargetIndex`) на основе манифестов блоков, с разделением на доступные маршруты (`routes`) и недоступные (`unavailable`).
3. **Диспетчеризация (`3353e2e`):** Раздача заданий в `inbox` парным процессам (FND-API-9, FND-DB-3, FND-CONTRACT-4) и обновление счётчиков в `VALIDATION-REPORT.md`.

В ходе независимого анализа изменённого кода выявлены следующие замечания:
- **PROMOTE-1 (Medium):** Коллизия коротких имён (`shortName`) модулей в `buildPromoteTargetIndex`: стратегия «первый побеждает» (`first-wins`) без возврата ошибки приводит к зависимости от порядка манифестов и риску скрытого затенения (shadowing) целевых сущностей.
- **PROMOTE-2 (Low / Contract Sync):** Расхождение регулярных выражений валидации `target` между `validate-manifest.ts` (`/^[a-z][a-z0-9]*\.[A-Z][A-Za-z0-9]*$/`) и `promote-index.ts` (`/^[a-z0-9]+$/` для блока).
- **TEST-1 (Low / Rigor):** Недостаточная строгость теста на семантику первой ошибки в `promote-index.test.ts` (одинаковый код ошибки на обоих элементах массива).

Остальные разделы контракта (деньги, изоляция арендаторов, SQL, секреты, отражение ввода, локали/таймзоны, отсутствие вакуумных тестов) соблюдены безупречно.

---

## 2. Деньги и количества (Money & Precision)

- **Статус:** Чисто.
- В изменённых файлах (`apps/api/src/module-host.ts`, `packages/contracts/src/promote-index.ts`) операции с денежными суммами и валютами отсутствуют.
- Методы `Number`, `parseFloat`, `toFixed` в диффе не используются.
- Требование FND-CONTRACT-3 §12 и FND-API-8 §8 («без `Number`/`parseFloat`/`toFixed`») полностью соблюдено.

---

## 3. Изоляция арендаторов, RLS, SQL, секреты, отражение ввода

- **Статус:** Чисто.
- **Секреты:** В диффе отсутствуют токены, пароли, ключи доступа или приватные константы.
- **SQL / инъекции:** Модифицированные файлы относятся к уровню контрактов манифестов и маршрутизации хоста API; прямой работы с базой данных или генерации SQL нет.
- **Отражение ввода (Reflected Input):** Все возвращаемые ошибки `ValidationError` используют статические строковые литералы для `field` и `reason` (например, `{ field: 'promoteTargets', reason: 'invalid_target' }`). Пользовательские значения (`target`, `id` и т.д.) в текст ошибки не интерполируются, что исключает утечку непроверенных данных и injection-векторы.
- **Prototype Safety & Immutability:**
  - Проверка полей манифестов выполняется через безопасную функцию `hasOwn` (`Object.prototype.hasOwnProperty.call`).
  - Коллекции для индексации (`seenModuleIds`, `seenPairs`, `subscribersMap`, `manifestsByShortName`) реализованы на базе нативных `Set` и `Map`, что исключает атаки типа Prototype Pollution (`__proto__`, `constructor`, `toString`).
  - Возвращаемые структуры глубоко заморожены через `Object.freeze` (включая внутренние массивы `routes`, `unavailable` и отдельные объекты маршрутов).
  - В `apps/api/src/module-host.ts` метод `subscribersOf` возвращает замороженные копии массивов подписчиков, мутация которых извне не влияет на состояние host'а.

---

## 4. Локали, таймзоны и окружение хоста

- **Статус:** Чисто.
- В `packages/contracts/src/promote-index.ts` сортировка `routes` и `unavailable` реализована через функцию `compareAsc`:
  ```ts
  function compareAsc(a: string, b: string): number {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  }
  ```
  Используется прямое посимвольное сравнение кодовых точек UTF-16 операторами `<` и `>`, без вызова `localeCompare`. Это гарантирует абсолютную воспроизводимость и независимость порядка от локали операционной системы хоста.
- Работа с датами и временными поясами (`Date`, timezone) в коде отсутствует (вызов `new Date()` присутствует исключительно в негативном тесте на передачу не-строкового аргумента в `subscribersOf`).

---

## 5. Детальные находки по изменённому коду

### PROMOTE-1. Коллизия коротких имён модулей (`shortName`): «первый побеждает» без ошибки
- **Суть:** В `packages/contracts/src/promote-index.ts`:
  ```ts
  const lastDotIndex = id.lastIndexOf('.');
  const shortName = id.slice(lastDotIndex + 1);
  if (!manifestsByShortName.has(shortName)) {
    manifestsByShortName.set(shortName, rec);
  }
  ```
  Поиск целевого модуля для кросс-блочного перевода (`target = '<block>.<Entity>'`) производится по `shortName` (последнему сегменту reverse-DNS `id`). При этом в Pass 1 контролируется уникальность только полного идентификатора модуля:
  ```ts
  if (seenModuleIds.has(id)) {
    return err(new ValidationError({ field: 'id', reason: 'duplicate_module_id' }));
  }
  ```
  Если в систему передаются два манифеста с одинаковым последним сегментом (например, базовый `ru.krona.crm` и плагин/расширение `ru.krona.plugins.crm`), `buildPromoteTargetIndex` не возвращает ошибку, а молча регистрирует в `manifestsByShortName` первый встреченный манифест. Второй манифест полностью затеневается.
- **Файл:строка:** `packages/contracts/src/promote-index.ts:94-97` (Pass 1) и использование `packages/contracts/src/promote-index.ts:172-201` (Pass 2).
- **Сценарий отказа:**
  Пусть установлены модули:
  1. `ru.krona.crm` (объявляет сущность `Deal`).
  2. `ru.krona.plugins.crm` (объявляет сущность `DealExtra`).
  3. `ru.krona.communication` с `promoteTargets: [{ target: 'crm.DealExtra', ... }]`.

  Если массив передан в порядке `[ru.krona.crm, ru.krona.plugins.crm, ru.krona.communication]`:
  - `manifestsByShortName.get('crm')` возвращает `ru.krona.crm`.
  - Поиск сущности `DealExtra` в `ru.krona.crm` терпит неудачу.
  - Функция возвращает ошибку `err({ field: 'promoteTargets', reason: 'unknown_target_entity' })`, считая конфигурацию некорректной, несмотря на то что блок с сущностью `DealExtra` установлен.
  Если порядок элементов в массиве инвертирован (`[plugins.crm, crm, ...]`), то `DealExtra` успешно свяжется с `ru.krona.plugins.crm`, но попытка перевести в `crm.Deal` упадет с `unknown_target_entity`.
- **Уверенность:** Подтверждено.
- **Severity:** Medium.
- **Рекомендация:**
  1. Либо явно возвращать `err(new ValidationError({ field: 'id', reason: 'duplicate_short_name' }))` при обнаружении дубликата последнего сегмента `id`.
  2. Либо закрепить на уровне архитектуры платформы инвариант, что идентификаторы модулей обязаны иметь формат строго `ru.krona.<block>` (ровно 3 сегмента), исключая возможность совпадения коротких имён у разных модулей.

---

### PROMOTE-2. Расхождение формата `target` между `validate-manifest.ts` и `promote-index.ts`
- **Суть:** В валидаторе манифестов `packages/contracts/src/validate-manifest.ts:25`:
  ```ts
  const PROMOTE_TARGET_RE = /^[a-z][a-z0-9]*\.[A-Z][A-Za-z0-9]*$/;
  ```
  Имя блока в `target` обязано начинаться со строчной латинской буквы (`^[a-z]`).
  В `packages/contracts/src/promote-index.ts:30`:
  ```ts
  const TARGET_BLOCK_RE = /^[a-z0-9]+$/;
  ```
  Здесь имя блока может начинаться с цифры (`^[a-z0-9]+$`), что соответствовало буквальному тексту спецификации FND-CONTRACT-3 §4. Это приводит к расхождению правил валидации внутри одного пакета `@krona/contracts`.
- **Файл:строка:** `packages/contracts/src/promote-index.ts:30` vs `packages/contracts/src/validate-manifest.ts:25`.
- **Сценарий отказа:** Манифест с целью `3dparty.Viewer` будет отклонён функцией `validateBlockManifest` (`invalid_type`), но будет признан валидным функцией `buildPromoteTargetIndex`.
- **Уверенность:** Подтверждено.
- **Severity:** Low.
- **Рекомендация:** Синхронизировать регулярные выражения в `@krona/contracts`, вынеся общее определение `PROMOTE_TARGET_RE` / `TARGET_BLOCK_RE`.

---

### TEST-1. Недостаточная различимость в тесте порядка первой ошибки
- **Суть:** В тесте `packages/contracts/tests/promote-index.test.ts:561-566`:
  ```ts
  it('returns first error when multiple errors exist', () => {
    const res = buildPromoteTargetIndex([null, { id: 'invalid' }]);
    assertValidationError(res, {
      field: 'id',
      reason: 'invalid_id',
    });
  });
  ```
  Оба переданных элемента (`null` и `{ id: 'invalid' }`) порождают одну и ту же ошибку: `{ field: 'id', reason: 'invalid_id' }`. Тест пройдет успешно, даже если валидатор начнет проверку с конца массива или пропустит первый элемент.
  Кроме того, разделение валидации на два прохода (Pass 1 по ID всех элементов, Pass 2 по `promoteTargets`) приводит к тому, что ошибка формата `id` во втором манифесте (`manifests[1]`) будет возвращена раньше, чем синтаксическая ошибка `promoteTargets` в первом манифесте (`manifests[0]`).
- **Файл:строка:** `packages/contracts/tests/promote-index.test.ts:561-566`, `packages/contracts/src/promote-index.ts:72-105`.
- **Сценарий отказа:** При вводе:
  ```ts
  buildPromoteTargetIndex([
    { id: 'ru.krona.crm', entities: ['Deal'], promoteTargets: 'not_an_array' },
    { id: 'invalid_id' }
  ])
  ```
  Будет возвращена ошибка `{ field: 'id', reason: 'invalid_id' }` (Pass 1 по элементу 1), а не ошибка на `manifests[0].promoteTargets`.
- **Уверенность:** Подтверждено.
- **Severity:** Low.
- **Рекомендация:** В тестовом наборе использовать разнородные ошибки (например, невалидный тип первого элемента и дубликат ID) и зафиксировать в спецификации контракт двухпроходной валидации (структурные ошибки модулей имеют приоритет над семантическими ошибками маршрутизации).

---

### HOST-1. Контроль FND-API-8 в `apps/api/src/module-host.ts`
- **Статус:** Подтверждено, дефектов не обнаружено (чисто).
- **Анализ реализации:**
  1. Вызов `buildModuleEventRoutes` осуществляется строго один раз в ходе фабричной функции `createModuleHost`.
  2. Манифесты без `eventsEmitted`/`eventsConsumed` безопасно нормализуются в пустые массивы (`hasOwn(m, ...) && Array.isArray(...)`).
  3. Ошибки маршрутизации событий (`event_out_of_namespace`, `duplicate_emitter`, `invalid_event`) транслируются наружу без искажений.
  4. Метод `subscribersOf`:
     - Для любого не-строкового ввода (`null`, `undefined`, числа, объекты) безопасно возвращает frozen-массив `EMPTY_SUBSCRIBERS`.
     - Запросы `'__proto__'`, `'constructor'`, `'toString'` возвращают `[]` благодаря использованию `Map`.
     - Массивы подписчиков заморожены при инициализации, мутация результата не влияет на внутреннее состояние хоста.
  5. Обратная совместимость: все 52 теста `module-host.test.ts` полностью зеленые, поведение `moduleIds` и `handle` не изменено.

---

## 6. Регрессии и вакуумные тесты

- **Статус:** Чисто.
- Проанализированы все добавленные тесты:
  - `apps/api/tests/module-host.test.ts` (18 новых тестов в блоке `createModuleHost event routing (FND-API-8)`).
  - `packages/contracts/tests/promote-index.test.ts` (26 тестов, покрывающих требования FND-CONTRACT-3).
- В диффе отсутствуют `.skip`, `.only`, `it.fails`, пустые блоки `catch` или тавтологические проверки.
- Проверки используют строгие хелперы `assertOk` и `assertValidationError`, гарантирующие выброс исключения при получении неожиданного статуса `Result`.

---

## 7. Сводная таблица находок

| ID | Область | Файл:строка | Суть | Уверенность | Severity |
|---|---|---|---|---|---|
| **PROMOTE-1** | Контракты / Архитектура | `packages/contracts/src/promote-index.ts:94-97` | Коллизия `shortName` модулей: first-wins без ошибки, риск затенения и зависимость от порядка | Подтверждено | Medium |
| **PROMOTE-2** | Контракты / Валидация | `packages/contracts/src/promote-index.ts:30` | Рассинхронизация regex для `target` между `validate-manifest.ts` и `promote-index.ts` | Подтверждено | Low |
| **TEST-1** | Тесты | `packages/contracts/tests/promote-index.test.ts:561` | Тест первой ошибки использует одинаковый код ошибки на обоих элементах | Подтверждено | Low |
| **HOST-1** | API Host | `apps/api/src/module-host.ts:96-148` | Интеграция `eventRoutes` и `subscribersOf` | Подтверждено (чисто) | Info / Чисто |
| **MONEY-1** | Деньги / Точность | — | Денежные пути в диффе отсутствуют; float/number не используются | Подтверждено (чисто) | Info / Чисто |
| **SEC-1** | Безопасность / RLS / SQL | — | SQL, секреты, reflected input отсутствуют; Prototype-safe | Подтверждено (чисто) | Info / Чисто |
| **LOC-1** | Локали / Таймзоны | `packages/contracts/src/promote-index.ts:43` | Сортировка по кодовым точкам без `localeCompare`; нет привязки к поясу | Подтверждено (чисто) | Info / Чисто |
