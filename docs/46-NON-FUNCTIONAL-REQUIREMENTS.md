# Non-Functional Requirements v2

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

## 1. Правила измерения

Каждый performance/SLO результат указывает версию приложения, dataset, сценарий, длительность теста, hardware profile и commit SHA. Требование не считается выполненным без воспроизводимого теста.

## 2. Эталонный профиль Pilot 1

До discovery используется baseline, который должен быть подтверждён или изменён Tech Lead:

- API: 4 vCPU, 8 GB RAM, один instance;
- PostgreSQL: 4 vCPU, 16 GB RAM, SSD;
- Redis: 2 vCPU, 4 GB RAM;
- dataset: 100 tenants, 100k Contacts, 100k Products, 1M Orders/OrderItems суммарно;
- workload: 70% read, 30% write; тест 30 минут после 10 минут warm-up;
- внешние провайдеры заменены стабильными stubs.

## 3. Performance Pilot 1

| ID | Метрика | Цель |
|---|---|---|
| NFR-P-001 | Standard CRUD API | p50 < 150 ms, p95 < 500 ms, p99 < 1 s |
| NFR-P-002 | Order confirm/reservation command | p95 < 1 s без внешних providers |
| NFR-P-003 | List endpoints | p95 < 700 ms при page size ≤ 100 |
| NFR-P-004 | Sustained throughput | 150 RPS, error rate < 1% на baseline instance |
| NFR-P-005 | Concurrent users | 100 на tenant в согласованном user journey |
| NFR-P-006 | CSV import | 10k простых записей < 5 min, background job |
| NFR-P-007 | Standard Cash Flow | < 5 s на benchmark dataset |
| NFR-P-008 | Web UI | LCP < 2.5 s p75 на согласованном 4G profile |

Запросы БД не обязаны универсально укладываться в 100 ms. Для production отслеживаются slow queries; порог alert и исключения устанавливаются по конкретной операции.

## 4. Availability и recovery

- SaaS monthly availability target после GA: 99.9%; Pilot 1 имеет best-effort support window.
- RPO: ≤ 1 hour для disaster recovery; normal-operation durability обеспечивается транзакциями и WAL.
- RTO: ≤ 4 hours для критического восстановления SaaS.
- Backup restore rehearsal: перед Pilot и далее не реже одного раза в квартал.
- Health/readiness endpoints и dependency checks обязательны.

## 5. Security и privacy

- автоматизированные cross-tenant negative tests на application и RLS уровнях;
- MFA обязательно для platform administrators, доступно tenant users;
- OWASP ASVS Level 2 используется как verification baseline вместо заявления «все OWASP риски покрыты»;
- secrets не хранятся в repository/logs; rotation procedure обязательна;
- audit содержит actor, tenant, operation, target и timestamp; PII минимизируется;
- GDPR/локальные требования применяются после определения рынка; export, consent и pseudonymization/anonymization имеют отдельные acceptance tests;
- ежегодный внешний penetration test после выхода в production и перед крупными регулируемыми интеграциями.

## 6. Reliability и integrity

- все финансовые и складские проводки ACID;
- duplicate command/webhook не создаёт дубли при одинаковом idempotency key;
- event delivery at-least-once, consumers idempotent;
- background job terminal success rate ≥ 99.5% с учётом retries;
- webhook terminal delivery ≥ 99% в течение 24 часов, кроме permanent 4xx;
- reconciliation jobs выявляют расхождения ledgers и проецируемых balances.

## 7. Maintainability

- Domain layer line/branch coverage target ≥ 80%, но критические инварианты покрываются независимо от процента;
- публичный Pilot 1 REST API на 100% описан OpenAPI 3.1;
- backward-incompatible API change требует новой major version или migration window;
- database migration имеет forward и documented recovery strategy;
- новый разработчик должен выполнить local setup и первый проверенный change ≤ 5 рабочих дней;
- security patches triage еженедельно, critical patches — по incident SLA.

## 8. Accessibility и localization

- основные journeys соответствуют WCAG 2.1 AA и доступны с клавиатуры;
- русский UI обязателен для Pilot 1;
- timezone хранится явно, timestamps — UTC;
- tenant имеет одну base currency в Pilot 1;
- multi-currency и полный English UI — последующий scope.

## 9. Long-term capacity targets

Цели 10k tenants, 100 GB на tenant и 500+ RPS/instance считаются capacity hypotheses, а не acceptance criteria Pilot 1. Для них требуется отдельный scaling ADR, sharding/partitioning strategy, cost model и benchmark.
