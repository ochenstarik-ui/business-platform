# FND-CFG-18 — сроки жизни сессии в настройках

> Полоса `pair2`, пакет `packages/config` — свой для полосы. Ветка: `pair2/session-ttl`.
> Кодер — только `packages/config/src/**`, тестировщик — только `packages/config/tests/**`.

## Зачем

Сроки жизни токенов сессии сейчас зашиты числами прямо в коде:

```
const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
```

Это `apps/api/src/session.ts`, и поменять их нельзя иначе как правкой кода с выкладкой.
А менять придётся: пятнадцать минут на рабочий токен — разумная умолчательная величина,
но для организации с жёсткой политикой она велика, а для склада с планшетом в руках — мала.

Сейчас нужна только **читалка настроек** в своём пакете. Переключение `session.ts` на неё —
отдельная задача полосы `pair3`, чтобы не ломать чужой пакет из этой ветки.

Проверено поиском: `ACCESS_TOKEN_TTL`, `REFRESH_TOKEN_TTL`, `SESSION_TTL` в
`packages/config` и `.env.example` не встречаются; в `session.ts` это локальные константы.

## Что сделать

Новый файл `packages/config/src/session-ttl.ts`, экспорт из `packages/config/src/index.ts`
тем же способом, что соседние файлы (`export * from …`). Импорт из `@krona/core` —
с построчным `/* eslint-disable boundaries/dependencies */`, как в соседях.

```
export const SESSION_TTL_ENV: Readonly<{
  accessSeconds: 'SESSION_ACCESS_TTL_SECONDS';
  refreshSeconds: 'SESSION_REFRESH_TTL_SECONDS';
}>;

export type SessionTtlConfig = Readonly<{
  accessTtlMs: number;
  refreshTtlMs: number;
}>;

export function readSessionTtlConfig(
  env: Readonly<Record<string, string | undefined>>,
): Result<SessionTtlConfig, ValidationError>;
```

### Правила

Значение, пустое после обрезки пробелов, — **отсутствующее**: берётся значение по умолчанию.
Отказы — `{ field: <имя ключа окружения>, reason }`, **первый** найденный; поля проверяются
в порядке `accessSeconds`, `refreshSeconds`.

1. Разбор строгий: только цифры, допустим ведущий `+`, пробелы по краям обрезаются.
   `'900.0'`, `'9e2'`, `'0x384'`, `'900abc'`, отрицательные — `invalid_value`.
   `Number.parseInt` с хвостовым мусором не использовать.
2. `SESSION_ACCESS_TTL_SECONDS` — по умолчанию `900` (15 минут). Целое от `60` до `3600`.
   Меньше минуты — человек не успеет ничего сделать; больше часа — украденный токен живёт
   слишком долго.
3. `SESSION_REFRESH_TTL_SECONDS` — по умолчанию `2592000` (30 суток). Целое от `3600`
   до `7776000` (90 суток).
4. **Рабочий токен не может жить дольше токена продления**: если `accessSeconds` больше
   `refreshSeconds` — `{ field: 'SESSION_REFRESH_TTL_SECONDS', reason: 'invalid_value' }`.
   Иначе продление теряет смысл: сессия кончится раньше, чем её можно будет продлить.
5. Результат — в миллисекундах, заморожен. `process.env` модуль не читает.

## Чего не делать

- `apps/api/src/session.ts` не трогать: переключение на настройки — задача другой полосы.
- Сам разбор и выпуск токенов не трогать.
- `apps/api/.env.example` не трогать: ключи туда добавит задача, которая начнёт их читать.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. Закрепить:

- пустое окружение — значения по умолчанию: 900 000 и 2 592 000 000 миллисекунд;
- границы: `60` и `3600` проходят, `59` и `3601` — `invalid_value`;
  `3600` и `7776000` проходят, `3599` и `7776001` — отказ;
- **главное**: `SESSION_ACCESS_TTL_SECONDS=3600` вместе с `SESSION_REFRESH_TTL_SECONDS=3600`
  проходит (равенство допустимо), а `SESSION_ACCESS_TTL_SECONDS=3600` с
  `SESSION_REFRESH_TTL_SECONDS=3599` — отказ по полю продления, а не по рабочему токену;
