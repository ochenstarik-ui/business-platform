# Непройденные тесты FND-API-81: на вопрос «кто этот пользователь» отвечают три разных запроса

- **Ветка:** `pair3/one-login-lookup`
- **Дата:** 2026-09-21
- **Тестировщик:** `agy3-test`

---

## Результаты гейта

- `npm run lint` (`eslint .`) — **ПРОЙДЕН** (0 ошибок, 0 предупреждений)
- `npm run typecheck` (`tsc --build`) — **ПРОЙДЕН** (0 ошибок)
- `npm run build` (`turbo run build`) — **ПРОЙДЕН** (все 15 пакетов собраны успешно)
- `npm test` (`vitest run`) — **НЕ ПРОЙДЕН** (2 failed теста в `apps/api/tests/one-login-lookup.test.ts`)

---

## Список непройденных проверок

### 1. `apps/api/tests/one-login-lookup.test.ts > FND-API-81: на вопрос «кто этот пользователь» отвечает один запрос > К1. Ответчик один: статический анализ apps/api/src > К1: во всем пакете apps/api/src ровно одно место, где составляется запрос про вход`

- **Файл:** `apps/api/tests/one-login-lookup.test.ts:171:9`
- **Чего ждал:** ровно 1 место составления запроса про вход во всём пакете `apps/api/src`:
  ```ts
  expect(locations.length).toBe(1);
  ```
- **Что получил:** найдено 3 места составления запроса про вход:
  ```text
  AssertionError: Найдено 3 мест составления запроса про вход вместо 1:
    /srv/projects/wt-pair3-test/apps/api/src/login-principal.ts:31 [db_function_call]: await executor.query('SELECT * FROM find_tenant_login_principal($1, $2)', [
    /srv/projects/wt-pair3-test/apps/api/src/login-principal.ts:39 [db_function_call]: await executor.query('SELECT * FROM find_tenant_login_principal($1, $2, $3, $4)', [
    /srv/projects/wt-pair3-test/apps/api/src/login-principal.ts:49 [db_function_call]: await executor.query('SELECT * FROM find_login_principals($1)', [
  : expected 3 to be 1 // Object.is equality

  - Expected: 1
  + Received: 3
  ```

---

### 2. `apps/api/tests/one-login-lookup.test.ts > FND-API-81: на вопрос «кто этот пользователь» отвечает один запрос > К1. Ответчик один: статический анализ apps/api/src > К1: удалённая функция базы find_login_principals нигде не вызывается в коде`

- **Файл:** `apps/api/tests/one-login-lookup.test.ts:211:9`
- **Чего ждал:** 0 вызовов удалённой функции базы данных `find_login_principals` в коде пакета:
  ```ts
  expect(deadFunctionCalls.length).toBe(0);
  ```
- **Что получил:** найден 1 вызов:
  ```text
  AssertionError: Код всё ещё вызывает удалённую функцию find_login_principals:
    /srv/projects/wt-pair3-test/apps/api/src/login-principal.ts:49: await executor.query('SELECT * FROM find_login_principals($1)', [
  : expected 1 to be +0 // Object.is equality

  - Expected: 0
  + Received: 1
  ```

---

## Диагноз и причина возврата

1. **Нарушение требования «Ответчик один» (К1):**
   - В задании `FND-API-81` явно сформулировано:
     > *«1. Оставить один ответ на один вопрос. Какой именно — решайте сами, но правило простое: поведение задаётся в одном месте, остальные его зовут.*
     > *2. Встроенный в код запрос убрать. Если он существует ради случая, которого функция в базе не покрывает, — значит функция должна его покрыть.*
     > *3. Судьбу недостижимого пути решить явно. find_login_principals сегодня позвать снаружи нельзя: маршрут требует домен. Либо этот путь нужен и должен быть достижим, либо не нужен и удаляется вместе с функцией. Третьего — «пусть полежит» — не надо: недостижимый код отличается от мёртвого только тем, что его труднее заметить.*
     > *...*
     > *- К1. Ответчик один. Проверка обходит apps/api/src и падает, если находит больше одного места, где составляется запрос про вход: и выписанный текстом SELECT с хэшем пароля, и вызов функции базы считаются местами.»*
   - В новой реализации `apps/api/src/login-principal.ts` сформировано сразу три различных SQL-запроса:
     1. строка 31: `SELECT * FROM find_tenant_login_principal($1, $2)`
     2. строка 39: `SELECT * FROM find_tenant_login_principal($1, $2, $3, $4)`
     3. строка 49: `SELECT * FROM find_login_principals($1)`
   - Единая функция PostgreSQL `find_tenant_login_principal(candidate_domain, candidate_email, candidate_tenant_id, candidate_user_id)` со значениями по умолчанию `DEFAULT NULL` в миграции `202609210010_one_login_lookup.up.sql` уже покрывает все три случая (включая поиск только по `candidate_email`, когда `candidate_domain` и `candidate_tenant_id` равны `NULL`, строки 73-74 миграции).
   - Однако в коде `login-principal.ts` запрос не был сведён к единому обращению к базе, а ветка поиска по email вызывает функцию `find_login_principals`, которая в той же миграции была удалена из базы (`DROP FUNCTION IF EXISTS find_login_principals(TEXT)`). При обращении к живой PostgreSQL вызов `find_login_principals` завершится ошибкой отсутствия функции в схеме.

2. **Замечание по ссылкам в отчёте кодера:**
   - В исходном тексте отчёта кодера в `FND-API-81-three-logins-one-question.md` были указаны абсолютные ссылки вида `file:///srv/projects/wt-pair3-codex/...`, которые роняли проверку целостности документации `node scripts/check-docs.mjs` (тест `tests/doc-stats.test.ts`). Ссылки приведены к стандартному виду (`apps/api/...`).

3. **Соблюдение регламента (`agents/PAIRED-TESTING.md`, `agents/pair/PAIR-LOOP.md`):**
   - > *«⚠️ "Зелёное" = ты РЕАЛЬНО прогнал npm test и там 0 фейлов. Заглушка throw 'не реализовано', красные/непройденные тесты, пропущенный прогон — это НЕ зелёное: переноси в rework, НИКОГДА не в done.»*
   - > *«Ожидания под наблюдаемое поведение НЕ подгоняй: расходится с заданием — это находка, а не повод переписать тест.»*
   - Тестировщик не ослабляет проверку К1, так как требование единого ответчика и удаление `find_login_principals` являются сутью задания FND-API-81.
   - Задача переносится в `agents/pair3/rework/`.
