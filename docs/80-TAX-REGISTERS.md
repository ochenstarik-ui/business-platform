# Налоговые Регистры и Контроль (Tax Registers)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор

Налоговые регистры (Tax Registers) — это специальные сводные таблицы данных, которые накапливают информацию из первичных документов. На их основе формируются налоговые декларации и рассчитывается итоговая сумма налогов к уплате.

## 2. Архитектура Регистров

Регистры построены по принципу двойной записи (или специализированных партиционированных OLAP-кубов в PostgreSQL). 
Каждое финансовое событие (например, оплата инвойса) генерирует записи в соответствующие регистры.

### 2.1. Виды регистров
В зависимости от Tax Pack (см. `78-TAX-PACKS`), набор регистров меняется. Примеры для РФ:
- Регистр "Книга учета доходов и расходов" (КУДиР) для УСН.
- Регистр "Книга продаж" и "Книга покупок" для учета НДС.

### 2.2. Заполнение регистров
Регистры заполняются автоматически подсистемой Tax Engine при переходе документов в статус `POSTED`. Ручное редактирование записей регистра запрещено — любые изменения вносятся только через создание корректировочных документов.

## 3. Панель Контроля (Control Dashboard)

Для бухгалтера или финансового директора предоставляется специализированный UI — Control Dashboard (Контрольная панель налогов).

### 3.1. Возможности Dashboard
- **Real-time оценка**: Отображение предварительной суммы налога к уплате в режиме реального времени на текущий день квартала.
- **Drill-down**: Возможность "провалиться" из итоговой цифры налога вплоть до конкретного документа (`Invoice` или `BankTransaction`), сформировавшего сумму.
- **Аналитика аномалий**: Система автоматически подсвечивает сомнительные операции (например, крупные расходы без подтверждающих документов `Receipt` или `Invoice`), которые могут вызвать вопросы при налоговой проверке.
- **Сверка (Reconciliation Status)**: Отображение статуса разнесенных банковских выписок. Период нельзя закрыть, если есть неразнесенные (`UNMATCHED`) транзакции.

## 4. Register entry contract

Entry содержит tenant, jurisdiction/regime, tax type, period, signed amount in minor units, currency, source fact/document, recognition event, rule/rate versions, supporting-document links, posting/adjustment chain и calculation hash. Entry immutable после posting.

## 5. Period close output

Close создаёт `TaxSnapshot`, control totals, unresolved-exception manifest, pack/engine versions и evidence index. Snapshot подписывается checksum и хранится по retention policy. Report drill-down всегда достигает исходного immutable Document/BankTransaction/Finance entry.

## 6. Acceptance criteria

- **Given** missing required supporting document, **When** close запускается, **Then** period остаётся в review и показывает blocking entry.
- **Given** adjustment, **When** register total рассчитывается, **Then** original и adjustment видны отдельно, итог учитывает оба.
- **Given** snapshot export через годы, **When** пользователь имеет permission, **Then** export включает pack/rule versions и проверяемые hashes.
