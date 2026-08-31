# Agent Framework и Business Orchestrator

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

Agent Framework описывает, как платформа собирает ИИ-агентов, координирует их работу и отделяет их от вычислительной модели. Документ дополняет `100-AI-GATEWAY.md` (слой моделей) и служит основой для доменных агентных модулей, первым из которых является `102-AI-BUSINESS-TEAM.md`.

## 1. Агент как сущность платформы

Агент — это роль, принадлежащая платформе, а не обёртка вокруг конкретной LLM. Агент собирается из компонентов, которые остаются в платформе при любой замене модели:

```text
Агент
 ├── System Prompt / Role
 ├── Project Context
 ├── Memory (policy)
 ├── Skills
 ├── Tools
 ├── Permissions
 ├── Workflows
 └── Policies (evidence, quality)
        │
        ▼
       LLM (подставляется AI Gateway)
```

LLM выбирается отдельно (manual или AUTO, см. `100-AI-GATEWAY.md` §7) и заменяется без изменения сущности агента.

## 2. Business Orchestrator

Business Orchestrator — центральный координатор между пользователем/модулем и агентами. Он отвечает за:

- выбор агента под запрос;
- выбор модели через AI Gateway;
- декомпозицию цели на задачи;
- управление зависимостями задач;
- retries и fallback;
- изоляцию контекста между проектами;
- review и permissions;
- финальную сборку результата.

```text
ПОЛЬЗОВАТЕЛЬ / МОДУЛЬ
        │
        ▼
BUSINESS ORCHESTRATOR
        ├── доменные агенты (analyst, marketer, seo, coder, ...)
        ├── Guardian
        ├── Reviewer
        ├── Project Decomposer
        └── системные workers
              │
              ▼
        AI GATEWAY → модель
```

## 3. Project Decomposer

Project Decomposer — системная часть оркестратора. Он превращает цель в управляемый набор задач:

```text
Goal → SPEC → Tickets → Dependencies → Workers → Review → Result
```

Пример декомпозиции цели «запустить рекламную кампанию нового продукта»: анализ рынка → анализ конкурентов → диапазон цен → оффер и стратегия → тексты → баннеры → review → permissions → публикация. Каждый шаг выполняет профильный агент или worker.

## 4. Task Engine

Любая значимая работа оформляется задачей. Task Engine согласован с общей моделью задач платформы (`30-TASKS-PROJECTS.md`).

```text
TASK-7821
project:      sushi
type:         competitor_analysis
assigned_to:  business-analyst
priority:     high
status:       running
dependencies: []
evidence:     []
artifacts:    []
result:       null
```

Статусы: `queued`, `running`, `waiting`, `blocked`, `review`, `completed`, `failed`, `cancelled`.

## 5. Project Context и память

Каждый проект — постоянный цифровой контекст бизнеса. Память проекта структурирована и разделяет подтверждённые владельцем решения от автоматически найденных данных:

```text
Project Memory
 ├── OWNER_FACTS
 ├── BUSINESS_FACTS
 ├── DECISIONS
 ├── STRATEGY
 ├── EXTERNAL_EVIDENCE
 ├── ANALYTIC_FINDINGS
 ├── LEARNED_CANDIDATES
 └── HISTORY
```

Векторная память реализуется на PostgreSQL + pgvector (первый вариант, согласуется с ADR-001). Смешивать подтверждённые решения владельца с автоматически собранными данными запрещено.

## 6. Project Isolation

Контекст проектов полностью изолирован. Каждый проект имеет отдельные memory, files, integrations, tools, credentials, AI policies, conversations и analytics. Агент проекта A не получает данные проекта B без явного разрешения. Изоляция опирается на multitenancy платформы (`08-MULTITENANCY.md`).

## 7. Инструменты и Tool Registry

LLM сама по себе не является полноценным бизнес-помощником — агенту нужны инструменты, предоставляемые независимо от выбранной модели.

```text
Tool Registry
 ├── Native Connectors   (Web, CRM, Analytics, Files, Database, SEO tools)
 ├── MCP Servers         (стандартный способ подключения инструментов и сервисов)
 ├── Internal APIs
 └── External APIs
```

MCP (Model Context Protocol) поддерживается как один из стандартных способов подключения инструментов; он не является единственным. Каналы и коннекторы платформ (VK, Telegram, MAX, WhatsApp и др.) подключаются через Connector API (`15-INTEGRATION-ARCHITECTURE.md`, детально — `102-AI-BUSINESS-TEAM.md`). Агент получает только разрешённые ему инструменты.

## 8. Внешние агентные среды

Некоторые продукты — не просто LLM-провайдеры, а полноценные агентные/coding runtimes (OpenCode, Antigravity, CLI-агенты). Они подключаются отдельным типом `EXTERNAL_AGENT_RUNTIME` (см. `100-AI-GATEWAY.md` §4) через собственный адаптер, если у продукта есть подходящий API, CLI или SDK. Это согласуется с операционной моделью агентов пилота (`pilot1/PILOT-1-AGENT-OPERATING-MODEL.md`) и составом агентов проекта (`../agents/roster.yaml`).

## 9. Permissions

Каждый модуль выдаёт агентам только необходимые возможности; права опираются на общую модель прав платформы (`10-PERMISSIONS.md`).

```text
Marketing Agent:  READ project, READ analytics, READ media, WRITE drafts, PUBLISH if allowed
Finance Agent:    READ finance, NO social publishing
Website Builder:  READ brand, READ products, WRITE website workspace, NO finance access
```

## 10. Guardian

Guardian проверяет потенциально опасные действия **независимо от выбранной LLM**. Безопасность не должна зависеть от того, насколько хорошо конкретная модель выполнила prompt.

```text
Agent: Изменить цену товара.                    Guardian: ASK
Agent: Опубликовать утверждённый плановый пост.  Guardian: ALLOW
```

Правила approval настраиваются владельцем (обычный контент — AUTO ALLOW, коммерческие/финансовые изменения — ASK/BLOCK).

## 11. Reviewer и evidence

- **Независимый Reviewer.** Для критичных задач используется модель, отличная от основной (например, Coder: Qwen, Reviewer: Claude), чтобы снизить самоподтверждение одной модели.
- **Evidence policy.** Каждый значимый факт имеет источник, дату сбора, уровень уверенности и агента-сборщика. Система различает факт, гипотезу, вывод, рекомендацию и прогноз. Детальная модель — `102-AI-BUSINESS-TEAM.md` §Evidence.

## 12. Ключевые решения

1. Агент — сущность платформы, LLM подставляется и заменяется без потери сущности.
2. Business Orchestrator координирует выбор агента и модели, декомпозицию, retries, fallback, review и permissions.
3. Project Decomposer и Task Engine превращают цели в управляемые задачи; Task Engine согласован с `30-TASKS-PROJECTS.md`.
4. Project Context изолирован между проектами; векторная память — PostgreSQL + pgvector.
5. Инструменты отделены от LLM; MCP — один из способов подключения, не единственный.
6. Внешние агентные среды подключаются типом `EXTERNAL_AGENT_RUNTIME`.
7. Guardian работает независимо от выбранной модели.
8. Reviewer предпочтительно использует другую модель; каждый значимый факт имеет источник.

Связанные документы: `100-AI-GATEWAY.md`, `102-AI-BUSINESS-TEAM.md`, `30-TASKS-PROJECTS.md`, `10-PERMISSIONS.md`, `08-MULTITENANCY.md`, `15-INTEGRATION-ARCHITECTURE.md`, `adr/ADR-016-ai-gateway-byoai.md`.
