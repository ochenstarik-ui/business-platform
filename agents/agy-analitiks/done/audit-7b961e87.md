# Пост-мерж аудит: 7b961e87 (agy-analitiks)

- **Диапазон аудита:** `3379c6e66711e363e63ecae48d72ec3199b69a4d..7b961e8778ee11420d1eb03eb107a57bfb84578d`
- **Короткий SHA:** `7b961e87`
- **Merge commits в диапазоне:**
  - `959d0b7` (#105) Пара-2: демо-режим админки (`pair2/fe-1-demo-mode`)
  - `8cf1834` (#106) Пара-1: sumMoney (`pair/sum-money`)
  - `e4bd2a3` (#108) Принять openapi-фиксы grok (`claude/accept-grok107`)
  - `7b961e8` (#109) Отчёты аудита 186d7070; readEnv-low бэклог; чистка grok (`claude/round3`)
- **Затронутые файлы с кодом/контрактами:**
  - `api/openapi.yaml`
  - `apps/admin/src/App.tsx`
  - `apps/admin/src/auth/AuthContext.tsx`
  - `apps/admin/src/auth/auth-client.ts`
  - `apps/admin/src/auth/types.ts`
  - `apps/admin/src/components/LoginScreen.tsx`
  - `apps/admin/src/components/RouteView.tsx`
  - `apps/admin/src/components/Sidebar.tsx`
  - `apps/admin/src/crm/companies-api-client.ts`
  - `apps/admin/src/crm/contacts-api-client.ts`
  - `apps/admin/src/demo/index.ts`
  - `apps/admin/src/index.ts`
  - `apps/admin/src/settings/settings-api-client.ts`
  - `apps/admin/src/types/navigation.ts`
  - `apps/admin/tests/DemoMode.test.tsx`
  - `packages/core/src/index.ts`
  - `packages/core/src/money-sum.ts`
  - `packages/core/tests/money-sum.test.ts`
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-07

---

## 1. Резюме

В данном диапазоне изменений в `main` интегрированы:
1. **PILOT-2 (`@krona/core`):** функция `sumMoney` для точного суммирования списков денежных величин без потери точности, выполненная строго на `bigint`.
2. **FE-1 (`apps/admin`):** полнофункциональный демо-режим админки с оффлайн-аутентификацией, переключением API-клиентов на in-memory моки и покрытием навигации по всем экранам.
3. **OpenAPI fix (`api/openapi.yaml`):** закрытый enum для `Error.code` по каталогу ошибок и устранение дублирования полей валюты `currency_code` в сущностях и запросах на запись.

В ходе независимого анализа выявлены **6 находок**:

| ID | Находка | Файл:строка | Уверенность | Severity |
|---|---|---|---|---|
| **FE-DEMO-1** | Бесконечный цикл 1-мс обновления токенов из-за 32-битного переполнения `setTimeout` | `apps/admin/src/demo/index.ts:70`<br>`apps/admin/src/auth/AuthContext.tsx:140-170` | подтверждено | **Высокая** |
| **FE-DEMO-2** | Демо-вход доступен в production; переживает logout и блокирует вход реального пользователя | `apps/admin/src/components/LoginScreen.tsx:316`<br>`apps/admin/src/demo/index.ts:139,150`<br>`apps/admin/src/auth/auth-client.ts:71` | подтверждено | **Средняя** |
| **FE-TEST-1** | Вакуумные тесты экранов демо-режима: `renderToStaticMarkup` не запускает `useEffect` | `apps/admin/tests/DemoMode.test.tsx:33-44, 212-271` | подтверждено | **Средняя** |
| **FE-ARCH-1** | Побочные эффекты мутации глобального состояния и записи в `localStorage` в теле рендера | `apps/admin/src/App.tsx:247-254`<br>`apps/admin/src/components/LoginScreen.tsx:21-29` | подтверждено | **Низкая** |
| **FE-I18N-1** | Зависимость сортировки демо-контактов от локали хоста (`localeCompare` с `undefined`) | `apps/admin/src/crm/contacts-api-client.ts:285` | подтверждено | **Низкая** |
| **FE-I18N-2** | Регистрация ключей локалей в runtime TS-файле и обход проверки кириллицы | `apps/admin/src/demo/index.ts:4-58`<br>`apps/admin/tests/DemoMode.test.tsx:360-374` | подтверждено | **Низкая** |

Реализация `sumMoney` в `packages/core` и доработки `api/openapi.yaml` выполнены безупречно, замечания предыдущего аудита `186d7070` (API-1 и API-2) закрыты качественно.

---

## 2. Подробный разбор находок

### FE-DEMO-1. Бесконечный 1-мс цикл упреждающего обновления токенов (32-bit Integer Overflow в `setTimeout`)

1. **Суть:**
   В объекте `DEMO_TOKENS` (`apps/admin/src/demo/index.ts`) свойство `accessExpiresAt` задано жесткой меткой времени:
   ```ts
   export const DEMO_TOKENS: AuthTokens = {
     accessToken: 'demo-access-token',
     refreshToken: 'demo-refresh-token',
     accessExpiresAt: 1893456000000, // 2030-01-01T00:00:00.000Z (~3.3 года вперёд)
     refreshExpiresAt: 1924992000000,
   };
   ```
   В компоненте `AuthProvider` (`apps/admin/src/auth/AuthContext.tsx`) при наличии авторизованной сессии (`status === 'authenticated'`) активен хук планирования упреждающего обновления токена `scheduleRefresh`:
   ```ts
   const timeRemaining = accessExpiresAt - now; // ~104_657_800_000 мс
   let delay: number;
   if (timeRemaining > 120_000) {
     delay = timeRemaining - 60_000;            // ~104_657_740_000 мс
   ...
   refreshTimerRef.current = setTimeout(() => {
     void refresh().catch(() => {});
   }, delay);
   ```
   Во всех стандартных реализациях JavaScript (движки V8 в Chrome/Node.js, SpiderMonkey в Firefox, JavaScriptCore в Safari) аргумент задержки таймера `setTimeout` хранится в 32-битном знаковом целом числе (`int32_t`). Максимально допустимое значение:
   $$2^{31} - 1 = 2\,147\,483\,647 \text{ мс } (\approx 24.85 \text{ суток})$$
   При передаче значения $\approx 104$ миллиарда миллисекунд происходит целочисленное переполнение. Движок немедленно сбрасывает задержку до `1` мс (в Node.js выбрасывается предупреждение `TimeoutOverflowWarning: ... does not fit into a 32-bit signed integer. Timeout duration was set to 1.`).

   Через 1 миллисекунду срабатывает коллбек таймера и вызывает `refresh()`. В `refresh()` статус сессии кратковременно меняется: `'authenticated'` $\to$ `'refreshing'` $\to$ `'authenticated'`. Это изменение статуса триггерит хук `useEffect`, который повторно вызывает `scheduleRefresh(tokens.accessExpiresAt)`. Задержка снова переполняется до 1 мс, и таймер срабатывает немедленно.
2. **Файл:строка:**
   - `apps/admin/src/demo/index.ts:70`
   - `apps/admin/src/auth/AuthContext.tsx:140-156`
   - `apps/admin/src/auth/AuthContext.tsx:163-172`
3. **Сценарий отказа:**
   - Пользователь в браузере нажимает «Демо-вход».
   - Авторизация проходит успешно, пользователь попадает на дашборд.
   - Спустя 1 мс начинает циклически выполняться `refresh()`.
   - Вкладка браузера входит в бесконечный цикл обновлений состояния React (1000 раз в секунду).
   - Результат: фризы пользовательского интерфейса, 100% нагрузка на ядро CPU, лавинообразные ре-рендеры всех компонентов, использующих `useAuth()`.
4. **Уверенность:** подтверждено (проверено запуском изолированного Node.js скрипта с `1893456000000` и анализом цикла `useEffect` в `AuthContext`).
5. **Severity:** **Высокая (High)**.
6. **Рекомендация:**
   В `apps/admin/src/demo/index.ts` установить `accessExpiresAt: Date.now() + 24 * 60 * 60 * 1000` (динамические 24 часа) либо в `scheduleRefresh` добавить защиту от переполнения:
   ```ts
   const MAX_TIMEOUT = 2_147_483_647;
   delay = Math.min(delay, MAX_TIMEOUT);
   ```

---

### FE-DEMO-2. Демо-вход доступен в prod-сборке; переживает logout и блокирует боевую аутентификацию

1. **Суть:**
   - Кнопка «Демо-вход» (`LoginScreen.tsx:316-325`) отрисовывается безусловно во всех сборках (нет проверки флага `VITE_DEMO` или `import.meta.env.DEV`).
   - Нажатие кнопки вызывает `setDemoMode(true)`, который выполняет персистентную запись в локальное хранилище браузера: `localStorage.setItem('krona_demo', '1')`.
   - Функция `isDemoMode()` (`demo/index.ts:139-145`) проверяет `localStorage.getItem('krona_demo') === '1'`.
   - При выходе из системы (клик «Выйти» или переход по `#logout` / `#/logout` в `App.tsx:151-155`) вызывается метод `authClient.logout()`, но **не вызывается `resetDemoMode()`**. В результате ключ `krona_demo: '1'` сохраняется в `localStorage` бессрочно.
   - При повторном открытии страницы админки приложение автоматически инициализируется в демо-режиме.
   - Если пользователь вводит в форму свои реальные production логин и пароль и нажимает «Войти» (submit формы), управление попадает в `AuthClient.login`:
     ```ts
     async login(emailOrCredentials?: string | AuthCredentials, maybePassword?: string) {
       if (this.isDemo()) {
         return {
           user: getDemoUser(),
           tokens: getDemoTokens(),
         };
       }
     ```
     Метод видит, что `this.isDemo()` истинно (из `localStorage`), **полностью игнорирует введённые учетные данные, не выполняет сетевой запрос к серверу** и снова пускает пользователя в демо-режим под `DEMO_USER` с mock-данными.
2. **Файл:строка:**
   - `apps/admin/src/components/LoginScreen.tsx:103-116, 316-325`
   - `apps/admin/src/demo/index.ts:139-145, 150-165`
   - `apps/admin/src/auth/auth-client.ts:71-77`
   - `apps/admin/src/App.tsx:151-156`
3. **Сценарий отказа:**
   - Админ на production-стенде нажимает «Демо-вход», чтобы ознакомиться с интерфейсом.
   - Завершив просмотр, нажимает «Выйти» (`#logout`).
   - Затем вводит реальный логин `admin@company.ru` и секретный пароль, нажимая «Войти».
   - Из-за залипшего флага `localStorage.krona_demo=1` `AuthClient` не обращается к API, а авторизует его как `DEMO_USER`.
   - Администратор создает клиентов, меняет настройки, полагая, что работает с боевой базой, однако все изменения пишутся в память и исчезают при перезагрузке страницы. Войти в боевую систему с этого браузера невозможно без ручной очистки `localStorage`.
4. **Уверенность:** подтверждено.
5. **Severity:** **Средняя (Medium)**.
6. **Рекомендация:**
   1. Показывать кнопку «Демо-вход» только если демо-режим разрешен флагом сборки (`VITE_DEMO=1` или режим dev).
   2. При вызове `logout` / обработке `#/logout` обязательно вызывать `resetDemoMode()`.
   3. В `AuthClient.login` при явной передаче нестандартных учетных данных не перехватывать их слепо демо-моком, либо давать явную кнопку «Выйти из демо-режима».

---

### FE-TEST-1. Вакуумные тесты экранов демо-режима (`renderToStaticMarkup` без исполнения эффектов)

1. **Суть:**
   В файле тестов `apps/admin/tests/DemoMode.test.tsx` для проверки экранов и маршрутов используется функция:
   ```tsx
   function renderWithProviders(element: React.ReactElement, withAuth = false): string {
     const content = withAuth ? <AuthProvider>{element}</AuthProvider> : element;
     return renderToStaticMarkup(
       <I18nextProvider i18n={i18n}>
         <ThemeProvider>
           <NotificationProvider>
             {content}
           </NotificationProvider>
         </ThemeProvider>
       </I18nextProvider>,
     );
   }
   ```
   Функция `renderToStaticMarkup` из `react-dom/server` выполняет исключительно статический серверный рендеринг:
   - Она **не выполняет хуки `useEffect` и `useLayoutEffect`**.
   - Она не монтирует DOM-дерево и не запускает подписки на события.
   
   В компонентах админки (например, `DashboardScreen.tsx:58-64`) загрузка данных через сервис `dashboardService.getDashboardData()` выполняется именно внутри `useEffect`. При вызове `renderToStaticMarkup`:
   - Экран рендерит только начальное состояние скелетона/загрузки `<LoadingState message="..." />`.
   - Сами данные, графики и таблицы дашборда вообще не рендерятся.
   - Проверка `expect(mockFetch).not.toHaveBeenCalled()` выполняется «в вакууме»: сеть не вызывается не потому, что демо-режим корректно подменил сервисы, а потому, что асинхронный код эффектов в принципе не запускался. Если бы в `DashboardScreen` остался прямой вызов сетевого API в `useEffect`, тест бы всё равно прошел со статусом PASS.
   - Кроме того, именно из-за использования чисто статического серверного рендеринга тестер не обнаружил дефект FE-DEMO-1 с 32-битным переполнением `setTimeout` в `AuthProvider`.
2. **Файл:строка:**
   - `apps/admin/tests/DemoMode.test.tsx:33-44`
   - `apps/admin/tests/DemoMode.test.tsx:212-271`
3. **Сценарий отказа:**
   - Разработчик рефакторит `DashboardScreen` или `CompaniesScreen` и случайно добавляет сетевой вызов `fetch('/api/v1/metrics')` в `useEffect`.
   - Тесты `DemoMode.test.tsx` остаются полностью зелёными, создавая иллюзию рабочего оффлайн-режима.
4. **Уверенность:** подтверждено.
5. **Severity:** **Средняя (Medium)**.
6. **Рекомендация:**
   Использовать стандартный клиентский рендерер среды тестирования (например, `render` из `@testing-library/react` в jsdom/happy-dom) с дожиданием асинхронных эффектов через `waitFor` / `act`.

---

### FE-ARCH-1. Побочные эффекты мутации глобального состояния и записи в `localStorage` в теле рендера

1. **Суть:**
   В компонентах `App` и `LoginScreen` вызов `setDemoMode(demo)` дублируется непосредственно в теле функционального компонента перед вызовом `useEffect`:
   ```tsx
   // apps/admin/src/App.tsx:247-254
   if (demo !== undefined) {
     setDemoMode(demo);
   }
   useEffect(() => {
     if (demo !== undefined) {
       setDemoMode(demo);
     }
   }, [demo]);
   ```
   Функция `setDemoMode` не является чистой: она мутирует глобальную переменную модуля `_demoModeOverride`, свойство `window.__KRONA_DEMO__` и производит синхронную запись на диск через `window.localStorage?.setItem('krona_demo', ...)`.
   В соответствии с правилами React, тело функции компонента должно быть чистым от побочных эффектов. Синхронные сайд-эффекты во время рендеринга вызывают множественные лишние записи в `localStorage` при каждом ре-рендере (например, при вводе символов в форму), а в режиме `React.StrictMode` приводят к двойным вызовам и рассинхронизации состояния между рендерами.
2. **Файл:строка:**
   - `apps/admin/src/App.tsx:247-254`
   - `apps/admin/src/components/LoginScreen.tsx:21-29`
3. **Сценарий отказа:**
   При каждом нажатии клавиши в полях формы входа `LoginScreen` перерисовывается, повторно вызывая синхронный `localStorage.setItem`, создавая ненужную нагрузку на дисковую подсистему браузера.
4. **Уверенность:** подтверждено.
5. **Severity:** **Низкая (Low)**.
6. **Рекомендация:**
   Удалить императивный вызов `if (demo !== undefined) setDemoMode(demo);` из тела рендера, оставив его исключительно внутри хука `useEffect`.

---

### FE-I18N-1. Зависимость сортировки демо-контактов от локали хоста (`localeCompare` с `undefined`)

1. **Суть:**
   В файле `apps/admin/src/crm/contacts-api-client.ts` при сортировке списка контактов в демо-режиме используется вызов:
   ```ts
   const cmp = valA.localeCompare(valB, undefined, { numeric: true });
   ```
   Второй параметр `undefined` указывает рантайму использовать системную локаль хоста (`Intl.Collator` default locale).
   Инвариант архитектуры Krona: «без зависимости от пояса/локали хоста».
   Поведение сортировки строк, содержащих кириллицу, специфические символы или цифры, может различаться между сервером CI (дефолт `en-US`), сервером продакшена (`POSIX/C`) и локальной машиной разработчика (`ru-RU`).
2. **Файл:строка:**
   - `apps/admin/src/crm/contacts-api-client.ts:285`
3. **Сценарий отказа:**
   При сортировке контактов по имени на машине с русской локалью имена с буквой «Ё» или особыми знаками сортируются по правилам русского алфавита, а на сервере с локалью `en_US` или `C` — по другим правилам, приводя к недетерминированному порядку элементов в таблице.
4. **Уверенность:** подтверждено.
5. **Severity:** **Низкая (Low)**.
6. **Рекомендация:**
   Явно передавать текущую локаль приложения или фиксированный список `['ru', 'en']`:
   `valA.localeCompare(valB, ['ru', 'en'], { numeric: true })`.

---

### FE-I18N-2. Регистрация ключей локалей в runtime TS-файле и обход проверки кириллицы

1. **Суть:**
   Ключи локализации для демо-режима и новых маршрутов (`auth.demoLogin`, `navigation.contacts`, `navigation.companies`, `navigation.settings/profile`) были добавлены не в файлы `locales/ru/*.json` и `locales/en/*.json`, а программно при импорте модуля `apps/admin/src/demo/index.ts` через `i18n.addResourceBundle` / `i18n.addResource`.
   При этом тест архитектурных инвариантов в `apps/admin/tests/DemoMode.test.tsx:360-374`:
   ```ts
   it('ensures no hardcoded Cyrillic characters in apps/admin/src/**/*.tsx', () => { ... })
   ```
   проверяет только файлы с расширением `.tsx`. Файлы `.ts` игнорируются, поэтому хардкод кириллических строк в `apps/admin/src/demo/index.ts:13,28-30` и `apps/admin/src/crm/contacts-api-client.ts:204,216` не был обнаружен линтером инвариантов.
2. **Файл:строка:**
   - `apps/admin/src/demo/index.ts:4-58`
   - `apps/admin/tests/DemoMode.test.tsx:360-374`
3. **Сценарий отказа:**
   Если модуль `demo/index.ts` не будет загружен до рендеринга интерфейса (например, при кодовом разделении или рефакторинге импортов), в интерфейсе вместо текста кнопки отобразится сырой ключ `auth.demoLogin`.
4. **Уверенность:** подтверждено.
5. **Severity:** **Низкая (Low)**.
6. **Рекомендация:**
   Вынести все переводы в стандартные файлы `locales/ru/common.json`, `locales/en/common.json`, `locales/ru/navigation.json` и `locales/en/navigation.json`.

---

## 3. Проверенные области без дефектов («проверил X, чисто»)

### 3.1. Деньги и количества (`sumMoney` в `@krona/core`)
- **Проверено:** `packages/core/src/money-sum.ts`, `packages/core/src/index.ts`, `packages/core/tests/money-sum.test.ts`.
- **Результат: ЧИСТО.**
  - Аккумуляция суммы минорных единиц выполняется строго на `bigint` через сложение `totalMinor += parsed.value.amountMinor`.
  - Ни одного `number`, `parseFloat` или `toFixed` на расчетном пути нет.
  - Сериализация результата строго строкой: `amount_minor: totalMinor.toString()`.
  - Корректно валидируются граничные условия:
    - Не-массив $\to$ `invalid_items`.
    - Пустой массив $\to$ `empty_list` (нет валюты).
    - Разные валюты слагаемых $\to$ `currency_mismatch` с передачей `left` и `right`.
    - Некорректный транспорт слагаемого $\to$ проброс ошибки из `fromTransport`.
    - Отрицательные величины корректно учитываются со знаком.
  - Тестовый набор из 36 тестов включает property-based проверку на 200 случайных списков и проверку величин далеко за пределами `Number.MAX_SAFE_INTEGER` ($> 2^{53}$).

### 3.2. Контракты OpenAPI (`api/openapi.yaml`)
- **Проверено:** схемы `Error`, `MoneyTransport`, `CurrencyCode`, `Deal`, `ProductVariant`, `Order`, `OrderItem`, `Payment`, `CashFlowReport`.
- **Результат: ЧИСТО.**
  - `Error.code` зафиксирован как строгий закрытый enum из 31 значения по `docs/pilot1/PILOT-1-ERROR-CATALOG.md`.
  - Поле `currency_code` схемы `MoneyTransport` содержит явные ограничения `minLength: 3`, `maxLength: 3`, `pattern: '^[A-Z]{3}$'`.
  - Все дублирующие sibling-поля `currency_code` удалены из сущностей, где валюта уже инкапсулирована в `MoneyTransport`. Замечания предыдущего аудита `186d7070` закрыты в полном объеме.

### 3.3. Изоляция арендаторов, SQL-инъекции, секреты и XSS
- **Проверено:** клиентские модули `apps/admin/src/**`.
- **Результат: ЧИСТО.**
  - Серверного кода с SQL или модификациями RLS в диффе нет.
  - Реальных секретов, приватных ключей или токенов в диффе нет (в коде используются только очевидные фиктивные демо-строки `demo-access-token`, `01JDEMO...`).
  - Токены сессии не сохраняются в `localStorage` (сохраняется только булев флаг `krona_demo`).
  - Отражения непроверенного пользовательского ввода через `dangerouslySetInnerHTML` или сырой DOM API отсутствуют.

### 3.4. Обычный (non-demo) режим аутентификации
- **Проверено:** `apps/admin/src/auth/auth-client.ts`, `apps/admin/src/auth/AuthContext.tsx`.
- **Результат: ЧИСТО.**
  - При отключенном демо-режиме (`isDemo() === false`) поведение `AuthClient` не изменилось: вызовы `login`, `refresh`, `logout`, `getContext` по-прежнему обращаются к реальному бэкенду через `fetch`. Тест `non-demo AuthClient still targets network` это подтверждает.

---

## 4. Сводка и рекомендации для ревьюера

| Severity | Количество |
|---|---|
| Высокая | 1 |
| Средняя | 2 |
| Низкая | 3 |

### Приоритетные действия для ревьюера (claude):
1. **Срочно (блокирует стабильность UI):** исправить `accessExpiresAt` в `apps/admin/src/demo/index.ts`, заменив фиксированный 2030 год на динамическое значение (например, `Date.now() + 86400000`) либо добавив `Math.min(delay, 2147483647)` в `scheduleRefresh`. Это предотвратит бесконечный 1-мс цикл перерендеров в браузере.
2. **Безопасность/UX:** ограничить отображение кнопки «Демо-вход» только средами разработки (`VITE_DEMO=1`), сбрасывать демо-режим (`resetDemoMode()`) при выходе из системы (`logout`), и не перехватывать демо-моком ввод реальных учетных данных в форме.
3. **Качество тестов:** в задании тестеру заменить `renderToStaticMarkup` на полноценный клиентский тест с маунтом и запуском эффектов жизненного цикла компонентов.
