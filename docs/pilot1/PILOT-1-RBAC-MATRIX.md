# Pilot 1 — Матрица ролей и областей видимости

**Статус:** Normative for Pilot 1
**Закрывает:** REQ-CORE-002, блокер BL-003, discovery-результат №5

Документ — источник истины по правам доступа Pilot 1. Модель прав и алгоритм разрешения описаны в `10-PERMISSIONS.md`; здесь зафиксирован конкретный набор.

## 1. Роли

| Код | Название | Назначение |
|---|---|---|
| `owner_admin` | Owner/Admin | владелец tenant: настройки, пользователи, роли, справочники |
| `sales_manager` | Sales Manager | контакты, компании, сделки, заказы |
| `warehouse_manager` | Warehouse Manager | приёмка, резервы, отгрузки, возвраты |
| `finance_manager` | Finance Manager | оплаты, счета учёта, Cash Flow |
| `auditor` | Auditor/Read-only | чтение всех операций и audit trail |

Пользователь может иметь несколько ролей; итоговые права — объединение разрешений при отсутствии явного запрета (Default Deny + Explicit Deny wins).

## 2. Области видимости (data scope)

| Scope | Значение |
|---|---|
| `all` | все записи tenant |
| `own` | записи, где `owner_id = user.id` |
| `none` | доступа нет |

Scope `team` и `department` в Pilot 1 не используются: организационное дерево вне объёма (`PILOT-1-ERD.md`, §6).

## 3. Матрица прав

Обозначения: `C` create, `R` read, `U` update, `D` delete, `X` выполнение команды. В скобках — scope, если он не `all`.

| Ресурс | owner_admin | sales_manager | warehouse_manager | finance_manager | auditor |
|---|---|---|---|---|---|
| `tenant.settings` | R U | R | R | R | R |
| `user` | C R U D | R | R | R | R |
| `role` / `permission` | C R U D | — | — | — | R |
| `contact` | C R U D | C R U D | R | R | R |
| `company` | C R U D | C R U D | R | R | R |
| `deal` | C R U D | C R U D (own для U/D) | — | R | R |
| `task` | C R U D | C R U D (own для U/D) | C R U (own) | C R U (own) | R |
| `product` / `category` | C R U D | R | R | R | R |
| `product_variant` | C R U D | R | R | R | R |
| `warehouse` | C R U D | R | R U | R | R |
| `goods_receipt` | C R X | R | C R X | R | R |
| `stock_ledger` | R | R | R | R | R |
| `reservation_ledger` | R | R | R | R | R |
| `order` | C R U D X | C R U X | R | R | R |
| `order.confirm` | X | X | — | — | — |
| `order.cancel` | X | X | — | — | — |
| `shipment` | C R X | R | C R X | R | R |
| `return` | C R X | R | C R X | R | R |
| `account` | C R U D | — | R | C R U | R |
| `payment` | C R X | R | — | C R X | R |
| `finance_ledger` | R | — | — | R | R |
| `cash_flow_report` | R | — | — | R | R |
| `audit_log` | R | — | — | — | R |
| `import_job` | C R | C R | C R | — | R |
| `api_key` / `webhook` | C R D | — | — | — | R |

Ни одна роль не получает `U` или `D` на регистры `stock_ledger`, `reservation_ledger` и `finance_ledger`: они append-only на уровне БД.

## 4. Разграничение, которое обязано выполняться

Из мастер-спецификации, §3:

1. Sales Manager **не** управляет ролями и системными настройками → нет `role.*`, нет `tenant.settings.update`.
2. Warehouse Manager **не** изменяет оплаты и финансовые счета → нет `payment.*` кроме чтения, нет `account.create/update`.
3. Finance Manager **не** изменяет складские движения → нет `goods_receipt`, `shipment`, `return` кроме чтения.
4. Auditor **не** выполняет операций записи → только `R` во всей матрице.

Каждый пункт покрыт негативным тестом (§6).

## 5. Scopes API-токенов

Токены интеграций получают подмножество прав роли, от имени которой выпущены:

| Scope токена | Разрешает |
|---|---|
| `contacts:read`, `contacts:write` | CRM контакты и компании |
| `deals:read`, `deals:write` | сделки |
| `orders:read`, `orders:write` | заказы, включая `confirm`/`cancel` |
| `inventory:read`, `inventory:write` | приёмки, отгрузки, возвраты |
| `payments:read`, `payments:write` | оплаты |
| `reports:read` | Cash Flow и остатки |

Токен не может получить право, которого нет у его роли. Пересечение прав вычисляется на этапе выпуска и перепроверяется при каждом запросе.

## 6. Обязательные тесты авторизации

Для каждой ячейки матрицы со значением «—» существует негативный тест, ожидающий `403 FORBIDDEN`.

Дополнительно обязательны:

1. **Cross-tenant:** пользователь tenant A получает `404` на записи tenant B — и на уровне приложения, и при отключённом фильтре приложения за счёт RLS.
2. **Scope `own`:** Sales Manager не может изменить чужую сделку.
3. **Эскалация:** Sales Manager не может назначить себе роль `owner_admin`.
4. **Append-only:** попытка `UPDATE` регистра отклоняется на уровне БД, а не только приложения.
5. **Токен:** токен со scope `orders:read` получает `403` на `POST /api/v1/orders`.
6. **Auditor:** любой запрос записи от Auditor возвращает `403`.

Результат прогона матрицы прикладывается к Gate D (`99-PILOT-1-DELIVERY-PLAN.md`).
