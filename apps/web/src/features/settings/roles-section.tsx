import { APPROVABLE, PERMISSION_GROUPS, PERMISSIONS, type Permission, type PermissionGroup, type RoleView, type UserView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import { KeyRound, Plus, RotateCcw, Trash2, UserRoundCog } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useCommand } from '../../lib/hooks.ts';
import { Badge, Button, Checkbox, Field, IconButton, Input, Loading, Modal, Notice } from '../../ui/index.ts';
import { Row, Rows } from './parts.tsx';

function RolePanel({ role, isNew, onClose }: { role: RoleView; isNew: boolean; onClose: () => void }) {
  const { t } = useTranslation('settings');
  const [name, setName] = useState(role.name);
  const [on, setOn] = useState(() => new Set<Permission>(role.permissions));
  const refresh = [['roles'], ['users']];
  const save = useCommand(() => api.put(`/roles/${role.id}`, { name: name.trim(), permissions: PERMISSIONS.filter((p) => on.has(p)) }), { refresh, onDone: onClose });
  const reset = useCommand(() => api.post(`/roles/${role.id}/reset`), { refresh, onDone: onClose });
  const del = useCommand(() => api.del(`/roles/${role.id}`), { refresh, onDone: onClose });
  const owner = role.key === 'owner';
  const toggle = (list: readonly Permission[], v: boolean) => setOn((s) => {
    const next = new Set(s);
    for (const p of list) if (v) next.add(p); else next.delete(p);
    return next;
  });
  return (
    <Modal open side onClose={onClose} title={isNew ? t('roles.new') : role.name}
      footer={owner ? undefined : <>{role.key ? <Button icon={RotateCcw} tone="ghost" className="mr-auto" busy={reset.isPending} onClick={() => reset.mutate()}>{t('roles.reset')}</Button> : isNew ? null : <IconButton icon={Trash2} label={t('common:delete')} className="mr-auto text-coral-text" busy={del.isPending} onClick={() => del.mutate()} />}<Button tone="primary" busy={save.isPending} disabled={!name.trim()} onClick={() => save.mutate()}>{t('common:save')}</Button></>}>
      {owner ? <Notice>{t('roles.ownerAll')}</Notice> : (
        <div className="space-y-5">
          <Field label={t('common:name')}><Input autoFocus={isNew} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></Field>
          <p className="flex items-center gap-2 text-[15px] text-muted"><KeyRound aria-hidden className="size-5 shrink-0" />{t('roles.approvable')}</p>
          {(Object.keys(PERMISSION_GROUPS) as PermissionGroup[]).map((g) => {
            const list = PERMISSION_GROUPS[g] as readonly Permission[];
            const all = list.every((p) => on.has(p));
            return (
              <fieldset key={g} className="rounded-card border border-line px-4 py-2">
                <legend className="sr-only">{t(`permissions:groups.${g}`)}</legend>
                <div className="flex items-center justify-between gap-3"><span className="font-bold">{t(`permissions:groups.${g}`)}</span><Button size="sm" tone="ghost" onClick={() => toggle(list, !all)}>{all ? t('roles.none') : t('roles.all')}</Button></div>
                {list.map((p) => <Checkbox key={p} checked={on.has(p)} onChange={(v) => toggle([p], v)} label={<span className="flex items-center gap-2">{t(`permissions:${p}`)}{!on.has(p) && APPROVABLE.includes(p) ? <KeyRound aria-label={t('roles.withPin')} className="size-4 text-muted" /> : null}</span>} />)}
              </fieldset>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
export default function RolesSection() {
  const { t } = useTranslation('settings');
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api.get<RoleView[]>('/roles') });
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<UserView[]>('/users') });
  const [edit, setEdit] = useState<{ r: RoleView; isNew: boolean } | null>(null);
  if (!roles.data) return <Loading />;
  return (
    <>
      <Rows>{roles.data.map((r) => {
        const count = users.data?.filter((u) => u.roleId === r.id && u.active).length ?? 0;
        return <Row key={r.id} onClick={() => setEdit({ r, isNew: false })} icon={<UserRoundCog aria-hidden className="size-6 text-muted" />} title={r.name} sub={r.key === 'owner' ? t('roles.ownerAll') : t('roles.count', { count: r.permissions.length })} end={count ? <Badge>{t('roles.people', { count })}</Badge> : null} />;
      })}</Rows>
      <Button tone="primary" icon={Plus} onClick={() => setEdit({ isNew: true, r: { id: newId(), key: null, name: '', permissions: [] } })}>{t('roles.new')}</Button>
      {edit ? <RolePanel key={edit.r.id} role={edit.r} isNew={edit.isNew} onClose={() => setEdit(null)} /> : null}
    </>
  );
}
