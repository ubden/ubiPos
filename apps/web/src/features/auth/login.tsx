import type { Bootstrap } from '@ubipos/contracts';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useNow } from '../../lib/hooks.ts';
import { unlockSound } from '../../lib/sound.ts';
import { errorText } from '../../lib/toast.ts';
import { Avatar, Button, PinPad, PoweredBy } from '../../ui/index.ts';

type Person = Bootstrap['users'][number];
export function Login({ data }: { data: Bootstrap }) {
  const { t } = useTranslation('auth');
  const f = useFormat();
  const now = useNow(1000);
  const qc = useQueryClient();
  const last = data.users.find((u) => u.id === localStorage.getItem('qa-user'));
  const [who, setWho] = useState<Person | null>(data.users.length === 1 ? (data.users[0] ?? null) : (last ?? (matchMedia('(min-width: 1024px)').matches ? (data.users[0] ?? null) : null)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (pin: string) => {
    if (!who) return;
    unlockSound();
    setBusy(true);
    setError(null);
    try {
      await api.post('/auth/login', { userId: who.id, pin });
      localStorage.setItem('qa-user', who.id);
      await qc.invalidateQueries({ queryKey: ['bootstrap'] });
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  return (
    <div className="grid min-h-full lg:grid-cols-[1fr_minmax(420px,0.8fr)]">
      <div className={clsx('flex flex-col bg-rail px-6 py-8 text-white sm:px-10 lg:py-12', who && 'max-lg:hidden')}>
        <div className="flex items-baseline justify-between gap-6">
          <p className="truncate text-xl font-bold">{data.venue?.name}</p>
          <p className="num text-3xl font-semibold">{f.time(now)}</p>
        </div>
        <h1 className="mt-12 mb-6 text-3xl font-extrabold tracking-[-0.015em] lg:mt-auto">{t('who')}</h1>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:mb-auto">
          {data.users.map((u) => (
            <li key={u.id}>
              <button type="button" aria-pressed={who?.id === u.id} onClick={() => { setWho(u); setError(null); }}
                className={clsx('flex h-full w-full flex-col items-start gap-3 rounded-card border p-4 text-left transition-colors', who?.id === u.id ? 'border-white bg-white/16' : 'border-white/12 bg-white/5 hover:bg-white/10')}>
                <Avatar name={u.name} color={u.color} size={46} />
                <span className="min-w-0"><span className="block text-lg leading-tight font-bold break-words">{u.name}</span><span className="text-sm text-rail-text">{u.roleName}</span></span>
              </button>
            </li>
          ))}
        </ul>
        <PoweredBy className="pt-8 text-rail-text max-lg:mt-auto" />
      </div>
      <div className={clsx('relative grid place-content-center bg-card px-6 pt-14 pb-4 lg:py-8', !who && 'max-lg:hidden')}>
        {who ? (
          <>
            {data.users.length > 1 ? <Button tone="ghost" icon={ArrowLeft} className="absolute top-4 left-4 lg:hidden" onClick={() => setWho(null)}>{t('otherUser')}</Button> : null}
            <div className="mb-4 flex flex-col items-center gap-3 text-center"><Avatar name={who.name} color={who.color} size={72} /><div><p className="text-2xl font-extrabold">{who.name}</p><p className="text-muted">{who.demoPin ? t('demoPin', { pin: who.demoPin }) : t('pin')}</p></div></div>
            <PinPad key={who.id} length={who.pinLength} busy={busy} error={error} onSubmit={(p) => void submit(p)} />
            <PoweredBy className="mt-3 text-center text-muted lg:hidden" />
          </>
        ) : <p className="text-lg text-muted">{t('who')}</p>}
      </div>
    </div>
  );
}
