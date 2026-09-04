/**
 * @krona/api
 * Composition root and HTTP server entrypoint.
 * Minimal scaffold stub (to be populated by KRONA-DEV-02).
 */
export const API_APP_NAME = 'krona-api';
export async function startApi() {
    console.log(`[${API_APP_NAME}] Starting minimal scaffold stub...`);
    console.log(`[${API_APP_NAME}] Ready (stub mode)`);
}
if (process.env.NODE_ENV !== 'test' && import.meta.url === `file://${process.argv[1]}`) {
    void startApi();
}
//# sourceMappingURL=index.js.map