import {
  assertUlid,
  buildPage,
  ConflictError,
  decodeCursor,
  defineStateMachine,
  fireTransition,
  fromTransport,
  generateUlid,
  NotFoundError,
  permission,
  priceOrder,
  toTransport,
  ValidationError,
  type Cursor,
  type Money,
  type MoneyTransport,
  type Page,
  type Result,
  type PricingDiscount,
  type PricingLineInput,
  type Rational,
  type RoundingMode,
  type StateMachineSpec,
  type TaxMode,
  type Ulid,
} from '@krona/core';

import { AuthorizedActionExecutor } from './audit.js';
import { requirePermission } from './authorization.js';
import type { QueryResult } from './database-pool.js';
import { getRequestContext } from './request-context.js';
import { ApplicationTransaction, type SqlClient } from './transaction.js';

const READ_ORDERS = permission('orders:read');
const WRITE_ORDERS = permission('orders:write');
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export const ORDER_STATES = [
  'draft',
  'confirmed',
  'paid',
  'fulfillment',
  'completed',
  'cancelled',
  'returned',
] as const;

export const ORDER_EVENTS = [
  'confirm',
  'payment_succeeded',
  'start_fulfillment',
  'shipment_completed',
  'cancel',
  'return_accepted',
] as const;

export type OrderState = (typeof ORDER_STATES)[number];
export type OrderEvent = (typeof ORDER_EVENTS)[number];
export type CustomerType = 'contact' | 'company';

export const ORDER_STATE_MACHINE_SPEC = {
  states: ORDER_STATES,
  initial: 'draft',
  terminals: ['cancelled', 'returned'],
  transitions: [
    { from: 'draft', to: 'confirmed', event: 'confirm' },
    { from: 'draft', to: 'cancelled', event: 'cancel' },
    { from: 'confirmed', to: 'paid', event: 'payment_succeeded' },
    { from: 'confirmed', to: 'cancelled', event: 'cancel' },
    { from: 'paid', to: 'fulfillment', event: 'start_fulfillment' },
    { from: 'paid', to: 'cancelled', event: 'cancel' },
    { from: 'fulfillment', to: 'completed', event: 'shipment_completed' },
    { from: 'fulfillment', to: 'cancelled', event: 'cancel' },
    { from: 'completed', to: 'returned', event: 'return_accepted' },
  ],
} as const satisfies StateMachineSpec<OrderState, OrderEvent>;

const machineResult = defineStateMachine(ORDER_STATE_MACHINE_SPEC);
if (!machineResult.ok) throw machineResult.error;
const ORDER_STATE_MACHINE = machineResult.value;

export type OrderLine = Readonly<{
  id: Ulid;
  product_variant_id: Ulid;
  name_snapshot: string;
  sku_snapshot: string;
  quantity: number;
  unit_price: MoneyTransport;
  gross: MoneyTransport;
  discount: MoneyTransport;
  base: MoneyTransport;
  tax: MoneyTransport;
  total: MoneyTransport;
  created_at: string;
  updated_at: string;
}>;

export type Order = Readonly<{
  id: Ulid;
  customer_type: CustomerType;
  customer_id: Ulid;
  deal_id: Ulid | null;
  warehouse_id: Ulid | null;
  order_number: string;
  status: OrderState;
  version: number;
  tax_mode: TaxMode;
  rounding_mode: RoundingMode;
  subtotal: MoneyTransport;
  discount: MoneyTransport;
  base: MoneyTransport;
  tax: MoneyTransport;
  total: MoneyTransport;
  items: readonly OrderLine[];
  created_at: string;
  updated_at: string;
}>;

export type OrderListOptions = Readonly<{
  cursor?: Cursor;
  limit: number;
  status?: OrderState;
  customer_id?: Ulid;
  created_at_gte?: Date;
}>;

type OrderRow = Readonly<{
  id: string;
  customer_type: string;
  customer_id: string;
  deal_id: string | null;
  warehouse_id: string | null;
  order_number: string;
  status: string;
  version: number;
  tax_mode: string;
  rounding_mode: string;
  subtotal_amount: string | number | bigint;
  discount_amount: string | number | bigint;
  base_amount: string | number | bigint;
  tax_amount: string | number | bigint;
  total_amount: string | number | bigint;
  currency_code: string;
  created_at: Date | string;
  updated_at: Date | string;
}>;

