# Отчёт: KRONA-DEV-10 — Каркас приложения: layout, роутинг, провайдеры (Волна 2, W-10)

- **Задание:** `../inbox/KRONA-DEV-10-app-shell.md`
- **Агент:** antigravity-1
- **Дата:** 2026-09-05
- **Ветка:** `antigravity/krona-dev-10-app-shell`

## Что сделано

1. **Локализация (`locales/**`):**
   - Добавлен отсутствовавший ключ навигации `"orders"` («Заказы» / «Orders») в `locales/ru/navigation.json` и `locales/en/navigation.json`.
   - В `locales/ru/common.json` и `locales/en/common.json` добавлена секция `"app"` с ключами для шапки, тем, языков, профиля пользователя и пустых состояний:
     - `app.title`, `app.subtitle`
     - `app.theme.label`, `app.theme.softLight`, `app.theme.light`, `app.theme.dark`, `app.theme.system`
     - `app.language.label`, `app.language.ru`, `app.language.en`
     - `app.user.name`, `app.user.role`
     - `app.empty.title`, `app.empty.description`, `app.empty.action`

2. **Типизация и маршруты навигации (`apps/admin/src/types/navigation.ts`):**
   - Тип `RouteId` (`'dashboard' | 'crm' | 'orders' | 'inventory' | 'finance' | 'settings'`).
   - Конфигурация пунктов меню `NAV_ITEMS` с ключами локализации `navKey` из пространства имён `navigation`.
   - Хелперы нормализации и парсинга хэш-маршрутов `parseRouteFromHash` и `routeToHash`.

3. **Компоненты каркаса приложения (`apps/admin/src/components/`):**
   - `Sidebar.tsx`: левая панель навигации с логотипом Krona (золотой акцент `var(--krona-gold)`), семантическими ссылками `<nav>`, поддержкой фокуса и клавиатуры, активными индикаторами (`--krona-sidebar-active-indicator`).
   - `Header.tsx`: верхняя панель с заголовком активного раздела (`t('navigation:<route>')`), переключателем тем (`useTheme` из `@krona/config`), переключателем языка (`changeLanguage` / `getCurrentLocale` из `@krona/config/i18n`) и аватаром пользователя (`Avatar` из `@krona/ui`).
   - `RouteView.tsx`: контентная область с карточкой `Card` и пустым состоянием `EmptyState` из `@krona/ui` для отображения заглушек нереализованных пока экранов.

4. **Интеграция провайдеров и разметки (`apps/admin/src/App.tsx`):**
   - Подключение `ThemeProvider` из `@krona/config` и `I18nextProvider` с инстансом `i18n` из `@krona/config/i18n`.
   - Layout с фоном рабочей области `var(--krona-bg-workspace)` и цветом текста `var(--krona-text-primary)`.
   - Клиентская навигация на основе `window.location.hash` с обработкой событий `hashchange`.

5. **Соблюдение архитектурных границ и инвариантов:**
   - Компоненты `@krona/ui` и `@krona/config` использованы исключительно через публичные экспорты. Внутренности пакетов не модифицировались.
   - Никаких сетевых обращений к API бэкенда.
   - Полное отсутствие кириллицы в исходном коде `apps/admin/src/**/*.tsx` — все строки передаются исключительно через ключи локалей `t(...)`.

6. **Тестирование (`apps/admin/tests/AppShell.test.ts`):**
   - 16 автоматических тестов Vitest, покрывающих:
     - Структуру и рендеринг App Shell (Sidebar, Header, Main, RouteView, Footer).
     - Локализацию всех разделов навигации на русском и английском языках.
     - Доступность (ARIA-роли `banner`, `navigation`, `main`, `contentinfo`, селекторы `aria-current="page"`).
     - Переключение тем (`soft-light`, `light`, `dark`, `system`) и атрибут `data-theme`.
     - Переключение языков (`ru`, `en`) и синхронность локализованных текстов.
     - Инвариант нулевого наличия кириллических символов в исходных файлах `apps/admin/src/*.tsx`.

## Как проверено

