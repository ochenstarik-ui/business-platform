export const REQUIRED_START_API_ENV_VARS = [
  'DATABASE_URL',
  'SESSION_SIGNING_SECRET',
  'CONTACT_CURSOR_SECRET',
  'COMPANY_CURSOR_SECRET',
  'DASHBOARD_CURSOR_SECRET',
  'ORDER_CURSOR_SECRET',
  'HISTORY_CURSOR_SECRET',
  'MFA_SECRET_ENCRYPTION_KEY',
  'AUTH_RATE_LIMIT_SECRET',
] as const;

export type RequiredStartApiEnvVar = (typeof REQUIRED_START_API_ENV_VARS)[number];

export class ComposeEnvironmentError extends Error {
  readonly missingVariables: readonly string[];

  public constructor(missingVariables: readonly string[]) {
    super(
      `Missing required environment variables in api service compose: ${missingVariables.join(', ')}`,
    );
    this.name = 'ComposeEnvironmentError';
    this.missingVariables = missingVariables;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function extractApiEnvironmentVariables(
  _composeYamlContent: string,
): readonly string[] {
  throw new Error('не реализовано: extractApiEnvironmentVariables');
}

export function verifyComposeEnvironment(
  _composeYamlContent?: string,
): readonly string[] {
  throw new Error('не реализовано: verifyComposeEnvironment');
}
