import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useApproval } from '../lib/approval.ts';
import { api } from '../lib/api.ts';
import { useBootstrap } from '../lib/session.ts';
import { errorText } from '../lib/toast.ts';
import { Modal, PinPad } from '../ui/index.ts';

/** Yetki yetmediğinde yönetici aynı cihazda PIN'ini girer; onay tek işlem içindir. */
export function ApprovalHost() {
  const { t } = useTranslation('auth');
  const ask = useApproval((s) => s.ask);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lengths = new Set(useBootstrap().data?.users.map((u) => u.pinLength));
  const length = lengths.size === 1 ? ([...lengths][0] ?? null) : null;
  if (!ask) return null;
  const submit = async (pin: string) => {
    setBusy(true);
    setError(null);
    try {
      const { token } = await api.post<{ token: string }>('/auth/approve', { pin, permission: ask.permission });
      ask.resolve(token);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={() => { setError(null); ask.resolve(null); }} size="sm" title={t('approval.title')} subtitle={t(`permissions:${ask.permission}`)}>
      <p className="mb-4 text-center text-pretty text-muted">{t('approval.body')}</p>
      <PinPad onSubmit={(p) => void submit(p)} busy={busy} error={error} length={length} className="mx-auto" />
    </Modal>
  );
}
