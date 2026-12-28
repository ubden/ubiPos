import { GUEST_FONTS, GUEST_THEMES } from '@ubipos/contracts';
import clsx from 'clsx';
import { Check } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { readable } from '../../../../menu/src/color.ts';
import { FONT_PAIRS, ITALIC, THEMES } from '../../../../menu/src/themes.ts';
import { useSession } from '../../lib/session.ts';
import { ColorPicker, ImagePicker, Switch } from '../../ui/index.ts';
import type { Tab } from './draft.ts';
import { ThemeThumb } from './theme-thumb.tsx';

export function Appearance({ d, set }: Tab) {
  const { t } = useTranslation('qrmenu');
  const { venue } = useSession();
  const [themeName, fontName] = [useId(), useId()];
  const theme = THEMES[d.theme];
  const adjusted = d.color && readable(d.color, theme.colors.bg) !== d.color;
  return (
    <div className="grid gap-7">
      <fieldset>
        <legend className="mb-2 text-lg font-bold">{t('theme.label')}</legend>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-3">
          {GUEST_THEMES.map((id) => (
            <label key={id} className="block">
              <input type="radio" name={themeName} checked={d.theme === id} onChange={() => set({ theme: id })} className="peer sr-only" />
              <span className="relative block overflow-hidden rounded-card border border-line-strong ring-primary-text peer-checked:border-transparent peer-checked:ring-3 peer-focus-visible:outline-3 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-primary-text">
                <ThemeThumb id={id} name={venue.name} color={d.color} />
                {d.theme === id ? <span className="absolute right-2 bottom-2 grid size-7 place-items-center rounded-full bg-primary text-white"><Check aria-hidden className="size-4" strokeWidth={3} /></span> : null}
              </span>
              <span className="mt-1.5 block leading-tight font-semibold">{t(`theme.${id}`)}</span>
              <span className="block text-sm text-pretty text-muted">{t(`themeHint.${id}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <Switch checked={d.color !== null} onChange={(on) => set({ color: on ? theme.colors.accent : null })} label={t('color.own')} hint={t('color.hint')} />
        {d.color ? (
          <div className="mt-2 grid gap-3">
            <ColorPicker label={t('color.label')} value={d.color} onChange={(color) => set({ color })} />
            <label className="flex min-h-11 items-center gap-3 font-medium"><input type="color" value={d.color} onChange={(e) => set({ color: e.target.value })} className="h-11 w-16 rounded-ctl border border-line-strong bg-card p-1" />{t('color.exact')}</label>
            {adjusted ? <p className="text-sm text-muted">{t('color.adjusted')}</p> : null}
          </div>
        ) : null}
      </div>
      <fieldset>
        <legend className="mb-2 text-lg font-bold">{t('font.label')}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {[null, ...GUEST_FONTS].map((id) => {
            const f = FONT_PAIRS[id ?? theme.font];
            return (
              <label key={id ?? 'theme'} className={clsx('flex min-h-16 items-center justify-between gap-3 rounded-ctl border px-3.5 py-2 focus-within:outline-3 focus-within:outline-primary-text', d.font === id ? 'border-primary bg-primary-soft' : 'border-line-strong bg-card hover:bg-sunk')}>
                <input type="radio" name={fontName} checked={d.font === id} onChange={() => set({ font: id })} className="sr-only" />
                <span className="min-w-0">
                  <span className="block truncate text-[21px] leading-tight font-semibold" style={{ fontFamily: `'${f.display}', ${f.fallback}`, fontStyle: ITALIC.has(f.display) ? 'italic' : undefined }}>{t('font.sample')}</span>
                  <span className="block truncate text-sm text-muted">{id === null ? t('font.theme') : f.body === f.display ? f.display : `${f.display}, ${f.body}`}</span>
                </span>
                {d.font === id ? <Check aria-hidden className="size-5 shrink-0 text-primary-text" strokeWidth={3} /> : null}
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-8">
        <ImagePicker label={t('logo')} value={d.logoId} onChange={(logoId) => set({ logoId })} />
        <ImagePicker label={t('cover')} value={d.coverId} onChange={(coverId) => set({ coverId })} />
      </div>
    </div>
  );
}
