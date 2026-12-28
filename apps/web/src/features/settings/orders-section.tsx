import type { OrderSettings } from '@ubipos/contracts';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { SaveBar, useDraft } from '../../lib/draft.tsx';
import { useSettings } from '../../lib/session.ts';
import { Field, IconButton, Input, Select, Switch } from '../../ui/index.ts';
import { StaySection } from '../reservations/stay-settings.tsx';
import { Group } from './parts.tsx';

function Reasons({ label, list, onChange }: { label: string; list: string[]; onChange: (v: string[]) => void }) {
  const { t } = useTranslation('settings');
  const [text, setText] = useState('');
  const add = () => {
    const v = text.trim();
    if (v && !list.includes(v) && list.length < 20) onChange([...list, v]);
    setText('');
  };
  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold">{label}</p>
      {list.length ? <ul className="mb-2 flex flex-wrap gap-2">{list.map((r) => <li key={r} className="flex h-11 items-center rounded-ctl bg-sunk pl-3.5 font-medium">{r}<IconButton icon={X} label={t('orders.removeReason', { reason: r })} onClick={() => onChange(list.filter((x) => x !== r))} /></li>)}</ul> : null}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}><Input value={text} maxLength={80} aria-label={t('orders.newReason')} placeholder={t('orders.newReason')} onChange={(e) => setText(e.target.value)} /><IconButton type="submit" icon={Plus} label={t('common:add')} tone="soft" disabled={!text.trim()} onClick={add} /></form>
    </div>
  );
}
export default function OrdersSection() {
  const { t } = useTranslation('settings');
  const { orders } = useSettings();
  const d = useDraft<OrderSettings>(orders, (v) => api.put('/settings/orders', v));
  const v = d.value;
  return (
    <>
      <Group title={t('orders.taking')}>
        <div>
          <Switch label={t('orders.tilePhotos')} hint={t('orders.tilePhotosHint')} checked={v.tilePhotos} onChange={(tilePhotos) => d.patch({ tilePhotos })} />
          <Switch label={t('orders.askGuests')} hint={t('orders.askGuestsHint')} checked={v.askGuests} onChange={(askGuests) => d.patch({ askGuests })} />
          <Switch label={t('orders.courses')} hint={t('orders.coursesHint')} checked={v.courses} onChange={(courses) => d.patch({ courses })} />
          <Switch label={t('orders.lockTable')} hint={t('orders.lockTableHint')} checked={v.lockTableToWaiter} onChange={(lockTableToWaiter) => d.patch({ lockTableToWaiter })} />
        </div>
        <Field label={t('orders.autoLock')} hint={t('orders.autoLockHint')} className="max-w-sm">
          <Select value={String(v.autoLockMinutes)} onChange={(x) => d.patch({ autoLockMinutes: Number(x) })} options={[0, 1, 2, 5, 10, 30].map((n) => ({ value: String(n), label: n ? t('common:unit.min', { n }) : t('orders.never') }))} />
        </Field>
      </Group>
      <StaySection value={v.stay} onChange={(stay) => d.patch({ stay })} />
      <Group title={t('orders.reasons')} hint={t('orders.reasonsHint')}>
        <Reasons label={t('orders.voidReasons')} list={v.voidReasons} onChange={(voidReasons) => d.patch({ voidReasons })} />
        <Reasons label={t('orders.compReasons')} list={v.compReasons} onChange={(compReasons) => d.patch({ compReasons })} />
      </Group>
      <SaveBar draft={d} />
    </>
  );
}
