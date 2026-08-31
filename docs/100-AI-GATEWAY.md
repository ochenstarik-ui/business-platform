# AI Gateway и модель BYOAI

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

AI Gateway — единый внутренний слой платформы для работы с любыми моделями искусственного интеллекта. Ни один бизнес-модуль не обращается к OpenAI, Anthropic, Ollama или другому провайдеру напрямую: все вызовы проходят через Gateway, который скрывает различия провайдеров, применяет маршрутизацию, лимиты, политики приватности и учёт использования.

Рабочее название всей AI-концепции в исходных материалах — «Крона». Название продукта остаётся **Business Platform** (см. `architecture-decisions.yaml`, `branding.product_name`); «Крона» используется только как внутренний кодовый термин.

## 1. Основной принцип: BYOAI

Платформа не перепродаёт токены и не привязана к одному поставщику ИИ. Базовая модель поставки — **BYOAI (Bring Your Own AI)**:

- клиент оплачивает лицензию платформы и подписку на функциональные модули;
- вычислительный ИИ клиент подключает самостоятельно;
- inference оплачивается клиентом напрямую выбранному провайдеру.

Это разделяет две независимые статьи стоимости: программный продукт (лицензия платформы) и AI inference (расходы провайдера). Лицензирование модулей полностью отделено от AI Gateway (см. `45-LICENSING.md`): licensing server никогда не получает AI-ключи клиента.

Архитектурный принцип:

> Платформа предоставляет бизнес-логику, агентов, память, инструменты, workflows, автоматизацию и оркестрацию. Клиент выбирает вычислительный ИИ. LLM — сменный вычислительный двигатель, а не источник бизнес-ценности.

Возможные будущие тарифы (не входят в baseline, фиксируются как резерв):

- **BYOAI** — базовый, приоритетный режим первой версии;
- **Managed AI** — платформа предоставляет собственный управляемый AI-pool с лимитами;
- **Enterprise Local** — полностью локальный закрытый AI-контур.

## 2. Место в архитектуре

AI Gateway — платформенный механизм уровня Automation/Integration, а не отдельный бизнес-модуль. Он встроен в модульный монолит (`03-ARCHITECTURE-OVERVIEW.md`, `34-MODULE-SYSTEM.md`) и реализован на общем стеке: Node.js + TypeScript, PostgreSQL + pgvector, Redis, BullMQ для фоновых вызовов (`38-BACKGROUND-JOBS.md`).

```text
БИЗНЕС-МОДУЛИ (Marketing, Analytics, CRM, Finance, ...)
        │
        ▼
BUSINESS ORCHESTRATOR            ← 101-AI-AGENT-FRAMEWORK
        │
        ▼
AI GATEWAY                       ← этот документ
        │
        ├── Provider Adapters (OpenAI, Anthropic, OpenRouter, xAI, Google, Ollama, NVIDIA NIM, OpenAI-compatible)
        ├── Capability Registry
        ├── Router (manual / AUTO / privacy / fallback)
        ├── Health Monitor
        ├── Usage & Budget Accounting
        └── Secret Store (client-side credentials)
```

Единый внутренний вызов не зависит от конкретной модели:

```text
ai.generate(
    task,
    agent,
    project,
    required_capabilities,
    routing_policy
)
```

Бизнес-модуль объявляет требования к возможностям, а не имя модели. Формулировки, жёстко привязывающие критичную функцию к одному провайдеру, запрещены архитектурно (см. §11).

## 3. Провайдер не равен агенту

Провайдер (LLM) и агент — разные сущности. Агент — это роль платформы (`business-analyst`, `business-marketer`, `reviewer`), собранная из System Prompt, Project Context, памяти, skills, tools, permissions, workflows и политик. LLM подставляется под агента и заменяется без изменения его сущности. Полное описание — `101-AI-AGENT-FRAMEWORK.md`.

```text
Claude ≠ Бизнес-аналитик
GPT    ≠ Бизнес-маркетолог
Qwen   ≠ SEO-агент
```

Сегодня агент работает через Claude, завтра — через GPT, затем через локальную модель. Бизнес-память при замене модели не теряется, потому что принадлежит платформе, а не провайдеру.

## 4. Типы AI-ресурсов (Agent Runtime Registry)

Платформа не пытается подключать все AI-продукты одинаково. Registry различает типы ресурсов:

