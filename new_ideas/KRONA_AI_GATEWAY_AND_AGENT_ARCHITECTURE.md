# Бизнес экосистема «Крона»
## AI Gateway, подключаемые ИИ и агентная архитектура

**Статус:** концепция и целевая архитектура  
**Назначение:** зафиксировать модель подключения ИИ к «Кроне», взаимодействие ИИ с платными модулями, агентами, инструментами и сервером клиента.  
**Связанные модули:** Маркетинг и аналитика, SEO, Создание сайтов, CRM, Финансы, Документы и будущие AI-модули.

---

# 1. Основная идея

«Крона» должна быть независима от одного конкретного поставщика искусственного интеллекта.

Программа устанавливается на сервер клиента. Клиент оплачивает лицензию «Кроны» и ежемесячную подписку на необходимые функциональные модули.

При этом сам ИИ клиент может подключать самостоятельно.

Архитектурный принцип:

> **Крона предоставляет бизнес-логику, агентов, память, инструменты, workflows, автоматизацию и оркестрацию. Клиент выбирает вычислительный ИИ.**

Рабочее название модели:

**BYOAI — Bring Your Own AI.**

---

# 2. Бизнес-модель

Пример лицензии:

```text
Бизнес экосистема «Крона»

Ядро                         АКТИВНО
Маркетинг и аналитика        АКТИВНО
Создание сайтов              АКТИВНО
CRM                          НЕ ПОДКЛЮЧЕНО
Финансы                      НЕ ПОДКЛЮЧЕНО
Документооборот AI           НЕ ПОДКЛЮЧЕНО
Склад                        НЕ ПОДКЛЮЧЕНО
HR                           НЕ ПОДКЛЮЧЕНО
```

Клиент платит «Кроне» за доступ к модулям.

Расходы на сторонний ИИ при BYOAI-модели оплачиваются клиентом непосредственно выбранному AI-провайдеру.

Это разделяет:

1. стоимость программного продукта;
2. стоимость AI inference.

---

# 3. Что продаёт «Крона»

«Крона» продаёт не токены и не доступ к одной LLM.

Она предоставляет:

- бизнес-приложение;
- Business Orchestrator;
- специализированных агентов;
- Project Context;
- долговременную память;
- skills;
- workflows;
- инструменты;
- интеграции;
- автоматизацию;
- Task Engine;
- permissions;
- Guardian;
- Reviewer;
- Project Decomposer;
- отчёты;
- dashboards;
- работу платных бизнес-модулей.

LLM является сменным вычислительным двигателем.

---

# 4. Провайдер не равен агенту

Критически важный принцип:

```text
Claude ≠ Бизнес-аналитик
GPT ≠ Бизнес-маркетолог
Qwen ≠ SEO-агент
```

Правильная модель:

```text
Бизнес-аналитик
       │
       ├── System Prompt
       ├── Project Context
       ├── Memory
       ├── Skills
       ├── Tools
       ├── Permissions
       ├── Workflows
       └── Policies
              │
              ▼
             LLM
```

LLM можно заменить без изменения сущности агента.

Сегодня агент может работать через Claude, завтра через GPT, затем через Qwen или локальную модель.

---

# 5. Поддерживаемые типы ИИ

Архитектура должна позволять подключать:

- OpenAI API;
- Anthropic API;
- OpenRouter;
- xAI / Grok;
- Google AI;
- Ollama;
- NVIDIA NIM;
- OpenAI-compatible endpoints;
- другие облачные LLM;
- локальные LLM;
- custom endpoints;
- внешние агентные runtimes.

Список не должен быть жёстко ограничен текущими поставщиками.

---

# 6. Настройки ИИ в интерфейсе

Раздел:

**Настройки → Искусственный интеллект**

Подразделы:

1. Провайдеры
2. Модели
3. Агентные среды
4. Маршрутизация
5. Fallback
6. Лимиты
7. Использование
8. Безопасность
9. Проверка подключения

Пример:

```text
ИИ-провайдеры

OpenRouter          ● работает
Ollama              ● работает
NVIDIA NIM          ○ не настроен
OpenAI              ○ не настроен
Anthropic           ○ не настроен
xAI                 ○ не настроен
Custom Endpoint     ○ не настроен
```

---

# 7. Подключение провайдера

Пример OpenAI:

```text
Тип: OpenAI
API Key: ********
Organization: optional
```

