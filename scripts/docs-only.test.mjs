// Exercise the workflow command against real commits, including Git's path and mode encoding.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const classifier = fileURLToPath(new URL('./docs-only.mjs', import.meta.url));

test('docs-only CI gate', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'docs-only-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' };
  function git(...args) {
    return execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  }
  function write(path, contents = 'change\n') {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), contents);
  }
  function commit() {
    git('add', '-A');
    git('-c', 'user.name=CI', '-c', 'user.email=ci@example.invalid', 'commit', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  }
  function check(base, expected, event = 'pull_request') {
    const output = execFileSync(process.execPath, [classifier], {
      cwd, encoding: 'utf8', env: { ...env, PR_BASE_SHA: base, GITHUB_EVENT_NAME: event },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    assert.equal(output, `docs_only=${expected}\n`);
  }

  git('init', '-q', '--template=');
  write('README.md', 'base\n');
  const base = commit();
  await t.test('empty diff, missing revision and absent event base run app checks', () => {
    check(base, false);
    check('0'.repeat(40), false);
    check('', false);
  });

  await t.test('ordinary Markdown edits can skip only on a pull request', () => {
    write('README.md');
    write('docs/pilot1/Delivery notes.md');
    commit();
    check(base, true);
    check(base, false, 'push');
    check(base, false, 'workflow_dispatch');
  });

  for (const path of [
    '.github/workflows/validate.yml', 'scripts/check-docs.mjs', 'package.json',
    'apps/api/runtime/package-lock.json', 'tsconfig.base.json', 'docs/pilot1/config.yaml',
    'api/openapi.yaml', 'packages/core/README.md', 'docs/AGENTS.md', 'unknown',
    'docs/unusual\nname.md', 'docs/trailing-newline.md\n',
  ]) {
    await t.test(`mixed Markdown and ${JSON.stringify(path)} run app checks`, () => {
      const before = git('rev-parse', 'HEAD');
      write('README.md', path);
      write(path);
      commit();
      check(before, false);
    });
  }

  await t.test('a rename checks both the removed and added paths', () => {
    let before = git('rev-parse', 'HEAD');
    renameSync(join(cwd, 'scripts/check-docs.mjs'), join(cwd, 'docs/Renamed.md'));
    const after = commit();
    check(before, false);
    before = after;
    renameSync(join(cwd, 'docs/Renamed.md'), join(cwd, 'docs/Guide.md'));
    commit();
    check(before, true);
  });

  await t.test('symlink and executable modes run app checks', { skip: process.platform === 'win32' }, () => {
    let before = git('rev-parse', 'HEAD');
    symlinkSync('../README.md', join(cwd, 'docs/Link.md'));
    const after = commit();
    check(before, false);
    before = after;
    chmodSync(join(cwd, 'docs/Guide.md'), 0o755);
    commit();
    check(before, false);
  });
});
