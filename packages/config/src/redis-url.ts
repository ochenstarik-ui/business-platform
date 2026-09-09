/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';

export interface RedisUrlParts {
  scheme: string;        // redis | rediss
  host: string;
  port: number;          // по умолчанию 6379
  db?: number;           // индекс БД из пути (/0, /1, ...), если задан
  username?: string;     // ACL-пользователь, если задан
  // пароль НЕ включать в структуру результата (секрет)
  params: Record<string, string>;
}

export function parseRedisUrl(_url: string): Result<RedisUrlParts, ValidationError> {
  throw new Error('не реализовано');
}
