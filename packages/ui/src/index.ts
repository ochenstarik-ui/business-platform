/**
 * @krona/ui
 * Design system primitives, theme tokens, and accessible UI components without business logic.
 */

export const KRONA_UI_VERSION = '0.1.0';

// i18n
export {
  I18nProvider,
  I18nContext,
  useI18n,
  defaultTranslate,
  DEFAULT_TRANSLATIONS,
} from './i18n.js';
export type { I18nProviderProps, I18nContextValue } from './i18n.js';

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
export type {
  SkeletonProps,
  SkeletonVariant,
  SkeletonAnimation,
} from './components/Skeleton.js';

export { EmptyState } from './components/EmptyState.js';
export type { EmptyStateProps } from './components/EmptyState.js';

export { ErrorState } from './components/ErrorState.js';
export type { ErrorStateProps } from './components/ErrorState.js';

export { LoadingState } from './components/LoadingState.js';
export type {
  LoadingStateProps,
  LoadingStateSize,
} from './components/LoadingState.js';
