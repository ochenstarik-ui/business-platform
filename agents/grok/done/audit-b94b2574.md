# Post-merge audit — grok — b94b2574

- **Аналитик:** grok
- **Диапазон:** `fd3b92aefbc4a2fb0e69ece1099f8b8264d8d099..b94b25748fb4120b1fc72c502a41d0c151538937`
- **Короткий SHA:** `b94b2574`
- **Merge:** `b94b257` — Пилот пары: splitMoney (#89) / `pair/money-split`
- **Объём diff:** `packages/core/src/money-split.ts`, `packages/core/src/index.ts` (экспорт), `packages/core/tests/money-split.test.ts`, перенос `agents/pair/done/PILOT-1-money-split.md`
- **Дата:** 2026-09-06 (UTC+7)
- **Инструменты:** ручной разбор diff; semgrep OSS (`--config=auto`) по новым файлам — без находок

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Низкая — нет тестов на защитную ветку `invalid_money_transport`

**Суть:** реализация отклоняет `total === null`, не-объект и массив с `reason: 'invalid_money_transport'`, но в `money-split.test.ts` эта ветка не покрыта (есть только битая валюта / `amount_minor`).
**Место:** `packages/core/src/money-split.ts:21-23`; `packages/core/tests/money-split.test.ts:337-377`
**Сценарий отказа:** регрессия, удаляющая pre-check, может пройти зелёный suite, пока `fromTransport` всё ещё валит битый объект; при смене контракта `fromTransport` (например, более мягкий вход) null/array начнут падать иначе или уходить в runtime TypeError без стабильного `ValidationError`.
**Уверенность:** подтверждено (код есть, тестов нет)
**Severity:** низкая

### 2. Низкая — `parts` без верхней границы → потенциальный OOM при недоверенном вводе

**Суть:** после проверки `Number.isInteger(parts) && parts > 0` сразу делается `new Array(parts)` и цикл `0..parts-1`. Верхней границы нет (в отличие от parse-лимитов ядра). Тот же паттерн уже есть у `allocateMoney`, но новый публичный API на `MoneyTransport` расширяет поверхность.
**Место:** `packages/core/src/money-split.ts:17-19`, `packages/core/src/money-split.ts:41-42`
**Сценарий отказа:** если `splitMoney` когда-либо вызовут с `parts` из внешнего JSON без лимита приложения (`parts ≈ 1e8+`), процесс исчерпает память/CPU при формально «валидном» входе.
**Уверенность:** подозрение (для чистого ядра по PILOT-1 лимит не требовался; риск только при доверии к `parts` на границе API)
**Severity:** низкая

## Проверенные области — чисто

### Деньги / bigint

- Денежный путь через `fromTransport` → `amountMinor: bigint`; деление и остаток на `bigint` (`baseAmount`, `rem`, `shareAbs`).
- В выходе `amount_minor` — строка из `bigint.toString()`; `currency_code` копируется из распарсенного значения.
- `Number` используется только для счётчика частей и `Number(rem)` где `0 ≤ rem < parts` (parts уже `number`) — не на величине суммы.
- `parseFloat` / `toFixed` / арифметика IEEE-754 по деньгам в diff нет.
- Инвариант суммы и «крупный остаток вперёд» для равных долей согласованы со спецификацией PILOT-1 и с семантикой равных весов `allocateMoney`/`allocateByWeights`.
- Отрицательные суммы: знак применяется симметрично к каждой доле; сумма частей сохраняется.

### Изоляция арендаторов / RLS / SQL / секреты

- Чистая функция ядра без БД, SQL, HTTP, env. Секретов и credential-строк в diff нет.

### Локали / UI-строки

- Нет пользовательских строк и ключей локалей; сообщения ошибок — машинные `reason` в `ValidationError.details`.

### Регрессии и вакуумные тесты

- В `money-split.test.ts` нет `skip` / `it.fails` / `todo` / `xit`.
- Покрыты: классический 10000/3, остаток >1, равномерное деление, spread ≤1, валюты, отрицательные, `parts=1`, ноль, `parts > |amount|`, суммы > `MAX_SAFE_INTEGER`, property 200 случайных кейсов, `invalid_parts` (≤0 и нецелые), битый transport по валюте/`amount_minor`.
- Экспорт `splitMoney` из `packages/core/src/index.ts` корректен.

### Прочее

- semgrep OSS по новым файлам — пусто.
- Дублирование с существующим `allocateMoney` (Money vs MoneyTransport) — осознанный объём пилота, не дефект мержа.

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 1            | 1          |

Код приложения не менялся. PR не открывался.
