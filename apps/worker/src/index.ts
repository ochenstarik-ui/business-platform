/**
 * Фоновые процессы: Transactional Outbox publisher, BullMQ jobs, сверка регистров.
 * Согласно ADR-004 / 38-BACKGROUND-JOBS.md / PILOT-1-CODEBASE-LAYOUT.md.
 */

export function startWorker() {
  return {
    status: 'running',
    jobs: ['outbox-publisher', 'inventory-reconciliation'],
  };
}

if (process.env.NODE_ENV !== 'test' && process.argv[1]?.endsWith('index.js')) {
  console.log('Worker started:', startWorker());
}
