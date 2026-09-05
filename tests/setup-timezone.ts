/**
 * Pins the test timezone so local runs match CI.
 *
 * Day boundaries, "today"/"yesterday" bucketing and date formatting all depend
 * on the host timezone. Contributors sit in UTC+7 while the runner is UTC, so
 * without this a suite can be green on every developer machine and red in CI
 * (or, worse, the other way round). Node applies the change immediately and
 * invalidates its cached timezone.
 */
process.env.TZ = 'UTC';
