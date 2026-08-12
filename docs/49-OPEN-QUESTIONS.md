# 49 — Open Questions

> **v2 status note (2026-08-13):** вопросы исходной версии сохранены для истории. Решения, влияющие на Pilot 1, зафиксированы ниже и имеют приоритет над прежним `Open` в сводной таблице.

## Решения v2 для Pilot 1

| ID | Решение v2 | Статус |
|---|---|---|
| OQ-001 | Multi-site CMS не входит в Pilot 1 | Deferred |
| OQ-002 | POS/фискализация не входят в Pilot 1; страна и fiscal adapter выбираются отдельным discovery | Deferred |
| OQ-007 | Appointment не входит в товарный Pilot 1 | Deferred |
| OQ-009 | Audit минимизирует PII; законный запрос выполняется псевдонимизацией/анонимизацией при сохранении факта операции | Decided |
| OQ-017 | Telegram не входит в Pilot 1 | Deferred |
| OQ-020 | Первая вертикаль: малый товарный бизнес/e-commerce | Decided |

Критических открытых решений для scope Pilot 1 нет. Блокеры discovery перечислены в `PROJECT-STATUS.md`.

Этот документ содержит все открытые архитектурные вопросы, требующие решения до или в процессе разработки. Для каждого вопроса предложен рекомендуемый вариант.

> **Правило:** не останавливать работу из-за некритичных вопросов. Приступать к разработке можно после решения вопросов с приоритетом **Critical** и **High**.

---

## OQ-001: Multi-site CMS в MVP?

**Priority:** High  
**Module:** CMS  
**Status:** Open

**Вопрос:** Поддерживать ли несколько сайтов (multi-site) на одного тенанта с самого начала?

**Контекст:** Рестораны с несколькими точками, сети салонов, e-commerce с несколькими брендами — все они потребуют multi-site.

**Рекомендация:** Архитектурно заложить multi-site (таблица `sites`, каждая страница привязана к сайту), но в MVP допустить только один сайт. Multi-site UI — в Phase 7.

**Последствия откладывания:** Если не заложить архитектуру сразу, добавление multi-site позднее потребует переноса всех таблиц CMS.

---

## OQ-002: Фискальная интеграция для POS

**Priority:** Critical  
**Module:** POS  
**Status:** Open

**Вопрос:** Какой фискальный стандарт реализовать в POS в первую очередь?

**Контекст:** В России действует 54-ФЗ с онлайн-кассами. Разные страны имеют разные требования. Жёсткая привязка к одному стандарту ограничит рынок.

**Рекомендация:** Спроектировать `FiscalAdapter` интерфейс (pluggable). Первая реализация — интеграция с популярными российскими онлайн-кассами через OFD. Зарубежные рынки — через Marketplace.

**Альтернативы:** 
- Реализовать только один стандарт (быстрее, но ограничен рынок)
- Отложить POS вместе с фискализацией на Phase 10

---

## OQ-003: Телефония — провайдер

**Priority:** Medium  
**Module:** Communications  
**Status:** Open

**Вопрос:** С какой IP-телефонии начать интеграцию?

**Рекомендация:** Реализовать абстрактный `TelephonyAdapter`, первая реализация — Mango Office или Zadarma (популярны в СНГ). Входящий звонок → создаёт Activity в CRM.

---

## OQ-004: White-label для реселлеров

**Priority:** Low  
**Module:** Platform Core / Licensing  
**Status:** Open

**Вопрос:** Планируется ли программа для реселлеров, которые перепродают Business Platform под своим брендом?

**Рекомендация:** Архитектурно поддержать (флаг `white_label` в лицензии, настройки брендинга на уровне тенанта). UI white-label — в Phase 13+.

**Последствия откладывания:** Без архитектурной подготовки white-label позднее потребует рефакторинга frontend.

---

## OQ-005: AI/ML функции — горизонт

**Priority:** Low  
**Module:** Analytics / CRM / Commerce  
**Status:** Open

**Вопрос:** Когда начинать AI-функции (прогнозирование, рекомендации, чат-бот)?

**Рекомендация:** Не включать в первые фазы. Но модель данных должна быть готова:
- Event log с полными данными (для обучения)
- pgvector поддержка в PostgreSQL (будущие векторные embeddings)
- Чистые сущности без "шума"

AI — Phase 14+ или отдельный AI-модуль.

---

## OQ-006: Трекинг времени в MVP

**Priority:** Medium  
**Module:** Tasks & Projects  
**Status:** Open

