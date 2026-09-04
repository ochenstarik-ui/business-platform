# Changelog

Формат: обратный хронологический порядок. Изменения версии 2 сохранены в `CHANGELOG-v2.md`.

## 3.2 — 2026-09-04 (параллелизация старта)

Реструктуризация первых заданий под параллельную работу нескольких агентов на разных машинах.

- `agents/README.md` — правило синхронизации: любая задача начинается с обновления локального `main` (агенты на разных машинах); дублируется шагом 0 в каждом задании. Добавлен агент `qwen-local`.
- `agents/roster.yaml` — `qwen-local` как implementer (ветки `qwen/`, локальный исполнитель узких задач через OpenCode, ревью сильной моделью).
- **KRONA-DEV-01 урезан** до чистого монорепо-каркаса + app-CI (быстрый unblock; токены/i18n/ui/shell вынесены).
- **Волна 1** (после мержа DEV-01, непересекающиеся пути, параллельно): DEV-03 design-tokens+темы (`packages/config/theme`), DEV-04 i18n (`packages/config/i18n`+`locales`), DEV-05 ui-kit (`packages/ui`), DEV-06 mock+contracts (`packages/contracts`, исполнитель qwen-local). App Shell + динамическая навигация — Волна 2.
- Каждое задание: шаг 0 «Синхронизация», явные границы «трогаешь только эти пути», критерии приёмки.

## 3.2 — 2026-09-04 (локальная модель в разработке)

Подключение локального Qwen3-Coder-30B-A3B (сервер, Tesla V100) как исполнителя.

- `agents/roster.yaml` — `qwen-local` добавлен в движки Hermes; новая секция `local_inference` (эндпоинт `127.0.0.1:8081/v1`, V100, ~107 tok/s, контекст 224K; + 4B-compressor на CPU). Секция игнорируется валидатором доски.
- `agents/LOCAL-MODEL-ROUTING.md` — разделение труда (локальная модель — boilerplate/тесты/i18n; сильные — RLS/auth/архитектура), запрет отдавать security-critical без надзора, правило независимого ревью, способы подключения (агент-CLI на сервере / SSH-туннель).

## 3.2 — 2026-09-04 (KRONA-спеки и задания агентам)

Внесены авторские постановки разработки и выданы первые задания исполнителям.

- `docs/krona/` — импортированы KRONA-001 (инфраструктура), KRONA-002 (frontend foundation), KRONA-003 (конфигурируемые модули, динамическая навигация, Business Profiles), KRONA-004 (AI-чат/роли), KRONA-COLOR-SYSTEM (Soft Light + Light + Dark). Reference; сверка с нормативной базой и авторитет — `docs/krona/README.md`.
- `KRONA-000` и `37-DESIGN-SYSTEM` актуализированы: динамическая навигация (sidebar=модули, top-nav=разделы), Color System как источник токенов, AI — отдельной поздней фазой.
- Задания исполнителям: `agents/antigravity/inbox/KRONA-DEV-01` (монорепо-каркас + app-CI + design tokens/i18n/3 темы + App Shell с динамической навигацией на mock) и `agents/codex/inbox/KRONA-DEV-02` (security-first backend foundation: infra, миграции, request context, RLS, health). DEV-02 зависит от мержа DEV-01.
- Открытые решения владельца зафиксированы (не решаются агентами): бренд «Крона» vs Business Platform; первая вертикаль Restaurant vs товарный e-commerce.

## 3.2 — 2026-09-04 (старт разработки)

Переход от спецификации к коду — план и решение по репозиторию.

- `docs/adr/ADR-018-code-repository-strategy.md` — код и спецификация в одном репозитории (монорепо в `business-platform`); обновляет прежнее «отдельный репозиторий кода».
- `docs/KRONA-000-DEVELOPMENT-KICKOFF.md` (Reference) — sequencing-план старта: сводит KRONA-001 (инфраструктура) и KRONA-002 (frontend-first) с нормативным `PILOT-1-DEVELOPMENT-PLAN`. Два параллельных трека (backend security-first Foundation F-01…F-15 + frontend/i18n/mock), схождение на CRM-срезе; инфраструктура — минимальный staging сначала, updater отложен.
- `PILOT-1-CODEBASE-LAYOUT` §1, `50-ADR-INDEX`, `architecture-decisions.yaml` (v6, `repo.strategy`), `DOCUMENT-MAP` — приведены в соответствие с ADR-018.

## 3.2 — 2026-09-02 (CRM-слои)

