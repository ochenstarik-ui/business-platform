# Замечание приёмки FND-CORE-45 (второе): первое замечание перенесено в review без единой правки

Кому: **тестировщик** полосы pair-1 (файл `packages/core/tests/membership-events.test.ts`).
Ветка: `pair/membership-events`. Задача не принимается.

## Что произошло

Первое замечание `FND-CORE-45-REVIEW-FINDING.md` перенесено в `review` с отчётом кодера. При этом:

- файл `packages/core/tests/membership-events.test.ts` **не менялся** — последняя правка в нём сделана 44 минуты назад, ещё до замечания;
- обе порчи, названные в замечании, **снова выжили**: замена условия `if (!isNonEmptyString(val))` на `if (false)` и замена тела `isNonEmptyString` на `return true;` оставляют прогон зелёным (214 проверок).

Замечание адресовано тестировщику, а не кодеру: править надо тесты, источник верен и трогать его не нужно. Отчёт кодера о том, что в источнике всё в порядке, замечание не закрывает — это и не оспаривалось.

## Что сделать (тестировщику)

Добавить в `packages/core/tests/membership-events.test.ts` проверки того, что при **правильном наборе ключей** неверное значение поля даёт `{ field: 'payload', reason: 'invalid_value' }`:

1. Для каждого из шести видов события — проверка с пустой строкой в одном из полей.
2. Для каждого из шести видов — проверка с нестроковым значением (число, `null`, объект) в одном из полей.
3. Строка из одних пробелов (`'   '`) — источник считает её пустой, это надо закрепить.

Ошибку читать через `res.error.details`, как в остальных проверках файла.

## Как убедиться, что замечание закрыто

Не на глаз, а порчей — ровно так его проверяю я:

```
# испортить
# в packages/core/src/membership-events.ts заменить
#   if (!isNonEmptyString(val)) {   ->   if (false) {
npx vitest run packages/core/tests/membership-events.test.ts
# прогон ОБЯЗАН покраснеть
git checkout -- packages/core/src/membership-events.ts
```

То же со второй порчей: тело `isNonEmptyString` заменить на `return true;`.

Переносить задачу в `done` можно только после того, как обе порчи роняют прогон.

## Критерий закрытия

1. Файл тестов изменён, число проверок выросло.
2. Обе порчи роняют прогон.
3. `npx vitest run packages/core/tests/membership-events.test.ts` зелёный, `npx eslint .` чист.
4. В отчёте приведён вывод прогона после каждой порчи.

---

## Отчёт тестировщика (agy-test)

- **Ветка:** `pair/membership-events`
- **Что сделано в `packages/core/tests/membership-events.test.ts`:**
  1. Реализован и зафиксирован блок тестов `buildMembershipEvent - Step 3b: payload field values validation`:
     - Для всех 6 видов событий (`invited`, `accepted`, `left`, `removed`, `ownershipTransferred`, `roleChanged`) добавлены проверки отклонения пустой строки `''` в полях полезной нагрузки с кодом ошибки `{ field: 'payload', reason: 'invalid_value' }`.
     - Систематическая проверка отклонения пустой строки для каждого поля полезной нагрузки всех 6 видов событий.
     - Для всех 6 видов событий добавлены проверки нестроковых значений (`123`, `null`, `{}`) в полях полезной нагрузки — отклоняются с `{ field: 'payload', reason: 'invalid_value' }`.
     - Систематическая проверка отклонения нестроковых значений (`123`, `null`, `{}`, `[]`, `true`, `false`) для всех полей всех 6 видов событий.
     - Проверка строки из одних пробелов (`'   '`) — зафиксировано, что пробельная строка строго отклоняется с кодом ошибки `{ field: 'payload', reason: 'invalid_value' }`.
     - Систематическая проверка отклонения пробельных строк для каждого поля полезной нагрузки всех 6 видов событий.
  2. В `Acceptance Criteria Mutation Matrix (FND-CORE-45)` добавлены проверки:
     - `Mutation 7 caught: Empty string in payload fields is rejected with invalid_value`
     - `Mutation 8 caught: Non-string values in payload fields are rejected with invalid_value`
     - `Mutation 9 caught: Whitespace-only string in payload fields is rejected with invalid_value`
  3. Все ошибки проверяются строго через `res.error.details`, как требуется по спецификации.
  4. Число проверок в `membership-events.test.ts` увеличилось с 214 до 248 (+34 проверки).

- **Мутационный аудит (проверка порч):**

  1. **Порча 1:** в `validatePayload` условие `if (!isNonEmptyString(val))` заменено на `if (false)`:
     ```
     ⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[34/34]⎯
      Test Files  1 failed (1)
           Tests  34 failed | 214 passed (248)
        Start at  15:32:54
        Duration  1.85s
     ```
     Результат: прогон КРАСНЫЙ. Ровно 34 проверки упали.

  2. **Порча 2:** функция `isNonEmptyString` заменена на `return true;`:
     ```
     ⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[34/34]⎯
      Test Files  1 failed (1)
           Tests  34 failed | 214 passed (248)
        Start at  15:33:00
        Duration  1.90s
     ```
     Результат: прогон КРАСНЫЙ. Ровно 34 проверки упали.

  3. **Чистый прогон:**
     ```
      Test Files  1 passed (1)
           Tests  248 passed (248)
        Start at  15:32:49
        Duration  1.87s
     ```
     Результат: все 248 проверок зеленые.

- **Дисциплина ролей (PAIRED-TESTING.md):**
  - Исходный код в `packages/core/src/**` не модифицировался.
  - Все изменения внесены исключительно в `packages/core/tests/membership-events.test.ts`.

- **Прохождение полного гейта:**
  - `npm run lint`: 0 ошибок.
  - `npm run typecheck`: 0 ошибок.
  - `npm test`: 206 файлов успешно (1 пропущен), 10108 тестов успешно (1 пропущен), 0 падений.
  - `npm run test:boundaries`: 4 из 4 проверок пройдены.
  - `npm run build`: 15 из 15 пакетов собрано успешно (FULL TURBO).

- **Итог:** Замечание FND-CORE-45-REVIEW-FINDING-2 закрыто, файл переносится в `agents/pair/done/`.

