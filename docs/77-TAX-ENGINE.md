# Налоговый Движок (Tax Engine)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор

Tax Engine — это вычислительное ядро платформы, отвечающее за признание доходов, расходов, расчет налоговых баз и формирование бухгалтерских/налоговых проводок. 

## 2. Признание доходов и расходов (Income/Expense Recognition)

Механизм признания зависит от применяемой учетной политики (кассовый метод или метод начисления).

### 2.1. Кассовый метод (Cash Basis)
Доходы и расходы признаются в момент фактического поступления или списания денежных средств (сущность `BankTransaction` + `PaymentAllocation`).

### 2.2. Метод начисления (Accrual Basis)
Доходы и расходы признаются в момент отгрузки товаров или оказания услуг (сущности `SalesInvoice`, `PurchaseInvoice`, `GoodsReceipt`), независимо от факта оплаты.

Tax Engine автоматически применяет нужный алгоритм на основе конфигурации тенанта (Tenant Config).

## 3. Налоговые Периоды (Tax Periods)

Учет ведется в рамках строгих финансовых периодов (Месяц, Квартал, Год).

### 3.1. Статусы периодов
- `OPEN`: Период открыт для создания и редактирования документов.
- `CLOSING`: Процесс закрытия периода (начисление амортизации, курсовых разниц).
- `CLOSED`: Период жестко закрыт. Никакие изменения в документах этого периода не допускаются (Immutable). Для исправления ошибок необходимо создавать корректировочные документы в текущем открытом периоде.

## 4. Снапшоты и Версионирование (Snapshots)

При закрытии периода или при формировании налоговой декларации, Tax Engine создает неизменяемый **Snapshot** (снимок) данных.

Снапшот гарантирует, что если налоговая инспекция запросит данные через 3 года, система сможет точно воспроизвести состояние расчетов на тот момент, даже если позже задним числом были внесены какие-то системные изменения или исправлены баги в самом движке.

Снапшоты хранятся в отдельных агрегированных таблицах или в формате JSONB-архивов в PostgreSQL.

## 5. Rule selection и priority

Для tax fact выбираются rules, у которых совпадают jurisdiction, regime, tax type, applicability predicate и effective interval. Порядок:

1. explicit legal exception;
2. tenant-approved override, если pack разрешает;
3. более специфичное правило (product/category/counterparty/operation);
4. большее `priority`;
5. более новая published pack version только для операций после её activation.

Если после сортировки остаются два несовместимых правила одинаковой специфичности/priority, calculation завершается `TAX_RULE_AMBIGUOUS`, auto-post запрещён.

## 6. Tax period lifecycle

`OPEN → PREPARING_CLOSE → REVIEW → CLOSED → REOPENED_BY_EXCEPTION`.

- close проверяет unmatched banking items, missing supporting documents, unresolved tax errors и draft adjustments;
- `CLOSED` запрещает изменение исходных tax entries/snapshot;
- reopen требует отдельного permission, reason и maker-checker, если это допускает jurisdiction pack;
- если rollback юридически недопустим, создаётся adjustment в следующем открытом периоде.

## 7. Manual override и adjustment

Override содержит original/computed value, replacement, legal reason code, comment, supporting document, actor/approver и scope. Он не меняет TaxRule глобально. Adjustment ссылается на original tax entry/snapshot и создаёт debit/credit compensation; hard delete запрещён.

## 8. Tax API

- `GET /api/v1/tax/jurisdictions|regimes|packs`;
- `POST /api/v1/tax/calculations/preview` — расчёт без posting;
- `POST /api/v1/tax/documents/{id}/post` — idempotent posting;
- `GET /api/v1/tax/periods`, `POST .../{id}/prepare-close|close|reopen`;
- `POST /api/v1/tax/entries/{id}/adjustments|overrides`;
- `GET /api/v1/tax/snapshots/{id}` — metadata и controlled export.

Errors: `TAX_PACK_NOT_ACTIVE`, `TAX_RULE_NOT_FOUND`, `TAX_RULE_AMBIGUOUS`, `TAX_PERIOD_CLOSED`, `TAX_SUPPORTING_DOCUMENT_REQUIRED`, `TAX_OVERRIDE_FORBIDDEN`, `TAX_SNAPSHOT_MISMATCH`.

Permissions: `tax.read`, `tax.calculate`, `tax.post`, `tax.override`, `tax.adjust`, `tax.period.close`, `tax.period.reopen`, `tax.pack.manage`, `tax.snapshot.export`.

## 9. Acceptance criteria

- **Given** две TaxRate versions, **When** operation tax date попадает в старый interval, **Then** применяется старая ставка независимо от текущей даты.
- **Given** закрытый период, **When** пользователь пытается изменить entry, **Then** операция отклоняется `TAX_PERIOD_CLOSED` и предлагается adjustment flow.
- **Given** snapshot и та же engine/pack version, **When** calculation воспроизводится, **Then** totals и entry hashes совпадают.
- **Given** manual override, **When** audit запрошен, **Then** видны computed/original/replacement, legal reason, evidence, actor и approver.
- **Given** country-specific rule, **When** Core package собирается без Tax Pack, **Then** в Core отсутствуют country codes/rates и rule не исполняется.
