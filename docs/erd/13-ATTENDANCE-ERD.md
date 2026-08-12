# 13-ATTENDANCE-ERD: Контроль доступа и учёт рабочего времени

> **[FUTURE]** Подсистема не входит в Pilot 1 (`01-SCOPE.md`, §3).

Описывает структуру данных для СКУД, устройств доступа и табельного учёта.

```mermaid
erDiagram
    EmployeeDeviceIdentity }|--|| Employee : identifies
    AccessDevice ||--o{ Door : controls
    AccessDevice }o--|| Zone : placed_in
    Door }o--|| Zone : zone_from
    Door }o--|| Zone : zone_to
    
    AccessPolicy }o--|{ Zone : grants_access_to
    AccessPolicy }o--|| Employee : assigned_to

    AttendanceEvent }o--|| Employee : belongs_to
    AttendanceEvent }o--|| AccessDevice : registered_by

    WorkSession }o--|| Employee : belongs_to
    WorkSession ||--o| AttendanceEvent : check_in
    WorkSession ||--o| AttendanceEvent : check_out

    WorkTimeCalculation }|--|| WorkSession : calculated_from
    WorkTimeCalculation }|--|| Timesheet : part_of

    Timesheet }o--|| Employee : belongs_to

    AttendanceCorrection }o--|| AttendanceEvent : modifies
    AttendanceCorrection }o--|| Employee : created_by

    %% Entities
    Employee {
        UUID id
        String name
    }
    
    EmployeeDeviceIdentity {
        UUID id
        UUID employeeId
        String cardNumber
        String pinCode
        Boolean hasBiometrics
    }

    AccessDevice {
        UUID id
        String serialNumber
        String ipAddress
        Enum status
    }

    Zone {
        UUID id
        String name
        Enum type
    }

    Door {
        UUID id
        String name
        Enum status
    }

    AccessPolicy {
        UUID id
        String name
        JSON schedule
    }

    AttendanceEvent {
        UUID id
        DateTime timestamp
        Enum type
        Enum source
    }

    WorkSession {
        UUID id
        Interval duration
        Boolean isValid
    }

    WorkTimeCalculation {
        UUID id
        Interval overtime
        Interval lateTime
    }

    Timesheet {
        UUID id
        Date periodStart
        Date periodEnd
        Enum status
    }

    AttendanceCorrection {
        UUID id
        DateTime proposedTime
        Enum status
    }
```
