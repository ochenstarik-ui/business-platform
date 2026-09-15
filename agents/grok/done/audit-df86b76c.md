# Post-merge audit — grok — df86b76c

- **Аналитик:** grok
- **Диапазон:** `827961a4c16a94db4a48870040f934221b5064de..df86b76c5f071bab312f0fe25e730ba021bb05cd`
- **Короткий SHA:** `df86b76c`
- **Merge tip:** df86b76 — Merge PR #419 `feat(core): почта как логин — одна нормализация для заведения и входа (FND-CORE-23)` from `pair/login-email` into `main`
- **Объём diff (apps/ + packages/):** `packages/core/src/login-email.ts` (новый), `packages/core/src/index.ts` (реэкспорт), `packages/core/tests/login-email.test.ts` (новый). Docs: перенос FND-CORE-23 в `agents/pair/done/`, постановка FND-API-41 в inbox.
- **Дата:** 2026-09-15 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO`; чтение `packages/core/src/login-email.ts`, экспорта в `index.ts`, полного `login-email.test.ts`; сверка с `normalizeEmail` в `packages/core/src/identity.ts` и текстом задачи `agents/pair/done/FND-CORE-23-login-email.md`; статический прогон правил на Node (null byte / ZWSP / İ); `npm test`/`vitest` в worktree не стартовал (нет локального vitest/node_modules) — выводы по diff и статике

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались. Prior grok audits — только как образец формата.

## Находки

### 1. Низкая — управляющие и zero-width символы проходят как валидный логин-email

**Суть:** правило 5 ловит только `\s` (пробельные). Символы вроде `U+0000` (NUL), `U+0001` и `U+200B` (zero-width space) не считаются whitespace в JS-регексе без Unicode-свойств, поэтому строки вида `user\0@example.com` и `user\u200b@example.com` получают `ok` с сохранением этих кодовых точек в идентификаторе учётки. Спека FND-CORE-23 этого не требует явно, но функция объявлена как единственный канон для записи в `users.email` и поиска при входе — мусор в ключе идентичности даёт риск рассинхрона драйверов/логов (NUL) и визуально неразличимых дублей (ZWSP), когда хелпер подключат в FND-API-41 и password-auth.
**Место:** `packages/core/src/login-email.ts` ~13 (`WHITESPACE_REGEX = /\s/`), ~52–55 (проверка whitespace), ~64 (`ok(trimmed.toLowerCase())`). Тесты `packages/core/tests/login-email.test.ts` покрывают пробелы/табы/CRLF, но не control / ZWSP.
**Сценарий отказа:** злоумышленник или битый клиент регистрирует `admin\u200b@corp.example` (или с NUL); визуально «тот же» адрес при чистом вводе не находит учётку; либо NUL обрезает/ломает сравнение в слое ниже UTF-8 строки.
**Уверенность:** подтверждено (код + Node-проба на тех же правилах; тестов на эти входы нет)
**Severity:** низкая (хелпер ещё не подключён к заведению/входу в этом диапазоне; ущерб проявится после FND-API-41 / auth wire)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, qty, `parseFloat` / `Number(...)` / `toFixed` на money-путях. Чистая строковая валидация.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- SQL, RLS, HTTP, UI в этом диапазоне не менялись. Секретов/credentials в diff нет. XSS-поверхностей нет (нет HTML/рендера).
- Хелпер принимает `unknown` и возвращает `Result` / `ValidationError` с фиксированным `field: 'email'` — отражения непроверенного ввода в ошибку нет (только reason-коды).
- Сравнение с CRM-`normalizeEmail` (`identity.ts`): для Gmail там вырезаются точки и `+tag`; новая функция их **сохраняет** — это заявленная цель FND-CORE-23 (идентификатор учётки ≠ ключ дублей CRM). `normalizeEmail` / `identity.ts` не трогаты — корректно по задаче.

### Локали / хост

- Нижний регистр через `String.prototype.toLowerCase()`, не `toLocaleLowerCase` — результат не зависит от локали процесса (в отличие от текущего входа на `toLocaleLowerCase('en-US')` в password-auth, который эта задача ещё не меняет).
- Тест на турецкую `İ` сравнивает с `'İ'.toLowerCase()` — закрепляет «без локали хоста», не подменяет реализацию. UI-строк / ключей ru|en в diff нет.

### Соответствие правилам 1–8 и вакуум тестов

- Порядок отказов в коде совпадает со спекой: `invalid_type` → trim → `required` → `too_long` → inner `\s` → ровно один `@` с непустыми частями → `toLowerCase`, без провайдерских правил.
- Тесты: точные `toEqual({ field: 'email', reason })`, границы 254/255, gmail dots/+tag, multiple `@`, empty local/domain, non-string через `it.each`, precedence `required`/`too_long` до `invalid_value`. Нет `skip` / `it.fails` / `todo` / `xit` / `.only`.
- Осознанная слабость формата (по спеке «Чего не делать»): принимаются `a@b`, `user..name@…`, IDN без punycode, без DNS — это не регрессия, а отсечённый scope.
- Локальный прогон тестов в worktree не выполнен (нет vitest/node_modules); опираться на гейт мержа / статический разбор.

### Критический рассинхрон bootstrap vs login — вне этого diff, но в handoff

- Заведение всё ещё зовёт CRM-`normalizeEmail`, вход — свой `trim().toLocaleLowerCase('en-US')`. FND-CORE-23 только публикует общий хелпер; вызовы переносит **FND-API-41** (уже в `agents/pair/coder-inbox/` в том же merge). Это не дефект влитого кода ядра — задача явно запрещала трогать `apps/**`. Для ревьюера: не разблокировать «закрытие» критической находки Fable, пока FND-API-41 (+ симметричный wire входа) не влиты и не проаудичены.

### Docs в диапазоне (вторично)

- `agents/pair/done/FND-CORE-23-login-email.md` — отчёты кодера/тестера, гейт.
- `agents/pair/coder-inbox/FND-API-41-bootstrap-columns.md` — follow-up: колонки bootstrap, `normalizeLoginEmail`, домен арендатора.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-df86b76c` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-df86b76c.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) FND-API-41 + wire входа на `normalizeLoginEmail` — закрытие критического рассинхрона. (2) Опционально ужесточить `normalizeLoginEmail`: отвергать кодовые точки `< 0x20` и zero-width/format (например `\p{C}` / явный список) до записи в `users.email`. |
| Prior | n/a по этому SHA; критическая находка Fable остаётся открытой до API/auth wire |

## Итог

FND-CORE-23 в ядре сделан по спеке: отдельный канон логин-почты без Gmail-stripping, `toLowerCase` без локали, строгие reason-коды и плотные тесты без вакуума на заявленных правилах. Блокирующих находок по diff нет. Единственная низкая — control/ZWSP в идентификаторе. Критический mismatch заведение↔вход этим мержем **не закрыт** и корректно отложен на FND-API-41.