type OrderLineRow = Readonly<{
  id: string;
  product_variant_id: string;
  name_snapshot: string;
  sku_snapshot: string;
  quantity: string | number | bigint;
  unit_price: string | number | bigint;
  gross_amount: string | number | bigint;
  discount_amount: string | number | bigint;
  base_amount: string | number | bigint;
  tax_amount: string | number | bigint;
  total_amount: string | number | bigint;
  currency_code: string;
  created_at: Date | string;
  updated_at: Date | string;
}>;

type ParsedLine = Readonly<{
  productVariantId: Ulid;
  nameSnapshot: string;
  skuSnapshot: string;
  quantity: number;
  pricing: PricingLineInput;
}>;

type ParsedCreate = Readonly<{
  customerType: CustomerType;
  customerId: Ulid;
  dealId: Ulid | null;
  warehouseId: Ulid | null;
  orderNumber?: string;
  lines: readonly ParsedLine[];
  discounts: readonly PricingDiscount[];
  taxMode: TaxMode;
  roundingMode: RoundingMode;
}>;

type IdFactory = () => Ulid;

const ORDER_SELECT = `id, customer_type, customer_id, deal_id, warehouse_id, order_number,
  status, version, tax_mode, rounding_mode, subtotal_amount, discount_amount,
  base_amount, tax_amount, total_amount, currency_code, created_at, updated_at`;

const LINE_SELECT = `id, product_variant_id, name_snapshot, sku_snapshot, quantity,
  unit_price, gross_amount, discount_amount, base_amount, tax_amount, total_amount,
  currency_code, created_at, updated_at`;

function rowsFrom<Row extends Record<string, unknown>>(result: unknown): readonly Row[] {
  return (result as QueryResult<Row>).rows;
}

function validation(field: string, reason: string): ValidationError {
  return new ValidationError({ field, reason });
}

function recordFrom(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw validation(field, 'invalid_object');
  }
  return value as Record<string, unknown>;
}

function requiredText(value: unknown, field: string, maximum: number): string {
  if (typeof value !== 'string') throw validation(field, 'required');
  const normalized = value.trim();
  if (normalized.length === 0 || normalized.length > maximum) {
    throw validation(field, 'invalid_length');
  }
  return normalized;
}

function optionalUlid(value: unknown, field: string): Ulid | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw validation(field, 'invalid_type');
  try {
    return assertUlid(value);
  } catch {
    throw validation(field, 'invalid_ulid');
  }
}

function requiredUlid(value: unknown, field: string): Ulid {
  const parsed = optionalUlid(value, field);
  if (parsed === null) throw validation(field, 'required');
  return parsed;
}

function bigintFrom(value: unknown, field: string, allowZero = true): bigint {
  let parsed: bigint;
  try {
    if (typeof value === 'string' && /^-?[0-9]+$/.test(value)) parsed = BigInt(value);
    else if (typeof value === 'number' && Number.isSafeInteger(value)) parsed = BigInt(value);
    else throw new Error('not an integer');
  } catch {
    throw validation(field, 'invalid_integer');
  }
  if (allowZero ? parsed < 0n : parsed <= 0n) throw validation(field, 'out_of_range');
  return parsed;
}

function safeQuantity(value: unknown, field: string): number {
  const parsed = bigintFrom(value, field, false);
  if (parsed > BigInt(Number.MAX_SAFE_INTEGER)) throw validation(field, 'out_of_range');
  return Number(parsed);
}

function rationalFrom(value: unknown, field: string): Rational {
  const record = recordFrom(value, field);
  return {
    numerator: bigintFrom(record.numerator, `${field}.numerator`),
    denominator: bigintFrom(record.denominator, `${field}.denominator`, false),
  };
}

function moneyFrom(value: unknown, field: string): Money {
  const record = recordFrom(value, field);
  const amountMinor = record.amount_minor;
  const currencyCode = record.currency_code;
  if (typeof amountMinor !== 'string' || typeof currencyCode !== 'string') {
    throw validation(field, 'invalid_money_transport');
  }
  const parsed = fromTransport({ amount_minor: amountMinor, currency_code: currencyCode });
  if (!parsed.ok) {
    throw new ValidationError({ field, reason: parsed.error.details?.reason ?? 'invalid_money' });
  }
  if (parsed.value.amountMinor < 0n) throw validation(field, 'negative_amount');
  return parsed.value;
}

function taxModeFrom(value: unknown): TaxMode {
  if (value === undefined) return 'exclusive';
  if (value !== 'exclusive' && value !== 'inclusive') throw validation('tax_mode', 'invalid_value');
  return value;
}

