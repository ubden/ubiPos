/** Sipariş, mutfak ve ödeme ayrı eksenlerdir; biri diğerinin yerine kullanılmaz. */
export const ORDER_STATUSES = ['open', 'closed', 'cancelled', 'merged'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_TYPES = ['dine_in', 'takeaway', 'delivery', 'quick'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

export const TICKET_STATUSES = ['held', 'new', 'preparing', 'ready', 'served', 'cancelled'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

const TICKET_NEXT: Record<TicketStatus, readonly TicketStatus[]> = {
  held: ['new', 'cancelled'],
  new: ['preparing', 'ready', 'cancelled'],
  preparing: ['new', 'ready', 'cancelled'],
  ready: ['preparing', 'served', 'cancelled'],
  served: ['ready'],
  cancelled: [],
};
export const canMoveTicket = (from: TicketStatus, to: TicketStatus): boolean => TICKET_NEXT[from].includes(to);

export const BILL_STATUSES = ['open', 'paid', 'refunded', 'void'] as const;
export type BillStatus = (typeof BILL_STATUSES)[number];

export const DELIVERY_STATUSES = ['new', 'preparing', 'ready', 'on_way', 'delivered', 'returned'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];
const DELIVERY_NEXT: Record<DeliveryStatus, readonly DeliveryStatus[]> = {
  new: ['preparing', 'ready', 'on_way', 'returned'],
  preparing: ['new', 'ready', 'on_way', 'returned'],
  ready: ['new', 'preparing', 'on_way', 'delivered', 'returned'],
  // Geri alınan sipariş yola çıkmadan önceki hâline döner.
  on_way: ['new', 'preparing', 'ready', 'delivered', 'returned'],
  delivered: ['ready', 'on_way'],
  returned: ['ready', 'on_way'],
};
export const canMoveDelivery = (from: DeliveryStatus, to: DeliveryStatus): boolean => DELIVERY_NEXT[from].includes(to);

export const RESERVATION_STATUSES = ['requested', 'confirmed', 'seated', 'completed', 'cancelled', 'no_show'] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];
const RESERVATION_NEXT: Record<ReservationStatus, readonly ReservationStatus[]> = {
  requested: ['confirmed', 'seated', 'cancelled'],
  confirmed: ['seated', 'cancelled', 'no_show', 'requested'],
  seated: ['completed', 'confirmed'],
  completed: ['seated'],
  cancelled: ['confirmed'],
  no_show: ['confirmed', 'seated'],
};
export const canMoveReservation = (a: ReservationStatus, b: ReservationStatus): boolean => RESERVATION_NEXT[a].includes(b);

/** Masa kutusunun rengi; açık siparişten türetilir, ayrıca saklanmaz. */
export type TableState = 'free' | 'occupied' | 'ready' | 'bill' | 'reserved' | 'attention';
