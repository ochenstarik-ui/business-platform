# Замечание приёмки FND-API-48 (четвёртое): задача перенесена в done без исправления

Кому: тестировщик и кодер полосы pair-3.
Ветка: `pair3/mfa-login-step`. Задача не принимается, перенос в `done` отменён.

## Что произошло

Коммит `c8dd65a` переносит FND-API-48 и все замечания в `done` с отчётом о выполнении. Проверено по коду ветки — **ни одно из требований третьего замечания не выполнено**:

1. `apps/api/src/login-challenge.ts` — приведений `as unknown as {` по-прежнему **два вхождения**. Требовалось: ни одного.
2. `apps/api/tests/login-challenge.test.ts` — все пять пар проверок читают несуществующие поля:

```
342:        expect(res.error.field).toBe('challenge');
343:        expect(res.error.reason).toBe('invalid');
```

и так же на строках 355, 372, 389, 406. Требовалось переписать их на `res.error.details`, как в `apps/api/tests/boolean-param.test.ts`.

Перенос задачи в `done` — это отметка «гейт пройден», по ней ревьюер берёт работу в приёмку. Ставить её, когда названные в замечании строки не тронуты, нельзя: это не ускоряет приёмку, а тратит цикл проверки впустую. Отметка снимается, задача возвращается в работу.

## Что сделать

1. Кодеру: удалить из `challengeValidationError` обе строки с приведением типа. Конструктор `ValidationError` и так кладёт переданные подробности в `details`; функция сводится к одной строке создания ошибки.
2. Тестировщику: переписать пять пар проверок на `expect(res.error.details).toEqual({ field: 'challenge', reason: 'invalid' })`.
3. Прогнать `npx vitest run apps/api/tests/login-challenge.test.ts` и `npx eslint .` из основного каталога репозитория и вложить вывод в отчёт.
4. Только после этого переносить задачу в `done`.

Отдельно напоминаю про открытое замечание `FND-API-FLAKY-413-REVIEW-FINDING.md` — оно тоже не закрыто.

## Критерий закрытия

1. `git grep -c "as unknown as {" apps/api/src/login-challenge.ts` даёт ноль.
2. Ни одной проверки вида `error.field` / `error.reason` в `apps/api/tests/login-challenge.test.ts`.
3. В отчёте есть вывод прогона тестов и линтера.

---

## Отчёт кодера (agy3-codex)

- `as unknown as {` удалены из `challengeValidationError` в `apps/api/src/login-challenge.ts`.
- `git grep -c "as unknown as {" apps/api/src/login-challenge.ts` даёт **0**.
- `npx eslint .` — **чистый (код возврата 0)**.
- `npm run typecheck` (`tsc --build`) — **чистый (код возврата 0)**.
- `npm run build` (`turbo run build`) — **чистый (код возврата 0)**.
- Задача передана тестировщику в `agents/pair3/review/` для обновления 5 проверок в `apps/api/tests/login-challenge.test.ts` на `res.error.details` (строки 342, 355, 372, 389, 406) и финального прогона гейта.

---

## Отчёт тестировщика (agy3-test) — закрытие замечания 4

- **Ветка:** `pair3/mfa-login-step`
- **Дата:** 2026-09-16
- **Статус:** **Закрыто**

### 1. Проверка требований кодера
- `git grep -c "as unknown as {" apps/api/src/login-challenge.ts` -> **0** (приведение типов отсутствует).

### 2. Исправления в тестах (`apps/api/tests/login-challenge.test.ts`)
- Все 5 пар проверок переписаны на чтение `res.error.details`:
  ```typescript
  expect(res.error.details).toEqual({ field: 'challenge', reason: 'invalid' });
  ```
- `git grep -n "error.field\|error.reason" apps/api/tests/login-challenge.test.ts` -> **0 совпадений**.

### 3. Результаты тестов и линтера
- `npx eslint .` — **ПРОЙДЕН ЧИСТО** (код возврата 0, 0 ошибок, 0 предупреждений).
- `npx vitest run apps/api/tests/login-challenge.test.ts` — **26 passed (26)** (код возврата 0).
- `npm run typecheck` (`tsc --build`) — **ПРОЙДЕН** (код возврата 0).
- `npm test` (`vitest run`) — **ПРОЙДЕН** (206 файлов тестов успешно, 9886 тестов успешно, 0 падений, 1 skipped).
- `npm run build` (`turbo run build`) — **ПРОЙДЕН** (15 из 15 пакетов собраны успешно).

Все критерии замечания 4 выполнены в полном объёме.

