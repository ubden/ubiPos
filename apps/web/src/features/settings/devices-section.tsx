import type { CatalogView, DeviceMode, DeviceView } from '@ubipos/contracts';
import { useQuery } from '@tanstack/react-query';
import { ChefHat, CircleCheck, type LucideIcon, Monitor, Plus, Smartphone, TabletSmartphone, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useNow } from '../../lib/hooks.ts';
import { Badge, Button, confirm, Field, IconButton, Input, Loading, Modal, Notice, Select } from '../../ui/index.ts';
import { Row, Rows } from './parts.tsx';

const ICON: Record<DeviceMode, LucideIcon> = { register: Monitor, waiter: Smartphone, kitchen: ChefHat, terminal: TabletSmartphone };
const MODES: DeviceMode[] = ['waiter', 'terminal', 'kitchen', 'register'];
export interface Info { addresses: string[]; port: number }

/** Telefonun açacağı adres. Geliştirme sırasında sayfanın kendi kapısı kullanılır. */
function useBase(): string | null {
  const { data } = useQuery({ queryKey: ['system', 'info'], queryFn: () => api.get<Info>('/system/info') });
  if (!/^(localhost|127\.|\[::1\])/.test(location.hostname)) return location.origin;
  const ip = data?.addresses[0];
  return ip ? `http://${ip}:${location.port || data?.port}` : null;
}
const useStations = () => useQuery({ queryKey: ['catalog'], queryFn: () => api.get<CatalogView>('/catalog') }).data?.stations ?? [];

