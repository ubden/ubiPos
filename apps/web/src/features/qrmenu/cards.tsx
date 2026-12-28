import type { QrCardView, QrMenuView } from '@ubipos/contracts';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Download, Printer, QrCode, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { paletteOf, THEMES } from '../../../../menu/src/themes.ts';
import { api } from '../../lib/api.ts';
import { useCommand } from '../../lib/hooks.ts';
import { useSession } from '../../lib/session.ts';
import { showError, toast } from '../../lib/toast.ts';
import { Button, Checkbox, Chip, confirm, Empty, Field, Input, Loading, Notice, Segmented, Select } from '../../ui/index.ts';
import { useFloor } from '../floor/use-floor.ts';
import { CARD_DESIGNS, CARD_SIZES, CardArt, type CardData, type CardDesign, type CardSize, cardPng, loadCardFonts } from './card-art.tsx';
import { isLocalOnly, type Tab } from './draft.ts';

interface Props extends Tab { view: QrMenuView; logo: string | null }
export function Cards({ d, set, view, logo }: Props) {
  const { t } = useTranslation('qrmenu');
  const { venue, can } = useSession();
  const { data: floor } = useFloor();
  const { data } = useQuery({ queryKey: ['floor', 'qr-cards', view.settings.address], queryFn: () => api.get<{ base: string; cards: QrCardView[] }>('/qr-menu/cards') });
  const [picked, setPicked] = useState<string[] | null>(null);
  const [design, setDesign] = useState<CardDesign>('plain');
  const [size, setSize] = useState<CardSize>('small');
  const [printing, setPrinting] = useState(false);
  const [saving, setSaving] = useState(false);
  const renew = useCommand((tableIds: string[]) => api.post('/tables/qr/renew', { tableIds }), { refresh: [['floor']], onDone: () => toast(t('cards.renewed')) });
  useEffect(() => {
    if (!printing) return;
    // Önce yazı tipi ve logo hazır olmalı; yoksa ilk sayfa boş çıkar.
    let gone = false;
    const done = () => setPrinting(false);
    window.addEventListener('afterprint', done);
    void Promise.all([...document.querySelectorAll<SVGImageElement>('.qr-print image')].map((x) => new Promise((r) => {
      const img = new Image();
      img.onload = r;
      img.onerror = r;
      img.src = x.href.baseVal;
    }))).then(() => setTimeout(() => !gone && window.print(), 60));
    return () => {
      gone = true;
      window.removeEventListener('afterprint', done);
    };
  }, [printing]);
  if (!data || !floor) return <Loading />;
  if (!data.cards.length) return <Empty icon={QrCode} title={t('cards.empty')} body={t('cards.emptyBody')} />;

  const chosen = data.cards.filter((c) => (picked ? picked.includes(c.id) : true));
  const dirtyAddress = d.address.trim() !== view.settings.address;
  const local = isLocalOnly((dirtyAddress && d.address.trim()) || data.base);
  const blocked = local || dirtyAddress || !chosen.length;
  const s = CARD_SIZES[size];
  const cardOf = (card: QrCardView): CardData => ({ card, venue: venue.name, logo, hint: t(d.ordering ? 'cards.hintOrder' : 'cards.hintMenu'), tableLabel: t('cards.table', { name: card.name }), palette: paletteOf(THEMES[d.theme], d.color), font: d.font ?? THEMES[d.theme].font });
  const sample = chosen[0] ?? data.cards[0];
  const toggle = (ids: string[]) => {
    const now = chosen.map((c) => c.id);
    setPicked(ids.every((id) => now.includes(id)) ? now.filter((id) => !ids.includes(id)) : [...new Set([...now, ...ids])]);
  };
  const print = async () => {
    if (sample) await loadCardFonts(cardOf(sample));
    setPrinting(true);
  };
  const download = async () => {
    setSaving(true);
    try {
      for (const c of chosen) {
        const url = URL.createObjectURL(await cardPng(design, s.w, s.h, cardOf(c)));
        const a = document.createElement('a');
        a.href = url;
        a.download = `${t('cards.file')}-${c.name}.png`.replace(/[\\/:*?"<>|\s]+/g, '-');
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        await new Promise((r) => setTimeout(r, 250));
      }
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  };
  const askRenew = async () => {
    if (await confirm(t('cards.renewAsk', { count: chosen.length }), { body: t('cards.renewBody'), yes: t('cards.renewYes') })) renew.mutate(chosen.map((c) => c.id));
  };
  const auto = `http://${view.addresses[0]?.address ?? location.hostname}:${view.port}`;
  const known = view.addresses.map((a) => ({ value: `http://${a.address}:${view.port}`, label: `${a.address} (${a.name})` }));
  const custom = !!d.address && !known.some((k) => k.value === d.address);
  return (
    <div className="grid gap-7">
      <section className="grid gap-3">
        <h2 className="text-lg font-bold">{t('address.title')}</h2>
        <Select label={t('address.title')} value={custom ? 'custom' : d.address} onChange={(v) => set({ address: v === 'custom' ? 'https://' : v })} options={[{ value: '', label: t('address.auto', { address: auto }) }, ...known, { value: 'custom', label: t('address.custom') }]} />
        {custom ? <Field label={t('address.customLabel')} hint={t('address.customHint')}><Input type="url" autoCapitalize="none" value={d.address} onChange={(e) => set({ address: e.target.value })} /></Field> : null}
        <p className="text-sm text-pretty text-muted">{t('address.hint')}</p>
        {local ? <Notice hue="coral" title={t('address.localTitle')}>{t('address.local')}</Notice> : dirtyAddress ? <Notice hue="amber">{t('address.saveFirst')}</Notice> : null}
      </section>
      <section className="grid gap-4">
        <h2 className="text-lg font-bold">{t('cards.design')}</h2>
        <fieldset className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <legend className="sr-only">{t('cards.design')}</legend>
          {CARD_DESIGNS.map((x) => (
            <label key={x} className="block">
              <input type="radio" name="qr-design" aria-label={t(`design.${x}`)} checked={x === design} onChange={() => setDesign(x)} className="peer sr-only" />
              <span className="block overflow-hidden rounded-lg border border-line-strong ring-primary-text peer-checked:ring-3 peer-focus-visible:outline-3 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-primary-text">{sample ? <CardArt design={x} w={60} h={86} d={cardOf(sample)} className="block w-full" /> : null}</span>
              <span className="mt-1.5 block text-center text-sm font-medium">{t(`design.${x}`)}</span>
            </label>
          ))}
        </fieldset>
        <Segmented label={t('cards.size')} value={size} onChange={setSize} options={(['small', 'medium', 'a6'] as const).map((x) => ({ value: x, label: t(`size.${x}`) }))} />
      </section>
      <section className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-bold">{t('cards.tables')}</h2><Checkbox checked={chosen.length === data.cards.length} onChange={(on) => setPicked(on ? null : [])} label={t('common:all')} /></div>
        {floor.areas.map((a) => {
          const mine = data.cards.filter((c) => c.areaId === a.id);
          if (!mine.length) return null;
          return (
            <div key={a.id}>
              <Checkbox checked={mine.every((c) => chosen.includes(c))} onChange={() => toggle(mine.map((c) => c.id))} label={<b>{a.name}</b>} />
              <div className="mt-1 flex flex-wrap gap-2">{mine.map((c) => <Chip key={c.id} on={chosen.includes(c)} onClick={() => toggle([c.id])}>{c.name}</Chip>)}</div>
            </div>
          );
        })}
      </section>
      <div className="flex flex-wrap items-center gap-2">
        <Button tone={dirtyAddress ? 'plain' : 'primary'} icon={Printer} disabled={blocked} busy={printing} onClick={() => void print()}>{t('cards.print', { count: chosen.length })}</Button>
        <Button icon={Download} disabled={blocked} busy={saving} onClick={() => void download()}>{t('cards.png')}</Button>
        {can('floor.manage') ? <Button tone="ghost" icon={RefreshCw} disabled={!chosen.length} busy={renew.isPending} onClick={() => void askRenew()}>{t('cards.renew')}</Button> : null}
      </div>
      <p className={clsx('text-sm text-pretty text-muted', size !== 'a6' && 'hidden')}>{t('cards.a6Hint')}</p>
      {printing ? createPortal(<Sheets size={size}>{chosen.map((c) => <CardArt key={c.id} design={design} w={s.w} h={s.h} d={cardOf(c)} />)}</Sheets>, document.body) : null}
    </div>
  );
}

/** Yalnız yazdırırken görünen sayfalar; kesim için ince çerçeve bırakılır. */
function Sheets({ size, children }: { size: CardSize; children: React.ReactNode[] }) {
  const s = CARD_SIZES[size];
  const per = s.cols * s.rows;
  const single = per === 1;
  const pages = Array.from({ length: Math.ceil(children.length / per) }, (_, i) => children.slice(i * per, i * per + per));
  return (
    <div className="qr-print">
      <style>{`.qr-print{position:fixed;left:-9999px}@media print{@page{size:${single ? `${s.w}mm ${s.h}mm` : 'A4'};margin:${single ? '0' : '8mm'}}#root{display:none!important}html,body{height:auto!important;overflow:visible!important}.qr-print{position:static;-webkit-print-color-adjust:exact;print-color-adjust:exact}.qr-page{display:grid;grid-template-columns:repeat(${s.cols},${s.w}mm);justify-content:center;align-content:start;gap:${single ? 0 : '4mm'};break-after:page}.qr-page:last-child{break-after:auto}.qr-page svg{display:block;width:${s.w}mm;height:${s.h}mm;${single ? '' : 'outline:.2mm solid #bbb'}}}`}</style>
      {pages.map((p, i) => <div key={i} className="qr-page">{p}</div>)}
    </div>
  );
}
