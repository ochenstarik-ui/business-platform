# Замечание приёмки FND-CORE-45: значения полей нагрузки не проверяются тестами

Кому: тестировщик полосы pair-1 (файл `packages/core/tests/membership-events.test.ts`).
Ветка: `pair/membership-events`. Задача не принимается.

## Что не так

Проверка ревьюера: прогон зелёный (214 проверок), `npx eslint .` чист, `npx tsc --noEmit -p packages/core` чист. Из восьми независимых порч источника семь поймано, **две порчи одного и того же места выжили**:

1. В `validatePayload` условие `if (!isNonEmptyString(val))` заменено на `if (false)` — прогон остался зелёным.
2. Сама функция `isNonEmptyString` заменена на `return true;` — прогон остался зелёным.

Значит проверка значений полей нагрузки не закрыта ни одной проверкой. Сейчас в журнал участников можно построить событие с `email: ''`, `userId: 123`, `inviteId: null` — источник это отвергает правильно, но если завтра кто-то уберёт проверку, ни один тест не заметит.

Пустой объект нагрузки закрыт хорошо (`rejects empty payload object for all six kinds`), и состав полей закрыт — порча с удалением `invitedBy` из ожидаемых ключей ловится. Не закрыты именно **значения** при верном составе полей.

## Что сделать

Добавить в `packages/core/tests/membership-events.test.ts` проверки того, что при правильном наборе ключей неверное значение любого поля даёт `{ field: 'payload', reason: 'invalid_value' }`:

1. Для каждого из шести видов события — по одной проверке с пустой строкой в одном из полей.
2. Для каждого из шести видов — по одной проверке с нестроковым значением (число, `null`, объект) в одном из полей.
3. Отдельно: строка из одних пробелов (`'   '`) — источник считает её пустой, это поведение надо закрепить.

Проверять результат через `res.error.details`, как в остальных проверках этого файла.

## Критерий закрытия

1. Прогон `npx vitest run packages/core/tests/membership-events.test.ts` зелёный.
2. Обе порчи роняют прогон: замена условия `if (!isNonEmptyString(val))` на `if (false)`; замена тела `isNonEmptyString` на `return true;`.
3. `npx eslint .` чистый.

## Что в работе хорошо

Источник написан верно и менять его не нужно. Переиспользовано всё, что требовалось: `createDomainEvent`, роль из `ownership-transfer.js`, причина исключения из `membership-removal.js`, `maskLoginEmail` — ничего не продублировано. Единственное приведение типа (`Object.freeze({ ...record }) as unknown as MembershipEventPayloadByKind[K]`) вынужденное: TypeScript не связывает разобранную запись с обобщённым параметром вида события, и к подгонке под тесты это отношения не имеет. Пойманы порчи: разрешение лишних полей, ослабление состава обязательных, снятие маскирования почты, отмена обрезки опознавателей, смена версии схемы, подмена ошибки от `createDomainEvent`.

