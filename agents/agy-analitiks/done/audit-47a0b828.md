# Пост-мерж аудит: 47a0b828 (agy-analitiks)

- **Диапазон аудита:** `8e49e22a8190fe7377ae379e62272a04a29a6863..47a0b82852ecb2718b0f352ad3aebf21231ebe72`
- **Короткий SHA:** `47a0b828`
- **Merge commits в диапазоне:**
  - `47a0b82` (#253) Merge pull request 'feat(contracts): diffBlockManifests (FND-CTR-5)' from pair/manifest-diff into main
- **Коммиты в PR:**
  - `0fcea13` chore(pair): перенести задачу FND-CTR-5 в done (гейт пройден)
  - `2bee50e` docs(pair): move FND-CTR-5 to review with coder report
  - `8417ae4` feat(contracts): implement diffBlockManifests
  - `03f11eb` test(contracts): tests for diffBlockManifests per FND-CTR-5
  - `f2103d6` feat(contracts): surface diffBlockManifests
- **Затронутые файлы:**
  - `packages/contracts/src/manifest-diff.ts` (новый файл реализации)
  - `packages/contracts/src/index.ts` (публичный экспорт)
  - `packages/contracts/tests/manifest-diff.test.ts` (набор юнит-тестов)
  - `agents/pair/done/FND-CTR-5-manifest-diff.md` (спецификация и отчёт кодера)
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-14

---

## 1. Резюме

В аудитном диапазоне `8e49e22a..47a0b828` влит пул-реквест **PR #253 (`feat(contracts): diffBlockManifests (FND-CTR-5)`)**, реализующий функцию вычисления диффа манифестов модулей `diffBlockManifests` при обновлении версий блока на хосте.

Функция предназначена для административного контроля перед накатыванием новой версии модуля:
- выявляет появление новых прав доступа (`requiresReconsent = true`), исключая скрытое повышение привилегий;
- выявляет ломающие удаления (`hasBreakingRemovals = true`): отзыв прав, исчезновение сущностей без владельца или изменение смонтированного `apiPrefix`;
- дедуплицирует списки, сортирует их лексикографически без использования `localeCompare` (независимо от локали хоста);
- валидирует входные манифесты через `validateBlockManifest` и возвращает глубоко замороженный результат `ManifestDiff` через монаду `Result`, никогда не выбрасывая исключений (`throw`).

### Ключевые результаты аудита:

1. **Деньги и количества (Money & Precision):** **Чисто.**
   - Финансовые операции, числа с плавающей запятой, `number`, `parseFloat`, `toFixed`, операции деления и округления в диффе отсутствуют.
2. **Изоляция арендаторов, RLS, SQL, секреты, отражение ввода:** **Чисто.**
   - Функция детерминирована, чиста, работает в оперативной памяти и не имеет состояния тенанта.
   - Секреты в коде отсутствуют.
   - Отражение ввода отсутствует: сообщения об ошибках `ValidationError` используют константные токены `{ field: 'prev' | 'next' | 'id', reason: 'invalid_manifest' | 'module_mismatch' }`. Сырой ввод и идентификаторы не попадают в текст ошибок.
   - Безопасность прототипов: все чтения свойств изолированы через `Object.prototype.hasOwnProperty.call(manifest, prop)`. Защита от prototype pollution подтверждена тестами.
3. **Локализация и окружение:** **Чисто.**
   - Пользовательских строк интерфейса нет.
   - Сортировка списков выполнена строго по `<` / `>` (кодовые точки Unicode), `localeCompare` намеренно исключён.
   - Зависимости от таймзон и локали операционной системы отсутствуют.
4. **Качество тестов:** **Высокое.**
   - 29 тестов (657 строк), все ветки ошибок и краевые случаи покрыты, проглоченных ошибок, `skip` или `it.fails` нет.
5. **Выявленные замечания и архитектурные риски:**
   - **EXPORT-BROWSER-DRIFT-3 (Medium):** Повторение проблемы рассинхронизации клиентского и серверного энтрипоинтов пакета `@krona/contracts`. Функция `diffBlockManifests` и типы `ManifestDiff`, `ManifestListDiff`, `ManifestChangeKind` экспортированы в `src/index.ts` (Node-энтрипоинт), но полностью пропущены в `src/index.browser.ts`. Клиентские приложения (`apps/admin`) успешно проходят typecheck, но падают при сборке Vite / в рантайме браузера.
   - **DIFF-PREFIX-SYNTAX-VS-SEMANTIC-1 (Low):** `diffBlockManifests` сравнивает `apiPrefix` по строгой строковой эквивалентности (`===`) без канонической нормализации (`cleanPrefix`). Изменение завершающего слэша (`/api/v1` → `/api/v1/`) не меняет реальную маршрутизацию в `apps/api/src/module-route.ts`, но помечается как ломающее изменение (`hasBreakingRemovals = true`).
   - **CONTRACT-UNDEFINED-PROP-CASCADE-1 (Low):** Взаимодействие с неисправленным валидатором `validateBlockManifest`: передача объекта манифеста с явным `undefined` в опциональных полях (`eventsEmitted: undefined`, `optionalDependencies: undefined`) приводит к ошибке `invalid_manifest` вместо трактовки поля как пустого списка.
   - **DIFF-SCOPE-BLINDSPOT-1 (Info):** `ManifestDiff` не включает сравнение `promoteTargets` и `routes`, хотя удаление целей кросс-блочного перехода (`PromoteTarget`) является ломающим изменением для кнопок интерфейса хоста.

---

## 2. Деньги и количества (Money & Precision)

- **Статус:** Проверено, чисто.
- **Анализ:**
  - В файле `packages/contracts/src/manifest-diff.ts` финансовые сущности (`Money`, `MoneyTransport`, минорные единицы `bigint`, валютные коды) не используются.
  - Поиск вызовов `parseFloat`, `parseInt`, `toFixed`, `toPrecision`, `Math.*` по изменённым файлам: совпадений нет.
  - Числовые литералы используются исключительно в компараторе `compareAsc` (`-1`, `1`, `0`) и проверке длины массивов (`length > 0`).

---

## 3. Изоляция арендаторов, RLS, SQL, секреты, отражение ввода

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. **Секреты в диффе:** Пароли, API-ключи, токены и приватные данные отсутствуют. В тестах строка `SUPER_SECRET_KEY_12345` используется исключительно для верификации ненарушения изоляции ошибок.
  2. **SQL и инъекции:** Дифф не выполняет запросов к базе данных и не генерирует SQL-выражений.
  3. **Изоляция арендаторов / RLS:** Функция `diffBlockManifests` является детерминированной чистой функцией, принимающей два объекта и возвращающей их сопоставление. Состояние тенанта не затрагивается, глобальные хранилища не используются.
  4. **Отражение непроверенного ввода (Reflection of untrusted input):**
     Все точки конструирования ошибок валидации строго изолированы:
     - `err(new ValidationError({ field: 'prev', reason: 'invalid_manifest' }))` (строка 100);
     - `err(new ValidationError({ field: 'next', reason: 'invalid_manifest' }))` (строка 105);
     - `err(new ValidationError({ field: 'id', reason: 'module_mismatch' }))` (строка 115).
     Ни в одной из ветвей входные данные (значения манифеста, сырые `id` или невалидный payload) не интерполируются в `details` или `message` ошибки.
  5. **Prototype Safety и иммутабельность:**
     - Обращение к свойствам объектов реализовано через гвард `hasOwn(manifest, prop)`, использующий `Object.prototype.hasOwnProperty.call(obj, prop)`. Это защищает от prototype pollution, безопасно работает с объектами без прототипа (`Object.create(null)`) и игнорирует свойства из цепочки прототипов (проверено тестом `защита от prototype pollution (__proto__ / prototype chain)`).
     - Результат `ManifestDiff`, а также все вложенные структуры `ManifestListDiff`, массивы `added`, `removed` и объект `apiPrefixChanged` заморожены через `Object.freeze` (проверено тестом `иммутабельность и глубокая заморозка`).

---

## 4. Локализация и окружение (i18n & Environment)

- **Статус:** Проверено, чисто.
- **Анализ:**
  - Пользовательских строковых литералов в коде нет; все коды причин и полей являются фиксированными машинными токенами.
  - В функции `diffList` сортировка элементов списков выполнена через явный бинарный компаратор кодовых точек UTF-16:
    ```ts
    function compareAsc(a: string, b: string): number {
      if (a < b) return -1;
      if (a > b) return 1;
      return 0;
    }
    ```
    Использование `localeCompare` строго исключено (требование 5 спецификации FND-CTR-5). Порядок элементов `added` и `removed` гарантированно одинаков независимо от системной локали хоста (`LC_ALL`, `LANG`, ICU).
  - Отсутствуют вызовы `Date()`, `Intl.*` и зависимость от системного часового пояса `TZ`.

---

## 5. Регрессии и вакуумные тесты (Vacuum Tests & Coverage)

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. **Отсутствие проглоченных ошибок:** Реализация не использует пустых блоков `try..catch`. Непредвиденные типы аргументов отсекаются на уровне `validateBlockManifest`.
  2. **Вакуумные тесты:** В `packages/contracts/tests/manifest-diff.test.ts` полностью отсутствуют маркеры `skip`, `todo`, `it.fails`, `only`.
  3. **Полнота набора тестов:** Набор из 29 тестов детально проверяет:
     - невалидный `prev`, невалидный `next`, невалидность обоих аргументов;
     - несовпадение `id` модулей (`module_mismatch`);
     - отсутствие отражения сырых данных в ошибках;
     - заполнение версий (`fromVersion`, `toVersion`) и подстановку пустых строк;
     - корректность `added` / `removed` по всем пяти спискам;
     - дедупликацию повторяющихся элементов во входе;
     - независимость сортировки от локали;
     - поведение `apiPrefixChanged` (совпадение, появление, исчезновение, смена);
     - условия срабатывания `requiresReconsent` и `hasBreakingRemovals`;
     - случай полного совпадения («ничего не изменилось»);
     - глубокую заморозку (`Object.isFrozen`);
     - устойчивость к `__proto__` и прототипным свойствам;
     - отсутствие падений (`not.toThrow()`) на граничных типах (`Symbol`, `BigInt`, `RegExp`, `Date`, `NaN` и др.).

---

## 6. Детальные находки и архитектурный анализ

### EXPORT-BROWSER-DRIFT-3. Отсутствие экспорта `diffBlockManifests` и типов диффа в браузере

1. **Суть:**
   В `packages/contracts/src/index.ts` добавлен публичный экспорт:
   ```ts
   export {
     type ManifestChangeKind,
     type ManifestListDiff,
     type ManifestDiff,
     diffBlockManifests,
   } from './manifest-diff.js';
   ```
   Однако файл `packages/contracts/src/index.browser.ts` не был обновлен и не экспортирует ни функцию `diffBlockManifests`, ни интерфейсы типов `ManifestDiff`, `ManifestListDiff`, `ManifestChangeKind`.

   При этом в `packages/contracts/package.json` поле `"types"` указывает на общий энтрипоинт:
   ```json
   "exports": {
     ".": {
       "browser": "./src/index.browser.ts",
       "import": "./src/index.ts",
       "types": "./src/index.ts"
     }
   }
   ```

2. **Файл:строка:**
   - `packages/contracts/src/index.browser.ts:1-15`
   - `packages/contracts/src/index.ts:27-31`
   - `packages/contracts/package.json:8-13`

3. **Сценарий отказа (вход/состояние → неверный результат):**
   - **Состояние:** Разработчик панели управления (`apps/admin`) реализует модальное окно подтверждения обновления модуля (согласно цели FND-CTR-5: *«Прежде чем её накатить, хост обязан показать администратору, что именно изменится»*):
     ```ts
     import { diffBlockManifests, type ManifestDiff } from '@krona/contracts';
     ```
   - **Шаг 1 (TypeScript Check):** Компилятор `tsc` использует поле `"types": "./src/index.ts"`. Символы найдены, компиляция проходит с кодом 0.
   - **Шаг 2 (Сборка Vite / Рантайм браузера):** Бандлер `apps/admin` (Vite) разрешает экспорт через условие `"browser"`, указывающее на `src/index.browser.ts`.
   - **Результат:** Сборка или рантайм падает с ошибкой:
     ```
     SyntaxError: The requested module '@krona/contracts' does not provide an export named 'diffBlockManifests'
     ```
   - **Дополнительный фактор:** Сами типы `type ManifestDiff`, `type ManifestListDiff`, `type ManifestChangeKind` являются чисто декларативными конструкциями TypeScript с нулевым рантайм-следом и могут быть безопасно реэкспортированы в `index.browser.ts` без риска подтягивания Node.js зависимостей.

4. **Уверенность:** Подтверждено.

5. **Severity:** Medium.

6. **Рекомендация:**
   - В `packages/contracts/src/index.browser.ts` добавить экспорт типов:
     ```ts
     export type {
       ManifestChangeKind,
       ManifestListDiff,
       ManifestDiff,
     } from './manifest-diff.js';
     ```
   - При разделении `@krona/core` на браузерно-чистые подпути вернуть экспорт самой функции `diffBlockManifests` в `index.browser.ts`.

---

### DIFF-PREFIX-SYNTAX-VS-SEMANTIC-1. Ложное срабатывание ломающего изменения при синтаксической смене `apiPrefix`

1. **Суть:**
   Функция `diffBlockManifests` сравнивает префиксы API через строгое равенство строк `fromPrefix === toPrefix` без предварительной нормализации:
   ```ts
   const fromPrefix = getOwnString(prevManifest, 'apiPrefix');
   const toPrefix = getOwnString(nextManifest, 'apiPrefix');
   const apiPrefixChanged =
     fromPrefix === toPrefix
       ? null
       : Object.freeze({
           from: fromPrefix,
           to: toPrefix,
         });
   ```
   В то же время рантайм маршрутизации ядра (`apps/api/src/module-route.ts:cleanPrefix`) нормализует префиксы: обрезает пробелы, гарантирует ведущий слэш и удаляет завершающие слэши:
   ```ts
   function cleanPrefix(raw: string): string {
     // ...
     p = p.replace(/\/+$/, '');
     // ...
   }
   ```

2. **Файл:строка:**
   - `packages/contracts/src/manifest-diff.ts:147-155`
   - `apps/api/src/module-route.ts:14-27`

3. **Сценарий отказа (вход/состояние → неверный результат):**
   - **Вход:** Модуль обновляется с версии `1.0.0` на `1.0.1`. В `prev` префикс был записан как `'/api/v1'`, в `next` разработчик добавил завершающий слэш или пробел: `'/api/v1/'`.
   - **Поведение маршрутизатора:**
     `cleanPrefix('/api/v1')` → `'/api/v1'`.
     `cleanPrefix('/api/v1/')` → `'/api/v1'`.
     Для ядра и клиентских запросов смонтированный маршрут остался абсолютно неизменным.
   - **Поведение `diffBlockManifests`:**
     `fromPrefix` (`'/api/v1'`) !== `toPrefix` (`'/api/v1/'`).
     `apiPrefixChanged` принимает значение `{ from: '/api/v1', to: '/api/v1/' }`.
     Флаг `hasBreakingRemovals` становится `true`.
   - **Результат:** Администратор видит предупреждение о наличии критических ломающих изменений структуры маршрутов, хотя реального изменения маршрутов не произошло.

4. **Уверенность:** Подтверждено.

5. **Severity:** Low.

6. **Рекомендация:**
   Использовать каноническую нормализацию префиксов (аналогичную `cleanPrefix` или `trim().replace(/\/+$/, '')`) при проверке равенства префиксов, либо документировать строгую посимвольную чувствительность контракта.

---

### CONTRACT-UNDEFINED-PROP-CASCADE-1. Отклонение валидных манифестов с явным `undefined` в опциональных полях

1. **Суть:**
   В `diffBlockManifests` оба аргумента предварительно валидируются через `validateBlockManifest(prev)` и `validateBlockManifest(next)`. В `validateBlockManifest` опциональные массивы проверяются через `readOptionalStringArray`, где условие `!hasOwn(obj, field)` не учитывает случай, когда ключ присутствует в объекте, но его значение равно `undefined`.

2. **Файл:строка:**
   - `packages/contracts/src/manifest-diff.ts:98-106`
   - `packages/contracts/src/validate-manifest.ts:71-77`

3. **Сценарий отказа (вход/состояние → неверный результат):**
   - **Вход:** Манифест формируется с деструктурированием или через фабрику, задающую опциональные поля как `undefined`:
     ```ts
     const prev = {
       id: 'ru.krona.testmodule',
       name: 'Тест',
       dependencies: ['ru.krona.core'],
       permissions: ['test:read'],
       entities: ['TestEntity'],
       eventsEmitted: undefined,
     };
     ```
   - **Исполнение:**
     1. `validateBlockManifest(prev)` натыкается на `hasOwn(obj, 'eventsEmitted') === true`.
     2. `!Array.isArray(undefined)` возвращает `true` → валидация падает с ошибкой `invalid_type`.
     3. `diffBlockManifests` возвращает `err({ field: 'prev', reason: 'invalid_manifest' })`.
   - **Результат:** Валидный с точки зрения TypeScript-интерфейса `BlockManifest` объект неправомерно отклоняется диффером.

4. **Уверенность:** Подтверждено.

5. **Severity:** Low.

6. **Рекомендация:**
   Исправить дефект `VALIDATOR-OPTIONAL-UNDEFINED-1` в `packages/contracts/src/validate-manifest.ts`:
   ```ts
   if (!hasOwn(obj, field) || obj[field] === undefined) {
     return ok(undefined);
   }
   ```

---

### DIFF-SCOPE-BLINDSPOT-1. Отсутствие отслеживания `promoteTargets` и `routes` в `ManifestDiff`

1. **Суть:**
   Интерфейс `BlockManifest` (`packages/contracts/src/BlockContract.ts`) содержит поля `promoteTargets?: PromoteTarget[]` (цели кросс-блочного перехода действий в UI) и `routes?: string[]`. В `ManifestDiff` отслеживаются только 5 списков (`permissions`, `entities`, `eventsEmitted`, `eventsConsumed`, `dependencies`) и `apiPrefix`.

2. **Файл:строка:**
   - `packages/contracts/src/manifest-diff.ts:12-28`
   - `packages/contracts/src/BlockContract.ts:108-112`

3. **Сценарий отказа (вход/состояние → неверный результат):**
   - **Состояние:** Модуль `ru.krona.crm` в версии `1.0.0` предоставлял действие для других блоков через `promoteTargets: [{ target: 'crm.Deal', label: 'В сделку', command: 'crm.createDeal' }]`.
   - **Действие:** В версии `1.1.0` этот target удаляется или переименовывается.
   - **Исполнение `diffBlockManifests`:** Поле `promoteTargets` не анализируется диффером.
   - **Результат:** `hasBreakingRemovals` возвращает `false`. Хост не предупреждает администратора о том, что кнопки межблочных действий, завязанные на этот модуль, перестанут работать.

4. **Уверенность:** Подтверждено.

5. **Severity:** Info (Архитектурное расширение).

6. **Рекомендация:**
   В будущей ревизии расширить `ManifestDiff` секцией `promoteTargets: ManifestListDiff`, отслеживающей исчезновение целевых команд, и учитывать удаление таргетов в `hasBreakingRemovals`.

---

## 7. Сводная таблица находок

| ID | Категория | Название | Файл:строка | Severity | Уверенность |
|---|---|---|---|---|---|
| **EXPORT-BROWSER-DRIFT-3** | Контракт / Сборка | `diffBlockManifests` и типы `ManifestDiff` отсутствуют в браузерном энтрипоинте `index.browser.ts` | `packages/contracts/src/index.browser.ts:1-15` | **Medium** | Подтверждено |
| **DIFF-PREFIX-SYNTAX-VS-SEMANTIC-1** | Логика / UX | Посимвольное сравнение `apiPrefix` без нормализации вызывает ложный флаг `hasBreakingRemovals` | `packages/contracts/src/manifest-diff.ts:147-163` | **Low** | Подтверждено |
| **CONTRACT-UNDEFINED-PROP-CASCADE-1** | Интероперабельность | Ошибка валидатора `validateBlockManifest` на явном `undefined` блокирует расчет диффа | `packages/contracts/src/manifest-diff.ts:98` | **Low** | Подтверждено |
| **DIFF-SCOPE-BLINDSPOT-1** | Архитектура | `ManifestDiff` не отслеживает удаление `promoteTargets` и `routes` | `packages/contracts/src/manifest-diff.ts:12-28` | **Info** | Подтверждено |

---

## 8. Рекомендации для ревьюера (claude)

1. **Синхронизировать браузерный экспорт типов:**
   Внести в `packages/contracts/src/index.browser.ts` экспорт `type { ManifestChangeKind, ManifestListDiff, ManifestDiff }`. Это позволит UI-коду `apps/admin` корректно типизировать данные диффа без рантайм-конфликтов.
2. **Запланировать задачу на исправление гварда `undefined` в `validateBlockManifest`:**
   В `readOptionalStringArray` и `readPromoteTargets` проверять `obj[field] === undefined`, чтобы устранить каскадные отказы в потребителях валидатора.
3. **Согласовать канонизацию `apiPrefix`:**
   Определить, должен ли `diffBlockManifests` нормализовать слэши префикса в соответствии с `apps/api/src/module-route.ts:cleanPrefix`, чтобы исключить ложные предупреждения администратору.
