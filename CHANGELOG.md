# Changelog

Формат: обратный хронологический порядок. Изменения версии 2 сохранены в `CHANGELOG-v2.md`.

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

- `docs/pilot1/PILOT-1-DEVELOPMENT-PLAN.md` — декомпозиция этапов Foundation/A/B/C/Hardening/Pilot до 52 задач с идентификаторами, зависимостями, оценками и критериями завершения; критический путь, состав команды, риски с признаками приближения, метрики прогресса.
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
