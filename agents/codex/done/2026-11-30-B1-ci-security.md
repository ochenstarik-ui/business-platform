# B1 CI classifier and security audit

- Task `../inbox/2026-11-30-B1-ci-security.md`
- Agent `codex`
- Date 2026-11-30
- Branch `codex/astra62-bizplat-ci-security-20261130`

The App CI job uses the explicit Markdown allowlist in `scripts/docs-only.mjs`. The tests in `scripts/docs-only.test.mjs` use real Git commits and run before classification on every workflow run. Missing, failed or empty comparisons and nonallowlisted changes require the App CI checks.

The classifier suite passed 17 tests. The supported-environment `npm run check` passed 11 boundary tests, 15 build tasks and 14,542 full-suite tests with zero failures and six skips. The container and Caddy checks initially failed because the Docker client was installed but the daemon socket was inaccessible. The supported rerun omitted the unusable client from PATH. A follow-up with standalone Caddy passed 21 tests across the two affected suites, with five container cases skipped.

The production dependency audit reported zero affected packages. The full audit reported 37 affected packages. The source audit, remediation proposals and verification limits are in the AI-Memory business-platform worklog entry for this task. Live PostgreSQL, container and hosted workflow evidence remain pending.
