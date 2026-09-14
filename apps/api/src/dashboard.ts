import {
  addLocalDays,
  assertUlid,
  buildPage,
  decodeCursor,
  isoWeekday,
  localDate,
  money,
  permission,
  roundDiv,
  toTransport,
  ValidationError,
  zonedLocalToUtc,
  zonedParts,
  type Cursor,
  type LocalDate,
  type MoneyTransport,
  type Page,
  type Result,
  type Ulid,
} from '@krona/core';

import { requirePermission } from './authorization.js';
import type { QueryResult } from './database-pool.js';
import { getRequestContext } from './request-context.js';
import { ApplicationTransaction } from './transaction.js';

const READ_DASHBOARD = {
  allOf: [permission('orders:read'), permission('contacts:read')],
} as const;
const DEFAULT_PAGE_LIMIT = 10;
const ABSOLUTE_MAX_PAGE_LIMIT = 200;
const MS_PER_HOUR = 60 * 60 * 1_000;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const SAFE_BUCKETS_MS = [MS_PER_HOUR, 6 * MS_PER_HOUR, MS_PER_DAY, 7 * MS_PER_DAY] as const;
const COUNTED_ORDER_STATUSES = "'paid', 'fulfillment', 'completed'";

export type DashboardPeriod = 'today' | 'week' | 'month';

export type DashboardQueryOptions = Readonly<{
  period: DashboardPeriod;
  branchId?: Ulid;
  branchCursor?: Cursor;
  branchLimit: number;
  recentCursor?: Cursor;
  recentLimit: number;
}>;

export type DashboardPeriodRange = Readonly<{
  key: DashboardPeriod;
  time_zone: string;
  starts_at: string;
  ends_at: string;
  previous_starts_at: string;
  previous_ends_at: string;
  bucket_seconds: number;
}>;

export type DashboardMetric<T> = Readonly<{
  current: T;
  previous: T;
}>;

export type DashboardBranch = Readonly<{
  id: Ulid;
  name: string;
  revenue: DashboardMetric<MoneyTransport>;
  orders: DashboardMetric<number>;
}>;

export type DashboardRecentOrder = Readonly<{
  id: Ulid;
  order_number: string;
  status: string;
  customer_type: 'contact' | 'company';
  customer_id: Ulid;
  customer_name: string | null;
  branch_id: Ulid | null;
  branch_name: string | null;
  total: MoneyTransport;
  created_at: string;
}>;

export type DashboardData = Readonly<{
  period: DashboardPeriodRange;
  metrics: Readonly<{
    revenue: DashboardMetric<MoneyTransport>;
    orders: DashboardMetric<number>;
    average_order: DashboardMetric<MoneyTransport>;
    new_customers: DashboardMetric<number>;
  }>;
  series: readonly Readonly<{
    starts_at: string;
    revenue: MoneyTransport;
    orders: number;
  }>[];
  branches: Page<DashboardBranch>;
  recent_orders: Page<DashboardRecentOrder>;
}>;

export type DashboardServiceOptions = Readonly<{
  maxPeriodDays: number;
  maxChartPoints: number;
  maxPageSize: number;
}>;

type TenantSettingsRow = Readonly<{
  timezone: string;
  base_currency_code: string;
}>;

type SummaryRow = Readonly<{
  current_revenue_minor: string;
  previous_revenue_minor: string;
  current_orders: number | string;
  previous_orders: number | string;
}>;

type CustomerCountRow = Readonly<{
  current_customers: number | string;
  previous_customers: number | string;
}>;

type SeriesRow = Readonly<{
  bucket_index: number | string;
  revenue_minor: string;
  orders_count: number | string;
}>;

type BranchRow = Readonly<{
  id: string;
  name: string;
  current_revenue_minor: string;
  previous_revenue_minor: string;
  current_orders: number | string;
  previous_orders: number | string;
}>;

type RecentOrderRow = Readonly<{
  id: string;
  order_number: string;
  status: string;
  customer_type: 'contact' | 'company';
  customer_id: string;
  customer_name: string | null;
  warehouse_id: string | null;
  warehouse_name: string | null;
  total_amount: string;
  currency_code: string;
  created_at: Date | string;
}>;

