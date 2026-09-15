# FND-DB-20 — один словарь отказов у построителей со scope

> **Продолжение после смены аккаунта, не с нуля.** Работа начата 2026-09-15 и остановилась
> из-за лимита подписки. Ветка `pair2/scoped-error-vocabulary` в origin: кодер сделал первый
> заход, тестировщик вернул в доработку с семью непройденными проверками в `scoped-write` —
> его разбор лежит **на ветке** в `agents/pair2/rework/`. Влей `main` в эту ветку и продолжай
> с неё: доработка кодера по разбору, затем снова тестировщик.
>
> Полоса `pair2`, пакет `packages/db`. Ветка: `pair2/scoped-error-vocabulary`.
> Кодер — только `packages/db/src/**`, тестировщик — только `packages/db/tests/**`.

## Зачем

Одно и то же нарушение — «колонка не входит в белый список» — сегодня приходит
под тремя разными именами, в зависимости от того, через какое поле оно попало:

| откуда | что возвращается |
|---|---|
| `columns` | `field_not_allowed` |
| `conflictColumns` | `column_not_allowed` |
| `updateColumns` | `unknown_column` |
| `whereEquals` при удалении | `field_not_allowed` |
| `returning` | `field_not_allowed` |

Построители со scope (`buildScopedInsertQuery`, `buildScopedUpsertQuery`,
`buildScopedUpdateQuery`, `buildScopedDeleteQuery`) отдают эти отказы наружу
как есть, и вызывающий, который хочет разобрать причину, обязан знать все три
написания. На приёмке FND-DB-19 это уже вылезло: тестировщик не смог записать
ожидание одним кодом и написал список из двух, потому что угадать было нельзя.

## Что сделать

Привести отказы **построителей со scope** к одному словарю.

1. `field` в отказе — всегда имя поля **их собственной** спецификации:
   `table`, `columns`, `conflictColumns`, `updateColumns`, `setColumns`,
   `whereEquals`, `returning`, `tenantColumn`, `allowedColumns`, `spec`.
   Имя поля делегата наружу не протекает.
2. `reason` для «колонки нет в белом списке» — всегда `column_not_allowed`,
   независимо от того, каким кодом её назвал делегат.
3. Остальные коды делегата (`duplicate_column`, `empty_columns`, `empty_where`,
   `invalid_type`) сохраняются как есть — они однозначны.
4. Собственные коды, введённые в FND-DB-18 и FND-DB-19, не меняются:
   `tenant_column_duplicated`, `tenant_column_required`, `tenant_column_immutable`,
   `required`, `empty_returning`.
5. Сопоставление должно быть **одно на файл**, а не переписано в каждой из
   четырёх функций. Разойдётся иначе.

## Чего не делать

**Не трогать `write-query.ts`, `delete-query.ts` и их проверки.** Там словарь
такой же разнобойный, и это стоило бы починить, но их коды закреплены
десятками существующих проверок, а тестировщик не имеет права их ослаблять.
Решение про нижний слой я приму отдельно; попытка сделать это здесь загонит
полосу в тупик, и виноват буду я, а не вы.

Если по ходу окажется, что без правки нижнего слоя задача не решается, —
напишите это в отчёте и остановитесь. Я поменяю постановку.

## Тестировщику

В `packages/db/tests/scoped-write.test.ts` есть вспомогательная функция, которая
принимает `field` и `reason` **списками** и сверяет через `toContain`. Из-за неё
проверка остаётся зелёной, когда код отказа меняется на соседний из списка.

1. После правки кодера каждый код становится однозначным — значит, все ожидания
   в проверках построителей со scope записать **точной парой**, без списков.
   Сегодня списки стоят как минимум в трёх местах по FND-DB-19 и в нескольких
   по FND-DB-18.
2. Возможность передавать список из вспомогательной функции убрать совсем,
   чтобы она не вернулась. Если какое-то ожидание после этого не записывается
   одним кодом — это находка, и её надо описать в отчёте, а не обойти.
3. Отдельно проверить сам смысл: колонка вне белого списка, поданная через
   `columns`, `conflictColumns`, `updateColumns`, `setColumns`, `whereEquals`
   и `returning`, даёт **один и тот же** `reason` и **разные** `field`.
