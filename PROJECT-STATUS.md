# Business Platform — Project Status

**Версия:** 3.1
**Дата:** 2026-08-13  
**Текущая фаза:** Pilot 1 — Specification Baseline (консолидирован)  
**Статус:** Ready for Pilot 1 implementation с двумя оговорками — сценарии не подтверждены пользователями, нагрузочные цели не подтверждены прогоном. Обоснование — `ARCHITECTURE-REVIEW.md`, §9.

Этап Foundation можно начинать: он не зависит от результатов discovery. Инкременты A–C начинаются после Discovery Gate.

## Готово

- [x] Долгосрочное product vision и архитектурная база.
- [x] Modular Monolith, PostgreSQL, multi-tenancy/RLS, REST, React.
- [x] Event Engine с transactional outbox, retry, idempotency и DLQ.
- [x] Документы по security, testing, observability, backup и deployment.
- [x] ADR-001–ADR-015 приведены в единый актуальный индекс.
- [x] Pilot 1 отделён от future-state платформы.
- [x] Зафиксированы первая вертикаль и два сквозных flow.
- [x] Добавлены мастер-спецификация, coverage matrix и delivery plan.
- [x] Подготовлены нормативные контракты Pilot 1: ERD, машины состояний, RBAC-матрица, инварианты, каталоги событий и ошибок, спецификация импорта, план нагрузочного тестирования.
- [x] Опубликован исполнимый контракт `api/openapi.yaml` (OpenAPI 3.1, проходит redocly lint).
- [x] Проведена сквозная консолидация комплекта и follow-up: закрыты 17 противоречий/implementation gaps (`CONSISTENCY-REPORT-v3.md`).
- [x] Введены два уровня нормативности: Target Architecture и Pilot 1 Baseline.
- [x] Создан машиночитаемый реестр решений `architecture-decisions.yaml` и семантические проверки в CI.
- [x] Design System переведён на Light + Green/Gold/Graphite/Warm Beige; добавлены Branding Architecture и assets manifest.
- [x] Banking, OCR, Tax, Attendance и Hardware Integration Framework доведены до implementation-level Target contracts без расширения Pilot 1.

## До начала feature-разработки

- [x] Описать state machines Order/Payment/Reservation/Shipment/Return.
- [x] Подготовить OpenAPI 3.1 для Pilot 1 endpoints.
- [x] Подготовить RBAC/data-scope matrix.
- [x] Подготовить ERD Pilot 1 и транзакционные границы.
- [x] Описать инварианты, каталог доменных событий и каталог ошибок.
- [x] Описать план benchmark: dataset, сценарии k6, порядок прогона.
- [ ] Назначить Product Owner и утвердить baseline.
- [ ] Привлечь 3–5 design partners из выбранной вертикали.
- [ ] Провести review и утвердить подготовленные контракты.
- [ ] Развернуть эталонное окружение и выполнить первый прогон NFR.
- [ ] Сформировать команду и пересчитать сроки после discovery.

## Блокеры

| ID | Блокер | Владелец | Состояние | Условие снятия |
|---|---|---|---|---|
| BL-001 | Нет подтверждения сценариев реальными пилотными компаниями | Product Owner | открыт | интервью и walkthrough с 3–5 design partners |
| BL-002 | Нет исполнимых OpenAPI-контрактов | Tech Lead | контракт подготовлен (`api/openapi.yaml`), ожидает review | contract review для Pilot 1 API |
| BL-003 | Нет детальной матрицы ролей и data scopes | Product + Security | матрица подготовлена (`docs/pilot1/PILOT-1-RBAC-MATRIX.md`), ожидает утверждения | утверждённая authorization matrix |
| BL-004 | NFR не подтверждены benchmark-тестом | Tech Lead/SRE | план прогона готов, эталонное окружение не развёрнуто | k6 baseline на эталонном окружении |

BL-002 и BL-003 перешли из состояния «артефакта нет» в «артефакт есть, нужна подпись владельца». BL-001 и BL-004 снимаются не документом, а внешним действием: разговором с пилотными компаниями и реальным прогоном нагрузки.

## Принятые решения v2

| Область | Решение |
|---|---|
| Первая вертикаль | малый товарный бизнес/e-commerce |
| Pilot 1 | Core + CRM Lite + Catalog/Orders + Inventory Lite + Finance Lite |
| Customer model | Customer — роль CRM Contact/Company |
| API | REST v1; GraphQL не входит в Pilot 1 |
| Деньги | BIGINT minor units + ISO currency code |
| Desktop/mobile/offline | после подтверждения web-пилота |
| Fiscal/tax | внешняя интеграция; не входит в Pilot 1 |
| GDPR audit | минимизация PII + псевдонимизация/анонимизация при законном запросе |
| Design baseline | Light, natural Green primary, Gold accent, Graphite text, Warm Beige background |
| Hardware | единый Hardware Integration Framework; vendor adapters после реального SDK/оборудования |

## Следующий контрольный этап

**Discovery Gate:** подтверждены пользователи и процессы, опубликован OpenAPI skeleton, согласованы state machines/ERD/RBAC и пересчитан delivery forecast.