Включение отобранных зрелых CRM-механик (разбор SugarCRM/Vtiger) в целевую архитектуру решением владельца — легитимно снимает governance-freeze для этого набора. Всё `Pilot 1: Deferred`.

- `docs/adr/ADR-017-crm-platform-layers.md` — общие платформенные слои, а не копии в модулях; AI не обходит бизнес-логику; единую AI-платформу не дробить.
- Новые документы: `103-APPROVAL-ENGINE`, `104-CUSTOMER-360` (+ Entity Timeline), `105-UNIFIED-INBOX`, `106-SERVICE-DESK` (Help Desk/SLA/Portal), `107-ENTITY-MODULE-BUILDER` (+ AI Module Builder), `108-SALES-INTELLIGENCE` (Playbooks, Deal Workspace, AI Sales Analyst, Conversation Intelligence).
- `13-AUTOMATION-ENGINE` §11 — Process Designer и AI-узлы поверх единого движка.
- Разводка: ADR-индекс, `architecture-decisions.yaml` (v5, `crm.platform_layers`, `ai.action_contour`), мастер-спецификация Part A §A.2, `DOCUMENT-MAP`, `02-GLOSSARY`, `48-ROADMAP` (Horizon 3), `apply-normative-status`. `docs/proposals/BACKLOG-CRM-FEATURES` отмечает продвинутые пункты; CPQ/Work Orders/Booking/eSign/Consent/Forecasts остаются в backlog.

## 3.2 — 2026-09-02

Консолидация baseline и трекинг двух внешних анализов (аудит репозитория и разбор SugarCRM/Vtiger).

### Синхронизация версии

- `package.json` → `3.2.0`; `PROJECT-STATUS.md` → версия 3.2, фаза «Foundation Ready / Feature Contracts Require Finalization». Устранён version drift 3.1/3.2: три источника описывают одно состояние.
- `PROJECT-STATUS.md` больше не утверждает «все контракты Pilot 1 закрыты»; добавлен список открытых контрактных и governance-решений со ссылками на ревью и proposals.

### Backlog функций (SugarCRM/Vtiger)

- `docs/proposals/BACKLOG-CRM-FEATURES.md` (Reference) — зрелые CRM-механики к рассмотрению (Entity/Module Builder, Process Designer, Approval Engine, Customer 360, Unified Inbox, Help Desk/SLA, Customer Portal, CPQ, Work Orders, Conversation Intelligence и др.) с приоритетами и архитектурными правилами (общие платформенные слои; AI не обходит бизнес-логику). Не расширяет Target Architecture до отдельных решений — уважает governance-freeze аудита.

## 3.2 — 2026-08-31

Встроена концепция AI Gateway / BYOAI и агентной команды (внутреннее рабочее название материалов — «Крона»). Название продукта осталось Business Platform.

### AI-слой целевой архитектуры

- `docs/100-AI-GATEWAY.md` — единый провайдер-независимый слой ИИ: BYOAI, Agent Runtime Registry, Provider Adapters (включая OpenAI-compatible), Capability Registry, Router (manual/AUTO/privacy/fallback), Quality Profiles, Health Monitoring, Usage/Budget Accounting, Secret Store, запрет vendor lock-in.
- `docs/101-AI-AGENT-FRAMEWORK.md` — агент ≠ LLM, Business Orchestrator, Project Decomposer, Task Engine, Project Context/Memory (pgvector), Project Isolation, Tool Registry/MCP, Guardian, Reviewer, evidence policy.
- `docs/102-AI-BUSINESS-TEAM.md` — постоянные ИИ-сотрудники проекта (Бизнес-аналитик и Бизнес-маркетолог) как агентный слой поверх модулей Marketing/Analytics: onboarding, полный аудит, Connector API, SWOT/Health Score, контент-календарь, approval, feedback loop.
- `docs/adr/ADR-016-ai-gateway-byoai.md` — решение о провайдер-независимом AI Gateway и BYOAI как базовой модели поставки.

### Разводка по комплекту

- `50-ADR-INDEX.md` — добавлен ADR-016.
- `architecture-decisions.yaml` — версия 4; добавлены решения `ai.gateway`, `ai.model_binding`, `ai.agent_llm_separation`, `ai.credentials`, `ai.licensing_separation`, `ai.routing`, `ai.backend_stack`.
- `DOCUMENT-MAP.md` — новая группа «ИИ и агенты»; ADR-диапазон расширен до ADR-016.
- `02-GLOSSARY.md` — раздел «AI & Agents».
- `48-ROADMAP.md` — AI Gateway и AI Business Team отнесены к Horizon 2, расширение агентов — к Horizon 3.
- `03-ARCHITECTURE-OVERVIEW.md`, `README.md` — AI-слой отмечен как целевая архитектура вне Pilot 1.

