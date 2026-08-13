# Business Platform: Local Node Deployment

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## Концепция Prebuilt Box
Для минимизации ошибок при внедрении платформы на объектах (в филиалах) используется концепция «Prebuilt Box». Mini PC собирается, прошивается базовой ОС и платформой в центральном IT-отделе (или на заводе), после чего отправляется в филиал как "Plug-and-Play" устройство.

## Процесс подготовки (Box Prep)
1. Установка базовой ОС (Linux Ubuntu Server / Windows 11 IoT).
2. Развертывание среды выполнения (Docker, Node.js).
3. Инъекция загрузчика (Node Bootstrapper). Устройство не содержит конкретных бизнес-данных до момента регистрации.
4. Включение **Headless Mode** — отсутствие графического UI, запуск необходимых сервисов в фоне.

## Процесс регистрации (Node Registration)
При первом включении на объекте локальный узел должен связаться с облаком и авторизоваться.

```mermaid
sequenceDiagram
    participant Admin as Филиальный Администратор
    participant Node as Local Node (Mini PC)
    participant Cloud as Cloud Core Platform
    
    Admin->>Node: Подключает к сети и питанию
    Node->>Node: Запуск Bootstrapper
    Node->>Cloud: Запрос первичной конфигурации (по MAC/Serial)
    Cloud-->>Node: Отказ (Не зарегистрировано)
    Node->>Admin: Показывает Registration PIN (на экране или распечатывает чек)
    Admin->>Cloud: Вводит PIN в Cloud Dashboard
    Cloud->>Node: Отправляет JWT, Сертификаты, Конфиг
    Node->>Cloud: Начинает Initial Data Sync (Справочники, Продукты)
    Node-->>Admin: Узел готов к работе
```

## Поддержка Headless развертывания
В случае отсутствия мониторов на объекте, получение PIN-кода для регистрации может быть выполнено:
- Поиск узла в локальной сети (mDNS / Bonjour).
- Подключение узла к заранее настроенной Wi-Fi сети (поставляется с преднастроенным профилем).
- Печать PIN-кода на первом доступном чековом принтере.
