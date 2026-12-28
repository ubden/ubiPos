import clsx from 'clsx';
import type { ReactNode } from 'react';
import { Card } from '../../ui/index.ts';

/** Ayar grubu: başlık, isteğe bağlı açıklama ve alanlar. */
export function Group({ title, hint, action, children, className }: { title?: ReactNode; hint?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className="mb-5 p-5">
      {title ? <div className="mb-4 flex flex-wrap items-start gap-3"><div className="min-w-0 flex-1 basis-52"><h2 className="text-lg font-bold">{title}</h2>{hint ? <p className="mt-0.5 text-[15px] text-pretty text-muted">{hint}</p> : null}</div>{action}</div> : null}
      <div className={clsx('space-y-4', className)}>{children}</div>
    </Card>
  );
}
export const Two = ({ children }: { children: ReactNode }) => <div className="grid gap-4 sm:grid-cols-2">{children}</div>;
/** Dokununca açılan satır listesi. */
export const Rows = ({ children }: { children: ReactNode }) => <ul className="mb-5 divide-y divide-line overflow-hidden rounded-card border border-line bg-card">{children}</ul>;
export function Row({ onClick, icon, title, sub, end, muted }: { onClick?: () => void; icon?: ReactNode; title: ReactNode; sub?: ReactNode; end?: ReactNode; muted?: boolean }) {
  const body = <>{icon}<span className={clsx('min-w-0 flex-1', muted && 'opacity-55')}><span className="block truncate font-semibold">{title}</span>{sub ? <span className="block truncate text-[15px] text-muted">{sub}</span> : null}</span>{end}</>;
  const cls = 'flex min-h-16 w-full items-center gap-3.5 px-4 py-2.5 text-left';
  return <li>{onClick ? <button type="button" onClick={onClick} className={clsx(cls, 'hover:bg-sunk')}>{body}</button> : <div className={cls}>{body}</div>}</li>;
}
