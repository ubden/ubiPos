import type { BackupFileView, BackupTargetInput, BackupTargetView, BackupView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Cloud, Download, FolderOpen, HardDrive, type LucideIcon, Plus, RefreshCw, RotateCcw, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, api } from '../../lib/api.ts';
import { SaveBar, useDraft } from '../../lib/draft.tsx';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { errorText, showError, toast } from '../../lib/toast.ts';
import { Badge, Button, confirm, Empty, Field, IconButton, Input, Loading, Modal, Notice, NumberInput, Select, Switch } from '../../ui/index.ts';
import { Group, Row, Rows, Two } from './parts.tsx';

type Kind = BackupTargetView['kind'];
const ICON: Record<Kind, LucideIcon> = { folder: FolderOpen, smb: HardDrive, s3: Cloud };
interface Form { name: string; kind: Kind; active: boolean; keep: number; path: string; user: string; endpoint: string; region: string; bucket: string; prefix: string; accessKey: string; pathStyle: boolean; secret: string }
const formOf = (t: BackupTargetView | null, kind: Kind, name: string): Form => {
  const c = (t?.config ?? {}) as Partial<Form>;
  return {
    name: t?.name ?? name, kind: t?.kind ?? kind, active: t?.active ?? true, keep: t?.keep ?? 30, path: c.path ?? '', user: c.user ?? '', endpoint: c.endpoint ?? '', region: c.region ?? 'us-east-1', bucket: c.bucket ?? '',
    prefix: c.prefix ?? '', accessKey: c.accessKey ?? '', pathStyle: c.pathStyle ?? true, secret: '',
  };
};
function bodyOf(f: Form): BackupTargetInput {
  const common = { name: f.name.trim(), active: f.active, keep: f.keep, ...(f.secret ? { secret: f.secret } : {}) };
  if (f.kind === 'folder') return { ...common, kind: 'folder', config: { path: f.path } };
  if (f.kind === 'smb') return { ...common, kind: 'smb', config: { path: f.path, user: f.user } };
  return { ...common, kind: 's3', config: { endpoint: f.endpoint, region: f.region, bucket: f.bucket, prefix: f.prefix, accessKey: f.accessKey, pathStyle: f.pathStyle } };
}
/** Sunucunun kısa hata kodunu kişinin anlayacağı cümleye çevirir. */
function useReason() {
  const { t } = useTranslation('settings');
  return (code: string) => t(`backup.reason.${code}`, { defaultValue: t('backup.reason.other', { code }) });
}

