# Подсистема Analytics & BI

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

Подсистема Analytics & BI представляет собой мощный аналитический движок платформы.
Основная философия (Analytics philosophy): **единый аналитический движок (unified analytics engine)**. Платформа не использует разрозненные жестко закодированные отчеты для каждого модуля; вместо этого все данные агрегируются и визуализируются через централизованную систему конструктора дашбордов.

> Агентный слой поверх аналитики (Бизнес-аналитик, evidence, SWOT, Business Health Score, постоянный мониторинг) описан в `102-AI-BUSINESS-TEAM.md` и опирается на метрики и datasets этого документа.

## 1. Модель данных (Data Model)
- **Metric (Метрика)**: Именованное измеримое значение (например, `revenue`, `orders_count`, `conversion_rate`, `avg_order_value`).
- **Dimension (Измерение)**: Ось для группировки и фильтрации (например, `date`, `product`, `category`, `manager`, `channel`, `region`).
- **Dataset (Набор данных)**: Определение запроса, включающее список метрик, измерений, фильтров и временного диапазона.
- **Report (Отчет)**: Сохраненный Dataset с конфигурацией визуализации (таблица).
- **Dashboard (Дашборд)**: Коллекция виджетов (графиков, таблиц), объединенных на одной панели.
- **Widget (Виджет)**: Визуальное представление одного Dataset (line chart, bar chart, pie, KPI number, table, funnel).

## 2. Источники данных (Data Sources)
- **Real-time**: Запросы непосредственно к живой базе PostgreSQL, оптимизированные сложными индексами для быстрых выборок (подходит для оперативной отчетности).
- **Analytics tables**: Предварительно агрегированные таблицы (например, ежедневные снапшоты) для тяжелых вычислений и исторических отчетов. Подход модульного монолита позволяет использовать мат. представления (Materialized Views) на уровне БД.
- **Event stream**: Отдельно трекаемые аналитические события (клики, просмотры) для построения воронок (funnel analysis).

## 3. Каталог ключевых метрик (Key Metrics Catalog)
Единый глоссарий метрик, доступный во всех модулях:
- **Revenue**: Выручка (общая, по периоду, товару, категории, каналу).
- **Orders**: Количество заказов, средний чек, в разрезе статусов и источников.
- **Gross Profit**: Валовая прибыль (Revenue - COGS).
- **Average Order Value (AOV)**: Средний чек заказа.
- **Conversion Rate**: Конверсия из посетителей в заказы.
- **LTV (Lifetime Value)**: Пожизненная ценность клиента (общая выручка на клиента).
- **CAC (Customer Acquisition Cost)**: Стоимость привлечения (маркетинговый бюджет / новые клиенты).
- **Stock Turnover**: Оборачиваемость запасов (COGS / средняя стоимость запасов).
- **ABC/XYZ анализ**: Ранжирование товаров по объему продаж и стабильности спроса.
- **Employee performance**: KPI сотрудников (закрытые сделки, сгенерированная выручка, закрытые задачи).
- **CRM funnel**: Конверсия воронки продаж (Leads → Qualified → Deals → Won).
- **Cohort analysis**: Анализ удержания клиентов по когортам (Retention).
- **Cash Flow**: План-факт анализ движения денежных средств.

## 4. Встроенные отчеты (Built-in Reports)
Платформа поставляется с преднастроенными отчетами:
- **Sales report**: Продажи по периодам, менеджерам, товарам, каналам.
- **Revenue report**: Динамика выручки.
- **Customer report**: Новые, вернувшиеся, оттекшие клиенты.
- **Product performance report**: Аналитика популярности и маржинальности товаров.
- **Inventory report**: Остатки на складах, оборачиваемость, неликвид (slow-movers).
- **Finance report**: P&L (Прибыли и убытки), Cash Flow, Expenses.
- **CRM report**: Pipeline воронок, конверсия, эффективность менеджеров.
- **Marketing report**: Результативность кампаний, атрибуция трафика.
- **Task/Project report**: Процент выполнения задач, просрочки, time tracking.

## 5. Система дашбордов (Dashboard System)
- Интерактивное позиционирование (Drag-drop widget placement).
- Произвольное изменение размеров (Resize widgets).
- Множественные дашборды для одного пользователя, общие командные дашборды (Shared team dashboards).
- Установка дашборда в качестве главной страницы (Pinned dashboard as home page).
- **Типы виджетов**: KPI card, line chart, bar chart, pie chart, table, funnel, gauge, heatmap.
- Глобальная панель фильтров (Date range picker, filter panel) на уровне всего дашборда, влияющая на все виджеты.

## 6. Расписание отчетов (Scheduled Reports)
- Настройка регулярной отправки (daily, weekly, monthly) по email.
- Экспорт отчетов/дашбордов в формате PDF.
- Выгрузка сырых данных в CSV/XLSX.

## 7. Контроль доступа (Access Control)
- **Dashboard sharing**: Доступ (public to org, для конкретных ролей/пользователей, private).
- **Row-level security**: Доступ к данным в отчете ограничен правами модуля (например, менеджер по продажам видит в отчете конверсии только свои сделки).

## Архитектура аналитической системы

```mermaid
flowchart TD
    subgraph Data Sources
        PG[(PostgreSQL Live DB)]
        MV[(Materialized Views)]
        ES[(Event Stream)]
    end

    subgraph Analytics Engine
        QueryBuilder[Query Builder & Aggregation]
        Security[Row-Level Security Filter]
        MetricsDict[Metrics & Dimensions Dictionary]
    end

    subgraph Presentation Layer
        Dash[Dashboards]
        Widgets[Widgets]
        Reports[Saved Reports]
        Exports[PDF/CSV Exporter]
    end

    PG --> QueryBuilder
    MV --> QueryBuilder
    ES --> QueryBuilder

    QueryBuilder <--> MetricsDict
    QueryBuilder --> Security
    Security --> Widgets
    Security --> Reports
    
    Widgets --> Dash
    Dash --> Exports
```

## Поток данных к аналитическому движку

```mermaid
sequenceDiagram
    participant User
    participant Dashboard
    participant AnalyticsAPI
    participant DB
    
    User->>Dashboard: Открывает дашборд
    Dashboard->>AnalyticsAPI: Запрос данных для Виджета 1 (Dataset)
    AnalyticsAPI->>AnalyticsAPI: Проверка прав (RLS)
    AnalyticsAPI->>AnalyticsAPI: Валидация метрик/измерений
    AnalyticsAPI->>DB: Оптимизированный SQL запрос (GROUP BY)
    DB-->>AnalyticsAPI: Агрегированные данные
    AnalyticsAPI-->>Dashboard: JSON с данными для графика
    Dashboard-->>User: Отрисовка Line Chart
```
