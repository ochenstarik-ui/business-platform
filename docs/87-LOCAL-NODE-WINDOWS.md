# Business Platform: Local Node - Windows 11 Profile

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## Назначение
Профиль Windows 11 предназначен для локальных узлов, работающих в экосистемах, где требуется нативная поддержка специфичного оборудования (например, фискальные регистраторы со старыми драйверами, торговое оборудование, работающее только через COM/USB с проприетарным софтом производителей).

## Архитектура Windows Bridge
Для взаимодействия платформы (написанной на Node.js) с проприетарными драйверами Windows используется компонент **Manufacturer Software Bridge**. 

```mermaid
sequenceDiagram
    participant WebClient as Local Web/POS Client
    participant NodeApp as Node.js Edge Worker
    participant WinBridge as C# / C++ Win Bridge
    participant Hardware as Device / Driver
    
    WebClient->>NodeApp: POST /api/v1/hardware/print-receipt
    NodeApp->>WinBridge: gRPC / Local Socket Request
    WinBridge->>Hardware: Native API Call (DLL / COM)
    Hardware-->>WinBridge: Status OK
    WinBridge-->>NodeApp: Response OK
    NodeApp-->>WebClient: 200 OK
```

### Требования к Bridge:
- Разрабатывается на C# (.NET) или C++ для интеграции с DLL.
- Связь с Node.js Worker осуществляется через gRPC или локальные сокеты (Named Pipes).
- Поддерживает автоматический перезапуск в случае падения нативных драйверов.

## Установщик (Windows Installer)
Для упрощения развертывания используется MSI/EXE инсталлятор (например, на базе Inno Setup или WiX Toolset):
- Устанавливает Node.js среду, PostgreSQL (если не используется SQLite для легких узлов).
- Устанавливает платформу как Windows Service (через NSSM или нативно).
- Создает правила в Windows Firewall для Local API Gateway.
- Настраивает автозапуск и Recovery политики службы.

## Ограничения
- Повышенное потребление ресурсов ОС по сравнению с Linux-версией.
- Необходимость управления обновлениями Windows (во избежание неожиданных перезагрузок во время рабочей смены).
- Использование Docker on Windows (WSL2) не рекомендуется для production POS систем из-за нестабильности проброса USB/COM портов, поэтому сервисы разворачиваются напрямую (Bare metal) или как Windows Services.
