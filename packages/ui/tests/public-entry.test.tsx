import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import * as ui from '../src/index.js';

const EXPECTED_RUNTIME_EXPORTS = [
  'Alert',
  'Avatar',
  'Badge',
  'BulkActionBar',
  'BulkProgressBar',
  'BulkResultModal',
  'Button',
  'Card',
  'Checkbox',
  'CommandPalette',
  'ConfirmDialog',
  'DEFAULT_EMPTY_PLACEHOLDER',
  'DataTable',
  'DateTimeValue',
  'DateValue',
  'DescriptionList',
  'DonutChart',
  'Drawer',
  'Dropdown',
  'EmptyState',
  'EmptyValue',
  'ErrorBoundary',
  'ErrorFeedback',
  'ErrorState',
  'FilterBar',
  'Form',
  'FormContext',
  'FormError',
  'FormField',
  'HistoryTimeline',
  'HistoryTimelineItem',
  'INVALID_DAY_KEY',
  'INVALID_TIMELINE_DAY_KEY',
  'IconButton',
  'Input',
  'KRONA_UI_VERSION',
  'LoadingState',
  'MetricTile',
  'Modal',
  'MoneyValue',
  'NotificationProvider',
  'NotificationQueue',
  'Pagination',
  'Popover',
  'QuickActionTile',
  'QuickActionsGrid',
  'Radio',
  'RadioGroup',
  'RecentActivityList',
  'RelativeTime',
  'ResponsiveSidebar',
  'RevenueOrdersChart',
  'Select',
  'Skeleton',
  'StatusBadge',
  'Switch',
  'Tabs',
  'Textarea',
  'Toast',
  'ToastContainer',
  'Tooltip',
  'buildAccessibleAnnouncement',
  'compareMoneyBoundaries',
  'compareRangeBoundaries',
  'countActiveFilters',
  'createColumnHelper',
  'createForm',
  'createNavigationSource',
  'createNotificationQueue',
  'createRecentItemsSource',
  'createStaticCommandSource',
  'deserializeFilterValues',
  'detectChangeKind',
  'extractErrorCode',
  'formatError',
  'formatErrorMessage',
  'formatMoneyTransport',
  'formatPresenceValue',
  'formatRelativeTime',
  'formatValueDate',
  'formatValueDateTime',
  'getStatusVariant',
  'groupTimelineEntriesByDay',
  'isFilterValueEmpty',
  'isMoneyRangeFilter',
  'isValidMoneyBoundary',
  'minorToDecimalString',
  'serializeFilterValues',
  'toFilterSpecs',
  'toIsoDate',
  'toIsoInstant',
  'useBulkSelection',
  'useCommandPalette',
  'useForm',
  'useFormContext',
  'useIsMobile',
  'useNotifications',
  'validators',
] as const;

describe('FND-UI-11 canonical public entry', () => {
  it('contains no component file made solely of forwarding exports', () => {
    const componentsDirectory = resolve(__dirname, '../src/components');
    const forwardingFiles = readdirSync(componentsDirectory)
      .filter((fileName) => fileName.endsWith('.ts') || fileName.endsWith('.tsx'))
      .filter((fileName) => {
        const source = readFileSync(join(componentsDirectory, fileName), 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/^\s*\/\/.*$/gm, '')
          .trim();
        const withoutForwardingExports = source.replace(
          /export\s+(?:type\s+)?\{[\s\S]*?\}\s+from\s+['"]\.\.\/[^'"]+['"]\s*;/g,
          '',
        );

        return source.length > 0 && withoutForwardingExports.trim().length === 0;
      });

    expect(forwardingFiles).toEqual([]);
  });

  it('keeps the complete runtime export surface stable', () => {
    expect(Object.keys(ui).sort()).toEqual([...EXPECTED_RUNTIME_EXPORTS].sort());
  });

  it.each([
    [
      'CommandPalette',
      <ui.CommandPalette key="command" open={false} onClose={vi.fn()} sources={[]} />,
    ],
    ['DonutChart', <ui.DonutChart key="donut" data={[]} />],
    ['HistoryTimeline', <ui.HistoryTimeline key="history" entries={[]} />],
    ['MetricTile', <ui.MetricTile key="metric" title="Orders" value="0" />],
    [
      'QuickActionTile',
      <ui.QuickActionTile
        key="quick-action"
        action={{ id: 'new-order', label: 'New order', icon: <span />, onClick: vi.fn() }}
      />,
    ],
    ['QuickActionsGrid', <ui.QuickActionsGrid key="quick-grid" actions={[]} />],
    ['RecentActivityList', <ui.RecentActivityList key="activity" items={[]} />],
    ['RevenueOrdersChart', <ui.RevenueOrdersChart key="revenue" data={[]} />],
  ])('renders %s through the package public entry', (_name, component) => {
    expect(() => renderToStaticMarkup(component)).not.toThrow();
  });
});