- строгий разбор: `'900.0'`, `'9e2'`, `'0x384'`, `'900abc'`, `'-900'` — отказ; `'+900'` проходит;
- пустая строка и пробелы — значение по умолчанию, не отказ;
- порядок отказов: неверны оба ключа — отказ по `SESSION_ACCESS_TTL_SECONDS`;
- модуль не читает `process.env`: подмена `process.env.SESSION_ACCESS_TTL_SECONDS`
  результат не меняет;
- результат заморожен.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../packages/config/...`).

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/session-ttl`
- **Что сделано в [`../../../packages/config/src/session-ttl.ts`](../../../packages/config/src/session-ttl.ts) и [`../../../packages/config/src/index.ts`](../../../packages/config/src/index.ts):**
  1. Экспортирована именованная константа `SESSION_TTL_ENV`:
     - `accessSeconds: 'SESSION_ACCESS_TTL_SECONDS'`
     - `refreshSeconds: 'SESSION_REFRESH_TTL_SECONDS'`
     - Объект заморожен через `Object.freeze()`.
  2. Экспортирован тип конфигурации `SessionTtlConfig`:
     - `accessTtlMs: number`
     - `refreshTtlMs: number`
  3. Реализована функция чтения конфигурации `readSessionTtlConfig(env)`:
     - Функция является чистой, глобальный `process.env` не читается, значения берутся строго из переданного объекта `env`.
     - Отсутствующее значение, `undefined`, `null`, пустая строка или строка из одних пробелов после обрезки (`trim()`) считаются отсутствием параметра и приводят к подстановке значения по умолчанию (`900` секунд для `accessSeconds`, `2592000` секунд для `refreshSeconds`).
     - Реализован строгий разбор целых чисел (`parseStrictInt`): поддерживаются только цифры с необязательным ведущим знаком `+` (`/^\+?\d+$/`), внешние пробелы обрезаются; строки вроде `'900.0'`, `'9e2'`, `'0x384'`, `'900abc'`, отрицательные числа и `Number.parseInt` с хвостовым мусором отклоняются с `invalid_value`.
     - Проверяются границы значений:
       - `SESSION_ACCESS_TTL_SECONDS`: от `60` до `3600` секунд включительно. Выход за границы возвращает `{ field: 'SESSION_ACCESS_TTL_SECONDS', reason: 'invalid_value' }`.
       - `SESSION_REFRESH_TTL_SECONDS`: от `3600` до `7776000` секунд включительно. Выход за границы возвращает `{ field: 'SESSION_REFRESH_TTL_SECONDS', reason: 'invalid_value' }`.
     - Порядок проверок: сначала проверяется `accessSeconds`, затем `refreshSeconds`. При невалидности обоих полей возвращается отказ по первому полю `SESSION_ACCESS_TTL_SECONDS`.
     - Инвариант времени жизни токенов: рабочий токен не может жить дольше токена продления (`accessSeconds > refreshSeconds`), при нарушении возвращается `{ field: 'SESSION_REFRESH_TTL_SECONDS', reason: 'invalid_value' }`. Равенство (`accessSeconds === refreshSeconds`, например 3600 и 3600) допустимо.
     - Результат переводится в миллисекунды (`accessTtlMs = accessSeconds * 1000`, `refreshTtlMs = refreshSeconds * 1000`) и замораживается через `Object.freeze()`.
  4. В [`../../../packages/config/src/index.ts`](../../../packages/config/src/index.ts) добавлен реэкспорт `export * from './session-ttl.js'`.
  5. Все заглушки «не реализовано» убраны, реализация завершена полностью.
  6. Дисциплина ролей ([`PAIRED-TESTING.md`](../../../agents/PAIRED-TESTING.md)) строго соблюдена: кодер работал исключительно в пределах `packages/config/src/**`, файлы тестов (`tests/**`) не исследовались и не изменялись.
  7. Двухмодельная оркестрация: черновик реализации подготовлен на Flash (high), детальный аудит краевых случаев, инвариантов и устойчивости к мутациям выполнен с участием Gemini Pro (high).
- **Гейт (полный локальный прогон):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (182 файла тестов успешно, 1 пропущен; 7330 проверок пройдено, 0 падений).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов монорепозитория собраны через Turborepo).
- **Что спорно:**
  - Спорных моментов нет, все требования спецификации FND-CFG-18 выполнены в точности.