Пример OpenRouter:

```text
Тип: OpenRouter
API Key: ********
```

Пример Ollama:

```text
Тип: Ollama
Base URL: http://ollama:11434
API Key: optional
```

Пример NVIDIA NIM:

```text
Тип: NVIDIA NIM
Base URL: http://nvidia-nim:8000/v1
API Key: optional/local
```

Пример Custom:

```text
Тип: OpenAI-compatible
Base URL: https://...
API Key: ********
```

---

# 8. AI Gateway

Вся работа с моделями должна идти через единый внутренний слой:

**AI Gateway**

Ни один бизнес-модуль не должен напрямую обращаться к OpenAI, Claude, Ollama или другому провайдеру.

```text
КРОНА
  │
  ▼
BUSINESS ORCHESTRATOR
  │
  ▼
AI GATEWAY
  │
  ├── OpenAI Adapter
  ├── Anthropic Adapter
  ├── OpenRouter Adapter
  ├── xAI Adapter
  ├── Google Adapter
  ├── Ollama Adapter
  ├── NVIDIA NIM Adapter
  └── OpenAI-Compatible Adapter
```

---

# 9. Пример структуры backend

```text
/krona
  /ai
    /gateway
    /providers
      openai.py
      anthropic.py
      openrouter.py
      xai.py
      google.py
      ollama.py
      nvidia_nim.py
      openai_compatible.py

    /routing
    /capabilities
    /health
    /usage
    /fallback
    /limits
    /secrets
```

Внутренний вызов должен выглядеть примерно как абстракция:

```text
ai.generate(
    task,
    agent,
    project,
    required_capabilities,
    routing_policy
)
```

Бизнес-модуль не должен знать API конкретной модели.

---

# 10. OpenAI-compatible слой

Отдельный универсальный адаптер особенно важен.

Многие современные локальные и облачные inference-сервисы предоставляют API, совместимый или частично совместимый с OpenAI API.

Поэтому добавление нового провайдера часто должно сводиться к:

```text
provider_type
base_url
api_key
model
capabilities
```

Это существенно уменьшит стоимость поддержки интеграций.

---

# 11. Несколько провайдеров одновременно

Клиент должен иметь возможность подключить несколько AI-систем.

Пример:

```text
Provider 1
Ollama
Status: Online

Provider 2
OpenRouter
Status: Online

Provider 3
OpenAI
Status: Online

Provider 4
NVIDIA NIM
Status: Online
```

После этого разные агенты могут работать на разных моделях.

---

# 12. Назначение моделей агентам

Пример:

```text
Бизнес-аналитик
Основная: Claude
Резерв: GPT

Бизнес-маркетолог
Основная: GPT
Резерв: Claude

SEO
Основная: Gemini
Резерв: OpenRouter Auto

Кодер
Основная: Qwen Coder Local
Резерв: Claude

Reviewer
Основная: другая сильная модель

Фоновые задачи
Основная: локальная быстрая модель
```

---

# 13. AUTO Routing

Для большинства клиентов рекомендуется автоматический режим.

Пользователь включает:

**Автоматически выбирать подходящий ИИ**

Тогда оркестратор самостоятельно определяет модель.

Пример:

```text
простая классификация
→ быстрая дешёвая локальная модель

суммаризация
→ локальная модель

анализ большого количества документов
→ модель с большим контекстом

сложная бизнес-аналитика
→ reasoning model

маркетинговая стратегия
→ сильная reasoning/writing model

SEO
→ подходящая search/reasoning model

создание кода
→ coder model

проверка кода
→ независимая reviewer model
```

---

# 14. Capability Registry

«Крона» не должна считать все модели одинаковыми.

Для каждой модели фиксируются capabilities.

Пример:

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
context_window: unknown_or_detected
```

Возможные capabilities:

- text;
- reasoning;
- coding;
- vision;
- image generation;
- embeddings;
- tool calling;
- structured output;
- JSON;
- streaming;
- long context;
- web/search;
- audio;
- transcription;
- TTS.

Router выбирает модель по требованиям задачи.

---

# 15. Проверка подключения

После добавления провайдера пользователь нажимает:

**Проверить подключение**

Система проверяет:

```text
✓ endpoint доступен
✓ авторизация
✓ список моделей
✓ обычный chat
✓ streaming
✓ structured output
✓ tool calling
✓ vision
✓ embeddings
✓ лимиты
```

После проверки создаётся профиль возможностей модели.

---

# 16. Health Monitoring

AI Gateway постоянно контролирует:

- доступность провайдера;
- latency;
- ошибки;
- rate limits;
- timeouts;
- качество ответов;
- доступность конкретных моделей.

Статусы:

```text
ONLINE
DEGRADED
RATE_LIMITED
OFFLINE
AUTH_ERROR
UNKNOWN
```

---

# 17. Fallback

Если основная модель недоступна, система может автоматически использовать резерв.

Пример:

```text
Qwen Local
   ↓ unavailable