function TargetPanel({ target, kind, onClose }: { target: BackupTargetView | null; kind: Kind; onClose: () => void }) {
  const { t } = useTranslation('settings');
  const reason = useReason();
  const [id] = useState(() => target?.id ?? newId());
  const [f, set] = useState(() => formOf(target, kind, t(`backup.kind.${kind}`)));
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const patch = (p: Partial<Form>) => {
    set((x) => ({ ...x, ...p }));
    setResult(null);
  };
  const refresh = [['settings', 'backup']];
  const test = useCommand(() => api.post(`/backup-targets/${id}/test`, bodyOf(f)), {
    onDone: () => setResult({ ok: true, text: t('backup.testOk') }),
    onError: (e) => setResult({ ok: false, text: e instanceof ApiError && e.code === 'BACKUP_TARGET' ? reason(String(e.params.reason)) : errorText(e) }),
  });
  const save = useCommand(() => api.put(`/backup-targets/${id}`, bodyOf(f)), { refresh, onDone: () => { toast(t('common:saved')); onClose(); } });
  const del = useCommand(() => api.del(`/backup-targets/${id}`), { refresh, onDone: onClose });
  const remove = async () => (await confirm(t('backup.removeAsk', { name: f.name }), { body: t('backup.removeBody'), yes: t('backup.remove') })) && del.mutate();
  const needSecret = f.kind === 's3' && !target?.hasSecret && !f.secret;
  const ok = !!f.name.trim() && (f.kind === 's3' ? !!f.bucket && !!f.accessKey && !!f.region && !needSecret : !!f.path.trim());
  const secretField = (label: string) => <Field label={label} hint={target?.hasSecret ? t('backup.secretKept') : undefined}><Input type="password" autoComplete="new-password" value={f.secret} maxLength={400} placeholder={target?.hasSecret ? '••••••••' : ''} onChange={(e) => patch({ secret: e.target.value })} /></Field>;
  return (
    <Modal open side onClose={onClose} title={target ? target.name : t(`backup.kind.${kind}`)}
      footer={<>{target ? <IconButton icon={Trash2} label={t('backup.remove')} className="mr-auto text-coral-text" onClick={() => void remove()} /> : null}<Button disabled={!ok} busy={test.isPending} onClick={() => test.mutate()}>{t('backup.test')}</Button><Button tone="primary" disabled={!ok} busy={save.isPending} onClick={() => save.mutate()}>{t('common:save')}</Button></>}>
      <div className="space-y-5">
        {result ? <Notice hue={result.ok ? 'green' : 'coral'}>{result.text}</Notice> : null}
        <Field label={t('common:name')}><Input value={f.name} maxLength={60} onChange={(e) => patch({ name: e.target.value })} /></Field>
        {f.kind === 's3' ? (
          <>
            <Field label={t('backup.endpoint')} hint={t('backup.endpointHint')}><Input value={f.endpoint} inputMode="url" autoComplete="off" placeholder="https://s3.eu-central-1.amazonaws.com" onChange={(e) => patch({ endpoint: e.target.value })} /></Field>
            <Two>
              <Field label={t('backup.bucket')}><Input value={f.bucket} autoComplete="off" onChange={(e) => patch({ bucket: e.target.value.trim().toLowerCase() })} /></Field>
              <Field label={t('backup.region')}><Input value={f.region} autoComplete="off" onChange={(e) => patch({ region: e.target.value.trim() })} /></Field>
            </Two>
            <Field label={t('backup.prefix')} hint={t('backup.prefixHint')}><Input value={f.prefix} autoComplete="off" onChange={(e) => patch({ prefix: e.target.value })} /></Field>
            <Field label={t('backup.accessKey')}><Input value={f.accessKey} autoComplete="off" onChange={(e) => patch({ accessKey: e.target.value.trim() })} /></Field>
            {secretField(t('backup.secretKey'))}
            <Switch label={t('backup.pathStyle')} hint={t('backup.pathStyleHint')} checked={f.pathStyle} onChange={(pathStyle) => patch({ pathStyle })} />
          </>
        ) : (
          <>
            <Field label={t(f.kind === 'smb' ? 'backup.smbPath' : 'backup.folderPath')} hint={t(f.kind === 'smb' ? 'backup.smbPathHint' : 'backup.folderPathHint')}><Input value={f.path} autoComplete="off" spellCheck={false} placeholder={f.kind === 'smb' ? '\\\\192.168.1.20\\yedek' : 'E:\\ubiPos'} onChange={(e) => patch({ path: e.target.value })} /></Field>
            {f.kind === 'smb' ? <><Field label={t('backup.user')} hint={t('backup.userHint')}><Input value={f.user} autoComplete="off" onChange={(e) => patch({ user: e.target.value })} /></Field>{f.user ? secretField(t('backup.password')) : null}</> : null}
          </>
        )}
        <Field label={t('backup.keepRemote')} hint={t('backup.keepHint')} className="max-w-60"><NumberInput min={1} max={365} value={f.keep} onChange={(keep) => patch({ keep })} /></Field>
        <Switch label={t('backup.active')} checked={f.active} onChange={(active) => patch({ active })} />
      </div>
    </Modal>
  );
}

