# Approval Engine

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

Approval Engine — **общий платформенный слой согласований**. Он не принадлежит CRM или Finance: любое действие, требующее санкции роли или человека, проходит через единый движок. Идея зрелая (Vtiger Approvals, SugarCRM), но реализуется на архитектуре «Кроны». Введён решением `adr/ADR-017-crm-platform-layers.md`.

## 1. Зачем общий слой

Согласования нужны в CRM, Finance, Orders, Procurement, Marketing, Documents, HR, Service и в действиях AI-агентов. Дублировать логику в каждом модуле — источник расхождений. Поэтому Approval Engine живёт в Core/Automation, а модули только объявляют, какие действия его требуют.

```text
Модуль/агент → запрос действия → Approval Engine → цепочка согласующих → Execution → Audit
```

## 2. Модель

```text
ApprovalPolicy      правило: какое действие при каком условии требует согласования
ApprovalRequest     конкретный запрос на согласование
ApprovalStep        шаг цепочки (роль/пользователь/условие)
ApprovalDecision    approve / reject / request_changes + обоснование + актор + время
```

Пример политик:

```text
Скидка > 15%            → руководитель отдела
Скидка > 30%            → коммерческий директор → финансовый директор
Закупка > 500 000 ₽     → руководитель → финансы → директор
AI-рекламная публикация → маркетолог → владелец бизнеса
```

Цепочка может быть последовательной или параллельной; шаг задаётся ролью (`10-PERMISSIONS`) или конкретным пользователем.

## 3. Инварианты

- Действие, подпадающее под `ApprovalPolicy`, **не исполняется** до получения всех required-решений.
- Решения неизменяемы; отмена оформляется новым решением, а не правкой (согласуется с evidence/audit подходом платформы).
- Каждое решение фиксируется в `40-OBSERVABILITY` audit log с актором и обоснованием.
- `request_changes` возвращает запрос инициатору, не закрывая его.

## 4. AI и Approval

AI-агенты (`101-AI-AGENT-FRAMEWORK`) могут **предложить** действие, **инициировать** ApprovalRequest и приложить обоснование, но **не могут обойти** Approval Engine. Guardian и Approval Engine дополняют друг друга: Guardian — быстрый policy-check (ALLOW/ASK/BLOCK), Approval Engine — многошаговое человеческое согласование там, где ASK.

```text
AI → Tool Request → Policy/RBAC → Guardian → Approval Engine (если требуется) → Domain Command → Audit
```

## 5. Связь с Automation

Approval — это узел workflow (`13-AUTOMATION-ENGINE`, Process Designer): шаг `Request Approval` приостанавливает процесс до решения. Движок публикует события `approval.requested`, `approval.granted`, `approval.rejected` через общий Event Engine (`12-EVENT-ENGINE`).

## 6. Ключевые решения

1. Approval Engine — общий слой Core/Automation, а не часть отдельного модуля.
2. Действие под политикой не исполняется без всех required-решений.
3. Решения неизменяемы и попадают в audit.
4. AI может инициировать, но не обходить согласование.
5. Approval интегрирован с Automation Engine и Event Engine.

Связанные документы: `ADR-017`, `10-PERMISSIONS.md`, `13-AUTOMATION-ENGINE.md`, `12-EVENT-ENGINE.md`, `101-AI-AGENT-FRAMEWORK.md`.
