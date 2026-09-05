import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export async function psql(databaseUrl: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync(
    'psql',
    [databaseUrl, '--no-psqlrc', '--set=ON_ERROR_STOP=1', ...args],
    { maxBuffer: 10 * 1024 * 1024 },
  );
  return stdout;
}