const mb = (bytes: number) => bytes / 1_048_576;
function Files({ files, onRestore, onDownload, busy }: { files: BackupFileView[]; onRestore: (f: BackupFileView) => void; onDownload?: (f: BackupFileView) => string; busy: boolean }) {
  const { t } = useTranslation('settings');
  const f = useFormat();
  return (
    <Rows>{files.map((x) => (
      <Row key={x.name} title={f.dateTime(x.at)} sub={`${t(`backup.why.${x.reason}`, { defaultValue: x.reason })}, ${f.number(Math.max(0.1, Math.round(mb(x.size) * 10) / 10))} MB`}
        end={<span className="flex shrink-0 gap-1">{onDownload ? <a href={onDownload(x)} download aria-label={t('backup.download')} title={t('backup.download')} className="grid size-11 place-items-center rounded-ctl hover:bg-sunk"><Download aria-hidden className="size-[22px]" /></a> : null}<IconButton icon={RotateCcw} label={t('backup.restore')} disabled={busy} onClick={() => onRestore(x)} /></span>} />
    ))}</Rows>
  );
}
function Remote({ target, onRestore, busy, onClose }: { target: BackupTargetView; onRestore: (f: BackupFileView) => void; busy: boolean; onClose: () => void }) {
  const { t } = useTranslation('settings');
  const reason = useReason();
  const { data, error } = useQuery({ queryKey: ['settings', 'backup', 'remote', target.id], queryFn: () => api.get<BackupFileView[]>(`/backup-targets/${target.id}/files`), retry: false, staleTime: 0 });
  return (
    <Modal open onClose={onClose} title={t('backup.remoteTitle', { name: target.name })}>
      {error ? <Notice hue="coral">{error instanceof ApiError && error.code === 'BACKUP_TARGET' ? reason(String(error.params.reason)) : errorText(error)}</Notice> : !data ? <Loading /> : data.length ? <Files files={data} onRestore={onRestore} busy={busy} /> : <Empty icon={Archive} title={t('backup.remoteEmpty')} />}
    </Modal>
  );
}

