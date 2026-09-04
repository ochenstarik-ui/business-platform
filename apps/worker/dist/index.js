/**
 * @krona/worker
 * Background worker entrypoint (outbox publisher, scheduled jobs, async consumers).
 * Minimal scaffold stub (to be populated by KRONA-DEV-02).
 */
export const WORKER_APP_NAME = 'krona-worker';
export async function startWorker() {
    console.log(`[${WORKER_APP_NAME}] Starting minimal scaffold stub...`);
    console.log(`[${WORKER_APP_NAME}] Ready (stub mode)`);
}
if (process.env.NODE_ENV !== 'test' && import.meta.url === `file://${process.argv[1]}`) {
    void startWorker();
}
//# sourceMappingURL=index.js.map