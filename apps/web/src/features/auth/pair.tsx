import { useQueryClient } from '@tanstack/react-query';
import { Link2, Monitor } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useCommand } from '../../lib/hooks.ts';
import { Button, PoweredBy } from '../../ui/index.ts';

/** Yeni cihaz: kod yazılır ya da kasadaki QR okutulur (?pair=KOD). */
export function Pair({ canSelfPair }: { canSelfPair: boolean }) {
  const { t } = useTranslation('auth');
  const qc = useQueryClient();
  const [code, setCode] = useState('');
  const done = () => {
    history.replaceState(null, '', '/');
    void qc.invalidateQueries({ queryKey: ['bootstrap'] });
  };
  const pair = useCommand((c: string) => api.post('/auth/pair', { code: c }), { onDone: done });
  const self = useCommand(() => api.post('/auth/self-pair', { name: t('common:nav.cash') }), { onDone: done });
  const tried = useRef(false);
  const { mutate } = pair;
  useEffect(() => {
    const c = new URLSearchParams(location.search).get('pair');
    if (!c || tried.current) return;
    tried.current = true;
    setCode(c);
    mutate(c);
  }, [mutate]);
  return (
    <main className="grid min-h-full grid-cols-1 content-center justify-items-center gap-6 bg-rail p-5">
      <div className="w-full max-w-md rounded-[18px] bg-card p-6 shadow-pop sm:p-8">
        <h1 className="text-2xl font-extrabold tracking-[-0.01em]">{t('pair.title')}</h1>
        {canSelfPair ? (
          <div className="mt-5 border-b border-line pb-6">
            <Button tone="primary" size="lg" block icon={Monitor} busy={self.isPending} onClick={() => self.mutate()}>{t('pair.local')}</Button>
            <p className="mt-2 text-center text-sm text-muted">{t('pair.localBody')}</p>
          </div>
        ) : null}
        <form className="mt-5" onSubmit={(e) => { e.preventDefault(); if (code.length >= 6) pair.mutate(code); }}>
          <p className="mb-4 leading-relaxed text-pretty text-muted">{canSelfPair ? t('pair.or') : t('pair.body')}</p>
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 12))} aria-label={t('pair.code')} placeholder={t('pair.code')} autoCapitalize="characters" autoComplete="off" spellCheck={false}
            className="num mb-3 h-16 w-full rounded-ctl border-2 border-line-strong bg-card text-center text-3xl font-bold tracking-[0.18em] placeholder:text-lg placeholder:font-medium placeholder:tracking-normal" />
          <Button type="submit" tone={canSelfPair ? 'plain' : 'primary'} size="lg" block icon={Link2} busy={pair.isPending} disabled={code.length < 6}>{t('pair.button')}</Button>
        </form>
      </div>
      <PoweredBy className="text-rail-text" />
    </main>
  );
}