### Отклонённые предложения исходных материалов

- Backend остаётся Node.js + TypeScript (ADR-007), а не FastAPI/Python; Python — только для отдельных ML-компонентов.
- Мобильный клиент остаётся Flutter (ADR-011), а не Tauri.
- Название продукта остаётся Business Platform (CI сверяет `branding.product_name`); «Крона» — внутренний кодовый термин.

## 3.1 — 2026-08-15

Параллельная работа нескольких агентов и векторный знак.

### Раздача задач нескольким агентам

- `agents/roster.yaml` — состав и роли: исполнители (Codex, Antigravity), независимый рецензент (Claude), оркестратор (Hermes с движками OpenCode, NVIDIA, Codex, Antigravity, DeepSeek). Роль определяет полномочия: брать задачи и принимать чужую работу — разные права, и совмещать их в одном агенте нельзя.
- `agents/assignments.yaml` — доска занятости. Запись делается до начала работы, иначе двое возьмут одну задачу и обнаружат это на merge.
- `scripts/tasks.mjs` — диспетчер: читает граф зависимостей из плана разработки, показывает доступные задачи и предлагает параллельный набор с учётом зависимостей, групп несовместимости и лимита активных задач на исполнителя.
- `docs/pilot1/PILOT-1-AGENT-OPERATING-MODEL.md` — модель работы: почему приёмка отделена от исполнения, что можно вести параллельно, порядок веток и слияний, разрешение споров, что остаётся за людьми.
- Валидация доски выполняется в CI и отклоняет восемь классов ошибок, включая задачу у двух агентов, работу при незакрытых зависимостях и рецензента в роли исполнителя.
- Этап P получил явные зависимости: без пройденного онбординга и отработанного отката пилотные компании в систему не выпускаются. Раньше эти задачи формально выглядели доступными с первого дня.

### Бренд

- `assets/brand/logo-mark.svg` — векторный монохромный знак, обвод силуэта с совпадением IoU 0.954. Статус `derived-pending-designer-review`: рабочий вектор, а не утверждённый мастер. Полноцветная векторная версия не создана осознанно — градиенты исходника трассировке не поддаются.
- Контрольные суммы бренд-ассетов теперь сверяются, а не только объявляются.

### Исправлено

- `AGENTS.md` и changelog указывали 52 задачи плана вместо фактических 62.

## 3.1 — 2026-08-13

Follow-up к consolidation v3 после повторной сверки с исходным заданием:

- принят ADR-014: основной UI — Light с natural Green primary, Gold accent, Graphite text и Warm Beige background; Dark Theme дополнительная;
- `37-DESIGN-SYSTEM` полностью обновлён: semantic tokens, contrast rules, полный component catalog и domain UI patterns;
- добавлены `BRANDING-ARCHITECTURE.md`, `assets/brand/` и machine-readable brand manifest; техническое имя остаётся Business Platform;
- Banking/Reconciliation/Business Cards получили lifecycle, normalization, scoring, allocation, reversal/refund/chargeback, API/errors/permissions и acceptance criteria;
- Document Intelligence/OCR получили provider abstraction, local/cloud/worker routing, field confidence, matching, review и auto-post safety;
- Tax получил implementation contracts для jurisdiction/regime/pack/rule/rate, effective dates, priority, period close, adjustment, snapshots и reproducibility без country hard-code в Core;
- Attendance/Access получили raw/normalized lifecycle, duplicate/drift/midnight/correction/offline/health contracts;
- принят ADR-015: Access Device Connector стал adapter category единого Hardware Integration Framework;
- Mobile Target scope явно дополнен Messenger, Tasks и Notifications;
- Pilot 1 не расширен.

## 3.0 — 2026-08-13

Сквозная консолидация комплекта. Полный разбор каждого противоречия — `CONSISTENCY-REPORT-v3.md`.

### Устранены межнодокументные противоречия

