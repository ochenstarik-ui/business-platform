/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';

export interface DatabaseUrlParts {
  scheme: string;
  host: string;
  port: number;
  database: string;
  user?: string;
  // пароль НЕ включать в структуру результата (секрет)
  params: Record<string, string>;
}

export function parseDatabaseUrl(_url: string): Result<DatabaseUrlParts, ValidationError> {
  throw new Error('не реализовано');
}
