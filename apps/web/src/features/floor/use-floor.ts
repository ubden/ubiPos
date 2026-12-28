import type { FloorView, OrderSummary, TableView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.ts';

export const floorQuery = { queryKey: ['floor'], queryFn: () => api.get<FloorView>('/floor'), staleTime: 10_000 };
export const useFloor = () => useQuery(floorQuery);
export const openOrdersQuery = { queryKey: ['orders', 'open'], queryFn: () => api.get<OrderSummary[]>('/orders/open'), staleTime: 10_000 };
/** Dolu masanın adisyonu veya boş masa için henüz oluşmamış adisyon adresi. */
export function orderLink(t: TableView, all: TableView[], guests = 0) {
  const root = t.joinedToId ? (all.find((x) => x.id === t.joinedToId) ?? t) : t;
  return root.order ? { to: '/order/$id' as const, params: { id: root.order.id } } : { to: '/order/$id' as const, params: { id: newId() }, search: { table: root.id, ...(guests ? { guests } : {}) } as never };
}
export const joinedNames = (id: string, all: TableView[]) => all.filter((t) => t.joinedToId === id).map((t) => t.name);
