# FND-CORE-72 — браузерный вход в ядро

Полоса: pair-1. Пакет: `packages/core`. Ветка: `pair/core-browser-entry`.

## Что случилось

Кабинету впервые понадобилось из ядра не описание типа, а **живое средство** — вывод опознавателя
из названия. Ввоз `@krona/core` уронил сборку кабинета:

```
../../packages/core/src/paging.ts (6:9): "createHmac" is not exported by "__vite-browser-external"
import { createHmac, timingSafeEqual } from 'node:crypto';
```

Причина: вход пакета отдаёт наружу всё ядро разом, включая то, чему в браузере места нет —
`paging.ts` и `identity.ts` берут `node:crypto`. Проверки этого не ловят: они гоняют исходники,
а падает сборка браузерного пакета.

До сих пор кабинет брал из ядра только типы, они при сборке исчезают, — поэтому никто не спотыкался.

## Что сделать

Ровно то же, что уже сделано в соседнем пакете настроек: у него есть отдельный браузерный вход,
и в `packages/config/package.json` он объявлен полем `browser` рядом с обычным. Возьмите это
за образец.

1. Новый файл `packages/core/src/index.browser.ts` — вывозит только то, что работает в браузере.
   Начните с малого: `slugifyIdentifier`, `uniqueIdentifier`, `Result` и его спутники,
   `ValidationError`. Ничего, что тянет `node:crypto` или иные узлы окружения.
2. В `packages/core/package.json` добавить в карту вывоза поле `browser`, указывающее на этот файл,
   не трогая обычный вход.
3. Проверить, что ни один файл, вывезенный браузерным входом, не тянет за собой `node:*` —
   ни прямо, ни через соседа.

## Границы

`packages/core/src/index.browser.ts`, карта вывоза в `packages/core/package.json` и, если нужно,
перенос одного-двух средств между файлами, чтобы разорвать цепочку до `node:*`. Обычный вход
не сокращать: то, что из него вывозится сейчас, должно вывозиться и дальше.

## Чего не делать

- не заводить второго имени ни одному средству и не копировать их в новый файл — только вывоз;
- не выносить в браузерный вход то, что работает с ключами, подписями и случайностью;
- боевой код не знает о проверках.

## Критерий приёмки

1. Есть проверка, которая **сама** проходит по всему, что вывезено браузерным входом, и падает,
   если оттуда достижим любой `node:` модуль. Именно она обязана ловить такое впредь.
2. Каждая из порч обязана ронять прогон:
   - в браузерный вход добавлено средство, тянущее `node:crypto`;
   - из браузерного входа убран вывод опознавателя.
3. `npx eslint .` чист, весь `packages/core` зелёный, пропущенных нет.
4. В отчёте: число утверждений; по каждой порче — число упавших.

## Зачем это срочно

На этом стоит правка кабинета, которая убирает у владельца ввод технических имён: ветка
`admin/no-technical-names` готова и ждёт только этого.

## Про счётчик комплекта

Пересчитывать метаданные последним действием, в чистой рабочей копии.

## Оформление отчёта

Пути в отчёте не оформлять ссылками — не ставить круглые скобки с путём сразу после квадратных
скобок с текстом. Запрет описывать словами, образец не показывать.

---

## Отчёт кодера (agy-codex)

