# Post-merge audit — grok — fc07970a

- **Аналитик:** grok
- **Диапазон:** `e404b87f0ce19d055a67c8ea9bf5df6efc83f1f8..fc07970a8abe4c845f6fa9811d67dc175599c12c`
- **Короткий SHA:** `fc07970a`
- **Merge tip:** fc07970a — принять OpenAPI MoneyTransport (#95) + упрочнить splitMoney (#94) + chore/cron (#96/#97)
- **Объём diff:** api/openapi.yaml MoneyTransport, packages/core money-split harden, agents chore, cron +x
- **Дата:** 2026-09-07 (UTC+7)
- **Инструменты:** ручной разбор diff; semgrep OSS (--config=auto) по money-split.ts / openapi.yaml — без находок; npm test не перезапускался (если blocked — статический разбор тестов)

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Средняя — MoneyTransport несёт `currency_code`, но схемы всё ещё требуют sibling `currency_code`

**Суть:** в OpenAPI объект `MoneyTransport` уже включает `currency_code` (required вместе с `amount_minor`). При этом Deal / DealWriteRequest / Product (через ProductVariant) / ProductWriteRequest / Order / OrderItem / Payment / PaymentWriteRequest / CashFlowReport по-прежнему объявляют отдельное обязательное поле `currency_code` рядом с полями суммы типа `MoneyTransport`. Клиент или генератор могут передать разные коды валюты во вложенном объекте и в sibling-поле → риск рассинхрона на границе API vs runtime (`fromTransport` читает только transport).
**Место:** `api/openapi.yaml` `MoneyTransport` ~1074–1088; paired schemas: Deal ~1282–1283, DealWriteRequest ~1295–1296, ProductVariant ~1345–1346, ProductWriteRequest (price/currency_code), Order ~1384–1385, OrderItem ~1405–1407, Payment ~1561–1562, PaymentWriteRequest ~1572–1573, CashFlowReport ~1584–1587.
**Сценарий отказа:** amount MoneyTransport currency_code USD + sibling currency_code RUB проходит схемную валидацию OpenAPI; ядро/сервис выбирает один источник — возможны неверная валюта в отчётах, платежах или сравнении денег без явного currency_mismatch.
**Уверенность:** подтверждено (оба поля required в спеке; MoneyTransport уже несёт валюту)
**Severity:** средняя

### 2. Низкая — `MoneyTransport.currency_code` слабее `CurrencyCode` / core `fromTransport`

**Суть:** схема `CurrencyCode` задаёт pattern ^[A-Z]{3}$, а внутри `MoneyTransport` поле `currency_code` ограничено только minLength/maxLength 3 (без pattern). Ядро в `packages/core/src/money.ts` (CURRENCY_RE, parseCurrencyCode / fromTransport) отклоняет нижний регистр и не-латиницу. OpenAPI-валидатор на границе может принять rub / Ru1, а core — вернуть invalid_iso4217; расхождение контракта vs runtime.
**Место:** `api/openapi.yaml` `CurrencyCode` ~1068–1072 vs `MoneyTransport.currency_code` ~1083–1087; `packages/core/src/money.ts` CURRENCY_RE / parseCurrencyCode / fromTransport
**Сценарий отказа:** клиент по спеке считает usd допустимым в MoneyTransport; runtime падает ValidationError или при обходе core пропускает неканонический код до БД/отчётов.
**Уверенность:** подтверждено (спека vs core pattern)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### splitMoney harden (закрывает prior low)

- `parts`: `Number.isSafeInteger(parts) && parts > 0 && parts <= 1_000_000` — закрывает prior low про отсутствие верхней границы / OOM.
- Остаток сравнивается через `BigInt(i) < rem` (bigint path), не через небезопасный Number на сумме.
- Тесты: граница `parts` (в т.ч. > 1_000_000 / не-safe integer), `invalid_money_transport` для null / non-object / array — закрывает prior low про непокрытую защитную ветку.

### Деньги / bigint

- Путь денег через bigint сохранён; parseFloat / toFixed / IEEE-754 арифметика по суммам в diff нет.
- Выход `amount_minor` — строка из bigint; валюта из распарсенного transport.

### Изоляция / SQL / RLS / секреты / XSS

- В code diff нет SQL, RLS, секретов, XSS/ReDoS-поверхностей; cron — только +x на обёртки; остальное — agents chore (inbox/done переносы).

### Регрессии и вакуум

- В изменённых тестах `money-split.test.ts` нет skip / it.fails / todo / xit (статический разбор).
- `npm test` в этом прогоне не перезапускался при block; выводы по тестам — по diff и статике.

### semgrep

- semgrep auto по `packages/core/src/money-split.ts` и `api/openapi.yaml` — чисто.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-fc07970a` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-fc07970a.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) убрать или сделать optional sibling currency_code там, где сумма уже MoneyTransport, либо явно задокументировать источник истины и добавить invariant-проверку; (2) в MoneyTransport.currency_code поставить ref CurrencyCode или pattern ^[A-Z]{3}$ |
| Prior low | закрыты hardenом splitMoney + тестами |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 1            | 0          |
| низкая     | 1            | 0          |

Код приложения не менялся. PR не открывался.

