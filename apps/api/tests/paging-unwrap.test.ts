import { describe, expect, it, vi } from 'vitest';

import * as core from '@krona/core';
import {
  encodeCursor,
  err,
  generateUlid,
  ok,
  ValidationError,
  type Cursor,
  type Page,
} from '@krona/core';

import {
  decodeCursor,
  unwrapCursor,
  unwrapDecodedCursor,
  unwrapPage,
} from '../src/paging-unwrap.js';

describe('unwrapPage', () => {
  it('returns page intact on successful buildPage result', () => {
    const page: Page<{ id: string }> = {
      items: [{ id: 'item-1' }, { id: 'item-2' }],
      hasMore: true,
      nextCursor: 'cursor-token' as Cursor,
    };

    const unwrapped = unwrapPage(ok(page));

    expect(unwrapped).toBe(page);
    expect(unwrapped.items).toEqual([{ id: 'item-1' }, { id: 'item-2' }]);
    expect(unwrapped.hasMore).toBe(true);
    expect(unwrapped.nextCursor).toBe('cursor-token');
  });

  it('re-throws ValidationError as is when buildPage returns ValidationError (FND-API-22-AMEND)', () => {
    const validationError = new ValidationError({
      field: 'limit',
      reason: 'invalid_limit',
    });

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let caught: unknown;
    try {
      unwrapPage(err(validationError));
    } catch (error) {
      caught = error;
    } finally {
      errorSpy.mockRestore();
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect(caught).toBe(validationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'limit',
      reason: 'invalid_limit',
    });
  });

  it('throws generic paging_failed Error and does not leak details when buildPage error is not ValidationError', () => {
    const internalError = new Error('internal secret or signature breakdown');

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let caught: unknown;
    try {
      unwrapPage(err(internalError as unknown as ValidationError));
    } catch (error) {
      caught = error;
    } finally {
      errorSpy.mockRestore();
    }

    expect(caught).toBeInstanceOf(Error);
    expect(caught).not.toBeInstanceOf(ValidationError);
    expect((caught as Error).message).toBe('paging_failed');
    expect((caught as Error).message).not.toContain('secret');
    expect((caught as Error).message).not.toContain('signature');
    expect((caught as Record<string, unknown>).field).toBeUndefined();
    expect((caught as Record<string, unknown>).reason).toBeUndefined();
    expect((caught as Record<string, unknown>).details).toBeUndefined();
  });

  it('logs field and reason from error.details on failure', () => {
    const validationError = new ValidationError({
      field: 'limit',
      reason: 'invalid_limit',
    });

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      unwrapPage(err(validationError));
    } catch {
      // expected
    }

    expect(errorSpy).toHaveBeenCalled();
    const calls = errorSpy.mock.calls.flat();
    const logged = calls.map((c) => (typeof c === 'string' ? c : JSON.stringify(c))).join(' ');
    expect(logged).toContain('limit');
    expect(logged).toContain('invalid_limit');
    errorSpy.mockRestore();
  });

  it('reads field exclusively from error.details without reading error.field property directly', () => {
    const validationError = new ValidationError({
      field: 'correct_field',
      reason: 'correct_reason',
    });
    Object.defineProperty(validationError, 'field', {
      value: 'stray_field',
      configurable: true,
      enumerable: true,
    });

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      unwrapPage(err(validationError));
    } catch {
      // expected
    }

    expect(errorSpy).toHaveBeenCalled();
    const calls = errorSpy.mock.calls.flat();
    const logged = calls.map((c) => (typeof c === 'string' ? c : JSON.stringify(c))).join(' ');
    expect(logged).toContain('correct_field');
    expect(logged).not.toContain('stray_field');
    errorSpy.mockRestore();
  });
});

