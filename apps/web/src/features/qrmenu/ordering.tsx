import { useTranslation } from 'react-i18next';
import { Notice, Switch } from '../../ui/index.ts';
import type { Tab } from './draft.ts';

export function Ordering({ d, set }: Tab) {
  const { t } = useTranslation('qrmenu');
  return (
    <div className="grid gap-7">
      <section>
        <h2 className="mb-1 text-lg font-bold">{t('order.title')}</h2>
        <Switch checked={d.ordering} onChange={(ordering) => set({ ordering, ...(ordering ? {} : { autoSend: false }) })} label={t('order.on')} hint={t('order.onHint')} />
        <Switch checked={d.autoSend} disabled={!d.ordering} onChange={(autoSend) => set({ autoSend })} label={t('order.auto')} hint={t('order.autoHint')} />
        {d.autoSend ? <div className="mt-2"><Notice hue="amber">{t('order.autoRisk')}</Notice></div> : null}
      </section>
      <section>
        <h2 className="mb-1 text-lg font-bold">{t('call.title')}</h2>
        <Switch checked={d.calls} onChange={(calls) => set({ calls })} label={t('call.waiter')} />
        <Switch checked={d.billRequests} onChange={(billRequests) => set({ billRequests })} label={t('call.bill')} hint={t('call.billHint')} />
      </section>
      <p className="text-sm text-pretty text-muted">{t('order.tableOnly')}</p>
    </div>
  );
}
