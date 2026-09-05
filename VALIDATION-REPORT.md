# Validation Report — Business Platform

**Версия комплекта:** 3.1
**Дата проверки:** 2026-08-13

Проверка воспроизводима командой `npm run check` и выполняется в CI на каждый push и pull request.

## Состав комплекта

Таблица ниже **генерируется скриптом**, а не заполняется вручную: прежний ручной счётчик разошёлся с действительностью на первом же добавленном документе (в отчёте стояло 142 при фактических 145). Устаревшие цифры теперь роняют проверку.

<!-- stats:start -->

| Показатель | Значение |
|---|---|
| Markdown-файлов всего | 208 |
| В корне репозитория | 11 |
| В `docs/` (включая подкаталоги) | 165 |
| Из них ADR | 18 |
| Из них ERD | 11 |
| Из них контракты Pilot 1 | 12 |
| Спецификаций OpenAPI | 1 |
| Уникальных требований REQ-* | 22 |

<!-- stats:end -->

Обновление: `npm run check:docs -- --write-stats`.

В скобках далее — состояние того же критерия в комплекте v2 до ревизии.

## Автоматические проверки

| Проверка | Результат |
|---|---|
| Внутренние Markdown file links | 0 broken links |
| Кодировка: нет фрагментов не-UTF-8 | Pass (в v2 — 1 повреждённый файл) |
| Дробные типы для денежных полей | 0 (в v2 — 24 вхождения) |
| Литерал `\n` в mermaid-подписях | 0 (в v2 — 9 вхождений) |
| Заголовок H1 в каждом документе | Pass (в v2 отсутствовал в 1 файле) |
| ADR-индекс синхронен с `docs/adr/` | Pass |
| Обязательные артефакты Pilot 1 присутствуют | Pass |
| Brand asset manifest и обязательные slots | Pass |
| Контракт OpenAPI 3.1 | Valid, 0 warnings (`redocly lint`) |
| Идентификаторы требований | 22 unique, 0 duplicates |
| Семантические проверки по реестру решений | 0 нарушений (до консолидации — 8) |
| Реестр решений синхронен с ADR-индексом | Pass |
| Критические domain docs подтверждают значения реестра | Pass |
| Метаданные комплекта совпадают с фактическими | Pass (генерируются скриптом) |

## Семантические проверки

Проверки ниже сверяют тексты с `architecture-decisions.yaml`. Они ловят не битую ссылку, а **вернувшееся отменённое решение** — класс дефекта, который link check пропускает по определению.

| Правило | Что запрещает |
|---|---|
| `windows-unsupported` | утверждение, что платформа не работает на Windows |
| `rabbitmq-baseline` | RabbitMQ как действующий брокер |
| `broker-baseline` | Kafka/Redpanda вне контекста будущего масштабирования |
| `rest-graphql-both` | формулировку «REST/GraphQL», подразумевающую обязательность обоих |
| `customers-table` | ссылку на несуществующую таблицу `customers` |
| `decimal-money` | дробный тип для денежного поля |
| `legacy-indigo-primary` | возврат Indigo/dark-first design baseline |

## Проверки согласованности

- Pilot 1 scope одинаков в master specification, Scope, MVP и Roadmap.
- CMS, Procurement automation, Analytics Builder, POS/offline и native clients явно исключены из Pilot 1.
- Customer определён как роль CRM Contact/Company.
- Денежный baseline: BIGINT minor units + ISO currency.
- API baseline: REST v1/OpenAPI; GraphQL отложен.
- NFR Pilot 1 отделены от долгосрочных capacity hypotheses.
- Critical product decision OQ-020 закрыт допущением v2.
- Резерв ведётся отдельным регистром и не влияет на `quantity_on_hand`, поэтому AC-004 проверяем.
- Дефицит остатка отклоняет подтверждение заказа; backorder исключён из Pilot 1.
- Набор состояний заказа в OpenAPI совпадает с машиной состояний Pilot 1.
- Пять пилотных ролей сопоставлены со встроенными ролями и раскрыты в RBAC-матрице.
- Базовый путь API — `/api/v1`, единый для документации и контракта.
- Windows и Linux заявлены как равноправные платформы сервера во всех документах развёртывания.
- Job/Event Infrastructure едина: transactional outbox + BullMQ; отдельного брокера ни один модуль не вводит.
- У каждой сущности из мастер-таблицы ровно один модуль-владелец, включая `Document`, `BankTransaction`, `Expense`, `Employee` и `AttendanceEvent`.
- Local Node и клиентские приложения явно объявлены не источником истины.
- Все 20 вопросов `49-OPEN-QUESTIONS` имеют финальный статус; строк `Open` не осталось.
- Каждый документ `docs/` несёт баннер нормативного статуса, совпадающий с картой документов.

## Устранено по сравнению с v2

