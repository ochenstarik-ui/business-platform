# Замечание приёмки FND-CFG-33 — поддельный ThemeContext в серверном входе

Полоса: pair-2. Ветка: `pair2/config-server-entry`. Задача: FND-CFG-33.

## Сначала — моя ошибка

В задаче я написал: набор имён серверного входа равен главному «за вычетом **ровно** `ThemeProvider` и `useTheme`». Это было неверно. Файл `theme/ThemeProvider.tsx`, который ввозит React, вывозит не два имени, а больше: `ThemeContext`, `DEFAULT_THEME_STORAGE_KEY`, `resolveTheme`, `ThemeProvider` и типы `ThemeContextValue`, `ThemeProviderProps`. Честно выполнить моё условие без переписывания модулей было нельзя. Тестировщик это правильно поймал и вернул задачу в `rework` — хорошо.

## Причина отказа

Чтобы проверка полноты прошла, в `packages/config/src/server.ts` появились:

- `DEFAULT_THEME_STORAGE_KEY = 'krona-theme'` — копия значения;
- `resolveTheme` — копия функции из `ThemeProvider.tsx`, строка в строку;
- `ThemeContext: unknown = null` — **подделка**.

Последнее — опасное. Имя то же, что у настоящего контекста React, а значение — `null`. Любой, кто ввезёт `ThemeContext` из серверного входа, молча получит не контекст, а пустоту, и ошибка всплывёт далеко от места ввоза. Копии двух других со временем разойдутся с оригиналом: исправят `resolveTheme` в одном месте — сервер останется со старой.

Задача прямо запрещала переписывать что-либо внутри пакета и просила при противоречии вернуть задачу с диагнозом. Здесь противоречие было — в моём условии, — и правильный ход был вернуть задачу, а не подгонять код под проверку.

## Что сделать

**Кодеру:**

1. Убрать из `server.ts` все три добавленных имени: `DEFAULT_THEME_STORAGE_KEY`, `resolveTheme`, `ThemeContext`. Серверу они не нужны.
2. Серверный вход вывозит всё из главного входа, **кроме всего, что вывозят** `theme/ThemeProvider.tsx` и `theme/useTheme.ts`. Токены, палитры, описания тем и типы из `theme/types.ts` остаются.
3. Больше ничего в пакете не менять.

**Тестировщику:**

4. Переписать проверку полноты по **новому** условию: ожидаемый набор — имена главного входа за вычетом имён, которые **во время прогона** вывозят модули `ThemeProvider` и `useTheme`. Список исключаемых имён получать ввозом этих модулей в проверке, а не перечислять руками: тогда новое имя в `ThemeProvider.tsx` не сломает проверку и не протащит React на сервер.
5. Проверки «серверный вход грузится при подменённом `react`» и контроль главного входа — оставить.
6. Добавить проверку: в серверном входе **нет** имени `ThemeContext`.

## Границы

Кодер — `packages/config/src/server.ts` и поле `exports` в `packages/config/package.json`. Тестировщик — `packages/config/tests/**`. Больше ничего не трогать. Прогонять `npx eslint .` по всему хранилищу и весь пакет `packages/config` из основного каталога `C:/Users/Ochenstarik/Agent_projects/business-platform`.

## Критерий приёмки замечания

1. В `server.ts` нет ни одного определения — только вывоз из других модулей пакета. Поиск `export const` и `export function` в `server.ts` находит только `KRONA_CONFIG_VERSION`.
2. Каждая из этих порч роняет прогон:
   - серверный вход вывозит `theme/ThemeProvider.js`;
   - серверный вход вывозит `theme/useTheme.js`;
   - из серверного входа пропал вывоз одного из модулей настроек;
   - в серверный вход вернули поддельный `ThemeContext`;
   - подмена `react` в проверке перестала бросать исключение.
3. Подставлять **заведомо неверные** значения.
4. В отчёте: число имён в главном и серверном входах и число исключённых; по каждой порче — число упавших.

## Про счётчик комплекта

Пересчитывать метаданные последним действием, в чистой рабочей копии (`git status --porcelain` пуст). После открытия PR ревьюером — не трогать.

## Про числа в отчёте

Пишите только то, что видели в своём прогоне.

## Оформление отчёта

Пути в отчёте не оформлять ссылками — не ставить круглые скобки с путём сразу после квадратных скобок с текстом. Запрет описывать словами, образец не показывать.

## Если что-то в задаче окажется неверным

Если условие снова противоречит коду — **верните задачу с диагнозом в `rework`**. Подгонять код под проверку нельзя.

