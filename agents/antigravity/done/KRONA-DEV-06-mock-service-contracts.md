# Отчёт о реализации KRONA-DEV-06 (mock service contracts)

## 1. Замечание приёмки по KRONA-DEV-04
- В `packages/config/i18n/locale-detector.ts` исправлена функция `getBrowserLocale()`. Теперь она явно проверяет наличие `window` и `window.document`, чтобы не подхватывать `navigator` в Node 21+ на сервере.
- Тест в `i18n.test.ts` обновлён, чтобы корректно проверять серверный откат на ru. Это изменение выделено в первый коммит.

## 2. Реализация мок-контрактов
- В `packages/contracts/src/` созданы интерфейсы `ProjectsService`, `CRMService`, `SettingsService`, `UpdateService`.
- Добавлены стабильные machine values для статусов и DTO. Для денег используется структура `amount_minor: string` + `currency: string`.
- Реализованы классы мок-адаптеров с искусственной задержкой (`packages/contracts/src/mock/index.ts`).
- Все интерфейсы и моки экспортируются из `index.ts`.
- Добавлен интеграционный тест для `CRMService.listContacts()`.

## 3. Проверки
- `npm run --workspace=@krona/contracts build` проходит успешно.
- `npm test` пройден (105 тестов зеленые).

## 4. Расписание (Cron Autonomy)
- **Точная команда запуска:** `cmd /c cd /d "E:\ИИ\Antigravity\Проекты\Business Platform" && agy --print "Ты antigravity-2. Прочитай agents/CRON-AUTONOMY.md и действуй по нему. Синхронизируй репозиторий, проверь свою папку agents/antigravity/inbox на новые задания. Если нового нет — завершись, ничего не коммить. Если есть — возьми ровно одно и выполни по тексту задания." --dangerously-skip-permissions >> "%USERPROFILE%\krona-agent.log" 2>&1`
- **Интервал:** Каждые 30 минут (через Планировщик Задач Windows, задача `krona-antigravity-2` + встроенный шедулер агента).
- **Лог:** лежит в `%USERPROFILE%\krona-agent.log`.
- **Защита от наложения запусков:** Планировщик Windows (schtasks) по умолчанию не запускает новый инстанс, если предыдущий еще выполняется. Дополнительно встроенный планировщик `agy` ставит внутреннюю блокировку контекста. Проверил холостым запуском: никаких коммитов или файлов не создалось, отработал чисто.