- **Windows против Linux.** `42-DEPLOYMENT` утверждал, что платформа не разворачивается на Windows Server, тогда как `93`–`98` описывают Windows как платформу первого класса и бесшовную миграцию между ОС. Зафиксирован паритет: обе ОС поддерживаются равноправно, различаются только OS-адаптеры. Раздел «Контейнеризация» заменён на «Способы поставки» — прежняя формулировка неявно исключала нативную установку.
- **Инфраструктура задач.** RabbitMQ и Kafka упоминались как действующий брокер в Document Inbox, ADR-012, Entity Engine и Delivery, хотя ADR-004 выбрал transactional outbox + BullMQ. Все ссылки переведены на общую Job/Event Infrastructure; в ADR-012 добавлено обоснование, почему отдельный брокер ради одного модуля вреден.
- **REST/GraphQL.** Формулировки в Entity Engine, CRM Builder и All-in-One подразумевали обязательность обоих API. Приведены к ADR-005.
- **Статусы открытых вопросов.** В `49-OPEN-QUESTIONS` таблица наверху объявляла вопросы решёнными, а разделы ниже сохраняли `Status: Open`. Всем двадцати вопросам проставлен финальный статус: 6 Decided, 14 Deferred, 0 Open.
- **Владельцы сущностей.** `Document`, `Employee`, `BankTransaction`, `Expense` и `AttendanceEvent` не имели владельца в `06-SOURCE-OF-TRUTH`. Владельцы закреплены, добавлено разграничение между Files, Drive и Document Intelligence.
- **Local Node.** Явно зафиксировано, что узел не является источником истины: локальное хранилище допустимо только для кэша, офлайн-очереди, состояния синхронизации, временных заданий и состояния устройств.
- **Смешение понятий.** Разведены Desktop Application, Desktop Runtime, Local Node и Business Platform Server.
- **Entitlement catalog.** Добавлены `document-intelligence`, `mail`, `knowledge-base` и уровень add-on внутри модуля для Advanced Reconciliation, Tax Packs, Access Control и AI-профиля Local Node.

### Введена иерархия нормативности

- Категория «future-state reference» смешивала утверждённые требования продукта со справочными материалами, а маркер `[FUTURE]` читался как «возможно, не понадобится». Введены два независимых измерения: уровень нормативности (Target Architecture / Pilot / Reference / Historical) и вхождение в первую поставку (Included / Deferred).
- `BUSINESS-PLATFORM-SPECIFICATION.md` разделена на часть A (целевая платформа с полным составом подсистем) и часть B (объём Pilot 1).
- `docs/DOCUMENT-MAP.md` классифицирует каждый документ; `DOCUMENT-MAP-v2.md` оставлен заглушкой с объяснением причины замены.
- Баннер статуса проставлен в 99 документов скриптом `scripts/apply-normative-status.mjs`.

### Добавлены механизмы, не дающие решениям вернуться

- `architecture-decisions.yaml` — машиночитаемый реестр действующих решений, производный от Accepted ADR.
- Семантические проверки в `scripts/check-docs.mjs` сверяют тексты с реестром: `windows-unsupported`, `rabbitmq-baseline`, `broker-baseline`, `rest-graphql-both`, `customers-table`, `decimal-money`. До консолидации они находили 8 нарушений, после — ни одного.
- Метаданные комплекта генерируются скриптом: прежний ручной счётчик показывал 142 файла при фактических 145. Устаревшая цифра теперь роняет проверку.
- Правило приоритета документов в `README.md` разделено на две шкалы: технические решения (ADR старше) и объём поставки (мастер-спецификация старше). Единый список позволял принятому ADR формально расширить объём пилота.

### Не сделано намеренно

Смена визуального языка дизайн-системы и углубление Banking, Tax, OCR и Attendance до уровня реализации вынесены в отдельный проход: первое — продуктовое решение, требующее ADR, второе преждевременно до выбора провайдеров и юрисдикции. Объём Pilot 1 не изменился.

## 2.2 — 2026-08-13

Добавлен план разработки: комплект получил ответ на вопрос «в каком порядке и чьими руками это делается».

- `docs/pilot1/PILOT-1-DEVELOPMENT-PLAN.md` — декомпозиция этапов Foundation/A/B/C/Hardening/Pilot до задач с идентификаторами, зависимостями, оценками и критериями завершения; критический путь, состав команды, риски с признаками приближения, метрики прогресса.
- `docs/pilot1/PILOT-1-CODEBASE-LAYOUT.md` — структура монорепо, правила зависимостей между модулями с принудительной проверкой линтером, слои внутри модуля, транзакционная дисциплина и outbox, порядок первых миграций, требования к локальному окружению.
- `docs/43-TESTING-STRATEGY.md`: список критических E2E-сценариев приведён к объёму Pilot 1. Раздел 6 всё ещё требовал сценарии с CMS-формами и конструктором автоматизаций — модулями, исключёнными из пилота.
- `docs/99-PILOT-1-DELIVERY-PLAN.md`, `README.md`, `docs/pilot1/README.md`: ссылки на новые документы и разграничение уровней планирования.

## 2.1 — 2026-08-13

