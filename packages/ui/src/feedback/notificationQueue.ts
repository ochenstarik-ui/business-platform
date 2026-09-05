import type {
  NotificationItem,
  NotificationSeverity,
  NotifyOptions,
} from './types.js';

export interface NotificationQueueOptions {
  defaultDurationMs?: number | undefined;
}

export type QueueListener = (items: NotificationItem[]) => void;

export class NotificationQueue {
  private items: NotificationItem[] = [];
  private listeners: Set<QueueListener> = new Set();
  private timers: Map<string, ReturnType<typeof setTimeout>> = new Map();
  private idCounter = 0;
  private defaultDurationMs: number;

  constructor(options?: NotificationQueueOptions) {
    this.defaultDurationMs = options?.defaultDurationMs ?? 5000;
  }

  getItems(): NotificationItem[] {
    return [...this.items];
  }

  subscribe(listener: QueueListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snapshot = this.getItems();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  notify(options: NotifyOptions | React.ReactNode): string {
    this.idCounter += 1;
    const opts: NotifyOptions =
      typeof options === 'object' && options !== null && 'message' in options
        ? (options as NotifyOptions)
        : { message: options as React.ReactNode, severity: 'info' };

    const id = opts.id || `notif-${Date.now()}-${this.idCounter}`;
    const severity: NotificationSeverity = opts.severity || 'info';

    // Errors NEVER auto-dismiss by default (durationMs = 0)
    const isError = severity === 'danger';
    const durationMs = opts.durationMs !== undefined ? opts.durationMs : isError ? 0 : this.defaultDurationMs;

    const item: NotificationItem = {
      id,
      message: opts.message,
      messageKey: opts.messageKey,
      title: opts.title,
      titleKey: opts.titleKey,
      severity,
      durationMs,
      action: opts.action,
      dismissible: opts.dismissible !== false,
    };

    this.items.push(item);

    if (durationMs > 0) {
      const timer = setTimeout(() => {
        this.dismiss(id);
      }, durationMs);
      this.timers.set(id, timer);
    }

    this.emit();
    return id;
  }

  info(message: React.ReactNode, options?: Omit<NotifyOptions, 'message' | 'severity'>): string {
    return this.notify({ ...options, message, severity: 'info' });
  }

  success(message: React.ReactNode, options?: Omit<NotifyOptions, 'message' | 'severity'>): string {
    return this.notify({ ...options, message, severity: 'success' });
  }

  warning(message: React.ReactNode, options?: Omit<NotifyOptions, 'message' | 'severity'>): string {
    return this.notify({ ...options, message, severity: 'warning' });
  }

  error(message: React.ReactNode, options?: Omit<NotifyOptions, 'message' | 'severity'>): string {
    return this.notify({ ...options, message, severity: 'danger' });
  }

  dismiss(id: string): void {
    const timer = this.timers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(id);
    }

    const prevLen = this.items.length;
    this.items = this.items.filter((item) => item.id !== id);

    if (this.items.length !== prevLen) {
      this.emit();
    }
  }

  clearAll(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.items = [];
    this.emit();
  }

  destroy(): void {
    this.clearAll();
    this.listeners.clear();
  }
}

export function createNotificationQueue(options?: NotificationQueueOptions): NotificationQueue {
  return new NotificationQueue(options);
}
