import type { ConsolidatedItem } from '../repeat-guard.js';

export default {
  taskId: 'FND-DB-42',
  symbol: 'resolveAllowedColumns',
  canonicalFile: 'packages/db/src/column-allowlist.ts',
  description: 'сведение разрешённых столбцов запросов модулей к одной функции',
  scope: 'packages/db/src',
} satisfies ConsolidatedItem;
