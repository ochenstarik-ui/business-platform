# Версионирование Налоговых Правил (Tax Rule Versioning)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор

Налоговое законодательство постоянно меняется (изменяются ставки НДС, лимиты, алгоритмы расчета). 
Система обязана уметь рассчитывать налоги по правилам, действовавшим на момент совершения операции, даже если текущие правила уже изменились.

## 2. Механизм Effective Dates (`valid_from`, `valid_to`)

Все конфигурационные сущности Tax Engine, ставки, лимиты и правила используют паттерн проектирования "Slowly Changing Dimensions Type 2" (или Temporal Data).

Каждая запись налога или правила имеет поля:
- `valid_from` (Timestamp): Дата и время начала действия правила.
- `valid_to` (Timestamp / Null): Дата и время окончания действия правила. Значение `Null` означает, что правило действует бессрочно на текущий момент.

### 2.1. Пример изменения ставки НДС
Предположим, ставка НДС меняется с 18% на 20% с 1 января 2019 года.
В базе данных (PostgreSQL) это хранится как две записи:
1. `rate_id: 1, type: 'VAT', value: 18, valid_from: '2004-01-01', valid_to: '2018-12-31'`
2. `rate_id: 2, type: 'VAT', value: 20, valid_from: '2019-01-01', valid_to: null`

## 3. Применение правил в транзакциях

При создании документа (`Invoice`) или проводки, Tax Engine всегда смотрит на **дату операции** (Tax Date / Document Date), а не на текущую дату системы.

Движок делает запрос:
```sql
SELECT value FROM tax_rates 
WHERE type = 'VAT' 
  AND valid_from <= 'документ.дата' 
  AND (valid_to >= 'документ.дата' OR valid_to IS NULL);
```

## 4. Неизменяемость документов
Если ставка налога была изменена, ранее проведенные закрытые документы не пересчитываются. Ставка фиксируется (де-нормализуется) в самом документе (сохраняется в `invoice_lines.tax_rate_applied`). Это обеспечивает надежность аудита и устойчивость к багам в конфигурации.

## 5. Versioning constraints

- effective intervals для одного logical rate/rule не пересекаются, если нет explicit priority;
- опубликованная версия immutable; исправление создаёт новую version;
- transaction сохраняет rule/rate ids, versions и calculation hash, а не только итоговую ставку;
- backdated activation требует impact preview и approval;
- engine upgrade не меняет исторический результат без explicit recalculation case и adjustment.

## 6. Rollback limitations

Rollback означает остановку будущего применения версии, но не удаление уже созданных tax facts. Если версия была юридически неверна, система строит affected-set report и создаёт/предлагает adjustments согласно Tax Pack policy.