function roundingModeFrom(value: unknown): RoundingMode {
  if (value === undefined) return 'half_up';
  if (value !== 'half_up' && value !== 'half_even' && value !== 'down' && value !== 'up') {
    throw validation('rounding_mode', 'invalid_value');
  }
  return value;
}

function lineFrom(value: unknown, index: number): ParsedLine {
  const field = `items[${index}]`;
  const record = recordFrom(value, field);
  const quantity = safeQuantity(record.quantity, `${field}.quantity`);
  return {
    productVariantId: requiredUlid(record.product_variant_id, `${field}.product_variant_id`),
    nameSnapshot: requiredText(record.name_snapshot, `${field}.name_snapshot`, 255),
    skuSnapshot: requiredText(record.sku_snapshot, `${field}.sku_snapshot`, 64),
    quantity,
    pricing: {
      unitPrice: moneyFrom(record.unit_price, `${field}.unit_price`),
      quantity: BigInt(quantity),
      taxRate:
        record.tax_rate === undefined
          ? { numerator: 0n, denominator: 1n }
          : rationalFrom(record.tax_rate, `${field}.tax_rate`),
    },
  };
}

function discountFrom(value: unknown, index: number): PricingDiscount {
  const field = `discounts[${index}]`;
  const record = recordFrom(value, field);
  const scope = record.scope;
  if (scope !== 'line' && scope !== 'order') throw validation(`${field}.scope`, 'invalid_value');
  const lineIndex =
    scope === 'line' ? Number(bigintFrom(record.line_index, `${field}.line_index`)) : undefined;
  if (lineIndex !== undefined && !Number.isSafeInteger(lineIndex)) {
    throw validation(`${field}.line_index`, 'out_of_range');
  }
  if (record.kind === 'fixed') {
    return {
      kind: 'fixed',
      scope,
      amount: moneyFrom(record.amount, `${field}.amount`),
      ...(lineIndex === undefined ? {} : { lineIndex }),
    };
  }
  if (record.kind === 'percent') {
    return {
      kind: 'percent',
      scope,
      rate: rationalFrom(record.rate, `${field}.rate`),
      ...(lineIndex === undefined ? {} : { lineIndex }),
    };
  }
  if (record.kind === 'unit_price') {
    if (scope !== 'line' || lineIndex === undefined) {
      throw validation(`${field}.scope`, 'unit_price_requires_line');
    }
    return {
      kind: 'unit_price',
      scope: 'line',
      unitPrice: moneyFrom(record.unit_price, `${field}.unit_price`),
      lineIndex,
    };
  }
  throw validation(`${field}.kind`, 'invalid_value');
}

function createFrom(value: unknown): ParsedCreate {
  const record = recordFrom(value, 'body');
  if (record.customer_type !== 'contact' && record.customer_type !== 'company') {
    throw validation('customer_type', 'invalid_value');
  }
  if (!Array.isArray(record.items) || record.items.length === 0) {
    throw validation('items', 'empty_lines');
  }
  if (record.discounts !== undefined && !Array.isArray(record.discounts)) {
    throw validation('discounts', 'invalid_array');
  }
  const orderNumber =
    record.order_number === undefined
      ? undefined
      : requiredText(record.order_number, 'order_number', 64);
  return {
    customerType: record.customer_type,
    customerId: requiredUlid(record.customer_id, 'customer_id'),
    dealId: optionalUlid(record.deal_id, 'deal_id'),
    warehouseId: optionalUlid(record.warehouse_id, 'warehouse_id'),
    ...(orderNumber === undefined ? {} : { orderNumber }),
    lines: record.items.map(lineFrom),
    discounts: (record.discounts ?? []).map(discountFrom),
    taxMode: taxModeFrom(record.tax_mode),
    roundingMode: roundingModeFrom(record.rounding_mode),
  };
}

function timestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function stateFrom(value: string): OrderState {
  if (!(ORDER_STATES as readonly string[]).includes(value)) {
    throw new Error(`Database returned unknown order state: ${value}`);
  }
  return value as OrderState;
}

function eventFrom(value: unknown): OrderEvent {
  if (typeof value !== 'string' || !(ORDER_EVENTS as readonly string[]).includes(value)) {
    throw validation('event', 'invalid_value');
  }
  return value as OrderEvent;
}

function amount(value: string | number | bigint, currencyCode: string): MoneyTransport {
  return toTransport({
    amountMinor: BigInt(value),
    currencyCode: currencyCode as Money['currencyCode'],
  });
}

