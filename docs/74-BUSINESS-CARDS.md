# Бизнес-карты и Расходы (Business Cards)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор

Модуль Business Cards отвечает за управление корпоративными картами сотрудников, учет карточных транзакций (`CardTransaction`) и сбор подтверждающих чеков (`Receipt`).

## 2. Архитектура транзакций по картам

Корпоративная карта (`BusinessCard`) привязана к расчетному счету (`BankAccount`) или имеет собственный карточный счет. 

Сотрудник, совершая покупку, генерирует транзакцию, которая поступает в систему через банковскую интеграцию (см. `72-BANKING-INTEGRATION`). Эта транзакция классифицируется как `CardTransaction`.

## 3. Сбор и обработка чеков (Receipts)

Для налогового учета и внутреннего контроля каждая корпоративная транзакция должна быть подтверждена чеком или закрывающим документом.

### 3.1. Мобильное сканирование (Mobile OCR)
Сотрудники используют мобильное приложение Business Platform для фотографирования чеков. 
Мобильное приложение (или бекенд сервис) использует технологию OCR (Optical Character Recognition) для извлечения данных из чека:
- Дата и время покупки
- Сумма и валюта
- ИНН/Название продавца
- Список позиций (Items)

### 3.2. Создание сущности Receipt
На основе распознанных данных создается сущность `Receipt`. Если чек содержит QR-код (как в системе ФНС России), система может проверить его валидность через внешний API.

## 4. Сверка чеков и транзакций (Matching)

Как и в случае с платежами, система должна связать `Receipt` и `CardTransaction`.

### 4.1. Автоматическая сверка
Система автоматически сопоставляет транзакцию по карте с загруженным чеком по:
- Дате (с учетом допустимой дельты, так как транзакция может пройти по счету на несколько дней позже авторизации)
- Сумме
- Сотруднику (владельцу карты)

### 4.2. Создание отчета о расходах (Expense)
После связывания чека и транзакции создается (или обновляется) авансовый отчет / отчет о расходах (`Expense`), который далее маршрутизируется по цепочке согласования.

## 5. Аудит
Все загруженные чеки сохраняются в объектном хранилище (S3). Несоответствия сумм или подозрительные транзакции подсвечиваются комплаенс-контролерам.

## 6. Card transaction matching

Card transaction использует тот же immutable `BankTransaction`, дополненный masked card identity и authorization/settlement references. Matching учитывает employee-card assignment на дату операции, amount/currency, merchant, authorization date, settlement delta и receipt total. Полный PAN/CVV не хранится.

`ReceiptMatch`: `SUGGESTED → IN_REVIEW → CONFIRMED | REJECTED | REVERSED`. Один receipt не может подтверждать две активные card transactions; один expense может включать несколько подтверждённых transactions/receipts.

## 7. Expense lifecycle

`DRAFT → SUBMITTED → APPROVED | REJECTED → POSTED → REVERSED`.

Expense принадлежит Finance; Business Cards создаёт/обогащает draft. Posting требует cost category, employee, supporting document или documented exception и maker-checker approval выше лимита. Refund/chargeback связываются с original expense и создают компенсирующие записи.

## 8. API, permissions и acceptance

- `GET /api/v1/cards/transactions`, `POST .../{id}/attach-receipt`, `POST /api/v1/expenses/{id}/submit|approve|reverse`;
- permissions: `cards.read`, `cards.match`, `expense.submit`, `expense.approve`, `expense.post`, `expense.reverse`;
- **Given** receipt и card transaction с допустимыми date/amount/employee factors, **When** score выше threshold, **Then** создаётся suggestion, но posting не происходит без policy approval;
- **Given** refund, **When** он импортирован, **Then** исходный expense не удаляется и создаётся linked compensation;
- **Given** сотрудник не владел картой на дату операции, **When** matcher оценивает кандидата, **Then** automatic confirmation запрещено.
