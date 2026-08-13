# Локализованные Налоговые Пакеты (Tax Packs)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор

Business Platform изначально проектируется как международная (Multi-country) SaaS-платформа. Налоговое законодательство кардинально отличается от страны к стране, поэтому ядро системы не должно содержать хардкод специфики конкретного государства.

Для решения этой задачи используется архитектура плагинов — **Tax Packs** (Локализованные Налоговые Пакеты).

## 2. Модульность и Изоляция (Modularity)

Каждый Tax Pack представляет собой отдельный npm-модуль (или логический сервис), реализующий интерфейсы Tax Engine. 

Примеры Tax Packs:
- `@business-platform/tax-pack-ru` (Россия: НДС 20%, УСН, ОСНО)
- `@business-platform/tax-pack-us` (США: Sales Tax, Nexus rules)
- `@business-platform/tax-pack-eu` (Евросоюз: VAT MOSS, Reverse Charge)

### 2.1. Что содержит Tax Pack:
- **Tax Rates**: Предустановленные ставки налогов (например, VAT 20%, 10%, 0%).
- **Tax Rules**: Правила начисления налогов (кто платит, в какой момент).
- **Chart of Accounts**: План счетов, специфичный для страны (опционально, для бухгалтерского модуля).
- **Report Templates**: Шаблоны налоговых деклараций и отчетов.

## 3. Интеграция с Ядром (Unified Core)

В ядре системы на сущностях (Customer, Product, Invoice) резервируются JSONB-поля (`tax_metadata`), в которые Tax Pack может записывать свои специфичные данные, не ломая общую структуру БД.

Например, для `Product` в российском Tax Pack в `tax_metadata` может храниться "Признак предмета расчета" (ФФД 1.2), а для США — "Tax Category Code" для расчета Sales Tax.

## 4. Развертывание
При создании нового тенанта (Tenant) пользователь выбирает страну юрисдикции. Платформа динамически подключает соответствующий Tax Pack и инициализирует конфигурацию компании.

## 5. Package lifecycle и trust

`DRAFT → VALIDATED → SIGNED → PUBLISHED → ACTIVE → DEPRECATED → RETIRED`.

Tax Pack содержит manifest с jurisdiction, compatible engine/API versions, dependencies, checksum/signature, effective dates и migration notes. Активация новой версии выполняет dry-run на tenant sample/snapshots и не пересчитывает закрытые документы автоматически.

Изменение TaxRegime/Pack требует explicit effective date. Несовместимая версия блокируется до migration. Retired pack остаётся доступен для воспроизведения исторических snapshots.

## 6. Validation

- schema/rule syntax и referential integrity;
- отсутствие overlapping rates/rules без явного priority;
- deterministic test fixtures из pack;
- forbidden Core dependencies;
- digital signature/trusted publisher;
- report template sandboxing и отсутствие executable arbitrary code без отдельного security model.
