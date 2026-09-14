# Пост-мерж аудит: c2390f86 (agy-analitiks)

- **Диапазон аудита:** `b10724472bd63088c863ebaee591fc95870b749c..c2390f866b7375fd591797052c31739bdc1aa3e6`
- **Короткий SHA:** `c2390f86`
- **Merge commits в диапазоне:**
  - `23b4db3` (#271) Merge pull request 'fix(config): migrateSettingsValues больше не теряет поля с опасными ключами (FND-CFG-8)' from pair2/unsafe-keys into main
  - `2342b67` (#272) Merge pull request 'feat(api): состояние модуля → ответ маршрутизатора (FND-API-13)' (#272) from pair3/module-availability into main
  - `c2390f8` (#273) Merge pull request 'chore(agents): раздать pair3 FND-API-14 и pair2 FND-DB-6' (#273) from dispatch/api14-db6 into main
- **Затронутые файлы с кодом и тестами:**
  - `apps/api/src/module-availability.ts`
  - `apps/api/tests/module-availability.test.ts`
  - `packages/config/src/settings-defaults.ts`
  - `packages/config/src/settings-migrate.ts`
  - `packages/config/tests/settings-migrate.test.ts`
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-14

---

## 1. Резюме

В аудитном диапазоне `b1072447..c2390f86` влиты два функциональных инкремента и один диспетчерский коммит распределения задач:

1. **FND-CFG-8 (PR #271):** Устранение дефекта потери полей и расхождения списков миграции при наличии опасных ключей (`__proto__`, `constructor`, `prototype`) в функции `migrateSettingsValues`.
   - Экспортирован предикат `isUnsafeKey` из `packages/config/src/settings-defaults.ts`.
   - В `packages/config/src/settings-migrate.ts` фильтр `isUnsafeKey` интегрирован на этапе `extractFields`, а также при обработке удалённых, новых полей и финальной сборке `finalValues`.
   - Промежуточный словарь `nextValues` создаётся через `Object.create(null)` для полной изоляции от цепочки прототипов.
   - Обеспечен строгий инвариант: ни один опасный ключ не попадает ни в `values`, ни в списки `carried`, `dropped`, `defaulted`, `conflicts`.
2. **FND-API-13 (PR #272):** Отображение жизненного цикла модуля в ответ маршрутизатора (`resolveModuleAvailability`).
   - Реализована детерминированная чистая функция, отображающая 4 состояния модуля (`ModuleState`: `'enabled'`, `'disabled'`, `'failed'`, `'installed'`) в спецификацию доступности (`ModuleAvailability`):
     - `enabled` → `{ kind: 'serve' }`
     - `disabled` → `{ kind: 'unavailable', statusCode: 503, reason: 'module_disabled' }`
     - `failed` → `{ kind: 'unavailable', statusCode: 503, reason: 'module_failed' }`
     - `installed` → `{ kind: 'hidden', statusCode: 404 }`
   - Обеспечено строгое различение планового отключения (`module_disabled`) и аварийного падения (`module_failed`).
   - Обеспечена изоляция внутренних причин: `reason` является внутренним кодом для логов/панели и не предназначен для тела HTTP-клиентских ответов.
   - Все структуры глубоко заморожены (`Object.freeze`), ошибки не отражают сырых значений.
3. **Dispatch (PR #273):** Раздача последующих задач (`FND-API-14` и `FND-DB-6`), синхронизация валидационного отчёта и архивация отчёта аудита предыдущего мержа (`audit-b1072447.md`).

По результатам проверки изменённого кода:
- Критических и блокирующих уязвимостей **не обнаружено**: денежные пути не нарушены, RLS/SQL-инъекций нет, секреты отсутствуют, prototype pollution надёжно блокирован, функции чистые и не зависят от локали/таймзоны хоста.
- Вакуумных тестов и проглоченных ошибок нет: все 59 тестов в изменённых сьютах строго ассертят результаты.
- Выявлены замечания по архитектурным границам экспорта в `apps/api/src/index.ts` и точности типов TypeScript.

---

## 2. Деньги и количества (Money & Precision)

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. В `apps/api/src/module-availability.ts` финансовые вычисления и типы денег отсутствуют. Статусы ответов (`503`, `404`) представлены целочисленными литералами HTTP-кодов.
  2. В `packages/config/src/settings-defaults.ts` и `settings-migrate.ts`:
     - Денежные поля схемы настроек (`type: 'money'`) инициализируются строковым нулём минорных единиц (`'0'`).
     - В `migrateSettingsValues` перенос значений полей (`carried`) выполняется как прямое копирование ссылки/массива без промежуточных математических преобразований.
     - Операции с плавающей точкой (`number`, `parseFloat`, `toFixed`, `Math.*`) на денежном пути отсутствуют.

---

## 3. Безопасность, изоляция арендаторов, SQL и секреты

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. **Секреты в диффе:** Приватные ключи, сервисные токены, пароли отсутствуют. Тестовые литералы в `module-availability.test.ts` (`'Bearer secret-admin-api-key'`) используются исключительно для проверки санитизации ошибок.
  2. **SQL и инъекции:** В изменённых файлах SQL-запросы не формируются и не исполняются (задача `buildCountQuery` для `packages/db` только запланирована в инбоксе на следующий инкремент).
  3. **Изоляция арендаторов / RLS:** Изменённые модули представляют собой чистые платформенные утилиты, не взаимодействующие с контекстом конкретных арендаторов или хранилищем данных.
  4. **Отражение непроверенного ввода (Reflection of untrusted input):**
     - В `apps/api/src/module-availability.ts`:
       При передаче любого некорректного значения `state` возвращается ошибка `ValidationError` с деталями `{ field: 'state', reason: 'invalid_state' }`.
       Сырое значение (XSS-пейлоады, SQL-фрагменты, токены авторизации) не конкатенируется и не отражается в объекте ошибки (проверено тестами `Requirement 6: Error details sanitize raw values`).
     - В `packages/config/src/settings-migrate.ts`:
       При невалидном типе `previousValues` возвращается `{ field: 'values', reason: 'invalid_type' }`. В случае непредвиденных исключений `catch` возвращает `{ reason: 'migration_failed' }`. Значения полей не отражаются в ошибках.
  5. **Prototype Pollution / Prototype Safety:**
     - В `settings-migrate.ts` реализована многоуровневая защита:
       1. `extractFields(schema)` фильтрует поля с опасными ключами (`__proto__`, `constructor`, `prototype`) через `isUnsafeKey`, благодаря чему они исключаются из `prevFields` и `nextFields`.
       2. Словарь `nextValues` создаётся через `Object.create(null)`, что гарантирует отсутствие у него прототипа `Object.prototype`.
       3. При копировании в `finalValues` используется `isUnsafeKey(k)` и прямое определение собственных дескрипторов `Object.defineProperty(finalValues, k, { ... })`.
       4. Чтение `previousValues` осуществляется строго по ключам из `nextFields` через `hasOwn(previousValues, key)`. Небезопасные свойства объекта `previousValues` игнорируются.

---

## 4. Локализация и окружение (i18n & Environment)

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. **Детерминизм и изоляция от окружения:** Обе функции (`resolveModuleAvailability` и `migrateSettingsValues`) детерминированы, не обращаются к системным таймерам, переменным часового пояса (`process.env.TZ`), методам `Date` или `Math.random`.
  2. **Сортировка ключей без `localeCompare`:** В `packages/config/src/settings-migrate.ts` функция `compareStrings(a, b)` использует операторы `<` и `>`, что гарантирует строгий детерминированный порядок по кодовым точкам Unicode независимо от системной локали хоста.
  3. **Машиночитаемые токены:** Коды причин (`'invalid_state'`, `'module_disabled'`, `'module_failed'`, `'invalid_type'`, `'type_changed'`, `'options_narrowed'`, `'now_required'`) являются программными инвариантами и не зависят от локали. Пользовательские UI-строки в диффе не модифицировались.

---

## 5. Регрессии и вакуумные тесты (Vacuum Tests & Coverage)

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. **Фильтры и подавление тестов:** Директивы `skip`, `only`, `todo`, `it.fails` в изменённых тест-файлах отсутствуют.
  2. **Полнота покрытия:**
     - `apps/api/tests/module-availability.test.ts` (23 теста): исчерпывающе проверяет контракт `Result`, строгую валидацию типов (включая `null`, `undefined`, примитивы, объекты, символы, bigint, строки с пробелами и неверным регистром), таблицу маппинга, отдельную проверку несовпадения причин `module_disabled` vs `module_failed`, форму свойств для каждого kind, иммутабельность (`Object.isFrozen`) и санитизацию ошибок.
     - `packages/config/tests/settings-migrate.test.ts` (сьют `FND-CFG-8`, 6 новых тестов, всего 36 тестов): проверяет исключение `__proto__`, `constructor` и `prototype` при добавлении, удалении, изменении типа, а также строгий инвариант взаимного соответствия `values`, `carried`, `defaulted` и `conflicts` на смешанном наборе полей.
  3. **Строгость утверждений:**
     - Вспомогательная функция `assertMigrationInvariant` строго валидирует:
       - Каждый ключ из `carried` и `defaulted` присутствует в `values`.
       - Каждый ключ из `values` присутствует ровно в одном из списков `carried`, `defaulted`, `conflicts`.
       - Ни один опасный ключ не присутствует в `values` и ни в одном из 4 списков миграции.
     - Ошибки не проглатываются: конструкции `try/catch` в тестах отсутствуют.

---

## 6. Таблица находок

| ID | Название | Файл:строка | Severity | Уверенность |
|---|---|---|---|---|
| **UNEXPORTED-MODULE-AVAILABILITY-1** | Отсутствие реэкспорта `resolveModuleAvailability` и `ModuleAvailability` в публичном энтрипоинте `apps/api/src/index.ts` | [`apps/api/src/index.ts:1-88`](file:///srv/projects/Agent%20projects/business-platform/apps/api/src/index.ts#L1-L88), [`apps/api/src/module-availability.ts:6-38`](file:///srv/projects/Agent%20projects/business-platform/apps/api/src/module-availability.ts#L6-L38) | **Low** | Подтверждено |
| **TYPE-PRECISION-MODULE-AVAILABILITY-REASON-1** | Расширенный тип `reason: string` вместо дискриминированного литерального типа в `ModuleAvailability` | [`apps/api/src/module-availability.ts:8`](file:///srv/projects/Agent%20projects/business-platform/apps/api/src/module-availability.ts#L8) | **Info** | Подтверждено |
| **UNCHECKED-UNSAFE-KEY-DIRECT-TEST-1** | Отсутствие изолированного модульного теста на экспортируемую утилиту `isUnsafeKey` | [`packages/config/src/settings-defaults.ts:20`](file:///srv/projects/Agent%20projects/business-platform/packages/config/src/settings-defaults.ts#L20) | **Info** | Подтверждено |
| **INVARIANT-IMPLICATION-DIRECTION-1** | Асимметрия инварианта: допустимость отсутствия ключа из `conflicts` в результирующем словаре `values` | [`packages/config/src/settings-migrate.ts:184-199`](file:///srv/projects/Agent%20projects/business-platform/packages/config/src/settings-migrate.ts#L184-L199), [`packages/config/tests/settings-migrate.test.ts:1141-1147`](file:///srv/projects/Agent%20projects/business-platform/packages/config/tests/settings-migrate.test.ts#L1141-L1147) | **Info** | Подтверждено |

---

## 7. Детальные находки

### UNEXPORTED-MODULE-AVAILABILITY-1. Отсутствие реэкспорта `resolveModuleAvailability` и `ModuleAvailability` в публичном энтрипоинте `apps/api/src/index.ts`

1. **Суть:**
   Модуль `apps/api/src/module-availability.ts` реализует публичную функцию `resolveModuleAvailability` и типы `ModuleAvailability`, `ModuleState`. В описании задачи `FND-API-13` границы были заданы как:
   > *«Только `apps/api/src/module-availability.ts` плюс экспорт, если он собирается в `index.ts`»*.
   
   Однако в файле `apps/api/src/index.ts` данный реэкспорт отсутствует.
2. **Файл и строки:**
   - [`apps/api/src/index.ts:1-88`](file:///srv/projects/Agent%20projects/business-platform/apps/api/src/index.ts#L1-L88)
   - [`apps/api/src/module-availability.ts:6-38`](file:///srv/projects/Agent%20projects/business-platform/apps/api/src/module-availability.ts#L6-L38)
3. **Сценарий отказа / последствия:**
   В `apps/api/package.json` поле `exports` указывает строго на корневой энтрипоинт:
   ```json
   "exports": {
     ".": {
       "import": "./src/index.ts",
       "types": "./src/index.ts"
     }
   }
   ```
   Внешние потребители пакета `@krona/api` (другие приложения монорепозитория или e2e-тесты) не могут импортировать `resolveModuleAvailability` через `@krona/api`. Внутри самого приложения `apps/api` файл `module-route.ts` (в задаче FND-API-14) импортирует функцию через относительный путь `./module-availability.js`, поэтому внутри приложения сборка работает. Находка идентична замечанию `UNEXPORTED-MODULE-LIFECYCLE-1` из предыдущего аудита.
4. **Уверенность:** Подтверждено.
5. **Severity:** Low.

---

### TYPE-PRECISION-MODULE-AVAILABILITY-REASON-1. Расширенный тип `reason: string` вместо дискриминированного литерального типа в `ModuleAvailability`

1. **Суть:**
   В типе `ModuleAvailability` поле `reason` типизировано как широкий тип `string`:
   ```ts
   export type ModuleAvailability =
     | { readonly kind: 'serve' }
     | { readonly kind: 'unavailable'; readonly statusCode: 503; readonly reason: string }
     | { readonly kind: 'hidden'; readonly statusCode: 404 };
   ```
   При этом в таблице `STATE_TO_AVAILABILITY` используются строго константные литералы:
   ```ts
   disabled: Object.freeze({
     kind: 'unavailable' as const,
     statusCode: 503 as const,
     reason: 'module_disabled' as const,
   }),
   failed: Object.freeze({
     kind: 'unavailable' as const,
     statusCode: 503 as const,
     reason: 'module_failed' as const,
   }),
   ```
2. **Файл и строки:**
   - [`apps/api/src/module-availability.ts:8`](file:///srv/projects/Agent%20projects/business-platform/apps/api/src/module-availability.ts#L8)
3. **Сценарий отказа / последствия:**
   В вызывающем коде (например, в маршрутизаторе `module-route.ts` или при логировании сбоев):
   ```ts
   const avail = resolveModuleAvailability(mod.state);
   if (avail.ok && avail.value.kind === 'unavailable') {
     // avail.value.reason имеет тип string, а не 'module_disabled' | 'module_failed'
   }
   ```
   Компилятор TypeScript не может выполнить исчерпывающую проверку (exhaustive check) по причине недоступности модуля, требуя ветки `default`, и допускает случайное сравнение с несуществующими строками без ошибки типизации.
   В спецификации задачи FND-API-13 сигнатура была задана именно с `reason: string`, поэтому кодер следовал спецификации буквально, но сужение типа до `'module_disabled' | 'module_failed'` повысило бы надёжность контракта.
4. **Уверенность:** Подтверждено.
5. **Severity:** Info.

---

### UNCHECKED-UNSAFE-KEY-DIRECT-TEST-1. Отсутствие изолированного модульного теста на экспортируемую утилиту `isUnsafeKey`

1. **Суть:**
   Функция `isUnsafeKey(key: string): boolean` в `packages/config/src/settings-defaults.ts` получила ключевое слово `export` для переиспользования в `settings-migrate.ts` и автоматически попала в публичный экспорт пакета `@krona/config` (`packages/config/src/index.ts: export * from './settings-defaults.js'`).
   При этом непосредственный модульный тест на функцию `isUnsafeKey` отсутствует: в тестах проверяются только высокоуровневые сценарии миграции.
2. **Файл и строки:**
   - [`packages/config/src/settings-defaults.ts:20-22`](file:///srv/projects/Agent%20projects/business-platform/packages/config/src/settings-defaults.ts#L20-L22)
   - [`packages/config/src/index.ts:28`](file:///srv/projects/Agent%20projects/business-platform/packages/config/src/index.ts#L28)
3. **Сценарий отказа / последствия:**
   Поскольку функция стала публичным API пакета `@krona/config`, изменение её поведения или регрессия при рефакторинге не будут пойманы специализированным юнит-тестом на граничные условия (пустая строка, регистрозависимость, смежные прототипные свойства вроде `__defineGetter__`, `toString`, `valueOf`).
4. **Уверенность:** Подтверждено.
5. **Severity:** Info.

---

### INVARIANT-IMPLICATION-DIRECTION-1. Асимметрия инварианта: допустимость отсутствия ключа из `conflicts` в результирующем словаре `values`

1. **Суть:**
   В задаче FND-CFG-8 сформулирован инвариант:
   > *«каждый ключ из `carried` и `defaulted` присутствует в `values`, и каждый ключ из `values` встречается ровно в одном из списков `carried`/`defaulted`/`conflicts`»*.
   
   В тест-сьюте `settings-migrate.test.ts:1141-1147` инвариант проверен как:
   ```ts
   const valueKeys = Object.keys(res.values);
   for (const k of valueKeys) {
     const inCarried = res.carried.includes(k) ? 1 : 0;
     const inDefaulted = res.defaulted.includes(k) ? 1 : 0;
     const inConflicts = res.conflicts.some((c) => c.key === k) ? 1 : 0;
     expect(inCarried + inDefaulted + inConflicts).toBe(1);
   }
   ```
2. **Файл и строки:**
   - [`packages/config/src/settings-migrate.ts:184-199`](file:///srv/projects/Agent%20projects/business-platform/packages/config/src/settings-migrate.ts#L184-L199)
   - [`packages/config/tests/settings-migrate.test.ts:1141-1147`](file:///srv/projects/Agent%20projects/business-platform/packages/config/tests/settings-migrate.test.ts#L1141-L1147)
3. **Анализ:**
   Данная проверка подтверждает включение $\text{keys}(values) \subseteq \text{carried} \cup \text{defaulted} \cup \text{conflicts}$ с дизъюнктностью. Обратное включение для `conflicts` ($\text{conflicts} \subseteq \text{keys}(values)$) **не выполняется и не должно выполняться**: если конфликт возник из-за `now_required`, а у обязательного поля в схеме нет умолчания (`defVal === undefined`), поле не попадает в `values`. Это подтверждено отдельным ассертом `expect(Object.prototype.hasOwnProperty.call(res.values, 'api_token')).toBe(false)`. Поведение логически корректно и полностью согласуется со спецификацией FND-CFG-7/8.
4. **Уверенность:** Подтверждено.
5. **Severity:** Info.

---

## 8. Итоговая оценка

- Код инкрементов PR #271 (FND-CFG-8) и PR #272 (FND-API-13) выполнен качественно, с соблюдением требований безопасности типов, prototype safety, иммутабельности и независимости от хост-окружения.
- Замечания имеют уровень Low/Info и не требуют блокирующих исправлений перед продолжением работы над следующими инкрементами (FND-API-14 и FND-DB-6).
