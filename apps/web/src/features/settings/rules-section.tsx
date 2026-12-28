import { type Rule, RULE_EXAMPLES, RULE_TRIGGERS, type RuleAction, type RulesView, type RuleTrigger, type RuleView, TRYABLE, triggerSpec, zRule } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import clsx from 'clsx';
import { BellRing, Check, FileText, type LucideIcon, Mail, PackageCheck, PackageX, Plus, Printer, Tag, Trash2 } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useCatalog } from '../../lib/catalog.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Chip, Field, IconButton, Input, Loading, Modal, MoneyInput, Notice, NumberInput, Select, Textarea, Toggle } from '../../ui/index.ts';
import { Rows, Two } from './parts.tsx';

const ICONS: Record<RuleAction, LucideIcon> = { notify: BellRing, email: Mail, print: Printer, report: FileText, sold_out: PackageX, reset_sold_out: PackageCheck, discount: Tag };
/** Haftanın günleri pazartesiden başlar. */
const DAYS = [1, 2, 3, 4, 5, 6, 0];
const save = (id: string, r: Rule) => api.put(`/rules/${id}`, r);

function useWords(data: RulesView | undefined) {
  const { t } = useTranslation('rules');
  const f = useFormat();
  return useMemo(() => {
    const week = new Intl.DateTimeFormat(f.locale, { weekday: 'short', timeZone: 'UTC' });
    const day = (d: number) => week.format(new Date(Date.UTC(2024, 0, 7 + d)));
    const when = (r: Rule) => [
      t(`when.${r.trigger}`, { minutes: r.when.minutes ?? 0, at: r.when.at ?? '', from: r.when.from ?? '', to: r.when.to ?? '' }),
      r.when.amount ? t('atLeast', { amount: f.money(r.when.amount) }) : '', r.when.days.length && r.when.days.length < 7 ? t('onDays', { days: DAYS.filter((d) => r.when.days.includes(d)).map(day).join(', ') }) : '',
    ].filter(Boolean).join(' · ');
    const how = (r: Rule) => {
      const who = r.how.roleIds.flatMap((id) => data?.roles.find((x) => x.id === id)?.name ?? []);
      return r.action === 'notify' ? t('done.notify', { who: who.join(', ') || t('everyone') }) : r.action === 'discount' ? t('done.discount', { rate: (r.how.bp ?? 0) / 100 }) : t(`do.${r.action}`);
    };
    return { day, when, how };
  }, [t, f, data]);
}

