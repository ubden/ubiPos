import type { TableView } from '@ubipos/contracts';
import type { TableState } from '@ubipos/core';
import clsx from 'clsx';
import { Bell, CalendarClock, Hand, Link2, PencilLine, ReceiptText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Format } from '../../lib/format.ts';

const FILL: Record<TableState, string> = {
  free: 'border-line-strong bg-card text-ink',
  occupied: 'border-primary bg-primary text-white',
  ready: 'border-green bg-green text-white',
  bill: 'border-amber bg-amber text-[#14202b]',
  reserved: 'border-teal border-dashed bg-teal-soft text-teal-text',
  attention: 'border-coral bg-coral text-white animate-attention',
};
export const DOT: Record<TableState, string> = { free: 'bg-line-strong', occupied: 'bg-primary', ready: 'bg-green', bill: 'bg-amber', reserved: 'bg-teal', attention: 'bg-coral' };
export const StateIcon = ({ t, className }: { t: TableView; className?: string }) => {
  const Icon = t.state === 'attention' ? Hand : t.state === 'ready' ? Bell : t.state === 'bill' ? ReceiptText : t.state === 'reserved' ? CalendarClock : t.order?.hasDraft ? PencilLine : null;
  return Icon ? <Icon aria-hidden className={className ?? 'size-4'} strokeWidth={2.4} /> : null;
};

/** Masanın çevresindeki sandalyeler; dolu olanlar misafir sayısını gösterir. */
export function chairs(shape: TableView['shape'], seats: number, w: number, h: number): { x: number; y: number; r: number }[] {
  const n = Math.min(seats, 24);
  if (shape === 'round') return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    return { x: w / 2 + Math.cos(a) * (w / 2 + 11), y: h / 2 + Math.sin(a) * (h / 2 + 11), r: (a * 180) / Math.PI + 90 };
  });
  const line = (count: number, len: number) => Array.from({ length: count }, (_, i) => ((i + 1) * len) / (count + 1));
  if (shape === 'bar') return line(n, w).map((x) => ({ x, y: h + 11, r: 180 }));
  if (shape === 'booth') return [...line(Math.ceil(n / 2), w).map((x) => ({ x, y: -11, r: 0 })), ...line(Math.floor(n / 2), w).map((x) => ({ x, y: h + 11, r: 180 }))];
  // Sandalyeler kenar uzunluğuna göre dağılır; kare masada dört yana eşit.
  const wide = w >= h;
  const long = wide ? w : h;
  const short = wide ? h : w;
  const ends = n >= 4 && short >= 60 ? (n % 2 === 0 ? 2 : 1) : n % 2;
  const sideTotal = n - ends;
  const a = Math.ceil(sideTotal / 2);
  const b = sideTotal - a;
  void long;
  return wide
    ? [...line(a, w).map((x) => ({ x, y: -11, r: 0 })), ...line(b, w).map((x) => ({ x, y: h + 11, r: 180 })), ...(ends > 0 ? [{ x: -11, y: h / 2, r: -90 }] : []), ...(ends > 1 ? [{ x: w + 11, y: h / 2, r: 90 }] : [])]
    : [...line(a, h).map((y) => ({ x: -11, y, r: -90 })), ...line(b, h).map((y) => ({ x: w + 11, y, r: 90 })), ...(ends > 0 ? [{ x: w / 2, y: -11, r: 0 }] : []), ...(ends > 1 ? [{ x: w / 2, y: h + 11, r: 180 }] : [])];
}
export const Chairs = ({ shape, seats, w, h, filled = 0, tone }: { shape: TableView['shape']; seats: number; w: number; h: number; filled?: number; tone: string }) => (
  <>{chairs(shape, seats, w, h).map((c, i) => <span key={i} aria-hidden className={clsx('absolute h-[11px] w-[30px] rounded-[5px]', i < filled ? tone : 'bg-line-strong/70')} style={{ left: c.x - 15, top: c.y - 5.5, transform: `rotate(${c.r}deg)` }} />)}</>
);
export const tileRadius = (shape: TableView['shape']) => ({ round: '9999px', square: '16px', rect: '16px', booth: '22px', bar: '10px' })[shape];