Claude
   ↓ rate limited
OpenRouter Auto
```

Fallback должен учитывать:

- capabilities;
- стоимость;
- приватность;
- приоритет клиента;
- допустимость облачного вызова.

---

# 18. Privacy Routing

Клиент должен иметь возможность установить правила:

```text
Конфиденциальные данные:
LOCAL ONLY

Финансовые документы:
LOCAL ONLY

Маркетинг:
CLOUD ALLOWED

Публичный анализ конкурентов:
CLOUD ALLOWED

Код:
LOCAL PREFERRED
```

Router обязан соблюдать эти ограничения.

---

# 19. Три режима работы

## 19.1. Полностью локальный

```text
Крона
+
Ollama / NVIDIA NIM / другой local inference
+
локальные модели
```

Преимущество — бизнес-данные могут не покидать инфраструктуру клиента.

## 19.2. Облачный

```text
Крона
+
OpenAI / Anthropic / OpenRouter / xAI / Google
```

## 19.3. Гибридный

```text
Простые задачи
→ Local AI

Конфиденциальные данные
→ Local AI

Сложная аналитика
→ Cloud AI

Код
→ Coder model

Fallback
→ другой разрешённый provider
```

Гибридный режим должен быть основным продвинутым сценарием.

---

# 20. Локальный AI-сервер

В enterprise/self-hosted установке возможна архитектура:

```text
Сервер клиента

Docker / Containers
├── Krona Backend
├── Krona Frontend
├── PostgreSQL
├── Redis
├── Object Storage
├── Hermes Hub
├── Ollama
└── NVIDIA NIM
```

Часть компонентов является опциональной.

---

# 21. Hermes Hub

Hermes Hub может стать внутренним агентным и multi-provider слоем между «Кроной» и моделями.

```text
Крона
  ↓
Business Orchestrator
  ↓
Hermes Hub
  ↓
Provider / Model Router
  ↓
Local + Cloud Models
```

Hermes Hub отвечает за:

- управление агентами;
- выбор моделей;
- fallback;
- распределение ролей;
- worker execution;
- retries;
- контроль состояния;
- multi-provider execution.

«Крона» остаётся бизнес-уровнем, Hermes Hub — агентно-инфраструктурным уровнем.

---

# 22. Инструменты отдельно от LLM

LLM сама по себе не является полноценным бизнес-помощником.

Агенту нужны tools.

```text
AGENT
  │
  ├── LLM
  │     ├── GPT
  │     ├── Claude
  │     ├── Qwen
  │     └── ...
  │
  └── TOOLS
        ├── Web Search
        ├── Website Crawler
        ├── VK
        ├── Telegram
        ├── MAX
        ├── WhatsApp
        ├── CRM
        ├── Analytics
        ├── Files
        ├── Database
        └── SEO Tools
```

Tools должны предоставляться независимо от выбранной модели.

---

# 23. MCP

MCP может использоваться как один из стандартных способов подключения инструментов и внешних сервисов.

В архитектуре необходимо предусмотреть:

```text
Tool Registry
├── Native Connectors
├── MCP Servers
├── Internal APIs
└── External APIs
```

Агент получает только разрешённые ему инструменты.

---

# 24. Внешние агентные среды

Некоторые продукты являются не просто LLM-провайдерами, а полноценными агентными/coding runtime.

К ним могут относиться:

- OpenCode;
- Antigravity;
- другие coding agents;
- CLI-агенты;
- внешние автономные runtimes.

Их следует подключать отдельным типом:

**External Agent Runtime**

```text
Business Orchestrator
       │
       ├── LLM Provider
       │
       └── External Agent Runtime
              ├── OpenCode
              ├── Antigravity
              └── другие
