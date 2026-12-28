import { newId } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import { Plus, Wallet } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useCommand } from '../../lib/hooks.ts';
import { Badge, Button, Field, Input, Loading, Modal, Select, Switch } from '../../ui/index.ts';
import { METHOD_ICON, type PaymentMethod } from '../pos/pay.tsx';
import { Row, Rows } from './parts.tsx';
import type { PrinterView } from './printers-section.tsx';

const KINDS = ['cash', 'card', 'meal_card', 'transfer', 'account', 'platform'] as const;
interface Register { id: string; name: string; receiptPrinterId: string | null; sort: number }

function MethodDialog({ method, isNew, onClose }: { method: PaymentMethod; isNew: boolean; onClose: () => void }) {
  const { t } = useTranslation('settings');
  const [m, set] = useState(method);
  const save = useCommand(() => api.put(`/payment-methods/${m.id}`, { name: m.name.trim(), kind: m.kind, opensDrawer: m.opensDrawer, active: m.active, sort: m.sort }), { onDone: onClose, refresh: [['payment-methods']] });
  return (
    <Modal open onClose={onClose} size="sm" title={isNew ? t('payments.new') : method.name} footer={<Button tone="primary" size="lg" block busy={save.isPending} disabled={!m.name.trim()} onClick={() => save.mutate()}>{t('common:save')}</Button>}>
      <div className="space-y-4">
        <Field label={t('common:name')}><Input autoFocus={isNew} value={m.name} maxLength={60} onChange={(e) => set({ ...m, name: e.target.value })} /></Field>
        <Field label={t('payments.kind')} hint={isNew ? t(`payments.kindHint.${m.kind}`) : t('payments.kindFixed')}><Select disabled={!isNew} value={m.kind} onChange={(kind) => set({ ...m, kind })} options={KINDS.map((k) => ({ value: k, label: t(`payments.kinds.${k}`) }))} /></Field>
        <div>
          <Switch label={t('payments.drawer')} checked={m.opensDrawer} onChange={(opensDrawer) => set({ ...m, opensDrawer })} />
          <Switch label={t('payments.active')} checked={m.active} onChange={(active) => set({ ...m, active })} />
        </div>
      </div>
    </Modal>
  );
}
function RegisterDialog({ register, isNew, only, onClose }: { register: Register; isNew: boolean; only: boolean; onClose: () => void }) {
  const { t } = useTranslation('settings');
  const [r, set] = useState(register);
  const { data } = useQuery({ queryKey: ['printing', 'printers'], queryFn: () => api.get<{ printers: PrinterView[] }>('/printers') });
  const save = useCommand(() => api.put(`/registers/${r.id}`, { name: r.name.trim(), receiptPrinterId: r.receiptPrinterId, sort: r.sort }), { onDone: onClose, refresh: [['registers']] });
  const del = useCommand(() => api.del(`/registers/${r.id}`), { onDone: onClose, refresh: [['registers']] });
  return (
    <Modal open onClose={onClose} size="sm" title={isNew ? t('payments.newRegister') : register.name}
      footer={<>{isNew || only ? null : <Button tone="ghost" className="mr-auto text-coral-text" busy={del.isPending} onClick={() => del.mutate()}>{t('common:delete')}</Button>}<Button tone="primary" busy={save.isPending} disabled={!r.name.trim()} onClick={() => save.mutate()}>{t('common:save')}</Button></>}>
      <div className="space-y-4">
        <Field label={t('common:name')}><Input autoFocus={isNew} value={r.name} maxLength={60} onChange={(e) => set({ ...r, name: e.target.value })} /></Field>
        <Field label={t('payments.receiptPrinter')}><Select value={r.receiptPrinterId ?? ''} onChange={(x) => set({ ...r, receiptPrinterId: x || null })} options={[{ value: '', label: t('payments.anyPrinter') }, ...(data?.printers ?? []).map((p) => ({ value: p.id, label: p.name }))]} /></Field>
      </div>
    </Modal>
  );
}
export default function PaymentsSection() {
  const { t } = useTranslation('settings');
  const methods = useQuery({ queryKey: ['payment-methods'], queryFn: () => api.get<PaymentMethod[]>('/payment-methods') });
  const registers = useQuery({ queryKey: ['registers'], queryFn: () => api.get<Register[]>('/registers') });
  const [edit, setEdit] = useState<{ m: PaymentMethod; isNew: boolean } | null>(null);
  const [reg, setReg] = useState<{ r: Register; isNew: boolean } | null>(null);
  if (!methods.data || !registers.data) return <Loading />;
  return (
    <>
      <div className="mb-2 flex items-center justify-between gap-3"><h2 className="text-lg font-bold">{t('payments.methods')}</h2><Button icon={Plus} onClick={() => setEdit({ isNew: true, m: { id: newId(), name: '', kind: 'card', opensDrawer: false, active: true, sort: methods.data.length } })}>{t('common:add')}</Button></div>
      <Rows>{methods.data.map((m) => {
        const Icon = METHOD_ICON[m.kind];
        return <Row key={m.id} muted={!m.active} onClick={() => setEdit({ m, isNew: false })} icon={<Icon aria-hidden className="size-6 text-muted" />} title={m.name} sub={[t(`payments.kinds.${m.kind}`) !== m.name && t(`payments.kinds.${m.kind}`), m.opensDrawer && t('payments.drawerShort')].filter(Boolean).join(', ')} end={m.active ? null : <Badge>{t('payments.off')}</Badge>} />;
      })}</Rows>
      <div className="mt-8 mb-2 flex items-center justify-between gap-3"><h2 className="text-lg font-bold">{t('payments.registers')}</h2><Button icon={Plus} onClick={() => setReg({ isNew: true, r: { id: newId(), name: '', receiptPrinterId: null, sort: registers.data.length } })}>{t('common:add')}</Button></div>
      <Rows>{registers.data.map((r) => <Row key={r.id} onClick={() => setReg({ r, isNew: false })} icon={<Wallet aria-hidden className="size-6 text-muted" />} title={r.name} />)}</Rows>
      {edit ? <MethodDialog method={edit.m} isNew={edit.isNew} onClose={() => setEdit(null)} /> : null}
      {reg ? <RegisterDialog register={reg.r} isNew={reg.isNew} only={registers.data.length < 2} onClose={() => setReg(null)} /> : null}
    </>
  );
}