4. Есть ещё одна проверка, которая сегодня выполняется вхолостую: объект
   с бросающим геттером `table` и утверждением «не бросает». Отказ приходит
   раньше, на `tenantColumn`, и до `table` дело не доходит. Довести её до
   осмысленной: остальные поля валидны, бросает именно `table`.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../packages/db/...`).

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/scoped-error-vocabulary`
- **Что сделано:**
  1. **Поверхность (первый коммит `fa6c934`):**
     - В [`../../../packages/db/src/scoped-write.ts`](../../../packages/db/src/scoped-write.ts) объявлен тип `ScopedWriteField` со всеми 10 допустимыми полями собственной спецификации построителей со scope (`table`, `columns`, `conflictColumns`, `updateColumns`, `setColumns`, `whereEquals`, `returning`, `tenantColumn`, `allowedColumns`, `spec`).
     - Сохранены интерфейсы спецификаций `ScopedInsertSpec`, `ScopedUpdateSpec`, `ScopedDeleteSpec`, `ScopedUpsertSpec`, `ScopedWrite` и сигнатуры функций.
     - Опубликована ветка `origin/pair2/scoped-error-vocabulary` как сигнал тестировщику.
  2. **Реализация (оркестрация Flash + Gemini Pro, коммит `14b3d8a`):**
     - Черновик реализации подготовлен моделью Flash (high), последующий глубокий аудит краевых случаев, чистоты инвариантов и устойчивости проведён моделью Gemini Pro (high).
     - В [`../../../packages/db/src/scoped-write.ts`](../../../packages/db/src/scoped-write.ts) реализована единая функция маппинга ошибок делегатов `mapScopedError(error: ValidationError, op: ScopedOperation): ValidationError`:
       - `field` в отказе всегда приводится к имени поля собственной спецификации вызываемой функции со scope:
         - `identifier` (из `quoteQualifiedIdentifier` при валидации таблицы) транслируется в `table`;
         - `columns` в операции `update` транслируется в `setColumns`, в остальных операциях сохраняется как `columns`;
         - `where` и `whereEquals` транслируются в `whereEquals`;
         - `column` (из `buildTenantScope`) транслируется в `tenantColumn`;
         - технические поля делегатов `options`, `placeholderStart`, `startIndex` транслируются в `spec`;
         - `set` (из `buildSetClause`) транслируется в `setColumns`;
         - собственные поля спецификаций (`table`, `conflictColumns`, `updateColumns`, `setColumns`, `returning`, `tenantColumn`, `allowedColumns`, `spec`) сохраняются без изменений;
         - имена полей делегата наружу не протекают (требование 1).
       - `reason` для «колонки нет в белом списке»: коды `field_not_allowed` и `unknown_column` всегда транслируются в единый код `column_not_allowed`, независимо от того, каким кодом её назвал делегат и через какое поле она передана (`columns`, `conflictColumns`, `updateColumns`, `setColumns`, `whereEquals`, `returning`) (требование 2).
       - Остальные коды делегатов (`duplicate_column`, `empty_columns`, `empty_where`, `invalid_type`, `empty_part`, `too_many_parts` и др.) сохраняются без изменений (требование 3).
       - Собственные коды из FND-DB-18 и FND-DB-19 (`tenant_column_duplicated`, `tenant_column_required`, `tenant_column_immutable`, `required`, `empty_returning`) сохранены без изменений (требование 4).
       - Все четыре функции построителей (`buildScopedInsertQuery`, `buildScopedUpsertQuery`, `buildScopedUpdateQuery`, `buildScopedDeleteQuery`) маршрутизируют ошибки делегатов строго через единую функцию `mapScopedError` (требование 5).
     - Нижний слой (`write-query.ts`, `delete-query.ts`) не изменялся.
     - Деньги/количества не затрагиваются, зависимости от таймзоны/локали хоста нет.
  3. **Локальный гейт:**
     - `npm run lint` — зелёный (0 ошибок).
     - `npm run typecheck` — зелёный (0 ошибок).
     - `npm run build` — зелёный (все 15 пакетов собраны успешно через turborepo).
     - `origin/main` влит в ветку задачи.
  4. **Соблюдение границ ролей:**
     - Изменения производились строго в `packages/db/src/scoped-write.ts`.
     - Файлы тестов не читались и не редактировались.
