# FND-UI-12 — выдуманные данные уходят в боевой код: убрать

Полоса: codex (5). Пакеты: `packages/contracts` и `apps/admin`. Ветка: `codex/no-fake-data-in-production`.

## Что случилось

Вторая половина пункта плана У-1б. Пакет договоров вывозит наружу подставные службы с
выдуманными записями:

- `packages/contracts/src/mock/index.ts` — `MockProjectsService`, `MockCRMService`,
  `MockSettingsService`, `MockUpdateService`, внутри жёстко зашитые «Project A», «Desc A» и
  задержки через `setTimeout`;
- `packages/contracts/src/index.ts:13` и `index.browser.ts:14` вывозят этот модуль из
  **боевого** входа пакета наравне с настоящими договорами.

И это не лежит без дела. В кабинете, `apps/admin/src/crm/ContactsScreen.tsx:299-306`:

```
const defaultService = useMemo<CRMService | ContactsApiClient>(() => {
  if (accessToken) {
    return new ContactsApiClient({ getAccessToken: () => accessToken });
  }
  return new MockCRMService();
}, [accessToken]);
```

То есть пользователь без токена видит не отказ и не пустой экран, а выдуманные контакты, как
будто это его данные. Это ровно то, что запрещено правилом «в боевом коде нет распознавания
испытательного двойника».

## Что сделать

1. `ContactsScreen`: убрать подстановку `MockCRMService`. Без токена экран не выдумывает данные,
   а показывает состояние «нет доступа» — надпись берётся ключом локали, парно ru и en, по
   образцу остальных состояний этого экрана. Список при этом пуст.
2. Убрать вывоз `./mock/index.js` из `packages/contracts/src/index.ts` и
   `packages/contracts/src/index.browser.ts`.
3. Сам файл `packages/contracts/src/mock/index.ts` не удалять: им пользуются проверки. Перенести
   его туда, откуда боевой вход его не достанет, — например `packages/contracts/testing/` с
   отдельным входом, и перевести на новый путь проверки, которые его зовут
   (`packages/contracts/tests/mock.test.ts`, `apps/admin/tests/ContactCard.test.tsx`,
   `apps/admin/tests/ContactsScreen.test.tsx`). Если удобнее другой способ развести боевое и
   испытательное — сделай его и объясни в отчёте.
4. Проверить поиском, что из `apps/*/src` и `packages/*/src` подставные службы больше не
   достижимы.

## Проверки, которые надо написать самому

- Боевой вход пакета договоров не вывозит ничего подставного: проверка читает список вывозов и
  падает, если среди них появится `Mock…`.
- Ни один файл в `apps/*/src` и `packages/*/src` не упоминает `MockCRMService` и его собратьев.
- `ContactsScreen` без токена: список пуст, видна надпись про отсутствие доступа, ни одной
  выдуманной записи. С токеном — работает через настоящего клиента, как сейчас.
- Ключ локали новой надписи есть и в ru, и в en.
- Порчи, которыми доказываешь: верни `new MockCRMService()` в экран (должна упасть проверка про
  отсутствие выдуманных записей) и верни вывоз `./mock/index.js` в боевой вход (должна упасть
  проверка вывозов). В отчёте напиши, что ломал и что упало.

Готово — когда `npm test` без падений и `npx eslint .` чисто по всему хранилищу.

— ревьюер

## Отчёт codex

- Сделано: испытательные службы вынесены в отдельный публичный вход
  `@krona/contracts/testing`; боевые входы пакета их больше не вывозят. Экран контактов без
  токена и без явно внедрённой службы/данных показывает локализованное состояние отсутствия
  доступа и не загружает выдуманные контакты. Добавлены проверки боевых экспортов, исходников,
  состояния без токена, настоящего API-пути с токеном и парности ключей ru/en.
- Ветка: `codex/no-fake-data-in-production`.
- Проверка порчами: временный возврат `new MockCRMService()` в `ContactsScreen` уронил
  `contains no mock service references under application or package source roots` и проверку
  пустого состояния без доступа; временный возврат `export * from './mock/index.js'` уронил
  `../src/index.ts does not export test doubles`.
- Проверено: `npm test -- packages/contracts/tests/mock.test.ts
  apps/admin/tests/ContactsScreen.test.tsx apps/admin/tests/BulkActions.test.tsx
  apps/admin/tests/ContactCard.test.tsx apps/admin/tests/ContactsRealApi.test.tsx` — 87/87;
  `npx eslint .` — чисто; TypeScript build пакетов — чисто; поиск запрещённых служб в
  `apps/*/src` и `packages/*/src` — пусто.
- Повторная проверка после синхронизации с `origin/main`: полный `npm test` прошёл — 326 файлов,
  13 884 теста успешно, 1 файл и 1 тест пропущены штатно; `npx eslint .` завершился без
  замечаний. Четыре найденные первоначальным полным прогоном регрессии экрана с явно
  переданными `initialContacts` исправлены и покрыты проверками.
- Контрольный прогон 2026-09-23 на том же `origin/main`: целевые 87/87 тестов снова зелёные,
  `npx eslint .` чист. Полный `npm test` теперь дал 13 881 успешный тест и три посторонних
  падения: отсутствующий `orders:title` в `apps/admin/src/orders/OrdersScreen.tsx`, таймаут
  Docker-проверки `db-runtime-image.test.ts` и несовпадение ожидаемой структуры Caddy JSON в
  `serve-admin.test.ts`. Эти файлы и дефекты не относятся к FND-UI-12 и не исправлялись.
- Финальный повторный прогон 2026-09-23: `npm test` зелёный — 326 файлов и 13 884 теста
  успешно, 1 файл и 1 тест пропущены штатно; `npx eslint .` завершился без замечаний. Первый
  запуск этого прогона попал в кратковременную невалидность `locales/ru/common.json` во время
  параллельной порчи общей рабочей директории; файл не отличался от `HEAD`, сразу после сбоя
  снова разбирался как JSON, а чистый повторный запуск прошёл полностью.

## Дополнение codex по возврату

- Замечание принято: сторож в `packages/contracts/tests/mock.test.ts` теперь загружает Node- и
  browser-входы и проверяет фактически вывезенные имена, начинающиеся с `Mock`; имя каталога и
  синтаксис реэкспорта на результат не влияют.
- Порча: временно добавил в `packages/contracts/src/index.ts` строку
  `export * from '../testing/index.js';`. Упал тест `Node production entry does not export test
  doubles`, показав четыре вывезенных имени: `MockProjectsService`, `MockCRMService`,
  `MockSettingsService`, `MockUpdateService`. После удаления порчи целевой файл — 3/3 зелёных.
- Ветка: `codex/no-fake-data-in-production`, исправление опубликовано.
- `npx eslint .` чист. Полный `npm test`: 325 файлов и 13 883 теста прошли, 1 файл и 1 тест
  пропущены; единственное падение — общий сторож `tests/locale-keys-used-in-code.test.ts` из-за
  отсутствующего в ru ключа `orders:title`, запрошенного чужим
  `apps/admin/src/orders/OrdersScreen.tsx:610`. Эта правка вне пакета возврата, поэтому файл
  задачи оставлен в `rework`, а не выдан за готовый в `done`.
- Повторная финальная проверка после обновления `origin/main`: полный `npm test` зелёный — 326
  файлов и 13 884 теста прошли, 1 файл и 1 тест пропущены штатно; `npx eslint .` чист. Ранее
  посторонний дефект локали устранён в актуальном основании, поэтому задача перенесена в
  `done`.