**Вопрос:** Включать ли time tracking в Tasks MVP?

**Рекомендация:** Нет. MVP Tasks: создание, статусы, назначение, привязка к сущностям. Time tracking — Phase 3 (CRM+Tasks вместе).

---

## OQ-007: Модуль Записи/Расписания

**Priority:** High  
**Module:** CRM / Tasks  
**Status:** Open

**Вопрос:** Нужен ли отдельный модуль расписания (записи к мастеру/врачу/консультанту)? Особенно критично для салонов красоты, стоматологий, образования.

**Контекст:** Модуль "Расписание" (Appointment) не входит в базовый список, но необходим многим целевым отраслям.

**Рекомендация:** Реализовать Appointment как надстройку над Tasks:
- `AppointmentType` (CRM Builder entity)
- Привязка к Employee (ресурсу) и временному слоту
- Интеграция с CRM pipeline
- UI: календарная сетка с временными слотами
- Включить в Phase 4 (CRM).

---

## OQ-008: Customer Portal

**Priority:** Medium  
**Module:** Commerce / CRM  
**Status:** Open

**Вопрос:** Когда реализовывать портал клиента (личный кабинет), где он видит свои заказы, счета, может подать заявку?

**Рекомендация:** Phase 9. Используется CMS (страницы) + Commerce API + Auth для клиентов (guest login по email ссылке или отдельный customer auth).

---

## OQ-009: Обработка GDPR Right to be Forgotten в Audit Log

**Priority:** High  
**Module:** Platform Core / Security  
**Status:** Open

**Вопрос:** Audit Log содержит персональные данные (имена, email, IP адреса). При запросе на удаление — как поступить?

**Рекомендация:** Анонимизация (не удаление) — заменить PII на `[DELETED]` в audit_log. Сохраняются факт события и метаданные без идентификации субъекта. Это соответствует GDPR и сохраняет целостность аудита.

---

## OQ-010: Себестоимость в Производстве — трудозатраты

**Priority:** Low  
**Module:** Production  
**Status:** Open

**Вопрос:** Включать ли учёт трудозатрат (labor cost) в расчёт себестоимости производства?

**Рекомендация:** MVP Production — только материальные затраты (BOM cost). Labor cost — Phase 11+ (требует модуля учёта рабочего времени).

---

## OQ-011: Native Mobile Apps

**Priority:** Medium  
**Module:** Frontend  
**Status:** Open

**Вопрос:** Когда начинать нативные iOS/Android приложения?

**Рекомендация:** PWA первым. Нативные приложения — после Phase 10 (когда POS и Склад стабильны). Начинать нативные приложения для:
1. POS (offline-first критично для нативного UX)
2. Курьер (GPS, push notifications)
3. Менеджер CRM (мобильный CRM)

---

## OQ-012: SMS Gateway

**Priority:** Medium  
**Module:** Notifications / Marketing  
**Status:** Open

**Вопрос:** Какой SMS-провайдер интегрировать первым?

**Рекомендация:** Pluggable adapter. Первая реализация — SMSC.ru (Россия/СНГ). Международные — Twilio через Marketplace.

---

## OQ-013: Analytics — отдельная Read БД

**Priority:** Medium  
**Module:** Analytics  
**Status:** Open

**Вопрос:** Нужна ли отдельная БД для аналитики (read replica или отдельная analytics DB)?

**Рекомендация:** Начать с PostgreSQL read replica (Phase 9). Отдельная аналитическая БД (ClickHouse) — только если:
- Более 10M записей в ключевых таблицах
- Запросы более 5 секунд даже с оптимизацией
- Это проблема для конкретных тенантов

Не делать преждевременно.

---

## OQ-014: Multi-Currency в POS

**Priority:** Medium  
**Module:** POS  
**Status:** Open

**Вопрос:** POS MVP — поддержка нескольких валют или только одна?

**Рекомендация:** Одна основная валюта на POS-терминал. Мульти-валюта в POS — сложная тема (сдача, рапорты, эквайринг). Phase 10.

---

## OQ-015: B2B Approval Workflow для заказов

**Priority:** Low  
**Module:** Commerce  
**Status:** Open

**Вопрос:** Нужен ли approval workflow для крупных B2B заказов (руководитель должен подтвердить)?

**Рекомендация:** Реализовать через Automation Engine: Trigger (order.created + amount > threshold) → Approval Action → одобрить/отклонить. В Commerce MVP — нет. Phase 5.

---

## OQ-016: Rich Text в Custom Entity Fields

**Priority:** Medium  
**Module:** Entity Engine  
**Status:** Open

