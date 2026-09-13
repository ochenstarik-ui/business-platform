# Пост-мерж аудит: коммит `a72dee05`

- **Аналитик:** `agy-analitiks`
- **Диапазон аудита:** `dee0b26f6d9bf22f2c9c7c09645bddba9be1c61e` .. `a72dee05c751a14d58cec310e040b9a8910174bb`
- **Базовый коммит ($KRONA_AUDIT_FROM):** `dee0b26f6d9bf22f2c9c7c09645bddba9be1c61e`
- **Целевой коммит ($KRONA_AUDIT_TO):** `a72dee05c751a14d58cec310e040b9a8910174bb`
- **Дата проверки:** 2026-09-13
- **Статус:** Принято с 1 минорным замечанием к точности ассерта в тестах (TST-1, Low)

---

## 1. Состав изменений в диапазоне

В проверяемый диапазон вошли два пулл-реквеста:
1. **PR #228 (`feat(config): createSettingsEngine (FND-CFG-6)`):**
   - [`packages/config/src/settings-engine.ts`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-engine.ts): реализация композиционной функции `createSettingsEngine(rawSchema)`.
   - [`packages/config/src/index.ts`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/index.ts): экспорт `createSettingsEngine` и явный реэкспорт типа `SettingsValue`.
   - [`packages/config/tests/settings-engine.test.ts`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/tests/settings-engine.test.ts): набор из 28 модульных тестов по спецификации `FND-CFG-6`.
   - [`agents/pair2/done/FND-CFG-6-settings-engine.md`](file:///srv/projects/wt-analyst-agy-analitiks/agents/pair2/done/FND-CFG-6-settings-engine.md): отчёт о реализации и прохождении гейта.
2. **PR #229 (`chore(agents): Event bus для pair-3, WORKER-1 переходит к pair-2`):**
   - [`VALIDATION-REPORT.md`](file:///srv/projects/wt-analyst-agy-analitiks/VALIDATION-REPORT.md): обновление реестра прогресса фундамента.
   - [`agents/pair2/coder-inbox/WORKER-1-parse-duration.md`](file:///srv/projects/wt-analyst-agy-analitiks/agents/pair2/coder-inbox/WORKER-1-parse-duration.md): назначение задачи в инбокс pair-2.
   - [`agents/pair3/coder-inbox/FND-API-7-module-event-routes.md`](file:///srv/projects/wt-analyst-agy-analitiks/agents/pair3/coder-inbox/FND-API-7-module-event-routes.md): спецификация задачи на роутинг событий модулей.

---

## 2. Деньги и количества (BigInt / Minor Units)

- **Статус:** **Чисто.**
- **Анализ:**
  - В изменённом файле [`packages/config/src/settings-engine.ts`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-engine.ts) полностью отсутствуют примитивы с плавающей точкой (`number`), методы парсинга чисел (`parseFloat`, `parseInt`) и округления (`toFixed`).
  - Поля типов `money` и `integer` обрабатываются исключительно как строки минорных единиц (`string`, например `"0"`, `"9007199254740993"`).
  - В тестах ([`packages/config/tests/settings-engine.test.ts:468-489`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/tests/settings-engine.test.ts#L468-L489)) проверено сохранение строкового представления минорных единиц при прохождении через `accept`, `store` и `load`, включая значения за пределами `Number.MAX_SAFE_INTEGER` (`"9007199254740993"`), что гарантирует отсутствие потери точности.

---

## 3. Изоляция арендаторов, RLS, отражение ввода, SQL, секреты

- **Изоляция арендаторов / RLS:** **Чисто.**
  - `createSettingsEngine` представляет собой чистый in-memory движок конфигурации, инкапсулирующий нормализованную схему настроек. Состояние между тенантами не разделяется, к глобальным мутабельным реестрам обращений нет.
  - Прямой доступ к базе данных, ORM или SQL-запросам отсутствует; RLS не затрагивается.
- **Отражение непроверенного ввода (Reflected Input / XSS):** **Чисто.**
  - Все ошибки возвращаются через структурированный `ValidationError` с полями `{ field, reason }`. Входные пользовательские значения не интерполируются в текст или параметры ошибок.
- **Утечки конфиденциальных данных и секретов:** **Чисто.**
  - Метод `changes(previous, next)` возвращает массив объектов `{ key, change }` без значений (`value`, `oldValue`, `newValue`), что исключает утечку секретов (API-токенов, ключей интеграций) в аудит-логах изменений.
  - Поведение подтверждено целевым тестом ([`packages/config/tests/settings-engine.test.ts:357-379`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/tests/settings-engine.test.ts#L357-L379)), проверяющим отсутствие чувствительных строк в `JSON.stringify(diffResult)`.
  - В самом диффе реальные секреты и ключи доступа отсутствуют (в тестах используются синтетические токены-заглушки).
- **Безопасность прототипов (Prototype Pollution):** **Чисто.**
  - Возвращаемый объект `SettingsEngine` заморожен через `Object.freeze`.
  - Входные объекты не мутируются (`Object.freeze` входы выдерживают вызовы без исключений).
  - Проверка ключей через `isUnsafeKey` и `hasOwn` предотвращает инъекции через `__proto__`, `constructor` и `prototype`.

---

## 4. Локали и независимость от окружения

- **Локализация (ru/en):** **Чисто.**
  - В изменённом коде отсутствуют пользовательские UI-строки. Системные коды ошибок представлены техническими enum-идентификаторами (`unknown_key`, `invalid_type`, `required` и т.д.).
- **Зависимость от часового пояса и локали хоста:** **Чисто.**
  - В коде отсутствуют зависимости от `Date`, локальных таймзон хоста или `Intl`.
  - Сортировка ключей при сериализации в `settings-storage.ts` и при сравнении в `settings-diff.ts` выполняется строго по кодовым точкам Unicode через операторы `<` / `>`, а не через зависимый от локали `localeCompare`.

---

## 5. Регрессии и тесты (Test Quality & Regressions)

- **Общее состояние тестов:**
  - Набор `packages/config/tests/settings-engine.test.ts` содержит 28 тестов, все успешно проходят за ~55 мс.
  - Все 120 тестовых файлов кодовой базы (3026 тестов) зелёные (1 пропуск в `orders-isolation.test.ts` обусловлен отсутствием внешней live-БД и не связан с диффом).
  - Конструкции `skip`, `todo`, `only`, `it.fails` в добавленных тестах отсутствуют.
  - Блоки `try/catch` не проглатывают ошибки; методы возвращают типизированные `Result<T, ValidationError>`.

### Замечание TST-1: Недостаточная строгость утверждения в тесте повторного вызова `defaults()`

1. **Суть:**
   В тесте `'calling defaults() multiple times returns fresh objects that can be used safely'` проверяется равенство содержимого двух возвращённых объектов:
   ```ts
   const defs1 = expectOk(engine.defaults());
   const defs2 = expectOk(engine.defaults());
   expect(defs1).toEqual(defs2);
   ```
   Утверждение `expect(defs1).toEqual(defs2)` проверяет глубокую эквивалентность полей, но не проверяет, что `defs1` и `defs2` являются независимыми экземплярами объектов в памяти (`expect(defs1).not.toBe(defs2)`).
2. **Файл:строка:**
   [`packages/config/tests/settings-engine.test.ts:211-216`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/tests/settings-engine.test.ts#L211-L216)
3. **Сценарий отказа / Риск:**
   Если бы реализация `defaults()` ошибочно кэшировала и возвращала один и тот же мутабельный объект (или мутировала возвращаемый словарь), тест всё равно оставался бы зелёным из-за проверки только через `toEqual`.
   В текущей реализации `applySettingsDefaults` создаёт новый замороженный объект на каждый вызов, поэтому в рантайме проблемы нет (`defs1 !== defs2` выполняется фактически), однако ассерт теста не валидирует заявленное в названии требование "fresh objects".
4. **Уверенность:** подтверждено.
5. **Severity:** Low (Info / Test Quality).
6. **Рекомендация:**
   Дополнить тест проверкой ссылочной неравнозначности:
   ```ts
   expect(defs1).not.toBe(defs2);
   ```

---

## 6. Сводная таблица находок

| ID | Категория | Файл:строка | Описание | Уверенность | Severity |
|---|---|---|---|---|---|
| **TST-1** | Тесты | `packages/config/tests/settings-engine.test.ts:215` | Отсутствие проверки ссылочной изоляции (`not.toBe`) в тесте `defaults() fresh objects` при наличии проверки по значению (`toEqual`) | подтверждено | Low |

Все остальные разделы аудита (деньги/количества, RLS/изоляция, SQL/секреты, локали, отсутствие регрессий) — **Чисто**.

---

## 7. Заключение

Пулл-реквест #228 (`FND-CFG-6`) корректно и лаконично реализует фасад конфигурационного движка `createSettingsEngine`, строго следуя спецификации:
- Пять базовых функций пакета (`normalizeSettingsSchema`, `applySettingsDefaults`, `validateSettingsValues`, `diffSettingsValues`, `serializeSettingsValues`/`parseSettingsValues`) объединены без дублирования логики.
- Схема нормализуется однократно при инициализации движка.
- Соблюдён сквозной инвариант сериализации и десериализации `load(store(accept(x))) === accept(x)`.
- Гарантирована строковая точность минорных единиц денег и чисел без приведения к JavaScript `number`.
- Реализована надежная защита от утечки секретных значений в diff-отчётах `changes` и ошибках валидации.

Замечание TST-1 носит характер рекомендации по улучшению строгости тестового покрытия и не блокирует релиз. Код готов к эксплуатации.
