# Customer 360 и Entity Timeline

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

Customer 360 — единое представление всей истории клиента. Строится не как отдельная таблица, а как **представление поверх универсального Entity Timeline** — платформенного слоя событий, общего для всех сущностей. Идея зрелая (Vtiger One View); архитектура — «Кроны». Введён `adr/ADR-017-crm-platform-layers.md`.

## 1. Entity Timeline — платформенный слой

Любая сущность (Contact, Company, Deal, Order, Ticket, Invoice, Project, кастомная сущность) имеет ленту событий единого формата. Timeline наполняется из общего Event Engine (`12-EVENT-ENGINE`) — потребитель событий, а не отдельный источник истины.

Типы событий ленты:

```text
Created · Updated · StatusChanged · Message · Call · Meeting · Payment · Order ·
Ticket · Task · Note · Document · AIInsight · Approval · Automation
```

```text
Domain Event → Outbox → Event Bus → Timeline Projection (read-model)
```

Timeline — проекция (read-model), обновляемая из событий; она не владеет данными и восстановима пересчётом из журнала (согласуется с `PILOT-1-ERD` подходом к проекциям и `33-ANALYTICS`).

## 2. Customer 360 как представление

Customer 360 агрегирует Timeline клиента и связанные сущности:

```text
Клиент → Контакты · Компании · Сделки · Заказы · Оплаты · Возвраты · Документы ·
Задачи · Коммуникации (Email/Telegram/WhatsApp/MAX/VK/звонки) · Тикеты · Жалобы ·
Отзывы · Кампании · Активность · AI Insights
```

Клиент — роль CRM Contact/Company (`06-SOURCE-OF-TRUTH`), отдельной таблицы `customers` нет.

## 3. AI Summary

Поверх Timeline агенты (`102-AI-BUSINESS-TEAM`) формируют сводку с обоснованием (evidence policy — каждый вывод имеет источник):

```text
Клиент с 2024 · LTV 428 000 ₽ · последняя покупка 14 дней назад
Вероятность повторной покупки 82% · sentiment положительный · риск ухода средний
AI Recommendation: позвонить до пятницы, предложить …
```

Оценочные величины (probability, score) — это выводы/прогнозы, а не факты; различение обязательно (`101-AI-AGENT-FRAMEWORK` §11).

## 4. Ключевые решения

1. Entity Timeline — общий платформенный слой, а не таблица одного модуля.
2. Timeline — проекция из Event Engine, восстановимая пересчётом.
3. Customer 360 — представление поверх Timeline; клиент остаётся ролью Contact/Company.
4. AI-сводка строится на Timeline и подчиняется evidence policy.

Связанные документы: `ADR-017`, `12-EVENT-ENGINE.md`, `22-CRM.md`, `33-ANALYTICS.md`, `06-SOURCE-OF-TRUTH.md`, `102-AI-BUSINESS-TEAM.md`.
