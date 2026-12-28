import type { CustomerInput, CustomerSummary, CustomerView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Download, HandCoins, MapPin, Pencil, Phone, Plus, Trash2, UserPlus, UserRound, X } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useDebounced, useWide } from '../../lib/hooks.ts';
import { useCan } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Badge, Button, Card, Chip, confirm, DataTable, Empty, Field, IconButton, Input, Loading, Modal, MoneyInput, NumberInput, PageHeader, SearchInput, Segmented, Switch, Textarea } from '../../ui/index.ts';
import { METHOD_ICON, useMethods } from '../pos/pay.tsx';

type Address = CustomerView['addresses'][number];
interface Form { name: string; company: string; taxNumber: string; taxOffice: string; email: string; note: string; phones: string[]; addresses: Address[]; account: boolean; creditLimit: number; discount: number; blocked: boolean; marketingConsent: boolean }
const formOf = (c: CustomerView | null, name: string): Form => ({
  name: c?.name ?? name, company: c?.company ?? '', taxNumber: c?.taxNumber ?? '', taxOffice: c?.taxOffice ?? '', email: c?.email ?? '', note: c?.note ?? '', phones: c?.phones.length ? c.phones : [''], addresses: c?.addresses ?? [],
  account: (c?.creditLimit ?? null) !== null, creditLimit: c?.creditLimit ?? 0, discount: (c?.discountBp ?? 0) / 100, blocked: c?.blocked ?? false, marketingConsent: !!c?.marketingConsentAt,
});
const bodyOf = ({ account, creditLimit, discount, ...f }: Form): CustomerInput => ({
  ...f, name: f.name.trim(), phones: f.phones.map((p) => p.trim()).filter(Boolean), addresses: f.addresses.filter((a) => a.text.trim()), creditLimit: account ? creditLimit : null, discountBp: Math.round(discount * 100),
});

