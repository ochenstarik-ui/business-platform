# Пост-мерж аудит: 49f2acf0 (agy-analitiks)

- **Диапазон аудита:** `9a5eb0002dd1f6daa43a4e1b5b36339f1ba1a3fe..49f2acf01921a430b38918ea4c4a607fde9e21b0`
- **Короткий SHA:** `49f2acf0`
- **Merge commit:** `49f2acf` Merge pull request 'feat(contracts): buildLoadPlan (FND-CTR-7)' (#264) from pair/load-plan into main
- **Затронутые файлы:**
  - `packages/contracts/src/load-plan.ts` (новый файл, 314 строк)
  - `packages/contracts/src/index.ts` (экспорт `RejectedModule`, `LoadPlan`, `buildLoadPlan`)
  - `packages/contracts/tests/load-plan.test.ts` (новый файл тестов, 598 строк, 33 теста)
  - `agents/pair/done/FND-CTR-7-load-plan.md` (перенос задачи FND-CTR-7 в `done` с отчётом кодера)
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-14

---

## 1. Резюме

В аудитный диапазон `9a5eb000..49f2acf0` вошел PR #264 (задача **FND-CTR-7**, полоса `pair`), реализующий функцию `buildLoadPlan` в пакете `@krona/contracts`. Функция производит разделение набора манифестов модулей на годные (с вычислением детерминированного порядка загрузки через существующий `resolveModuleLoadOrder`) и отвергнутые (с детальным указанием причин отказа: `invalid_manifest`, `duplicate_module_id`, `missing_dependency`, `dependency_cycle`), предотвращая сбой платформы из-за одного некорректного или конфликтующего манифеста.

### Ключевые результаты проверки:
1. **Деньги и количества (Money & Precision):** **Чисто.** Пакет `@krona/contracts` и новая функция `buildLoadPlan` не обрабатывают денежные значения. Вычисления с плавающей точкой (`parseFloat`, `toFixed`, `Math` для валют) на пути загрузки отсутствуют.
2. **Безопасность, RLS, SQL, секреты, отражение ввода:** **Чисто.** Пакет сугубо in-memory. Секретов в диффе нет. SQL-запросы отсутствуют. Защита от отражённого ввода выполнена строго по п. 10 ТЗ: объекты `rejected` содержат только `{ moduleId, index, reason }` и не отражают содержимое манифестов. Безопасность прототипа (`prototype-safety`) обеспечена функцией `hasOwn` (`Object.prototype.hasOwnProperty.call`) и использованием структур `Map` и `Set`.
3. **Локали и часовые пояса:** **Чисто.** Сортировка `rejected` выполняется численно по `index` (`a.index - b.index`). Сортировка строк для алгоритма Тарьяна (`compareAsc`) реализована строго через операторы `<` и `>`, без вызовов `localeCompare` и `Intl.Collator`. Зависимости от системных часов или локали хоста отсутствуют.
4. **Качество тестов и логика работы:**
   - Выявлен **вакуумный тест** `never throws exceptions on malformed or exotic inputs` в части проверки циклических ссылок (`circular.self = circular`): тестировался неполноценный объект без обязательных полей манифеста, который отсекался на первом же шаге валидации `validateBlockManifest` и не доходил до этапа клонирования. При наличии валидного манифеста с циклическим свойством функция `buildLoadPlan` выбрасывает исключение `RangeError: Maximum call stack size exceeded` в `deepFreezeClone`.
   - Выявлен **пробел в тестах**: отсутствуют тесты на выявление циклов зависимостей, сформированных с участием `optionalDependencies`.

---

### Сводная таблица находок:

| ID | Категория | Суть | Файл:строка | Severity | Уверенность |
|---|---|---|---|:---:|:---:|
| **TEST-VACUUM-CIRCULAR-INPUT** | Тесты / Вакуумные проверки | Тест на циклическую ссылку использует невалидный манифест, отсекаемый до клонирования; валидный манифест с циклической ссылкой вызывает `RangeError: Maximum call stack size exceeded` в `deepFreezeClone` | [`load-plan.test.ts:528-530`](file:///srv/projects/wt-analyst-agy-analitiks/packages/contracts/tests/load-plan.test.ts#L528-L530), [`load-plan.ts:279-298`](file:///srv/projects/wt-analyst-agy-analitiks/packages/contracts/src/load-plan.ts#L279-L298) | **Low** | Подтверждено |
| **TEST-GAP-OPTIONAL-DEPENDENCY-CYCLES** | Тесты / Покрытие | Отсутствуют тесты на обнаружение циклов зависимостей, образованных через `optionalDependencies` (взаимные циклы или self-loop) | [`load-plan.test.ts:372-433`](file:///srv/projects/wt-analyst-agy-analitiks/packages/contracts/tests/load-plan.test.ts#L372-L433) | **Low** | Подтверждено |

---

## 2. Деньги и количества (Money & Precision)

- **Статус:** Чисто.
- **Анализ реализации:**
  - В файлах [`packages/contracts/src/load-plan.ts`](file:///srv/projects/wt-analyst-agy-analitiks/packages/contracts/src/load-plan.ts) и [`packages/contracts/src/index.ts`](file:///srv/projects/wt-analyst-agy-analitiks/packages/contracts/src/index.ts) денежные поля и валютные операции не затрагиваются.
  - Манифесты блоков (`BlockContract.ts`) определяют метаданные модулей (`id`, `name`, `dependencies`, `permissions`, `entities`, `routes`, `promoteTargets`), но не содержат финансовых структур данных.
  - Числовые операции в коде сведены исключительно к целочисленным счётчикам индексов (`let index = 0` для алгоритма Тарьяна, `let i = 0` для обхода массива, и числовой сортировке `a.index - b.index`). Преобразования `Number()`, `parseFloat()`, `toFixed()` отсутствуют.

---

## 3. Изоляция арендаторов, RLS, SQL, секреты, отражение ввода

- **Статус:** Чисто.
- **Секреты:** В диффе отсутствуют токены, пароли, приватные ключи и учетные данные.
- **SQL / RLS / Доступ к данным:** Пакет `@krona/contracts` является библиотекой контрактов и in-memory валидации; прямого доступа к базе данных или сетевых вызовов нет.
- **Отражение непроверенного ввода (No Reflected Input):**
  - Ошибки верхнего уровня возвращаются статическим литералом:
    ```ts
    // packages/contracts/src/load-plan.ts:153
    return err(new ValidationError({ field: 'manifests', reason: 'invalid_type' }));
    ```
  - В записи `RejectedModule` попадают строго три поля:
    ```ts
    // packages/contracts/src/load-plan.ts:175-179
    rejected.push({
      moduleId: extractModuleId(rawItem),
      index: i,
      reason: 'invalid_manifest',
    });
    ```
  - Содержимое сторонних манифестов (`name`, `routes`, `entities`, `permissions`, сторонние поля) не передается в ошибки и логи хоста, что исключает отражение непроверенного ввода при сбое загрузки стороннего модуля.
- **Prototype Safety:**
  - Извлечение идентификатора `moduleId` выполнено через `hasOwn` ([строки 30-32, 39](file:///srv/projects/wt-analyst-agy-analitiks/packages/contracts/src/load-plan.ts#L30-L32)):
    ```ts
    function hasOwn(obj: object, key: string): boolean {
      return Object.prototype.hasOwnProperty.call(obj, key);
    }
    ```
  - Унаследованные свойства прототипа (например, `id` из `Object.prototype`) игнорируются, что подтверждено тестом [`load-plan.test.ts:561-580`](file:///srv/projects/wt-analyst-agy-analitiks/packages/contracts/tests/load-plan.test.ts#L561-L580).
  - Для отслеживания дубликатов и связей графа используются `Set<string>` и `Map<string, ...>`, не подверженные прототипному загрязнению.

---

## 4. Локали, таймзоны и окружение хоста

- **Статус:** Чисто.
- **Детерминизм сортировки:**
  - Сортировка списка отвергнутых записей `rejected` выполняется строго численным сравнением по индексам вставки:
    ```ts
    // packages/contracts/src/load-plan.ts:303
    rejected.sort((a, b) => a.index - b.index);
    ```
  - Сортировка строковых идентификаторов модулей для инициализации обхода SCC Тарьяна выполняется функцией `compareAsc`:
    ```ts
    // packages/contracts/src/load-plan.ts:50-54
    function compareAsc(a: string, b: string): number {
      if (a < b) return -1;
      if (a > b) return 1;
      return 0;
    }
    ```
  - Вызовы `localeCompare` и `Intl.Collator` отсутствуют. План загрузки и порядок `rejected` полностью детерминированы и не зависят от локали ОС хоста (`LC_ALL`, `LANG`).
- **Зависимости от времени:** Вызовы `Date`, `setTimeout` и системные таймзоны в диффе отсутствуют.

---

## 5. Регрессии и вакуумные тесты

- **Прогон тестов:** Все 8 сьютов пакета `@krona/contracts` (194 теста) проходят успешно:
  - `load-plan.test.ts`: 33 теста (все зеленые).
  - Пропущенных (`skip`), ожидаемо падающих (`fails`) или незавершенных (`todo`) тестов нет.
- **Линтер и сборка:** `npm run lint` (0 ошибок), `npm run typecheck` (0 ошибок).
- **Анализ тестов:**
  - Тест каскадного исключения зависимостей (`load-plan.test.ts:283-296, 417-432`) полноценно проверяет транзитивное исключение модулей.
  - Тест дедупликации `id` (`load-plan.test.ts:221-250`) корректно подтверждает сохранение первого вхождения.
  - Обнаружен вакуумный тест в части проверки устойчивости к циклическим структурам данных (`TEST-VACUUM-CIRCULAR-INPUT`).

---

## 6. Детальный разбор находок

### Находка 1. Вакуумный тест циклической ссылки и `RangeError` в `deepFreezeClone` на валидном манифесте

- **Категория:** Тесты / Вакуумные проверки / Устойчивость
- **Файл:строка:** [`packages/contracts/tests/load-plan.test.ts:528-530`](file:///srv/projects/wt-analyst-agy-analitiks/packages/contracts/tests/load-plan.test.ts#L528-L530), [`packages/contracts/src/load-plan.ts:279-298`](file:///srv/projects/wt-analyst-agy-analitiks/packages/contracts/src/load-plan.ts#L279-L298)
- **Уверенность:** Подтверждено
- **Severity:** Low

#### Суть дефекта:
В тесте `never throws exceptions on malformed or exotic inputs` автор проверяет устойчивость к циклическим ссылкам во входных данных:
```ts
// packages/contracts/tests/load-plan.test.ts:528-530
// Circular reference in element
const circular: Record<string, unknown> = { id: 'ru.krona.circ' };
circular.self = circular;
expect(() => buildLoadPlan([circular])).not.toThrow();
```
Однако объект `circular` не содержит обязательных полей `name`, `dependencies`, `permissions`, `entities`. В результате:
1. `validateBlockManifest(circular)` сразу возвращает ошибку валидации поля `name` (`reason: 'required'`) на строке 173 `load-plan.ts`.
2. Объект отправляется в `rejected` как `invalid_manifest` и **никогда не попадает** в ветку построения принятых модулей и вызова функции `deepFreezeClone`.
3. Тест успешно проходит, создавая ложную уверенность, что циклические структуры данных внутри манифестов безопасно обрабатываются.

Если же на вход подается **валидный** манифест, к которому программно привязано циклическое свойство (например, ссылка на родительский контекст загрузчика, плагин или модуль):
```ts
const validWithCycle = {
  id: 'ru.krona.circ',
  name: 'Module Circular',
  dependencies: [],
  permissions: ['ru.krona.circ:read'],
  entities: ['ru.krona.circEntity'],
};
validWithCycle.self = validWithCycle;

buildLoadPlan([validWithCycle]);
```
Функция `validateBlockManifest` успешно валидирует данный манифест (так как спецификация `validateBlockManifest` не запрещает дополнительные свойства). Затем на строке 300 вызывается `deepFreezeClone`:
```ts
function deepFreezeClone<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  if (Array.isArray(obj)) {
    return Object.freeze(obj.map(deepFreezeClone)) as unknown as T;
  }
  const clone: Record<string, unknown> = {};
  for (const key of Object.keys(obj)) {
    if (hasOwn(obj as object, key)) {
      Object.defineProperty(clone, key, {
        value: deepFreezeClone((obj as Record<string, unknown>)[key]),
        enumerable: true,
        writable: false,
        configurable: false,
      });
    }
  }
  return Object.freeze(clone) as T;
}
```
Так как `deepFreezeClone` не отслеживает уже посещенные объекты через `WeakSet` или `seen`, возникает бесконечная рекурсия, приводящая к необработанному падению процесса:
`RangeError: Maximum call stack size exceeded`.
Это нарушает требование ТЗ п. 9 («Без throw — только Result»).

#### Сценарий отказа:
1. Вход: `rawManifests = [validManifestWithSelfReference]`.
2. Валидация проходит успешно, модуль признан годным.
3. При клонировании и заморозке манифеста `deepFreezeClone` уходит в бесконечную рекурсию по свойству `self`.
4. Результат: аварийное завершение хоста с `RangeError`, вместо возврата объекта `Result`.

---

### Находка 2. Отсутствие тестов на циклы зависимостей через `optionalDependencies`

- **Категория:** Тесты / Покрытие
- **Файл:строка:** [`packages/contracts/tests/load-plan.test.ts:372-433`](file:///srv/projects/wt-analyst-agy-analitiks/packages/contracts/tests/load-plan.test.ts#L372-L433)
- **Уверенность:** Подтверждено
- **Severity:** Low

#### Суть дефекта:
В реализации `findCycleModuleIds` кодер заложил учет `optionalDependencies` при обнаружении циклов:
```ts
// packages/contracts/src/load-plan.ts:76-81
const optionals = manifest.optionalDependencies ?? [];
for (const dep of optionals) {
  if (candidates.has(dep)) {
    neighbors.push(dep);
  }
}
```
Однако в наборе тестов `describe('Requirement 6 — dependency cycle handling')` присутствуют проверки только для циклов, образованных строго через `dependencies` (2 узла, 3 узла, hard self-loop, каскад).
Тесты для сценариев, когда взаимный цикл образуется:
- через две взаимные опциональные зависимости (`A.optional = ['B']`, `B.optional = ['A']`),
- через смешанную цепочку (`A.dependencies = ['B']`, `B.optionalDependencies = ['A']`),
- или через optional self-loop (`A.optionalDependencies = ['A']`),
полностью отсутствуют в тест-сьюте. При этом `resolveModuleLoadOrder` трактует такие циклы как ошибку `dependency_cycle`.

---

## 7. Рекомендации

1. В функции `deepFreezeClone` (`packages/contracts/src/load-plan.ts:279`) добавить параметр `seen = new WeakMap<object, unknown>()` для корректной обработки циклических ссылок без выброса `RangeError`.
2. Дополнить тест-сьют `packages/contracts/tests/load-plan.test.ts` тестом на цикл зависимостей через `optionalDependencies`.
