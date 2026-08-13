# Архитектура подсистемы: Work Time Engine (Движок расчета рабочего времени)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор
**Work Time Engine** — это вычислительное ядро, преобразующее сырые события (`AttendanceEvent`) в структурированные сессии (`WorkSession`) и рассчитывающее отклонения (опоздания, переработки).

## 2. Ключевые сущности

### 2.1. WorkSession (Рабочая сессия)
Парированная связка CHECK_IN и CHECK_OUT.
- `id`: UUID
- `employeeId`: UUID
- `checkInEventId`: UUID
- `checkOutEventId`: UUID
- `duration`: Interval
- `isValid`: Boolean

### 2.2. WorkTimeCalculation (Результат расчета)
Сводка за день на основе `WorkSession` и планового `WorkShift`.
- `id`: UUID
- `shiftId`: UUID
- `actualWorkTime`: Interval
- `lateTime`: Interval (Опоздание)
- `earlyLeaveTime`: Interval (Ранний уход)
- `overtime`: Interval (Переработка)
- `deficitTime`: Interval (Недоработка)

### 2.3. AttendanceCorrection (Ручная корректировка)
Запрос на исправление некорректной отметки (например, забыл отметиться).
- `id`: UUID
- `employeeId`: UUID
- `originalEventId`: UUID (может быть null)
- `proposedTime`: DateTime
- `reason`: Строка
- `status`: Enum (PENDING, APPROVED, REJECTED)
- `approverId`: UUID

## 3. Процесс расчета (Calculations)

1. **Матчинг (Matching):** Движок периодически (или по событиям) сопоставляет In и Out отметки. Несопоставленные отметки помечаются как аномалии.
2. **Сравнение с планом:** Наложение `WorkSession` на `WorkShift`.
3. **Применение правил (Rounding/Grace rules):** 
   - *Grace Period:* например, опоздание до 5 минут прощается.
   - *Rounding:* округление времени в пользу компании или сотрудника с шагом 15 минут.
4. **Обновление табеля:** Запись итогов в `Timesheet`.

## 4. Обработка аномалий
Если `check_out` отсутствует, движок может применить авто-закрытие смены (Auto-close) по прошествии максимальной длины смены (например, 14 часов), генерируя предупреждение (Alert).
