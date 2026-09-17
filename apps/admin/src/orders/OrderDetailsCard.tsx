import React from 'react';
import type { OrderDto } from './types.js';

export interface OrderDetailsCardProps {
  order: OrderDto;
  onBack?: (() => void) | undefined;
  className?: string | undefined;
}

export function OrderDetailsCard(_props: OrderDetailsCardProps): React.JSX.Element {
  throw new Error('Not implemented');
}