export function CustomerForm({ customer, name = '', onClose, onSaved }: { customer: CustomerView | null; name?: string; onClose: () => void; onSaved: (id: string) => void }) {
  const { t } = useTranslation('customers');
  const [id] = useState(() => customer?.id ?? newId());
  const [f, set] = useState(() => formOf(customer, name));
  const patch = (p: Partial<Form>) => set((x) => ({ ...x, ...p }));
  const address = (i: number, p: Partial<Address>) => patch({ addresses: f.addresses.map((a, k) => (k === i ? { ...a, ...p } : p.isDefault ? { ...a, isDefault: false } : a)) });
  const canAccount = useCan('customers.account');
  const save = useCommand(() => api.put(`/customers/${id}`, bodyOf(f)), { refresh: [['customers']], onDone: () => onSaved(id) });
  return (
    <Modal open side onClose={onClose} title={customer ? customer.name : t('new')} footer={<Button tone="primary" size="lg" block disabled={!f.name.trim()} busy={save.isPending} onClick={() => save.mutate()}>{t('common:save')}</Button>}>
      <div className="space-y-5">
        <Field label={t('common:name')}><Input autoFocus={!customer} value={f.name} maxLength={120} onChange={(e) => patch({ name: e.target.value })} /></Field>
        <div>
          <p className="mb-1.5 text-sm font-semibold">{t('phone')}</p>
          <div className="space-y-2">{f.phones.map((p, i) => (
            <div key={i} className="flex gap-2"><Input type="tel" inputMode="tel" aria-label={t('phone')} value={p} onChange={(e) => patch({ phones: f.phones.map((x, k) => (k === i ? e.target.value : x)) })} />{f.phones.length > 1 ? <IconButton icon={X} label={t('common:delete')} onClick={() => patch({ phones: f.phones.filter((_, k) => k !== i) })} /> : null}</div>
          ))}</div>
          {f.phones.length < 6 ? <Button tone="ghost" size="sm" icon={Plus} className="mt-1 h-11" onClick={() => patch({ phones: [...f.phones, ''] })}>{t('addPhone')}</Button> : null}
        </div>
        <div>
          <p className="mb-1.5 text-sm font-semibold">{t('addresses')}</p>
          <div className="space-y-3">{f.addresses.map((a, i) => (
            <div key={a.id} className="space-y-2 rounded-card border border-line p-3">
              <div className="flex gap-2"><Input aria-label={t('addressLabel')} placeholder={t('addressLabel')} value={a.label} maxLength={40} onChange={(e) => address(i, { label: e.target.value })} /><IconButton icon={Trash2} label={t('common:delete')} onClick={() => patch({ addresses: f.addresses.filter((_, k) => k !== i) })} /></div>
              <Textarea rows={2} aria-label={t('address')} placeholder={t('address')} value={a.text} maxLength={400} onChange={(e) => address(i, { text: e.target.value })} />
              <Input aria-label={t('district')} placeholder={t('district')} value={a.district} maxLength={80} onChange={(e) => address(i, { district: e.target.value })} />
              <Input aria-label={t('directions')} placeholder={t('directions')} value={a.directions} maxLength={300} onChange={(e) => address(i, { directions: e.target.value })} />
              {f.addresses.length > 1 ? <Switch label={t('defaultAddress')} checked={a.isDefault} onChange={(isDefault) => address(i, { isDefault })} /> : null}
            </div>
          ))}</div>
          {f.addresses.length < 12 ? <Button tone="ghost" size="sm" icon={Plus} className="mt-1 h-11" onClick={() => patch({ addresses: [...f.addresses, { id: newId(), label: '', text: '', district: '', directions: '', isDefault: !f.addresses.length }] })}>{t('addAddress')}</Button> : null}
        </div>
        <Field label={t('common:note')}><Textarea rows={2} value={f.note} maxLength={500} onChange={(e) => patch({ note: e.target.value })} /></Field>
        {canAccount ? (
          <fieldset className="rounded-card border border-line p-4">
            <legend className="px-1 text-sm font-semibold">{t('account')}</legend>
            <Switch label={t('accountOn')} hint={t('accountHint')} checked={f.account} onChange={(account) => patch({ account })} />
            {f.account ? <Field label={t('limit')} hint={t('limitHint')} className="mt-3"><MoneyInput value={f.creditLimit} onChange={(v) => patch({ creditLimit: v ?? 0 })} /></Field> : null}
            <Field label={t('discount')} hint={t('discountHint')} className="mt-4 max-w-40"><NumberInput min={0} max={100} value={f.discount} onChange={(discount) => patch({ discount })} /></Field>
          </fieldset>
        ) : null}
        <details className="rounded-card border border-line p-4" open={!!f.company || !!f.taxNumber}>
          <summary className="cursor-pointer font-semibold">{t('invoice')}</summary>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label={t('company')} className="sm:col-span-2"><Input value={f.company} maxLength={200} onChange={(e) => patch({ company: e.target.value })} /></Field>
            <Field label={t('taxNumber')}><Input value={f.taxNumber} maxLength={40} onChange={(e) => patch({ taxNumber: e.target.value })} /></Field>
            <Field label={t('taxOffice')}><Input value={f.taxOffice} maxLength={80} onChange={(e) => patch({ taxOffice: e.target.value })} /></Field>
            <Field label={t('email')} className="sm:col-span-2"><Input type="email" value={f.email} maxLength={200} onChange={(e) => patch({ email: e.target.value })} /></Field>
          </div>
        </details>
        <div>
          <Switch label={t('consent')} hint={t('consentHint')} checked={f.marketingConsent} onChange={(marketingConsent) => patch({ marketingConsent })} />
          <Switch label={t('blocked')} hint={t('blockedHint')} checked={f.blocked} onChange={(blocked) => patch({ blocked })} />
        </div>
      </div>
    </Modal>
  );
}

function Collect({ customer, onClose }: { customer: CustomerView; onClose: () => void }) {
  const { t } = useTranslation('customers');
  const f = useFormat();
  const methods = useMethods().filter((m) => m.kind !== 'account');
  const [id] = useState(newId);
  const [amount, setAmount] = useState(Math.max(0, customer.balance));
  const run = useCommand((methodId: string) => api.post(`/customers/${customer.id}/collect`, { id, methodId, amount, note: '' }), { refresh: [['customers']], onDone: () => { toast(t('collected', { amount: f.money(amount) })); onClose(); } });
  return (
    <Modal open size="sm" onClose={onClose} title={t('collect')} subtitle={t('owes', { amount: f.money(customer.balance) })}>
      <Field label={t('amount')}><MoneyInput autoFocus value={amount} onChange={(v) => setAmount(v ?? 0)} /></Field>
      <p className="mt-5 mb-2 text-sm font-semibold">{t('collectWith')}</p>
      <div className="grid grid-cols-2 gap-2">{methods.map((m) => {
        const Icon = METHOD_ICON[m.kind];
        return <Button key={m.id} size="lg" icon={Icon} disabled={!amount} busy={run.isPending && run.variables === m.id} onClick={() => run.mutate(m.id)}>{m.name}</Button>;
      })}</div>
    </Modal>
  );
}

