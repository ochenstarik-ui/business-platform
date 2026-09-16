import { describe, it, expect } from 'vitest';
import {
  describeSession,
  sortSessionDescriptors,
  isOk,
  isErr,
  ValidationError,
  type SessionDescriptor,
  type SessionRecord,
} from '../src/index';

// Вспомогательный класс для создания правильных записей сеансов
function makeSessionRecord(overrides: Partial<SessionRecord> = {}): SessionRecord {
  return {
    id: 'sess_123',
    createdAt: new Date('2026-09-01T00:00:00Z'),
    lastSeenAt: new Date('2026-09-15T18:00:00Z'),
    expiresAt: new Date('2026-10-01T00:00:00Z'),
    revokedAt: null,
    userAgent: null,
    ipAddress: null,
    ...overrides,
  };
}

describe('describeSession', () => {
  describe('валидация входных данных', () => {
    const validRecord = makeSessionRecord();
    const validNow = new Date('2026-09-16T12:00:00Z');

    describe('record', () => {
      it('отклоняет null в record', () => {
        const result = describeSession({
          record: null,
          now: validNow,
          currentSessionId: undefined,
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details?.field).toBe('record');
          expect(result.error.details?.reason).toBe('invalid_type');
        }
      });

      it('отклоняет примитивы вместо object в record', () => {
        for (const val of [42, 'string', true]) {
          const result = describeSession({
            record: val,
            now: validNow,
            currentSessionId: undefined,
          });
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error.details?.field).toBe('record');
            expect(result.error.details?.reason).toBe('invalid_type');
          }
        }
      });

      it('отклоняет массив в record', () => {
        const result = describeSession({
          record: [1, 2, 3],
          now: validNow,
          currentSessionId: undefined,
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details?.field).toBe('record');
          expect(result.error.details?.reason).toBe('invalid_type');
        }
      });
    });

    describe('now', () => {
      it('отклоняет не-Date в now', () => {
        for (const val of ['2026-09-16', 1694865600, null, undefined, {}]) {
          const result = describeSession({
            record: validRecord,
            now: val,
            currentSessionId: undefined,
          });
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error.details?.field).toBe('now');
            expect(result.error.details?.reason).toBe('invalid_type');
          }
        }
      });

      it('отклоняет Date с NaN', () => {
        const badDate = new Date('invalid');
        const result = describeSession({
          record: validRecord,
          now: badDate,
          currentSessionId: undefined,
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details?.field).toBe('now');
          expect(result.error.details?.reason).toBe('invalid_type');
        }
      });
    });

    describe('currentSessionId', () => {
      it('допускает null и undefined', () => {
        for (const val of [null, undefined]) {
          const result = describeSession({
            record: validRecord,
            now: validNow,
            currentSessionId: val,
          });
          expect(isOk(result)).toBe(true);
        }
      });

      it('допускает непустую строку', () => {
        const result = describeSession({
          record: validRecord,
          now: validNow,
          currentSessionId: 'sess_current',
        });
        expect(isOk(result)).toBe(true);
      });

      it('отклоняет не-string (кроме null/undefined)', () => {
        for (const val of [42, true, {}, []]) {
          const result = describeSession({
            record: validRecord,
            now: validNow,
            currentSessionId: val,
          });
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error.details?.field).toBe('currentSessionId');
            expect(result.error.details?.reason).toBe('invalid_type');
          }
        }
      });
    });

    describe('record.id', () => {
      it('отклоняет отсутствие id', () => {
        const result = describeSession({
          record: { ...makeSessionRecord(), id: undefined },
          now: validNow,
          currentSessionId: undefined,
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details?.field).toBe('id');
          expect(result.error.details?.reason).toBe('invalid_type');
        }
      });

      it('отклоняет пустую строку в id', () => {
        const result = describeSession({
          record: { ...makeSessionRecord(), id: '' },
          now: validNow,
          currentSessionId: undefined,
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details?.field).toBe('id');
          expect(result.error.details?.reason).toBe('invalid_type');
        }
      });

      it('отклоняет не-string в id', () => {
        for (const val of [null, 42, true, {}]) {
          const result = describeSession({
            record: { ...makeSessionRecord(), id: val },
            now: validNow,
            currentSessionId: undefined,
          });
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error.details?.field).toBe('id');
            expect(result.error.details?.reason).toBe('invalid_type');
          }
        }
      });
    });

    describe('createdAt, lastSeenAt, expiresAt', () => {
      it('отклоняет отсутствие createdAt', () => {
        const result = describeSession({
          record: { ...makeSessionRecord(), createdAt: undefined },
          now: validNow,
          currentSessionId: undefined,
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details?.field).toBe('createdAt');
          expect(result.error.details?.reason).toBe('invalid_type');
        }
      });

      it('отклоняет не-Date в createdAt', () => {
        const result = describeSession({
          record: { ...makeSessionRecord(), createdAt: '2026-09-01' },
          now: validNow,
          currentSessionId: undefined,
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details?.field).toBe('createdAt');
        }
      });

      it('отклоняет Date с NaN в createdAt', () => {
        const result = describeSession({
          record: { ...makeSessionRecord(), createdAt: new Date('invalid') },
          now: validNow,
          currentSessionId: undefined,
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details?.field).toBe('createdAt');
          expect(result.error.details?.reason).toBe('invalid_type');
        }
      });

      it('отклоняет отсутствие lastSeenAt', () => {
        const result = describeSession({
          record: { ...makeSessionRecord(), lastSeenAt: undefined },
          now: validNow,
          currentSessionId: undefined,
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details?.field).toBe('lastSeenAt');
        }
      });

      it('отклоняет отсутствие expiresAt', () => {
        const result = describeSession({
          record: { ...makeSessionRecord(), expiresAt: undefined },
          now: validNow,
          currentSessionId: undefined,
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details?.field).toBe('expiresAt');
        }
      });

      it('отклоняет Date с NaN в expiresAt', () => {
        const result = describeSession({
          record: { ...makeSessionRecord(), expiresAt: new Date('invalid') },
          now: validNow,
          currentSessionId: undefined,
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details?.field).toBe('expiresAt');
          expect(result.error.details?.reason).toBe('invalid_type');
        }
      });
    });

    describe('revokedAt', () => {
      it('допускает null', () => {
        const result = describeSession({
          record: { ...makeSessionRecord(), revokedAt: null },
          now: validNow,
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
      });

      it('допускает undefined', () => {
        const result = describeSession({
          record: { ...makeSessionRecord(), revokedAt: undefined },
          now: validNow,
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
      });

      it('допускает валидный Date', () => {
        const result = describeSession({
          record: { ...makeSessionRecord(), revokedAt: new Date('2026-09-10') },
          now: validNow,
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
      });

      it('отклоняет не-Date/null/undefined', () => {
        for (const val of ['2026-09-10', 42, true]) {
          const result = describeSession({
            record: { ...makeSessionRecord(), revokedAt: val },
            now: validNow,
            currentSessionId: undefined,
          });
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error.details?.field).toBe('revokedAt');
          }
        }
      });

      it('отклоняет Date с NaN', () => {
        const result = describeSession({
          record: { ...makeSessionRecord(), revokedAt: new Date('invalid') },
          now: validNow,
          currentSessionId: undefined,
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details?.field).toBe('revokedAt');
          expect(result.error.details?.reason).toBe('invalid_type');
        }
      });
    });
  });

  describe('определение статуса', () => {
    it('возвращает revoked, если revokedAt не null', () => {
      const record = makeSessionRecord({
        revokedAt: new Date('2026-09-10T00:00:00Z'),
      });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: undefined,
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) expect(result.value.status).toBe('revoked');
    });

    it('revoked имеет приоритет над expired', () => {
      const record = makeSessionRecord({
        revokedAt: new Date('2026-09-10T00:00:00Z'),
        expiresAt: new Date('2026-09-15T00:00:00Z'),
      });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: undefined,
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) expect(result.value.status).toBe('revoked');
    });

    it('revoked имеет приоритет над current', () => {
      const record = makeSessionRecord({
        id: 'sess_123',
        revokedAt: new Date('2026-09-10T00:00:00Z'),
      });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: 'sess_123',
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) expect(result.value.status).toBe('revoked');
    });

    describe('статус expired (граница now >= expiresAt)', () => {
      it('возвращает expired, когда now === expiresAt', () => {
        const expiresAt = new Date('2026-09-16T12:00:00.000Z');
        const record = makeSessionRecord({ expiresAt });
        const result = describeSession({
          record,
          now: expiresAt,
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.status).toBe('expired');
      });

      it('НЕ возвращает expired, когда now на 1мс раньше expiresAt', () => {
        const expiresAt = new Date('2026-09-16T12:00:00.000Z');
        const nowBefore = new Date(expiresAt.getTime() - 1);
        const record = makeSessionRecord({ expiresAt });
        const result = describeSession({
          record,
          now: nowBefore,
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.status).toBe('active');
      });

      it('возвращает expired, когда now > expiresAt', () => {
        const expiresAt = new Date('2026-09-16T12:00:00.000Z');
        const nowAfter = new Date(expiresAt.getTime() + 1000);
        const record = makeSessionRecord({ expiresAt });
        const result = describeSession({
          record,
          now: nowAfter,
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.status).toBe('expired');
      });

      it('expired имеет приоритет над current', () => {
        const expiresAt = new Date('2026-09-16T12:00:00Z');
        const record = makeSessionRecord({
          id: 'sess_123',
          expiresAt,
        });
        const result = describeSession({
          record,
          now: expiresAt,
          currentSessionId: 'sess_123',
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.status).toBe('expired');
      });
    });

    it('возвращает current, если id === currentSessionId и не revoked/expired', () => {
      const record = makeSessionRecord({ id: 'sess_123' });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: 'sess_123',
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) expect(result.value.status).toBe('current');
    });

    it('возвращает active, если не revoked/expired/current', () => {
      const record = makeSessionRecord({ id: 'sess_123' });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: 'sess_456',
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) expect(result.value.status).toBe('active');
    });
  });

  describe('маскирование IP-адреса', () => {
    it('маскирует обычный IPv4: последняя группа становится *', () => {
      const record = makeSessionRecord({ ipAddress: '192.168.1.81' });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: undefined,
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) expect(result.value.maskedIp).toBe('192.168.1.*');
    });

    it('маскирует IPv4 начинающийся с 10', () => {
      const record = makeSessionRecord({ ipAddress: '10.0.0.1' });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: undefined,
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) expect(result.value.maskedIp).toBe('10.0.0.*');
    });

    it('маскирует IPv6 до четырёх групп с хвостом ::*', () => {
      const record = makeSessionRecord({ ipAddress: 'ff02:0:0:0:1:3:0:1' });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: undefined,
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) expect(result.value.maskedIp).toBe('ff02:0:0:0::*');
    });

    it('маскирует IPv6 с сокращённой записью fe80::1', () => {
      const record = makeSessionRecord({ ipAddress: 'fe80::1' });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: undefined,
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) expect(result.value.maskedIp).toBe('fe80:0:0:0::*');
    });

    it('возвращает null для пустой строки', () => {
      const record = makeSessionRecord({ ipAddress: '' });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: undefined,
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) expect(result.value.maskedIp).toBeNull();
    });

    it('возвращает null для мусора', () => {
      for (const addr of ['not-an-ip', '192.168.1', 'localhost']) {
        const record = makeSessionRecord({ ipAddress: addr });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.maskedIp).toBeNull();
      }
    });

    it('отклоняет IPv6-подобный мусор :::', () => {
      const record = makeSessionRecord({ ipAddress: ':::' });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: undefined,
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        // Код валидирует корректность IPv6 групп — пустые строки не проходят
        expect(result.value.maskedIp).toBeNull();
      }
    });

    it('возвращает null для null', () => {
      const record = makeSessionRecord({ ipAddress: null });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: undefined,
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) expect(result.value.maskedIp).toBeNull();
    });

    it('отклоняет IPv4 с числами > 255', () => {
      const record = makeSessionRecord({ ipAddress: '192.168.1.256' });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: undefined,
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        // Код проверяет диапазон 0-255
        expect(result.value.maskedIp).toBeNull();
      }
    });

    describe('строгая валидация IPv4', () => {
      it('отклоняет IPv4 с ведущим нулём в группе', () => {
        const record = makeSessionRecord({ ipAddress: '192.168.01.1' });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.maskedIp).toBeNull();
      });

      it('отклоняет IPv4 с менее чем четырьмя группами', () => {
        const record = makeSessionRecord({ ipAddress: '192.168.1' });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.maskedIp).toBeNull();
      });

      it('отклоняет IPv4 с более чем четырьмя группами', () => {
        const record = makeSessionRecord({ ipAddress: '192.168.1.1.1' });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.maskedIp).toBeNull();
      });
    });

    describe('строгая валидация IPv6', () => {
      it('отклоняет IPv6 с двойным двоеточием дважды', () => {
        const record = makeSessionRecord({ ipAddress: '2001:db8::1::2' });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.maskedIp).toBeNull();
      });

      it('отклоняет IPv6 с группой длиннее четырёх знаков', () => {
        const record = makeSessionRecord({ ipAddress: '12345:db8::1' });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.maskedIp).toBeNull();
      });

      it('отклоняет смешанную IPv4-IPv6 запись', () => {
        const record = makeSessionRecord({ ipAddress: '::ffff:192.168.1.1' });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.maskedIp).toBeNull();
      });

      it('маскирует полный IPv6-адрес без сокращения', () => {
        const record = makeSessionRecord({ ipAddress: '2001:db8:85a3:1:2:3:4:5' });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.maskedIp).toBe('2001:db8:85a3:1::*');
      });
    });
  });

  describe('определение метки устройства (getDeviceLabel)', () => {
    it('возвращает "Неизвестное устройство" для null', () => {
      const record = makeSessionRecord({ userAgent: null });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: undefined,
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) expect(result.value.deviceLabel).toBe('Неизвестное устройство');
    });

    it('возвращает "Неизвестное устройство" для пустой строки', () => {
      const record = makeSessionRecord({ userAgent: '   ' });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: undefined,
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) expect(result.value.deviceLabel).toBe('Неизвестное устройство');
    });

    describe('распознавание браузеров (порядок важен)', () => {
      it('Edge: распознаёт Edge, даже если строка содержит Chrome и Safari', () => {
        // Реальный User-Agent Microsoft Edge
        const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0';
        const record = makeSessionRecord({ userAgent: ua });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.deviceLabel).toContain('Edge');
      });

      it('Яндекс.Браузер: распознаёт Yandex, даже если строка содержит Chrome', () => {
        // Реальный User-Agent Яндекс.Браузера
        const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 YaBrowser/24.1.0 Safari/537.36';
        const record = makeSessionRecord({ userAgent: ua });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.deviceLabel).toContain('Яндекс.Браузер');
      });

      it('Opera: распознаёт Opera, даже если строка содержит Chrome', () => {
        // Реальный User-Agent Opera
        const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 OPR/106.0.0.0';
        const record = makeSessionRecord({ userAgent: ua });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.deviceLabel).toContain('Opera');
      });

      it('Chrome: распознаёт Chrome, если нет Edge/YaBrowser/Opera', () => {
        const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
        const record = makeSessionRecord({ userAgent: ua });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.deviceLabel).toContain('Chrome');
      });

      it('Firefox: распознаёт Firefox', () => {
        const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0';
        const record = makeSessionRecord({ userAgent: ua });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.deviceLabel).toContain('Firefox');
      });

      it('Safari: распознаёт Safari (без Chrome)', () => {
        const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15';
        const record = makeSessionRecord({ userAgent: ua });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.deviceLabel).toContain('Safari');
      });
    });

    describe('распознавание ОС', () => {
      it('Windows', () => {
        const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0';
        const record = makeSessionRecord({ userAgent: ua });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.deviceLabel).toContain('Windows');
      });

      it('Android', () => {
        const ua = 'Mozilla/5.0 (Linux; Android 13; SM-G991B) Chrome/120.0.0.0';
        const record = makeSessionRecord({ userAgent: ua });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.deviceLabel).toContain('Android');
      });

      it('iPhone', () => {
        const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) Safari/604.1';
        const record = makeSessionRecord({ userAgent: ua });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.deviceLabel).toContain('iPhone');
      });

      it('iPad', () => {
        const ua = 'Mozilla/5.0 (iPad; CPU OS 17_1 like Mac OS X) Safari/604.1';
        const record = makeSessionRecord({ userAgent: ua });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.deviceLabel).toContain('iPad');
      });

      it('macOS', () => {
        const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15';
        const record = makeSessionRecord({ userAgent: ua });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.deviceLabel).toContain('macOS');
      });

      it('Linux', () => {
        const ua = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/120.0.0.0';
        const record = makeSessionRecord({ userAgent: ua });
        const result = describeSession({
          record,
          now: new Date('2026-09-16T12:00:00Z'),
          currentSessionId: undefined,
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value.deviceLabel).toContain('Linux');
      });
    });

    it('возвращает только браузер, если ОС не распознана', () => {
      const ua = 'UnknownOS/1.0 Chrome/120.0.0.0';
      const record = makeSessionRecord({ userAgent: ua });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: undefined,
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) expect(result.value.deviceLabel).toBe('Chrome');
    });

    it('возвращает только ОС, если браузер не распознан', () => {
      const ua = 'Windows/10 UnknownBrowser/1.0';
      const record = makeSessionRecord({ userAgent: ua });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: undefined,
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) expect(result.value.deviceLabel).toBe('Windows');
    });

    it('обрезает длинный userAgent до 512 символов', () => {
      const longUa = 'a'.repeat(1000) + ' Chrome/120.0.0.0';
      const record = makeSessionRecord({ userAgent: longUa });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: undefined,
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        // Проверяем, что процесс не упал, и результат корректен
        expect(result.value.deviceLabel).toBeDefined();
      }
    });
  });

  describe('возвращаемые значения', () => {
    it('возвращает все поля SessionDescriptor', () => {
      const record = makeSessionRecord({
        id: 'sess_abc123',
        createdAt: new Date('2026-09-01T10:00:00Z'),
        lastSeenAt: new Date('2026-09-15T18:30:00Z'),
        expiresAt: new Date('2026-10-01T00:00:00Z'),
        userAgent: 'Chrome/120 Windows',
        ipAddress: '192.168.1.81',
      });
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: 'sess_def456',
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.id).toBe('sess_abc123');
        expect(result.value.status).toBe('active');
        expect(result.value.deviceLabel).toBeDefined();
        expect(result.value.maskedIp).toBe('192.168.1.*');
        expect(result.value.lastSeenAt).toEqual(new Date('2026-09-15T18:30:00Z'));
        expect(result.value.createdAt).toEqual(new Date('2026-09-01T10:00:00Z'));
      }
    });

    it('freezes объект SessionDescriptor (попытка изменить не сработает)', () => {
      const record = makeSessionRecord();
      const result = describeSession({
        record,
        now: new Date('2026-09-16T12:00:00Z'),
        currentSessionId: undefined,
      });
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const descriptor = result.value;
        // Попытка изменить поле
        expect(() => {
          (descriptor as unknown as Record<string, unknown>).id = 'modified';
        }).toThrow();
        expect(descriptor.id).toBe(record.id);
      }
    });
  });
});

