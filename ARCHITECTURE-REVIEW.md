# Business Platform — Architecture Review
## Version 2.0 addendum | Дата: 2026-08-13

> Исходная архитектурная оценка сохранена, но выводы о готовности уточнены для v2. Архитектурный фундамент пригоден для discovery и реализации Platform Core. Полномасштабная feature-разработка начинается только после прохождения Discovery Gate из `docs/99-PILOT-1-DELIVERY-PLAN.md`.

## 1. Цель документа
Architecture Review — это техническая оценка архитектуры перед началом разработки.

## 2. Сильные стороны
- Единое ядро платформы: сущности Product, Order и роль Customer едины во всех модулях
- Modular Monolith избегает преждевременной сложности microservices
- Event-driven automation развязывает модули
- Configuration Engine даёт гибкость без программирования
- Transactional Outbox гарантирует консистентность событий
- Stock Ledger обеспечивает целостность складского учёта
- JSONB custom fields — прагматичный и производительный подход
- API-first включает экосистему с первого дня
- PostgreSQL RLS — дополнительный уровень защиты
- Чёткие Bounded Contexts предотвращают связность
- Деньги как BIGINT в минимальных единицах — нет ошибок округления float
- Metadata-driven UI уменьшает дублирование frontend кода
- Schema Audit Log — полная история изменений схемы
- ULID — сортируемые и уникальные ID
- Platform Invariants — чётко защищают финансовую и складскую целостность

## 3. Слабые места и риски
- Очень широкий скоп — риск незавершённости MVP
- JSONB custom fields сложнее оптимизировать
- CMS + Page Builder — это продукт внутри продукта
- Automation Engine — распределённое исполнение сложно реализовать
- Analytics на больших данных может замедляться
- Offline POS требует решения conflict resolution
- WhatsApp Business API — длительная верификация
- Configuration Engine добавляет сложность
- Multi-currency абстракция — заметная сложность
- Недостаток компонентов API интеграций

## 4. Технический долг, который может возникнуть
- JSONB custom fields потребуют периодической переиндексации
- Модуль Delivery, Communications захочется выделить в сервис при росте нагрузки
- Партиционирование stock_ledger и events таблиц при больших объёмах
- Search потребует миграции на Meilisearch при недостаточности PostgreSQL FTS

## 5. Спорные решения
- Shared schema vs separate schemas (decided: shared, revisit at 10K tenants)
- JSONB for custom fields vs EAV (decided: JSONB)
- REST vs GraphQL (decided: REST)
- Modular Monolith vs Microservices (decided: monolith)
- PostgreSQL FTS vs Meilisearch (decided: PostgreSQL first)
- BullMQ vs Kafka (decided: BullMQ, Kafka if needed at scale)
- Single Configuration Engine vs per-module editors (decided: single engine, ADR-008)
- ULID vs UUID (decided: ULID for sortability)

## 6. Решения и вопросы владельца продукта v2

### Зафиксировано для Pilot 1

- Вертикаль: малый товарный бизнес/e-commerce.
- Эталонная поставка: SaaS web application.
- Scope: два flow из мастер-спецификации.
- White-label, GraphQL, native clients и marketplace отложены.

### Требует подтверждения discovery

- 3–5 конкретных design partners и их миграционные источники.
- Выбранный payment provider/sandbox.
- Pricing/packaging пилота.
- Состав команды и пересчитанный forecast.

## 7. Что должно быть сделано до начала разработки

### Обязательно:
- [ ] Product Owner утвердил master specification v2
- [ ] BF-01/BF-02 проверены с 3–5 design partners
- [ ] OpenAPI skeleton, state machines, Pilot ERD и RBAC matrix одобрены
- [ ] Команда сформирована, development environment и repository созданы
- [ ] CI/CD, tenant-isolation suite и benchmark scenario работают

### Желательно:
- [ ] Подготовлен импорт реальных обезличенных данных design partners
- [ ] Pricing/packaging hypothesis определена до начала пилота

## 8. Итоговая оценка v2

Архитектура Business Platform — **хорошая основа**, но не является сама по себе исполнимым ТЗ. Версия v2 готова к discovery и созданию Core skeleton. К feature-разработке Pilot 1 можно переходить после Discovery Gate.

Главный риск снижен: вместо 3–4 вертикалей одновременно выбран один товарный сценарий и два измеримых end-to-end flow.

---

## 9. Оценка после консолидации v3 (2026-08-13)

### Что изменилось

Комплект прошёл сквозную сверку и follow-up — разбор в `CONSISTENCY-REPORT-v3.md`. Закрыты 17 противоречий и implementation gaps. Введены два уровня нормативности, машиночитаемый реестр решений `architecture-decisions.yaml` и автоматические проверки, не дающие отменённым решениям вернуться в тексты. Follow-up отдельно исправил ошибочно сохранённый Indigo/dark-first design baseline и конкретизировал deferred Banking/OCR/Tax/Attendance/Hardware contracts.

### Вердикт: **Ready for Pilot 1 implementation — с двумя оговорками**

Готово:

- ни один базовый архитектурный вопрос не имеет двух ответов в разных документах;
- контракты первой поставки существуют и исполнимы: OpenAPI проходит линт без предупреждений, ERD, машины состояний, права, инварианты, события и коды ошибок описаны;
- инварианты целостности сформулированы вместе со способом проверки, а не как пожелания;
- объём первой поставки отделён от целевой архитектуры так, что отложенное больше не читается как необязательное;
- план работ декомпозирован до задач с зависимостями и критическим путём.

Две оговорки, и обе не архитектурные:

1. **Сценарии не подтверждены пользователями (BL-001).** BF-01 и BF-02 выведены из отраслевой логики, а не из наблюдения за работой конкретных компаний. Риск в том, что процесс окажется верным в целом и неудобным в деталях — а детали здесь и есть продукт. Снимается только разговором с 3–5 design partners.
2. **Нефункциональные цели не подтверждены прогоном (BL-004).** Числа в NFR остаются гипотезой до первого замера на эталонном окружении.

### Что это означает практически

Этап Foundation можно начинать сейчас: тенантность, изоляция, права, outbox и идемпотентность не зависят от результатов discovery и лежат на критическом пути. Инкременты A–C следует начинать после Discovery Gate — именно они воплощают сценарии, ещё не проверенные на живых пользователях.

Формулировка v2 «не является исполнимым ТЗ» более не соответствует состоянию комплекта: контракты, необходимые для реализации, написаны. Но исполнимое ТЗ и проверенный продуктовый замысел — разные вещи, и вторая часть остаётся открытой.