| Тип | Назначение |
|---|---|
| `LLM_PROVIDER` | облачная LLM (OpenAI, Anthropic, OpenRouter, xAI, Google) |
| `LOCAL_INFERENCE` | локальный inference (Ollama, NVIDIA NIM, другой self-hosted) |
| `EXTERNAL_AGENT_RUNTIME` | внешняя агентная/coding-среда (OpenCode, Antigravity, CLI-агенты) |
| `TOOL_PROVIDER` | поставщик инструментов (в т.ч. MCP-серверы) |
| `EMBEDDING_PROVIDER` | генерация эмбеддингов |
| `IMAGE_PROVIDER` | генерация изображений |
| `AUDIO_PROVIDER` | транскрипция / TTS |

Список провайдеров не ограничивается текущими поставщиками: новый ресурс добавляется конфигурацией, без выпуска новой версии платформы (см. §10).

## 5. Provider Adapters

Каждый тип провайдера подключается через адаптер с единым интерфейсом:

```text
connect()
health()
list_models()
capabilities()
chat()
stream()
tools()
embeddings()
usage()
```

- Для провайдеров с OpenAI-совместимым API используется универсальный **OpenAI-compatible** адаптер. Добавление такого провайдера сводится к `provider_type`, `base_url`, `api_key`, `model`, `capabilities`. Это существенно снижает стоимость поддержки интеграций.
- Для отличающихся API (Anthropic и др.) используются отдельные адаптеры.
- AI Gateway расширяется через **Provider Plugins**: enterprise-разработчики и сообщество могут добавлять собственные адаптеры, реализовав интерфейс выше.

Пример конфигурации провайдера:

```text
Тип: OpenAI-compatible
Base URL: https://...
API Key: ********
Model: ...
```

```text
Тип: Ollama
Base URL: http://ollama:11434
API Key: optional
```

## 6. Capability Registry

Платформа не считает модели одинаковыми. Для каждой модели фиксируется профиль возможностей:

```yaml
provider: ollama
model: qwen
capabilities:
  text: true
  streaming: true
  vision: false
  tools: true
  structured_output: true
  reasoning: true
  coding: true
  embeddings: false
  image_generation: false
context_window: detected
```

Набор возможностей: text, reasoning, coding, vision, image_generation, embeddings, tool_calling, structured_output, json, streaming, long_context, web_search, audio, transcription, tts. Router выбирает модель по требуемым возможностям задачи.

## 7. Маршрутизация (Router)

Router выбирает модель под задачу. Поддерживаются режимы:

- **Manual** — модель назначается агенту вручную (основная + резерв).
- **AUTO** — оркестратор сам подбирает модель по типу задачи и требуемым возможностям. Рекомендуется большинству клиентов.
- **Privacy Routing** — жёсткие правила по чувствительности данных.
- **Fallback** — переключение на резерв при недоступности основной модели.

Пример ручного назначения:

```text
Бизнес-аналитик   основная: Claude          резерв: GPT
Бизнес-маркетолог основная: GPT             резерв: Claude
SEO               основная: Gemini          резерв: OpenRouter Auto
Кодер             основная: Qwen Coder local резерв: Claude
Reviewer          основная: независимая сильная модель
Фоновые задачи    основная: локальная быстрая модель
```

Пример логики AUTO:

```text
простая классификация      → быстрая дешёвая локальная модель
суммаризация               → локальная модель
анализ множества документов → модель с большим контекстом
сложная бизнес-аналитика    → reasoning model
маркетинговая стратегия     → сильная reasoning/writing model
создание кода               → coder model
проверка кода               → независимая reviewer model
```

### 7.1. Quality Profiles

Кроме стоимости, Router учитывает качество через профиль, назначаемый агенту или модулю:

```text
FAST · BALANCED · BEST_QUALITY · LOCAL_ONLY · CHEAPEST · CUSTOM
```

## 8. Privacy Routing

Клиент задаёт правила отправки данных по категориям. Router обязан их соблюдать:

```text
Конфиденциальные данные       → LOCAL ONLY
Финансовые документы          → LOCAL ONLY
Маркетинг                     → CLOUD ALLOWED
Публичный анализ конкурентов  → CLOUD ALLOWED
Код                           → LOCAL PREFERRED
```

Три режима работы платформы:

- **Полностью локальный** — платформа + Ollama/NVIDIA NIM + локальные модели; бизнес-данные не покидают инфраструктуру клиента. Согласуется с Local Node (`86-BUSINESS-PLATFORM-LOCAL-NODE.md`).
- **Облачный** — платформа + облачные провайдеры.
- **Гибридный** — простые и конфиденциальные задачи локально, сложная аналитика в облаке, код на coder-модели, fallback на разрешённый провайдер. Основной продвинутый сценарий.

Для крупного клиента возможен полностью закрытый контур: интернет к LLM выключен, модели, база, файлы, vector store и инструменты — локальные.

## 9. Fallback и Health Monitoring

