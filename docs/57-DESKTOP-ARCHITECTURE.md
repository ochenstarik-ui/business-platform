# Архитектура десктопного приложения (Desktop Architecture)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Введение

Десктопное приложение **Business Platform** спроектировано как полноценный и мощный клиент (fat client / smart client). В отличие от простых веб-оберток (web wrappers), оно включает в себя **Desktop Runtime**, который обеспечивает глубокую интеграцию с операционной системой, аппаратным обеспечением и позволяет выполнять ресурсоемкие задачи локально.

## 2. Основные компоненты

Десктопный клиент состоит из двух основных слоев:
1.  **Frontend (Web UI)**: React-приложение, полностью переиспользующее кодовую базу веб-версии Business Platform, но со специальными флагами окружения (`isDesktop = true`).
2.  **Backend (Desktop Runtime)**: Локальный процесс, написанный на Rust (в рамках фреймворка Tauri), предоставляющий доступ к системным API и запускающий фоновые процессы.

### 2.1 Архитектурная схема

```mermaid
C4Context
    title Desktop Architecture - Business Platform

    Person(user, "User", "Пользователь платформы")
    
    System_Boundary(desktop, "Desktop Application") {
        Container(ui, "Web UI (React)", "UI layer", "Переиспользуемый интерфейс")
        
        System_Boundary(runtime, "Desktop Runtime (Rust / Tauri)") {
            Container(bridge, "IPC Bridge", "Коммуникация", "Связь между UI и Runtime")
            Container(worker, "Local Worker", "Фоновые задачи", "Локальная обработка")
            Container(sync, "Sync Engine", "Синхронизация", "Локальная БД <-> Сервер")
            Container(hardware, "Hardware Manager", "Оборудование", "Сканеры, POS, принтеры")
            Container(fs, "File System Watcher", "Мониторинг", "Отслеживание папок")
        }
        
        ContainerDb(localDb, "Local SQLite / IndexedDB", "Хранилище", "Оффлайн данные и кеш")
    }

    System_Ext(server, "Cloud Platform / Server", "Основной сервер Business Platform")
    System_Ext(pos, "POS Hardware", "Кассы, весы, сканеры")

    Rel(user, ui, "Взаимодействует")
    Rel(ui, bridge, "IPC Calls")
    Rel(bridge, hardware, "Запросы к оборудованию")
    Rel(bridge, worker, "Управление задачами")
    Rel(hardware, pos, "USB / Serial / TCP")
    Rel(sync, localDb, "Чтение/Запись")
    Rel(sync, server, "WebSocket / REST Sync")
    Rel(worker, server, "Отчетность по Job Routing")
```

## 3. Desktop Runtime и Local Worker

Desktop Runtime отвечает за то, что недоступно в браузере. Встроенный **Local Worker** представляет собой фоновый планировщик задач, который может:
*   Обрабатывать ресурсоемкие задачи (например, локальный OCR, генерация сложных PDF-отчетов).
*   Работать в качестве вычислительного узла в рамках глобального Compute Job Routing.
*   Функционировать даже когда UI закрыт (в системном трее).

## 4. Глубокая интеграция с ОС

### 4.1 Folder Watchers (Отслеживание папок)
Приложение может мониторить локальные директории. Это используется для автоматического импорта документов (например, пользователь сохраняет счет в папку "Входящие документы", и Desktop Runtime автоматически парсит его и загружает в платформу).

### 4.2 Работа с оборудованием (Hardware Integration)
Прямой доступ через Rust к USB, COM-портам и сетевому оборудованию.
*   **POS-терминалы и фискальные регистраторы**.
*   **Сканеры штрихкодов** (включая работу в режиме эмуляции COM-порта для получения префиксов/суффиксов в обход фокуса ввода).
*   **Принтеры этикеток** (прямая отправка ZPL/TSPL команд).

## 5. Оффлайн-работа

Все критически важные справочники (Product, Customer) и транзакционные сущности (Order, Receipt) кэшируются локально (SQLite). При разрыве соединения UI продолжает работать через локальный API, а Desktop Runtime помещает изменения в очередь Sync Engine для последующей отправки.