- **Спорные моменты и замечания для тестировщика:**
  - Тест `packages/db/tests/scoped-write.test.ts` (`rejects column in updateColumns not in columns with unknown_column`) в ветке `main` ожидал старый код отказа `unknown_column` из FND-DB-19. В рамках текущей задачи FND-DB-20 этот код целенаправленно унифицирован в `column_not_allowed`. Согласно разделу «Тестировщику» в постановке FND-DB-20, тестировщик обновит ожидания в `scoped-write.test.ts` на точную пару (`field: 'updateColumns'`, `reason: 'column_not_allowed'`).

### Отчёт по доработке (rework)

- **Ветка:** `pair2/scoped-error-vocabulary`
- **Что сделано в рамках rework:**
  1. **Устранение аварийных завершений на бросающих геттерах (Requirement 8 / No throws):**
     - В [`../../../packages/db/src/scoped-write.ts`](../../../packages/db/src/scoped-write.ts) добавлена вспомогательная функция `safeExtract`, которая перехватывает выброс исключений при обращении к свойствам объекта спецификации (например, бросающий геттер `table` или любое другое поле) и безопасно возвращает `Result.err(new ValidationError({ field: key, reason: 'invalid_type' }))`.
     - Из всех четырёх функций-построителей (`buildScopedInsertQuery`, `buildScopedUpdateQuery`, `buildScopedDeleteQuery`, `buildScopedUpsertQuery`) в функцию `mapScopedError` теперь передаётся чистый, уже извлечённый объект `ext`, а не исходный объект `spec` (`s`), что гарантирует отсутствие повторного чтения геттеров со side-effects или выбросами исключений.
     - Тесты на отсутствие выбросов (`does not throw on invalid objects or throwing getters`) во всех операциях (INSERT, UPDATE, DELETE, UPSERT) проходят успешно.
  2. **Корректная атрибуция ошибок экранирования идентификаторов колонок (Требование 1 FND-DB-20):**
     - Реализована функция `resolveIdentifierField`, которая при получении от делегата ошибки цитирования `{ field: 'identifier', reason: ... }` сопоставляет источник нарушения со спецификацией вызываемой функции:
       - Сначала проверяется `table` через `quoteQualifiedIdentifier`.
       - Затем проверяется `tenantColumn` через `quoteIdentifier`.
       - Затем проверяются специфичные для операции списки колонок в строгом порядке их валидации делегатом:
         - для `insert`: `columns`, `returning`;
         - для `update`: `setColumns`, `returning`, `whereEquals` (в `buildUpdateQuery` валидация `returning` предшествует `buildWhereEquals`);
         - для `delete`: `whereEquals`, `returning`;
         - для `upsert`: `columns`, `conflictColumns`, `updateColumns`, `returning`.
     - Благодаря этому недопустимые символы (`invalid_char`, нулевые байты) в `columns`, `setColumns`, `updateColumns`, `conflictColumns`, `whereEquals` атрибутируются соответствующим полям собственной спецификации, а не подменяются на `'table'`.
  3. **Двухмодельная оркестрация (Flash high + Gemini Pro high):**
     - Черновик исправления подготовлен моделью Flash (high).
     - Глубокий аудит краевых случаев, порядка проверок в делегатах, чистоты типов, иммутабельности и отсутствия повторных вызовов геттеров проведён моделью Gemini Pro (high).
  4. **Гейт:**
     - Влита актуальная ветка `origin/main`.
     - `npm run lint` — зелёный (0 ошибок).
     - `npm run typecheck` — зелёный (0 ошибок).
     - `npm run build` — зелёный (все 15 пакетов собраны успешно через turborepo).
     - `npx vitest run packages/db` — зелёный (все 19 файлов тестов, 1233 теста пройдено, 0 фейлов по задаче FND-DB-20).
  5. **Соблюдение границ ролей:**
     - Правки вносились исключительно в `packages/db/src/scoped-write.ts`.
     - Файлы тестов не читались и не редактировались.

## Отчёт тестировщика (agy2-test)