```

Для каждого такого runtime потребуется отдельный adapter, если у продукта есть подходящий API, CLI, SDK или другой официальный интерфейс автоматизации.

---

# 25. Agent Runtime Registry

Система должна различать:

```text
LLM_PROVIDER
LOCAL_INFERENCE
EXTERNAL_AGENT_RUNTIME
TOOL_PROVIDER
EMBEDDING_PROVIDER
IMAGE_PROVIDER
AUDIO_PROVIDER
```

Это позволит не пытаться подключать все AI-продукты одинаковым способом.

---

# 26. Бизнес-аналитик

`business-analyst` остаётся агентом «Кроны».

Он содержит:

- роль;
- инструкции;
- memory policy;
- аналитические skills;
- инструменты;
- permissions;
- workflows;
- evidence policy;
- quality policy.

Его LLM выбирается отдельно.

---

# 27. Бизнес-маркетолог

`business-marketer` содержит:

- роль;
- маркетинговую стратегию;
- project context;
- skills;
- tone of voice;
- media rules;
- platform rules;
- permissions;
- workflows.

Пример структуры:

```text
business-marketer/
├── ROLE.md
├── SYSTEM.md
├── skills/
│   ├── competitor-analysis/
│   ├── vk-content/
│   ├── telegram-content/
│   ├── max-content/
│   ├── seo/
│   ├── campaign-planning/
│   └── content-calendar/
├── tools/
├── permissions/
└── workflows/
```

---

# 28. SEO-агент

В будущем отдельный `seo-agent` может:

- анализировать сайт;
- собирать семантику;
- искать конкурентов;
- анализировать SERP;
- формировать структуру;
- готовить мета-теги;
- искать технические проблемы;
- ставить задачи Website Builder;
- отслеживать изменения позиций.

Он также не привязан к одной модели.

---

# 29. Модуль создания сайтов

Создание сайтов является отдельным платным модулем «Кроны».

Пользователь выбирает:

- проект;
- тип сайта;
- шаблон;
- стиль;
- бренд;
- необходимые страницы;
- каталог;
- интеграции.

После этого запускается workflow.

```text
Business Analyst
       ↓
анализ рынка и конкурентов

SEO Agent
       ↓
семантика и структура

Business Marketer
       ↓
позиционирование и тексты

Website Architect
       ↓
структура сайта

Coder / External Agent Runtime
       ↓
реализация

Reviewer
       ↓
проверка

SEO Reviewer
       ↓
SEO-проверка

User
       ↓
Preview → Approve → Publish
```

---

# 30. Шаблоны сайтов

Сайты желательно создавать не полностью с нуля.

Нужен Template Registry:

```text
Restaurant
E-commerce
Services
Landing
Corporate
Portfolio
Booking
Marketplace
```

Шаблон предоставляет:

- базовую структуру;
- компоненты;
- responsive design;
- SEO foundation;
- accessibility foundation;
- интеграционные точки.

ИИ адаптирует шаблон под конкретный проект.

---

# 31. Независимый Reviewer

Для критичных задач желательно использовать модель, отличную от основной.

Пример:

```text
Coder:
Qwen Coder

Reviewer:
Claude

или

Analyst:
Claude

Reviewer:
GPT
```

Это уменьшает вероятность самоподтверждения одной и той же модели.

---

# 32. Лицензирование модулей

Лицензирование «Кроны» должно быть полностью отделено от AI Gateway.

```text
KRONA LICENSE SERVER
       │
       ▼
installation_id
subscription
enabled_modules
license_status
version_policy
```

AI provider credentials не должны передаваться серверу лицензирования.

---

# 33. Пример лицензии

```text
Core
ACTIVE

Marketing & Analytics
ACTIVE

Website Builder
ACTIVE

CRM
INACTIVE

Finance
INACTIVE
```

Если подписка модуля закончилась:

```text
модуль блокируется
```

При этом пользовательские API keys остаются собственностью клиента.

---

# 34. Ситуация: AI недоступен

Возможен сценарий:

```text
Лицензия Кроны:
ACTIVE