type ResolvedPeriod = Readonly<{
  response: DashboardPeriodRange;
  start: Date;
  end: Date;
  previousStart: Date;
  previousEnd: Date;
  bucketMs: number;
}>;

function validation(field: string, reason: string): ValidationError {
  return new ValidationError({ field, reason });
}

function rowsFrom<Row extends Record<string, unknown>>(result: unknown): readonly Row[] {
  return (result as QueryResult<Row>).rows;
}

function unwrap<T>(
  result:
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly error: ValidationError },
): T {
  if (!result.ok) throw result.error;
  return result.value;
}

function atStartOfDay(date: LocalDate, timeZone: string): Date {
  return unwrap(zonedLocalToUtc(date, { hour: 0, minute: 0 }, timeZone));
}

function monthStart(date: LocalDate, offset: number): LocalDate {
  const monthIndex = date.year * 12 + date.month - 1 + offset;
  const year = Math.floor(monthIndex / 12);
  const month = monthIndex - year * 12 + 1;
  return unwrap(localDate(year, month, 1));
}

function selectBucketMs(durationMs: number, maxChartPoints: number): number {
  if (!Number.isSafeInteger(maxChartPoints) || maxChartPoints < 1) {
    throw new Error('maxChartPoints must be a positive safe integer');
  }
  const duration = Math.max(0, durationMs);
  for (const candidate of SAFE_BUCKETS_MS) {
    if (Math.ceil(duration / candidate) <= maxChartPoints) return candidate;
  }
  const minimum = Math.max(MS_PER_HOUR, Math.ceil(duration / maxChartPoints));
  return Math.ceil(minimum / MS_PER_HOUR) * MS_PER_HOUR;
}

export function resolveDashboardPeriod(
  period: DashboardPeriod,
  timeZone: string,
  now: Date,
  options: Pick<DashboardServiceOptions, 'maxPeriodDays' | 'maxChartPoints'>,
): ResolvedPeriod {
  if (Number.isNaN(now.getTime())) throw validation('period', 'invalid_clock');
  if (!Number.isSafeInteger(options.maxPeriodDays) || options.maxPeriodDays < 1) {
    throw new Error('maxPeriodDays must be a positive safe integer');
  }
  const parts = unwrap(zonedParts(now, timeZone));
  const today = unwrap(localDate(parts.year, parts.month, parts.day));

  let startDate: LocalDate;
  let fullEndDate: LocalDate;
  let previousStartDate: LocalDate;
  if (period === 'today') {
    startDate = today;
    fullEndDate = unwrap(addLocalDays(today, 1));
    previousStartDate = unwrap(addLocalDays(today, -1));
  } else if (period === 'week') {
    startDate = unwrap(addLocalDays(today, 1 - isoWeekday(today)));
    fullEndDate = unwrap(addLocalDays(startDate, 7));
    previousStartDate = unwrap(addLocalDays(startDate, -7));
  } else {
    startDate = monthStart(today, 0);
    fullEndDate = monthStart(today, 1);
    previousStartDate = monthStart(today, -1);
  }

  const start = atStartOfDay(startDate, timeZone);
  const fullEnd = atStartOfDay(fullEndDate, timeZone);
  const previousStart = atStartOfDay(previousStartDate, timeZone);
  const fullDurationMs = fullEnd.getTime() - start.getTime();
  if (fullDurationMs > options.maxPeriodDays * MS_PER_DAY) {
    throw validation('period', 'period_too_long');
  }

  const endMs = Math.min(Math.max(now.getTime(), start.getTime()), fullEnd.getTime());
  const elapsedMs = endMs - start.getTime();
  const previousDurationMs = start.getTime() - previousStart.getTime();
  const previousElapsedMs = Math.min(elapsedMs, previousDurationMs);
  const previousEnd = new Date(previousStart.getTime() + previousElapsedMs);
  const bucketMs = selectBucketMs(elapsedMs, options.maxChartPoints);

  return {
    response: {
      key: period,
      time_zone: timeZone,
      starts_at: start.toISOString(),
      ends_at: new Date(endMs).toISOString(),
      previous_starts_at: previousStart.toISOString(),
      previous_ends_at: previousEnd.toISOString(),
      bucket_seconds: bucketMs / 1_000,
    },
    start,
    end: new Date(endMs),
    previousStart,
    previousEnd,
    bucketMs,
  };
}

