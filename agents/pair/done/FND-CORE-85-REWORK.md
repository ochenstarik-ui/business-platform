# Непройденные тесты FND-CORE-85: проверка «объект-запись» в ядре (одно имя isRecord)

- **Ветка:** `pair/one-record-check`
- **Дата:** 2026-09-26
- **Тестировщик:** `agy-test`

---

## 1. Результаты гейта

- `npm run lint` (`eslint .`) — **ПРОЙДЕН** (0 ошибок, 0 предупреждений)
- `npm run typecheck` (`tsc --build`) — **ПРОЙДЕН** (0 ошибок)
- `npm run build` (`turbo run build`) — **ПРОЙДЕН** (15/15 пакетов собраны успешно)
- `npm test` (`vitest run`) — **НЕ ПРОЙДЕН** (4 failed теста в `apps/api/tests/invites.test.ts`)
  - Тесты задачи `packages/core/tests/one-record-check.test.ts` (10 тестов по К1–К3) — **ПОЛНОСТЬЮ ЗЕЛЁНЫЕ** (10 passed, 28ms).
  - Все тесты ядра `packages/core` — **ПОЛНОСТЬЮ ЗЕЛЁНЫЕ** (77 test files, 4128 passed, 0 failed).
  - Мутационные проверки задачи FND-CORE-85 — **ПОДТВЕРЖДЕНЫ**:
    - В `membership-removal.ts` замена `isRecord` проверкой без `!Array.isArray(...)` роняет поведенческие тесты:
      `Tests 2 failed | 8 passed (10)` (`planMembershipRemoval отвергает вход-массив`, `canRemoveMember отвергает null и массив`).
    - В `ownership-transfer.ts` замена `isRecord` проверкой без `!Array.isArray(...)` роняет поведенческие тесты:
      `Tests 3 failed | 7 passed (10)` (`resolveOwnershipTransferState отвергает вход-массив`, `applyOwnershipTransfer отвергает вход-массив`, `requestOwnershipTransfer отвергает null и вход-массив`).
    - Возврат `isObj` в любой файл роняет проверку на отсутствие определений:
      `Tests 2 failed | 8 passed (10)` (`во всём packages/core/src нет ни одного определения isObj`, `импорт isRecord из ./is-record.js`).

---

## 2. Список непройденных проверок (`npm test`)

Все 4 падения зафиксированы в `apps/api/tests/invites.test.ts`:

### Тест 1
- **Имя теста:** `apps/api/tests/invites.test.ts > InvitesService.issue: issuance, secrets, hashing, and authorization > Mutation guard 5: delegates pending invitations limit to core (INVITE_MAX_PENDING_PER_EMAIL)`
- **Чего ждал:** ошибку `ValidationError` с `{ field: 'email', reason: 'too_many_pending' }` при попытке создать приглашение сверх лимита pending:
  ```ts
  await expect(
    runWithRequestContext(authorizedContext, () =>
      service.issue({ email: 'capped@example.com', role: 'member' }),
    ),
  ).rejects.toThrowError(ValidationError);
  ```
- **Что получил:** `TypeError: Cannot read properties of undefined (reading 'id')`
  ```text
  AssertionError: expected error to be instance of ValidationError
  - Expected: [Function ValidationError]
  + Received: TypeError { "message": "Cannot read properties of undefined (reading 'id')" }
   ❯ apps/api/tests/invites.test.ts:493:5
  ```

### Тест 2
- **Имя теста:** `apps/api/tests/invites.test.ts > InvitesService.accept: verification, state transition, and core delegation > Mutation guard 5: delegates acceptance validation to core.acceptInvite`
- **Чего ждал:** успешное прохождение валидации приглашения в `core.acceptInvite` и принятие приглашения.
- **Что получил:** отказ `ValidationError: VALIDATION_ERROR` с причиной `expired`:
  ```text
  ValidationError: VALIDATION_ERROR
   ❯ acceptInvite packages/core/src/organization-invite.ts:208:16
      206| 
      207|   if (stateResult.value === 'expired') {
      208|     return err(new ValidationError({ field: 'invite', reason: 'expired' }));
         |                ^
      209|   }
   ❯ apps/api/src/invites.ts:642:28
  ```