OpenAI:
NO BALANCE
```

Тогда «Крона» должна:

1. показать проблему;
2. попробовать разрешённый fallback;
3. предложить другую подключённую модель;
4. не блокировать остальные не-AI функции приложения.

---

# 35. Secret Store

API credentials должны храниться на сервере клиента.

Нельзя хранить ключи:

- в prompt;
- в Markdown;
- в Project Memory;
- в открытых логах;
- в командной строке;
- в frontend localStorage;
- на нашем licensing server.

Нужен отдельный Secret Store.

---

# 36. Шифрование

Следует предусмотреть:

- encryption at rest;
- защищённую передачу;
- разграничение доступа;
- secret rotation;
- audit log;
- скрытие секретов в UI;
- запрет попадания секретов в LLM context.

---

# 37. Project Isolation

Каждый проект имеет отдельные:

- memory;
- files;
- integrations;
- tools;
- credentials;
- AI policies;
- conversations;
- analytics.

Агент проекта A не должен получать данные проекта B без явного разрешения.

---

# 38. Module Permissions

Каждый модуль предоставляет агентам только необходимые возможности.

Пример:

```text
Marketing Agent:
READ project
READ analytics
READ media
WRITE drafts
PUBLISH if allowed

Finance Agent:
READ finance
NO social publishing

Website Builder:
READ brand
READ products
WRITE website workspace
NO finance access
```

---

# 39. Guardian

Guardian проверяет действия независимо от выбранной LLM.

Это важно: безопасность не должна зависеть от того, насколько хорошо конкретная модель выполняет prompt.

Пример:

```text
Agent:
Изменить цену товара.

Guardian:
ASK
```

или:

```text
Agent:
Опубликовать утверждённый плановый пост.

Guardian:
ALLOW
```

---

# 40. Usage Accounting

Даже в BYOAI-модели «Крона» должна считать использование.

Не для перепродажи токенов, а для аналитики клиента.

Показывать:

- provider;
- model;
- agent;
- project;
- calls;
- input tokens;
- output tokens;
- estimated cost, если известна;
- latency;
- failures;
- fallback count.

---

# 41. AI Dashboard

Пример:

```text
ИИ за месяц

Business Analyst
1 284 вызова

Business Marketer
934 вызова

SEO
301 вызов

Coder
88 вызовов

Основной provider:
Ollama — 62%

Cloud:
OpenRouter — 38%

Ошибки:
0.7%

Fallback:
24 раза
```

---

# 42. Budget Limits

Клиент может установить:

```text
Облачный AI:
не более $50 / месяц

Business Analyst:
не более $20 / месяц

Local:
без ограничения
```

При достижении лимита:

- предупреждение;
- переключение на local;
- ASK;
- блокировка облачных вызовов.

---

# 43. Quality Profiles

Кроме стоимости, Router должен учитывать качество.

Профили:

```text
FAST
BALANCED
BEST_QUALITY
LOCAL_ONLY
CHEAPEST
CUSTOM
```

Пользователь может назначить профиль модулю или агенту.

---

# 44. Модель подписки

Первая версия:

## BYOAI

Клиент:

- покупает модули «Кроны»;
- самостоятельно подключает AI;
- самостоятельно оплачивает inference.

Преимущества:

- предсказуемая себестоимость «Кроны»;
- свобода выбора;
- локальные модели;
- enterprise privacy;
- отсутствие vendor lock-in.

---

# 45. Возможный будущий тариф KRONA AI

Позже можно добавить:

## KRONA AI

Пользователь не настраивает провайдеры.

«Крона» предоставляет собственный управляемый AI pool.

Тариф дороже и включает определённые лимиты.

Таким образом могут существовать:

```text
KRONA BYOAI
KRONA AI
KRONA ENTERPRISE LOCAL
```

Но первоначально приоритетным является BYOAI.

---

# 46. Лицензионный сервер и self-hosted

Поскольку приложение работает на сервере клиента, необходимо продумать:

- активацию установки;
- периодическую проверку подписки;
- grace period при отсутствии интернета;
- offline enterprise license;
- защиту от простого удаления проверки лицензии;
- обновление лицензий;
- отключение только неоплаченного модуля, а не уничтожение данных.

Данные клиента должны сохраняться даже после отключения подписки.

---

# 47. Данные при отключении модуля

Если подписка закончилась:

- данные не удаляются;
- отчёты не уничтожаются;
- настройки не теряются;
- credentials не отправляются нам;
- модуль становится read-only или disabled согласно тарифной политике.

После повторной оплаты работа продолжается.

---

# 48. Общая архитектура

```text
                 БИЗНЕС ЭКОСИСТЕМА «КРОНА»
                            │
          ┌─────────────────┼─────────────────┐
          │                 │                 │
   Маркетинг/Аналитика    Финансы            CRM
          │                 │                 │
          └─────────────────┼─────────────────┘
                            │
                   BUSINESS ORCHESTRATOR
                            │
       ┌────────────────────┼────────────────────┐
       │                    │                    │
 AGENT SYSTEM           AI GATEWAY             TOOLS
       │                    │                    │
 Analyst                OpenAI                 Web
 Marketer               Claude                 VK
 SEO                    OpenRouter              Telegram
 Coder                  Grok                   MAX
 Reviewer               Ollama                 CRM
 Guardian               NVIDIA NIM             Files
       │                    │                    │
       └────────────────────┼────────────────────┘
                            │
                     PROJECT CONTEXT