function positiveLimit(raw: string | null, field: string): number {
  if (raw === null || raw === '') return DEFAULT_PAGE_LIMIT;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > ABSOLUTE_MAX_PAGE_LIMIT) {
    throw validation(field, 'invalid_limit');
  }
  return parsed;
}

export function parseDashboardQuery(parameters: URLSearchParams): DashboardQueryOptions {
  const allowed = new Set([
    'period',
    'branch_id',
    'branch_cursor',
    'branch_limit',
    'recent_cursor',
    'recent_limit',
  ]);
  for (const key of parameters.keys()) {
    if (!allowed.has(key)) throw validation(key, 'field_not_allowed');
  }
  const rawPeriod = parameters.get('period');
  if (rawPeriod !== 'today' && rawPeriod !== 'week' && rawPeriod !== 'month') {
    throw validation('period', rawPeriod === null ? 'required' : 'invalid_period');
  }
  const branchId = parameters.get('branch_id');
  const branchCursor = parameters.get('branch_cursor');
  const recentCursor = parameters.get('recent_cursor');
  return {
    period: rawPeriod,
    branchLimit: positiveLimit(parameters.get('branch_limit'), 'branch_limit'),
    recentLimit: positiveLimit(parameters.get('recent_limit'), 'recent_limit'),
    ...(branchId === null ? {} : { branchId: assertUlid(branchId) }),
    ...(branchCursor === null ? {} : { branchCursor: branchCursor as Cursor }),
    ...(recentCursor === null ? {} : { recentCursor: recentCursor as Cursor }),
  };
}

function count(value: number | string | undefined): number {
  const parsed = typeof value === 'number' ? value : Number(value ?? 0);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error('Invalid aggregate count');
  return parsed;
}

function amount(value: string | undefined): bigint {
  if (value === undefined || !/^-?[0-9]+$/.test(value)) {
    throw new Error('Invalid aggregate money amount');
  }
  return BigInt(value);
}

function moneyTransport(value: bigint, currencyCode: string): MoneyTransport {
  return toTransport(unwrap(money(value, currencyCode)));
}

function average(value: bigint, orders: number): bigint {
  if (orders === 0) return 0n;
  return unwrap(roundDiv(value, BigInt(orders), 'half_even'));
}

function timestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function decode(cursor: Cursor | undefined, secret: string): Ulid | undefined {
  if (cursor === undefined) return undefined;
  return unwrap(decodeCursor(cursor, secret));
}

function emptySummary(): SummaryRow {
  return {
    current_revenue_minor: '0',
    previous_revenue_minor: '0',
    current_orders: 0,
    previous_orders: 0,
  };
}

function unwrapPage<T>(pageResult: Result<Page<T>, ValidationError>): Page<T> {
  if (!pageResult.ok) {
    const details = (pageResult.error.details ?? {}) as Record<string, unknown>;
    const field = (pageResult.error as unknown as Record<string, unknown>).field ?? details.field;
    const reason =
      (pageResult.error as unknown as Record<string, unknown>).reason ?? details.reason;
    console.error(
      JSON.stringify({
        level: 'error',
        message: 'paging_failed',
        ...(field !== undefined ? { field } : {}),
        ...(reason !== undefined ? { reason } : {}),
      }),
    );
    throw new Error('paging_failed');
  }
  return pageResult.value;
}

/** Read-only, tenant-scoped dashboard use case. All aggregates share one DB snapshot. */
export class DashboardService {
  public constructor(
    private readonly transaction: ApplicationTransaction,
    private readonly cursorSecret: string,
    private readonly options: DashboardServiceOptions = {
      maxPeriodDays: 32,
      maxChartPoints: 96,
      maxPageSize: 50,
    },
    private readonly clock: () => Date = () => new Date(),
  ) {
    if (Buffer.byteLength(cursorSecret, 'utf8') < 32) {
      throw new Error('DASHBOARD_CURSOR_SECRET must be at least 32 bytes');
    }
    if (!Number.isSafeInteger(options.maxPageSize) || options.maxPageSize < 1) {
      throw new Error('maxPageSize must be a positive safe integer');
    }
  }

