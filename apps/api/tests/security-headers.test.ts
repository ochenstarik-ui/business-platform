import { describe, expect, it } from 'vitest';

import { securityHeaders, type SecurityHeaderOptions } from '../src/security-headers.js';

describe('securityHeaders unit tests (API-9)', () => {
  describe('Surface signature and contract', () => {
    it('is exported as a function', () => {
      expect(typeof securityHeaders).toBe('function');
    });

    it('returns a record object when called with no arguments', () => {
      const headers = securityHeaders();
      expect(typeof headers).toBe('object');
      expect(headers).not.toBeNull();
      expect(Array.isArray(headers)).toBe(false);
    });

    it('accepts options object conforming to SecurityHeaderOptions', () => {
      const opts: SecurityHeaderOptions = { hsts: true };
      const headers = securityHeaders(opts);
      expect(typeof headers).toBe('object');
      expect(headers).not.toBeNull();
    });
  });

  describe('Requirement 1: Baseline security headers always present and exact', () => {
    it('includes X-Content-Type-Options: nosniff', () => {
      const headers = securityHeaders();
      expect(headers['X-Content-Type-Options']).toBe('nosniff');
    });

    it('includes X-Frame-Options: DENY', () => {
      const headers = securityHeaders();
      expect(headers['X-Frame-Options']).toBe('DENY');
    });

    it('includes Referrer-Policy: no-referrer', () => {
      const headers = securityHeaders();
      expect(headers['Referrer-Policy']).toBe('no-referrer');
    });

    it('includes Cross-Origin-Resource-Policy: same-origin', () => {
      const headers = securityHeaders();
      expect(headers['Cross-Origin-Resource-Policy']).toBe('same-origin');
    });

    it('includes Content-Security-Policy: default-src \'none\'; frame-ancestors \'none\'', () => {
      const headers = securityHeaders();
      expect(headers['Content-Security-Policy']).toBe("default-src 'none'; frame-ancestors 'none'");
    });

    it('includes X-DNS-Prefetch-Control: off', () => {
      const headers = securityHeaders();
      expect(headers['X-DNS-Prefetch-Control']).toBe('off');
    });

    it('contains all 6 baseline headers across different invocation signatures', () => {
      const invocations = [
        securityHeaders(),
        securityHeaders(undefined),
        securityHeaders({}),
        securityHeaders({ hsts: false }),
        securityHeaders({ hsts: true }),
      ];

      for (const headers of invocations) {
        expect(headers['X-Content-Type-Options']).toBe('nosniff');
        expect(headers['X-Frame-Options']).toBe('DENY');
        expect(headers['Referrer-Policy']).toBe('no-referrer');
        expect(headers['Cross-Origin-Resource-Policy']).toBe('same-origin');
        expect(headers['Content-Security-Policy']).toBe("default-src 'none'; frame-ancestors 'none'");
        expect(headers['X-DNS-Prefetch-Control']).toBe('off');
      }
    });

    it('contains exactly the 6 required baseline headers when hsts is omitted or false', () => {
      const headersDefault = securityHeaders();
      expect(Object.keys(headersDefault).sort()).toEqual([
        'Content-Security-Policy',
        'Cross-Origin-Resource-Policy',
        'Referrer-Policy',
        'X-Content-Type-Options',
        'X-DNS-Prefetch-Control',
        'X-Frame-Options',
      ]);

      const headersFalse = securityHeaders({ hsts: false });
      expect(Object.keys(headersFalse).sort()).toEqual([
        'Content-Security-Policy',
        'Cross-Origin-Resource-Policy',
        'Referrer-Policy',
        'X-Content-Type-Options',
        'X-DNS-Prefetch-Control',
        'X-Frame-Options',
      ]);
    });
  });

  describe('Requirement 2: Strict-Transport-Security (HSTS) behavior', () => {
    it('omits Strict-Transport-Security when options are omitted', () => {
      const headers = securityHeaders();
      expect('Strict-Transport-Security' in headers).toBe(false);
      expect(headers['Strict-Transport-Security']).toBeUndefined();
    });

    it('omits Strict-Transport-Security when options are empty object', () => {
      const headers = securityHeaders({});
      expect('Strict-Transport-Security' in headers).toBe(false);
      expect(headers['Strict-Transport-Security']).toBeUndefined();
    });

    it('omits Strict-Transport-Security when hsts is false', () => {
      const headers = securityHeaders({ hsts: false });
      expect('Strict-Transport-Security' in headers).toBe(false);
      expect(headers['Strict-Transport-Security']).toBeUndefined();
    });

    it('omits Strict-Transport-Security when hsts is undefined', () => {
      const headers = securityHeaders({ hsts: undefined });
      expect('Strict-Transport-Security' in headers).toBe(false);
      expect(headers['Strict-Transport-Security']).toBeUndefined();
    });

    it('includes Strict-Transport-Security only when hsts is explicitly true', () => {
      const headers = securityHeaders({ hsts: true });
      expect('Strict-Transport-Security' in headers).toBe(true);
      expect(typeof headers['Strict-Transport-Security']).toBe('string');
    });

    it('validates HSTS value directives: max-age >= 15552000 and includeSubDomains', () => {
      const headers = securityHeaders({ hsts: true });
      const hstsValue = headers['Strict-Transport-Security'];

      expect(hstsValue).toBeDefined();
      expect(hstsValue).toContain('includeSubDomains');

      const maxAgeMatch = /max-age=(\d+)/i.exec(hstsValue);
      expect(maxAgeMatch).not.toBeNull();
      const maxAge = Number.parseInt(maxAgeMatch![1], 10);
      expect(maxAge).toBeGreaterThanOrEqual(15552000);
    });

    it('contains exactly 7 headers when hsts is true', () => {
      const headers = securityHeaders({ hsts: true });
      expect(Object.keys(headers).sort()).toEqual([
        'Content-Security-Policy',
        'Cross-Origin-Resource-Policy',
        'Referrer-Policy',
        'Strict-Transport-Security',
        'X-Content-Type-Options',
        'X-DNS-Prefetch-Control',
        'X-Frame-Options',
      ]);
    });
  });

  describe('Requirement 3: Determinism across invocations', () => {
    it('returns consistent headers across multiple calls without options', () => {
      const call1 = securityHeaders();
      const call2 = securityHeaders();
      const call3 = securityHeaders();

      expect(call1).toEqual(call2);
      expect(call2).toEqual(call3);
    });

    it('returns consistent headers across multiple calls with { hsts: true }', () => {
      const call1 = securityHeaders({ hsts: true });
      const call2 = securityHeaders({ hsts: true });

      expect(call1).toEqual(call2);
    });
  });

  describe('Requirement 4: Returns a new object on each call (immutability of subsequent calls)', () => {
    it('returns distinct object references on each invocation', () => {
      const headers1 = securityHeaders();
      const headers2 = securityHeaders();

      expect(headers1).not.toBe(headers2);
    });

    it('mutations to returned object do not affect subsequent calls', () => {
      const headers1 = securityHeaders();
      headers1['X-Frame-Options'] = 'ALLOWALL';
      headers1['Custom-Header'] = 'tampered';
      delete headers1['X-Content-Type-Options'];

      const headers2 = securityHeaders();
      expect(headers2['X-Frame-Options']).toBe('DENY');
      expect(headers2['X-Content-Type-Options']).toBe('nosniff');
      expect('Custom-Header' in headers2).toBe(false);
    });

    it('mutations to HSTS header do not affect subsequent calls with hsts: true', () => {
      const headers1 = securityHeaders({ hsts: true });
      headers1['Strict-Transport-Security'] = 'max-age=0';

      const headers2 = securityHeaders({ hsts: true });
      expect(headers2['Strict-Transport-Security']).not.toBe('max-age=0');
      expect(headers2['Strict-Transport-Security']).toContain('includeSubDomains');
    });

    it('handles frozen options object without attempting mutation or throwing', () => {
      const frozenOptions = Object.freeze({ hsts: true });
      expect(() => securityHeaders(frozenOptions)).not.toThrow();

      const headers = securityHeaders(frozenOptions);
      expect('Strict-Transport-Security' in headers).toBe(true);
    });
  });

  describe('Requirement 5: Pure function: no throws, no side-effects, no process.env reliance', () => {
    it('never throws for valid inputs', () => {
      expect(() => securityHeaders()).not.toThrow();
      expect(() => securityHeaders(undefined)).not.toThrow();
      expect(() => securityHeaders({})).not.toThrow();
      expect(() => securityHeaders({ hsts: false })).not.toThrow();
      expect(() => securityHeaders({ hsts: true })).not.toThrow();
    });

    it('does not enable HSTS based on environment variables', () => {
      const originalEnv = { ...process.env };
      try {
        process.env.HSTS = 'true';
        process.env.STRICT_TRANSPORT_SECURITY = 'true';
        process.env.NODE_ENV = 'production';

        const headers = securityHeaders();
        expect('Strict-Transport-Security' in headers).toBe(false);
      } finally {
        process.env = originalEnv;
      }
    });

    it('does not suppress HSTS based on environment variables when explicitly enabled', () => {
      const originalEnv = { ...process.env };
      try {
        process.env.HSTS = 'false';
        process.env.NODE_ENV = 'development';

        const headers = securityHeaders({ hsts: true });
        expect('Strict-Transport-Security' in headers).toBe(true);
      } finally {
        process.env = originalEnv;
      }
    });
  });
});
