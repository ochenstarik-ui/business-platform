# Post-merge audit — grok — 7b961e87

- **Аналитик:** grok
- **Диапазон:** `3379c6e66711e363e63ecae48d72ec3199b69a4d..7b961e8778ee11420d1eb03eb107a57bfb84578d`
- **Короткий SHA:** `7b961e87`
- **Merge tip:** 7b961e87 — Merge #109 (audit reports 186d7070; readEnv-low backlog; grok cleanup) поверх #108 (openapi Error enum + MoneyTransport currency), #106 (sumMoney / PILOT-2), #105 (FE-1 demo mode)
- **Объём diff (код):** `packages/core/src/money-sum.ts`, `packages/core/tests/money-sum.test.ts`, `packages/core/src/index.ts`, `api/openapi.yaml`, `apps/admin/src/demo/**`, auth/App/LoginScreen/RouteView/Sidebar, CRM/settings API clients, `apps/admin/tests/DemoMode.test.tsx` (+ agents chore / отчёты — вне кода)
- **Дата:** 2026-09-07 (UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` в worktree; статический разбор тестов (vitest в этом прогоне не гонялся)

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Средняя — демо-вход доступен в prod-сборке без `VITE_DEMO` и переживает logout

**Суть:** кнопка «Демо-вход» на `LoginScreen` рендерится всегда (не за флагом сборки). Клик вызывает `setDemoMode(true)`, который пишет `localStorage.krona_demo=1` и `window.__KRONA_DEMO__`. После этого `AuthClient` и CRM/settings-клиенты обходят сеть и выдают `DEMO_USER` с `permissions: ['*']`. Дополнительно демо включается через `?demo=1` / hash `demo=1` без env. `logout` / `#/logout` вызывают `authClient.logout`, но **не** `resetDemoMode()` — флаг в localStorage остаётся, повторный вход снова демо.
**Место:** `apps/admin/src/components/LoginScreen.tsx` (~103–110, кнопка ~313–324); `apps/admin/src/demo/index.ts` `isDemoMode` / `setDemoMode` (~77–160); `apps/admin/src/auth/auth-client.ts` ветка `this.isDemo()` в `login`/`refresh`/`getContext`; `apps/admin/src/App.tsx` hash logout (~148–153).
**Сценарий отказа:** выкатили admin без `VITE_DEMO`; любой посетитель жмёт «Демо-вход» или открывает `/?demo=1` → полный admin-UI на моках, сессия «живёт» после logout через sticky localStorage. FE-1 допускает кнопку как альтернативу флагу, но не требует durable browser persistence и query-активации в prod.
**Уверенность:** подтверждено (по диффу)
**Severity:** средняя

### 2. Низкая — побочный эффект `setDemoMode` во время render

**Суть:** в `App` и `LoginScreen` при `demo !== undefined` вызывается `setDemoMode(demo)` **синхронно в теле компонента** (плюс дублирующий `useEffect`). Это пишет override / localStorage / `__KRONA_DEMO__` на каждом render, что нарушает чистоту рендера и может сюрпризить Strict Mode / SSR.
**Место:** `apps/admin/src/App.tsx` (~238–246); `apps/admin/src/components/LoginScreen.tsx` (~20–29).
**Сценарий отказа:** лишние записи в storage при ре-рендерах; в Strict Mode двойной вызов; сложнее рассуждать о порядке инициализации auth vs demo.
**Уверенность:** подтверждено
**Severity:** низкая

### 3. Низкая (подозрение) — «zero network» тесты демо частично вакуумные

**Суть:** `DemoMode.test.tsx` для экранов использует `renderToStaticMarkup`, который **не** исполняет `useEffect`. Утверждения «fetch не вызван» доказывают отсутствие синхронного fetch при SSR-разметке, но не то, что клиентский mount экранов (дашборд/CRM с эффектами) остаётся оффлайн. Отдельные unit-тесты на `ContactsApiClient` / `DemoAuthClient` с моком fetch — нормальные; вакуум касается именно route/screen-кейсов.
**Место:** `apps/admin/tests/DemoMode.test.tsx` describe «3. Data from Mocks…» / «4. Navigation…» (renderWithProviders + renderToStaticMarkup).
**Сценарий отказа:** регрессия: экран в демо снова ходит в API из `useEffect` — тесты зелёные.
**Уверенность:** подозрение (нужен клиентский harness / jsdom + act, чтобы подтвердить дыру на конкретных экранах)
**Severity:** низкая

### 4. Низкая — сортировка демо-контактов зависит от локали хоста

**Суть:** в демо-ветке `listContacts` при `params.sort` вызывается `localeCompare(valB, undefined, { numeric: true })` — локаль берётся с хоста, не из фиксированной `ru`/`en` приложения.
**Место:** `apps/admin/src/crm/contacts-api-client.ts` демо-блок `listContacts` (~sort).
**Сценарий отказа:** порядок строк с кириллицей/цифрами отличается между CI и ноутбуком владельца; флапающие ожидания порядка (если появятся).
**Уверенность:** подтверждено
**Severity:** низкая

## Проверенные области без находок

### Деньги / bigint (`sumMoney`)
- Реализация на `0n` / `bigint` сложении; `amount_minor` наружу строкой; нет `number` / `parseFloat` / `toFixed` на денежном пути.
- Пустой список → `empty_list`; mismatch валют → `currency_mismatch` с `left`/`right`; невалидный элемент → `invalid_money_transport` или проброс `fromTransport`.
- Тесты: знаки, cancellation, значения за `Number.MAX_SAFE_INTEGER`, 200 property-итераций, границы non-array — выглядят содержательными, не вакуумными.

### OpenAPI
- `Error.code` стал закрытым enum по каталогу — хорошо для контракта.
- `CurrencyCode.pattern: '^[A-Z]{3}$'`; дублирующий top-level `currency_code` убран там, где валюта уже в `MoneyTransport` (Deal/Order/Payment/Product/CashFlow) — согласовано с money-моделью.
- Секретов / credential-полей в диффе нет.

### XSS / отражение ввода
- Новые UI-строки через `t(...)` / React text; `dangerouslySetInnerHTML` / raw HTML в диффе не добавлялись.
- Демо-мок-имена с кириллицей живут в `.ts` данных (не hardcoded UI в `.tsx`) — ок относительно инварианта локалей.

### Локали
- `auth.demoLogin`, `navigation.contacts|companies|settings/profile` добавлены парно ru/en через `addResourceBundle` / `addResource` в `demo/index.ts` (runtime, не файлы `locales/`). Пара есть; гигиена — лучше держать ключи в общих locale-файлах, но как регрессия протокола «парность» — чисто.

### RLS / tenant / SQL
- Diff только admin SPA + core money + openapi; серверного SQL/RLS в диапазоне нет. Демо-токены фиктивные (`demo-access-token`), в localStorage **токены** не пишутся (только флаг `krona_demo`) — согласуется с тестом инварианта.

### Регрессии обычного (не-демо) auth
- `AuthClient` без demo по-прежнему требует credentials и ходит в fetch; тест «non-demo AuthClient still targets network» это фиксирует. Риск регрессии — через accidental demo flag (находка 1), не через поломку happy-path login.

## Итог

| Severity   | Кол-во |
|-----------|--------|
| высокая   | 0      |
| средняя   | 1      |
| низкая    | 3      |

Главный сигнал ревьюеру: **демо-affordances (кнопка + query + localStorage) дают sticky admin-bypass в любой сборке admin** — решить, оставлять ли кнопку только при `VITE_DEMO` / dev, чистить ли флаг на logout, и ужесточить ли screen-тесты под реальный client mount.
