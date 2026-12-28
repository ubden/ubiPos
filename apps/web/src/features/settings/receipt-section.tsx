import type { ReceiptSettings } from '@qr/contracts';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { SaveBar, useDraft } from '../../lib/draft.tsx';
import { useDebounced } from '../../lib/hooks.ts';
import { useSettings } from '../../lib/session.ts';
import { Field, Input, Loading, Switch, Textarea } from '../../ui/index.ts';
import { Group, Two } from './parts.tsx';

export default function ReceiptSection() {
  const { t } = useTranslation('settings');
  const { receipt, venue } = useSettings();
  const d = useDraft<ReceiptSettings>(receipt, (v) => api.put('/settings/receipt', v));
  const v = d.value;
  const shown = useDebounced(v, 350);
  const { data } = useQuery({ queryKey: ['settings', 'receipt-preview', shown, venue], queryFn: () => api.post<{ image: string }>('/settings/receipt/preview', { receipt: shown, venue }), placeholderData: (x) => x, staleTime: 60_000 });
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1fr_300px]">
      <div>
        <Group title={t('receipt.texts')}>
          <Field label={t('receipt.header')} hint={t('receipt.headerHint')}><Textarea rows={2} maxLength={400} value={v.header} onChange={(e) => d.patch({ header: e.target.value })} /></Field>
          <Field label={t('receipt.footer')} hint={t('receipt.footerHint')}><Textarea rows={2} maxLength={400} value={v.footer} onChange={(e) => d.patch({ footer: e.target.value })} /></Field>
        </Group>
        <Group title={t('receipt.content')}>
          <div>
            <Switch label={t('receipt.logo')} checked={v.showLogo} onChange={(showLogo) => d.patch({ showLogo })} {...(venue.logoId ? {} : { hint: t('receipt.logoMissing') })} />
            <Switch label={t('receipt.waiter')} checked={v.showWaiter} onChange={(showWaiter) => d.patch({ showWaiter })} />
            <Switch label={t('receipt.preBill')} hint={t('receipt.preBillHint')} checked={v.printPreBill} onChange={(printPreBill) => d.patch({ printPreBill })} />
          </div>
        </Group>
        <Group title={t('receipt.wifi')} hint={t('receipt.wifiHint')}>
          <Two>
            <Field label={t('receipt.wifiName')}><Input value={v.wifiName} maxLength={60} onChange={(e) => d.patch({ wifiName: e.target.value })} /></Field>
            <Field label={t('receipt.wifiPassword')}><Input value={v.wifiPassword} maxLength={60} autoComplete="off" onChange={(e) => d.patch({ wifiPassword: e.target.value })} /></Field>
          </Two>
        </Group>
        <SaveBar draft={d} />
      </div>
      <div className="rounded-card bg-sunk p-4 lg:sticky lg:top-0">
        <p className="mb-3 text-center text-sm font-semibold text-muted">{t('receipt.preview')}</p>
        {data ? <img src={data.image} alt={t('receipt.preview')} className="mx-auto w-full max-w-[290px] bg-white shadow-tile" /> : <Loading />}
      </div>
    </div>
  );
}
