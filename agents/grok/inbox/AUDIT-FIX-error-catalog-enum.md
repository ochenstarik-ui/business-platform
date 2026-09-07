# AUDIT-FIX — каталог ошибок в OpenAPI (enum кодов)

Операционная задача (не из плана — на доску не добавляй). По находке аудита
(P2-2): `Error.code` в `api/openapi.yaml` — свободная строка, а каталог
`docs/pilot1/PILOT-1-ERROR-CATALOG.md` задаёт конкретные коды. Клиент не может
классифицировать ошибку. Привести контракт к каталогу.

## Сначала — фикс по находкам grok-аудитора (openapi деньги)

Твой предыдущий openapi-фикс (MoneyTransport) аудитор нашёл с двумя дефектами —
закрой их этой же правкой:

1. **Дубль `currency_code` (Medium).** `MoneyTransport` уже несёт `currency_code`.
   А у Deal / DealWriteRequest / ProductVariant / ProductWriteRequest / Order /
   OrderItem / Payment / PaymentWriteRequest / CashFlowReport рядом с полем-суммой
   остался **отдельный** обязательный `currency_code`. Это рассинхрон: клиент
   может прислать разные валюты во вложенном объекте и в sibling-поле. **Убери
   лишний sibling `currency_code`** там, где валюта уже внутри MoneyTransport
   (валюта живёт в объекте суммы). Если где-то sibling нужен по смыслу (не при
   денежном поле) — оставь и объясни в отчёте.
2. **Слабый pattern (Low).** У `MoneyTransport.currency_code` только
   minLength/maxLength 3, без pattern. Добавь `pattern: '^[A-Z]{3}$'` (как в
   схеме `CurrencyCode` и в ядре `money.ts`), чтобы контракт не принимал `usd`.

## Затем — каталог ошибок (enum)

## Что сделать (только `api/openapi.yaml`)
1. Найти схему ответа об ошибке (`Error` / `ErrorResponse`) и её поле `code`.
2. Заменить свободную строку на `enum` со **всеми** кодами из
   `docs/pilot1/PILOT-1-ERROR-CATALOG.md` (возьми список кодов из каталога;
   не выдумывай свои, не пропусти существующие). Порядок как в каталоге.
3. Если каталог — единственный источник истины, добавь в описание поля ссылку
   на него. Больше ничего в контракте не менять.

## Проверка
- `npm run lint:api` (redocly) — зелёный.
- Сверься, что все коды каталога попали в enum и лишних нет.

## Сдать (по CRON-AUTONOMY)
- Ветка `grok/audit-fix-error-enum`, отчёт в `agents/grok/done`.
- **Важно (иначе CI Docs упадёт):** после добавления файла-отчёта прогони
  `npm run check:docs -- --write-stats` и закоммить обновлённый
  `VALIDATION-REPORT.md` вместе с отчётом.
- Код кроме `api/openapi.yaml` не менять. PR не открывать — заберёт ревьюер.
