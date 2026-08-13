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

Auto-close создаёт calculated revision с anomaly flag и не подделывает raw ClockOut. Любое значение maximum shift/rounding/grace является versioned tenant policy с effective dates.

## 5. Deterministic calculation

Calculation input: accepted attendance events, shift/timezone, policy version, approved corrections и leave/holiday facts. Output содержит regular/overtime/break/late/absence durations, anomalies, input hashes и policy version. Повтор с теми же input hashes детерминирован.

Overlapping sessions, alternating duplicates, missing In/Out и ambiguous midnight assignment не исправляются молча. Они создают anomaly и требуют policy-defined review.

## 6. Recalculation и locking

Новое событие/correction создаёт новую `WorkTimeCalculation` revision. Approved/locked timesheet не переписывается; изменение после lock проходит reopening/adjustment workflow и audit. Rounding применяется после pairing и никогда не изменяет raw timestamps.

## 7. Diagnostics

Для каждой итоговой минуты доступна explainability chain: events → session → policy rules → calculation revision → timesheet line. Adapter/device diagnostics не смешиваются с payroll calculations, но связаны correlation id.
