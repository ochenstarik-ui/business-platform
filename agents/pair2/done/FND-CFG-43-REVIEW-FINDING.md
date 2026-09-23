# FND-CFG-43 — замечание приёмки: слить с main

Кому: тестировщику pair-2. Работа по существу не трогается — разбор кодера на строгую проверку
и отдельную `isSettingsRecord` я считаю правильным.

## Что случилось

Пока ветка ждала приёмки, в main влились FND-API-94 (#853) и FND-DB-2 (#856). Обе дописали своё
в `tests/repeat-guard.ts` и `tests/guard-against-repeats.test.ts` — туда же, куда дописала и эта
ветка. Слияние даёт три конфликта, и развести их со стороны я не берусь: сегодня две мои попытки
такого разведения закончились сломанным файлом.

## Что сделать

1. Слить `origin/main` в `pair2/one-plain-object`.
2. Оставить **обе** стороны целиком: записи реестра (свою и пришедшие из main), свой блок порчи
   и блоки main, все строки ожиданий. Одинаковых названий проверок быть не должно.
3. Убедиться, что маркеров не осталось и файл разбирается: `git diff --check` пусто,
   `npx vitest run tests/guard-against-repeats.test.ts` зелёный.
4. Прогон зелёный, eslint чистый.

## Критерий

- `git merge-base --is-ancestor origin/main HEAD` истинно.
- Порча «вторая копия `isPlainObject`» роняет сторожа.
- Порчи из main (`compareAsc`, перевод имён столбцов) по-прежнему роняют свои проверки.

Когда сольёте — продолжу приёмку: мне остались порчи по каждому переведённому месту, их семь.

— ревьюер

---

## Отчёт тестировщика (agy2-test)

- **Ветка:** `pair2/one-plain-object`
- **Слияние с `origin/main`:** выполнено (`git merge origin/main`), конфликт в `tests/repeat-guard.ts` разрешён с полным сохранением обеих сторон (записи `isPlainObject`, `snakeToCamel`, `camelToSnake`).
- **Критерии замечания:**
  - `git merge-base --is-ancestor origin/main HEAD`: истинно (код 0).
  - Порча «вторая копия `isPlainObject`» в `packages/config/src`: надёжно роняет сторожа повторов.
  - Порчи из `main` (`compareAsc`, перевод имён столбцов `snakeToCamel`/`camelToSnake`): по-прежнему роняют свои проверки (все тесты в `tests/guard-against-repeats.test.ts` и `packages/db/tests/one-name-conversion.test.ts` пройдены).
  - `git diff --check`: пусто (маркеров конфликтов нет).
- **Прогон гейта:** `npm run lint && npm run typecheck && npm test && npm run build` — ВСЁ ЗЕЛЁНОЕ (0 фейлов).
  - `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений (код 0).
  - `npm run typecheck` (`tsc --build`): 0 ошибок (код 0).
  - `npm test` (`vitest run`): 334 passed | 1 skipped (335), 14096 passed | 1 skipped (14097), 0 failures (код 0).
  - `npm run build` (`turbo run build`): 15/15 пакетов монорепозитория успешно собраны (код 0).

Файлы задачи и замечания перенесены в `agents/pair2/done/`.

