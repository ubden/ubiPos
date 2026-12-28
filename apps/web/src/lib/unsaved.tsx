import { useBlocker } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Modal } from '../ui/index.ts';

/** Kaydedilmemiş değişiklikle ekrandan çıkarken sorar; sekme kapanırken tarayıcının kendi uyarısı çıkar. */
export function UnsavedGuard({ dirty, onSave }: { dirty: boolean; onSave: () => Promise<boolean> }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const b = useBlocker({ shouldBlockFn: () => dirty, enableBeforeUnload: () => dirty, withResolver: true });
  if (b.status !== 'blocked') return dirty ? <span hidden data-unsaved /> : null;
  const save = async () => {
    setBusy(true);
    const ok = await onSave().finally(() => setBusy(false));
    if (ok) b.proceed();
    else b.reset();
  };
  return (
    <Modal open onClose={b.reset} title={t('common:unsaved.title')} size="sm" footer={<><Button onClick={b.proceed}>{t('common:unsaved.leave')}</Button><Button tone="primary" busy={busy} onClick={() => void save()}>{t('common:unsaved.save')}</Button></>}>
      <p className="leading-relaxed text-pretty">{t('common:unsaved.body')}</p>
    </Modal>
  );
}
