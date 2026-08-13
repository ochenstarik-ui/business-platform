# Архитектура Интеграции с Банками (Banking Integration)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор

Модуль банковской интеграции (Banking Integration) отвечает за взаимодействие платформы Business Platform с внешними банковскими системами, обеспечивая получение выписок, синхронизацию балансов и отправку платежных поручений. 

Архитектура построена по принципу единого ядра (Unified Core) и поддерживает работу с различными банками через абстрактный Connector Framework.

## 2. Connector Framework

Платформа использует единый интерфейс (Connector Framework) для всех банковских коннекторов. Это позволяет добавлять новые банки без изменения логики ядра.

### 2.1. Режимы работы коннекторов
- **API (Direct Bank API)**: Прямая интеграция через REST/SOAP API банка (например, Open Banking, Tinkoff API, Точка API). Обеспечивает синхронизацию в реальном времени.
- **File Import (Host-to-Host)**: Обмен файлами (например, формат 1C `txt`, MT940, CSV, XML) через SFTP/AS2 или ручную загрузку. 

### 2.2. Архитектура коннектора
Каждый коннектор реализует следующий интерфейс:
- `fetch_transactions(account_id, from_date, to_date)`
- `fetch_balance(account_id)`
- `send_payment_order(payment)`
- `check_payment_status(payment_id)`

## 3. Синхронизация транзакций (Sync)

### 3.1. Забор выписок
Система регулярно (по крону для API или при загрузке файлов) забирает транзакции из банка и сохраняет их в `BankTransaction`.

### 3.2. Неизменяемый источник (Immutable Source)
Сущность `BankTransaction` является **неизменяемым источником правды** (Immutable Source). После того как транзакция загружена из банка, её сумма, дата, контрагент и назначение платежа не могут быть изменены пользователем. 

### 3.3. Дедупликация
Система использует механизм идемпотентности на основе уникальных идентификаторов транзакций от банка (`bank_transaction_id`) или вычисляемого хэша (в случае файловых форматов без ID) для предотвращения дублирования.

## 4. Поддерживаемые форматы

Система из коробки поддерживает парсинг следующих форматов выписок:
- `1C:Enterprise` (стандартный `.txt` файл)
- `MT940` / `CAMT.053` (Swift)
- CSV (с возможностью настройки маппинга колонок)

## 5. Аудит
Все действия по синхронизации (успехи, ошибки, ответы API) записываются в аудит-лог для дальнейшего разбора инцидентов.

## 6. Доменные сущности и жизненный цикл

### 6.1 BankConnection

`DRAFT → CONNECTING → ACTIVE → DEGRADED → SUSPENDED → REVOKED`.

- `DRAFT`: конфигурация создана, секретов/consent ещё нет;
- `CONNECTING`: выполняется OAuth/certificate handshake;
- `ACTIVE`: импорт разрешён;
- `DEGRADED`: временные ошибки, retry выполняется Job/Event Infrastructure;
- `SUSPENDED`: импорт остановлен пользователем или политикой безопасности;
- `REVOKED`: доступ отозван, refresh credentials уничтожены, исторические данные сохранены.

Переходы идемпотентны и аудируются. Credentials хранятся только в secrets vault; API никогда не возвращает их значение.

### 6.2 BankAccount

`DISCOVERED → ACTIVE → HIDDEN → CLOSED`. Внешний идентификатор, IBAN/номер, валюта и банк нормализуются; account принадлежит одной `BankConnection` и tenant. Закрытие не удаляет транзакции и allocations.

### 6.3 ImportRun

`QUEUED → FETCHING → PARSING → NORMALIZING → DEDUPLICATING → COMMITTED | PARTIAL | FAILED | CANCELLED`.

Checkpoint хранит provider cursor/date window и позволяет безопасно повторить импорт. Commit выполняется пакетно: malformed record попадает в error set, но не делает уже подтверждённые записи невидимыми. `PARTIAL` требует review.

## 7. Нормализованная BankTransaction

Banking является единственным владельцем `BankTransaction`. Обязательные поля: `id`, `tenant_id`, `bank_account_id`, provider identity, `booking_date`, optional `value_date`, signed `amount_minor`, `currency_code`, direction, counterparty name/account, purpose, bank codes, `raw_payload_hash`, `source_import_id`, `status`, timestamps.

Raw payload неизменяем и хранится с access control/retention; нормализованная запись исправляется новой revision с audit link, а не скрытой перезаписью.

### Duplicate key precedence

1. `(tenant, connection, provider_transaction_id)`;
2. provider stable reference;
3. deterministic fingerprint из account + booking/value date + signed amount + currency + normalized counterparty + purpose;
4. near-duplicate не удаляется автоматически, а отправляется в review.

## 8. API contract

- `POST /api/v1/banking/connections` — создать connection;
- `POST /api/v1/banking/connections/{id}/authorize` — начать авторизацию;
- `POST /api/v1/banking/connections/{id}/sync` — поставить idempotent import job;
- `GET /api/v1/banking/import-runs/{id}` — progress/errors;
- `GET /api/v1/banking/accounts` и `/transactions` — фильтруемые списки;
- `POST /api/v1/banking/transactions/{id}/review-duplicate` — подтвердить distinct/duplicate.

Команды требуют `Idempotency-Key`; list endpoints используют cursor pagination. Ошибки: `BANK_AUTH_REQUIRED`, `BANK_CONSENT_EXPIRED`, `BANK_RATE_LIMITED`, `BANK_SOURCE_UNAVAILABLE`, `IMPORT_FORMAT_INVALID`, `IMPORT_PARTIAL`, `TRANSACTION_DUPLICATE_SUSPECTED`.

## 9. Permissions и audit

- `banking.connection.manage`, `banking.sync.run`, `banking.transaction.read`, `banking.transaction.review`, `banking.raw.read`;
- least privilege: Finance Manager не получает raw credentials;
- audit фиксирует actor/job, connection/account, cursor/window, counts, error class и correlation id без секретов/полного raw payload.

## 10. Acceptance criteria

- **Given** повторный provider record, **When** тот же import запускается снова, **Then** новая BankTransaction не создаётся.
- **Given** истёкший consent, **When** sync выполняется, **Then** connection становится `DEGRADED`, возвращается `BANK_CONSENT_EXPIRED`, исторические записи доступны.
- **Given** файл с валидными и повреждёнными строками, **When** import завершается, **Then** run имеет `PARTIAL`, валидные строки committed, ошибки доступны для review.
- **Given** tenant A, **When** он запрашивает account/transaction tenant B, **Then** доступ запрещён application policy и RLS.