export default function RulesSection() {
  const { t } = useTranslation('rules');
  const f = useFormat();
  const { data } = useQuery({ queryKey: ['rules'], queryFn: () => api.get<RulesView>('/rules') });
  const words = useWords(data);
  const [open, setOpen] = useState<{ id: string; rule: Rule | null } | null>(null);
  const put = useCommand(({ id, rule }: { id: string; rule: Rule }) => save(id, rule), { refresh: [['rules']] });
  if (!data) return <Loading />;
  const strip = ({ id: _i, last: _l, ...r }: RuleView): Rule => r;
  const left = RULE_EXAMPLES.filter((e) => !data.rules.some((r) => r.trigger === e.rule.trigger && r.action === e.rule.action));
  const runs = data.runs.filter((x) => x.message).slice(0, 12);
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-3"><p className="min-w-0 flex-1 basis-60 text-[15px] text-pretty text-muted">{t('intro')}</p><Button tone="primary" icon={Plus} onClick={() => setOpen({ id: newId(), rule: null })}>{t('add')}</Button></div>
      {!data.mailReady && data.rules.some((r) => r.active && (r.action === 'email' || r.action === 'report')) ? <div className="mb-5"><Notice hue="amber" action={<MailLink />}>{t('mailOff')}</Notice></div> : null}
      {data.rules.length ? (
        <>
          <h2 className="mb-2 text-lg font-bold">{t('mine')}</h2>
          <Rows>
            {data.rules.map((r) => {
              const Icon = ICONS[r.action];
              return (
                <li key={r.id} className="flex items-center gap-3 pr-4">
                  <button type="button" onClick={() => setOpen({ id: r.id, rule: strip(r) })} className={clsx('flex min-h-16 min-w-0 flex-1 items-center gap-3.5 py-2.5 pl-4 text-left hover:bg-sunk', !r.active && 'opacity-60')}>
                    <Icon aria-hidden className="size-5 shrink-0 text-muted" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-pretty">{words.when(r)}</span>
                      <span className="block text-[15px] text-pretty text-muted">{words.how(r)}{r.last ? <> · {t('lastRun', { at: f.dateTime(r.last.at) })}</> : null}</span>
                      {r.last?.error ? <span className="block text-[15px] font-medium text-coral-text">{t(`error.${r.last.error}`)}</span> : null}
                    </span>
                  </button>
                  <Toggle label={t('on', { name: t(`title.${r.trigger}`) })} checked={r.active} onChange={(active) => put.mutate({ id: r.id, rule: { ...strip(r), active } })} />
                </li>
              );
            })}
          </Rows>
        </>
      ) : null}
      {left.length ? (
        <>
          <h2 className="text-lg font-bold">{t('examples')}</h2>
          <p className="mb-2 text-[15px] text-muted">{t('examplesHint')}</p>
          <Rows>
            {left.map((e) => (
              <li key={e.key}>
                <button type="button" disabled={put.isPending} className="flex min-h-14 w-full items-center gap-3.5 px-4 py-2 text-left hover:bg-sunk"
                  onClick={() => {
                    const id = newId();
                    const rule = zRule.parse(e.rule);
                    put.mutate({ id, rule }, { onSuccess: () => toast(t('added'), { action: { label: t('common:edit'), run: () => setOpen({ id, rule }) } }) });
                  }}>
                  <span className="min-w-0 flex-1 font-medium text-pretty">{t(`example.${e.key}`)}</span><Plus aria-hidden className="size-5 shrink-0 text-primary-text" />
                </button>
              </li>
            ))}
          </Rows>
        </>
      ) : null}
      {runs.length ? (
        <>
          <h2 className="mb-2 text-lg font-bold">{t('history')}</h2>
          <Rows>{runs.map((x) => <li key={x.id} className="flex min-h-12 flex-wrap items-baseline gap-x-4 px-4 py-2.5"><span className="num w-28 shrink-0 text-[15px] text-muted">{f.dateTime(x.at)}</span><span className="min-w-0 flex-1 basis-48">{x.message}{x.error ? <span className="block text-[15px] font-medium text-coral-text">{t(`error.${x.error}`)}</span> : null}</span></li>)}</Rows>
        </>
      ) : null}
      {open ? <Editor key={open.id} id={open.id} start={open.rule} data={data} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
const MailLink = () => {
  const { t } = useTranslation('rules');
  return <Link to={'/settings/mail' as never} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{t('mailOpen')}</Link>;
};

/** Olay seçilince makul değerlerle dolu bir kural hazırlanır; çoğu zaman yalnız Kaydet'e basmak yeter. */
function fresh(trigger: RuleTrigger): Rule {
  const s = triggerSpec(trigger);
  return {
    trigger, action: s.actions[0] as RuleAction, active: true,
    when: { days: [], categoryIds: [], ...(s.minutes ? { minutes: s.minutes } : {}), ...(s.clock ? { at: '09:00' } : {}), ...(s.range ? { from: '17:00', to: '19:00' } : {}) },
    how: { roleIds: [], emails: [], printerId: null, text: '', ...(trigger === 'happy_hour' ? { bp: 2000 } : {}) },
  };
}

function Editor({ id, start, data, onClose }: { id: string; start: Rule | null; data: RulesView; onClose: () => void }) {
  const { t } = useTranslation('rules');
  const [rule, set] = useState(start);
  const isNew = !data.rules.some((r) => r.id === id);
  const parsed = rule ? zRule.safeParse(rule) : null;
  const store = useCommand((r: Rule) => save(id, r), { refresh: [['rules']], onDone: onClose });
  const remove = useCommand(() => api.del(`/rules/${id}`), {
    refresh: [['rules']],
    onDone: () => {
      onClose();
      toast(t('deleted'), { action: { label: t('common:undo'), run: () => void (start && save(id, start)) } });
    },
  });
  const test = useCommand((r: Rule) => api.post<{ error: string | null }>('/rules/try', r), { onDone: ({ error }) => toast(error ? t(`error.${error}`) : t('tried'), { tone: error ? 'error' : 'ok' }) });
  const groups = Map.groupBy(RULE_TRIGGERS, (x) => triggerSpec(x).group);
  return (
    <Modal open side onClose={onClose} title={isNew ? t('new') : t('edit')}
      footer={rule ? (
        <>
          {isNew ? null : <IconButton icon={Trash2} label={t('common:delete')} className="mr-auto text-coral-text" onClick={() => remove.mutate()} />}
          {TRYABLE.includes(rule.action) ? <Button disabled={!parsed?.success} busy={test.isPending} onClick={() => parsed?.success && test.mutate(parsed.data)}>{t('try')}</Button> : null}
          <Button tone="primary" disabled={!parsed?.success} busy={store.isPending} onClick={() => parsed?.success && store.mutate(parsed.data)}>{t('common:save')}</Button>
        </>
      ) : undefined}>
      {rule ? <Form rule={rule} set={set} data={data} change={isNew ? () => set(null) : undefined} /> : (
        <div className="space-y-5">
          <h3 className="text-lg font-bold">{t('whenTitle')}</h3>
          {[...groups].map(([g, list]) => (
            <div key={g}>
              <p className="mb-1.5 text-sm font-semibold text-muted">{t(`group.${g}`)}</p>
              <ul className="divide-y divide-line overflow-hidden rounded-card border border-line">{list.map((x) => <li key={x}><button type="button" onClick={() => set(fresh(x))} className="min-h-12 w-full px-4 py-2 text-left font-medium hover:bg-sunk">{t(`title.${x}`)}</button></li>)}</ul>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

const toggled = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
function Form({ rule, set, data, change }: { rule: Rule; set: (r: Rule) => void; data: RulesView; change: (() => void) | undefined }) {
  const { t } = useTranslation('rules');
  const words = useWords(data);
  const catalog = useCatalog();
  const [emails, setEmails] = useState(rule.how.emails.join(', '));
  const spec = triggerSpec(rule.trigger);
  const when = (p: Partial<Rule['when']>) => set({ ...rule, when: { ...rule.when, ...p } });
  const how = (p: Partial<Rule['how']>) => set({ ...rule, how: { ...rule.how, ...p } });
  const tells = rule.action === 'notify' || rule.action === 'email' || rule.action === 'print';
  const pick = <T extends string | number>(label: string, hint: string, list: { id: T; name: ReactNode }[], on: T[], change: (v: T[]) => void) => (
    <fieldset><legend className="mb-1.5 text-sm font-semibold">{label}</legend><div className="flex flex-wrap gap-2">{list.map((x) => <Chip key={x.id} on={on.includes(x.id)} onClick={() => change(toggled(on, x.id))}>{x.name}</Chip>)}</div><p className="mt-1.5 text-sm text-muted">{hint}</p></fieldset>
  );
  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4"><h3 className="text-lg font-bold">{t(`title.${rule.trigger}`)}</h3>{change ? <button type="button" onClick={change} className="min-h-11 font-semibold text-primary-text">{t('back')}</button> : null}</div>
        {spec.minutes ? <Field label={t('minutes')} className="max-w-40"><NumberInput min={1} max={600} value={rule.when.minutes ?? spec.minutes} onChange={(minutes) => when({ minutes })} /></Field> : null}
        {spec.amount !== undefined ? <Field label={t('amount')} hint={t('amountHint')} className="max-w-60"><MoneyInput nullable value={rule.when.amount || null} onChange={(amount) => when({ amount: amount ?? 0 })} /></Field> : null}
        {spec.clock ? <Field label={t('at')} className="max-w-40"><Input type="time" className="num" value={rule.when.at ?? ''} onChange={(e) => when({ at: e.target.value })} /></Field> : null}
        {spec.range ? <Two><Field label={t('from')}><Input type="time" className="num" value={rule.when.from ?? ''} onChange={(e) => when({ from: e.target.value })} /></Field><Field label={t('to')}><Input type="time" className="num" value={rule.when.to ?? ''} onChange={(e) => when({ to: e.target.value })} /></Field></Two> : null}
        {spec.clock || spec.range ? pick(t('days'), t('daysHint'), DAYS.map((d) => ({ id: d, name: words.day(d) })), rule.when.days, (days) => when({ days })) : null}
        {spec.range && catalog ? pick(t('categories'), t('categoriesHint'), catalog.categories, rule.when.categoryIds, (categoryIds) => when({ categoryIds })) : null}
      </section>
      <section className="space-y-4 border-t border-line pt-5">
        <h3 className="text-lg font-bold">{t('thenTitle')}</h3>
        {spec.actions.length > 1 ? (
          <div role="radiogroup" aria-label={t('thenTitle')} className="divide-y divide-line overflow-hidden rounded-card border border-line">
            {spec.actions.map((a) => {
              const Icon = ICONS[a];
              const on = rule.action === a;
              return <button key={a} type="button" role="radio" aria-checked={on} onClick={() => set({ ...rule, action: a })} className={clsx('flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left font-medium', on ? 'bg-primary-soft text-primary-text' : 'hover:bg-sunk')}><Icon aria-hidden className="size-5 shrink-0" /><span className="flex-1">{t(`do.${a}`)}</span>{on ? <Check aria-hidden className="size-5" /> : null}</button>;
            })}
          </div>
        ) : null}
        {rule.action === 'discount' ? <Field label={t('rate')} className="max-w-40"><NumberInput min={1} max={90} value={(rule.how.bp ?? 0) / 100} onChange={(v) => how({ bp: v * 100 })} /></Field> : null}
        {rule.action === 'notify' ? pick(t('roles'), t('rolesHint'), data.roles, rule.how.roleIds, (roleIds) => how({ roleIds })) : null}
        {rule.action === 'email' || rule.action === 'report' ? (
          <>
            <Field label={t('emails')} hint={t('emailsHint')}><Input inputMode="email" value={emails} onChange={(e) => { setEmails(e.target.value); how({ emails: e.target.value.split(/[\s,;]+/).filter(Boolean) }); }} /></Field>
            {data.mailReady ? null : <Notice hue="amber" action={<MailLink />}>{t('mailOff')}</Notice>}
          </>
        ) : null}
        {rule.action === 'print' ? <Field label={t('printer')}><Select value={rule.how.printerId ?? ''} onChange={(x) => how({ printerId: x || null })} options={[{ value: '', label: t('printerAuto') }, ...data.printers.map((p) => ({ value: p.id, label: p.name }))]} /></Field> : null}
        {tells ? <Field label={rule.trigger === 'time' ? t('textAsk') : t('text')} hint={rule.trigger === 'time' ? undefined : t('textHint')}><Textarea rows={2} maxLength={300} value={rule.how.text} onChange={(e) => how({ text: e.target.value })} /></Field> : null}
      </section>
    </div>
  );
}