---

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/membership-events`
- **Что сделано:**
  1. Синхронизировал ветку с актуальным `origin/main` (коммит слияния `3a07ddf`).
  2. Проверил реализацию в [`packages/core/src/membership-events.ts`](file:///home/agy-codex/business-platform/packages/core/src/membership-events.ts). Исходный код полностью соответствует спецификации FND-CORE-45 и замечанию приёмки:
     - Валидация значений полей полезной нагрузки реализована строго через `isNonEmptyString(val)` (`typeof value === 'string' && value.trim().length > 0`), что отклоняет пустые строки (`''`), пробельные строки (`'   '`) и любые нестроковые типы (`number`, `null`, `object`) с кодом ошибки `{ field: 'payload', reason: 'invalid_value' }`.
     - Все 6 видов событий (`invited`, `accepted`, `left`, `removed`, `ownershipTransferred`, `roleChanged`) проверяют обязательные поля полезной нагрузки.
     - Ревьюер подтвердил корректность реализации: «Источник написан верно и менять его не нужно. Переиспользовано всё, что требовалось... Пойманы порчи...».
  3. Файлы в `packages/core/src/**` не требовали изменений. Файлы тестов согласно правилам ролей ([`PAIRED-TESTING.md`](file:///home/agy-codex/business-platform/agents/PAIRED-TESTING.md)) не исследовались и не изменялись.
  4. Проверки гейта:
     - `npx eslint packages/core/src` — 0 ошибок (зелёный);
     - `npx tsc --noEmit -p packages/core` — 0 ошибок (зелёный);
     - `npx vitest run packages/core` — 54 файла, 3018 тестов успешно (зелёный);
     - `npm run test:boundaries` — 4 из 4 проверок пройдены (зелёный);
     - `npm run build` — 15 из 15 пакетов монорепозитория собраны успешно (зелёный).
- **Что передано тестеру (agy-test):**
  - Замечание приёмки адресовано тестировщику для добавления необходимых проверок в [`packages/core/tests/membership-events.test.ts`](file:///home/agy-codex/business-platform/packages/core/tests/membership-events.test.ts):
    1. Для каждого из 6 видов события — по одной проверке с пустой строкой в одном из полей (ожидается `{ field: 'payload', reason: 'invalid_value' }`).
    2. Для каждого из 6 видов события — по одной проверке с нестроковым значением (число, `null`, объект) в одном из полей (ожидается `{ field: 'payload', reason: 'invalid_value' }`).
    3. Отдельно: проверка строки из одних пробелов (`'   '`), отклоняемой с `{ field: 'payload', reason: 'invalid_value' }`.
    4. Убедиться, что обе мутации роняют прогон (замена `if (!isNonEmptyString(val))` на `if (false)`; замена тела `isNonEmptyString` на `return true;`).

---

## Отчёт тестировщика (agy-test)

- **Ветка:** `pair/membership-events`
- **Что сделано в [`packages/core/tests/membership-events.test.ts`](file:///home/agy-test/business-platform/packages/core/tests/membership-events.test.ts):**
  1. Добавлен блок `buildMembershipEvent - Step 3b: payload field values validation`:
     - Для каждого из 6 видов событий (`invited`, `accepted`, `left`, `removed`, `ownershipTransferred`, `roleChanged`) добавлены проверки с пустой строкой `''` в полях полезной нагрузки — отклоняются с `{ field: 'payload', reason: 'invalid_value' }`.
     - Систематическая проверка отклонения пустой строки для абсолютно всех полей полезной нагрузки всех 6 видов событий.
     - Для каждого из 6 видов событий добавлены проверки с нестроковыми значениями (число `123`, `null`, объект `{}`) в полях нагрузки — отклоняются с `{ field: 'payload', reason: 'invalid_value' }`.
     - Систематическая проверка отклонения нестроковых значений (`123`, `null`, `{}`, `[]`, `true`, `false`) для всех полей полезной нагрузки всех 6 видов событий.
     - Отдельная проверка строки из одних пробелов `'   '` (а также табов и переводов строк), подтверждающая, что источник считает пробельные строки пустыми и отклоняет их с `{ field: 'payload', reason: 'invalid_value' }`.
     - Систематическая проверка отклонения пробельных строк для каждого поля полезной нагрузки всех 6 видов событий.
  2. В `Acceptance Criteria Mutation Matrix (FND-CORE-45)` добавлены проверки:
     - `Mutation 7 caught: Empty string in payload fields is rejected with invalid_value`
     - `Mutation 8 caught: Non-string values in payload fields are rejected with invalid_value`
     - `Mutation 9 caught: Whitespace-only string in payload fields is rejected with invalid_value`
  3. Число проверок в `membership-events.test.ts` выросло с 214 до 248 (+34 проверки).
- **Проверка порч (мутационный аудит):**
  - Порча 1: в `validatePayload` условие `if (!isNonEmptyString(val))` заменено на `if (false)` — прогон КРАСНЫЙ, упали ровно **34 проверки** (`Tests 34 failed | 214 passed (248)`).
  - Порча 2: функция `isNonEmptyString` заменена на `return true;` — прогон КРАСНЫЙ, упали ровно **34 проверки** (`Tests 34 failed | 214 passed (248)`).
  - Исходный код восстановлен в исходное состояние (`git checkout -- packages/core/src/membership-events.ts`), `src/**` не изменялся.
- **Дисциплина ролей (PAIRED-TESTING.md):**
  - Код реализации в `packages/core/src/**` не изменялся.
  - Изменения производились исключительно в `packages/core/tests/membership-events.test.ts`.
- **Гейт на ветке:**
  - `npm run lint`: ✅ 0 ошибок (eslint чист по всему монорепозиторию).
  - `npm run typecheck`: ✅ 0 ошибок (tsc --build чист).
  - `npm test`: ✅ 206 файлов успешно (1 пропущен), 10108 тестов успешно (1 пропущен), 0 падений (включая 248/248 в `membership-events.test.ts`).
  - `npm run test:boundaries`: ✅ 4 из 4 проверок пройдены.
  - `npm run build`: ✅ 15 из 15 пакетов собрано успешно (FULL TURBO).
- **Итог:** Замечание приёмки FND-CORE-45 полностью удовлетворено, файл переносится в `agents/pair/done/`.


