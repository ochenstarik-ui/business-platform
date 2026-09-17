import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { changeLanguage } from '@krona/config/i18n';
import {
  fieldValue,
  FIELD_ABSENT,
  type UtcInstant,
} from '@krona/core';
import {
  DEFAULT_EMPTY_PLACEHOLDER,
  formatValueDate,
  formatValueDateTime,
  DateValue,
  DateTimeValue,
  HistoryTimeline,
  HistoryTimelineItem,
  groupTimelineEntriesByDay,
  INVALID_TIMELINE_DAY_KEY,
  INVALID_DAY_KEY,
  type TimelineEntry,
} from '../src/index.js';
import { getTimelineDayKey } from '../src/history/HistoryTimeline.js';

describe('FND-UI-4: Unparseable dates do not crash history timeline and value formatters', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(async () => {
    await changeLanguage('ru');
  });

  // =========================================================================
  // 1. formatValueDate with unparseable inputs
  // =========================================================================
  describe('1. formatValueDate with unparseable inputs', () => {
    it('returns DEFAULT_EMPTY_PLACEHOLDER without throwing on unparseable date strings', () => {
      expect(formatValueDate('invalid-date-string', 'UTC')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDate('not-a-date', 'UTC')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDate('2026-99-99T99:99:99Z', 'UTC')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDate('', 'UTC')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDate('abc-def', 'America/New_York')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDate('unknown', 'Asia/Tokyo')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
    });

    it('returns DEFAULT_EMPTY_PLACEHOLDER without throwing on new Date(NaN)', () => {
      const nanDate = new Date(Number.NaN);
      expect(formatValueDate(nanDate, 'UTC')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDate(nanDate, 'Europe/Moscow')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDate(nanDate, 'Asia/Novosibirsk')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
    });

    it('returns DEFAULT_EMPTY_PLACEHOLDER without throwing on NaN and non-finite numbers', () => {
      expect(formatValueDate(Number.NaN, 'UTC')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDate(Number.POSITIVE_INFINITY, 'UTC')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDate(Number.NEGATIVE_INFINITY, 'UTC')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDate(Number.NaN, 'Asia/Tokyo')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
    });

    it('renders DateValue without crashing when passed unparseable values', () => {
      const htmlFromStr = renderToStaticMarkup(
        <DateValue value="invalid-date-string" timeZone="UTC" />,
      );
      expect(htmlFromStr).toContain(DEFAULT_EMPTY_PLACEHOLDER);

      const htmlFromNanDate = renderToStaticMarkup(
        <DateValue value={new Date(Number.NaN)} timeZone="UTC" />,
      );
      expect(htmlFromNanDate).toContain(DEFAULT_EMPTY_PLACEHOLDER);

      const htmlFromNanNum = renderToStaticMarkup(
        <DateValue value={Number.NaN} timeZone="UTC" />,
      );
      expect(htmlFromNanNum).toContain(DEFAULT_EMPTY_PLACEHOLDER);
    });
  });

  // =========================================================================
  // 2. formatValueDateTime with unparseable inputs
  // =========================================================================
  describe('2. formatValueDateTime with unparseable inputs', () => {
    it('returns DEFAULT_EMPTY_PLACEHOLDER without throwing on unparseable date strings', () => {
      expect(formatValueDateTime('invalid-date-string', 'UTC')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDateTime('not-a-date', 'UTC')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDateTime('2026-99-99T99:99:99Z', 'UTC')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDateTime('', 'UTC')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDateTime('corrupt-string', 'America/New_York')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDateTime('bad-timestamp', 'Asia/Tokyo')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
    });

    it('returns DEFAULT_EMPTY_PLACEHOLDER without throwing on new Date(NaN)', () => {
      const nanDate = new Date(Number.NaN);
      expect(formatValueDateTime(nanDate, 'UTC')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDateTime(nanDate, 'Europe/Moscow')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDateTime(nanDate, 'Asia/Novosibirsk')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
    });

    it('returns DEFAULT_EMPTY_PLACEHOLDER without throwing on NaN and non-finite numbers', () => {
      expect(formatValueDateTime(Number.NaN, 'UTC')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDateTime(Number.POSITIVE_INFINITY, 'UTC')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDateTime(Number.NEGATIVE_INFINITY, 'UTC')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(formatValueDateTime(Number.NaN, 'Asia/Tokyo')).toBe(DEFAULT_EMPTY_PLACEHOLDER);
    });

    it('renders DateTimeValue without crashing when passed unparseable values', () => {
      const htmlFromStr = renderToStaticMarkup(
        <DateTimeValue value="invalid-date-string" timeZone="UTC" />,
      );
      expect(htmlFromStr).toContain(DEFAULT_EMPTY_PLACEHOLDER);

      const htmlFromNanDate = renderToStaticMarkup(
        <DateTimeValue value={new Date(Number.NaN)} timeZone="UTC" />,
      );
      expect(htmlFromNanDate).toContain(DEFAULT_EMPTY_PLACEHOLDER);

      const htmlFromNanNum = renderToStaticMarkup(
        <DateTimeValue value={Number.NaN} timeZone="UTC" />,
      );
      expect(htmlFromNanNum).toContain(DEFAULT_EMPTY_PLACEHOLDER);
    });
  });

  // =========================================================================
  // 3. getTimelineDayKey constant and unparseable moment handling
  // =========================================================================
  describe('3. getTimelineDayKey constant and unparseable moment', () => {
    it('exports INVALID_TIMELINE_DAY_KEY constant that differs from canonical YYYY-MM-DD day keys', () => {
      expect(INVALID_TIMELINE_DAY_KEY).toBeDefined();
      expect(typeof INVALID_TIMELINE_DAY_KEY).toBe('string');
      expect(INVALID_TIMELINE_DAY_KEY.length).toBeGreaterThan(0);
      expect(INVALID_TIMELINE_DAY_KEY).not.toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(INVALID_TIMELINE_DAY_KEY).not.toMatch(/^\d{4}/);
      expect(INVALID_DAY_KEY).toBe(INVALID_TIMELINE_DAY_KEY);
    });

    it('returns INVALID_TIMELINE_DAY_KEY without throwing on unparseable date strings', () => {
      expect(getTimelineDayKey('invalid-date-string', 'UTC')).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(getTimelineDayKey('not-a-valid-iso', 'UTC')).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(getTimelineDayKey('2026-13-45T99:99:99Z', 'UTC')).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(getTimelineDayKey('', 'UTC')).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(getTimelineDayKey('   ', 'UTC')).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(getTimelineDayKey('not-a-date', 'Asia/Tokyo')).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(getTimelineDayKey('bad-date', 'America/New_York')).toBe(INVALID_TIMELINE_DAY_KEY);
    });

    it('returns INVALID_TIMELINE_DAY_KEY without throwing on new Date(NaN)', () => {
      const nanDate = new Date(Number.NaN);
      expect(getTimelineDayKey(nanDate, 'UTC')).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(getTimelineDayKey(nanDate, 'Asia/Novosibirsk')).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(getTimelineDayKey(nanDate, 'Europe/Moscow')).toBe(INVALID_TIMELINE_DAY_KEY);
    });

    it('returns INVALID_TIMELINE_DAY_KEY without throwing on NaN number', () => {
      expect(getTimelineDayKey(Number.NaN, 'UTC')).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(getTimelineDayKey(Number.NaN, 'Asia/Tokyo')).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(getTimelineDayKey(Number.POSITIVE_INFINITY, 'UTC')).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(getTimelineDayKey(Number.NEGATIVE_INFINITY, 'UTC')).toBe(INVALID_TIMELINE_DAY_KEY);
    });

    it('returns the same constant key for diverse unparseable inputs across timezones', () => {
      const keyStr = getTimelineDayKey('random-corrupt-string', 'UTC');
      const keyNanDate = getTimelineDayKey(new Date(Number.NaN), 'Europe/London');
      const keyNanNum = getTimelineDayKey(Number.NaN, 'Pacific/Auckland');

      expect(keyStr).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(keyNanDate).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(keyNanNum).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(keyStr).toBe(keyNanDate);
      expect(keyNanDate).toBe(keyNanNum);
    });
  });

  // =========================================================================
  // 4. groupTimelineEntriesByDay with corrupted entries
  // =========================================================================
  describe('4. groupTimelineEntriesByDay with corrupted entries', () => {
    const refIso = '2026-09-06T12:00:00.000Z';
    const tz = 'UTC';

    const entryToday: TimelineEntry = {
      field: 'title',
      actorId: '01HRX000000000000000000001',
      actorName: 'Анна Васильева',
      occurredAt: new Date('2026-09-06T10:00:00.000Z') as UtcInstant,
      eventId: '01HRX000000000000000000001',
      from: FIELD_ABSENT,
      to: fieldValue('Ведущий аналитик'),
      collapsedCount: 1,
    };

    const entryYesterday: TimelineEntry = {
      field: 'department',
      actorId: '01HRX000000000000000000001',
      actorName: 'Анна Васильева',
      occurredAt: new Date('2026-09-05T14:30:00.000Z') as UtcInstant,
      eventId: '01HRX000000000000000000002',
      from: FIELD_ABSENT,
      to: fieldValue('Аналитика'),
      collapsedCount: 1,
    };

    const entryOlder: TimelineEntry = {
      field: 'status',
      actorId: '01HRX000000000000000000001',
      actorName: 'Анна Васильева',
      occurredAt: new Date('2026-08-15T09:00:00.000Z') as UtcInstant,
      eventId: '01HRX000000000000000000003',
      from: FIELD_ABSENT,
      to: fieldValue('active'),
      collapsedCount: 1,
    };

    const entryCorruptString: TimelineEntry = {
      field: 'notes',
      actorId: '01HRX000000000000000000002',
      actorName: 'Сергей Морозов',
      occurredAt: 'not-a-valid-date-string' as unknown as UtcInstant,
      eventId: '01HRX000000000000000000004',
      from: FIELD_ABSENT,
      to: fieldValue('Повреждённая запись 1'),
      collapsedCount: 1,
    };

    const entryCorruptNanDate: TimelineEntry = {
      field: 'phone',
      actorId: '01HRX000000000000000000002',
      actorName: 'Сергей Морозов',
      occurredAt: new Date(Number.NaN) as UtcInstant,
      eventId: '01HRX000000000000000000005',
      from: FIELD_ABSENT,
      to: fieldValue('+79998887766'),
      collapsedCount: 1,
    };

    const entryCorruptNanNum: TimelineEntry = {
      field: 'email',
      actorId: '01HRX000000000000000000002',
      actorName: 'Сергей Морозов',
      occurredAt: Number.NaN as unknown as UtcInstant,
      eventId: '01HRX000000000000000000006',
      from: FIELD_ABSENT,
      to: fieldValue('corrupt@krona.local'),
      collapsedCount: 1,
    };

    it('collects all unparseable entries into a single group, placing it strictly last with placeholder title', () => {
      // Interleave invalid entries at start, middle, and end
      const entries: TimelineEntry[] = [
        entryCorruptString,
        entryToday,
        entryCorruptNanDate,
        entryYesterday,
        entryOlder,
        entryCorruptNanNum,
      ];

      const groups = groupTimelineEntriesByDay(entries, tz, refIso);

      // Normal groups: Today, Yesterday, August 15, 2026
      // Plus 1 group for all corrupted entries
      expect(groups.length).toBe(4);

      // 1. First group: Today
      expect(groups[0].title).toBe('Сегодня');
      expect(groups[0].dateKey).toBe('2026-09-06');
      expect(groups[0].entries.length).toBe(1);
      expect(groups[0].entries[0].eventId).toBe(entryToday.eventId);

      // 2. Second group: Yesterday
      expect(groups[1].title).toBe('Вчера');
      expect(groups[1].dateKey).toBe('2026-09-05');
      expect(groups[1].entries.length).toBe(1);
      expect(groups[1].entries[0].eventId).toBe(entryYesterday.eventId);

      // 3. Third group: 15 августа 2026 г.
      expect(groups[2].title).toContain('15 августа 2026');
      expect(groups[2].dateKey).toBe('2026-08-15');
      expect(groups[2].entries.length).toBe(1);
      expect(groups[2].entries[0].eventId).toBe(entryOlder.eventId);

      // 4. Last group: Corrupted entries
      const lastGroup = groups[groups.length - 1];
      expect(lastGroup.dateKey).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(lastGroup.title).toBe(DEFAULT_EMPTY_PLACEHOLDER);

      // All 3 corrupted entries are in this single group
      expect(lastGroup.entries.length).toBe(3);
      expect(lastGroup.entries[0].eventId).toBe(entryCorruptString.eventId);
      expect(lastGroup.entries[1].eventId).toBe(entryCorruptNanDate.eventId);
      expect(lastGroup.entries[2].eventId).toBe(entryCorruptNanNum.eventId);

      // Verification: ONLY ONE group has INVALID_TIMELINE_DAY_KEY
      const invalidGroups = groups.filter((g) => g.dateKey === INVALID_TIMELINE_DAY_KEY);
      expect(invalidGroups.length).toBe(1);
    });

    it('preserves English localized headers for valid days while keeping placeholder for invalid group', async () => {
      await changeLanguage('en');

      const entries: TimelineEntry[] = [
        entryToday,
        entryCorruptString,
        entryYesterday,
      ];

      const groups = groupTimelineEntriesByDay(entries, tz, refIso);

      expect(groups.length).toBe(3);
      expect(groups[0].title).toBe('Today');
      expect(groups[0].dateKey).toBe('2026-09-06');
      expect(groups[1].title).toBe('Yesterday');
      expect(groups[1].dateKey).toBe('2026-09-05');

      const lastGroup = groups[groups.length - 1];
      expect(lastGroup.dateKey).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(lastGroup.title).toBe(DEFAULT_EMPTY_PLACEHOLDER);
    });

    it('creates exactly one invalid group when ALL entries are corrupted', () => {
      const entries: TimelineEntry[] = [
        entryCorruptString,
        entryCorruptNanDate,
        entryCorruptNanNum,
      ];

      const groups = groupTimelineEntriesByDay(entries, tz, refIso);

      expect(groups.length).toBe(1);
      expect(groups[0].dateKey).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(groups[0].title).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(groups[0].entries.length).toBe(3);
    });

    it('creates no invalid group when all entries are valid', () => {
      const entries: TimelineEntry[] = [
        entryToday,
        entryYesterday,
      ];

      const groups = groupTimelineEntriesByDay(entries, tz, refIso);

      expect(groups.length).toBe(2);
      expect(groups[0].dateKey).toBe('2026-09-06');
      expect(groups[1].dateKey).toBe('2026-09-05');
      const invalidGroups = groups.filter((g) => g.dateKey === INVALID_TIMELINE_DAY_KEY);
      expect(invalidGroups.length).toBe(0);
    });
  });

  // =========================================================================
  // 5. HistoryTimeline rendering with unparseable entries
  // =========================================================================
  describe('5. HistoryTimeline rendering with unparseable entries', () => {
    const refIso = '2026-09-06T12:00:00.000Z';
    const tz = 'UTC';

    const validEntry: TimelineEntry = {
      field: 'title',
      actorId: '01HRX000000000000000000001',
      actorName: 'Ольга Кузнецова',
      occurredAt: new Date('2026-09-06T10:00:00.000Z') as UtcInstant,
      eventId: '01HRX000000000000000000010',
      from: FIELD_ABSENT,
      to: fieldValue('Ведущий специалист'),
      collapsedCount: 1,
    };

    const corruptEntry: TimelineEntry = {
      field: 'notes',
      actorId: '01HRX000000000000000000002',
      actorName: 'Павел Игнатьев',
      occurredAt: 'not-a-valid-moment' as unknown as UtcInstant,
      eventId: '01HRX000000000000000000011',
      from: FIELD_ABSENT,
      to: fieldValue('Испорченная запись'),
      collapsedCount: 1,
    };

    it('renders HistoryTimeline without throwing when mixed with corrupt entries and shows valid entries', () => {
      const entries: TimelineEntry[] = [validEntry, corruptEntry];

      const html = renderToStaticMarkup(
        <HistoryTimeline
          entries={entries}
          groupByDay={true}
          referenceDate={refIso}
          timeZone={tz}
        />,
      );

      // Valid entry content is present
      expect(html).toContain('Ольга Кузнецова');
      expect(html).toContain('Ведущий специалист');
      expect(html).toContain('Сегодня');

      // Corrupt entry content is rendered without crashing
      expect(html).toContain('Павел Игнатьев');
      expect(html).toContain('Испорченная запись');

      // Placeholder is present for the corrupt group header
      expect(html).toContain(DEFAULT_EMPTY_PLACEHOLDER);
    });

    it('renders HistoryTimelineItem directly for a corrupt entry without throwing', () => {
      const html = renderToStaticMarkup(
        <HistoryTimelineItem entry={corruptEntry} timeZone={tz} />,
      );

      expect(html).toContain('Павел Игнатьев');
      expect(html).toContain('Испорченная запись');
      // formatValueDateTime returns placeholder for unparseable time
      expect(html).toContain(DEFAULT_EMPTY_PLACEHOLDER);
    });

    it('renders HistoryTimeline with groupByDay=false and corrupt entries without throwing', () => {
      const entries: TimelineEntry[] = [validEntry, corruptEntry];

      const html = renderToStaticMarkup(
        <HistoryTimeline
          entries={entries}
          groupByDay={false}
          referenceDate={refIso}
          timeZone={tz}
        />,
      );

      expect(html).toContain('Ольга Кузнецова');
      expect(html).toContain('Ведущий специалист');
      expect(html).toContain('Павел Игнатьев');
      expect(html).toContain('Испорченная запись');
    });
  });
});