describe('unwrapCursor', () => {
  it('returns cursor intact on successful encodeCursor result', () => {
    const cursor = 'encoded-cursor-string' as Cursor;

    const unwrapped = unwrapCursor(ok(cursor));

    expect(unwrapped).toBe(cursor);
  });

  it('re-throws ValidationError as is when encodeCursor returns ValidationError (FND-API-22-AMEND)', () => {
    const validationError = new ValidationError({
      field: 'cursor',
      reason: 'invalid_ulid',
    });

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let caught: unknown;
    try {
      unwrapCursor(err(validationError));
    } catch (error) {
      caught = error;
    } finally {
      errorSpy.mockRestore();
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect(caught).toBe(validationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'cursor',
      reason: 'invalid_ulid',
    });
  });

  it('throws generic paging_failed Error and does not leak details when encodeCursor error is not ValidationError', () => {
    const internalError = new Error('cursor signing failed');

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let caught: unknown;
    try {
      unwrapCursor(err(internalError as unknown as ValidationError));
    } catch (error) {
      caught = error;
    } finally {
      errorSpy.mockRestore();
    }

    expect(caught).toBeInstanceOf(Error);
    expect(caught).not.toBeInstanceOf(ValidationError);
    expect((caught as Error).message).toBe('paging_failed');
    expect((caught as Error).message).not.toContain('signing');
    expect((caught as Record<string, unknown>).field).toBeUndefined();
    expect((caught as Record<string, unknown>).reason).toBeUndefined();
    expect((caught as Record<string, unknown>).details).toBeUndefined();
  });

  it('logs field and reason from error.details on failure', () => {
    const validationError = new ValidationError({
      field: 'cursor',
      reason: 'invalid_ulid',
    });

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      unwrapCursor(err(validationError));
    } catch {
      // expected
    }

    expect(errorSpy).toHaveBeenCalled();
    const calls = errorSpy.mock.calls.flat();
    const logged = calls.map((c) => (typeof c === 'string' ? c : JSON.stringify(c))).join(' ');
    expect(logged).toContain('cursor');
    expect(logged).toContain('invalid_ulid');
    errorSpy.mockRestore();
  });

  it('reads field exclusively from error.details for cursor errors', () => {
    const validationError = new ValidationError({
      field: 'cursor_field_from_details',
      reason: 'invalid_ulid',
    });
    Object.defineProperty(validationError, 'field', {
      value: 'stray_cursor_field',
      configurable: true,
      enumerable: true,
    });

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      unwrapCursor(err(validationError));
    } catch {
      // expected
    }

    expect(errorSpy).toHaveBeenCalled();
    const calls = errorSpy.mock.calls.flat();
    const logged = calls.map((c) => (typeof c === 'string' ? c : JSON.stringify(c))).join(' ');
    expect(logged).toContain('cursor_field_from_details');
    expect(logged).not.toContain('stray_cursor_field');
    errorSpy.mockRestore();
  });
});

describe('unwrapDecodedCursor', () => {
  it('returns Ulid intact on successful decodeCursor result', () => {
    const id = generateUlid();

    const unwrapped = unwrapDecodedCursor(ok(id));

    expect(unwrapped).toBe(id);
  });

  it('re-throws ValidationError as is when decodeCursor returns ValidationError', () => {
    const validationError = new ValidationError({
      field: 'cursor',
      reason: 'forged_cursor',
    });

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let caught: unknown;
    try {
      unwrapDecodedCursor(err(validationError));
    } catch (error) {
      caught = error;
    } finally {
      errorSpy.mockRestore();
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect(caught).toBe(validationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'cursor',
      reason: 'forged_cursor',
    });
  });

  it('throws generic paging_failed Error and does not leak details when error is not ValidationError', () => {
    const internalError = new Error('cursor verification failed internally');

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let caught: unknown;
    try {
      unwrapDecodedCursor(err(internalError as unknown as ValidationError));
    } catch (error) {
      caught = error;
    } finally {
      errorSpy.mockRestore();
    }

    expect(caught).toBeInstanceOf(Error);
    expect(caught).not.toBeInstanceOf(ValidationError);
    expect((caught as Error).message).toBe('paging_failed');
    expect((caught as Error).message).not.toContain('verification');
    expect((caught as Record<string, unknown>).field).toBeUndefined();
    expect((caught as Record<string, unknown>).reason).toBeUndefined();
    expect((caught as Record<string, unknown>).details).toBeUndefined();
  });

  it('logs field and reason from error.details on failure', () => {
    const validationError = new ValidationError({
      field: 'cursor',
      reason: 'invalid_cursor',
    });

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      unwrapDecodedCursor(err(validationError));
    } catch {
      // expected
    }

    expect(errorSpy).toHaveBeenCalled();
    const calls = errorSpy.mock.calls.flat();
    const logged = calls.map((c) => (typeof c === 'string' ? c : JSON.stringify(c))).join(' ');
    expect(logged).toContain('cursor');
    expect(logged).toContain('invalid_cursor');
    errorSpy.mockRestore();
  });

  it('reads field exclusively from error.details without reading error.field property directly', () => {
    const validationError = new ValidationError({
      field: 'decoded_cursor_field',
      reason: 'forged_cursor',
    });
    Object.defineProperty(validationError, 'field', {
      value: 'stray_field',
      configurable: true,
      enumerable: true,
    });

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      unwrapDecodedCursor(err(validationError));
    } catch {
      // expected
    }

    expect(errorSpy).toHaveBeenCalled();
    const calls = errorSpy.mock.calls.flat();
    const logged = calls.map((c) => (typeof c === 'string' ? c : JSON.stringify(c))).join(' ');
    expect(logged).toContain('decoded_cursor_field');
    expect(logged).not.toContain('stray_field');
    errorSpy.mockRestore();
  });
});