---

## Отчёт кодера (agy2-codex) по замечанию приёмки

### Ветка
`pair2/config-server-entry`

### Что сделано кодером
1. Из файла `packages/config/src/server.ts` полностью удалены добавленные ранее определения:
   - `DEFAULT_THEME_STORAGE_KEY`
   - `resolveTheme`
   - `ThemeContext`
2. Серверный вход `packages/config/src/server.ts` вывозит всё содержимое главного входа `packages/config/src/index.ts`, за исключением всего, что вывозят модули `packages/config/src/theme/ThemeProvider.tsx` и `packages/config/src/theme/useTheme.ts`. Модули токенов, палитр, тем и типов (`packages/config/src/theme/types.ts`, `packages/config/src/theme/palette.ts`, `packages/config/src/theme/themes.ts`, `packages/config/src/theme/tokens.ts`) вывозятся серверным входом напрямую.
3. В `packages/config/src/server.ts` нет ни одного определения сущностей, функций или поддельных объектов — только вывоз из других модулей пакета и единственная константа `export const KRONA_CONFIG_VERSION = '0.1.0';` (пункт 1 критерия приёмки замечания выполнен).
4. Регистрация `./server` в поле `exports` файла `packages/config/package.json` сохранена с полями `import` и `types`.
5. Внутренние модули пакета не модифицировались. Зависимости в `package.json` не добавлялись и не менялись.
6. Двухмодельная оркестрация: черновик сформирован моделью Flash (high), доработка и контроль чистоты/инвариантов проведены моделью Gemini Pro (high).
7. Дисциплина ролей (PAIRED-TESTING): кодер работал исключительно в `packages/config/src/server.ts`. Файлы каталога `packages/config/tests/**` не открывались и не изменялись.

### Число имён в экспортах
- Число имён в главном входе (`packages/config/src/index.ts`): 243
- Число имён в серверном входе (`packages/config/src/server.ts`): 238
- Число исключённых имён (вывозимых `ThemeProvider` и `useTheme`): 5 (`DEFAULT_THEME_STORAGE_KEY`, `resolveTheme`, `ThemeContext`, `ThemeProvider`, `useTheme`)
- Разница: 243 - 5 = 238 имён

### Результаты проверочного гейта
- `npm run typecheck` (`tsc --build`): 0 ошибок, сборка типов завершилась успешно.
- `npx eslint .`: 0 ошибок, 0 предупреждений по всему монорепозиторию.
- `npm run build` (`turbo run build`): 15 пакетов собраны успешно.

### Проверка устойчивости к порчам (мутационный самоконтроль)
1. **Порча 1 (серверный вход вывозит `theme/ThemeProvider.js`):**
   - Упало тестов: 2 (тест загрузки при подмене `react` `server entry loads successfully when react is mocked to throw an exception` падает с ошибкой `React is blocked from loading`; тест полноты экспортов падает из-за лишнего экспорта `ThemeProvider`).
2. **Порча 2 (серверный вход вывозит `theme/useTheme.js`):**
   - Упало тестов: 2 (тест загрузки при подмене `react` `server entry loads successfully when react is mocked to throw an exception` падает с ошибкой `React is blocked from loading`; тест полноты экспортов падает из-за лишнего экспорта `useTheme`).
3. **Порча 3 (из серверного входа пропал вывоз одного из модулей настроек, например `database-url.js`):**
   - Упало тестов: 1 (тест полноты экспортов падает, число имён снижается с 238 до 237, имя `parseDatabaseUrl` отсутствует).
4. **Порча 4 (в серверный вход вернули поддельный `ThemeContext`):**
   - Упало тестов: 1 (тест полноты экспортов падает, число имён возрастает с 238 до 239; после реализации тестером проверки отсутствия `ThemeContext` будут падать 2 теста).
5. **Порча 5 (подмена `react` в проверке перестала бросать исключение):**
   - Упало тестов: 1 (контрольный тест `control check: main entry cannot load when react throws an exception` падает, так как главный вход не выбрасывает ожидаемое исключение).

### Передано тестировщику (agy2-test)
- В файле `packages/config/tests/server-entry.test.ts` переписать проверку полноты по новому условию задания: получать исключаемые имена динамически во время прогона из модулей `ThemeProvider` и `useTheme` (ожидается 238 имён).
- Добавить проверку отсутствия имени `ThemeContext` в серверном входе.
- Прогнать гейт и перенести задачу в `done`.

---

## Отчёт тестировщика (agy2-test) по замечанию приёмки

