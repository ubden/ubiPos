import type { CustomerSummary } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import { UserPlus, UserRound } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useDebounced } from '../../lib/hooks.ts';
import { useCan } from '../../lib/session.ts';
import { Badge, Button, Empty, Field, Input, Loading, Modal, SearchInput } from '../../ui/index.ts';

/** Ad veya telefonla müşteri seçimi; yoksa aynı pencerede yeni kayıt. */
export function CustomerPicker({ title, onClose, onPick, accountOnly }: { title: string; onClose: () => void; onPick: (c: { id: string; name: string }) => void; accountOnly?: boolean }) {
  const { t } = useTranslation('customers');
  const f = useFormat();
  const canAdd = useCan('customers.manage');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const needle = useDebounced(q.trim(), 180);
  const { data } = useQuery({ queryKey: ['customers', 'search', needle], queryFn: () => api.get<CustomerSummary[]>(`/customers?q=${encodeURIComponent(needle)}`), placeholderData: (old) => old });
  const create = useCommand(async () => {
    const id = newId();
    await api.put(`/customers/${id}`, { name: name.trim(), phones: phone.trim() ? [phone.trim()] : [], ...(accountOnly ? { creditLimit: 0 } : {}) });
    return { id, name: name.trim() };
  }, { onDone: onPick, refresh: [['customers']] });
  const list = data?.filter((c) => !c.blocked && (!accountOnly || c.creditLimit !== null)) ?? [];
  if (adding) {
    return (
      <Modal open onClose={onClose} title={t('new')} size="sm" footer={<Button tone="primary" size="lg" block disabled={!name.trim()} busy={create.isPending} onClick={() => create.mutate()}>{t('common:save')}</Button>}>
        <div className="space-y-4"><Field label={t('common:name')}><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field><Field label={t('phone')}><Input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field></div>
      </Modal>
    );
  }
  return (
    <Modal open onClose={onClose} title={title} size="md" bare footer={canAdd && !accountOnly ? <Button icon={UserPlus} size="lg" block onClick={() => { setAdding(true); if (/^[\d\s+()-]{4,}$/.test(q)) setPhone(q); else setName(q); }}>{t('new')}</Button> : undefined}>
      <div className="sticky top-0 z-10 bg-card p-4 pb-3"><SearchInput autoFocus value={q} onChange={setQ} placeholder={t('search')} /></div>
      {!data ? <Loading /> : list.length ? (
        <ul className="px-2 pb-3">{list.map((c) => <li key={c.id}><button type="button" onClick={() => onPick(c)} className="flex min-h-14 w-full items-center gap-3 rounded-ctl px-3 py-2 text-left hover:bg-sunk"><UserRound aria-hidden className="size-6 shrink-0 text-muted" /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{c.name}{c.company ? <span className="font-normal text-muted">, {c.company}</span> : null}</span><span className="num block text-[15px] text-muted">{c.phone}</span></span>{c.balance ? <Badge hue="amber"><span className="num">{f.money(c.balance)}</span></Badge> : null}</button></li>)}</ul>
      ) : <Empty icon={UserRound} title={accountOnly ? t('noAccounts') : t('noneFound')} {...(accountOnly ? { body: t('noAccountsBody') } : {})} />}
    </Modal>
  );
}
