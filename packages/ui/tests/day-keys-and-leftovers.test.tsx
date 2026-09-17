import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { useIsMobile } from '../src/hooks/useIsMobile.js';
import { getTimelineDayKey, getPreviousDayKey } from '../src/history/HistoryTimeline.js';
import { extractErrorCode } from '../src/feedback/formatError.js';
import { INVALID_TIMELINE_DAY_KEY } from '../src/index.js';

class MockElement {
  nodeType = 1;
  tagName = 'DIV';
  ownerDocument: MockDocument | null = null;
  firstChild: MockElement | null = null;
  style: Record<string, string> = {};

  private readonly listeners = new Map<string, Set<(e: unknown) => void>>();

  addEventListener(type: string, listener: (e: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: (e: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  appendChild<T extends MockElement>(child: T): T {
    return child;
  }

  removeChild<T extends MockElement>(child: T): T {
    return child;
  }

  setAttribute(_name: string, _value: string): void {}
  removeAttribute(_name: string): void {}
}

class MockIFrameElement extends MockElement {}

class MockDocument {
  nodeType = 9;
  activeElement: MockElement | null = null;
  defaultView: MockWindow | null = null;

  private readonly listeners = new Map<string, Set<(e: unknown) => void>>();

  addEventListener(type: string, listener: (e: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: (e: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  createElement(tagName: string): MockElement {
    const el = new MockElement();
    el.tagName = tagName.toUpperCase();
    el.ownerDocument = this;
    return el;
  }

  createElementNS(_ns: string, tagName: string): MockElement {
    return this.createElement(tagName);
  }
}

interface MockMediaQueryListModern {
  matches: boolean;
  media: string;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
}

interface MockMediaQueryListLegacy {
  matches: boolean;
  media: string;
  addListener: ReturnType<typeof vi.fn>;
  removeListener: ReturnType<typeof vi.fn>;
}

class MockWindow {
  document: MockDocument;
  defaultView: MockWindow;
  HTMLIFrameElement = MockIFrameElement;
  HTMLElement = MockElement;
  Element = MockElement;
  Node = MockElement;
  matchMedia: ((query: string) => MockMediaQueryListModern | MockMediaQueryListLegacy) | undefined;

  private readonly listeners = new Map<string, Set<(e: unknown) => void>>();

  constructor(doc: MockDocument) {
    this.document = doc;
    this.defaultView = this;
  }

  addEventListener(type: string, listener: (e: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: (e: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }
}

describe('FND-UI-3: Timeline day keys, error code extractor and mobile hook coverage', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // =========================================================================
  // 1. Ключ дня (getTimelineDayKey)
  // =========================================================================
  describe('1. getTimelineDayKey', () => {
    it('produces different day keys across time zones for the same UTC moment', () => {
      // 01:30 UTC on May 10 is still May 9 in UTC-4 (New York) and UTC-10 (Honolulu)
      const isoMoment = '2026-05-10T01:30:00.000Z';

      const utcKey = getTimelineDayKey(isoMoment, 'UTC');
      const nyKey = getTimelineDayKey(isoMoment, 'America/New_York');
      const honoluluKey = getTimelineDayKey(isoMoment, 'Pacific/Honolulu');
      const tokyoKey = getTimelineDayKey(isoMoment, 'Asia/Tokyo');

      expect(utcKey).toBe('2026-05-10');
      expect(nyKey).toBe('2026-05-09');
      expect(honoluluKey).toBe('2026-05-09');
      expect(tokyoKey).toBe('2026-05-10');
      expect(utcKey).not.toBe(nyKey);
      expect(utcKey).not.toBe(honoluluKey);
    });

    it('formats valid canonical YYYY-MM-DD day key when timeZone is omitted without throwing', () => {
      const dateMoment = new Date('2026-06-15T12:00:00.000Z');
      const strMoment = '2026-06-15T12:00:00.000Z';

      const keyFromDate = getTimelineDayKey(dateMoment);
      const keyFromStr = getTimelineDayKey(strMoment);

      expect(keyFromDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(keyFromStr).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(keyFromDate.length).toBe(10);
      expect(keyFromStr.length).toBe(10);
    });

    it('accepts Date, ISO string, and timestamp number yielding identical day keys', () => {
      const iso = '2026-08-20T16:45:30.500Z';
      const date = new Date(iso);
      const timestamp = date.getTime();
      const explicitTz = 'UTC';

      const keyDate = getTimelineDayKey(date, explicitTz);
      const keyString = getTimelineDayKey(iso, explicitTz);
      const keyNumber = getTimelineDayKey(timestamp, explicitTz);

      expect(keyDate).toBe('2026-08-20');
      expect(keyString).toBe('2026-08-20');
      expect(keyNumber).toBe('2026-08-20');
      expect(keyDate).toBe(keyString);
      expect(keyString).toBe(keyNumber);
    });
  });

  // =========================================================================
  // 2. Предыдущий день (getPreviousDayKey)
  // =========================================================================
  describe('2. getPreviousDayKey', () => {
    it('rolls over month boundaries from first day of month to last day of previous month', () => {
      expect(getPreviousDayKey('2026-05-01')).toBe('2026-04-30');
      expect(getPreviousDayKey('2026-07-01')).toBe('2026-06-30');
      expect(getPreviousDayKey('2026-10-01')).toBe('2026-09-30');
      expect(getPreviousDayKey('2026-12-01')).toBe('2026-11-30');
      expect(getPreviousDayKey('2026-08-01')).toBe('2026-07-31');
    });

    it('rolls over year boundary from January 1st to December 31st of previous year', () => {
      expect(getPreviousDayKey('2026-01-01')).toBe('2025-12-31');
      expect(getPreviousDayKey('2024-01-01')).toBe('2023-12-31');
      expect(getPreviousDayKey('2000-01-01')).toBe('1999-12-31');
    });

    it('handles leap years correctly on March 1st (29 Feb in leap year, 28 Feb in non-leap year)', () => {
      expect(getPreviousDayKey('2024-03-01')).toBe('2024-02-29');
      expect(getPreviousDayKey('2025-03-01')).toBe('2025-02-28');
      expect(getPreviousDayKey('2000-03-01')).toBe('2000-02-29');
      expect(getPreviousDayKey('1900-03-01')).toBe('1900-02-28');
    });

    it('decrements mid-month days correctly with zero-based month adjustment', () => {
      expect(getPreviousDayKey('2026-05-15')).toBe('2026-05-14');
      expect(getPreviousDayKey('2026-05-02')).toBe('2026-05-01');
      expect(getPreviousDayKey('2026-11-20')).toBe('2026-11-19');
    });

    it('returns unparseable keys as-is without modification', () => {
      expect(getPreviousDayKey('not-a-valid-key')).toBe('not-a-valid-key');
      expect(getPreviousDayKey('')).toBe('');
      expect(getPreviousDayKey('2026')).toBe('2026');
      expect(getPreviousDayKey('invalid-day-key')).toBe('invalid-day-key');
      expect(getPreviousDayKey('2026-05')).toBe('2026-05');
      expect(getPreviousDayKey('2026/05/01')).toBe('2026/05/01');
    });
  });

  // =========================================================================
  // 3. Неразборчивый момент (getTimelineDayKey)
  // =========================================================================
  describe('3. getTimelineDayKey on invalid moment', () => {
    it('returns constant invalid day key when formatting an unparseable invalid date string without throwing', () => {
      expect(getTimelineDayKey('invalid-date-string', 'UTC')).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(getTimelineDayKey('not-a-valid-iso', 'UTC')).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(getTimelineDayKey('2026-13-45T99:99:99Z', 'UTC')).toBe(INVALID_TIMELINE_DAY_KEY);
    });
  });

  // =========================================================================
  // 4. Код ошибки (extractErrorCode)
  // =========================================================================
  describe('4. extractErrorCode', () => {
    it('returns trimmed string for non-empty string errors', () => {
      expect(extractErrorCode('  AUTH_ERROR  ')).toBe('AUTH_ERROR');
      expect(extractErrorCode('ERR_NETWORK')).toBe('ERR_NETWORK');
      expect(extractErrorCode('\n\tERR_TIMEOUT\r\n ')).toBe('ERR_TIMEOUT');
      expect(extractErrorCode('SINGLE')).toBe('SINGLE');
    });

    it('extracts and trims non-empty string code property from object', () => {
      expect(extractErrorCode({ code: '  VALIDATION_FAILED  ' })).toBe('VALIDATION_FAILED');
      expect(extractErrorCode({ code: 'NOT_FOUND' })).toBe('NOT_FOUND');
      expect(extractErrorCode({ code: '\tINTERNAL_ERROR\n', status: 500 })).toBe('INTERNAL_ERROR');
    });

    it('returns null for empty string or whitespace-only string', () => {
      expect(extractErrorCode('')).toBeNull();
      expect(extractErrorCode('   ')).toBeNull();
      expect(extractErrorCode('\n\t\r ')).toBeNull();
    });

    it('returns null for object without code or with empty/whitespace code', () => {
      expect(extractErrorCode({})).toBeNull();
      expect(extractErrorCode({ message: 'Something broke' })).toBeNull();
      expect(extractErrorCode({ code: '' })).toBeNull();
      expect(extractErrorCode({ code: '   ' })).toBeNull();
    });

    it('returns null when code property is not a string', () => {
      expect(extractErrorCode({ code: 123 as unknown as string })).toBeNull();
      expect(extractErrorCode({ code: true as unknown as string })).toBeNull();
      expect(extractErrorCode({ code: {} as unknown as string })).toBeNull();
      expect(extractErrorCode({ code: [] as unknown as string })).toBeNull();
      expect(extractErrorCode({ code: null as unknown as string })).toBeNull();
      expect(extractErrorCode({ code: undefined as unknown as string })).toBeNull();
    });

    it('returns null for null and undefined error inputs', () => {
      expect(extractErrorCode(null)).toBeNull();
      expect(extractErrorCode(undefined)).toBeNull();
    });
  });

  // =========================================================================
  // 5. Узкий экран (useIsMobile)
  // =========================================================================
  describe('5. useIsMobile', () => {
    it('returns false without exception when window or matchMedia is missing', () => {
      // Case A: window is undefined
      let valueNoWindow: boolean | undefined;
      function ConsumerNoWindow() {
        valueNoWindow = useIsMobile();
        return null;
      }
      renderToStaticMarkup(React.createElement(ConsumerNoWindow));
      expect(valueNoWindow).toBe(false);

      // Case B: window is defined, but matchMedia is undefined
      const doc = new MockDocument();
      const win = new MockWindow(doc);
      win.matchMedia = undefined;
      vi.stubGlobal('window', win);
      vi.stubGlobal('document', doc);

      let valueNoMatchMedia: boolean | undefined;
      function ConsumerNoMatchMedia() {
        valueNoMatchMedia = useIsMobile();
        return null;
      }
      renderToStaticMarkup(React.createElement(ConsumerNoMatchMedia));
      expect(valueNoMatchMedia).toBe(false);
    });

    it('initializes value from matchMedia query result, updates on query change, and cleans up on unmount', async () => {
      const doc = new MockDocument();
      const win = new MockWindow(doc);
      const container = new MockElement();
      container.ownerDocument = doc;

      const mediaListeners = new Set<(e: { matches: boolean }) => void>();
      const mql: MockMediaQueryListModern = {
        matches: true,
        media: '(max-width: 768px)',
        addEventListener: vi.fn((_event: string, cb: (e: { matches: boolean }) => void) => {
          mediaListeners.add(cb);
        }),
        removeEventListener: vi.fn((_event: string, cb: (e: { matches: boolean }) => void) => {
          mediaListeners.delete(cb);
        }),
      };
      win.matchMedia = vi.fn(() => mql);

      vi.stubGlobal('window', win);
      vi.stubGlobal('document', doc);
      vi.stubGlobal('HTMLIFrameElement', MockIFrameElement);
      vi.stubGlobal('HTMLElement', MockElement);
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

      let capturedMobile: boolean | undefined;
      function MobileConsumer() {
        capturedMobile = useIsMobile();
        return null;
      }

      const root = createRoot(container as unknown as HTMLElement);

      // 1. Initial mount gets value from matchMedia
      await act(async () => {
        root.render(React.createElement(MobileConsumer));
      });
      expect(capturedMobile).toBe(true);
      expect(mql.addEventListener).toHaveBeenCalledTimes(1);
      expect(mediaListeners.size).toBe(1);

      // 2. Change in matchMedia updates the hook value
      await act(async () => {
        for (const listener of mediaListeners) {
          listener({ matches: false });
        }
      });
      expect(capturedMobile).toBe(false);

      // 3. Another change updates back to true
      await act(async () => {
        for (const listener of mediaListeners) {
          listener({ matches: true });
        }
      });
      expect(capturedMobile).toBe(true);

      // 4. Unmount cleans up event listener subscription
      await act(async () => {
        root.unmount();
      });
      expect(mql.removeEventListener).toHaveBeenCalledTimes(1);
      expect(mediaListeners.size).toBe(0);
    });

    it('supports legacy addListener and removeListener fallback when addEventListener is unavailable', async () => {
      const doc = new MockDocument();
      const win = new MockWindow(doc);
      const container = new MockElement();
      container.ownerDocument = doc;

      const legacyListeners = new Set<(e: { matches: boolean }) => void>();
      const mql: MockMediaQueryListLegacy = {
        matches: false,
        media: '(max-width: 768px)',
        addListener: vi.fn((cb: (e: { matches: boolean }) => void) => {
          legacyListeners.add(cb);
        }),
        removeListener: vi.fn((cb: (e: { matches: boolean }) => void) => {
          legacyListeners.delete(cb);
        }),
      };
      win.matchMedia = vi.fn(() => mql);

      vi.stubGlobal('window', win);
      vi.stubGlobal('document', doc);
      vi.stubGlobal('HTMLIFrameElement', MockIFrameElement);
      vi.stubGlobal('HTMLElement', MockElement);
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

      let capturedMobile: boolean | undefined;
      function MobileConsumer() {
        capturedMobile = useIsMobile();
        return null;
      }

      const root = createRoot(container as unknown as HTMLElement);

      // 1. Initial mount gets initial value
      await act(async () => {
        root.render(React.createElement(MobileConsumer));
      });
      expect(capturedMobile).toBe(false);
      expect(mql.addListener).toHaveBeenCalledTimes(1);
      expect(legacyListeners.size).toBe(1);

      // 2. Query change triggers state update
      await act(async () => {
        for (const listener of legacyListeners) {
          listener({ matches: true });
        }
      });
      expect(capturedMobile).toBe(true);

      // 3. Unmount triggers removeListener cleanup
      await act(async () => {
        root.unmount();
      });
      expect(mql.removeListener).toHaveBeenCalledTimes(1);
      expect(legacyListeners.size).toBe(0);
    });
  });
});