  public async get(options: DashboardQueryOptions): Promise<DashboardData> {
    requirePermission(getRequestContext(), READ_DASHBOARD);
    if (options.branchLimit > this.options.maxPageSize) {
      throw validation('branch_limit', 'limit_exceeded');
    }
    if (options.recentLimit > this.options.maxPageSize) {
      throw validation('recent_limit', 'limit_exceeded');
    }
    const branchCursorId = decode(options.branchCursor, this.cursorSecret);
    const recentCursorId = decode(options.recentCursor, this.cursorSecret);

    return this.transaction.execute(async (client) => {
      const context = getRequestContext();
      const settings = rowsFrom<TenantSettingsRow>(
        await client.query(
          '/* dashboard:tenant */ SELECT timezone, base_currency_code FROM tenants WHERE id = $1',
          [context.tenantId],
        ),
      )[0];
      if (settings === undefined) throw new Error('Tenant settings are unavailable');
      const range = resolveDashboardPeriod(
        options.period,
        settings.timezone,
        this.clock(),
        this.options,
      );
      const rangeParameters = [
        range.start,
        range.end,
        range.previousStart,
        range.previousEnd,
        options.branchId ?? null,
      ] as const;

      const summary =
        rowsFrom<SummaryRow>(
          await client.query(
            `/* dashboard:summary */
           SELECT
             COALESCE(SUM(total_amount) FILTER (WHERE created_at >= $1 AND created_at < $2), 0)::text AS current_revenue_minor,
             COALESCE(SUM(total_amount) FILTER (WHERE created_at >= $3 AND created_at < $4), 0)::text AS previous_revenue_minor,
             COUNT(*) FILTER (WHERE created_at >= $1 AND created_at < $2)::integer AS current_orders,
             COUNT(*) FILTER (WHERE created_at >= $3 AND created_at < $4)::integer AS previous_orders
           FROM orders
           WHERE deleted_at IS NULL
             AND status IN (${COUNTED_ORDER_STATUSES})
             AND currency_code = $6
             AND ($5::varchar IS NULL OR warehouse_id = $5)
             AND ((created_at >= $1 AND created_at < $2) OR (created_at >= $3 AND created_at < $4))`,
            [...rangeParameters, settings.base_currency_code],
          ),
        )[0] ?? emptySummary();

      const customerCounts = rowsFrom<CustomerCountRow>(
        await client.query(
          `/* dashboard:new-customers */
           WITH customer_events AS (
             SELECT 'contact'::varchar AS customer_type, id, created_at
             FROM contacts WHERE deleted_at IS NULL
             UNION ALL
             SELECT 'company'::varchar AS customer_type, id, created_at
             FROM companies WHERE deleted_at IS NULL
           )
           SELECT
             COUNT(*) FILTER (
               WHERE created_at >= $1 AND created_at < $2
                 AND ($5::varchar IS NULL OR EXISTS (
                   SELECT 1 FROM orders o
                   WHERE o.customer_type = customer_events.customer_type
                     AND o.customer_id = customer_events.id
                     AND o.warehouse_id = $5
                     AND o.deleted_at IS NULL
                     AND o.status IN (${COUNTED_ORDER_STATUSES})
                     AND o.created_at >= $1 AND o.created_at < $2
                 ))
             )::integer AS current_customers,
             COUNT(*) FILTER (
               WHERE created_at >= $3 AND created_at < $4
                 AND ($5::varchar IS NULL OR EXISTS (
                   SELECT 1 FROM orders o
                   WHERE o.customer_type = customer_events.customer_type
                     AND o.customer_id = customer_events.id
                     AND o.warehouse_id = $5
                     AND o.deleted_at IS NULL
                     AND o.status IN (${COUNTED_ORDER_STATUSES})
                     AND o.created_at >= $3 AND o.created_at < $4
                 ))
             )::integer AS previous_customers
           FROM customer_events`,
          rangeParameters,
        ),
      )[0] ?? { current_customers: 0, previous_customers: 0 };

      const pointCount = Math.ceil((range.end.getTime() - range.start.getTime()) / range.bucketMs);
      const seriesRows =
        pointCount === 0
          ? []
          : rowsFrom<SeriesRow>(
              await client.query(
                `/* dashboard:series */
               SELECT
                 FLOOR(EXTRACT(EPOCH FROM (created_at - $1::timestamptz)) / $3)::integer AS bucket_index,
                 COALESCE(SUM(total_amount), 0)::text AS revenue_minor,
                 COUNT(*)::integer AS orders_count
               FROM orders
               WHERE created_at >= $1 AND created_at < $2
                 AND deleted_at IS NULL
                 AND status IN (${COUNTED_ORDER_STATUSES})
                 AND currency_code = $5
                 AND ($4::varchar IS NULL OR warehouse_id = $4)
               GROUP BY bucket_index
               ORDER BY bucket_index`,
                [
                  range.start,
                  range.end,
                  range.bucketMs / 1_000,
                  options.branchId ?? null,
                  settings.base_currency_code,
                ],
              ),
            );
      const seriesByIndex = new Map(seriesRows.map((row) => [count(row.bucket_index), row]));
      const series = Array.from({ length: pointCount }, (_, index) => {
        const row = seriesByIndex.get(index);
        return {
          starts_at: new Date(range.start.getTime() + index * range.bucketMs).toISOString(),
          revenue: moneyTransport(amount(row?.revenue_minor ?? '0'), settings.base_currency_code),
          orders: count(row?.orders_count),
        };
      });

      if (branchCursorId !== undefined) {
        const anchor = rowsFrom<{ id: string }>(
          await client.query(
            '/* dashboard:branch-anchor */ SELECT id FROM warehouses WHERE id = $1 AND deleted_at IS NULL',
            [branchCursorId],
          ),
        )[0];
        if (anchor === undefined) throw validation('branch_cursor', 'missing_anchor');
      }
      const branchRows = rowsFrom<BranchRow>(
        await client.query(
          `/* dashboard:branches */
           SELECT w.id, w.name,
             COALESCE(SUM(o.total_amount) FILTER (WHERE o.created_at >= $1 AND o.created_at < $2), 0)::text AS current_revenue_minor,
             COALESCE(SUM(o.total_amount) FILTER (WHERE o.created_at >= $3 AND o.created_at < $4), 0)::text AS previous_revenue_minor,
             COUNT(o.id) FILTER (WHERE o.created_at >= $1 AND o.created_at < $2)::integer AS current_orders,
             COUNT(o.id) FILTER (WHERE o.created_at >= $3 AND o.created_at < $4)::integer AS previous_orders
           FROM warehouses w
           LEFT JOIN orders o ON o.warehouse_id = w.id
             AND o.deleted_at IS NULL
             AND o.status IN (${COUNTED_ORDER_STATUSES})
             AND o.currency_code = $5
             AND ((o.created_at >= $1 AND o.created_at < $2) OR (o.created_at >= $3 AND o.created_at < $4))
           WHERE w.deleted_at IS NULL
             AND ($6::varchar IS NULL OR w.id > $6)
           GROUP BY w.id, w.name
           ORDER BY w.id
           LIMIT $7`,
          [
            range.start,
            range.end,
            range.previousStart,
            range.previousEnd,
            settings.base_currency_code,
            branchCursorId ?? null,
            options.branchLimit + 1,
          ],
        ),
      );
      const branches = unwrapPage(
        buildPage(
          branchRows.map((row): DashboardBranch => ({
            id: assertUlid(row.id),
            name: row.name,
            revenue: {
              current: moneyTransport(amount(row.current_revenue_minor), settings.base_currency_code),
              previous: moneyTransport(
                amount(row.previous_revenue_minor),
                settings.base_currency_code,
              ),
            },
            orders: { current: count(row.current_orders), previous: count(row.previous_orders) },
          })),
          options.branchLimit,
          (branch) => branch.id,
          this.cursorSecret,
        ),
      );

      let recentAnchor: Pick<RecentOrderRow, 'created_at'> | undefined;
      if (recentCursorId !== undefined) {
        recentAnchor = rowsFrom<Pick<RecentOrderRow, 'created_at'>>(
          await client.query(
            `/* dashboard:recent-anchor */ SELECT created_at FROM orders
             WHERE id = $1 AND created_at >= $2 AND created_at < $3
               AND deleted_at IS NULL
               AND status IN (${COUNTED_ORDER_STATUSES})
               AND ($4::varchar IS NULL OR warehouse_id = $4)`,
            [recentCursorId, range.start, range.end, options.branchId ?? null],
          ),
        )[0];
        if (recentAnchor === undefined) throw validation('recent_cursor', 'missing_anchor');
      }
      const recentRows = rowsFrom<RecentOrderRow>(
        await client.query(
          `/* dashboard:recent-orders */
           SELECT o.id, o.order_number, o.status, o.customer_type, o.customer_id,
             CASE
               WHEN o.customer_type = 'contact' THEN NULLIF(CONCAT_WS(' ', c.first_name, c.last_name), '')
               ELSE co.name
             END AS customer_name,
             o.warehouse_id, w.name AS warehouse_name,
             o.total_amount::text, o.currency_code, o.created_at
           FROM orders o
           LEFT JOIN contacts c ON o.customer_type = 'contact' AND c.id = o.customer_id AND c.deleted_at IS NULL
           LEFT JOIN companies co ON o.customer_type = 'company' AND co.id = o.customer_id AND co.deleted_at IS NULL
           LEFT JOIN warehouses w ON w.id = o.warehouse_id AND w.deleted_at IS NULL
           WHERE o.created_at >= $1 AND o.created_at < $2
             AND o.deleted_at IS NULL
             AND o.status IN (${COUNTED_ORDER_STATUSES})
             AND ($3::varchar IS NULL OR o.warehouse_id = $3)
             AND ($4::timestamptz IS NULL OR (o.created_at, o.id) < ($4, $5))
           ORDER BY o.created_at DESC, o.id DESC
           LIMIT $6`,
          [
            range.start,
            range.end,
            options.branchId ?? null,
            recentAnchor?.created_at ?? null,
            recentCursorId ?? null,
            options.recentLimit + 1,
          ],
        ),
      );
      const recentOrders = unwrapPage(
        buildPage(
          recentRows.map((row): DashboardRecentOrder => ({
            id: assertUlid(row.id),
            order_number: row.order_number,
            status: row.status,
            customer_type: row.customer_type,
            customer_id: assertUlid(row.customer_id),
            customer_name: row.customer_name,
            branch_id: row.warehouse_id === null ? null : assertUlid(row.warehouse_id),
            branch_name: row.warehouse_name,
            total: moneyTransport(amount(row.total_amount), row.currency_code),
            created_at: timestamp(row.created_at),
          })),
          options.recentLimit,
          (order) => order.id,
          this.cursorSecret,
        ),
      );

      const currentRevenue = amount(summary.current_revenue_minor);
      const previousRevenue = amount(summary.previous_revenue_minor);
      const currentOrders = count(summary.current_orders);
      const previousOrders = count(summary.previous_orders);
      return {
        period: range.response,
        metrics: {
          revenue: {
            current: moneyTransport(currentRevenue, settings.base_currency_code),
            previous: moneyTransport(previousRevenue, settings.base_currency_code),
          },
          orders: { current: currentOrders, previous: previousOrders },
          average_order: {
            current: moneyTransport(
              average(currentRevenue, currentOrders),
              settings.base_currency_code,
            ),
            previous: moneyTransport(
              average(previousRevenue, previousOrders),
              settings.base_currency_code,
            ),
          },
          new_customers: {
            current: count(customerCounts.current_customers),
            previous: count(customerCounts.previous_customers),
          },
        },
        series,
        branches,
        recent_orders: recentOrders,
      };
    });
  }
}

function positiveEnvironmentInteger(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1)
    throw new Error(`${name} must be a positive integer`);
  return value;
}

export function dashboardOptionsFromEnvironment(): DashboardServiceOptions {
  return {
    maxPeriodDays: positiveEnvironmentInteger('DASHBOARD_MAX_PERIOD_DAYS', 32),
    maxChartPoints: positiveEnvironmentInteger('DASHBOARD_MAX_CHART_POINTS', 96),
    maxPageSize: positiveEnvironmentInteger('DASHBOARD_MAX_PAGE_SIZE', 50),
  };
}
