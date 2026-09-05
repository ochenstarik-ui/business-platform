import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

type PackageManifest = Readonly<{
  dependencies?: Readonly<Record<string, string>>;
  devDependencies?: Readonly<Record<string, string>>;
}>;

type PackageLock = Readonly<{
  packages: Readonly<Record<string, { version?: string }>>;
}>;

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf8')) as T;
}

describe('API runtime dependency lock', () => {
  it('uses the workspace-locked version for every shared build dependency', async () => {
    const apiDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const root = resolve(apiDirectory, '../..');
    const runtimeDirectory = resolve(apiDirectory, 'runtime');
    const [runtimeManifest, runtimeLock, workspaceLock] = await Promise.all([
      readJson<PackageManifest>(resolve(runtimeDirectory, 'package.json')),
      readJson<PackageLock>(resolve(runtimeDirectory, 'package-lock.json')),
      readJson<PackageLock>(resolve(root, 'package-lock.json')),
    ]);
    const runtimePackages = {
      ...runtimeManifest.dependencies,
      ...runtimeManifest.devDependencies,
    };
    const shared = Object.keys(runtimePackages).filter(
      (name) => workspaceLock.packages[`node_modules/${name}`]?.version !== undefined,
    );

    expect(shared.length).toBeGreaterThan(0);
    for (const name of shared) {
      const workspaceVersion = workspaceLock.packages[`node_modules/${name}`]?.version;
      expect(runtimePackages[name], `${name} manifest version`).toBe(workspaceVersion);
      expect(runtimeLock.packages[`node_modules/${name}`]?.version, `${name} lock version`).toBe(
        workspaceVersion,
      );
    }
  });
});
