import { BASE_MOCK_DASHBOARD_DATA } from '../dashboard/dashboard-service.js';
import type { OrderDto, OrderItemDto } from './types.js';

const DEMO_ITEMS_BY_ORDER_ID: Record<string, OrderItemDto[]> = {
  'ord-1562': [
    {
      id: 'item-1562-1',
      name: 'Сет «Филадельфия»',
      quantity: 1,
      priceMinor: '189000',
      totalMinor: '189000',
    },
    {
      id: 'item-1562-2',
      name: 'Морс клюквенный 0.5л',
      quantity: 2,
      priceMinor: '22500',
      totalMinor: '45000',
    },
  ],
  'ord-1561': [
    {
      id: 'item-1561-1',
      name: 'Пицца «Пепперони» 30см',
      quantity: 1,
      priceMinor: '89000',
      totalMinor: '89000',
    },
    {
      id: 'item-1561-2',
      name: 'Соус сырный',
      quantity: 2,
      priceMinor: '11500',
      totalMinor: '23000',
    },
  ],
  'ord-1560': [
    {
      id: 'item-1560-1',
      name: 'Ролл «Калифорния»',
      quantity: 2,
      priceMinor: '69500',
      totalMinor: '139000',
    },
    {
      id: 'item-1560-2',
      name: 'Суп «Том Ям»',
      quantity: 1,
      priceMinor: '50000',
      totalMinor: '50000',
    },
  ],
  'ord-1559': [
    {
      id: 'item-1559-1',
      name: 'Сет «Запеченный»',
      quantity: 1,
      priceMinor: '210000',
      totalMinor: '210000',
    },
    {
      id: 'item-1559-2',
      name: 'Чай зеленый 0.5л',
      quantity: 2,
      priceMinor: '23000',
      totalMinor: '46000',
    },
  ],
  'ord-1558': [
    {
      id: 'item-1558-1',
      name: 'Вок с курицей',
      quantity: 1,
      priceMinor: '68000',
      totalMinor: '68000',
    },
    {
      id: 'item-1558-2',
      name: 'Лимонад цитрусовый',
      quantity: 1,
      priceMinor: '30000',
      totalMinor: '30000',
    },
  ],
};

export function createDemoOrders(): OrderDto[] {
  return BASE_MOCK_DASHBOARD_DATA.recentOrders.map((ro) => {
    const items = (DEMO_ITEMS_BY_ORDER_ID[ro.id] ?? []).map((it) => ({ ...it }));
    const dateStr = `2026-09-04 ${ro.time}`;
    const isoDate = `2026-09-04T${ro.time}:00.000Z`;

    return {
      id: ro.id,
      orderNumber: ro.orderNumber,
      customerName: ro.customerName,
      date: dateStr,
      createdAt: isoDate,
      status: ro.status,
      amount: { ...ro.amount },
      fulfillment: ro.fulfillment,
      items,
    };
  });
}

export const DEFAULT_DEMO_ORDERS: OrderDto[] = createDemoOrders();
