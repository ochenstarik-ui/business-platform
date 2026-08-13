# Архитектура Мобильного Приложения (Mobile Architecture)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор архитектуры

Business Platform включает единое мобильное приложение для iOS и Android, спроектированное для покрытия ключевых бизнес-процессов: CRM, складского учета (Warehouse) и логистики (Delivery). Мобильное приложение взаимодействует с модульным монолитом Business Platform через REST API и WebSocket, разделяя общие базовые сущности платформы (User, Product, Customer, Order).

### 1.1 Архитектурные принципы
- **Единая кодовая база**: Использование Flutter для кроссплатформенной разработки (iOS, Android).
- **Offline-First для критичных модулей**: Складские операции и маршрутные листы доставки кэшируются локально.
- **Модульная структура (Feature-based)**: Изолированные бизнес-фичи внутри приложения.
- **Безопасность**: Хранение токенов в Secure Storage, поддержка удаленного отзыва сессии (Remote Revoke).

## 2. Ключевые Use Cases (Модули)

### 2.1 CRM (Customer Relationship Management)
- **Управление контактами**: Доступ к справочнику `Customer`, история взаимодействий, планирование встреч.
- **Воронка продаж**: Управление лидами и сделками (Deals).
- **Звонки**: Интеграция с системными функциями звонков, логирование факта звонка в историю `Customer`.

### 2.2 Warehouse (Складской учет)
- **Инвентаризация и приемка**: Использование камеры и аппаратных сканеров для считывания штрихкодов/QR-кодов.
- **Сборка заказов (Picking)**: Отображение состава `Order`, пошаговое подтверждение сборки товаров (`Product`).
- **Офлайн-операции**: Кэширование справочников товаров и ячеек для быстрой работы на складах с плохим покрытием сети.

### 2.3 Delivery (Логистика и доставка)
- **Маршрутные листы**: Загрузка списка доставок на день, оптимизация маршрута.
- **Статусы**: Изменение статуса `Order` (доставлен, отказ, частичный отказ).
- **Электронная подпись (eSign)**: Сбор подписи клиента на экране устройства.
- **Геолокация**: Фоновый трекинг курьера (Background Location).

### 2.4 Mobile Document Capture
Модуль интеллектуального захвата документов.
- **Camera Access**: Интеграция с нативными API камеры.
- **Auto-crop**: Автоматическое определение границ документа, выравнивание перспективы (Perspective Correction).
- **Multi-page scanning**: Пакетное сканирование нескольких страниц и объединение в единый PDF-файл или TIFF.
- **Оптимизация изображений**: Сжатие, бинаризация (B&W filter) перед отправкой на сервер.

### 2.5 Messenger, Tasks и Notifications

- **Messenger:** channels/threads, mentions, attachments, delivery/read state и offline outbox.
- **Tasks:** личные/командные списки, assignee/status/due date, связь с CRM/Order и offline-safe commands.
- **Notifications:** push/in-app notifications, deep links, user preferences и permission recovery.

Эти возможности обязательны для Target Architecture мобильного клиента, но остаются `Pilot 1: Deferred` вместе с native mobile application.

## 3. Компонентная схема приложения

```mermaid
graph TD
    UI[UI Layer / Widgets] --> BLoC[State Management - BLoC/Cubit]
    BLoC --> UseCases[Domain Use Cases]
    UseCases --> Repository[Repository Layer]
    
    Repository --> ApiClient[API Client / HTTP]
    Repository --> LocalDB[Local Storage - SQLite / Hive]
    Repository --> DeviceServices[Device Services]

    DeviceServices --> Camera[Camera / Auto-crop]
    DeviceServices --> Location[GPS / Location]
    DeviceServices --> Scanner[Barcode Scanner]
    
    ApiClient --> Backend[Business Platform API]
```

## 4. Интеграция с платформой

Приложение использует единый API-шлюз платформы.

### 4.1 Аутентификация
- **Login**: OAuth 2.0 + JWT. Access-токен хранится в памяти, Refresh-токен — в Secure Enclave / Keystore.
- **Device ID**: При логине генерируется и передается уникальный Device ID для привязки сессии к конкретному физическому устройству (см. Управление устройствами).

### 4.2 Работа с сетью
- **REST API**: Основной транспорт для CRUD-операций.
- **WebSocket**: Получение push-уведомлений, обновлений статусов заказа в реальном времени, чатов.
- **Sync Engine**: Компонент фоновой синхронизации (см. Offline Architecture).

## 5. Требования к производительности и качеству
- **Размер приложения**: Менее 50 МБ.
- **Время запуска (Cold Start)**: Не более 2 секунд.
- **Частота кадров**: 60 FPS для UI-анимаций.
- **Аналитика**: Использование обезличенной телеметрии для отслеживания сбоев (Crashlytics).