Ревизия комплекта v2: исправлены дефекты, найденные при сквозной проверке, и добавлены недостающие контракты Pilot 1.

### Исправлено — целостность данных

- **`docs/04-DOMAIN-MODEL.md` был частично нечитаем.** Хвост файла (разделы 17–20) хранился в UTF-16LE поверх UTF-8 и отображался как мусор; восстановлен. Кроме того, документ начинался с раздела 15 — разделы 1–14, описывающие ядро домена (арендаторы, доступ, CRM, каталог, заказы, склад, финансы), отсутствовали и были написаны.
- **Резервы больше не пишутся в Stock Ledger.** Резерв учитывался как знаковое движение товара, из-за чего сумма регистра переставала равняться фактическому остатку, а критерий приёмки AC-004 становился непроверяемым. Введён отдельный `ReservationLedger`.
- **Backorder исключён из Pilot 1.** Продажа при нулевом доступном остатке противоречила шагу 3 процесса BF-02, требующему отклонять подтверждение при дефиците.
- **Ссылка на несуществующую таблицу.** DDL заказов ссылался на `customers(id)`, тогда как канонической моделью v2 клиент — это роль CRM `Contact`/`Company`. Заменено на пару `customer_type` + `customer_id`.
- **Деньги приведены к единому типу.** `INTEGER` и `decimal` заменены на `BIGINT` в минимальных единицах плюс `currency_code` в DDL заказов, core ERD и ERD CRM, Commerce, Finance, Banking, а также в справочнике типов полей.

### Исправлено — согласованность с baseline v2

- Стратегия тестирования больше не повторяет универсальный порог «запросы к БД < 100 ms», который v2 намеренно отменила, а ссылается на таблицу NFR.
- В документе API ресурс `/customers` заменён на `/contacts` и `/companies`, из примеров убраны дробные деньги, зафиксирован канонический префикс `/api/v1`, добавлен раздел о представлении денег.
- Пять пилотных ролей сопоставлены со встроенными ролями; исправлена диаграмма наследования, в которой `Guest` наследовал права `Employee`.
- Одиннадцатисоставная машина состояний заказа помечена как future-state.
- Уточнены формулировки о GraphQL и о «едином `Customer`» в обзоре архитектуры, source of truth и project vision.

### Исправлено — отображение

- В mermaid-диаграммах литерал `\n` заменён на `<br/>` (иначе он выводится как текст).
- Убрана LaTeX-конструкция `$\neq$`, не отображаемая на GitHub.
- Добавлен отсутствовавший заголовок H1 в ERD учёта рабочего времени.

### Добавлено

- `api/openapi.yaml` — исполнимый контракт REST для всех операций Pilot 1 (OpenAPI 3.1, проходит `redocly lint` без предупреждений).
- `docs/pilot1/PILOT-1-ERD.md` — модель данных, append-only регистры, транзакционные границы, обязательные ограничения БД.
- `docs/pilot1/PILOT-1-STATE-MACHINES.md` — состояния и переходы Order, Payment, Reservation, Shipment, Return с правилами и правами.
- `docs/pilot1/PILOT-1-RBAC-MATRIX.md` — матрица «роль × ресурс × действие × scope» и обязательные негативные тесты.
- `docs/pilot1/PILOT-1-INVARIANTS.md` — инварианты склада, финансов, изоляции, идемпотентности и ссылочной целостности со способом проверки.
- `docs/pilot1/PILOT-1-DOMAIN-EVENTS.md` — каталог доменных событий и конверт события.
- `docs/pilot1/PILOT-1-ERROR-CATALOG.md` — коды ошибок API как часть публичного контракта.
- `docs/pilot1/PILOT-1-CSV-IMPORT.md` — формат, валидация, дедупликация и права импорта.
- `docs/pilot1/PILOT-1-PERFORMANCE-PLAN.md` — benchmark dataset, сценарии k6, порядок прогона и правила зачёта результата.
- `scripts/check-docs.mjs` и CI-workflow, проверяющие ссылки, синхронность ADR-индекса, запрет дробных денежных типов и наличие обязательных артефактов.

### Изменено

- `REQUIREMENTS-COVERAGE.md`: введён статус `Contracted`; 19 из 20 требований имеют контракт.
- `PROJECT-STATUS.md`: блокеры BL-002 и BL-003 переведены в состояние «артефакт подготовлен, нужен review»; BL-001 и BL-004 остаются открытыми, так как требуют внешнего действия.
- `README.md` и `docs/DOCUMENT-MAP-v2.md`: добавлены новые артефакты и правило приоритета `docs/pilot1/` над reference-документами.
