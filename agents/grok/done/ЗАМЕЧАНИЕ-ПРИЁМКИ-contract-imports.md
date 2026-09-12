# Отчёт: замечание приёмки — импорт ядра через границу пакета

- **Замечание:** `../inbox/ЗАМЕЧАНИЕ-ПРИЁМКИ-contract-imports.md`
- **Ветки:** `grok/resolve-load-order` (FND-CONTRACT-1), `grok/validate-manifest` (FND-CONTRACT-2)
- **Состояние:** доработка в review (см. отчёты FND-CONTRACT-1/2)

## Суть
Обе реализации переведены на `import { … } from '@krona/core'`.
Для зелёного `npm run build` (admin/Vite) у `@krona/contracts` добавлен `index.browser.ts` + `exports.browser`, иначе barrel `@krona/core` тащит `node:crypto`.