```

---

# 49. Поток выполнения задачи

Пример пользовательского запроса:

> Сделай анализ конкурентов и подготовь рекламную кампанию.

```text
User
 ↓
Krona Module
 ↓
Business Orchestrator
 ↓
Project Decomposer
 ↓
TASKS
 ├── Competitor Research
 ├── Website Analysis
 ├── Social Analysis
 ├── Business Analysis
 ├── Marketing Strategy
 ├── Content Creation
 └── Review
 ↓
Agent Router
 ↓
AI Gateway
 ↓
Appropriate Model
 ↓
Tools / Connectors
 ↓
Evidence
 ↓
Reviewer
 ↓
Guardian
 ↓
Result
```

---

# 50. Создание сайта через ИИ

Пример:

```text
User:
Создать сайт для проекта

 ↓

Krona Website Module

 ↓

Business Analyst
анализирует бизнес

 ↓

Competitor Researcher
анализирует сайты конкурентов

 ↓

SEO Agent
строит структуру и семантику

 ↓

Business Marketer
создаёт офферы и тексты

 ↓

Website Architect
выбирает шаблон и структуру

 ↓

Coder / External Agent
создаёт сайт

 ↓

Reviewer
проверяет код

 ↓

SEO Reviewer
проверяет SEO

 ↓

Preview

 ↓

User Approval

 ↓

Publish
```

---

# 51. Принцип независимости от модели

Все знания о бизнесе должны принадлежать «Кроне», а не провайдеру LLM.

В «Кроне» остаются:

- Project Context;
- Memory;
- Skills;
- Workflows;
- History;
- Evidence;
- Files;
- Analytics;
- Agent Roles;
- Permissions;
- Decisions.

Поэтому замена модели не должна приводить к потере бизнес-памяти.

---

# 52. Vendor Lock-in запрещён архитектурно

Нельзя строить критичные функции так, чтобы они работали только с одним провайдером.

Если функция требует специфической возможности, она должна объявлять capability:

```text
requires:
- vision
- tool_calling
- structured_output
```

Router ищет любую подходящую модель.

---

# 53. Возможность полностью собственного ИИ

Для крупного клиента должна существовать схема:

```text
Интернет к LLM:
OFF

Крона:
LOCAL

Models:
LOCAL

Database:
LOCAL

Files:
LOCAL

Vector Store:
LOCAL

Tools:
LOCAL/controlled
```

Это потенциально важный enterprise-сценарий.

---

# 54. Обновление моделей без обновления «Кроны»

Model Registry должен позволять добавлять новые модели конфигурацией.

Например, появился новый OpenAI-compatible provider.

Администратор добавляет:

```text
Name
Base URL
API Key
Model ID
Capabilities
```

Без необходимости выпускать новую версию всего приложения.

---

# 55. Provider Plugins

В дальнейшем AI Gateway желательно сделать расширяемым.

```text
AI Provider Plugin Interface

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

Это позволит сообществу или enterprise-разработчикам добавлять собственные интеграции.

---

# 56. Agent Marketplace / Skill Marketplace — будущая возможность

Поскольку агенты отделены от моделей, в будущем возможно создание каталога:

- агентов;
- skills;
- workflows;
- интеграций;
- шаблонов сайтов;
- отраслевых аналитических пакетов.

Например:

```text
Ресторанный маркетолог
Стоматологический маркетолог
Маркетолог недвижимости
SEO для e-commerce
Аналитик маркетплейсов
```

Все они используют тот AI, который подключил клиент.

---

# 57. Отраслевые профили

При создании проекта «Крона» может определять отрасль и подключать дополнительные skills.

Пример:

