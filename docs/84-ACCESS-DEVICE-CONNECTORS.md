# Hardware Integration Framework

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор

Access Device Connector является одним типом общего Hardware Integration Framework. Framework не содержит connector конкретного производителя до появления реального оборудования, SDK, protocol documentation и acceptance hardware bench.

Поддерживаемые adapter categories целевой архитектуры:

- attendance/access devices;
- POS и fiscal equipment;
- barcode/document scanners;
- label/receipt printers;
- scales;
- payment terminals;
- warehouse/mobile terminals.
Платформа Business Platform интегрируется с различным биометрическим и карточным оборудованием (терминалы, турникеты). Для абстрагирования от вендорных протоколов используется **Connector Framework**.

## 2. Архитектура интеграции

### 2.1. Connector Framework
Единый интерфейс ядра платформы для взаимодействия с устройствами.
- **Generic Protocol:** Единый формат JSON-RPC/REST, понятный облачному ядру.
- **Абстракция команд:** `OpenDoor`, `SyncUsers`, `GetLogs`.

### 2.2. Local Device Gateway (Desktop Runtime)
Для оборудования, находящегося в локальной сети предприятия (без прямого выхода в интернет) и не поддерживающего облачные протоколы, используется программный шлюз.
- Устанавливается на Windows/Linux сервер (или десктоп) в сети клиента.
- Подключается к облаку платформы по WebSocket/gRPC (Outbound connection, не требует белого IP).
- Опрашивает локальные устройства (по TCP/IP, UDP) и транслирует данные в облако.
- **Offline fallback:** Если связь с облаком пропадает, шлюз кэширует `AttendanceEvent` локально и отправляет их при восстановлении связи.

### 2.3. SDK / DLL Bridge
Для устаревших или проприетарных систем (например, СКУД Болид, Perco), предоставляющих только Windows DLL или COM-объекты.
- Компонент Local Device Gateway использует JNI/PInvoke или локальный микросервис (C# / C++) для вызова методов SDK.

### 2.4. DB Bridge
Интеграция на уровне базы данных сторонней СКУД.
- Шлюз читает события непосредственно из MS SQL / PostgreSQL базы сторонней системы (режим Read-Only) и передает в Business Platform.

### 2.5. File Import Bridge
Периодический парсинг CSV/XML файлов, генерируемых устаревшим оборудованием.

## 3. Поток данных (Data Flow)
1. Терминал фиксирует проход.
2. Local Gateway забирает событие по протоколу вендора.
3. Local Gateway конвертирует его во внутренний формат `AttendanceEvent`.
4. Событие отправляется в Cloud Core через защищенный канал.
5. Cloud Core маршрутизирует событие в Time Attendance.

## 4. Общий adapter contract

`IHardwareAdapter` предоставляет `probe`, `connect`, `disconnect`, `health`, `capabilities`, `pullEvents`, optional `subscribe`, `executeCommand`, `diagnostics` и version metadata. Adapter работает только через Desktop Runtime/Local Worker или Local Node device gateway; browser/admin backend не загружает vendor SDK напрямую.

Команда содержит tenant/device/adapter identity, idempotency key, deadline и safe retry policy. Нельзя автоматически повторять non-idempotent hardware commands (например, печать/открытие двери) без device acknowledgement model.

## 5. Device lifecycle и health

`DISCOVERED → PROVISIONING → ONLINE → DEGRADED → OFFLINE → DISABLED → RETIRED`.

Health включает last seen, clock offset, firmware/adapter version, queue depth, last success/error, certificate expiry и capability mismatch. Diagnostics возвращает structured codes без secrets/biometric payload; support bundle проходит redaction.

## 6. Raw и normalized event

1. `RawDeviceEvent` неизменно хранит device identity, vendor event id, device timestamp/timezone, receive timestamp, payload hash и encrypted/raw reference по retention policy.
2. Adapter создаёт `NormalizedHardwareEvent` с canonical type/schema/version.
3. Dedup key: `(tenant, device, vendor_event_id)` либо deterministic fingerprint.
4. Device time не считается server truth: сохраняются raw time, normalized UTC и measured drift.
5. Domain consumer (Attendance/POS/Inventory) валидирует mapping и создаёт собственное domain event.

## 7. Offline delivery

Gateway хранит только offline queue, sync cursor, device state и temporary jobs. Он не authoritative business database. Events отправляются at-least-once через защищённый channel; Core consumers идемпотентны. Переполнение/длительный offline вызывает alert, но не тихую потерю.

## 8. Permissions, audit и acceptance

- permissions: `hardware.device.read`, `hardware.device.manage`, `hardware.command.execute`, `hardware.diagnostics.read`, `hardware.raw_event.read`;
- audit: provisioning, credential/certificate rotation, commands, mapping, firmware/adapter changes и manual replay;
- **Given** duplicate vendor event, **When** gateway повторяет batch, **Then** создаётся одна normalized event;
- **Given** clock drift выше policy, **When** event принят, **Then** он помечается `TIME_UNTRUSTED`, но raw timestamp сохраняется;
- **Given** неизвестная модель устройства, **When** probe выполняется, **Then** generic framework возвращает unsupported capability без установки случайного SDK;
- **Given** Local Node offline, **When** связь восстановлена, **Then** queued events доставляются в исходном order/cursor и подтверждаются Core.