describe('decodeCursor', () => {
  const secret = 'paging-unwrap-test-secret-at-least-32-chars';
  const otherSecret = 'other-secret-key-at-least-32-characters!';

  it('returns undefined when cursor is undefined', () => {
    expect(decodeCursor(undefined, secret)).toBeUndefined();
  });

  it('decodes a valid encoded cursor string to Ulid', () => {
    const id = generateUlid();
    const encRes = encodeCursor(id, secret);
    expect(encRes.ok).toBe(true);
    if (!encRes.ok) throw encRes.error;

    const decoded = decodeCursor(encRes.value, secret);
    expect(decoded).toBe(id);
  });

  it('accepts Uint8Array secret interchangeably with string secret', () => {
    const id = generateUlid();
    const key = new TextEncoder().encode(secret);
    const encRes = encodeCursor(id, key);
    expect(encRes.ok).toBe(true);
    if (!encRes.ok) throw encRes.error;

    expect(decodeCursor(encRes.value, secret)).toBe(id);
    expect(decodeCursor(encRes.value, key)).toBe(id);
  });

  it('rejects cursor signed with another secret with ValidationError (forged_cursor)', () => {
    const id = generateUlid();
    const foreignRes = encodeCursor(id, otherSecret);
    expect(foreignRes.ok).toBe(true);
    if (!foreignRes.ok) throw foreignRes.error;

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let caught: unknown;
    try {
      decodeCursor(foreignRes.value, secret);
    } catch (err) {
      caught = err;
    } finally {
      errorSpy.mockRestore();
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'cursor',
      reason: 'forged_cursor',
    });
  });

  it('rejects corrupted cursor: empty string', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let caught: unknown;
    try {
      decodeCursor('', secret);
    } catch (err) {
      caught = err;
    } finally {
      errorSpy.mockRestore();
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'cursor',
      reason: 'invalid_cursor',
    });
  });

  it('rejects corrupted cursor: truncated string', () => {
    const id = generateUlid();
    const encRes = encodeCursor(id, secret);
    expect(encRes.ok).toBe(true);
    if (!encRes.ok) throw encRes.error;

    const truncated = encRes.value.slice(0, 10);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let caught: unknown;
    try {
      decodeCursor(truncated, secret);
    } catch (err) {
      caught = err;
    } finally {
      errorSpy.mockRestore();
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'cursor',
      reason: 'invalid_cursor',
    });
  });

  it('rejects corrupted cursor: extra delimiter', () => {
    const id = generateUlid();
    const encRes = encodeCursor(id, secret);
    expect(encRes.ok).toBe(true);
    if (!encRes.ok) throw encRes.error;

    const extraDots = `${encRes.value}.extra.part`;
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let caught: unknown;
    try {
      decodeCursor(extraDots, secret);
    } catch (err) {
      caught = err;
    } finally {
      errorSpy.mockRestore();
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'cursor',
      reason: 'invalid_cursor',
    });
  });

  it('throws generic paging_failed Error without leaking details when decode fails internally', () => {
    const id = generateUlid();
    const encRes = encodeCursor(id, secret);
    expect(encRes.ok).toBe(true);
    if (!encRes.ok) throw encRes.error;

    const spy = vi
      .spyOn(core, 'decodeCursor')
      .mockReturnValueOnce(err(new Error('internal secret or signature breakdown') as unknown as ValidationError));

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let caught: unknown;
    try {
      decodeCursor(encRes.value, secret);
    } catch (err) {
      caught = err;
    } finally {
      spy.mockRestore();
      errorSpy.mockRestore();
    }

    expect(caught).toBeInstanceOf(Error);
    expect(caught).not.toBeInstanceOf(ValidationError);
    expect((caught as Error).message).toBe('paging_failed');
    expect((caught as Error).message).not.toContain('secret');
    expect((caught as Error).message).not.toContain('signature');
    expect((caught as Record<string, unknown>).field).toBeUndefined();
    expect((caught as Record<string, unknown>).reason).toBeUndefined();
    expect((caught as Record<string, unknown>).details).toBeUndefined();
  });

  it('logs field and reason from error.details on decodeCursor failure', () => {
    const id = generateUlid();
    const foreignRes = encodeCursor(id, otherSecret);
    expect(foreignRes.ok).toBe(true);
    if (!foreignRes.ok) throw foreignRes.error;

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      decodeCursor(foreignRes.value, secret);
    } catch {
      // expected
    }

    expect(errorSpy).toHaveBeenCalled();
    const calls = errorSpy.mock.calls.flat();
    const logged = calls.map((c) => (typeof c === 'string' ? c : JSON.stringify(c))).join(' ');
    expect(logged).toContain('cursor');
    expect(logged).toContain('forged_cursor');
    errorSpy.mockRestore();
  });
});

