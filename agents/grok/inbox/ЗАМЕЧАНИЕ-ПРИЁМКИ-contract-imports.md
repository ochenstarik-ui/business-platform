# Замечание приёмки (grok) — импорт ядра через границу пакета

> Возврат по веткам `grok/resolve-load-order` (FND-CONTRACT-1) и `grok/validate-manifest` (FND-CONTRACT-2).
> НЕ приняты. Причина — нарушение границы пакета. Исправить на тех же ветках и снова в review.

## Что не так
Обе реализации импортируют ядро **глубоким относительным путём во внутренние файлы соседнего пакета**:

```ts
import { err, ok, type Result } from '../../core/src/result.js';
import { ValidationError } from '../../core/src/errors.js';
```

Это лезет напрямую в `packages/core/src/*.js` мимо публичного входа пакета. Так нельзя:
- Ломает инкапсуляцию пакета и зависит от внутренней раскладки файлов `@krona/core`.
- Расходится с сигнатурой задания (`import { type Result, ValidationError } from '@krona/core';`).
- Расходится с конвенцией репозитория: существующий `packages/contracts/src/types.ts` импортит `from '@krona/core'`, и все остальные ветки фундамента (pair2 config, pair3 api, pair4 db) — тоже.

## Как починить (оба файла)
`packages/contracts/src/load-order.ts` и `packages/contracts/src/validate-manifest.ts`:

```ts
/* eslint-disable boundaries/dependencies */
import { type Result, ok, err, ValidationError } from '@krona/core';
import { type BlockManifest } from './BlockContract.js';
```

`@krona/core` уже в зависимостях `packages/contracts/package.json` и экспортирует `ok/err/Result/ValidationError` из публичного входа (см. `types.ts`, pair2/pair3/pair4). Если `eslint-plugin-boundaries` заругается — построчный/файловый `/* eslint-disable boundaries/dependencies */` как в `packages/config/src/settings-schema.ts`. Ничего больше не менять — логика топо-сортировки и валидации принята как есть.

## Гейт
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Пушить в те же ветки `grok/resolve-load-order` и `grok/validate-manifest`, вернуть задачи в review.
