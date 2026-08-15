/**
 * Сценарии нагрузочного тестирования k6.
 * Согласно PILOT-1-CODEBASE-LAYOUT.md §1.
 */

export const k6Config = {
  vus: 10,
  duration: '30s',
};
