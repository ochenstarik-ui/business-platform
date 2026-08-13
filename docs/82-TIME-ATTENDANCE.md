# Архитектура подсистемы: Time & Attendance (Учет рабочего времени)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор
Подсистема **Time Attendance** отвечает за сбор фактов присутствия сотрудников на рабочем месте, фиксацию начала и окончания работы, а также поддержку гибридных и удаленных форматов (мобильные отметки).

## 2. Ключевые сущности

### 2.1. AttendanceEvent (Событие отметки)
Сырой факт прохода или отметки.
- `id`: UUID
- `employeeId`: UUID
- `timestamp`: DateTime
- `type`: Enum (CHECK_IN, CHECK_OUT, BREAK_START, BREAK_END)
- `source`: Enum (TERMINAL, MOBILE_APP, MANUAL_ENTRY, WEB_PORTAL)
- `deviceId`: UUID (опционально)
- `location`: JSON (GPS координаты, если source = MOBILE_APP)

### 2.2. WorkShift (Рабочая смена)
Запланированный интервал работы сотрудника.
- `id`: UUID
- `employeeId`: UUID
- `date`: Date
- `plannedStartTime`: Time
- `plannedEndTime`: Time
- `scheduleId`: UUID

### 2.3. Timesheet (Табель)
Сводный документ за период (неделя/месяц), содержащий агрегированные данные для расчета ЗП.
- `id`: UUID
- `employeeId`: UUID
- `periodStart`: Date
- `periodEnd`: Date
- `status`: Enum (DRAFT, SUBMITTED, APPROVED, REJECTED)
- `totalWorkHours`: Decimal

## 3. Мобильные отметки (Mobile Attendance)
Для сотрудников вне офиса предусмотрена функция гео-отметок через мобильное приложение.
- **Геофенсинг (Geofencing):** Отметка принимается, только если координаты устройства попадают в разрешенный радиус вокруг `Location`.
- **Проверка сети (Wi-Fi):** Дополнительный фактор валидации — подключение к корпоративной сети.

## 4. События
- `AttendanceEventReceived` — получено новое сырое событие.
- `TimesheetGenerated` — табель сформирован.
- `ShiftMissedEvent` — зафиксирован невыход на смену (прогул).

## 5. Event processing lifecycle

`RAW_RECEIVED → NORMALIZED → EMPLOYEE_MAPPED → DEDUPLICATED → VALIDATED → ACCEPTED | REJECTED | REVIEW_REQUIRED → SESSION_APPLIED`.

- raw event immutable и принадлежит Attendance после canonical ingestion; hardware payload reference остаётся в Hardware Framework;
- employee mapping использует credential assignment effective on event time;
- duplicate vendor id/fingerprint не создаёт второй ClockIn/ClockOut;
- device timestamp, server received time, timezone и drift сохраняются отдельно;
- событие с drift выше threshold или неизвестным employee не удаляется, а попадает в review.

## 6. Attendance state machine

Employee-day/shift state: `NOT_STARTED → CLOCKED_IN → ON_BREAK → CLOCKED_IN → CLOCKED_OUT → CALCULATED → APPROVED`; дополнительные `MISSING_EVENT`, `REVIEW_REQUIRED`, `CORRECTED`.

Смена может пересекать полночь и относится к `shift_id`, а не календарной дате ClockOut. DST/timezone transitions рассчитываются по IANA timezone location и сохраняют offsets.

## 7. Manual corrections

Correction не изменяет raw event. Она содержит affected event/session, old/new values, reason code, comment, actor, approver и attachment. После correction calculation создаёт новую revision Timesheet; approved period может требовать reopening/compensating adjustment согласно payroll policy.

## 8. Offline и API

Mobile/Local Node помещают отметку в offline queue с client event id, location/device evidence и local timestamp. Server принимает at-least-once, назначает authoritative receive time и возвращает final status.

- `POST /api/v1/attendance/events`, `GET /events`, `POST /events/{id}/map|reject`;
- `POST /api/v1/attendance/corrections`, `POST /timesheets/{id}/submit|approve`;
- errors: `ATTENDANCE_DUPLICATE`, `EMPLOYEE_NOT_MAPPED`, `DEVICE_TIME_UNTRUSTED`, `SHIFT_AMBIGUOUS`, `TIMESHEET_LOCKED`;
- permissions: `attendance.clock`, `attendance.read_own`, `attendance.review`, `attendance.correct`, `attendance.approve`.

## 9. Acceptance criteria

- **Given** shift 22:00–06:00, **When** ClockOut происходит после полуночи, **Then** оба события формируют одну WorkSession исходной shift.
- **Given** повтор offline event, **When** sync повторяется, **Then** в расчёт входит одна отметка.
- **Given** device drift выше threshold, **When** event принят, **Then** raw/normalized times сохранены и event требует review.
- **Given** correction, **When** timesheet пересчитан, **Then** raw event неизменен, revision и approver доступны в audit.
