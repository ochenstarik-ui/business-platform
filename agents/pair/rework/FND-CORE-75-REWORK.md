# Непройденные тесты FND-CORE-75: ключ перевода, забытый в обоих языках, проходит незамеченным

- **Ветка:** `pair/locale-keys-used-in-code`
- **Дата:** 2026-09-21
- **Тестировщик:** `agy-test`

---

## Результаты гейта

- `npm run lint` (`eslint .`) — **ПРОЙДЕН** (0 ошибок, 0 предупреждений)
- `npm run typecheck` (`tsc --build`) — **ПРОЙДЕН** (0 ошибок)
- `npm run build` (`turbo run build`) — **ПРОЙДЕН** (все 15 пакетов собраны успешно)
- `npm test` (`vitest run`) — **НЕ ПРОЙДЕН** (1 failed test из 14 021 теста в репозитории)
  - Тесты задачи `tests/locale-keys-used-in-code.test.ts` (11 тестов по К1–К4) — **ПОЛНОСТЬЮ ЗЕЛЁНЫЕ** (11 passed).

---

## Список непройденных проверок

### 1. `tests/doc-stats.test.ts > FND-DOC-1: doc-stats dynamic computation and validation gates > Критерий 2: три вида порчи обязаны ронять прогон > порча 2: пропавший ключ перевода в locales роняет scripts/check-locales.mjs`

- **Файл:** `tests/doc-stats.test.ts:191:31`
- **Чего ждал:** код возврата `0` при прогоне `scripts/check-locales.mjs` на чистом репозитории после восстановления временной порчи:
  ```ts
  // Проверяем, что после восстановления локали чистые
  const cleanRun = spawnSync(process.execPath, ['scripts/check-locales.mjs'], {
    encoding: 'utf8',
    cwd: rootDir,
  });
  expect(cleanRun.status).toBe(0);
  ```
- **Что получил:** код возврата `1` (`AssertionError: expected 1 to be +0 // Object.is equality`):
  ```text
  FAIL  tests/doc-stats.test.ts > FND-DOC-1: doc-stats dynamic computation and validation gates > Критерий 2: три вида порчи обязаны ронять прогон > порча 2: пропавший ключ перевода в locales роняет scripts/check-locales.mjs
  AssertionError: expected 1 to be +0 // Object.is equality

  - Expected
  + Received

  - 0
  + 1

   ❯ tests/doc-stats.test.ts:191:31
      189|         cwd: rootDir,
      190|       });
      191|       expect(cleanRun.status).toBe(0);
         |                               ^
      192|     });
  ```

---

## Диагноз и причина отказа

1. **Коллизия в требованиях:**
   - В задании `FND-CORE-75` (раздел «Гейт») указано:
     > *«npm run lint && npm run typecheck && npm test && npm run build — зелёные. Ожидаемое исключение: node scripts/check-locales.mjs станет красной на настоящем дереве, потому что найдёт настоящую дыру. Это не повод её чинить и не повод ослаблять проверку — это повод написать в отчёте, что именно найдено.»*
   - И в пункте 5 раздела «Что сделать»:
     > *«Самого ключа auth.errors.mfaRequired в локали не добавлять... Значит после вашей правки проверка локалей станет красной, и это правильный результат»*.
   - Однако в наборе тестов репозитория есть `tests/doc-stats.test.ts` (написанный ранее в задаче FND-DOC-1), который запускает `scripts/check-locales.mjs` через `spawnSync` и требует `cleanRun.status === 0`.
   - Поскольку `node scripts/check-locales.mjs` теперь проверяет живой код репозитория и находит 52 отсутствующих ключа (включая `common:auth.errors.mfaRequired`), скрипт справедливо завершается с кодом `1`. Из-за этого тест `tests/doc-stats.test.ts` падает, и общий гейт `npm test` становится красным (1 failed test).

2. **Соблюдение регламента (`agents/PAIRED-TESTING.md`, `agents/pair/PAIR-LOOP.md`):**
   - Инструкция гейта категорична:
     > *«⚠️ "Зелёное" = ты РЕАЛЬНО прогнал npm test и там 0 фейлов. Заглушка throw 'не реализовано', красные/непройденные тесты, пропущенный прогон — это НЕ зелёное: переноси в rework, НИКОГДА не в done.»*
     > *«Ожидания под наблюдаемое поведение НЕ подгоняй: расходится с заданием — это находка, а не повод переписать тест.»*
   - Тестировщик не имеет права ослаблять или менять тест `tests/doc-stats.test.ts` под наблюдаемое поведение.
   - Кодер (`agy-codex`) также не имеет права трогать `tests/**`.
   - Поэтому задача переносится в `agents/pair/rework/`.

---

## Дальнейшие шаги

Коллизию необходимо разрешить:
- Либо ревьюер согласует адаптацию/обновление теста `tests/doc-stats.test.ts` (или параметров запуска `scripts/check-locales.mjs` в нём).
- Либо в `scripts/check-locales.mjs` / окружении будет предусмотрен механизм изоляции/конфигурации (например, проверка кода по флагу или переменной окружения, если это согласует постановщик).
- Либо ревьюер заполнит недостающие ключи локалей перед интеграцией.
