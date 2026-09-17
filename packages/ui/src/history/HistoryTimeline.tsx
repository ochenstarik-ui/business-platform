import { useMemo, type ReactNode } from 'react';
import { t } from '@krona/config/i18n';
import { Button } from '../components/Button.js';
import { EmptyState } from '../components/EmptyState.js';
import { ErrorState } from '../components/ErrorState.js';
import { Skeleton } from '../components/Skeleton.js';
import { DEFAULT_EMPTY_PLACEHOLDER, formatValueDate, isValidDateValue } from '../value/formatters.js';
import { HistoryTimelineItem } from './HistoryTimelineItem.js';
import type {
  HistoryTimelineProps,
  TimelineEntry,
  TimelineGroup,
} from './types.js';

export const INVALID_TIMELINE_DAY_KEY = 'invalid-timeline-day';
export const INVALID_DAY_KEY = INVALID_TIMELINE_DAY_KEY;

export function getTimelineDayKey(date: Date | string | number, timeZone?: string): string {
  if (!isValidDateValue(date)) {
    return INVALID_TIMELINE_DAY_KEY;
  }
  try {
    const dateObj = date instanceof Date ? date : new Date(date);
    const dtf = new Intl.DateTimeFormat('en-US', {
      ...(timeZone ? { timeZone } : {}),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = dtf.formatToParts(dateObj);
    let year = '';
    let month = '';
    let day = '';
    for (const part of parts) {
      if (part.type === 'year') year = part.value;
      else if (part.type === 'month') month = part.value;
      else if (part.type === 'day') day = part.value;
    }
    if (!year || !month || !day) {
      return INVALID_TIMELINE_DAY_KEY;
    }
    return `${year}-${month}-${day}`;
  } catch {
    return INVALID_TIMELINE_DAY_KEY;
  }
}

export function getPreviousDayKey(dayKey: string): string {
  const parts = dayKey.split('-');
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  if (Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d)) {
    return dayKey;
  }
  const prevDate = new Date(Date.UTC(y, m - 1, d - 1, 12, 0, 0));
  const prevY = prevDate.getUTCFullYear();
  const prevM = String(prevDate.getUTCMonth() + 1).padStart(2, '0');
  const prevD = String(prevDate.getUTCDate()).padStart(2, '0');
  return `${prevY}-${prevM}-${prevD}`;
}

export function groupTimelineEntriesByDay(
  entries: readonly TimelineEntry[],
  timeZone?: string,
  referenceDate?: Date | string | number,
): TimelineGroup[] {
  const groupsMap = new Map<string, TimelineEntry[]>();
  const dateMap = new Map<string, Date>();

  for (const entry of entries) {
    const raw = entry.occurredAt;
    const isValid = isValidDateValue(raw);
    const key = isValid ? getTimelineDayKey(raw, timeZone) : INVALID_TIMELINE_DAY_KEY;
    const d = isValid
      ? (raw instanceof Date ? raw : new Date(raw))
      : (raw instanceof Date ? raw : new Date(NaN));
    const list = groupsMap.get(key);
    if (list) {
      list.push(entry);
    } else {
      groupsMap.set(key, [entry]);
      dateMap.set(key, d);
    }
  }

  const now = referenceDate !== undefined
    ? (referenceDate instanceof Date ? referenceDate : new Date(referenceDate))
    : new Date();
  const todayKey = isValidDateValue(now) ? getTimelineDayKey(now, timeZone) : '';
  const yesterdayKey = todayKey && todayKey !== INVALID_TIMELINE_DAY_KEY ? getPreviousDayKey(todayKey) : '';

  let invalidGroup: TimelineGroup | null = null;
  const validGroups: TimelineGroup[] = [];

  for (const [key, groupEntries] of groupsMap) {
    const d = dateMap.get(key)!;
    if (key === INVALID_TIMELINE_DAY_KEY) {
      invalidGroup = {
        dateKey: key,
        date: d,
        title: DEFAULT_EMPTY_PLACEHOLDER,
        headingId: `krona-timeline-group-${key}`,
        entries: groupEntries,
      };
      continue;
    }

    let title: string;
    if (key === todayKey) {
      title = t('history.groups.today');
    } else if (key === yesterdayKey) {
      title = t('history.groups.yesterday');
    } else {
      title = formatValueDate(d, timeZone);
    }

    validGroups.push({
      dateKey: key,
      date: d,
      title,
      headingId: `krona-timeline-group-${key}`,
      entries: groupEntries,
    });
  }

  if (invalidGroup) {
    validGroups.push(invalidGroup);
  }

  return validGroups;
}

export function HistoryTimeline({
  entries = [],
  isLoading = false,
  error = null,
  onRetry,
  hasMore = false,
  isLoadingMore = false,
  onLoadMore,
  groupByDay = true,
  fieldLabels,
  actorNames,
  timeZone,
  referenceDate,
  className = '',
  emptyTitle,
  emptyDescription,
}: HistoryTimelineProps): ReactNode {
  const groups = useMemo(() => {
    if (!groupByDay || entries.length === 0) return [];
    return groupTimelineEntriesByDay(entries, timeZone, referenceDate);
  }, [groupByDay, entries, timeZone, referenceDate]);

  if (isLoading) {
    return (
      <div
        className={`krona-timeline krona-timeline--loading ${className}`.trim()}
        role="region"
        aria-label={t('history.timelineLabel')}
        aria-busy="true"
      >
        <div className="krona-timeline-skeleton-list">
          {[1, 2, 3].map(item => (
            <div key={item} className="krona-timeline-skeleton-item">
              <Skeleton variant="circular" width="28px" height="28px" />
              <div className="krona-timeline-skeleton-content">
                <Skeleton variant="text" width="40%" height="16px" />
                <Skeleton variant="rectangular" width="80%" height="32px" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div
        className={`krona-timeline krona-timeline--error ${className}`.trim()}
        role="region"
        aria-label={t('history.timelineLabel')}
      >
        <ErrorState
          title={t('ui.error.title')}
          message={error}
          {...(onRetry ? { onRetry } : {})}
        />
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <div
        className={`krona-timeline krona-timeline--empty ${className}`.trim()}
        role="region"
        aria-label={t('history.timelineLabel')}
      >
        <EmptyState
          title={emptyTitle || t('history.empty.title')}
          description={emptyDescription || t('history.empty.description')}
        />
      </div>
    );
  }

  return (
    <div
      className={`krona-timeline ${className}`.trim()}
      role="region"
      aria-label={t('history.timelineLabel')}
    >
      <div className="krona-timeline-container">
        {groupByDay ? (
          groups.map(group => (
            <section
              key={group.dateKey}
              className="krona-timeline-group"
              aria-labelledby={group.headingId}
            >
              <header className="krona-timeline-group-header">
                <h4 id={group.headingId} className="krona-timeline-group-title">
                  {group.title}
                </h4>
              </header>
              <ol className="krona-timeline-list" role="list">
                {group.entries.map((entry, idx) => (
                  <HistoryTimelineItem
                    key={`${entry.eventId}_${entry.field}_${idx}`}
                    entry={entry}
                    {...(fieldLabels ? { fieldLabels } : {})}
                    {...(actorNames ? { actorNames } : {})}
                    {...(timeZone ? { timeZone } : {})}
                  />
                ))}
              </ol>
            </section>
          ))
        ) : (
          <ol className="krona-timeline-list" role="list">
            {entries.map((entry, idx) => (
              <HistoryTimelineItem
                key={`${entry.eventId}_${entry.field}_${idx}`}
                entry={entry}
                {...(fieldLabels ? { fieldLabels } : {})}
                {...(actorNames ? { actorNames } : {})}
                {...(timeZone ? { timeZone } : {})}
              />
            ))}
          </ol>
        )}

        {hasMore && (
          <div className="krona-timeline-footer">
            <Button
              variant="secondary"
              className="krona-timeline-load-more"
              onClick={onLoadMore}
              loading={isLoadingMore}
              disabled={isLoadingMore}
            >
              {isLoadingMore
                ? t('history.pagination.loading')
                : t('history.pagination.loadMore')}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