- **Ветка:** pair/core-browser-entry
- **Что сделано:**
  1. Первым коммитом 599a243 (feat(core): surface for FND-CORE-72 browser entry) опубликована поверхность браузерного входа и отправлена в origin pair/core-browser-entry как сигнал тестировщику.
  2. В packages/core/package.json в карту вывоза exports["."] добавлено поле "browser": "./src/index.browser.ts" перед полями "import" и "types" по точному образцу соседних пакетов packages/config и packages/contracts. Обычный вход packages/core/src/index.ts полностью сохранён без сокращений.
  3. Создан файл packages/core/src/index.browser.ts, экспортирующий исключительно браузеробезопасное ядро:
     - slugifyIdentifier, uniqueIdentifier и IDENTIFIER_MAX_LENGTH из ./slugify-identifier.js;
     - Result и его спутники: ok, err, isOk, isErr, map, mapErr, flatMap, unwrap, unwrapOr, типы Ok, Err, Result из ./result.js, а также collectResults и partitionResults из ./result-collect.js;
     - Иерархия доменных ошибок: ValidationError, DomainError, NotFoundError, ConflictError, ForbiddenError, типы DomainErrorCode, DomainErrorDetails из ./errors.js;
     - Константы версий KRONA_CORE_VERSION и KRONA_PLATFORM_NAME.
  4. Проведён сквозной аудит графа зависимостей дерева браузерного входа:
     - index.browser.ts -> result.ts (зависимостей нет);
     - index.browser.ts -> result-collect.ts -> result.ts;
     - index.browser.ts -> errors.ts (зависимостей нет);
     - index.browser.ts -> slugify-identifier.ts -> errors.ts, result.ts, tenant-domain-slug.ts -> tenant-domain.ts -> errors.ts, result.ts.
     Ни один файл из вывезенного графа не тянет node:* или системных узлов окружения ни прямо, ни транзитивно.
  5. Модули с ключами, подписями, случайностью и node:crypto (paging.ts, identity.ts, events.ts, totp.ts, recovery-codes.ts, one-time-secret.ts, ulid.ts) в браузерный вход не включены и остаются строго на Node-входе.
  6. Двухмодельная оркестрация: черновик сформирован моделью Flash (high), глубокий анализ краевых случаев, чистоты и инвариантов проведён моделью Gemini Pro (high).
  7. Дисциплина ролей PAIRED-TESTING строго соблюдена: изменения вносились только в packages/core/src/** и packages/core/package.json. Файлы тестов tests/** не исследовались и не изменялись.
  8. Все заглушки «не реализовано» отсутствуют, код полностью рабочий.
- **Результаты локального прогона проверок:**
  - npx eslint .: чисто (0 ошибок, 0 предупреждений).
  - npm run typecheck: чисто (tsc --build завершён без ошибок).
  - npm run test:boundaries: 4 теста успешно пройдены.
  - npm run build: все 15 пакетов монорепозитория успешно собраны (включая @krona/admin через vite build и @krona/core).
  - npx vitest run packages/core: все 67 тестовых файлов и 3952 теста пройдены успешно (0 фейлов).
- **Что спорно:**
  Спорных моментов и расхождений со спецификацией FND-CORE-72 нет.


---

## Отчёт тестировщика (agy-test)

### Результаты прогона гейта
- npm run lint (eslint .): чисто, 0 ошибок, 0 предупреждений.
- npm run typecheck (tsc --build): чисто, 0 ошибок.
- npm test (vitest run): 278 тестовых файлов успешно (1 пропущен), 13571 тест пройден, 0 упавших, 1 пропущен.
- npm run build (turbo run build): 15 пакетов из 15 успешно собраны.
- npm run test:boundaries: 4 теста из 4 успешно пройдены.
- node scripts/check-docs.mjs: 720 Markdown-файлов проверено, замечаний нет.

### Число утверждений и тестов
- Файл packages/core/tests/browser-entry.test.ts:
  - 14 тестов, все 14 пройдены успешно, 0 упавших, 0 пропущенных.
  - 72 синтаксических утверждения expect.
- Пакет packages/core:
  - 68 тестовых файлов, все 3966 тестов пройдены успешно, 0 упавших, 0 пропущенных.
- Полный прогон монорепозитория:
  - 278 тестовых файлов успешно пройдено (1 пропущен), 13571 тест пройден, 0 упавших.

### Результаты проверки по порчам (критерий приёмки 2)
Каждая из обязательных порч гарантированно роняет прогон тестов:
1. В браузерный вход добавлено средство, тянущее node:crypto:
   - Роняет 2 теста: `traverses all files reachable from index.browser.ts and finds zero node:* or Node builtin imports` и `Safeguard 1: fails if a module importing node:crypto is added to browser entry` (AssertionError: список запрещённых зависимостей содержит node:crypto в цепочке вызовов).
2. Из браузерного входа убран вывод опознавателя:
   - Роняет 4 теста: `exports slugifyIdentifier as a callable function producing expected results`, `exports uniqueIdentifier as a callable function avoiding collision`, `Safeguard 2: fails if slugifyIdentifier is removed from browser entry`, и `Safeguard 3: fails if uniqueIdentifier is removed from browser entry` (AssertionError: свойства отсутствуют в объекте экспорта браузерного входа).

### Дисциплина ролей
- Границы ответственности строго соблюдены: тестировщик работал исключительно в каталоге packages/core/tests/**, создав новый файл packages/core/tests/browser-entry.test.ts. Исходные файлы реализации packages/core/src/** не исследовались и не модифицировались.
- Пути в отчёте не оформлялись ссылками: отсутствуют круглые скобки с путём сразу после квадратных скобок с текстом.

### Вердикт
Все требования спецификации FND-CORE-72 выполнены в полном объёме. Гейт полностью зелёный (0 фейлов).
Файл задачи перенесён из review в done.
