/**
 * @krona/ui
 * Design system primitives, theme tokens, and accessible UI components without business logic.
 */

export const KRONA_UI_VERSION = '0.1.0';

// Components
export { Button } from './components/Button.js';
export type { ButtonProps, ButtonVariant, ButtonSize } from './components/Button.js';

export { IconButton } from './components/IconButton.js';
export type { IconButtonProps } from './components/IconButton.js';

export { Input } from './components/Input.js';
export type { InputProps } from './components/Input.js';

export { Textarea } from './components/Textarea.js';
export type { TextareaProps } from './components/Textarea.js';

export { Select } from './components/Select.js';
export type { SelectProps, SelectOption } from './components/Select.js';

export { Checkbox } from './components/Checkbox.js';
export type { CheckboxProps } from './components/Checkbox.js';

export { Radio, RadioGroup } from './components/Radio.js';
export type { RadioProps, RadioGroupProps } from './components/Radio.js';

export { Switch } from './components/Switch.js';
export type { SwitchProps } from './components/Switch.js';

export { Modal } from './components/Modal.js';
export type { ModalProps } from './components/Modal.js';

export { Drawer } from './components/Drawer.js';
export type { DrawerProps, DrawerSide } from './components/Drawer.js';

export { Popover } from './components/Popover.js';
export type { PopoverProps, PopoverPlacement } from './components/Popover.js';

export { Tooltip } from './components/Tooltip.js';
export type { TooltipProps, TooltipPlacement } from './components/Tooltip.js';

export { Dropdown } from './components/Dropdown.js';
export type { DropdownProps, DropdownMenuItem } from './components/Dropdown.js';

export { Tabs } from './components/Tabs.js';
export type { TabsProps, TabItem } from './components/Tabs.js';

export { Card } from './components/Card.js';
export type { CardProps } from './components/Card.js';

export { Badge } from './components/Badge.js';
export type { BadgeProps, BadgeVariant } from './components/Badge.js';

export { Avatar } from './components/Avatar.js';
export type { AvatarProps, AvatarSize } from './components/Avatar.js';

export { Pagination } from './components/Pagination.js';
export type { PaginationProps } from './components/Pagination.js';

export { Alert } from './components/Alert.js';
export type { AlertProps, AlertSeverity } from './components/Alert.js';

export { Toast, ToastContainer } from './components/Toast.js';
export type {
  ToastProps,
  ToastItem,
  ToastContainerProps,
  ToastPosition,
} from './components/Toast.js';

export { Skeleton } from './components/Skeleton.js';
export type { SkeletonProps, SkeletonVariant, SkeletonAnimation } from './components/Skeleton.js';

export { EmptyState } from './components/EmptyState.js';
export type { EmptyStateProps } from './components/EmptyState.js';

export { ErrorState } from './components/ErrorState.js';
export type { ErrorStateProps } from './components/ErrorState.js';

export { LoadingState } from './components/LoadingState.js';
export type { LoadingStateProps, LoadingStateSize } from './components/LoadingState.js';

// Forms & Validation (KRONA-DEV-16)
export { Form } from './components/Form.js';
export type { FormProps } from './components/Form.js';

export { FormField } from './components/FormField.js';
export type { FormFieldProps } from './components/FormField.js';

export { FormError } from './components/FormError.js';
export type { FormErrorProps } from './components/FormError.js';

export { useForm, createForm } from './form/useForm.js';
export { FormContext, useFormContext } from './form/FormContext.js';
export { validators } from './form/validators.js';
export { formatError } from './form/formatError.js';
export type {
  ValidationError,
  ValidatorFn,
  FormState,
  UseFormOptions,
  FieldRenderProps,
  FormInstance,
} from './form/types.js';

// Data Table & Cursor Pagination (KRONA-DEV-21)
export { DataTable } from './components/DataTable.js';
export { createColumnHelper } from './table/columnHelper.js';
export type {
  ColumnDef,
  BaseColumnDef,
  ColumnAlign,
  HeaderContext,
  CellContext,
  DataTableProps,
  RowId,
  Cursor,
  Page,
  SortDirection,
  SortSpec,
} from './table/types.js';

// FilterBar & Search Panel (KRONA-DEV-26)
export { FilterBar } from './components/FilterBar.js';
export {
  serializeFilterValues,
  deserializeFilterValues,
  toFilterSpecs,
  countActiveFilters,
  isFilterValueEmpty,
  isMoneyRangeFilter,
  isValidMoneyBoundary,
  compareMoneyBoundaries,
  compareRangeBoundaries,
} from './filter/serialization.js';
export type {
  FilterDef,
  BaseFilterDef,
  TextFilterDef,
  SelectFilterDef,
  DateRangeFilterDef,
  NumberRangeFilterDef,
  MoneyRangeFilterDef,
  FilterSelectOption,
  DateRangeValue,
  NumberRangeValue,
  MoneyRangeValue,
  FilterValue,
  FilterValues,
  FilterBarProps,
  FilterOperator,
} from './filter/types.js';

