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
