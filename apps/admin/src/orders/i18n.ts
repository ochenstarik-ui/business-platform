import { i18n } from '@krona/config/i18n';

export const ordersRu = {
  title: 'Заказы',
  subtitle: 'Управление заказами и продажами',
  columns: {
    number: 'Номер',
    customer: 'Покупатель',
    date: 'Дата',
    status: 'Состояние',
    amount: 'Сумма',
  },
  details: {
    backToList: 'Назад к списку',
    title: 'Заказ',
    items: 'Позиции заказа',
    item: 'Наименование',
    quantity: 'Количество',
    price: 'Цена',
    total: 'Сумма',
    grandTotal: 'Итого',
  },
  empty: {
    title: 'Нет заказов',
    description: 'Список заказов пуст',
  },
  error: {
    title: 'Ошибка загрузки заказов',
    retry: 'Повторить попытку',
  },
  status: {
    inTransit: 'В пути',
    ready: 'Готов',
    cooking: 'На кухне',
    assembly: 'В сборке',
    paid: 'Оплачен',
  },
  fulfillment: {
    delivery: 'Доставка',
    pickup: 'Самовывоз',
    dineIn: 'В зале',
  },
  search: {
    label: 'Поиск по заказам',
    placeholder: 'Поиск по номеру или покупателю...',
  },
  pagination: {
    loadMore: 'Загрузить ещё',
    loadingMore: 'Загрузка...',
  },
};

export const ordersEn = {
  title: 'Orders',
  subtitle: 'Order and sales management',
  columns: {
    number: 'Number',
    customer: 'Customer',
    date: 'Date',
    status: 'Status',
    amount: 'Amount',
  },
  details: {
    backToList: 'Back to list',
    title: 'Order',
    items: 'Order items',
    item: 'Item',
    quantity: 'Quantity',
    price: 'Price',
    total: 'Total',
    grandTotal: 'Grand Total',
  },
  empty: {
    title: 'No orders',
    description: 'Order list is empty',
  },
  error: {
    title: 'Error loading orders',
    retry: 'Retry',
  },
  status: {
    inTransit: 'In transit',
    ready: 'Ready',
    cooking: 'Cooking',
    assembly: 'Assembly',
    paid: 'Paid',
  },
  fulfillment: {
    delivery: 'Delivery',
    pickup: 'Pickup',
    dineIn: 'Dine-in',
  },
  search: {
    label: 'Search orders',
    placeholder: 'Search by number or customer...',
  },
  pagination: {
    loadMore: 'Load more',
    loadingMore: 'Loading...',
  },
};

i18n.addResourceBundle('ru', 'orders', ordersRu, true, true);
i18n.addResourceBundle('en', 'orders', ordersEn, true, true);