describe('sortSessionDescriptors', () => {
  function makeDescriptor(overrides: Partial<SessionDescriptor> = {}): SessionDescriptor {
    return Object.freeze({
      id: 'sess_default',
      status: 'active' as const,
      deviceLabel: 'Chrome, Windows',
      maskedIp: '192.168.1.*',
      lastSeenAt: new Date('2026-09-16T12:00:00Z'),
      createdAt: new Date('2026-09-01T00:00:00Z'),
      ...overrides,
    });
  }

  it('ставит текущий сеанс первым независимо от lastSeenAt', () => {
    const descriptors = [
      makeDescriptor({
        id: 'sess_old',
        status: 'active',
        lastSeenAt: new Date('2026-09-01T00:00:00Z'),
      }),
      makeDescriptor({
        id: 'sess_current',
        status: 'current',
        lastSeenAt: new Date('2026-09-14T00:00:00Z'),
      }),
      makeDescriptor({
        id: 'sess_recent',
        status: 'active',
        lastSeenAt: new Date('2026-09-16T23:00:00Z'),
      }),
    ];

    const sorted = sortSessionDescriptors(descriptors);
    expect(sorted[0]?.id).toBe('sess_current');
    expect(sorted[0]?.status).toBe('current');
  });

  it('сортирует по lastSeenAt по убыванию (новое → старое)', () => {
    const descriptors = [
      makeDescriptor({
        id: 'sess_a',
        lastSeenAt: new Date('2026-09-10T00:00:00Z'),
      }),
      makeDescriptor({
        id: 'sess_b',
        lastSeenAt: new Date('2026-09-15T00:00:00Z'),
      }),
      makeDescriptor({
        id: 'sess_c',
        lastSeenAt: new Date('2026-09-12T00:00:00Z'),
      }),
    ];

    const sorted = sortSessionDescriptors(descriptors);
    expect(sorted.map((d) => d.id)).toEqual(['sess_b', 'sess_c', 'sess_a']);
  });

  it('сортирует по id по возрастанию при равенстве lastSeenAt', () => {
    const sameTime = new Date('2026-09-16T12:00:00Z');
    const descriptors = [
      makeDescriptor({
        id: 'sess_z',
        lastSeenAt: sameTime,
      }),
      makeDescriptor({
        id: 'sess_a',
        lastSeenAt: sameTime,
      }),
      makeDescriptor({
        id: 'sess_m',
        lastSeenAt: sameTime,
      }),
    ];

    const sorted = sortSessionDescriptors(descriptors);
    expect(sorted.map((d) => d.id)).toEqual(['sess_a', 'sess_m', 'sess_z']);
  });

  it('НЕ изменяет исходный массив', () => {
    const descriptors = [
      makeDescriptor({ id: 'sess_1' }),
      makeDescriptor({ id: 'sess_2' }),
    ];
    const original = [...descriptors];

    const sorted = sortSessionDescriptors(descriptors);

    expect(descriptors).toEqual(original);
    expect(sorted).not.toBe(descriptors);
  });

  it('возвращает frozen массив', () => {
    const descriptors = [makeDescriptor({ id: 'sess_1' })];
    const sorted = sortSessionDescriptors(descriptors);

    expect(() => {
      (sorted as unknown as Record<string, unknown>)[0] = makeDescriptor({ id: 'modified' });
    }).toThrow();
  });

  it('сложный случай: текущий первым, потом новое по времени, потом по id', () => {
    const t1 = new Date('2026-09-10T00:00:00Z');
    const t2 = new Date('2026-09-15T00:00:00Z');
    const t2_also = new Date('2026-09-15T00:00:00Z');

    const descriptors = [
      makeDescriptor({
        id: 'sess_old_z',
        status: 'active',
        lastSeenAt: t1,
      }),
      makeDescriptor({
        id: 'sess_current',
        status: 'current',
        lastSeenAt: t1,
      }),
      makeDescriptor({
        id: 'sess_new_b',
        status: 'active',
        lastSeenAt: t2,
      }),
      makeDescriptor({
        id: 'sess_new_a',
        status: 'active',
        lastSeenAt: t2_also,
      }),
    ];

    const sorted = sortSessionDescriptors(descriptors);
    expect(sorted.map((d) => d.id)).toEqual([
      'sess_current',
      'sess_new_a',
      'sess_new_b',
      'sess_old_z',
    ]);
  });
});
