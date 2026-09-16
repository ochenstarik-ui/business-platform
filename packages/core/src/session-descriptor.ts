/**
 * Описание активных сеансов для показа пользователю.
 * Чистые функции без зависимостей от базы и HTTP.
 * FND-CORE-35
 */

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';

export type SessionRecord = Readonly<{
  id: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  userAgent: string | null;
  ipAddress: string | null;
}>;

export type SessionStatus = 'current' | 'active' | 'expired' | 'revoked';

export type SessionDescriptor = Readonly<{
  id: string;
  status: SessionStatus;
  deviceLabel: string;
  maskedIp: string | null;
  lastSeenAt: Date;
  createdAt: Date;
}>;

/**
 * Определяет метку устройства из user agent.
 * Порядок проверок браузеров важен для корректности.
 */
function getDeviceLabel(input: string | null): string {
  if (!input || input.trim().length === 0) {
    return 'Неизвестное устройство';
  }

  // Обрезаем до 512 символов
  const ua = input.slice(0, 512);
  const uaLower = ua.toLowerCase();

  // Определяем операционную систему
  let os: string | null = null;
  if (uaLower.includes('windows')) {
    os = 'Windows';
  } else if (uaLower.includes('android')) {
    os = 'Android';
  } else if (uaLower.includes('iphone')) {
    os = 'iPhone';
  } else if (uaLower.includes('ipad')) {
    os = 'iPad';
  } else if (uaLower.includes('mac os') || uaLower.includes('macintosh')) {
    os = 'macOS';
  } else if (uaLower.includes('linux')) {
    os = 'Linux';
  }

  // Определяем браузер (порядок важен!)
  let browser: string | null = null;
  if (uaLower.includes('edg')) {
    browser = 'Edge';
  } else if (uaLower.includes('yabrowser')) {
    browser = 'Яндекс.Браузер';
  } else if (uaLower.includes('opr') || uaLower.includes('opera')) {
    browser = 'Opera';
  } else if (uaLower.includes('chrome')) {
    browser = 'Chrome';
  } else if (uaLower.includes('firefox')) {
    browser = 'Firefox';
  } else if (uaLower.includes('safari')) {
    browser = 'Safari';
  }

  // Формируем метку
  if (browser && os) {
    return `${browser}, ${os}`;
  }
  if (browser) {
    return browser;
  }
  if (os) {
    return os;
  }
  return 'Неизвестное устройство';
}

/**
 * Маскирует IP-адрес для показа пользователю.
 */
function getMaskedIp(input: string | null): string | null {
  if (!input) {
    return null;
  }

  // Проверяем IPv6 (содержит :)
  if (input.includes(':')) {
    const parts = input.split(':');
    if (parts.length >= 4) {
      return `${parts[0]}:${parts[1]}:${parts[2]}:${parts[3]}::*`;
    }
    // Не похоже на правильный IPv6
    return null;
  }

  // Проверяем IPv4 (формат a.b.c.d)
  const ipv4Parts = input.split('.');
  if (ipv4Parts.length === 4 && ipv4Parts.every((part) => /^\d+$/.test(part))) {
    return `${ipv4Parts[0]}.${ipv4Parts[1]}.${ipv4Parts[2]}.*`;
  }

  // Не похоже ни на IPv4, ни на IPv6
  return null;
}

export function describeSession(input: {
  readonly record: unknown;
  readonly now: unknown;
  readonly currentSessionId: unknown;
}): Result<SessionDescriptor, ValidationError> {
  const { record, now, currentSessionId } = input;

  // Проверка record
  if (
    record === null ||
    typeof record !== 'object' ||
    Array.isArray(record)
  ) {
    return err(new ValidationError({ field: 'record', reason: 'invalid_type' }));
  }

  const recordObj = record as Record<string, unknown>;

  // Проверка now
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
  }

  // Проверка currentSessionId
  if (currentSessionId !== null && currentSessionId !== undefined && typeof currentSessionId !== 'string') {
    return err(new ValidationError({ field: 'currentSessionId', reason: 'invalid_type' }));
  }

  // Проверка record.id
  if (typeof recordObj.id !== 'string' || recordObj.id.length === 0) {
    return err(new ValidationError({ field: 'id', reason: 'invalid_type' }));
  }

  // Проверка createdAt
  if (!(recordObj.createdAt instanceof Date) || Number.isNaN((recordObj.createdAt as Date).getTime())) {
    return err(new ValidationError({ field: 'createdAt', reason: 'invalid_type' }));
  }

  // Проверка lastSeenAt
  if (!(recordObj.lastSeenAt instanceof Date) || Number.isNaN((recordObj.lastSeenAt as Date).getTime())) {
    return err(new ValidationError({ field: 'lastSeenAt', reason: 'invalid_type' }));
  }

  // Проверка expiresAt
  if (!(recordObj.expiresAt instanceof Date) || Number.isNaN((recordObj.expiresAt as Date).getTime())) {
    return err(new ValidationError({ field: 'expiresAt', reason: 'invalid_type' }));
  }

  // Проверка revokedAt
  if (recordObj.revokedAt !== null && recordObj.revokedAt !== undefined) {
    if (!(recordObj.revokedAt instanceof Date) || Number.isNaN((recordObj.revokedAt as Date).getTime())) {
      return err(new ValidationError({ field: 'revokedAt', reason: 'invalid_type' }));
    }
  }

  const id = recordObj.id as string;
  const createdAt = recordObj.createdAt as Date;
  const lastSeenAt = recordObj.lastSeenAt as Date;
  const expiresAt = recordObj.expiresAt as Date;
  const revokedAt = recordObj.revokedAt as Date | null | undefined;
  const userAgent = recordObj.userAgent as string | null | undefined;
  const ipAddress = recordObj.ipAddress as string | null | undefined;

  // Определяем статус (приоритет важен)
  let status: SessionStatus;
  if (revokedAt !== null && revokedAt !== undefined) {
    status = 'revoked';
  } else if (now >= expiresAt) {
    status = 'expired';
  } else if (id === currentSessionId) {
    status = 'current';
  } else {
    status = 'active';
  }

  const descriptor: SessionDescriptor = Object.freeze({
    id,
    status,
    deviceLabel: getDeviceLabel(userAgent ?? null),
    maskedIp: getMaskedIp(ipAddress ?? null),
    lastSeenAt,
    createdAt,
  });

  return ok(descriptor);
}

export function sortSessionDescriptors(
  list: readonly SessionDescriptor[],
): readonly SessionDescriptor[] {
  const sorted = [...list].sort((a, b) => {
    // Сначала текущий сеанс
    if (a.status === 'current' && b.status !== 'current') {
      return -1;
    }
    if (a.status !== 'current' && b.status === 'current') {
      return 1;
    }

    // Затем по lastSeenAt по убыванию
    const timeCompare = b.lastSeenAt.getTime() - a.lastSeenAt.getTime();
    if (timeCompare !== 0) {
      return timeCompare;
    }

    // При равенстве lastSeenAt — по id по возрастанию
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return Object.freeze(sorted);
}
