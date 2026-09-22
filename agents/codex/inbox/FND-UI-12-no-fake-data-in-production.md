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
