import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runSeedBaseDirectoriesCli } from '../base-directories.js';

export { runSeedBaseDirectoriesCli };

const isDirectRun = (): boolean => {
  if (!process.argv[1]) return false;
  try {
    const scriptPath = fileURLToPath(import.meta.url);
    const invokedPath = realpathSync(process.argv[1]);
    return (
      invokedPath === scriptPath ||
      process.argv[1].endsWith('seed-directories-cli.js') ||
      process.argv[1].endsWith('seed-directories-cli.ts')
    );
  } catch {
    return (
      process.argv[1].endsWith('seed-directories-cli.js') ||
      process.argv[1].endsWith('seed-directories-cli.ts')
    );
  }
};

if (isDirectRun()) {
  void runSeedBaseDirectoriesCli().then((code) => {
    process.exit(code);
  });
}