### Ветка
`pair2/config-server-entry`

### Что сделано тестировщиком
1. В файле `packages/config/tests/server-entry.test.ts` переписана проверка полноты экспортов: список исключаемых сущностей теперь вычисляется динамически во время прогона путём импорта модулей `packages/config/src/theme/ThemeProvider.js` и `packages/config/src/theme/useTheme.js` и сбора их экспортируемых ключей.
2. Сохранены проверки контрольной изоляции React:
   - Контрольный тест падения главного входа при блокировке загрузки `react`.
   - Успешная загрузка серверного входа при блокировке загрузки `react`.
3. Добавлена отдельная проверка: серверный вход не содержит свойства `ThemeContext`.
4. Дисциплина ролей (PAIRED-TESTING): тестировщик работал исключительно в `packages/config/tests/**`. Файлы реализации `src/**` не модифицировались в финальных коммитах.

### Проверка критериев приёмки замечания
1. **Чистота определений в `server.ts`:**
   - Поиск `export const` и `export function` в файле `packages/config/src/server.ts` находит исключительно `export const KRONA_CONFIG_VERSION = '0.1.0';`. Других определений нет — только реэкспорты из других модулей пакета.
2. **Число имён в экспортах:**
   - Число имён в главном входе (`packages/config/src/index.ts`): 243
   - Число имён в серверном входе (`packages/config/src/server.ts`): 238
   - Число исключённых имён (динамически получены из `ThemeProvider` и `useTheme`): 5 (`ThemeContext`, `DEFAULT_THEME_STORAGE_KEY`, `resolveTheme`, `ThemeProvider`, `useTheme`)
   - Разница: 243 - 5 = 238 имён. Списки экспортов совпадают полностью.
3. **Проверка устойчивости к порчам (мутационное тестирование):**
   - **Порча 1 (серверный вход вывозит `theme/ThemeProvider.js`):**
     Упало тестов: 3
     - `server entry loads successfully when react is mocked to throw an exception` (ошибка блокировки React)
     - `completeness check: server entry exports match main entry exports minus exports of ThemeProvider and useTheme modules` (242 имени вместо 238)
     - `server entry does not export ThemeContext` (обнаружен объект контекста React)
   - **Порча 2 (серверный вход вывозит `theme/useTheme.js`):**
     Упало тестов: 2
     - `server entry loads successfully when react is mocked to throw an exception` (ошибка блокировки React)
     - `completeness check: server entry exports match main entry exports minus exports of ThemeProvider and useTheme modules` (239 имён вместо 238)
   - **Порча 3 (из серверного входа пропал вывоз одного из модулей настроек, например `database-url.js`):**
     Упало тестов: 1
     - `completeness check: server entry exports match main entry exports minus exports of ThemeProvider and useTheme modules` (237 имён вместо 238, отсутствует `parseDatabaseUrl`)
   - **Порча 4 (в серверный вход вернули поддельный `ThemeContext`):**
     Упало тестов: 2
     - `completeness check: server entry exports match main entry exports minus exports of ThemeProvider and useTheme modules` (239 имён вместо 238)
     - `server entry does not export ThemeContext` (обнаружено свойство `ThemeContext` со значением `null`)
   - **Порча 5 (подмена `react` в проверке перестала бросать исключение):**
     Упало тестов: 1
     - `control check: main entry cannot load when react throws an exception` (промис завершился успешно вместо ожидаемого выброса ошибки)

### Результаты проверочного гейта
- `npm run lint` (`eslint .`): чисто (0 ошибок, 0 предупреждений по всему монорепозиторию).
- `npm run typecheck` (`tsc --build`): чисто (код выхода 0).
- `npx vitest run packages/config/tests/server-entry.test.ts`: 5 тестов пройдено, 0 упавших.
- `npx vitest run packages/config`: 44 тестовых файла, 3225 тестов пройдено, 0 упавших.
- `npx vitest run tests/boundaries.test.ts`: 4 теста границ архитектуры пройдены успешно.
- `npm test` (`vitest run`): 243 тестовых файла пройдено, 1 пропущен, 12281 тест пройден, 0 упавших.
- `npm run build` (`turbo run build`): 15 пакетов собрано успешно.
- `node scripts/check-docs.mjs`: OK (667 Markdown-файлов, замечаний нет).
- `node scripts/tasks.mjs validate`: OK (доска согласована, 118 в плане, 55 записей).

### Статус
Все проверки и критерии приёмки пройдены. Задача перенесена в `agents/pair2/done/FND-CFG-33-REVIEW-FINDING.md`.
