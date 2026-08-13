# Архитектура Сверки Платежей (Payment Reconciliation)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор

Модуль Payment Reconciliation отвечает за связывание сырых банковских транзакций (`BankTransaction`) с бизнес-документами (инвойсы `Invoice`, платежи `Payment`, расходы `Expense`). 

Система поддерживает сложные сценарии сверки: "один-ко-многим", "многие-к-одному", частичные оплаты и автоматическое распознавание на основе правил.

## 2. Жизненный цикл сверки

Когда `BankTransaction` поступает в систему, она имеет статус `UNMATCHED`. Цель модуля сверки — перевести транзакцию в статус `MATCHED` путем создания `PaymentAllocation`.

### Статусы BankTransaction:
- `UNMATCHED`: Транзакция не привязана к документам.
- `PARTIALLY_MATCHED`: Транзакция привязана, но сумма привязок меньше суммы транзакции.
- `MATCHED`: Транзакция полностью распределена.

## 3. Алгоритмы автоматической сверки (Auto-Matching)

Система пытается автоматически найти подходящий документ для транзакции, используя эвристический алгоритм (Matching Engine).

### Правила сопоставления:
1. **Точное совпадение (Confidence 99%)**: Совпадение номера инвойса/договора в назначении платежа + совпадение ИНН/Свифт контрагента + точное совпадение суммы.
2. **Частичное совпадение**: Совпадение контрагента и инвойса, но сумма меньше или больше (предоплата/недоплата). Требует ручного подтверждения (Confidence 80%).

## 4. Сценарии аллокации (Allocation)

Сущность `PaymentAllocation` связывает `BankTransaction` с бизнес-документом (`Invoice`, `Expense`).

### 4.1. Один-к-одному (One-to-one)
Одна транзакция закрывает один инвойс. (Самый частый кейс).

### 4.2. Один-ко-многим (One-to-many)
Одна входящая банковская транзакция на 100 000 руб закрывает три разных инвойса (например, 20 000, 30 000 и 50 000). Создаются три `PaymentAllocation`.

### 4.3. Многие-к-одному (Many-to-one)
Один большой инвойс закрывается несколькими частичными банковскими транзакциями.

## 5. Аудит и Безопасность
Каждая аллокация является финансовым событием, записывается в аудит и влияет на статус оплаты документов. При отмене аллокации (Unmatch), связь удаляется (или помечается удаленной), и статусы пересчитываются.

Физическое удаление allocation запрещено. Отмена создаёт reversal с ссылкой на исходную запись и причиной.

## 6. Candidate scoring

Движок создаёт `ReconciliationCandidate` со score 0–100 и explainable factors:

| Factor | Пример веса |
|---|---:|
| точное совпадение номера документа/reference | 40 |
| совпадение суммы/остатка к оплате | 30 |
| контрагент/банковский счёт | 20 |
| дата в допустимом окне | 10 |

Weights настраиваются версионируемой policy. Auto-match разрешён только выше tenant threshold, при единственном явном победителе и отсутствии duplicate/chargeback flags. Score и использованная policy сохраняются для аудита.

## 7. PaymentAllocation

`PaymentAllocation` содержит transaction, target document/payment obligation, `amount_minor`, currency, allocation type, created actor/rule, status и reversal link. Инварианты:

- сумма активных allocations транзакции не превышает доступную сумму;
- сумма allocations по документу не превышает outstanding balance, кроме явно разрешённого overpayment flow;
- partial payment уменьшает outstanding balance, но не закрывает документ;
- one-to-many и many-to-one выполняются одной командой/транзакцией или полностью откатываются;
- cross-currency allocation требует зафиксированных rate/source/time и rounding entry.

## 8. Unmatched queue и review flow

`UNMATCHED → CANDIDATES_READY → IN_REVIEW → MATCHED | IGNORED | ESCALATED`.

Review UI показывает оригинальную банковскую операцию, candidates с объяснением score, outstanding balances, duplicate warnings и историю решений. Reviewer может split allocation, выбрать другой документ, создать prepayment или оставить unmatched с reason code. Maker-checker policy применяется выше лимита.

## 9. Reversal, refund и chargeback

- **Reversal:** отменяет ошибочную allocation компенсирующей записью;
- **Refund:** исходящий BankTransaction связывается с исходной оплатой и refund document;
- **Chargeback:** отдельное состояние dispute; исходный доход не удаляется, создаются reversal/fee entries;
- повторный bank event идемпотентен по provider identity и не повторяет компенсацию.

## 10. API, errors и permissions

- `GET /api/v1/reconciliation/unmatched`, `GET .../{transactionId}/candidates`;
- `POST .../{transactionId}/allocate`, `/confirm`, `/reverse`, `/ignore`;
- errors: `ALLOCATION_EXCEEDS_AVAILABLE`, `DOCUMENT_OVERPAID`, `CURRENCY_MISMATCH`, `CANDIDATE_STALE`, `TRANSACTION_ALREADY_REVERSED`, `FOUR_EYES_REQUIRED`;
- permissions: `reconciliation.read`, `reconciliation.review`, `reconciliation.confirm`, `reconciliation.reverse`, `reconciliation.override`.

## 11. Acceptance criteria

- **Given** один платёж и три invoices с суммой allocations равной платежу, **When** reviewer подтверждает split, **Then** все allocations создаются атомарно.
- **Given** два частичных платежа, **When** второй закрывает outstanding balance, **Then** invoice становится paid и сохраняет обе allocations.
- **Given** изменившийся outstanding balance, **When** подтверждается stale candidate, **Then** команда отклоняется `CANDIDATE_STALE`.
- **Given** reversal, **When** отчёт строится заново, **Then** исходная allocation видна, но её active contribution равна нулю.
