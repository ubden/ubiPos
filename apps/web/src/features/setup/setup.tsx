import type { DemoSetupInput, SetupInput } from '@ubipos/contracts';
import { type VenueType, VENUE_TYPES } from '@ubipos/core';
import { LANGUAGES } from '@ubipos/i18n';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Check, Coffee, Eye, EyeOff, FlaskConical, Hamburger, Minus, NotebookPen, Plus, Printer, Search, Store, Trash2, Utensils } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useCommand } from '../../lib/hooks.ts';
import { setLanguage } from '../../lib/i18n.ts';
import { showError } from '../../lib/toast.ts';
import { Button, Field, IconButton, Input, Notice, PoweredBy, Segmented } from '../../ui/index.ts';

/** Yeni bilgisayara geçişte kurulum yerine eski yedek yüklenir. */
function RestoreFromFile() {
  const { t } = useTranslation('setup');
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setState('busy');
    try {
      const form = new FormData();
      form.append('file', file);
      await api.post('/setup/restore', form);
      setState('done');
      setTimeout(() => location.reload(), 6000);
    } catch (e) {
      setState('idle');
      showError(e);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-5">
      <p className="min-w-60 flex-1 text-[15px] text-muted">{state === 'done' ? t('restore.done') : t('restore.body')}</p>
      <label className={clsx('inline-flex h-11 items-center gap-2 rounded-ctl border border-line-strong px-4 font-semibold hover:bg-sunk focus-within:outline-3 focus-within:outline-primary-text', state !== 'idle' && 'pointer-events-none opacity-50')}>
        <input type="file" accept=".db,.gz" className="sr-only" disabled={state !== 'idle'} onChange={(e) => void pick(e.target.files?.[0])} />{state === 'busy' ? t('restore.busy') : t('restore.pick')}
      </label>
    </div>
  );
}

/** İkinci adımdaki seçim yolu belirler: demoda işletme hazır gelir, yalnız giriş bilgisi sorulur. */
const PATHS = { fresh: ['language', 'start', 'venue', 'tables', 'menu', 'printer'], demo: ['language', 'start', 'demo'] } as const;
type Step = (typeof PATHS)[keyof typeof PATHS][number];
const MENU_ICONS = { restaurant: Utensils, cafe: Coffee, fast_food: Hamburger, none: NotebookPen };
type Draft = Omit<SetupInput, 'language'> & { counterOnly: boolean };
interface Found { names: string[]; hosts: string[] }

const Choice = ({ on, onClick, title, body, icon, className }: { on: boolean; onClick: () => void; title: ReactNode; body?: ReactNode; icon?: ReactNode; className?: string }) => (
  <button type="button" role="radio" aria-checked={on} onClick={onClick} className={clsx('flex min-h-16 w-full items-center gap-4 rounded-card border-2 p-4 text-left transition-colors', on ? 'border-primary bg-primary-soft' : 'border-line hover:border-line-strong', className)}>
    {icon}<span className="min-w-0 flex-1"><span className="block text-[17px] font-bold">{title}</span>{body ? <span className="block text-sm text-pretty text-muted">{body}</span> : null}</span>
    <span aria-hidden className={clsx('grid size-6 shrink-0 place-items-center rounded-full border-2', on ? 'border-primary bg-primary text-white' : 'border-line-strong')}>{on ? <Check className="size-4" strokeWidth={3.5} /> : null}</span>
  </button>
);

function OwnerFields({ d, patch }: { d: Draft; patch: (p: Partial<Draft>) => void }) {
  const { t } = useTranslation('setup');
  const [show, setShow] = useState(false);
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Field label={t('venue.owner')}><Input value={d.ownerName} maxLength={60} autoComplete="given-name" onChange={(e) => patch({ ownerName: e.target.value })} /></Field>
      <Field label={t('venue.pin')} hint={t('venue.pinHint')}>
        <span className="flex gap-1"><Input type={show ? 'text' : 'password'} inputMode="numeric" autoComplete="new-password" value={d.ownerPin} maxLength={8} className="num text-xl tracking-[0.2em]" onChange={(e) => patch({ ownerPin: e.target.value.replace(/\D/g, '') })} />
          <IconButton icon={show ? EyeOff : Eye} label={t('venue.pinShow')} onClick={() => setShow(!show)} /></span>
      </Field>
    </div>
  );
}