Health Monitor непрерывно контролирует доступность, latency, ошибки, rate limits, timeouts и доступность конкретных моделей. Статусы:

```text
ONLINE · DEGRADED · RATE_LIMITED · OFFLINE · AUTH_ERROR · UNKNOWN
```

При недоступности основной модели Router переключается на резерв с учётом capabilities, стоимости, приватности, приоритета клиента и допустимости облачного вызова:

```text
Qwen Local  → (unavailable) Claude → (rate limited) OpenRouter Auto
```

Сценарий «AI недоступен» (лицензия активна, но у провайдера нет баланса): показать проблему, попробовать разрешённый fallback, предложить другую подключённую модель и **не блокировать** остальные не-AI функции приложения.

## 10. Настройки, проверка подключения и обновление моделей

Раздел **Настройки → Искусственный интеллект**: Провайдеры, Модели, Агентные среды, Маршрутизация, Fallback, Лимиты, Использование, Безопасность, Проверка подключения.

После добавления провайдера пользователь запускает **Проверить подключение**. Система проверяет endpoint, авторизацию, список моделей, chat, streaming, structured output, tool calling, vision, embeddings и лимиты, после чего создаёт профиль возможностей модели (§6).

Новая модель или новый OpenAI-compatible провайдер добавляется администратором через Model Registry (`Name`, `Base URL`, `API Key`, `Model ID`, `Capabilities`) **без выпуска новой версии платформы**.

## 11. Usage Accounting и Budget Limits

Даже в BYOAI платформа считает использование — не для перепродажи токенов, а для аналитики клиента. Учитываются provider, model, agent, project, calls, input/output tokens, estimated cost (если известна), latency, failures, fallback count.

Пример бюджетных лимитов:

```text
Облачный AI       не более $50 / месяц
Business Analyst  не более $20 / месяц
Local             без ограничения
```

При достижении лимита: предупреждение, переключение на local, ASK или блокировка облачных вызовов. Учёт денежных величин ведётся по правилу `07-DATABASE-ARCHITECTURE.md` §2.5 (целые минорные единицы + код валюты), дробные типы для денежных полей запрещены.

## 12. Secret Store и безопасность

AI-credentials хранятся только на стороне клиента и никогда не передаются licensing server (см. `09-SECURITY-ARCHITECTURE.md`). Ключи запрещено хранить в prompt, Markdown, Project Memory, открытых логах, командной строке, frontend localStorage и на licensing server.

Требуется отдельный Secret Store с: encryption at rest, защищённой передачей, разграничением доступа, secret rotation, audit log, скрытием секретов в UI и запретом попадания секретов в LLM context.

## 13. Vendor lock-in запрещён архитектурно

Критичные функции нельзя строить так, чтобы они работали только с одним провайдером. Если функция требует специфической возможности, она объявляет capability, а Router ищет любую подходящую модель:

```text
requires:
  - vision
  - tool_calling
  - structured_output
```

Все знания о бизнесе (Project Context, Memory, Skills, Workflows, History, Evidence, Files, Analytics, Agent Roles, Permissions, Decisions) принадлежат платформе, а не провайдеру LLM. Замена модели не приводит к потере бизнес-памяти.

## 14. Ключевые решения

1. Все обращения к моделям идут только через AI Gateway.
2. Базовый режим поставки — BYOAI; inference оплачивает клиент.
3. Лицензирование модулей отделено от AI Gateway; licensing server не получает AI-ключи.
4. Агент не равен LLM; бизнес-логика агента принадлежит платформе.
5. Поддерживаются локальные, облачные и внешние агентные ресурсы через Agent Runtime Registry.
6. OpenAI-compatible используется как универсальный адаптер; отличающиеся API — отдельными адаптерами; Gateway расширяем через Provider Plugins.
7. Capability Registry описывает возможности моделей; Router выбирает модель по требованиям задачи.
8. Поддерживаются manual/AUTO/privacy/fallback маршрутизация и Quality Profiles.
9. Privacy Routing и полностью локальный режим ограничивают отправку конфиденциальных данных.
10. AI-credentials хранятся только у клиента в отдельном Secret Store.
11. Новые модели и провайдеры добавляются конфигурацией без выпуска новой версии платформы.
12. Vendor lock-in запрещён: критичные функции объявляют capabilities, а не имя провайдера.

Связанные документы: `101-AI-AGENT-FRAMEWORK.md`, `102-AI-BUSINESS-TEAM.md`, `45-LICENSING.md`, `09-SECURITY-ARCHITECTURE.md`, `15-INTEGRATION-ARCHITECTURE.md`, `38-BACKGROUND-JOBS.md`, `adr/ADR-016-ai-gateway-byoai.md`.
