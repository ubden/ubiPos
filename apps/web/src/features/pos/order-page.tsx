import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useMemo } from 'react';
import type { OrderType } from '@ubipos/core';
import type { OrderSeed } from '../../lib/order-queue.ts';
import { useFloor } from '../floor/use-floor.ts';
import { OrderScreen } from './order-screen.tsx';

export default function OrderPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const { table, guests, type, pay, from } = useSearch({ strict: false }) as { table?: string; guests?: number; type?: OrderType; pay?: number; from?: string };
  const tableName = useFloor().data?.tables.find((x) => x.id === table)?.name;
  const go = useNavigate();
  const seed = useMemo<OrderSeed | undefined>(() => (table || type ? { id, type: type ?? 'dine_in', ...(table ? { tableId: table } : {}), ...(tableName ? { tableName } : {}), guests: Number(guests ?? 0) } : undefined), [id, table, tableName, type, guests]);
  const home = () => void go({ to: (from === 'delivery' ? '/delivery' : '/floor') as '/floor' });
  return <OrderScreen key={id} id={id} seed={seed} payNow={!!pay} onExit={home} onPaid={home} />;
}