```text
Ресторан
→ delivery analytics
→ menu analytics
→ local competitors
→ maps/reviews
→ food content

E-commerce
→ marketplace analytics
→ catalog SEO
→ conversion analysis
```

Это создаёт дополнительную ценность поверх самой LLM.

---

# 58. Почему это важно для бизнеса «Кроны»

Если продавать собственные AI-токены как обязательную часть продукта:

- себестоимость непредсказуема;
- нужно управлять лимитами;
- дорогие пользователи могут стать убыточными;
- появляется зависимость от одного поставщика.

BYOAI решает значительную часть этих проблем.

Основная коммерческая ценность переносится на:

- автоматизацию;
- специализированных агентов;
- отраслевые workflows;
- интеграции;
- аналитику;
- интерфейс;
- накопленную бизнес-память;
- координацию моделей.

---

# 59. Что должно входить в Core

Даже если клиент не купил AI-модули, базовое ядро может содержать:

- пользователей;
- проекты;
- permissions;
- файлы;
- базовый dashboard;
- AI Gateway configuration;
- license client;
- module registry;
- connector framework.

Платные модули добавляют бизнес-возможности.

---

# 60. Module Registry

Каждый модуль описывается декларативно.

Пример:

```yaml
module: marketing_analytics
license_required: true

agents:
  - business-analyst
  - business-marketer

capabilities:
  - competitor_analysis
  - content_generation
  - social_monitoring

connectors:
  - web
  - vk
  - telegram
  - max
```

Оркестратор видит только активированные лицензией возможности.

---

# 61. Главные архитектурные решения

1. «Крона» устанавливается на сервер клиента.
2. Функциональные блоки продаются по подписке.
3. AI inference отделён от лицензии «Кроны».
4. Основной первый режим — BYOAI.
5. Клиент может подключить несколько AI-провайдеров.
6. Поддерживаются локальные и облачные модели.
7. Поддерживается гибридная маршрутизация.
8. Агент не равен LLM.
9. Бизнес-логика агента принадлежит «Кроне».
10. Все обращения к моделям проходят через AI Gateway.
11. OpenAI-compatible API используется как универсальный слой там, где возможно.
12. Для Anthropic и других отличающихся API используются отдельные adapters.
13. Capability Registry определяет возможности моделей.
14. AUTO Router выбирает модель под задачу.
15. Пользователь может назначать модели вручную.
16. Поддерживается fallback.
17. Privacy Routing ограничивает отправку конфиденциальных данных.
18. Credentials хранятся только на стороне клиента.
19. Licensing server не получает AI API keys.
20. Hermes Hub может использоваться как внутренний multi-agent/multi-provider слой.
21. Tools отделены от LLM.
22. MCP поддерживается как один из способов подключения инструментов.
23. External Agent Runtime является отдельным типом интеграции.
24. OpenCode, Antigravity и подобные среды подключаются через adapters при наличии подходящего интерфейса.
25. Guardian работает независимо от выбранной модели.
26. Project Context изолирован между проектами.
27. AI usage учитывается по проектам, агентам и моделям.
28. Поддерживаются budget limits.
29. Поддерживаются FAST/BALANCED/BEST/LOCAL профили.
30. В будущем возможен собственный тариф KRONA AI.
31. Enterprise может работать полностью локально.
32. Замена AI-провайдера не должна приводить к потере памяти или бизнес-логики.
33. Новые модели должны добавляться без переделки бизнес-модулей.
34. AI Gateway должен быть расширяемым через provider adapters/plugins.
35. Модульная лицензия и AI routing являются независимыми подсистемами.

---

# 62. Итоговая концепция

«Крона» должна стать не оболочкой вокруг ChatGPT или Claude.

Она должна стать **независимой бизнес-операционной системой с собственными агентами и подключаемым интеллектом**.

Формула:

```text
КРОНА
=
Бизнес-данные
+
Project Memory
+
Агенты
+
Skills
+
Workflows
+
Tools
+
Integrations
+
Permissions
+
Orchestration
+
Подключаемая LLM
```

Поставщик LLM становится заменяемым компонентом.

Ценность продукта остаётся в «Кроне».

Именно такая архитектура позволит одному клиенту использовать GPT, другому Claude, третьему OpenRouter, четвёртому локальный Ollama/NVIDIA, а крупной компании — полностью закрытый локальный AI-контур, при этом все они будут пользоваться одной и той же бизнес-экосистемой, агентами и платными модулями «Кроны».
