import type { TableView } from '@ubipos/contracts';
import clsx from 'clsx';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormat } from '../../lib/format.ts';
import { useNow } from '../../lib/hooks.ts';
import { Button, Chip, Loading, Modal } from '../../ui/index.ts';
import { CardTable } from './table-tile.tsx';
import { joinedNames, useFloor } from './use-floor.ts';

/** Taşıma, birleştirme ve rezervasyonda ortak masa seçimi. */
export function TablePicker({ title, onClose, onPick, multi, exclude = [], selected = [], filter }: { title: string; onClose: () => void; onPick: (tables: TableView[]) => void; multi?: boolean; exclude?: string[]; selected?: string[]; filter?: (t: TableView) => boolean }) {
  const { t } = useTranslation('floor');
  const { data } = useFloor();
  const f = useFormat();
  const now = useNow();
  const [area, setArea] = useState<string | null>(null);
  const [ids, setIds] = useState<string[]>(selected);
  const list = data?.tables.filter((x) => !exclude.includes(x.id) && (!area || x.areaId === area) && (!filter || filter(x))) ?? [];
  const tap = (x: TableView) => (multi ? setIds(ids.includes(x.id) ? ids.filter((i) => i !== x.id) : [...ids, x.id]) : onPick([x]));
  return (
    <Modal open onClose={onClose} title={title} size="lg" footer={multi ? <Button tone="primary" size="lg" disabled={!ids.length} onClick={() => onPick(data?.tables.filter((x) => ids.includes(x.id)) ?? [])}>{t('common:ok')}{ids.length ? ` (${ids.length})` : ''}</Button> : undefined}>
      {!data ? <Loading /> : (
        <>
          {data.areas.length > 1 ? <div className="no-bar mb-4 flex gap-2 overflow-x-auto"><Chip on={!area} onClick={() => setArea(null)}>{t('common:all')}</Chip>{data.areas.map((a) => <Chip key={a.id} on={area === a.id} onClick={() => setArea(a.id)}>{a.name}</Chip>)}</div> : null}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2.5">
            {list.map((x) => <div key={x.id} className={clsx('grid rounded-card', ids.includes(x.id) && 'ring-4 ring-primary-text')}><CardTable t={x} f={f} now={now} joined={joinedNames(x.id, data.tables)} handlers={{ onClick: () => tap(x), 'aria-pressed': multi ? ids.includes(x.id) : undefined }} /></div>)}
          </div>
        </>
      )}
    </Modal>
  );
}
export function GuestsModal({ title, value = 0, onClose, onPick }: { title: string; value?: number; onClose: () => void; onPick: (n: number) => void }) {
  const { t } = useTranslation('floor');
  const [more, setMore] = useState(0);
  return (
    <Modal open onClose={onClose} title={title} subtitle={t('guests')} size="sm">
      <div className="grid grid-cols-4 gap-2.5">{Array.from({ length: 12 }, (_, i) => more + i + 1).map((n) => <button key={n} type="button" onClick={() => onPick(n)} className={clsx('num h-16 rounded-ctl text-2xl font-bold', n === value ? 'bg-primary text-white' : 'bg-sunk hover:bg-line')}>{n}</button>)}</div>
      <div className="mt-3 flex justify-between"><Button tone="ghost" onClick={() => onPick(0)}>{t('skipGuests')}</Button><Button tone="ghost" onClick={() => setMore(more ? 0 : 12)}>{more ? '1–12' : '13–24'}</Button></div>
    </Modal>
  );
}
