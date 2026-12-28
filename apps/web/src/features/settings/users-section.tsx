import { type FloorView, PERMISSION_GROUPS, type Permission, type PermissionGroup, type RoleView, type UserView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { LANGUAGES } from '@ubipos/i18n';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useCommand } from '../../lib/hooks.ts';
import { useSession } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Avatar, Badge, Button, Checkbox, ColorPicker, Field, Input, Loading, Modal, Notice, PALETTE, Segmented, Select, Switch } from '../../ui/index.ts';
import { Row, Rows } from './parts.tsx';

type Draft = UserView & { pin: string };
type Tri = 'role' | 'allow' | 'deny';

function UserPanel({ user, isNew, roles, onClose }: { user: UserView; isNew: boolean; roles: RoleView[]; onClose: () => void }) {
  const { t } = useTranslation('settings');
  const { user: me } = useSession();
  const [u, set] = useState<Draft>({ ...user, pin: '' });
  const floor = useQuery({ queryKey: ['floor'], queryFn: () => api.get<FloorView>('/floor') });
  const patch = (p: Partial<Draft>) => set((x) => ({ ...x, ...p }));
  const role = roles.find((r) => r.id === u.roleId);
  const locked = user.isOwner && me?.id !== user.id;
  const save = useCommand(() => api.put(`/users/${u.id}`, { name: u.name.trim(), color: u.color, roleId: u.roleId, language: u.language, active: u.active, grants: u.grants, denies: u.denies, areaIds: u.areaIds, ...(u.pin ? { pin: u.pin } : {}) }), {
    refresh: [['users']], onDone: () => { toast(t('common:saved')); onClose(); },
  });
  const state = (p: Permission): Tri => (u.grants.includes(p) ? 'allow' : u.denies.includes(p) ? 'deny' : 'role');
  const setState = (p: Permission, v: Tri) => patch({ grants: v === 'allow' ? [...u.grants.filter((x) => x !== p), p] : u.grants.filter((x) => x !== p), denies: v === 'deny' ? [...u.denies.filter((x) => x !== p), p] : u.denies.filter((x) => x !== p) });
  const pinOk = isNew ? /^\d{4,8}$/.test(u.pin) : !u.pin || /^\d{4,8}$/.test(u.pin);
  return (
    <Modal open side onClose={onClose} title={isNew ? t('users.new') : user.name} footer={<Button tone="primary" size="lg" block busy={save.isPending} disabled={locked || !u.name.trim() || !pinOk || !u.roleId} onClick={() => save.mutate()}>{t('common:save')}</Button>}>
      <div className="space-y-5">
        {locked ? <Notice hue="amber">{t('errors:OWNER_ONLY')}</Notice> : null}
        <Field label={t('common:name')}><Input autoFocus={isNew} value={u.name} maxLength={60} autoComplete="off" onChange={(e) => patch({ name: e.target.value })} /></Field>
        <Field label={isNew ? t('users.pin') : t('users.newPin')} hint={isNew ? t('users.pinHint') : t('users.newPinHint')}><Input value={u.pin} inputMode="numeric" autoComplete="off" maxLength={8} className="num max-w-48 text-xl tracking-[0.2em]" onChange={(e) => patch({ pin: e.target.value.replace(/\D/g, '') })} /></Field>
        {user.isOwner ? null : (
          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold">{t('users.role')}</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{roles.map((r) => <button key={r.id} type="button" role="radio" aria-checked={r.id === u.roleId} onClick={() => patch({ roleId: r.id })} className="min-h-12 rounded-ctl border border-line-strong px-3 font-semibold hover:bg-sunk aria-checked:border-primary aria-checked:bg-primary-soft aria-checked:text-primary-text">{r.name}</button>)}</div>
          </fieldset>
        )}
        <ColorPicker label={t('common:color')} value={u.color} onChange={(color) => patch({ color })} />
        <Field label={t('users.language')} className="max-w-xs"><Select value={u.language ?? ''} onChange={(l) => patch({ language: l || null })} options={[{ value: '', label: t('users.venueLanguage') }, ...LANGUAGES.map((l) => ({ value: l.code, label: l.name }))]} /></Field>
        {floor.data && floor.data.areas.length > 1 ? (
          <div>
            <p className="text-sm font-semibold">{t('users.areas')}</p><p className="mb-1 text-sm text-muted">{t('users.areasHint')}</p>
            <div className="flex flex-wrap gap-x-6">{floor.data.areas.map((a) => <Checkbox key={a.id} label={a.name} checked={u.areaIds.includes(a.id)} onChange={(on) => patch({ areaIds: on ? [...u.areaIds, a.id] : u.areaIds.filter((x) => x !== a.id) })} />)}</div>
          </div>
        ) : null}
        <details className="rounded-card border border-line p-4">
          <summary className="cursor-pointer font-semibold">{t('users.exceptions')}{u.grants.length + u.denies.length ? <Badge hue="primary" className="ml-2">{u.grants.length + u.denies.length}</Badge> : null}</summary>
          <p className="mt-2 text-[15px] text-muted">{t('users.exceptionsHint')}</p>
          {(Object.keys(PERMISSION_GROUPS) as PermissionGroup[]).map((g) => (
            <div key={g} className="mt-4">
              <p className="mb-1 text-sm font-semibold text-muted">{t(`permissions:groups.${g}`)}</p>
              {(PERMISSION_GROUPS[g] as readonly Permission[]).map((p) => {
                const has = role?.permissions.includes(p);
                return <div key={p} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line py-2 first-of-type:border-0"><span className="min-w-40 flex-1 text-[15px] font-medium">{t(`permissions:${p}`)}</span><Segmented size="sm" label={t(`permissions:${p}`)} value={state(p)} onChange={(v) => setState(p, v)} options={[{ value: 'role', label: has ? t('users.roleYes') : t('users.roleNo') }, has ? { value: 'deny', label: t('users.deny') } : { value: 'allow', label: t('users.allow') }]} /></div>;
              })}
            </div>
          ))}
        </details>
        {user.isOwner ? null : <Switch label={t('users.active')} hint={t('users.activeHint')} checked={u.active} onChange={(active) => patch({ active })} />}
      </div>
    </Modal>
  );
}
export default function UsersSection() {
  const { t } = useTranslation('settings');
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<UserView[]>('/users') });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api.get<RoleView[]>('/roles') });
  const [edit, setEdit] = useState<{ u: UserView; isNew: boolean } | null>(null);
  if (!users.data || !roles.data) return <Loading />;
  const waiter = roles.data.find((r) => r.key === 'waiter') ?? roles.data[0];
  const add = () => setEdit({ isNew: true, u: { id: newId(), name: '', color: PALETTE[users.data.length % PALETTE.length] as string, roleId: waiter?.id ?? '', language: null, active: true, isOwner: false, grants: [], denies: [], areaIds: [] } });
  return (
    <>
      <Rows>{users.data.map((u) => <Row key={u.id} muted={!u.active} onClick={() => setEdit({ u, isNew: false })} icon={<Avatar name={u.name} color={u.color} />} title={u.name} sub={u.isOwner ? t('users.owner') : roles.data.find((r) => r.id === u.roleId)?.name} end={u.active ? null : <Badge>{t('users.passive')}</Badge>} />)}</Rows>
      <Button tone="primary" icon={Plus} onClick={add}>{t('users.new')}</Button>
      {edit ? <UserPanel key={edit.u.id} user={edit.u} isNew={edit.isNew} roles={roles.data} onClose={() => setEdit(null)} /> : null}
    </>
  );
}