| Дефект | Где был |
|---|---|
| Часть документа хранилась в UTF-16LE и не читалась; отсутствовали разделы 1–14 | `docs/04-DOMAIN-MODEL.md` |
| Резерв записывался в Stock Ledger, из-за чего сумма регистра не равнялась остатку | `docs/24-INVENTORY.md` |
| Backorder противоречил правилу отклонения дефицита в BF-02 | `docs/24-INVENTORY.md` |
| Внешний ключ на несуществующую таблицу `customers` | `docs/07-DATABASE-ARCHITECTURE.md` |
| Дробные и 32-битные типы для денег | DDL заказов, ERD 02/03/05/12, справочник типов полей |
| Универсальный порог «запросы к БД < 100 ms», отменённый в NFR v2 | `docs/43-TESTING-STRATEGY.md` |
| Ресурс `/customers` и дробные деньги в примерах API | `docs/14-API-ARCHITECTURE.md` |
| Диаграмма наследования ролей, дававшая Guest права Employee | `docs/10-PERMISSIONS.md` |

## Устранено в консолидации v3

Полный разбор с указанием прежнего и принятого решения — `CONSISTENCY-REPORT-v3.md`.

| Дефект | Где был |
|---|---|
| «Платформа не разворачивается на Windows Server» при заявленном паритете ОС | `docs/42-DEPLOYMENT.md` |
| RabbitMQ и Kafka как действующая инфраструктура задач | `docs/62-DOCUMENT-INBOX.md`, `docs/adr/ADR-012`, `docs/11-ENTITY-ENGINE.md`, `docs/28-DELIVERY.md` |
| Формулировка «REST/GraphQL» как обязательность обоих API | `docs/11-ENTITY-ENGINE.md`, `docs/23-CRM-BUILDER.md`, `docs/96-SERVER-ALL-IN-ONE.md` |
| Двойной статус вопросов: решён наверху, `Open` в разделе | `docs/49-OPEN-QUESTIONS.md` |
| Отсутствие владельца у пяти сущностей | `docs/06-SOURCE-OF-TRUTH.md` |
| Неопределённость: является ли Local Node источником истины | `docs/86-BUSINESS-PLATFORM-LOCAL-NODE.md` |
| Подсистемы без позиции в entitlement catalog | `docs/55-MODULE-MONETIZATION.md` |
| Категория «future-state reference», смешивавшая требования и идеи | `docs/DOCUMENT-MAP-v2.md` |
| Indigo/dark-first вместо утверждённого Light Green/Gold/Graphite/Beige baseline | `docs/37-DESIGN-SYSTEM.md` |
| Отсутствие implementation contracts Banking/OCR/Tax/Attendance | `docs/61`–`63`, `72`–`85` |
| Access connector как отдельный framework вместо общего hardware layer | `docs/84-ACCESS-DEVICE-CONNECTORS.md` |

## Остаточные ручные проверки до build

- Product Owner должен подтвердить выбранную вертикаль и design partners.
- Подготовленные контракты (`api/openapi.yaml`, `docs/pilot1/`) требуют review и подписи Tech Lead и Security.
- Срок 22–32 недели является planning range и требует пересчёта после формирования команды.
- Юридическая проверка privacy/fiscal требований выполняется после выбора рынка и страны.
- Целевые значения NFR остаются гипотезой до первого прогона на эталонном окружении.

## Критерий однозначности

Консолидация считается выполненной, когда два нормативных документа не дают разных ответов на базовые вопросы. Проверено:

| Вопрос | Однозначный ответ | Где закреплён |
|---|---|---|
| Windows или Linux? | обе ОС равноправно; выбор — решение развёртывания | `42-DEPLOYMENT` §1.1, `93`–`98`, реестр |
| REST или GraphQL? | REST v1 + OpenAPI 3.1; GraphQL — возможный будущий BFF | ADR-005, реестр |
| BullMQ или RabbitMQ/Kafka? | transactional outbox + BullMQ; Kafka/Redpanda — вариант масштабирования | ADR-004, реестр |
| Кто владеет Customer? | CRM; Customer — роль `Contact`/`Company` | `06-SOURCE-OF-TRUTH`, реестр |
| Где хранить деньги? | `BIGINT` в минимальных единицах + `currency_code` | `07-DATABASE-ARCHITECTURE` §2.5, реестр |
| Кто владеет BankTransaction? | Banking; Finance только потребляет | `06-SOURCE-OF-TRUTH`, реестр |
| Local Node — источник истины? | нет; только кэш, очередь и состояние синхронизации | `86-BUSINESS-PLATFORM-LOCAL-NODE`, реестр |
| Функция в Pilot или только в Target? | баннер статуса в каждом документе | `DOCUMENT-MAP`, мастер-спецификация |

Каждый ответ дополнительно защищён автоматической проверкой: возврат прежней формулировки роняет CI.

## Заключение

Комплект 3.1 проходит автоматическую проверку без замечаний. Закрыты 17 классов противоречий и implementation gaps, введены два уровня нормативности и машиночитаемый реестр решений.

Это снимает архитектурную и документарную неопределённость. Продуктовая остаётся: сценарии BF-01/BF-02 не подтверждены реальными пилотными компаниями (BL-001), нагрузочные цели не подтверждены прогоном (BL-004). Открытые блокеры перечислены в `PROJECT-STATUS.md`, итоговая оценка готовности — в `ARCHITECTURE-REVIEW.md`.