export function Setup() {
  const { t, i18n } = useTranslation('setup');
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [start, setStart] = useState<keyof typeof PATHS | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [d, set] = useState<Draft>(() => ({
    country: i18n.language === 'de' ? 'DE' : 'TR', venueName: '', venueType: 'restaurant', ownerName: '', ownerPin: '', counterOnly: false,
    areas: [{ name: t('tables.defaults.hall'), tables: 12 }, { name: t('tables.defaults.garden'), tables: 8 }], sampleMenu: 'restaurant', printer: null,
  }));
  const patch = (p: Partial<Draft>) => set((x) => ({ ...x, ...p }));
  const steps = PATHS[start ?? 'fresh'];
  const key = steps[step] as Step;
  const owner = !!d.ownerName.trim() && /^\d{4,8}$/.test(d.ownerPin);
  const valid = { language: true, start: start !== null, demo: owner, venue: !!d.venueName.trim() && owner, tables: d.counterOnly || d.areas.every((a) => a.name.trim()), menu: true, printer: !d.printer || d.printer.kind === 'virtual' || !!d.printer.address }[key];

  const finish = useCommand(async () => {
    const { counterOnly, ...rest } = d;
    const { language } = i18n;
    await api.post('/auth/self-pair', { name: t('common:nav.cash') });
    const { ownerId } = start === 'demo'
      ? await api.post<{ ownerId: string }>('/setup/demo', { language, country: d.country, ownerName: d.ownerName, ownerPin: d.ownerPin, menu: d.sampleMenu === 'none' ? 'restaurant' : d.sampleMenu } satisfies DemoSetupInput)
      : await api.post<{ ownerId: string }>('/setup', { ...rest, language, areas: counterOnly ? [] : d.areas });
    await api.post('/auth/login', { userId: ownerId, pin: d.ownerPin });
    localStorage.setItem('qa-user', ownerId);
    if (start !== 'demo') localStorage.setItem('qa-welcome', 'true');
    await qc.invalidateQueries({ queryKey: ['bootstrap'] });
  });
  const scan = useCommand(() => api.get<Found>('/setup/printers?lan=1'), { onDone: setFound });
  const next = () => {
    if (!valid || finish.isPending) return;
    if (step === steps.length - 1) finish.mutate();
    else setStep(step + 1);
  };
  const setArea = (i: number, a: Partial<Draft['areas'][number]>) => patch({ areas: d.areas.map((x, k) => (k === i ? { ...x, ...a } : x)) });
  const setVenueType = (venueType: VenueType) => patch({ venueType, sampleMenu: ({ cafe: 'cafe', bakery: 'cafe', fast_food: 'fast_food', restaurant: 'restaurant', bar: 'restaurant' } as const)[venueType] });
  const printer = (p: Partial<NonNullable<Draft['printer']>>) => patch({ printer: { name: t('printer.main'), kind: 'network', address: '', widthDots: 576, ...d.printer, ...p } });

  return (
    <div className="grid min-h-full lg:grid-cols-[300px_1fr]">
      <aside className="flex flex-col gap-8 bg-rail p-6 text-white lg:p-9">
        <div className="flex items-center gap-3 text-xl font-extrabold"><img src="/icon.svg" alt="" className="size-10" />ubiPos<PoweredBy className="ml-auto font-normal text-rail-text lg:hidden" /></div>
        <ol className="flex gap-2 lg:flex-col lg:gap-1">
          {steps.map((s, i) => (
            <li key={s} aria-current={i === step ? 'step' : undefined} className={clsx('flex flex-1 items-center gap-3 rounded-ctl lg:flex-none lg:px-3 lg:py-2.5', i === step ? 'lg:bg-white/12' : 'text-rail-text')}>
              <span className={clsx('num grid size-8 shrink-0 place-items-center rounded-full text-[17px] font-bold', i < step ? 'bg-green text-white' : i === step ? 'bg-white text-[#14202b]' : 'bg-white/10')}>{i < step ? <Check aria-hidden className="size-5" strokeWidth={3} /> : i + 1}</span>
              <span className="font-semibold max-lg:sr-only">{t(`steps.${s}`)}</span>
            </li>
          ))}
        </ol>
        <PoweredBy className="mt-auto text-rail-text max-lg:hidden" />
      </aside>
      <form className="flex min-h-0 flex-col bg-card" onSubmit={(e) => { e.preventDefault(); next(); }}>
        <div className="flex-1 overflow-y-auto px-5 py-8 sm:px-12 lg:py-14">
          <div key={step} className="animate-pop mx-auto max-w-2xl">
            <p className="mb-1 text-sm font-semibold text-muted">{t('stepOf', { n: step + 1, total: steps.length })}</p>
            <h1 className="text-3xl font-extrabold tracking-[-0.015em] text-balance">{t(`${key}.title`)}</h1>
            {key !== 'venue' ? <p className="mt-2 mb-7 max-w-xl text-[17px] leading-relaxed text-pretty text-muted">{t(`${key}.body`)}</p> : <div className="mb-7" />}

            {key === 'language' ? (
              <div className="space-y-7">
                <div role="radiogroup" aria-label={t('language.choose')}><p className="mb-2 font-semibold">{t('language.choose')}</p>
                  <div className="grid gap-3 sm:grid-cols-3">{LANGUAGES.map((l) => <Choice key={l.code} on={l.code === i18n.language} title={l.name} onClick={() => void setLanguage(l.code, true).then(() => step === 0 && patch({ areas: [{ name: i18n.t('setup:tables.defaults.hall'), tables: d.areas[0]?.tables ?? 12 }, { name: i18n.t('setup:tables.defaults.garden'), tables: d.areas[1]?.tables ?? 8 }] }))} />)}</div></div>
                <div role="radiogroup" aria-label={t('language.country')}><p className="mb-2 font-semibold">{t('language.country')}</p>
                  <div className="grid gap-3 sm:grid-cols-2">{(['TR', 'DE'] as const).map((c) => <Choice key={c} on={d.country === c} title={t(`language.${c}`)} body={c === 'TR' ? '₺' : '€'} onClick={() => patch({ country: c })} />)}</div>
                  <p className="mt-2 text-sm text-muted">{t('language.countryHint')}</p></div>
                <RestoreFromFile />
              </div>
            ) : null}

            {key === 'start' ? (
              <div role="radiogroup" aria-label={t('start.title')} className="grid gap-3">
                <Choice on={start === 'fresh'} title={t('start.fresh.title')} body={t('start.fresh.body')} icon={<Store aria-hidden className="size-8 shrink-0 text-primary-text" strokeWidth={1.7} />} onClick={() => setStart('fresh')} />
                <Choice on={start === 'demo'} title={t('start.demo.title')} body={t('start.demo.body')} icon={<FlaskConical aria-hidden className="size-8 shrink-0 text-primary-text" strokeWidth={1.7} />} onClick={() => setStart('demo')} />
              </div>
            ) : null}

            {key === 'demo' ? (
              <div className="space-y-7">
                <div role="radiogroup" aria-label={t('demo.menu')}><p className="mb-2 font-semibold">{t('demo.menu')}</p>
                  <div className="grid gap-3 sm:grid-cols-3">{(['restaurant', 'cafe', 'fast_food'] as const).map((k) => { const Icon = MENU_ICONS[k]; return <Choice key={k} on={(d.sampleMenu === 'none' ? 'restaurant' : d.sampleMenu) === k} title={t(`menu.${k}.title`)} icon={<Icon aria-hidden className="size-7 shrink-0 text-primary-text" strokeWidth={1.7} />} onClick={() => patch({ sampleMenu: k })} />; })}</div></div>
                <OwnerFields d={d} patch={patch} />
              </div>
            ) : null}

            {key === 'venue' ? (
              <div className="space-y-5">
                <Field label={t('venue.name')}><Input autoFocus value={d.venueName} maxLength={80} onChange={(e) => patch({ venueName: e.target.value })} /></Field>
                <div role="radiogroup" aria-label={t('venue.type')}><p className="mb-1.5 text-sm font-semibold">{t('venue.type')}</p>
                  <div className="flex flex-wrap gap-2">{VENUE_TYPES.map((v) => <button key={v} type="button" role="radio" aria-checked={d.venueType === v} onClick={() => setVenueType(v)} className={clsx('h-11 rounded-ctl border-2 px-4 font-semibold', d.venueType === v ? 'border-primary bg-primary-soft text-primary-text' : 'border-line hover:border-line-strong')}>{t(`venue.types.${v}`)}</button>)}</div></div>
                <OwnerFields d={d} patch={patch} />
              </div>
            ) : null}

            {key === 'tables' ? (
              <div className="space-y-3">
                {d.areas.map((a, i) => (
                  <div key={i} className={clsx('rounded-card border border-line p-4', d.counterOnly && 'opacity-40')}>
                    <div className="flex flex-wrap items-center gap-3">
                      <Input aria-label={t('tables.area')} value={a.name} disabled={d.counterOnly} className="min-w-40 flex-1" onChange={(e) => setArea(i, { name: e.target.value })} />
                      <div className="flex items-center gap-1"><IconButton tone="soft" icon={Minus} label={t('tables.fewer')} onClick={() => setArea(i, { tables: Math.max(1, a.tables - 1) })} /><output className="num w-14 text-center text-2xl font-bold">{a.tables}</output><IconButton tone="soft" icon={Plus} label={t('tables.extra')} onClick={() => setArea(i, { tables: Math.min(120, a.tables + 1) })} /></div>
                      <IconButton icon={Trash2} label={t('common:delete')} disabled={d.areas.length === 1} onClick={() => patch({ areas: d.areas.filter((_, k) => k !== i) })} />
                    </div>
                    <div aria-hidden className="mt-3 flex flex-wrap gap-1.5">{Array.from({ length: a.tables }, (_, k) => <span key={k} className="num grid size-8 place-items-center rounded-md border border-line-strong text-[13px] font-semibold text-muted">{d.areas.slice(0, i).reduce((s, x) => s + x.tables, 0) + k + 1}</span>)}</div>
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-3">
                  <Button icon={Plus} disabled={d.counterOnly || d.areas.length >= 12} onClick={() => patch({ areas: [...d.areas, { name: '', tables: 6 }] })}>{t('tables.add')}</Button>
                  <Button tone={d.counterOnly ? 'primary' : 'ghost'} aria-pressed={d.counterOnly} onClick={() => patch({ counterOnly: !d.counterOnly })}>{t('tables.none')}</Button>
                </div>
              </div>
            ) : null}

            {key === 'menu' ? (
              <div role="radiogroup" className="grid gap-3 sm:grid-cols-2">
                {(['restaurant', 'cafe', 'fast_food', 'none'] as const).map((k) => { const Icon = MENU_ICONS[k]; return <Choice key={k} on={d.sampleMenu === k} title={t(`menu.${k}.title`)} body={t(`menu.${k}.body`)} icon={<Icon aria-hidden className="size-8 shrink-0 text-primary-text" strokeWidth={1.7} />} onClick={() => patch({ sampleMenu: k })} />; })}
              </div>
            ) : null}

            {key === 'printer' ? (
              <div className="space-y-4">
                <Button icon={Search} busy={scan.isPending} onClick={() => scan.mutate()}>{scan.isPending ? t('printer.scanning') : t('printer.scan')}</Button>
                {found && !found.names.length && !found.hosts.length ? <Notice hue="amber">{t('printer.nothing')}</Notice> : null}
                <div role="radiogroup" className="grid gap-3">
                  {found?.hosts.map((h) => <Choice key={h} on={d.printer?.address === h} title={h} body={t('printer.network')} icon={<Printer aria-hidden className="size-7" />} onClick={() => printer({ kind: 'network', address: h })} />)}
                  {found?.names.map((n) => <Choice key={n} on={d.printer?.address === n} title={n} body={t('printer.windows')} icon={<Printer aria-hidden className="size-7" />} onClick={() => printer({ kind: 'windows', address: n, name: n.slice(0, 60) })} />)}
                  <Choice on={d.printer?.kind === 'network' && !found?.hosts.includes(d.printer.address)} title={t('printer.address')} body="192.168.1.50" onClick={() => printer({ kind: 'network', address: '' })} />
                  {d.printer?.kind === 'network' && !found?.hosts.includes(d.printer.address) ? <Input autoFocus aria-label={t('printer.address')} placeholder="192.168.1.50" value={d.printer.address} onChange={(e) => printer({ address: e.target.value.trim() })} /> : null}
                  <Choice on={d.printer?.kind === 'virtual'} title={t('printer.virtual')} body={t('printer.virtualBody')} onClick={() => printer({ kind: 'virtual', address: '' })} />
                  <Choice on={!d.printer} title={t('printer.skip')} onClick={() => patch({ printer: null })} />
                </div>
                {d.printer ? <div><p className="mb-1.5 text-sm font-semibold">{t('printer.paper')}</p><Segmented label={t('printer.paper')} value={d.printer.widthDots} onChange={(widthDots) => printer({ widthDots })} options={[{ value: 576, label: '80 mm' }, { value: 384, label: '58 mm' }]} className="max-w-60" /></div> : null}
              </div>
            ) : null}
          </div>
        </div>
        <footer className="safe-bottom border-t border-line px-5 sm:px-12"><div className="mx-auto flex max-w-2xl items-center justify-between gap-3 py-4">
          {step ? <Button size="lg" onClick={() => setStep(step - 1)}>{t('common:back')}</Button> : <span />}
          <Button type="submit" tone={step === steps.length - 1 ? 'green' : 'primary'} size="lg" className="min-w-40" disabled={!valid} busy={finish.isPending}>{step < steps.length - 1 ? t('common:next') : start === 'demo' ? t(finish.isPending ? 'demo.busy' : 'demo.finish') : t('finish')}</Button>
        </div></footer>
      </form>
    </div>
  );
}