function orderLineFromRow(row: OrderLineRow): OrderLine {
  const currency = row.currency_code;
  return {
    id: assertUlid(row.id),
    product_variant_id: assertUlid(row.product_variant_id),
    name_snapshot: row.name_snapshot,
    sku_snapshot: row.sku_snapshot,
    quantity: safeQuantity(row.quantity, 'quantity'),
    unit_price: amount(row.unit_price, currency),
    gross: amount(row.gross_amount, currency),
    discount: amount(row.discount_amount, currency),
    base: amount(row.base_amount, currency),
    tax: amount(row.tax_amount, currency),
    total: amount(row.total_amount, currency),
    created_at: timestamp(row.created_at),
    updated_at: timestamp(row.updated_at),
  };
}

function orderFromRow(row: OrderRow, lines: readonly OrderLineRow[]): Order {
  const currency = row.currency_code;
  return {
    id: assertUlid(row.id),
    customer_type: row.customer_type as CustomerType,
    customer_id: assertUlid(row.customer_id),
    deal_id: row.deal_id === null ? null : assertUlid(row.deal_id),
    warehouse_id: row.warehouse_id === null ? null : assertUlid(row.warehouse_id),
    order_number: row.order_number,
    status: stateFrom(row.status),
    version: row.version,
    tax_mode: row.tax_mode as TaxMode,
    rounding_mode: row.rounding_mode as RoundingMode,
    subtotal: amount(row.subtotal_amount, currency),
    discount: amount(row.discount_amount, currency),
    base: amount(row.base_amount, currency),
    tax: amount(row.tax_amount, currency),
    total: amount(row.total_amount, currency),
    items: lines.map(orderLineFromRow),
    created_at: timestamp(row.created_at),
    updated_at: timestamp(row.updated_at),
  };
}

function positiveLimit(raw: string | null): number {
  if (raw === null || raw === '') return DEFAULT_LIMIT;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_LIMIT) {
    throw validation('limit', 'invalid_limit');
  }
  return parsed;
}