function AddDevice({ devices, onClose }: { devices: DeviceView[]; onClose: () => void }) {
  const { t } = useTranslation('settings');
  const f = useFormat();
  const base = useBase();
  const stations = useStations();
  const now = useNow(1000);
  const [mode, setMode] = useState<DeviceMode>('waiter');
  const [name, setName] = useState('');
  const [stationId, setStation] = useState('');
  const [known] = useState(() => new Set(devices.map((d) => d.id)));
  const [pair, setPair] = useState<{ code: string; expiresAt: number } | null>(null);
  const make = useCommand(() => api.post<{ code: string; expiresAt: number }>('/devices/pairings', { name: name.trim() || t(`devices.mode.${mode}`), mode, stationId: mode === 'kitchen' ? stationId || null : null }), { onDone: setPair });
  const joined = pair ? devices.find((d) => !known.has(d.id)) : undefined;
  if (joined) return <Modal open onClose={onClose} size="sm" title={t('devices.add')} footer={<Button tone="primary" size="lg" block onClick={onClose}>{t('common:ok')}</Button>}><div className="grid justify-items-center gap-3 py-6 text-center"><CircleCheck aria-hidden className="size-14 text-green-text" /><p className="text-lg font-bold">{t('devices.joined', { name: joined.name })}</p></div></Modal>;
  if (pair) {
    const left = Math.max(0, pair.expiresAt - now);
    const url = base ? `${base}/?pair=${pair.code}` : null;
    return (
      <Modal open onClose={onClose} size="sm" title={t('devices.scan')} footer={left ? undefined : <Button tone="primary" size="lg" block busy={make.isPending} onClick={() => make.mutate()}>{t('devices.newCode')}</Button>}>
        {left ? (
          <div className="text-center">
            {url ? <img src={`/api/qr.svg?text=${encodeURIComponent(url)}`} alt={t('devices.qr')} className="mx-auto size-56 rounded-ctl bg-white p-1" /> : <Notice hue="amber">{t('devices.noNetwork')}</Notice>}
            <p className="mt-4 text-pretty text-muted">{t('devices.scanBody')}</p>
            {base ? <p className="num mt-2 text-lg font-semibold break-all">{base}</p> : null}
            <p className="num mt-1 text-3xl font-bold tracking-[0.14em]">{pair.code.slice(0, 4)} {pair.code.slice(4)}</p>
            <p className="mt-3 text-sm text-muted">{t('devices.validUntil', { at: f.time(pair.expiresAt) })}</p>
          </div>
        ) : <p className="py-6 text-center text-pretty">{t('devices.expired')}</p>}
      </Modal>
    );
  }
  return (
    <Modal open onClose={onClose} title={t('devices.add')} footer={<Button tone="primary" size="lg" block busy={make.isPending} onClick={() => make.mutate()}>{t('devices.getCode')}</Button>}>
      <div className="space-y-5">
        <div role="radiogroup" aria-label={t('devices.which')} className="grid gap-2 sm:grid-cols-2">{MODES.map((m) => {
          const Icon = ICON[m];
          return <button key={m} type="button" role="radio" aria-checked={m === mode} onClick={() => setMode(m)} className="flex min-h-20 items-center gap-3 rounded-card border-2 border-line p-3.5 text-left hover:border-line-strong aria-checked:border-primary aria-checked:bg-primary-soft"><Icon aria-hidden className="size-7 shrink-0" strokeWidth={1.8} /><span><span className="block font-bold">{t(`devices.mode.${m}`)}</span><span className="block text-sm text-pretty text-muted">{t(`devices.modeHint.${m}`)}</span></span></button>;
        })}</div>
        <Field label={t('devices.name')} hint={t('devices.nameHint')}><Input value={name} maxLength={60} placeholder={t(`devices.mode.${mode}`)} onChange={(e) => setName(e.target.value)} /></Field>
        {mode === 'kitchen' && stations.length > 1 ? <Field label={t('devices.station')}><Select value={stationId} onChange={setStation} options={[{ value: '', label: t('devices.allStations') }, ...stations.map((s) => ({ value: s.id, label: s.name }))]} /></Field> : null}
      </div>
    </Modal>
  );
}
function EditDevice({ device, onClose }: { device: DeviceView; onClose: () => void }) {
  const { t } = useTranslation('settings');
  const stations = useStations();
  const registers = useQuery({ queryKey: ['registers'], queryFn: () => api.get<{ id: string; name: string }[]>('/registers') });
  const [name, setName] = useState(device.name);
  const [stationId, setStation] = useState(device.stationId ?? '');
  const [registerId, setRegister] = useState(device.registerId ?? '');
  const save = useCommand(() => api.patch(`/devices/${device.id}`, { name: name.trim(), stationId: stationId || null, registerId: registerId || null }), { refresh: [['devices']], onDone: onClose });
  const del = useCommand(() => api.del(`/devices/${device.id}`), { refresh: [['devices']], onDone: onClose });
  const remove = async () => (await confirm(t('devices.removeAsk', { name: device.name }), { body: t('devices.removeBody'), yes: t('devices.remove') })) && del.mutate();
  return (
    <Modal open onClose={onClose} size="sm" title={device.name} footer={<>{device.current ? null : <IconButton icon={Trash2} label={t('devices.remove')} className="mr-auto text-coral-text" onClick={() => void remove()} />}<Button tone="primary" busy={save.isPending} disabled={!name.trim()} onClick={() => save.mutate()}>{t('common:save')}</Button></>}>
      <div className="space-y-4">
        <Field label={t('devices.name')}><Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></Field>
        {device.mode === 'kitchen' ? <Field label={t('devices.station')}><Select value={stationId} onChange={setStation} options={[{ value: '', label: t('devices.allStations') }, ...stations.map((s) => ({ value: s.id, label: s.name }))]} /></Field>
          : <Field label={t('devices.register')} hint={t('devices.registerHint')}><Select value={registerId} onChange={setRegister} options={[{ value: '', label: t('common:none') }, ...(registers.data ?? []).map((r) => ({ value: r.id, label: r.name }))]} /></Field>}
      </div>
    </Modal>
  );
}
export default function DevicesSection() {
  const { t } = useTranslation('settings');
  const f = useFormat();
  const now = useNow();
  const { data } = useQuery({ queryKey: ['devices'], queryFn: () => api.get<DeviceView[]>('/devices') });
  const [adding, setAdding] = useState(false);
  const [edit, setEdit] = useState<DeviceView | null>(null);
  if (!data) return <Loading />;
  return (
    <>
      <Rows>{data.map((d) => {
        const Icon = ICON[d.mode];
        const live = d.lastSeenAt !== null && now - d.lastSeenAt < 3 * 60_000;
        return <Row key={d.id} onClick={() => setEdit(d)} icon={<Icon aria-hidden className="size-6 text-muted" />} title={d.name} sub={t(`devices.mode.${d.mode}`)} end={d.current ? <Badge hue="primary">{t('devices.this')}</Badge> : live ? <Badge hue="green">{t('devices.live')}</Badge> : <span className="num shrink-0 text-sm text-muted">{d.lastSeenAt ? f.dateTime(d.lastSeenAt) : ''}</span>} />;
      })}</Rows>
      <Button tone="primary" icon={Plus} onClick={() => setAdding(true)}>{t('devices.add')}</Button>
      {adding ? <AddDevice devices={data} onClose={() => setAdding(false)} /> : null}
      {edit ? <EditDevice device={edit} onClose={() => setEdit(null)} /> : null}
    </>
  );
}
