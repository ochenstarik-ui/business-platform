# Архитектура подсистемы: Access Control (Контроль доступа)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор
Подсистема **Access Control** обеспечивает централизованное управление физическим доступом сотрудников и гостей на территорию предприятия. Является частью единого ядра Business Platform, переиспользует базовые сущности `Employee`, `Location`.

## 2. Ключевые сущности

### 2.1. AccessZone (Зона доступа)
Логическая или физическая территория, доступ на которую контролируется.
- `id`: UUID
- `locationId`: UUID (ссылка на Location)
- `name`: Строка
- `parentId`: UUID (иерархия зон)
- `type`: Enum (BUILDING, FLOOR, ROOM, SECURE_AREA)

### 2.2. Door (Точка прохода)
Конкретная физическая точка (дверь, турникет, шлагбаум), оборудованная считывателем.
- `id`: UUID
- `zoneFromId`: UUID (откуда)
- `zoneToId`: UUID (куда)
- `deviceId`: UUID (привязка к аппаратному контроллеру)
- `status`: Enum (OPEN, CLOSED, LOCKED, MAINTENANCE)

### 2.3. AccessPolicy (Политика доступа)
Набор правил, определяющих, когда и куда разрешен доступ.
- `id`: UUID
- `name`: Строка
- `scheduleId`: UUID (ссылка на расписание работы)
- `allowedZoneIds`: Array<UUID>

### 2.4. AccessProfile (Профиль доступа)
Назначается сотруднику или группе и объединяет несколько политик.
- `id`: UUID
- `name`: Строка
- `policyIds`: Array<UUID>

## 3. Бизнес-логика и Процессы

### 3.1. Назначение прав
При найме или переводе `Employee`, система автоматически назначает `AccessProfile` на основе `Position` или `Department`. Права немедленно транслируются на связанные `AccessDevice`.

### 3.2. Антипассбэк (Anti-passback)
Подсистема поддерживает логический антипассбэк на уровне зон для предотвращения передачи пропуска. Если сотрудник вошел в `AccessZone` A, он не может войти туда повторно, не выйдя.

## 4. События
- `AccessGrantedEvent` — доступ разрешен.
- `AccessDeniedEvent` — доступ запрещен (с указанием причины).
- `ZoneStatusChangedEvent` — изменение режима работы зоны.

## 5. Access event lifecycle

Hardware Framework создаёт raw/normalized event; Access Control применяет identity mapping и policy:

`RECEIVED → NORMALIZED → IDENTITY_MAPPED → POLICY_EVALUATED → GRANTED | DENIED | REVIEW_REQUIRED → APPLIED`.

Неизвестный credential/employee, duplicate ambiguity или untrusted device time направляются в review; событие не привязывается к случайному Employee. Access decision сохраняет policy/version, zone/door, credential, reason code, device/server timestamps и correlation id.

## 6. Safety и offline

Offline device policy имеет ограниченный signed cache прав и срок действия. Изменение/отзыв прав распространяется при первой связи; критический revoke может переводить устройство в fail-secure режим согласно объектовой safety policy. Cloud не обещает открыть дверь, если hardware acknowledgement отсутствует.

## 7. API и permissions

- `GET/POST /api/v1/access/zones|doors|policies|profiles`;
- `GET /api/v1/access/events`, `POST .../events/{id}/resolve-identity`;
- permissions: `access.configure`, `access.profile.assign`, `access.event.read`, `access.event.review`, `access.override`;
- manual override требует reason, expiry и audit; permanent bypass запрещён без policy object.
