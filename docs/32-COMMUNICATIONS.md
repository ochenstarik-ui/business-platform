# Подсистема Communications (Communication Center)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

Подсистема Communications представляет собой единый омниканальный центр обработки сообщений (Communication Center) для эффективного взаимодействия с клиентами. Архитектура построена по принципу единого окна (Unified inbox), агрегируя диалоги из разных каналов связи.

## 1. Единый инбокс (Unified Inbox)
Централизованное рабочее пространство для менеджеров и операторов поддержки, где собираются все обращения от клиентов вне зависимости от канала. 

## 2. Сущности данных

### 2.1. Conversation (Диалог)
Представляет логическую сессию общения с клиентом.
- **id**: UUID
- **tenant_id**: Идентификатор тенанта (SaaS)
- **customer_id**: Ссылка на сущность Customer
- **status**: `open` (открыт), `pending` (ожидает ответа), `resolved` (решен), `spam` (спам)
- **channel**: `email`, `sms`, `telegram`, `whatsapp`, `website_chat`, `social`
- **assigned_to**: Ссылка на пользователя (сотрудника)
- **team_id**: Отдел/группа, ответственная за диалог
- **tags**: Массив тегов для категоризации
- **priority**: Приоритет (`low`, `normal`, `high`, `urgent`)
- **entity_refs**: Полиморфная связь (Contact, Deal, Order, Task).

### 2.2. Message (Сообщение)
Конкретное сообщение внутри Conversation.
- **id**: UUID
- **conversation_id**: Ссылка на Conversation
- **direction**: `inbound` (входящее) / `outbound` (исходящее)
- **content**: Текстовое тело сообщения
- **attachments[]**: Массив приложенных файлов
- **message_type**: `text`, `image`, `file`, `voice`
- **sent_at**, **delivered_at**, **read_at**: Временные метки
- **sent_by**: Ссылка на User (для outbound) или system/automation.

## 3. Каналы связи (Channels)
- **Email**: Интеграция по IMAP для получения входящих писем, SMTP/API для исходящих.
- **Telegram**: Использование Telegram Bot API, поддержка групповых чатов.
- **WhatsApp**: Интеграция через официальный WhatsApp Business API.
- **SMS**: Двусторонняя интеграция через SMS-шлюзы (двустороннее SMS).
- **Website Chat**: Встраиваемый виджет для сайта (работа в real-time через WebSockets).
- **Social**: Instagram DM, VK messages (запланировано в roadmap).

## 4. Маршрутизация (Routing)
- **Auto-assign to team**: Назначение на группу на основе канала (например, все WhatsApp -> отдел продаж) или по ключевым словам.
- **Manual assignment**: Ручное перераспределение диалогов менеджером/супервизором.
- **Round-robin**: Равномерное распределение диалогов между активными операторами внутри команды (team).
- **Overflow**: Перенаправление диалога на другую команду, если текущая не справляется в рамках SLA.

## 5. SLA (Соглашение об уровне обслуживания)
- **SLA policy**: Настройка правил по каждому каналу и приоритету (например, first response time <= 15 мин, resolution time <= 24 ч).
- **SLA breach alerts**: Уведомления оператору и руководителю при угрозе нарушения или факте нарушения SLA.
- **Metrics**: Аналитика соблюдения SLA для дашбордов.

## 6. Интеграция с автоматизацией
- **Auto-reply**: Автоматические ответы по триггерам (например, в нерабочие часы).
- **Chatbot flows**: Поддержка сценарных ботов (scripted bot) с заложенной возможностью подключения AI в будущем.
- **Auto-tag**: Присвоение тегов диалогам на основе контента.
- **Auto-link**: Автоматическая привязка диалога к сущности CRM (сделка или заказ) при наличии идентификатора в тексте.

## 7. Идентификация клиентов
- **Matching**: Связывание входящего сообщения от неизвестного адресата с существующим Customer (Contact) по email, телефону или идентификатору мессенджера.
- **Create new Contact**: Создание нового контакта для неизвестных отправителей.
- **Merge**: Объединение дублирующихся диалогов.

## Архитектура Communication Center

```mermaid
flowchart TD
    subgraph Channels
        E(Email)
        TG(Telegram)
        WA(WhatsApp)
        SMS(SMS)
        WC(Website Chat)
    end

    subgraph CommCenter[Communication Center Core]
        Ingest[Ingestion Layer]
        Router[Routing & SLA Engine]
        Inbox[(Conversation / Message DB)]
        Bot[Automation / Bot Engine]
    end

    E --> Ingest
    TG --> Ingest
    WA --> Ingest
    SMS --> Ingest
    WC --> Ingest

    Ingest --> Router
    Router --> Bot
    Bot --> Router
    Router --> Inbox

    subgraph Frontend
        UI(Unified Inbox UI)
    end

    Inbox <--> UI
```

## Алгоритм маршрутизации входящих сообщений

```mermaid
stateDiagram-v2
    [*] --> InboundMessage
    InboundMessage --> IdentifyCustomer : Поиск по Email/Phone/ID
    
    state IdentifyCustomer {
        [*] --> Found : Контакт найден
        [*] --> NotFound : Создать новый Контакт
    }
    
    IdentifyCustomer --> CheckActiveConversation
    
    CheckActiveConversation --> AppendToExisting : Есть активный диалог
    CheckActiveConversation --> CreateNewConversation : Нет активного диалога
    
    CreateNewConversation --> ApplyRules : Проверка Routing Rules & SLA
    ApplyRules --> BotFlow : Триггер бота (если есть)
    ApplyRules --> AssignQueue : Назначение в очередь/команду
    
    AssignQueue --> RoundRobin : Распределение на оператора
    RoundRobin --> [*]
```
