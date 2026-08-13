# Движок синхронизации (Sync Engine)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Введение

Для обеспечения бесшовной работы в оффлайн-режиме и поддержки Desktop/Mobile клиентов, Business Platform использует мощный **Sync Engine**. Он отвечает за двустороннюю репликацию данных между облачным/on-premise сервером и локальными хранилищами (SQLite/IndexedDB).

## 2. Стратегия синхронизации: Changesets & Sync Cursor

Синхронизация основана на модели курсора (Cursor-based) и передаче наборов изменений (Changesets), а не полных снимков данных.

### 2.1 Changesets
Любое изменение сущности (Product, Order, Customer) на сервере или клиенте генерирует `Changeset` — атомарную запись о том, что изменилось, кем и когда (timestamp/version).

### 2.2 Sync Cursor (Курсор синхронизации)
Каждый клиент хранит свой `sync_cursor` (обычно это HLC - Hybrid Logical Clock или серверный `updated_at` + ID).
При запросе синхронизации клиент отправляет свой курсор на сервер. Сервер возвращает все Changesets, произошедшие *после* этого курсора, и новый курсор.

## 3. Архитектура процесса

```mermaid
sequenceDiagram
    participant UI as Client UI
    participant LocalDB as Local DB (SQLite)
    participant SyncEng as Sync Engine
    participant Server as Server API
    participant ServerDB as Server DB (PostgreSQL)

    UI->>LocalDB: Сохранение Order (Offline)
    LocalDB-->>UI: OK
    Note over SyncEng: Обнаружено новое локальное изменение
    SyncEng->>LocalDB: Чтение локальных Changesets
    SyncEng->>Server: POST /api/sync/push (local changesets)
    alt Conflict
        Server-->>SyncEng: Conflict Response
        SyncEng->>SyncEng: Conflict Resolution (CRDT / Last-Write-Wins)
    else Success
        Server->>ServerDB: Применение изменений
        Server-->>SyncEng: OK (Ack)
        SyncEng->>LocalDB: Отметка как synced
    end

    loop Background Interval / WebSocket Push
        SyncEng->>Server: GET /api/sync/pull?cursor=XYZ
        Server->>ServerDB: Запрос изменений > XYZ
        Server-->>SyncEng: New Changesets + New Cursor
        SyncEng->>LocalDB: Применение изменений (Upsert)
        SyncEng->>LocalDB: Сохранение New Cursor
        SyncEng-->>UI: Event: Data Updated
    end
```

## 4. Обработка конфликтов (Conflict Handling)

Поскольку Business Platform является распределенной системой в момент работы оффлайн, возможны конфликты (concurrent edits).
Стратегия разрешения конфликтов:
1.  **Полевой уровень (Field-level Last-Write-Wins)**: Конфликты разрешаются на уровне конкретных полей, а не целых сущностей. Если пользователь A изменил `price`, а пользователь B изменил `name` у одного `Product`, оба изменения будут приняты.
2.  **Серверный авторитет**: При конфликте на одном поле (оба изменили `price`), приоритет по умолчанию отдается серверной версии, если не настроено иное. Возможны алгоритмы CRDT (Conflict-free Replicated Data Types) для специфичных структур данных (например, списки тегов).
3.  **Изоляция**: Если изменения критически несовместимы, создается копия (conflict copy) или задача на ручное разрешение (Manual Resolution Task).

## 5. Offline Queue и Retries

Все локальные действия (создание, обновление, удаление) сначала пишутся в локальную БД в таблицу `offline_queue`. 
Sync Engine работает как независимый фоновый процесс (в Desktop Runtime или Service Worker).
*   **Retries**: При ошибке сети применяется алгоритм Exponential Backoff.
*   **Idempotency**: Все Changesets идемпотентны. Повторная отправка одних и тех же данных безопасна.
*   **Dead Letter Queue**: Если изменения не удается синхронизировать из-за валидационных ошибок сервера, они помечаются как ошибочные и пользователь получает уведомление.