export default function BackupSection() {
  const { data } = useQuery({ queryKey: ['settings', 'backup'], queryFn: () => api.get<BackupView>('/backups') });
  return data ? <Backup data={data} /> : <Loading />;
}
function Backup({ data }: { data: BackupView }) {
  const { t } = useTranslation('settings');
  const f = useFormat();
  const reason = useReason();
  const qc = useQueryClient();
  const refresh = [['settings', 'backup']];
  const d = useDraft({ hour: data.hour, keep: data.keep }, (v) => api.put('/backups/settings', v), ['settings', 'backup']);
  const [edit, setEdit] = useState<{ target: BackupTargetView | null; kind: Kind } | null>(null);
  const [adding, setAdding] = useState(false);
  const [remote, setRemote] = useState<BackupTargetView | null>(null);
  const [restarting, setRestarting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const make = useCommand(() => api.post('/backups'), { refresh, onDone: () => toast(t('backup.made')) });
  const sync = useCommand((id: string) => api.post(`/backup-targets/${id}/sync`), { refresh });
  const restore = useCommand((url: { path: string; body: object }) => api.post(url.path, url.body), { onDone: () => setRestarting(true) });
  const ask = async (x: BackupFileView, path: string, body: object) => {
    if (await confirm(t('backup.restoreAsk'), { body: t('backup.restoreBody', { at: f.dateTime(x.at) }), yes: t('backup.restore') })) restore.mutate({ path, body });
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      await api.post('/backups/upload', form);
      toast(t('backup.uploaded'));
      await qc.invalidateQueries({ queryKey: ['settings', 'backup'] });
    } catch (e) {
      showError(e);
    } finally {
      setUploading(false);
      if (picker.current) picker.current.value = '';
    }
  };
  if (restarting) return <Empty icon={RotateCcw} title={t('backup.restarting')} body={t('backup.restartingBody')} action={<Button tone="primary" onClick={() => location.reload()}>{t('common:crash.reload')}</Button>} />;
  const last = data.files[0];
  return (
    <>
      {data.error ? <div className="mb-5"><Notice hue="coral" title={t(data.error === 'RESTORE_FAILED' ? 'backup.restoreFailed' : 'backup.failed')}>{reason(data.error)}</Notice></div> : null}
      {data.targets.some((x) => x.active) ? null : <div className="mb-5"><Notice hue="amber" title={t('backup.onlyHere')}>{t('backup.onlyHereBody')}</Notice></div>}
      <Group title={t('backup.here')} hint={last ? t('backup.last', { at: f.dateTime(last.at) }) : t('backup.never')} action={<Button icon={Archive} busy={make.isPending} onClick={() => make.mutate()}>{t('backup.now')}</Button>}>
        <Two>
          <Field label={t('backup.hour')} hint={t('backup.hourHint')}><Select value={String(d.value.hour)} onChange={(h) => d.patch({ hour: Number(h) })} options={Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, '0')}:00` }))} /></Field>
          <Field label={t('backup.keep')} hint={t('backup.keepHint')}><NumberInput min={3} max={365} value={d.value.keep} onChange={(keep) => d.patch({ keep })} /></Field>
        </Two>
        <SaveBar draft={d} />
      </Group>

      <div className="mt-8 mb-2 flex items-center justify-between gap-3"><h2 className="text-lg font-bold">{t('backup.targets')}</h2><Button icon={Plus} onClick={() => setAdding(true)}>{t('common:add')}</Button></div>
      {data.targets.length ? (
        <Rows>{data.targets.map((x) => {
          const Icon = ICON[x.kind];
          return (
            <Row key={x.id} muted={!x.active} onClick={() => setEdit({ target: x, kind: x.kind })} icon={<Icon aria-hidden className="size-6 shrink-0 text-muted" />} title={x.name}
              sub={x.error ? reason(x.error) : x.lastOkAt ? t('backup.sentAt', { at: f.dateTime(x.lastOkAt) }) : t('backup.notYet')}
              end={x.active ? <Badge hue={x.error ? 'coral' : x.lastOkAt ? 'green' : 'gray'}>{x.error ? t('backup.bad') : x.lastOkAt ? t('backup.good') : t('backup.waiting')}</Badge> : <Badge>{t('payments.off')}</Badge>} />
          );
        })}</Rows>
      ) : <p className="mb-5 text-[15px] text-pretty text-muted">{t('backup.targetsHint')}</p>}
      {data.targets.length ? <div className="mb-5 flex flex-wrap gap-2">{data.targets.filter((x) => x.active).map((x) => <span key={x.id} className="flex gap-2"><Button size="sm" className="h-11" icon={RefreshCw} busy={sync.isPending && sync.variables === x.id} onClick={() => sync.mutate(x.id)}>{t('backup.syncNow', { name: x.name })}</Button><Button size="sm" className="h-11" tone="ghost" onClick={() => setRemote(x)}>{t('backup.browse', { name: x.name })}</Button></span>)}</div> : null}

      <div className="mt-8 mb-2 flex items-center justify-between gap-3"><h2 className="text-lg font-bold">{t('backup.files')}</h2><Button icon={Upload} busy={uploading} onClick={() => picker.current?.click()}>{t('backup.upload')}</Button></div>
      <input ref={picker} type="file" accept=".db,.gz" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => void upload(e.target.files?.[0])} />
      {data.files.length ? <Files files={data.files} busy={restore.isPending} onDownload={(x) => `/api/backups/${x.name}`} onRestore={(x) => void ask(x, `/backups/${x.name}/restore`, { confirm: true })} /> : <Empty icon={Archive} title={t('backup.never')} />}

      {adding ? (
        <Modal open onClose={() => setAdding(false)} title={t('backup.where')}>
          <div className="grid gap-2.5">{(['folder', 'smb', 's3'] as const).map((k) => {
            const Icon = ICON[k];
            return <button key={k} type="button" onClick={() => { setAdding(false); setEdit({ target: null, kind: k }); }} className="flex min-h-20 items-center gap-4 rounded-card border border-line-strong p-4 text-left hover:bg-sunk"><Icon aria-hidden className="size-7 shrink-0" strokeWidth={1.8} /><span><span className="block text-[17px] font-bold">{t(`backup.kind.${k}`)}</span><span className="block text-[15px] text-pretty text-muted">{t(`backup.kindHint.${k}`)}</span></span></button>;
          })}</div>
        </Modal>
      ) : null}
      {edit ? <TargetPanel target={edit.target} kind={edit.kind} onClose={() => setEdit(null)} /> : null}
      {remote ? <Remote target={remote} busy={restore.isPending} onClose={() => setRemote(null)} onRestore={(x) => void ask(x, `/backup-targets/${remote.id}/restore`, { name: x.name, confirm: true })} /> : null}
    </>
  );
}