### Тест 3
- **Имя теста:** `apps/api/tests/invites.test.ts > InvitesService.accept: verification, state transition, and core delegation > Mutation guard 6: updates state to accepted with accepted_at timestamp in database and return`
- **Чего ждал:** успешное принятие приглашения и обновление записи в базе данных со статусом `accepted`.
- **Что получил:** отказ `ValidationError: VALIDATION_ERROR` с причиной `expired`:
  ```text
  ValidationError: VALIDATION_ERROR
   ❯ acceptInvite packages/core/src/organization-invite.ts:208:16
      206| 
      207|   if (stateResult.value === 'expired') {
      208|     return err(new ValidationError({ field: 'invite', reason: 'expired' }));
         |                ^
      209|   }
   ❯ apps/api/src/invites.ts:642:28
  ```

### Тест 4
- **Имя теста:** `apps/api/tests/invites.test.ts > InvitesService.accept: verification, state transition, and core delegation > rejects acceptance when email does not match invitation with ValidationError`
- **Чего ждал:** `details` ошибки равен `{ field: 'email', reason: 'mismatch' }`:
  ```ts
  expect((err as ValidationError).details).toEqual({
    field: 'email',
    reason: 'mismatch',
  });
  ```
- **Что получил:** `details` равен `{ field: 'invite', reason: 'expired' }`:
  ```text
  AssertionError: expected { field: 'invite', reason: 'expired' } to deeply equal { field: 'email', reason: 'mismatch' }
  - Expected
  + Received
    {
  -   "field": "email",
  -   "reason": "mismatch",
  +   "field": "invite",
  +   "reason": "expired",
    }
   ❯ apps/api/tests/invites.test.ts:715:48
  ```

---

## 3. Диагноз и первопричина падений

1. **Истечение срока действия в тестовых данных (stale date / TTL):**
   - В тесте `apps/api/tests/invites.test.ts` (строка 105) хелпер `inviteDbRow` задаёт дату создания приглашения по умолчанию:
     ```ts
     created_at: options?.created_at ?? new Date('2026-09-17T00:00:00.000Z')
     ```
   - Константа времени жизни приглашения `INVITE_TTL_MS` равна 7 суткам (`7 * 24 * 60 * 60 * 1000` = 604 800 000 мс).
   - Текущая дата раннера — `2026-09-26` (прошло более 9 суток с момента фиктивной даты `2026-09-17`).
   - Функция ядра `resolveInviteState` (`packages/core/src/organization-invite.ts:161-163`) проверяет:
     ```ts
     const expiresAtMs = invite.issuedAt.getTime() + INVITE_TTL_MS;
     if (input.now.getTime() >= expiresAtMs) {
       return ok('expired');
     }
     ```
   - Соответственно, при проверке с живым `new Date()` (26 сентября 2026) все тестовые приглашения, созданные 17 сентября 2026, классифицируются как `expired`:
     - В **Тесте 1** `issueInvite` не считает приглашения активными (они `expired`), поэтому счётчик `pendingCount` равен 0 вместо 3, лимит `INVITE_MAX_PENDING_PER_EMAIL` не срабатывает, и код переходит к запросам к базе, где мок падает с `TypeError`.
     - В **Тестах 2 и 3** `acceptInvite` отклоняет приглашение как `expired` до попытки принятия.
     - В **Тесте 4** `acceptInvite` согласно приоритету проверяет истечение срока (строки 207–209) **до** сверки email (строки 212–215), поэтому возвращается `expired`, а не `mismatch`.

2. **Дисциплина ролей и регламент (`agents/PAIRED-TESTING.md`, `agents/pair/PAIR-LOOP.md`):**
   - Задача `FND-CORE-85` относится к полосе `pair` (`packages/core`).
   - Кодер полосы `pair` владеет только `packages/core/src/**`. Тестировщик полосы `pair` владеет только `packages/core/tests/**`.
   - Файлы `apps/api/**` не принадлежат полосе `pair` (относятся к полосе `pair3`). Тестировщик полосы `pair` не имеет права модифицировать тесты чужого пакета (`apps/api/tests/invites.test.ts`), а кодер полосы `pair` не имеет права трогать `apps/api/src/**` или тесты.
   - Согласно регламенту гейта:
     > *«⚠️ "Зелёное" = ты РЕАЛЬНО прогнал `npm test` и там 0 фейлов. Заглушка `throw 'не реализовано'`, красные/непройденные тесты, пропущенный прогон — это НЕ зелёное: переноси в rework, НИКОГДА не в done.»*
     > *«Ожидания под наблюдаемое поведение НЕ подгоняй: расходится с заданием — это находка, а не повод переписать тест.»*
   - Поэтому задача переносится в `agents/pair/rework/`.
