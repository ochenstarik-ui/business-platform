import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import { checkDependencies, type DependencyStatus } from './readiness.js';

type ReadinessCheck = () => Promise<DependencyStatus>;

function sendJson(response: ServerResponse, statusCode: number, body: unknown): void {
  response.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

export function createApiServer(
  readinessCheck: ReadinessCheck = () => checkDependencies(process.env),
): Server {
  return createServer((request: IncomingMessage, response: ServerResponse) => {
    response.setHeader('x-request-id', request.headers['x-request-id'] ?? randomUUID());
    if (request.method === 'GET' && request.url === '/health') {
      sendJson(response, 200, { status: 'ok' });
      return;
    }
    if (request.method === 'GET' && request.url === '/ready') {
      void readinessCheck()
        .then((dependencies) => {
          const ready = dependencies.postgres && dependencies.redis;
          sendJson(response, ready ? 200 : 503, {
            status: ready ? 'ready' : 'not_ready',
            dependencies,
          });
        })
        .catch(() => sendJson(response, 503, { status: 'not_ready' }));
      return;
    }
    sendJson(response, 404, { status: 'not_found' });
  });
}

export async function startApi(): Promise<void> {
  const port = Number.parseInt(process.env.PORT ?? '3000', 10);
  const host = process.env.HOST ?? '0.0.0.0';
  const server = createApiServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  console.log(JSON.stringify({ level: 'info', message: 'api_started', host, port }));
}
