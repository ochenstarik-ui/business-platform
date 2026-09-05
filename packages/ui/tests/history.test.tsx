import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { changeLanguage } from '@krona/config/i18n';
import {
  buildFieldHistory,
  FIELD_ABSENT,
  fieldValue,
  type DomainEvent,
  type FieldHistoryEntry,
  type UtcInstant,
} from '@krona/core';
import {
  HistoryTimeline,
  HistoryTimelineItem,
  detectChangeKind,
  formatPresenceValue,
  buildAccessibleAnnouncement,
  groupTimelineEntriesByDay,
  type TimelineEntry,
} from '../src/index.js';
import { readFileSync, readdirSync, statSync } from 'fs';
import { resolve, join } from 'path';

function createDate(year: number, month: number, day: number, hours = 12, minutes = 0): UtcInstant {
  return new Date(Date.UTC(year, month - 1, day, hours, minutes)) as UtcInstant;
}

describe('KRONA-DEV-50 History Timeline (W-50)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(async () => {
    await changeLanguage('ru');
  });

  describe('1. Three distinct kinds of records (Created, Changed, Cleared)', () => {
    it('renders "Created" (field added) when previous presence was absent', () => {
      const entry: TimelineEntry = {
        field: 'email',
        actorId: '01HRX000000000000000000001',
        actorName: 'Александр Смирнов',
        occurredAt: createDate(2026, 9, 6, 10, 30),
        eventId: '01HRX000000000000000000002',
        from: FIELD_ABSENT,
        to: fieldValue('admin@krona.local'),
        collapsedCount: 1,
      };

      const kind = detectChangeKind(entry);
      expect(kind).toBe('created');

      const html = renderToStaticMarkup(
        <HistoryTimelineItem entry={entry} />,
      );

      expect(html).toContain('krona-timeline-item--created');
      expect(html).toContain('krona-timeline-dot--created');
      expect(html).toContain('Поле добавлено');
      expect(html).toContain('admin@krona.local');
      // Should NOT contain a <del> tag since there was no previous value
      expect(html).not.toContain('<del');
      // Accessible announcement
      expect(html).toContain('email, Поле добавлено');
      expect(html).toContain('Александр Смирнов');
    });

    it('renders "Changed" (value changed) when field is updated from one value to another', () => {
      const entry: TimelineEntry = {
        field: 'title',
        actorId: '01HRX000000000000000000001',
        actorName: 'Иван Петров',
        occurredAt: createDate(2026, 9, 6, 11, 0),
        eventId: '01HRX000000000000000000003',
        from: fieldValue('Инженер'),
        to: fieldValue('Ведущий инженер'),
        collapsedCount: 1,
      };

      const kind = detectChangeKind(entry);
      expect(kind).toBe('changed');

      const html = renderToStaticMarkup(
        <HistoryTimelineItem entry={entry} />,
      );

      expect(html).toContain('krona-timeline-item--changed');
      expect(html).toContain('krona-timeline-dot--changed');
      expect(html).toContain('Значение изменено');
      expect(html).toContain('<del class="krona-timeline-value krona-timeline-value--old">Инженер</del>');
      expect(html).toContain('→');
      expect(html).toContain('<ins class="krona-timeline-value krona-timeline-value--new">Ведущий инженер</ins>');
      // Accessible announcement
      expect(html).toContain('title, Значение изменено');
      expect(html).toContain('Иван Петров');
    });

    it('renders "Cleared" (field cleared) when field value is set to null/empty', () => {
      const entry: TimelineEntry = {
        field: 'phone',
        actorId: '01HRX000000000000000000001',
        actorName: 'Иван Петров',
        occurredAt: createDate(2026, 9, 6, 11, 30),
        eventId: '01HRX000000000000000000004',
        from: fieldValue('+7 999 123-45-67'),
        to: fieldValue(null),
        collapsedCount: 1,
      };

      const kind = detectChangeKind(entry);
      expect(kind).toBe('cleared');

      const html = renderToStaticMarkup(
        <HistoryTimelineItem entry={entry} />,
      );

      expect(html).toContain('krona-timeline-item--cleared');
      expect(html).toContain('krona-timeline-dot--cleared');
      expect(html).toContain('Поле очищено');
      expect(html).toContain('<del class="krona-timeline-value krona-timeline-value--old">+7 999 123-45-67</del>');
      expect(html).toContain('→');
      expect(html).toContain('Очищено');
      // Accessible announcement
      expect(html).toContain('phone, Поле очищено');
    });

    it('rigorously distinguishes "absent" from "cleared"', () => {
      const absentEntry: TimelineEntry = {
        field: 'notes',
        actorId: '01HRX000000000000000000001',
        occurredAt: createDate(2026, 9, 6, 10, 0),
        eventId: '01HRX000000000000000000005',
        from: FIELD_ABSENT,
        to: fieldValue('First note'),
        collapsedCount: 1,
      };

      const clearedEntry: TimelineEntry = {
        field: 'notes',
        actorId: '01HRX000000000000000000001',
        occurredAt: createDate(2026, 9, 6, 12, 0),
        eventId: '01HRX000000000000000000006',
        from: fieldValue('First note'),
        to: fieldValue(null),
        collapsedCount: 1,
      };

      expect(detectChangeKind(absentEntry)).toBe('created');
      expect(detectChangeKind(clearedEntry)).toBe('cleared');

      const absentHtml = renderToStaticMarkup(<HistoryTimelineItem entry={absentEntry} />);
      const clearedHtml = renderToStaticMarkup(<HistoryTimelineItem entry={clearedEntry} />);

      expect(absentHtml).toContain('krona-timeline-item--created');
      expect(absentHtml).not.toContain('krona-timeline-item--cleared');
      expect(absentHtml).toContain('Поле добавлено');

      expect(clearedHtml).toContain('krona-timeline-item--cleared');
      expect(clearedHtml).not.toContain('krona-timeline-item--created');
      expect(clearedHtml).toContain('Поле очищено');
    });
  });

  describe('2. Sensitive / Redacted fields (kind: "redacted")', () => {
    it('displays fact of change without plaintext values and without fake "••••"', () => {
      const entry: TimelineEntry = {
        field: 'passwordHash',
        fieldLabel: 'Пароль',
        actorId: '01HRX000000000000000000001',
        actorName: 'Администратор безопасности',
        occurredAt: createDate(2026, 9, 6, 14, 0),
        eventId: '01HRX000000000000000000007',
        from: { kind: 'redacted' },
        to: { kind: 'redacted' },
        collapsedCount: 1,
      };

      const kind = detectChangeKind(entry);
      expect(kind).toBe('redacted');

      const html = renderToStaticMarkup(
        <HistoryTimelineItem entry={entry} />,
      );

      expect(html).toContain('krona-timeline-item--redacted');
      expect(html).toContain('krona-timeline-dot--redacted');
      expect(html).toContain('Значение скрыто');
      expect(html).toContain('Чувствительные данные защищены политикой безопасности');

      // MUST NOT contain fake dots mask
      expect(html).not.toContain('••••');
      expect(html).not.toContain('***');

      // Accessible announcement indicates value is hidden
      expect(html).toContain('Пароль, Значение скрыто');
      expect(html).toContain('Администратор безопасности');
    });
  });

  describe('3. Collapsed series and expansion on demand', () => {
    it('renders series summary button when collapsedCount > 1', () => {
      const entry: TimelineEntry = {
        field: 'status',
        actorId: '01HRX000000000000000000001',
        occurredAt: createDate(2026, 9, 6, 15, 0),
        eventId: '01HRX000000000000000000008',
        from: fieldValue('draft'),
        to: fieldValue('live'),
        collapsedCount: 5,
      };

      const html = renderToStaticMarkup(
        <HistoryTimelineItem entry={entry} isExpanded={false} />,
      );

      expect(html).toContain('krona-timeline-item--series');
      expect(html).toContain('class="krona-timeline-series-toggle"');
      expect(html).toContain('aria-expanded="false"');
      expect(html).toContain('Изменено 5 раз(а) подряд');
      expect(html).toContain('Раскрыть');
      expect(html).not.toContain('krona-timeline-series-details');
    });

    it('renders expanded details with sub-entries when isExpanded is true', () => {
      const rawEntries: FieldHistoryEntry[] = [
        {
          field: 'status',
          actorId: '01HRX000000000000000000001',
          occurredAt: createDate(2026, 9, 6, 15, 0, 10),
          eventId: '01HRX000000000000000000009',
          from: fieldValue('draft'),
          to: fieldValue('in_review'),
          collapsedCount: 1,
        },
        {
          field: 'status',
          actorId: '01HRX000000000000000000001',
          occurredAt: createDate(2026, 9, 6, 15, 0, 30),
          eventId: '01HRX000000000000000000010',
          from: fieldValue('in_review'),
          to: fieldValue('live'),
          collapsedCount: 1,
        },
      ];

      const entry: TimelineEntry = {
        field: 'status',
        actorId: '01HRX000000000000000000001',
        occurredAt: createDate(2026, 9, 6, 15, 0, 30),
        eventId: '01HRX000000000000000000010',
        from: fieldValue('draft'),
        to: fieldValue('live'),
        collapsedCount: 2,
        rawEntries,
      };

      const html = renderToStaticMarkup(
        <HistoryTimelineItem entry={entry} isExpanded={true} />,
      );

      expect(html).toContain('aria-expanded="true"');
      expect(html).toContain('Свернуть');
      expect(html).toContain('krona-timeline-series-details');
      expect(html).toContain('krona-timeline-series-list');
      expect(html).toContain('draft');
      expect(html).toContain('in_review');
      expect(html).toContain('live');
    });
  });

  describe('4. Grouping by day and day headers', () => {
    it('groups entries into sections by day with localized headers', () => {
      const now = new Date();
      const todayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 10, 0);
      const yesterdayDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);

      const entries: TimelineEntry[] = [
        {
          field: 'name',
          actorId: '01HRX000000000000000000001',
          occurredAt: todayDate,
          eventId: '01HRX000000000000000000011',
          from: FIELD_ABSENT,
          to: fieldValue('Alice'),
          collapsedCount: 1,
        },
        {
          field: 'role',
          actorId: '01HRX000000000000000000001',
          occurredAt: yesterdayDate,
          eventId: '01HRX000000000000000000012',
          from: FIELD_ABSENT,
          to: fieldValue('Manager'),
          collapsedCount: 1,
        },
      ];

      const html = renderToStaticMarkup(
        <HistoryTimeline entries={entries} groupByDay={true} />,
      );

      expect(html).toContain('class="krona-timeline-group"');
      expect(html).toContain('Сегодня');
      expect(html).toContain('Вчера');
      expect(html).toContain('Alice');
      expect(html).toContain('Manager');
    });

    it('formats fixed date older than yesterday without crashing and displays localized date header', async () => {
      // Fixed date 2026-08-15T10:00:00.000Z is weeks before September 2026 (older than yesterday)
      const olderDate = new Date('2026-08-15T10:00:00.000Z') as UtcInstant;
      const entries: TimelineEntry[] = [
        {
          field: 'phone',
          actorId: '01HRX000000000000000000001',
          occurredAt: olderDate,
          eventId: '01HRX000000000000000000099',
          from: FIELD_ABSENT,
          to: fieldValue('+79990001122'),
          collapsedCount: 1,
        },
      ];

      // Russian locale check: 15 августа 2026 г.
      await changeLanguage('ru');
      const htmlRu = renderToStaticMarkup(
        <HistoryTimeline
          entries={entries}
          groupByDay={true}
          referenceDate="2026-09-06T12:00:00.000Z"
          timeZone="UTC"
        />,
      );
      expect(htmlRu).toContain('15 августа 2026');
      expect(htmlRu).not.toContain('Сегодня');
      expect(htmlRu).not.toContain('Вчера');

      // English locale check: August 15, 2026
      await changeLanguage('en');
      const htmlEn = renderToStaticMarkup(
        <HistoryTimeline
          entries={entries}
          groupByDay={true}
          referenceDate="2026-09-06T12:00:00.000Z"
          timeZone="UTC"
        />,
      );
      expect(htmlEn).toContain('August 15, 2026');
      expect(htmlEn).not.toContain('Today');
      expect(htmlEn).not.toContain('Yesterday');

      await changeLanguage('ru');
    });

    it('calculates day boundaries according to tenant timeZone rather than host machine timezone', () => {
      // Instant 2026-09-05T22:30:00.000Z:
      // In UTC: September 5th, 22:30 (Yesterday relative to reference 2026-09-06T02:00:00.000Z)
      // In Asia/Novosibirsk (UTC+7): September 6th, 05:30 (Today relative to reference 2026-09-06T02:00:00.000Z which is 09:00 local)
      const borderInstant = new Date('2026-09-05T22:30:00.000Z') as UtcInstant;
      const refDate = '2026-09-06T02:00:00.000Z';

      const entries: TimelineEntry[] = [
        {
          field: 'status',
          actorId: '01HRX000000000000000000001',
          occurredAt: borderInstant,
          eventId: '01HRX000000000000000000088',
          from: FIELD_ABSENT,
          to: fieldValue('active'),
          collapsedCount: 1,
        },
      ];

      // Under UTC tenant timezone: should be "Вчера"
      const htmlUtc = renderToStaticMarkup(
        <HistoryTimeline
          entries={entries}
          groupByDay={true}
          timeZone="UTC"
          referenceDate={refDate}
        />,
      );
      expect(htmlUtc).toContain('Вчера');
      expect(htmlUtc).not.toContain('Сегодня');

      // Under Asia/Novosibirsk tenant timezone: should be "Сегодня"
      const htmlNovosibirsk = renderToStaticMarkup(
        <HistoryTimeline
          entries={entries}
          groupByDay={true}
          timeZone="Asia/Novosibirsk"
          referenceDate={refDate}
        />,
      );
      expect(htmlNovosibirsk).toContain('Сегодня');
      expect(htmlNovosibirsk).not.toContain('Вчера');
    });

    it('supports disabling day grouping for flat chronological list', () => {
      const entries: TimelineEntry[] = [
        {
          field: 'name',
          actorId: '01HRX000000000000000000001',
          occurredAt: createDate(2026, 9, 6, 10, 0),
          eventId: '01HRX000000000000000000013',
          from: FIELD_ABSENT,
          to: fieldValue('Alice'),
          collapsedCount: 1,
        },
      ];

      const html = renderToStaticMarkup(
        <HistoryTimeline entries={entries} groupByDay={false} />,
      );

      expect(html).not.toContain('krona-timeline-group-header');
      expect(html).toContain('class="krona-timeline-list"');
      expect(html).toContain('Alice');
    });
  });

  describe('5. Loading older records (pagination)', () => {
    it('renders load more button when hasMore is true', () => {
      const entries: TimelineEntry[] = [
        {
          field: 'name',
          actorId: '01HRX000000000000000000001',
          occurredAt: createDate(2026, 9, 6, 10, 0),
          eventId: '01HRX000000000000000000014',
          from: FIELD_ABSENT,
          to: fieldValue('Alice'),
          collapsedCount: 1,
        },
      ];

      const html = renderToStaticMarkup(
        <HistoryTimeline entries={entries} hasMore={true} />,
      );

      expect(html).toContain('class="krona-timeline-footer"');
      expect(html).toContain('Загрузить более старые записи');
    });

    it('renders loading state for load more button when isLoadingMore is true', () => {
      const entries: TimelineEntry[] = [
        {
          field: 'name',
          actorId: '01HRX000000000000000000001',
          occurredAt: createDate(2026, 9, 6, 10, 0),
          eventId: '01HRX000000000000000000015',
          from: FIELD_ABSENT,
          to: fieldValue('Alice'),
          collapsedCount: 1,
        },
      ];

      const html = renderToStaticMarkup(
        <HistoryTimeline entries={entries} hasMore={true} isLoadingMore={true} />,
      );

      expect(html).toContain('Загрузка старых записей...');
      expect(html).toContain('disabled=""');
    });
  });

  describe('6. Empty and Error states', () => {
    it('renders EmptyState when history entries are empty', () => {
      const html = renderToStaticMarkup(<HistoryTimeline entries={[]} />);

      expect(html).toContain('krona-timeline--empty');
      expect(html).toContain('История пуста');
      expect(html).toContain('Пока нет зафиксированных изменений для этой записи');
    });

    it('renders ErrorState when error is passed', () => {
      const html = renderToStaticMarkup(
        <HistoryTimeline error="Не удалось подключиться к серверу" />,
      );

      expect(html).toContain('krona-timeline--error');
      expect(html).toContain('Произошла ошибка');
      expect(html).toContain('Не удалось подключиться к серверу');
    });

    it('renders loading skeletons when isLoading is true', () => {
      const html = renderToStaticMarkup(<HistoryTimeline isLoading={true} />);

      expect(html).toContain('krona-timeline--loading');
      expect(html).toContain('aria-busy="true"');
      expect(html).toContain('krona-timeline-skeleton-list');
    });
  });

  describe('7. Accessibility (A11y)', () => {
    it('provides semantic list structure and continuous screen reader announcement', () => {
      const entry: TimelineEntry = {
        field: 'email',
        fieldLabel: 'Электронная почта',
        actorId: '01HRX000000000000000000001',
        actorName: 'Александр Смирнов',
        occurredAt: createDate(2026, 9, 6, 12, 15),
        eventId: '01HRX000000000000000000016',
        from: fieldValue('old@krona.local'),
        to: fieldValue('new@krona.local'),
        collapsedCount: 1,
      };

      const html = renderToStaticMarkup(
        <HistoryTimeline entries={[entry]} groupByDay={false} />,
      );

      // List container semantics
      expect(html).toContain('role="region"');
      expect(html).toContain('aria-label="Лента истории изменений"');
      expect(html).toContain('<ol class="krona-timeline-list" role="list">');
      expect(html).toContain('role="listitem"');

      // Continuous screen reader announcement
      expect(html).toContain('<span class="krona-sr-only">Электронная почта, Значение изменено');
      expect(html).toContain('Александр Смирнов</span>');

      // Visual diff is hidden from screen readers to prevent stuttering
      expect(html).toContain('class="krona-timeline-body" aria-hidden="true"');
    });
  });

  describe('8. Internationalization (i18n: ru and en parity)', () => {
    it('renders English translations when language is set to "en"', async () => {
      await changeLanguage('en');

      const entry: TimelineEntry = {
        field: 'email',
        actorId: '01HRX000000000000000000001',
        actorName: 'Alex Smith',
        occurredAt: createDate(2026, 9, 6, 12, 0),
        eventId: '01HRX000000000000000000017',
        from: FIELD_ABSENT,
        to: fieldValue('test@krona.local'),
        collapsedCount: 1,
      };

      const html = renderToStaticMarkup(
        <HistoryTimeline entries={[entry]} groupByDay={false} hasMore={true} />,
      );

      expect(html).toContain('aria-label="Change history timeline"');
      expect(html).toContain('Field added');
      expect(html).toContain('Load older records');
    });

    it('renders English empty state correctly', async () => {
      await changeLanguage('en');

      const html = renderToStaticMarkup(<HistoryTimeline entries={[]} />);

      expect(html).toContain('History is empty');
      expect(html).toContain('No recorded changes for this record yet');
    });

    it('seamlessly renders entries built from @krona/core buildFieldHistory', () => {
      const tenantId = '01HRX000000000000000000099';
      const events: DomainEvent[] = [
        {
          id: '01HRX000000000000000000021',
          type: 'entity.field_changed',
          tenantId,
          actorId: '01HRX000000000000000000001',
          occurredAt: createDate(2026, 9, 6, 10, 0),
          requestId: 'req_1',
          schemaVersion: 1,
          payload: {
            changes: [
              { field: 'companyName', from: FIELD_ABSENT, to: fieldValue('Acme Corp') },
            ],
          },
        },
        {
          id: '01HRX000000000000000000022',
          type: 'entity.field_changed',
          tenantId,
          actorId: '01HRX000000000000000000001',
          occurredAt: createDate(2026, 9, 6, 11, 0),
          requestId: 'req_2',
          schemaVersion: 1,
          payload: {
            changes: [
              { field: 'companyName', from: fieldValue('Acme Corp'), to: fieldValue('Acme Global') },
            ],
          },
        },
      ];

      const historyResult = buildFieldHistory(events);
      expect(historyResult.ok).toBe(true);
      if (!historyResult.ok) return;

      const entries: TimelineEntry[] = historyResult.value.map(e => ({
        ...e,
        actorName: 'Елена Васильева',
        fieldLabel: 'Название компании',
      }));

      const html = renderToStaticMarkup(
        <HistoryTimeline entries={entries} />,
      );

      expect(html).toContain('Название компании');
      expect(html).toContain('Елена Васильева');
      expect(html).toContain('Acme Corp');
      expect(html).toContain('Acme Global');
    });
  });

  describe('9. Helper Functions Unit Tests', () => {
    it('formats presence values correctly across absent, redacted, empty, and data types', () => {
      expect(formatPresenceValue(FIELD_ABSENT)).toBe('Не задано');
      expect(formatPresenceValue({ kind: 'redacted' })).toBe('Скрыто политикой безопасности');
      expect(formatPresenceValue(fieldValue(null))).toBe('Пусто');
      expect(formatPresenceValue(fieldValue(''))).toBe('Пусто');
      expect(formatPresenceValue(fieldValue(true))).toBe('true');
      expect(formatPresenceValue(fieldValue(false))).toBe('false');
      expect(formatPresenceValue(fieldValue({ count: 42 }))).toBe('{"count":42}');
      expect(formatPresenceValue(fieldValue(100))).toBe('100');
    });

    it('builds accessible announcement in exact format {field}, {action}, {time}, {author}', () => {
      const entry: TimelineEntry = {
        field: 'email',
        actorId: '01HRX000000000000000000001',
        occurredAt: createDate(2026, 9, 6, 10, 0),
        eventId: '01HRX000000000000000000030',
        from: FIELD_ABSENT,
        to: fieldValue('test@krona.local'),
        collapsedCount: 1,
      };

      const announcement = buildAccessibleAnnouncement(
        entry,
        'created',
        'Электронная почта',
        'Иван Иванов',
        '10:00',
      );

      expect(announcement).toBe('Электронная почта, Поле добавлено, 10:00, Иван Иванов');
    });

    it('groups timeline entries by day into structured groups', () => {
      const entries: TimelineEntry[] = [
        {
          field: 'f1',
          actorId: '01HRX000000000000000000001',
          occurredAt: createDate(2026, 9, 6, 10, 0),
          eventId: '01HRX000000000000000000031',
          from: FIELD_ABSENT,
          to: fieldValue('A'),
          collapsedCount: 1,
        },
        {
          field: 'f2',
          actorId: '01HRX000000000000000000001',
          occurredAt: createDate(2026, 9, 5, 15, 0),
          eventId: '01HRX000000000000000000032',
          from: FIELD_ABSENT,
          to: fieldValue('B'),
          collapsedCount: 1,
        },
      ];

      const groups = groupTimelineEntriesByDay(entries);
      expect(groups).toHaveLength(2);
      expect(groups[0]!.entries).toHaveLength(1);
      expect(groups[1]!.entries).toHaveLength(1);
    });
  });

  describe('10. Architecture Invariants', () => {
    it('verifies that no raw Cyrillic strings exist in packages/ui/src/**/*.tsx', () => {
      const srcDir = resolve(__dirname, '../src');

      function scanFiles(dir: string): string[] {
        let results: string[] = [];
        const entries = readdirSync(dir);
        for (const e of entries) {
          const full = join(dir, e);
          const st = statSync(full);
          if (st.isDirectory()) {
            results = results.concat(scanFiles(full));
          } else if (full.endsWith('.tsx')) {
            results.push(full);
          }
        }
        return results;
      }

      const files = scanFiles(srcDir);
      const cyrillicRegex = /[а-яё]/i;

      for (const file of files) {
        const content = readFileSync(file, 'utf-8');
        const lines = content.split('\n');
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i]!;
          // Comments are allowed, but no raw JSX text
          const stripped = line.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '');
          if (cyrillicRegex.test(stripped)) {
            throw new Error(`Raw Cyrillic found in ${file}:${i + 1}: ${line}`);
          }
        }
      }
    });

    it('verifies that packages/ui/src/styles.css contains zero raw HEX/RGB/HSL values', () => {
      const cssPath = resolve(__dirname, '../src/styles.css');
      const content = readFileSync(cssPath, 'utf-8');
      const lines = content.split('\n');

      const rawColorRegex = /#[0-9a-fA-F]{3,8}|rgb\(|hsl\(/;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        // Skip comment lines
        if (line.trim().startsWith('/*') || line.trim().startsWith('*')) continue;
        if (rawColorRegex.test(line)) {
          throw new Error(`Raw color value found in styles.css:${i + 1}: ${line}`);
        }
      }
    });
  });
});