export function tableLabel(t: TableView, f: Format, tr: (k: string) => string): string {
  return [t.name, tr(`floor:state.${t.state}`), t.order ? f.money(t.order.total) : ''].filter(Boolean).join(', ');
}
/** Plan üzerindeki masa; en çok üç bilgi: ad, tutar, süre. */
export function PlanTable({ t, f, now, dim, joined, handlers }: { t: TableView; f: Format; now: number; dim: boolean; joined: string[]; handlers: object }) {
  const { t: tr } = useTranslation('floor');
  const small = Math.min(t.w, t.h) < 92;
  return (
    <div className={clsx('absolute transition-opacity', dim && 'opacity-30')} style={{ left: t.x, top: t.y, width: t.w, height: t.h, transform: t.rotation ? `rotate(${t.rotation}deg)` : undefined }}>
      <Chairs shape={t.shape} seats={t.seats} w={t.w} h={t.h} filled={t.order ? Math.max(1, t.order.guests) : 0} tone={DOT[t.state]} />
      <button type="button" {...handlers} aria-label={tableLabel(t, f, tr)} className={clsx('relative flex size-full flex-col items-center justify-center border-2 leading-none shadow-tile transition-transform active:scale-95', FILL[t.state])} style={{ borderRadius: tileRadius(t.shape) }}>
        <span className="flex size-full flex-col items-center justify-center" style={{ transform: t.rotation ? `rotate(${-t.rotation}deg)` : undefined }}>
          <span className={clsx('num flex items-center gap-1 font-bold', small ? 'text-[24px]' : 'text-[30px]')}>{t.name}<StateIcon t={t} className="size-5" /></span>
          {t.order ? <span className={clsx('num mt-1.5 font-semibold', small ? 'text-[17px]' : 'text-[21px]')}>{f.short(t.order.total)}</span> : t.reservation ? <span className="num mt-1 text-[17px] font-semibold">{f.time(t.reservation.startAt)}</span> : null}
          {t.order && !small ? <span className="mt-1.5 text-[14px] opacity-85">{f.elapsed(now - t.order.openedAt)}</span> : t.reservation && !small ? <span className="mt-1 max-w-[90%] truncate text-[14px]">{t.reservation.name}</span> : null}
        </span>
        {joined.length ? <span className="absolute -top-3 right-0 flex items-center gap-1 rounded-full bg-ink px-2 py-1 text-[13px] font-bold text-card"><Link2 aria-hidden className="size-3.5" />{joined.join(' ')}</span> : null}
      </button>
    </div>
  );
}
/** Telefonda ve liste görünümünde masa kartı. */
export function CardTable({ t, f, now, joined, handlers }: { t: TableView; f: Format; now: number; joined: string[]; handlers: object }) {
  const { t: tr } = useTranslation('floor');
  return (
    <button type="button" {...handlers} aria-label={tableLabel(t, f, tr)} className={clsx('flex h-[104px] min-w-0 flex-col justify-between rounded-card border-2 p-2.5 text-left shadow-tile transition-transform select-none active:scale-[0.97]', FILL[t.state])}>
      <span className="flex items-start justify-between gap-1"><span className="num truncate text-[26px] leading-none font-bold">{t.name}{joined.length ? <span className="text-base opacity-80"> +{joined.join(' ')}</span> : null}</span><StateIcon t={t} className="mt-0.5 size-5 shrink-0" /></span>
      {t.order ? (
        <span><span className="num block text-[20px] leading-tight font-semibold">{f.short(t.order.total)}</span><span className="flex justify-between gap-2 text-[13px] opacity-85"><span>{f.elapsed(now - t.order.openedAt)}</span><span className="truncate">{t.order.waiterName}</span></span></span>
      ) : t.reservation ? <span className="text-sm leading-tight font-medium"><span className="num text-base font-bold">{f.time(t.reservation.startAt)}</span> <span className="block truncate">{t.reservation.name}</span></span>
        : <span className={clsx('text-[13px]', t.state === 'free' ? 'text-muted' : 'font-medium')}>{tr('seats', { count: t.seats })}</span>}
    </button>
  );
}