const Fact = ({ label, children, strong }: { label: string; children: ReactNode; strong?: boolean }) => <div><dt className="text-sm text-muted">{label}</dt><dd className={clsx('num text-xl font-bold', strong && 'text-coral-text')}>{children}</dd></div>;
function Detail({ id, onGone }: { id: string; onGone: () => void }) {
  const { t } = useTranslation('customers');
  const f = useFormat();
  const canManage = useCan('customers.manage');
  const canCollect = useCan('billing.pay');
  const { data: c } = useQuery({ queryKey: ['customers', 'view', id], queryFn: () => api.get<CustomerView>(`/customers/${id}`) });
  const [tab, setTab] = useState<'orders' | 'ledger'>('orders');
  const [dialog, setDialog] = useState<'edit' | 'collect' | null>(null);
  const erase = useCommand(() => api.del(`/customers/${id}`), { refresh: [['customers']], onDone: () => { toast(t('erased')); onGone(); } });
  if (!c) return <Loading />;
  const ask = async () => (await confirm(t('eraseAsk', { name: c.name }), { body: t('eraseBody'), yes: t('erase') })) && erase.mutate();
  const account = c.creditLimit !== null;
  return (
    <div className="space-y-5">
      <Card className="p-5">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1"><h2 className="text-[22px] font-extrabold break-words">{c.name}</h2>{c.company ? <p className="text-muted">{c.company}</p> : null}{c.blocked ? <Badge hue="coral" className="mt-1">{t('blocked')}</Badge> : null}</div>
          {canManage ? <Button icon={Pencil} onClick={() => setDialog('edit')}>{t('common:edit')}</Button> : null}
          {canCollect && account && c.balance > 0 ? <Button tone="primary" icon={HandCoins} onClick={() => setDialog('collect')}>{t('collect')}</Button> : null}
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Fact label={t('visits')}>{c.stats.orders}</Fact><Fact label={t('spent')}>{f.money(c.stats.total)}</Fact>
          {account ? <><Fact label={t('balance')} strong={c.balance > 0}>{f.money(c.balance)}</Fact><Fact label={t('limit')}>{c.creditLimit ? f.money(c.creditLimit) : t('noLimit')}</Fact></> : null}
        </dl>
        {c.phones.length || c.addresses.length || c.note ? (
          <ul className="mt-5 space-y-2 border-t border-line pt-4">
            {c.phones.map((p) => <li key={p}><a href={`tel:${p.replace(/[^\d+]/g, '')}`} className="num inline-flex min-h-11 items-center gap-3 font-semibold"><Phone aria-hidden className="size-5 text-muted" />{p}</a></li>)}
            {c.addresses.map((a) => <li key={a.id} className="flex gap-3"><MapPin aria-hidden className="mt-0.5 size-5 shrink-0 text-muted" /><span>{a.label ? <b>{a.label}: </b> : null}{[a.text, a.district].filter(Boolean).join(', ')}{a.directions ? <span className="block text-[15px] text-muted">{a.directions}</span> : null}</span></li>)}
            {c.note ? <li className="text-pretty text-muted">{c.note}</li> : null}
          </ul>
        ) : null}
      </Card>
      {account ? <Segmented label={t('history')} value={tab} onChange={setTab} options={[{ value: 'orders', label: t('orders') }, { value: 'ledger', label: t('ledger') }]} /> : <h3 className="text-lg font-bold">{t('orders')}</h3>}
      {tab === 'ledger' && account ? (
        c.ledger.length ? <DataTable head={[{ label: t('date') }, { label: t('entry') }, { label: t('amount'), right: true }]}>{c.ledger.map((l) => <tr key={l.id}><td className="num whitespace-nowrap">{f.dateTime(l.at)}</td><td>{t(`kind.${l.kind}`)}{l.note ? <span className="text-muted">, {l.note}</span> : null}</td><td className={clsx('num text-right font-semibold', l.amount < 0 && 'text-green-text')}>{f.money(l.amount)}</td></tr>)}</DataTable> : <Empty icon={HandCoins} title={t('noLedger')} />
      ) : c.orders.length ? <DataTable head={[{ label: t('date') }, { label: t('entry') }, { label: t('amount'), right: true }]}>{c.orders.map((o) => <tr key={o.id}><td className="num align-top whitespace-nowrap">{f.dateTime(o.openedAt)}</td><td>{t(`common:type.${o.type}`)}<span className="block text-muted">{o.items}</span></td><td className="num text-right align-top font-semibold">{f.money(o.total)}</td></tr>)}</DataTable> : <Empty icon={UserRound} title={t('noOrders')} />}
      {canManage ? <div className="flex flex-wrap gap-2 border-t border-line pt-4"><a href={`/api/customers/${id}/export`} download className="inline-flex h-11 items-center gap-2 rounded-ctl px-4 font-semibold hover:bg-sunk"><Download aria-hidden className="size-5" />{t('export')}</a><Button tone="ghost" icon={Trash2} className="text-coral-text" busy={erase.isPending} onClick={() => void ask()}>{t('erase')}</Button></div> : null}
      {dialog === 'edit' ? <CustomerForm customer={c} onClose={() => setDialog(null)} onSaved={() => setDialog(null)} /> : null}
      {dialog === 'collect' ? <Collect customer={c} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}

export default function CustomersPage() {
  const { t } = useTranslation('customers');
  const f = useFormat();
  const wide = useWide();
  const qc = useQueryClient();
  const canManage = useCan('customers.manage');
  const [q, setQ] = useState('');
  const [debtors, setDebtors] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const needle = useDebounced(q.trim(), 180);
  const { data } = useQuery({ queryKey: ['customers', 'search', needle, debtors], queryFn: () => api.get<CustomerSummary[]>(`/customers?q=${encodeURIComponent(needle)}${debtors ? '&debtors=1' : ''}`), placeholderData: (old) => old });
  const form = adding ? <CustomerForm customer={null} name={/^[\d\s+()-]{4,}$/.test(q) ? '' : q} onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); setQ(''); setOpen(id); void qc.invalidateQueries({ queryKey: ['customers'] }); }} /> : null;
  const total = data?.reduce((s, c) => s + Math.max(0, c.balance), 0) ?? 0;
  const list = (
    <div className={clsx('flex min-h-0 flex-col', wide ? 'w-[340px] shrink-0 border-r border-line' : 'flex-1')}>
      <div className="space-y-3 px-4 pb-3"><SearchInput value={q} onChange={setQ} placeholder={t('search')} /><div className="flex items-center gap-2"><Chip on={!debtors} onClick={() => setDebtors(false)}>{t('common:all')}</Chip><Chip on={debtors} onClick={() => setDebtors(true)}>{t('debtors')}</Chip>{debtors && total ? <span className="num ml-auto font-bold">{f.money(total)}</span> : null}</div></div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-6">
        {!data ? <Loading /> : data.length ? <ul>{data.map((c) => (
          <li key={c.id}><button type="button" aria-current={wide && c.id === open ? 'true' : undefined} onClick={() => setOpen(c.id)} className="flex min-h-15 w-full items-center gap-3 rounded-ctl px-3 py-2 text-left hover:bg-sunk aria-[current=true]:bg-primary-soft">
            <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{c.name}</span><span className="num block truncate text-[15px] text-muted">{c.phone ?? c.company}</span></span>
            {c.blocked ? <Badge hue="coral">{t('blocked')}</Badge> : null}{c.balance ? <Badge hue={c.balance > 0 ? 'amber' : 'green'}><span className="num">{f.money(c.balance)}</span></Badge> : null}
          </button></li>
        ))}</ul> : <Empty icon={UserRound} title={debtors ? t('noDebtors') : needle ? t('noneFound') : t('empty')} {...(needle || debtors ? {} : { body: t('emptyBody') })} />}
      </div>
    </div>
  );
  if (!wide && open) return <><PageHeader title={t('common:nav.customers')} back={() => setOpen(null)} /><div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8"><Detail key={open} id={open} onGone={() => setOpen(null)} /></div></>;
  return (
    <>
      <PageHeader title={t('common:nav.customers')}>{canManage ? <Button tone="primary" icon={UserPlus} onClick={() => setAdding(true)}>{t('new')}</Button> : null}</PageHeader>
      <div className="flex min-h-0 flex-1">
        {list}
        {wide ? <div className="min-w-0 flex-1 overflow-y-auto px-6 pb-8">{open ? <div className="mx-auto max-w-3xl"><Detail key={open} id={open} onGone={() => setOpen(null)} /></div> : <Empty icon={UserRound} title={t('pick')} />}</div> : null}
      </div>
      {form}
    </>
  );
}
