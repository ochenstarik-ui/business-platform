# Бэклог пары-1: sumMoney (дать после PILOT-1-FIX)

Сумма списка денег без потери точности. Новый файл
`packages/core/src/money-sum.ts` + тесты. Сигнатура:
`sumMoney(items: readonly MoneyTransport[]): Result<MoneyTransport, ValidationError>`.
bigint-сумма, одна валюта (иначе `currency_mismatch`), пустой → `empty_list`,
битый transport пробрасывать через `fromTransport`. Ревьюер перенесёт в
coder-inbox, когда PILOT-1-FIX будет принят.
