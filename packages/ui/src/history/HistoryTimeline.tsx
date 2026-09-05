import { useMemo, type ReactNode } from 'react';
import { t } from '@krona/config/i18n';
import { Button } from '../components/Button.js';
import { EmptyState } from '../components/EmptyState.js';
import { ErrorState } from '../components/ErrorState.js';
import { Skeleton } from '../components/Skeleton.js';
import { formatValueDate } from '../value/formatters.js';
import { HistoryTimelineItem } from './HistoryTimelineItem.js';
import type {
  HistoryTimelineProps,
  TimelineEntry,
  TimelineGroup,
} from './types.js';

export function groupTimelineEntriesByDay(
  entries: readonly TimelineEntry[],
): TimelineGroup[] {
  const groupsMap = new Map<string, TimelineEntry[]>();
  const dateMap = new Map<string, Date>();

  for (const entry of entries) {
    const d = entry.occurredAt instanceof Date ? entry.occurredAt : new Date(entry.occurredAt);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const list = groupsMap.get(key);
    if (list) {
      list.push(entry);
    } else {
      groupsMap.set(key, [entry]);
      dateMap.set(key, d);
    }
  }

  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const yesterdayKey = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;

  const result: TimelineGroup[] = [];
  for (const [key, groupEntries] of groupsMap) {
    const d = dateMap.get(key)!;
    let title: string;
    if (key === todayKey) {
      title = t('history.groups.today');
    } else if (key === yesterdayKey) {
      title = t('history.groups.yesterday');
    } else {
      title = formatValueDate(d, undefined, { dateStyle: 'long' });
    }

    result.push({
      dateKey: key,
      date: d,
      title,
      headingId: `krona-timeline-group-${key}`,
      entries: groupEntries,
    });
  }

  return result;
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
  className = '',
  emptyTitle,
  emptyDescription,
}: HistoryTimelineProps): ReactNode {
  const groups = useMemo(() => {
    if (!groupByDay || entries.length === 0) return [];
    return groupTimelineEntriesByDay(entries);
  }, [groupByDay, entries]);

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
