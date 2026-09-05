import type { FieldHistoryEntry } from '@krona/core';

export type TimelineChangeKind = 'created' | 'changed' | 'cleared' | 'redacted';

export type TimelineEntry = FieldHistoryEntry & {
  readonly actorName?: string;
  readonly fieldLabel?: string;
  readonly rawEntries?: readonly FieldHistoryEntry[];
};

export interface TimelineGroup {
  readonly dateKey: string;
  readonly date: Date;
  readonly title: string;
  readonly headingId: string;
  readonly entries: readonly TimelineEntry[];
}

export interface HistoryTimelineProps {
  /** Explicit entries from buildFieldHistory() or API */
  readonly entries?: readonly TimelineEntry[];
  /** Whether initial history is loading */
  readonly isLoading?: boolean;
  /** Error message or null */
  readonly error?: string | null;
  /** Retry callback if loading history failed */
  readonly onRetry?: () => void;
  /** Whether more history can be loaded */
  readonly hasMore?: boolean;
  /** Whether older records are currently being loaded */
  readonly isLoadingMore?: boolean;
  /** Callback to load older records */
  readonly onLoadMore?: () => void;
  /** Group entries by day (default: true) */
  readonly groupByDay?: boolean;
  /** Custom mapper for field keys to human-readable labels */
  readonly fieldLabels?: Record<string, string>;
  /** Custom mapper for actor IDs to human names */
  readonly actorNames?: Record<string, string>;
  /** Timezone for day boundaries and date formatting (e.g. 'UTC', 'Asia/Novosibirsk') */
  readonly timeZone?: string;
  /** Optional reference date for testing "today"/"yesterday" (defaults to current time) */
  readonly referenceDate?: Date | string | number;
  /** Optional custom class name */
  readonly className?: string;
  /** Empty state title override */
  readonly emptyTitle?: string;
  /** Empty state description override */
  readonly emptyDescription?: string;
}

export interface HistoryTimelineItemProps {
  readonly entry: TimelineEntry;
  readonly fieldLabels?: Record<string, string>;
  readonly actorNames?: Record<string, string>;
  readonly timeZone?: string;
  readonly isExpanded?: boolean;
  readonly onToggleExpand?: () => void;
  readonly className?: string;
}
