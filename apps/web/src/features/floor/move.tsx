import type { OrderView, TableView } from '@ubipos/contracts';
import { useTranslation } from 'react-i18next';
import { ApiError, api } from '../../lib/api.ts';
import { showError, toast } from '../../lib/toast.ts';
import { confirm } from '../../ui/index.ts';

/** Masayı veya seçili satırları taşır; hedef doluysa birleştirmeden önce sorar. */
export function useMoveTable(onDone: (order: OrderView) => void) {
  const { t } = useTranslation('floor');
  const run = async (orderId: string, target: TableView, lines?: { id: string; qty?: number }[], ifOccupied: 'ask' | 'merge' = 'ask'): Promise<void> => {
    try {
      const r = await api.post<OrderView>(`/orders/${orderId}/move`, { tableId: target.id, ...(lines ? { lines } : {}), ifOccupied });
      toast(t('moved', { table: target.name }));
      onDone(r);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'TABLE_OCCUPIED') {
        if (await confirm(t('mergeTitle', { table: target.name }), { body: t('mergeBody'), yes: t('merge'), tone: 'primary' })) return run(orderId, target, lines, 'merge');
        return;
      }
      showError(e);
    }
  };
  return (orderId: string, target: TableView, lines?: { id: string; qty?: number }[]) => void run(orderId, target, lines);
}
