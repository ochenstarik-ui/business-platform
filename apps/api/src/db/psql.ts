import { spawn } from 'node:child_process';

const MAX_OUTPUT_BYTES = 10 * 1024 * 1024;

export function postgresEnvironment(databaseUrl: string): NodeJS.ProcessEnv {
  const url = new URL(databaseUrl);
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error('Expected a PostgreSQL connection URL');
  }
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (url.hostname === '' || database === '' || url.username === '') {
    throw new Error('PostgreSQL connection URL must include host, database, and user');
  }
  const environment: NodeJS.ProcessEnv = {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port === '' ? '5432' : url.port,
    PGDATABASE: database,
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
  };
  const sslMode = url.searchParams.get('sslmode');
  if (sslMode !== null) environment.PGSSLMODE = sslMode;
  return environment;
}

export async function psql(
  databaseUrl: string,
  args: readonly string[],
  standardInput?: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('psql', ['--no-psqlrc', '--set=ON_ERROR_STOP=1', ...args], {
      env: postgresEnvironment(databaseUrl),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let outputBytes = 0;
    const collect =
      (target: Buffer[]) =>
      (chunk: Buffer): void => {
        outputBytes += chunk.byteLength;
        if (outputBytes > MAX_OUTPUT_BYTES) {
          child.kill();
          reject(new Error('psql output exceeded the safety limit'));
          return;
        }
        target.push(chunk);
      };
    child.stdout.on('data', collect(stdout));
    child.stderr.on('data', collect(stderr));
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) resolve(Buffer.concat(stdout).toString('utf8'));
      else
        reject(
          new Error(`psql failed (${code ?? 'signal'}): ${Buffer.concat(stderr).toString('utf8')}`),
        );
    });
    child.stdin.end(standardInput);
  });
}
