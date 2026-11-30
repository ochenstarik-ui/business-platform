// Only these ordinary Markdown files can skip the app job. New locations need review.
import { spawnSync } from 'node:child_process';

const rootDocs = new Set(['README.md', 'CONTRIBUTING.md', 'CHANGELOG.md']);
const docPath = /^docs\/(?:(?:adr|erd|krona|pilot1|proposals)\/)?[A-Za-z0-9][A-Za-z0-9 _-]*\.md(?![\s\S])/;
const agentConfig = /\/(?:AGENTS|CLAUDE|GEMINI)\.md$/i;

function isDocsOnly() {
  const base = process.env.PR_BASE_SHA ?? '';
  if (process.env.GITHUB_EVENT_NAME !== 'pull_request' || !/^[0-9a-f]{40}$/.test(base)) {
    return false;
  }

  // Inspect the tree CI actually checked out. Splitting renames checks both paths.
  const diff = spawnSync('git', [
    'diff', '--raw', '-z', '--no-renames', '--no-ext-diff', '--ignore-submodules=none',
    base, 'HEAD', '--',
  ]);
  if (diff.error || diff.status !== 0) {
    console.error('Cannot read the full PR diff. Running app checks.');
    return false;
  }

  // Latin-1 preserves every byte. Raw -z emits a mode/status header and a path per change.
  const fields = diff.stdout.toString('latin1').split('\0');
  if (fields.pop() !== '' || fields.length === 0 || fields.length % 2 !== 0) return false;
  for (let i = 0; i < fields.length; i += 2) {
    const header = fields[i];
    const path = fields[i + 1];
    // 000000 represents the missing side of an addition/deletion. Reject links and executables.
    if (!/^:(?:000000|100644) (?:000000|100644) [0-9a-f]+ [0-9a-f]+ [AMD]$/.test(header)) {
      return false;
    }
    if (!rootDocs.has(path) && (!docPath.test(path) || agentConfig.test(path))) return false;
  }
  return true;
}

console.log(`docs_only=${isDocsOnly()}`);