**Вопрос:** Должны ли custom fields поддерживать тип `rich_text` (форматированный текст)?

**Рекомендация:** Да. Редактор — Tiptap (ProseMirror-based, MIT license, TypeScript). Хранить как JSON (Tiptap format) или HTML в JSONB поле сущности.

---

## OQ-017: Telegram Bot — один на всё или на тенанта?

**Priority:** High  
**Module:** Communications  
**Status:** Open

**Вопрос:** Создавать один Telegram Bot для всей платформы (с routing по тенантам) или позволять каждому тенанту подключить свой bot?

**Контекст:** Один бот проще поддерживать, но теряет персонализацию. Свой бот — лучше для бренда, но требует от пользователя создания бота в BotFather.

**Рекомендация:** Каждый тенант подключает **свой Telegram Bot** (токен хранится зашифрованно). Платформа предоставляет webhook URL. Так тенант контролирует бренд бота.

---

## OQ-018: Мобильные представления в MVP

**Priority:** Medium  
**Module:** Frontend  
**Status:** Open

**Вопрос:** Все ли модули должны быть мобильно-оптимизированы в MVP?

**Рекомендация:** Базовая адаптивность (читаемо на мобиле) — для всех. Полная мобильная оптимизация (специальные mobile views) — только для:
- CRM (менеджер в полях)
- Уведомления
- Базовые заказы

Специализированные мобильные UI (POS, склад, курьер) — после их соответствующих фаз.

---

## OQ-019: Приоритет импортёров из других платформ

**Priority:** Medium  
**Module:** Platform Core / Integration  
**Status:** Open

**Вопрос:** Создавать ли официальные импортёры из Bitrix24, AmoCRM, 1С, Shopify?

**Рекомендация:** Generic CSV/XLSX import в MVP. Специализированные импортёры — как расширения Marketplace (Phase 13). Приоритет первых: AmoCRM, Bitrix24 (СНГ рынок), Shopify (e-commerce переходы).

---

## OQ-020: Целевые вертикали для первого релиза

**Priority:** Critical  
**Module:** CRM / CMS / Commerce  
**Status:** Open

**Вопрос:** На какие отрасли фокусироваться в v1.0 при маркетинге и тестировании?

**Контекст:** Платформа универсальная, но первые пилотные клиенты должны быть из конкретных вертикалей для создания отраслевых шаблонов и отзывов.

**Рекомендация:** Первые целевые вертикали:
1. **E-commerce** (Commerce + CRM + CMS полный цикл)
2. **Услуги** (CRM pipeline + задачи + финансы)
3. **Ресторан** (POS + производство/рецепты + доставка)

Остальные вертикали — через CRM Templates и CRM Builder без кастомной разработки.

---

## Сводная таблица

| ID | Вопрос | Priority | Status | Блокирует |
|---|---|---|---|---|
| OQ-001 | Multi-site CMS в MVP | High | Open | Phase 7 |
| OQ-002 | Фискальная интеграция POS | Critical | Open | Phase 10 |
| OQ-003 | Телефония — провайдер | Medium | Open | Phase 12 |
| OQ-004 | White-label для реселлеров | Low | Open | Phase 13 |
| OQ-005 | AI/ML горизонт | Low | Open | Phase 14 |
| OQ-006 | Time tracking в Tasks MVP | Medium | Open | Phase 3 |
| OQ-007 | Модуль расписания/записи | High | Open | Phase 4 |
| OQ-008 | Customer Portal | Medium | Open | Phase 9 |
| OQ-009 | GDPR в Audit Log | High | Open | Phase 1 |
| OQ-010 | Labor cost в Production | Low | Open | Phase 11 |
| OQ-011 | Native Mobile Apps | Medium | Open | Phase 10 |
| OQ-012 | SMS Gateway первый | Medium | Open | Phase 1 |
| OQ-013 | Analytics Read БД | Medium | Open | Phase 12 |
| OQ-014 | Multi-currency в POS | Medium | Open | Phase 10 |
| OQ-015 | B2B Approval Workflow | Low | Open | Phase 5 |
| OQ-016 | Rich Text custom fields | Medium | Open | Phase 2 |
| OQ-017 | Telegram Bot per tenant | High | Open | Phase 12 |
| OQ-018 | Мобильные view в MVP | Medium | Open | Phase 1 |
| OQ-019 | Импортёры из платформ | Medium | Open | Phase 13 |
| OQ-020 | Целевые вертикали v1.0 | Critical | Open | Phase 4 |