export function parseOrderListOptions(parameters: URLSearchParams): OrderListOptions {
  if (parameters.has('page')) throw validation('page', 'offset_pagination_not_supported');
  const status = parameters.get('status');
  if (status !== null && !(ORDER_STATES as readonly string[]).includes(status)) {
    throw validation('status', 'invalid_value');
  }
  const customerId = parameters.get('customer_id');
  const createdAt = parameters.get('created_at_gte');
  let createdAtDate: Date | undefined;
  if (createdAt !== null) {
    createdAtDate = new Date(createdAt);
    if (Number.isNaN(createdAtDate.getTime())) throw validation('created_at_gte', 'invalid_date');
  }
  const cursor = parameters.get('cursor');
  return {
    limit: positiveLimit(parameters.get('limit') ?? parameters.get('per_page')),
    ...(cursor === null ? {} : { cursor: cursor as Cursor }),
    ...(status === null ? {} : { status: status as OrderState }),
    ...(customerId === null ? {} : { customer_id: requiredUlid(customerId, 'customer_id') }),
    ...(createdAtDate === undefined ? {} : { created_at_gte: createdAtDate }),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505'
  );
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

export class OrdersService {
  private readonly audited: AuthorizedActionExecutor;

  public constructor(
    private readonly transaction: ApplicationTransaction,
    private readonly cursorSecret: string,
    private readonly createId: IdFactory = generateUlid,
  ) {
    if (Buffer.byteLength(cursorSecret, 'utf8') < 32) {
      throw new Error('Order cursor secret must contain at least 32 bytes');
    }
    this.audited = new AuthorizedActionExecutor(transaction);
  }

  public async list(options: OrderListOptions): Promise<Page<Order>> {
    requirePermission(getRequestContext(), READ_ORDERS);
    const cursorId = this.decodeCursor(options.cursor);
    return this.transaction.execute(async (client) => {
      const clauses = ['deleted_at IS NULL'];
      const parameters: unknown[] = [];
      if (options.status !== undefined) {
        parameters.push(options.status);
        clauses.push(`status = $${parameters.length}`);
      }
      if (options.customer_id !== undefined) {
        parameters.push(options.customer_id);
        clauses.push(`customer_id = $${parameters.length}`);
      }
      if (options.created_at_gte !== undefined) {
        parameters.push(options.created_at_gte);
        clauses.push(`created_at >= $${parameters.length}`);
      }
      if (cursorId !== undefined) {
        const anchor = rowsFrom<{ id: string; created_at: Date | string }>(
          await client.query(
            'SELECT id, created_at FROM orders WHERE id = $1 AND deleted_at IS NULL',
            [cursorId],
          ),
        )[0];
        if (anchor === undefined) throw validation('cursor', 'missing_anchor');
        parameters.push(anchor.created_at, cursorId);
        clauses.push(`(created_at, id) < ($${parameters.length - 1}, $${parameters.length})`);
      }
      parameters.push(options.limit + 1);
      const rows = rowsFrom<OrderRow>(
        await client.query(
          `SELECT ${ORDER_SELECT}
           FROM orders
           WHERE ${clauses.join(' AND ')}
           ORDER BY created_at DESC, id DESC
           LIMIT $${parameters.length}`,
          parameters,
        ),
      );
      const rowPage = unwrapPage(
        buildPage(
          rows,
          options.limit,
          (row) => assertUlid(row.id),
          this.cursorSecret,
        ),
      );
      const items = await Promise.all(
        rowPage.items.map(async (row) =>
          orderFromRow(row, await this.findLines(client, assertUlid(row.id))),
        ),
      );
      return { ...rowPage, items };
    });
  }

  public async get(id: string): Promise<Order> {
    requirePermission(getRequestContext(), READ_ORDERS);
    const orderId = assertUlid(id);
    return this.transaction.execute(async (client) => this.findRequired(client, orderId));
  }

  public async create(value: unknown): Promise<Order> {
    requirePermission(getRequestContext(), WRITE_ORDERS);
    const input = createFrom(value);
    const priced = priceOrder(
      input.lines.map((line) => line.pricing),
      input.discounts,
      { taxMode: input.taxMode, roundingMode: input.roundingMode },
    );
    if (!priced.ok) throw priced.error;
    const orderId = this.createId();
    const lineIds = input.lines.map(() => this.createId());
    const orderNumber = input.orderNumber ?? `ORD-${orderId}`;
    const context = getRequestContext();

    try {
      return await this.audited.execute(
        WRITE_ORDERS,
        { action: 'order.created', targetType: 'order', targetId: orderId },
        async (client) => {
          const customerTable = input.customerType === 'contact' ? 'contacts' : 'companies';
          const customer = rowsFrom<{ id: string }>(
            await client.query(
              `SELECT id FROM ${customerTable} WHERE id = $1 AND deleted_at IS NULL`,
              [input.customerId],
            ),
          )[0];
          if (customer === undefined) throw new NotFoundError();
          if (input.warehouseId !== null) {
            const warehouse = rowsFrom<{ id: string }>(
              await client.query('SELECT id FROM warehouses WHERE id = $1 AND deleted_at IS NULL', [
                input.warehouseId,
              ]),
            )[0];
            if (warehouse === undefined) throw new NotFoundError();
          }

          const inserted = rowsFrom<OrderRow>(
            await client.query(
              `INSERT INTO orders
                 (id, tenant_id, customer_type, customer_id, deal_id, warehouse_id,
                  order_number, status, subtotal_amount, discount_amount, base_amount,
                  tax_amount, total_amount, currency_code, tax_mode, rounding_mode)
               VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft', $8, $9, $10, $11, $12, $13, $14, $15)
               RETURNING ${ORDER_SELECT}`,
              [
                orderId,
                context.tenantId,
                input.customerType,
                input.customerId,
                input.dealId,
                input.warehouseId,
                orderNumber,
                priced.value.subtotal.amountMinor.toString(),
                priced.value.discountTotal.amountMinor.toString(),
                priced.value.baseTotal.amountMinor.toString(),
                priced.value.taxTotal.amountMinor.toString(),
                priced.value.total.amountMinor.toString(),
                priced.value.currencyCode,
                input.taxMode,
                input.roundingMode,
              ],
            ),
          )[0]!;

          const persistedLines: OrderLineRow[] = [];
          for (let index = 0; index < input.lines.length; index += 1) {
            const source = input.lines[index]!;
            const breakdown = priced.value.lines[index]!;
            const line = rowsFrom<OrderLineRow>(
              await client.query(
                `INSERT INTO order_lines
                   (id, tenant_id, order_id, product_variant_id, name_snapshot, sku_snapshot,
                    quantity, unit_price, gross_amount, discount_amount, base_amount,
                    tax_amount, total_amount, currency_code)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
                 RETURNING ${LINE_SELECT}`,
                [
                  lineIds[index],
                  context.tenantId,
                  orderId,
                  source.productVariantId,
                  source.nameSnapshot,
                  source.skuSnapshot,
                  source.quantity,
                  breakdown.unitPrice.amountMinor.toString(),
                  breakdown.gross.amountMinor.toString(),
                  breakdown.discount.amountMinor.toString(),
                  breakdown.base.amountMinor.toString(),
                  breakdown.tax.amountMinor.toString(),
                  breakdown.total.amountMinor.toString(),
                  breakdown.total.currencyCode,
                ],
              ),
            )[0]!;
            persistedLines.push(line);
          }
          return orderFromRow(inserted, persistedLines);
        },
      );
    } catch (error: unknown) {
      if (isUniqueViolation(error)) throw new ConflictError({ entity: 'order' });
      throw error;
    }
  }

  public async transition(id: string, value: unknown): Promise<Order> {
    requirePermission(getRequestContext(), WRITE_ORDERS);
    const orderId = assertUlid(id);
    const record = recordFrom(value, 'body');
    const event = eventFrom(record.event);
    const expectedVersion =
      record.expected_version === undefined
        ? undefined
        : Number(bigintFrom(record.expected_version, 'expected_version', false));
    if (expectedVersion !== undefined && !Number.isSafeInteger(expectedVersion)) {
      throw validation('expected_version', 'out_of_range');
    }
    const reason =
      record.reason === undefined || record.reason === null
        ? null
        : requiredText(record.reason, 'reason', 500);
    const context = getRequestContext();

    return this.audited.execute(
      WRITE_ORDERS,
      { action: `order.${event}`, targetType: 'order', targetId: orderId },
      async (client) => {
        const current = rowsFrom<OrderRow>(
          await client.query(
            `SELECT ${ORDER_SELECT} FROM orders
             WHERE id = $1 AND deleted_at IS NULL
             FOR UPDATE`,
            [orderId],
          ),
        )[0];
        if (current === undefined) throw new NotFoundError();
        if (expectedVersion !== undefined && current.version !== expectedVersion) {
          throw new ConflictError({
            entity: 'order',
            reason: 'stale_version',
            expected: expectedVersion,
            actual: current.version,
          });
        }
        const outcome = fireTransition(
          ORDER_STATE_MACHINE,
          stateFrom(current.status),
          event,
          undefined,
        );
        if (!outcome.ok) throw outcome.error;
        const updated = rowsFrom<OrderRow>(
          await client.query(
            `UPDATE orders
             SET status = $2, version = version + 1, updated_at = CURRENT_TIMESTAMP
             WHERE id = $1 AND version = $3 AND deleted_at IS NULL
             RETURNING ${ORDER_SELECT}`,
            [orderId, outcome.value.to, current.version],
          ),
        )[0];
        if (updated === undefined) {
          throw new ConflictError({ entity: 'order', reason: 'stale_version' });
        }
        await client.query(
          `INSERT INTO order_state_transitions
             (id, tenant_id, order_id, from_status, to_status, event, actor_id, reason)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            this.createId(),
            context.tenantId,
            orderId,
            outcome.value.from,
            outcome.value.to,
            outcome.value.event,
            context.userId,
            reason,
          ],
        );
        return orderFromRow(updated, await this.findLines(client, orderId));
      },
    );
  }

  private decodeCursor(cursor: Cursor | undefined): Ulid | undefined {
    if (cursor === undefined) return undefined;
    const decoded = decodeCursor(cursor, this.cursorSecret);
    if (!decoded.ok) throw decoded.error;
    return decoded.value;
  }

  private async findRequired(client: SqlClient, orderId: Ulid): Promise<Order> {
    const row = rowsFrom<OrderRow>(
      await client.query(
        `SELECT ${ORDER_SELECT} FROM orders WHERE id = $1 AND deleted_at IS NULL`,
        [orderId],
      ),
    )[0];
    if (row === undefined) throw new NotFoundError();
    return orderFromRow(row, await this.findLines(client, orderId));
  }

  private async findLines(client: SqlClient, orderId: Ulid): Promise<readonly OrderLineRow[]> {
    return rowsFrom<OrderLineRow>(
      await client.query(
        `SELECT ${LINE_SELECT}
         FROM order_lines
         WHERE order_id = $1 AND deleted_at IS NULL
         ORDER BY created_at, id`,
        [orderId],
      ),
    );
  }
}
