import { currencyDigits, formatMoney, formatQty } from '@ubipos/core';
import { languageOf } from '@ubipos/i18n';
import { useQueryClient } from '@tanstack/react-query';
import type { Bootstrap } from '@ubipos/contracts';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

export function useFormat() {
  const { i18n, t } = useTranslation();
  const venue = useQueryClient().getQueryData<Bootstrap>(['bootstrap'])?.venue;
  const currency = venue?.currency ?? 'TRY';
  const timeZone = venue?.timeZone;
  const { locale } = languageOf(i18n.language);
  return useMemo(() => {
    const dt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...(timeZone ? { timeZone } : {}), ...o });
    const time = dt({ hour: '2-digit', minute: '2-digit' });
    const date = dt({ day: 'numeric', month: 'long', year: 'numeric' });
    const short = dt({ day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const day = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
    const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
    const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
    return {
      locale, currency, timeZone,
      money: (v: number) => formatMoney(v, currency, locale),
      /** Para birimi işareti olmadan. */
      plain: (v: number) => formatMoney(v, currency, locale, { plain: true }),
      /** Dar kutularda kuruşu sıfırsa gizler. */
      short: (v: number) => (v % 10 ** currencyDigits(currency) === 0 ? formatMoney(v, currency, locale).replace(/[.,]00(?=\D*$)/, '') : formatMoney(v, currency, locale)),
      qty: (v: number) => formatQty(v, locale),
      number: (v: number) => number.format(v),
      percent: (bp: number) => percent.format(bp / 10_000),
      time: (at: number) => time.format(at), date: (at: number) => date.format(at), dateTime: (at: number) => short.format(at),
      /** YYYY-AA-GG iş gününü yazar. */
      day: (iso: string) => day.format(new Date(`${iso}T12:00:00Z`)),
      /** Geçen süre: 5 dk, 1 sa 20 dk. */
      elapsed: (ms: number) => {
        const min = Math.max(0, Math.floor(ms / 60_000));
        return min < 60 ? t('common:unit.min', { n: min }) : t('common:unit.hourMin', { h: Math.floor(min / 60), m: min % 60 });
      },
    };
  }, [locale, currency, timeZone, t]);
}
export type Format = ReturnType<typeof useFormat>;