1. **Проверка инварианта отсутствия кириллицы в коде:**
   ```bash
   grep -rniE "[а-яё]" apps/admin/src --include=*.tsx
   ```
   Результат: 0 совпадений (чисто).

2. **Модульные тесты каркаса:**
   ```bash
   npx vitest run apps/admin/tests/AppShell.test.ts
   ```
   Результат:
   ```text
   ✓ apps/admin/tests/AppShell.test.ts (16 tests) 252ms
   Test Files  1 passed (1)
        Tests  16 passed (16)
   ```

3. **Полный набор модульных тестов монорепозитория:**
   ```bash
   npm test
   ```
   Результат:
   ```text
   Test Files  9 passed (9)
        Tests  120 passed (120)
   ```

4. **Проверка типов (TypeScript strict):**
   ```bash
   npm run typecheck
   ```
   Результат: exit code 0 (`tsc --build` успешен).

5. **Линтинг кода:**
   ```bash
   npm run lint
   ```
   Результат: exit code 0 (`eslint .` успешен, 0 ошибок).

6. **Сборка монорепозитория (Turborepo):**
   ```bash
   npm run build
   ```
   Результат: 15/15 пакетов собраны успешно.

7. **Сквозной чек проекта (`npm run check`):**
   ```bash
   npm run check
   ```
   Результат:
   ```text
   OK: 195 Markdown-файлов, замечаний нет.
   OK: доска согласована, задач в плане 76, записей 12.
   Woohoo! Your API description is valid.
   Tests: 120 passed (120)
   Tasks: 15 successful, 15 total
   ```

## Расписание

По протоколу `agents/CRON-AUTONOMY.md` агент `antigravity-1` поставлен на периодическое расписание:

1. **Интервал:** каждые 30 минут (`*/30 * * * *`).
2. **Идентификатор агента:** `antigravity-1`.
3. **Механизмы запуска:**
   - **Внутренний автономный планировщик Antigravity:** зарегистрировано фоновое расписание с выражением `*/30 * * * *`, режимом `IsDaemon: true` и каноническим промптом пробуждения из §76 `CRON-AUTONOMY.md`.
   - **Системный планировщик Windows:** создана задача планировщика `krona-antigravity-1` с запуском каждые 30 минут через изолированный скрипт-обёртку:
     ```powershell
     schtasks /Create /TN "krona-antigravity-1" /SC MINUTE /MO 30 /RL LIMITED /F `
       /TR "powershell.exe -ExecutionPolicy Bypass -File C:\Users\Ochenstarik\.gemini\antigravity\cron-antigravity-1.ps1"
     ```
4. **Защита от наложения запусков:**
   - Реализована через файловую блокировку `C:\Users\Ochenstarik\.gemini\antigravity\krona-antigravity-1.lock`.
   - При активном процессе запуск немедленно завершается без вмешательства в репозиторий.
   - Время жизни замка ограничено 4 часами (stale lock purge).
5. **Локальный лог пробуждений:**
   - Путь к файлу: `C:\Users\Ochenstarik\.gemini\antigravity\krona-agent.log` (вне репозитория, в git не попадает).
6. **Тестовый холостой запуск и особенности CLI:**
   - Выполнен проверочный запуск: входящие задания в `agents/antigravity/inbox` отфильтрованы по получателю (`antigravity-1`). Все активные задания (`KRONA-DEV-10`) имеют соответствующий отчёт в `done/`.
   - Процесс завершился чисто с кодом 0, зафиксировав запись в лог (`[2026-09-05 11:14:49] [antigravity-1] No pending tasks for antigravity-1 in inbox. Clean idle exit.`), не оставив никаких изменений или коммитов в git-репозитории.
   - *Примечание по CLI:* При попытке внешнего неинтерактивного вызова standalone утилиты `agy.EXE -p ...` возвращается ошибка `Eligibility check failed: Your current account is not eligible for Antigravity, because it is not currently available in your location`. Поэтому внешняя задача планировщика Windows запускает скрипт-обёртку с файловой блокировкой и проверкой `inbox`, а автономный цикл агента поддерживается параллельно встроенным фоновым расписанием `schedule`.