// Value Display & Entity Cards (KRONA-DEV-27)
export { EmptyValue } from './components/EmptyValue.js';
export { MoneyValue } from './components/MoneyValue.js';
export { DateValue } from './components/DateValue.js';
export { DateTimeValue } from './components/DateTimeValue.js';
export { RelativeTime } from './components/RelativeTime.js';
export { toIsoDate, toIsoInstant } from './value/iso-string.js';
export { StatusBadge } from './components/StatusBadge.js';
export { DescriptionList } from './components/DescriptionList.js';
export {
  DEFAULT_EMPTY_PLACEHOLDER,
  minorToDecimalString,
  formatMoneyTransport,
  formatValueDate,
  formatValueDateTime,
  formatRelativeTime,
  getStatusVariant,
} from './value/formatters.js';
export type {
  MoneyErrorHandler,
  FormatMoneyTransportOptions,
} from './value/formatters.js';
export type {
  EmptyValueProps,
  MoneyValueProps,
  DateValueProps,
  DateTimeValueProps,
  RelativeTimeProps,
  StatusBadgeProps,
  DescriptionListItem,
  DescriptionListProps,
} from './value/types.js';

// Notifications, Confirmations & Error Handling (KRONA-DEV-32)
export { NotificationProvider, useNotifications } from './feedback/NotificationContext.js';
export { NotificationQueue, createNotificationQueue } from './feedback/notificationQueue.js';
export type { NotificationQueueOptions, QueueListener } from './feedback/notificationQueue.js';
export { ConfirmDialog } from './components/ConfirmDialog.js';
export { ErrorBoundary } from './components/ErrorBoundary.js';
export { ErrorFeedback } from './components/ErrorFeedback.js';
export { formatErrorMessage, extractErrorCode } from './feedback/formatError.js';
export type {
  NotificationSeverity,
  NotificationAction,
  NotificationItem,
  NotifyOptions,
  NotificationContextValue,
  NotificationProviderProps,
  ConfirmDialogProps,
  ErrorBoundaryProps,
  ErrorFeedbackProps,
} from './feedback/types.js';

// Bulk Actions & Selection (KRONA-DEV-36)
export { BulkActionBar } from './components/BulkActionBar.js';
export { BulkResultModal } from './bulk/BulkResultModal.js';
export type { BulkResultModalProps } from './bulk/BulkResultModal.js';
export { BulkProgressBar } from './bulk/BulkProgressBar.js';
export type { BulkProgressBarProps } from './bulk/BulkProgressBar.js';
export { useBulkSelection } from './bulk/useBulkSelection.js';
export type { UseBulkSelectionOptions } from './bulk/useBulkSelection.js';
export type {
  BulkSelectionScope,
  BulkSelection,
  BulkItemError,
  BulkActionResult,
  BulkProgressReport,
  BulkActionContext,
  BulkActionDef,
  BulkActionBarProps,
} from './bulk/types.js';

// Command Palette & Global Search (KRONA-DEV-43)
export { CommandPalette } from './command/CommandPalette.js';
export { useCommandPalette } from './command/useCommandPalette.js';
export {
  createStaticCommandSource,
  createNavigationSource,
  createRecentItemsSource,
} from './command/sources.js';
export type {
  CommandItem,
  CommandSource,
  CommandPaletteProps,
  UseCommandPaletteOptions,
  UseCommandPaletteReturn,
} from './command/types.js';
export type { NavigationItemDef, RecentItemDef } from './command/sources.js';

// Dashboard Widgets (KRONA-DEV-45)
export { MetricTile } from './dashboard/MetricTile.js';
export { RevenueOrdersChart } from './dashboard/RevenueOrdersChart.js';
export { DonutChart } from './dashboard/DonutChart.js';
export { RecentActivityList } from './dashboard/RecentActivityList.js';
export { QuickActionTile } from './dashboard/QuickActionTile.js';
export { QuickActionsGrid } from './dashboard/QuickActionsGrid.js';
export type {
  MetricChangeType,
  MetricChange,
  MetricComparison,
  MetricTileProps,
  RevenueOrdersDataPoint,
  RevenueOrdersChartProps,
  DonutChartSegment,
  DonutChartProps,
  RecentActivityItem,
  RecentActivityListProps,
  QuickActionItem,
  QuickActionTileProps,
  QuickActionsGridProps,
} from './dashboard/types.js';

// History Timeline (KRONA-DEV-50 / W-50)
export { HistoryTimeline } from './history/HistoryTimeline.js';
export { HistoryTimelineItem } from './history/HistoryTimelineItem.js';
export {
  groupTimelineEntriesByDay,
  INVALID_TIMELINE_DAY_KEY,
  INVALID_DAY_KEY,
} from './history/HistoryTimeline.js';
export {
  detectChangeKind,
  formatPresenceValue,
  buildAccessibleAnnouncement,
} from './history/HistoryTimelineItem.js';
export type {
  TimelineChangeKind,
  TimelineEntry,
  TimelineGroup,
  HistoryTimelineProps,
  HistoryTimelineItemProps,
} from './history/types.js';

// Responsive Shell & Navigation (KRONA-DEV-55 / W-55)
export { ResponsiveSidebar } from './components/ResponsiveSidebar.js';
export type { ResponsiveSidebarProps, ResponsiveNavItem } from './components/ResponsiveSidebar.js';
export { useIsMobile } from './hooks/useIsMobile.js';
