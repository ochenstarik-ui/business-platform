/**
 * Генератор демонстрационных данных для сценариев BF-01/BF-02.
 * Согласно PILOT-1-CODEBASE-LAYOUT.md §7 / F-17.
 */

export function seedDemoTenant() {
  return {
    tenantName: 'Demo Company Ltd',
    usersCreated: 5,
  };
}
