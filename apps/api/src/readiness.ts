import { execFile } from 'node:child_process';
import { connect } from 'node:net';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type DependencyStatus = Readonly<{ postgres: boolean; redis: boolean }>;

async function checkPostgres(databaseUrl: string): Promise<boolean> {
  try {
    await execFileAsync(
      'psql',
      [databaseUrl, '--no-psqlrc', '--tuples-only', '--command', 'SELECT 1'],
      {
        timeout: 2_000,
      },
    );
    return true;
  } catch {
    return false;
  }
}

async function checkRedis(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const finish = (ready: boolean): void => {
      socket.destroy();
      resolve(ready);
    };
    socket.setTimeout(2_000);
    socket.once('connect', () => socket.write('*1\r\n$4\r\nPING\r\n'));
    socket.once('data', (chunk) => finish(chunk.toString('utf8').startsWith('+PONG')));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => resolve(false));
  });
}

export async function checkDependencies(environment: NodeJS.ProcessEnv): Promise<DependencyStatus> {
  const databaseUrl = environment.DATABASE_URL ?? '';
  const redisHost = environment.REDIS_HOST ?? 'redis';
  const redisPort = Number.parseInt(environment.REDIS_PORT ?? '6379', 10);
  const [postgres, redis] = await Promise.all([
    databaseUrl === '' ? Promise.resolve(false) : checkPostgres(databaseUrl),
    checkRedis(redisHost, redisPort),
  ]);
  return { postgres, redis };
}