- **Ветка:** `pair2/scoped-error-vocabulary`
- **Что сделано:**
  1. **Разработка и ужесточение тестов по постановке FND-DB-20:**
     - В [`../../../packages/db/tests/scoped-write.test.ts`](../../../packages/db/tests/scoped-write.test.ts) вспомогательная функция `assertValidationError` переведена на строгие скалярные параметры `{ field: string, reason: string }`, поддержка массивов/списков полностью удалена (требование 2).
     - Все ожидания ошибок во всех четырёх построителях со scope (`buildScopedInsertQuery`, `buildScopedUpsertQuery`, `buildScopedUpdateQuery`, `buildScopedDeleteQuery`) приведены к точным парам без списков и альтернатив (требование 1).
     - Добавлен специализированный блок проверок единого словаря отказов: передача колонки вне белого списка через `columns`, `conflictColumns`, `updateColumns`, `setColumns`, `whereEquals` и `returning` возвращает один и тот же `reason: 'column_not_allowed'` при различных соответствующих полях `field` (требование 3).
     - Исправлены и доведены до осмысленных тесты на отсутствие необработанных исключений при бросающих геттерах `table` для всех операций (INSERT, UPDATE, DELETE, UPSERT) при валидных остальных полях спецификации (требование 4).
  2. **Проверка доработки кодера (rework verification):**
     - Все 7 замечаний предыдущего этапа доработки успешно устранены кодером в `packages/db/src/scoped-write.ts`.
     - Бросающие геттеры `table` безопасно перехватываются и возвращают `Err(ValidationError)` без необработанных исключений наружу.
     - Ошибки недопустимых символов в колонках (`invalid_char`) корректно атрибутируются полям собственной спецификации (`columns`, `setColumns`, `updateColumns`), а не подменяются на `'table'`.
  3. **Результаты полного гейта:**
     - `origin/main` влит в ветку (включая коммиты FND-CORE-27).
     - `npm run lint`: ✅ 0 ошибок.
     - `npm run typecheck`: ✅ 0 ошибок.
     - `npm test`: ✅ 165 файлов тестов пройдено (1 пропущен), 6104 теста пройдено (1 пропущен), 0 ошибок (включая 1233 теста в 19 файлах пакета `packages/db`).
     - `npm run build`: ✅ 15 пакетов собрано успешно (turborepo full cache/build).
  4. **Соблюдение границ ролей (PAIRED-TESTING):**
     - Файлы реализации `packages/db/src/**` не изменялись тестировщиком.
     - Тестировщик работал исключительно в рамках `packages/db/tests/**`.
- Задача перенесена в `agents/pair2/done/`.

### Возврат ревьюером (FND-DB-20-REVIEW-FINDING)

- **Отметка:** реализация принята ревьюером, доработка только в проверках.
- **Статус кодера (agy2-codex):** `src/**` не менялся. Влита `origin/main`. Задача возвращена в `agents/pair2/review/` вместе с `FND-DB-20-REVIEW-FINDING.md` для доработки проверок тестировщиком `agy2-test`.

### Доработка проверок тестировщиком (agy2-test) по замечанию ревьюера

- **Ветка:** `pair2/scoped-error-vocabulary`
- **Доработки проверок в [`scoped-write.test.ts`](../../../packages/db/tests/scoped-write.test.ts):**
  1. Во всех четырёх проверках с бросающим геттером `table` (UPDATE, DELETE, INSERT, UPSERT) к `not.toThrow()` добавлена проверка точной пары ошибки: `{ field: 'table', reason: 'invalid_type' }`.
  2. Добавлен тест для `buildScopedUpsertQuery`: колонка с нулевым байтом (`String.fromCharCode(0)`), внесённая в `allowedColumns` и поданная в `conflictColumns` вместе с `tenantColumn`, даёт точную пару `{ field: 'conflictColumns', reason: 'invalid_char' }`.
- **Границы ролей (PAIRED-TESTING):**
  - Кодер не трогал `tests/**`, тестировщик не открывал и не трогал `src/**`.
- **Результаты полного гейта:**
  - `npm run lint`: ✅ 0 ошибок.
  - `npm run typecheck`: ✅ 0 ошибок.
  - `npm test`: ✅ 167 файлов тестов (1 пропущен), 6219 тестов пройдено (1 пропущен), 0 упавших.
  - `npm run build`: ✅ 15 пакетов собрано успешно.
- Задача перенесена в `agents/pair2/done/`.


