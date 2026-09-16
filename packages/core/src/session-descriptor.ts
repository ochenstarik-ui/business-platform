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
 * Валидирует формат перед маскированием.
 */
function getMaskedIp(input: string | null): string | null {
  if (!input) {
    return null;
  }

  // Проверяем IPv6 (содержит :)
  if (input.includes(':')) {
    return maskIPv6(input);
  }

  // Проверяем IPv4 (формат a.b.c.d)
  return maskIPv4(input);
}

/**
 * Валидирует и маскирует IPv4-адрес.
 * Требует ровно 4 группы, каждая от 0 до 255,
 * без ведущих нулей (кроме одиночного 0).
 */
function maskIPv4(input: string): string | null {
  const parts = input.split('.');

  // Должно быть ровно 4 группы
  if (parts.length !== 4) {
    return null;
  }

  // Проверяем каждую группу
  for (const part of parts) {
    // Должна быть непустая строка из только цифр
    if (!part || !/^\d+$/.test(part)) {
      return null;
    }

    // Проверяем диапазон 0-255 и отсутствие ведущих нулей
    const num = parseInt(part, 10);
    if (num > 255) {
      return null;
    }

    // Ведущие нули не допускаются (кроме "0")
    if (part.length > 1 && part[0] === '0') {
      return null;
    }
  }

  // Маска: последняя группа заменяется на *
  return `${parts[0]}.${parts[1]}.${parts[2]}.*`;
}

/**
 * Валидирует и маскирует IPv6-адрес.
 * Поддерживает сокращённую запись (::).
 * Требует ровно 8 групп после раскрытия,
 * каждая группа: 1-4 шестнадцатеричных цифры.
 * Смешанная запись (::ffff:192.168.1.1) считается некорректной.
 */
function maskIPv6(input: string): string | null {
  // Смешанная запись ::ffff:a.b.c.d считается некорректной
  if (input.toLowerCase().includes('::ffff:') && input.includes('.')) {
    return null;
  }

  let groups: string[];

  // Проверяем наличие :: (сокращённая запись)
  if (input.includes('::')) {
    // :: не должно встречаться более одного раза
    if (input.split('::').length !== 2) {
      return null;
    }

    const [leftPart, rightPart] = input.split('::');

    // Разбиваем на группы
    const leftGroups = leftPart ? leftPart.split(':') : [];
    const rightGroups = rightPart ? rightPart.split(':') : [];

    // Общее количество явных групп не должно быть >= 8
    if (leftGroups.length + rightGroups.length >= 8) {
      return null;
    }

    // Вычисляем, сколько нулевых групп нужно вставить
    const zerosCount = 8 - leftGroups.length - rightGroups.length;

    // Собираем полный адрес
    groups = [
      ...leftGroups,
      ...Array(zerosCount).fill('0'),
      ...rightGroups,
    ];
  } else {
    // Явная форма без ::
    groups = input.split(':');

    // Должно быть ровно 8 групп
    if (groups.length !== 8) {
      return null;
    }
  }

  // Убедимся, что у нас ровно 8 групп после обработки
  if (groups.length !== 8) {
    return null;
  }

  // Валидируем каждую группу: 1-4 hex-цифры
  for (const group of groups) {
    // Группа не должна быть пустой (пустые группы допускаются только в :: части)
    if (!group || !/^[0-9a-fA-F]{1,4}$/.test(group)) {
      return null;
    }
  }

  // Маска: первые 4 группы + ::*
  return `${groups[0]}:${groups[1]}:${groups[2]}:${groups[3]}::*`;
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
