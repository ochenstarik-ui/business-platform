import { useState, type ReactNode } from 'react';
import { t } from '@krona/config/i18n';
import type { FieldHistoryEntry, HistoryPresence } from '@krona/core';
import { formatValueDateTime } from '../value/formatters.js';
import type {
  HistoryTimelineItemProps,
  TimelineChangeKind,
  TimelineEntry,
} from './types.js';

export function detectChangeKind(entry: TimelineEntry): TimelineChangeKind {
  if (entry.from.kind === 'redacted' || entry.to.kind === 'redacted') {
    return 'redacted';
  }
  if (entry.from.kind === 'absent' && entry.to.kind === 'value') {
    return 'created';
  }
  if (
    entry.from.kind === 'value' &&
    (entry.to.kind === 'absent' ||
      entry.to.value === null ||
      entry.to.value === undefined ||
      entry.to.value === '')
  ) {
    return 'cleared';
  }
  return 'changed';
}

export function formatPresenceValue(presence: HistoryPresence): string {
  if (presence.kind === 'absent') {
    return t('history.presence.absent');
  }
  if (presence.kind === 'redacted') {
    return t('history.presence.redacted');
  }
  const val = presence.value;
  if (val === null || val === undefined || val === '') {
    return t('history.presence.empty');
  }
  if (typeof val === 'boolean') {
    return val ? 'true' : 'false';
  }
  if (typeof val === 'object') {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  return String(val);
}

export function buildAccessibleAnnouncement(
  entry: TimelineEntry,
  kind: TimelineChangeKind,
  fieldLabel: string,
  authorName: string,
  timeString: string,
): string {
  let actionText = '';
  if (kind === 'created') {
    actionText = t('history.actions.created');
  } else if (kind === 'cleared') {
    actionText = t('history.actions.cleared');
  } else if (kind === 'redacted') {
    actionText = t('history.actions.redacted');
  } else {
    actionText = t('history.actions.changed');
  }

  return `${fieldLabel}, ${actionText}, ${timeString}, ${authorName}`;
}

export function HistoryTimelineItem({
  entry,
  fieldLabels,
  actorNames,
  timeZone,
  isExpanded: controlledExpanded,
  onToggleExpand,
  className = '',
}: HistoryTimelineItemProps): ReactNode {
  const [internalExpanded, setInternalExpanded] = useState(false);
  const isExpanded = controlledExpanded !== undefined ? controlledExpanded : internalExpanded;

  const handleToggle = (): void => {
    if (onToggleExpand) {
      onToggleExpand();
    } else {
      setInternalExpanded(prev => !prev);
    }
  };

  const kind = detectChangeKind(entry);
  const fieldLabel = entry.fieldLabel || fieldLabels?.[entry.field] || entry.field;
  const authorName = entry.actorName || actorNames?.[entry.actorId] || entry.actorId;
  const timeString = formatValueDateTime(entry.occurredAt, timeZone);

  const accessibleAnnouncement = buildAccessibleAnnouncement(
    entry,
    kind,
    fieldLabel,
    authorName,
    timeString,
  );

  const seriesDetailsId = `krona-timeline-series-${entry.eventId}-${entry.field}`;

  const renderVisualDiff = (): ReactNode => {
    if (kind === 'redacted') {
      return (
        <div className="krona-timeline-redacted" role="note">
          <span className="krona-timeline-redacted__badge">
            <svg
              className="krona-timeline-redacted__icon"
              viewBox="0 0 16 16"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="7" width="10" height="7" rx="1.5" />
              <path d="M5 7V5a3 3 0 0 1 6 0v2" />
            </svg>
            {t('history.redacted.label')}
          </span>
          <span className="krona-timeline-redacted__reason">
            {t('history.redacted.reason')}
          </span>
        </div>
      );
    }

    if (kind === 'created') {
      return (
        <div className="krona-timeline-diff krona-timeline-diff--created">
          <span className="krona-timeline-badge krona-timeline-badge--created">
            {t('history.actions.created')}
          </span>
          <ins className="krona-timeline-value krona-timeline-value--new">
            {formatPresenceValue(entry.to)}
          </ins>
        </div>
      );
    }

    if (kind === 'cleared') {
      return (
        <div className="krona-timeline-diff krona-timeline-diff--cleared">
          <span className="krona-timeline-badge krona-timeline-badge--cleared">
            {t('history.actions.cleared')}
          </span>
          <del className="krona-timeline-value krona-timeline-value--old">
            {formatPresenceValue(entry.from)}
          </del>
          <span className="krona-timeline-arrow" aria-hidden="true">
            &rarr;
          </span>
          <span className="krona-timeline-value krona-timeline-value--cleared">
            {t('history.presence.cleared')}
          </span>
        </div>
      );
    }

    // changed
    return (
      <div className="krona-timeline-diff krona-timeline-diff--changed">
        <span className="krona-timeline-badge krona-timeline-badge--changed">
          {t('history.actions.changed')}
        </span>
        <del className="krona-timeline-value krona-timeline-value--old">
          {formatPresenceValue(entry.from)}
        </del>
        <span className="krona-timeline-arrow" aria-hidden="true">
          &rarr;
        </span>
        <ins className="krona-timeline-value krona-timeline-value--new">
          {formatPresenceValue(entry.to)}
        </ins>
      </div>
    );
  };

  const hasSeries = entry.collapsedCount > 1;

  return (
    <li
      className={`krona-timeline-item krona-timeline-item--${kind} ${hasSeries ? 'krona-timeline-item--series' : ''} ${className}`.trim()}
      role="listitem"
    >
      <span className="krona-sr-only">{accessibleAnnouncement}</span>

      <div className="krona-timeline-marker" aria-hidden="true">
        <span className={`krona-timeline-dot krona-timeline-dot--${kind}`} />
        <span className="krona-timeline-line" />
      </div>

      <div className="krona-timeline-item-content">
        <div className="krona-timeline-item-header">
          <span className="krona-timeline-field">{fieldLabel}</span>
          <span className="krona-timeline-time">{timeString}</span>
          <span className="krona-timeline-author">{authorName}</span>
        </div>

        <div className="krona-timeline-body" aria-hidden="true">
          {renderVisualDiff()}
        </div>

        {hasSeries && (
          <div className="krona-timeline-series-block">
            <button
              type="button"
              className="krona-timeline-series-toggle"
              aria-expanded={isExpanded}
              aria-controls={seriesDetailsId}
              onClick={handleToggle}
            >
              <span className="krona-timeline-series-arrow" aria-hidden="true">
                {isExpanded ? '\u25BC' : '\u25B6'}
              </span>
              <span className="krona-timeline-series-summary">
                {t('history.series.summary', { count: String(entry.collapsedCount) })}
              </span>
              <span className="krona-timeline-series-action">
                {isExpanded ? t('history.series.collapse') : t('history.series.expand')}
              </span>
            </button>

            {isExpanded && (
              <div
                id={seriesDetailsId}
                className="krona-timeline-series-details"
                role="region"
                aria-label={t('history.series.subTimelineLabel')}
              >
                {entry.rawEntries && entry.rawEntries.length > 0 ? (
                  <ol className="krona-timeline-series-list" role="list">
                    {entry.rawEntries.map((sub: FieldHistoryEntry, idx: number) => {
                      const subKind = detectChangeKind(sub);
                      const subTime = formatValueDateTime(sub.occurredAt, timeZone);
                      return (
                        <li
                          key={`${sub.eventId}_${idx}`}
                          className="krona-timeline-series-subitem"
                          role="listitem"
                        >
                          <span className="krona-timeline-series-subitem__time">{subTime}</span>
                          <span className="krona-timeline-series-subitem__content">
                            {subKind === 'redacted' ? (
                              <span className="krona-timeline-redacted__label">
                                {t('history.redacted.label')}
                              </span>
                            ) : subKind === 'created' ? (
                              <ins className="krona-timeline-value krona-timeline-value--new">
                                {formatPresenceValue(sub.to)}
                              </ins>
                            ) : subKind === 'cleared' ? (
                              <>
                                <del className="krona-timeline-value krona-timeline-value--old">
                                  {formatPresenceValue(sub.from)}
                                </del>
                                <span className="krona-timeline-arrow" aria-hidden="true">
                                  &rarr;
                                </span>
                                <span className="krona-timeline-value krona-timeline-value--cleared">
                                  {t('history.presence.cleared')}
                                </span>
                              </>
                            ) : (
                              <>
                                <del className="krona-timeline-value krona-timeline-value--old">
                                  {formatPresenceValue(sub.from)}
                                </del>
                                <span className="krona-timeline-arrow" aria-hidden="true">
                                  &rarr;
                                </span>
                                <ins className="krona-timeline-value krona-timeline-value--new">
                                  {formatPresenceValue(sub.to)}
                                </ins>
                              </>
                            )}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <div className="krona-timeline-series-fallback">
                    <p className="krona-timeline-series-text">
                      {t('history.series.detailText', { count: String(entry.collapsedCount) })}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
