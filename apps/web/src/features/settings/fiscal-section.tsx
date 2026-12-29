import { BSI_ID, type FiscalCheck, type FiscalRecordView, type FiscalResolveResult, type FiscalTodo, type FiscalTrial, type FiscalView } from '@ubipos/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import clsx from 'clsx';
import { Check, Download, FileText, PlugZap, RefreshCw } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { useCan } from '../../lib/session.ts';
import { showError, toast } from '../../lib/toast.ts';
import { Badge, Button, Card, confirm, Field, Input, Loading, Modal, Notice, NumberInput, Switch } from '../../ui/index.ts';

const KEY = ['fiscal', 'status'];
export const useFiscal = () => useQuery({ queryKey: KEY, queryFn: () => api.get<FiscalView>('/fiscal/status') });
const REFRESH = [['fiscal'], ['bootstrap']];

export default function FiscalSection() {
  const { t } = useTranslation('fiscal');
  const { data: v, error, refetch } = useFiscal();
  const manage = useCan('settings.manage');
  if (!v) return error ? <Notice hue="coral" title={t('loadError')} action={<Button size="sm" onClick={() => refetch()}>{t('common:retry')}</Button>} /> : <Loading />;
  return (
    <div className="space-y-4">
      <State v={v} />
      {v.todo.length ? <Todo list={v.todo} /> : null}
      <FiscalRecords v={v} />
      {manage ? <Connection key={v.adapter} v={v} /> : null}
      {v.adapter === 'none' ? null : <Health v={v} />}
      {v.auditExport ? <Audit v={v} manage={manage} /> : null}
    </div>
  );
}
const Block = ({ title, sub, children, aside }: { title: string; sub?: ReactNode; children?: ReactNode; aside?: ReactNode }) => (
  <Card className="p-4 sm:p-5"><div className="mb-3 flex flex-wrap items-start justify-between gap-x-3 gap-y-2"><div className="min-w-0"><h2 className="text-lg font-bold">{title}</h2>{sub ? <p className="text-pretty text-muted">{sub}</p> : null}</div>{aside}</div>{children}</Card>
);
const Rows = ({ rows }: { rows: [string, ReactNode][] }) => (
  <dl className="divide-y divide-line">{rows.map(([k, x]) => <div key={k} className="flex flex-wrap justify-between gap-x-4 py-2"><dt className="text-muted">{k}</dt><dd className="num min-w-0 font-semibold [overflow-wrap:anywhere]">{x}</dd></div>)}</dl>
);

/** En üstte tek cümle: bu kasanın fişi geçerli mi, değilse ne yapılmalı. */
function State({ v }: { v: FiscalView }) {
  const { t } = useTranslation('fiscal');
  if (v.adapter === 'simulator') return <Notice hue="amber" title={t('state.simulator')}>{t(`state.simulatorBody.${v.kind}`)}</Notice>;
  if (v.kind === 'register') return v.ready ? null : <Notice hue="amber" title={t('state.noRegister')}>{t('state.noRegisterBody')}</Notice>;
  return v.training ? <Notice hue="amber" title={t(v.ready ? 'state.testTse' : 'state.noTse')}>{t('state.trainingBody')}</Notice> : null;
}

/** Gerçek satışa geçmeden önceki eksikler; hepsi bitince görünmez. */
function Todo({ list }: { list: FiscalTodo[] }) {
  const { t } = useTranslation('fiscal');
  const f = useFormat();
  const to: Partial<Record<FiscalTodo['key'], string>> = { venue: 'venue', printer: 'printers' };
  return (
    <Block title={t('todo.title')} sub={t('todo.body')}>
      <ul className="divide-y divide-line">
        {list.map((x) => (
          <li key={x.key} className="flex items-start gap-3 py-2.5">
            <span className={clsx('mt-0.5 grid size-6 shrink-0 place-items-center rounded-full', x.done ? 'bg-green-soft text-green-text' : 'border-2 border-line-strong')}>{x.done ? <Check aria-hidden className="size-4" strokeWidth={3} /> : null}</span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{t(`todo.${x.key}`)}<span className="sr-only">, {t(x.done ? 'todo.done' : 'todo.open')}</span></span>
              {x.done && !x.until ? null : <span className="block text-sm text-pretty text-muted">{x.until ? t('todo.until', { day: f.date(x.until) }) : x.due ? t('todo.due', { day: f.day(x.due) }) : t(`todo.${x.key}Help`)}</span>}
            </span>
            {!x.done && to[x.key] ? <Link to={`/settings/${to[x.key]}` as never} className="inline-flex min-h-11 shrink-0 items-center font-semibold text-primary-text underline underline-offset-2">{t('todo.go')}</Link> : null}
          </li>
        ))}
      </ul>
    </Block>
  );
}

/** Sonucu belli olmayan satışlar ve alınamayan gün sonu; kasiyer cihaza bakıp karar verir. */
export function FiscalRecords({ v, bare }: { v: FiscalView; bare?: boolean }) {
  const { t } = useTranslation('fiscal');
  const dayEnds = v.failed.filter((r) => r.kind === 'day_close');
  if (!v.pending.length && !dayEnds.length) return null;
  const list = <ul className="divide-y divide-line border-t border-line">{[...v.pending, ...dayEnds].map((r) => <PendingRow key={r.id} r={r} />)}</ul>;
  return bare ? <><p className="mb-3 text-pretty text-muted">{t('pending.body')}</p>{list}</> : <Block title={t('pending.title')} sub={t('pending.body')}>{list}</Block>;
}
function PendingRow({ r }: { r: FiscalRecordView }) {
  const { t } = useTranslation('fiscal');
  const f = useFormat();
  const [ask, setAsk] = useState<'sold' | 'not_sold' | null>(null);
  const [no, setNo] = useState('');
  const [reason, setReason] = useState('');
  const solve = useCommand((x: { action: 'check' | 'sold' | 'not_sold'; documentNo?: string; reason?: string }) => api.post<FiscalResolveResult>(`/fiscal/records/${r.id}/resolve`, x), {
    refresh: [['fiscal'], ['cash'], ['bills'], ['orders'], ['floor']],
    onDone: (x) => {
      setAsk(null);
      toast(x.unknown ? t('pending.unknown') : t(`pending.done.${x.status === 'ok' ? 'ok' : 'failed'}`, { no: x.documentNo ?? '' }), { tone: x.unknown ? 'warn' : 'ok', ms: x.unknown ? 7000 : 3000 });
    },
  });
  const dayEnd = r.kind === 'day_close';
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4"><span className="font-bold">{t(`kind.${r.kind}`)}{r.title ? `, ${r.title}` : ''}</span>{r.amount === null ? null : <span className="num text-lg font-bold">{f.money(r.amount)}</span>}</div>
      <p className="text-sm text-muted">{f.dateTime(r.startedAt)}{r.userName ? `, ${r.userName}` : ''}</p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <Button tone="primary" icon={RefreshCw} busy={solve.isPending && !ask} onClick={() => solve.mutate({ action: 'check' })}>{t(dayEnd ? 'common:retry' : 'pending.check')}</Button>
        <Button onClick={() => setAsk('sold')}>{t(dayEnd ? 'pending.dayDone' : 'pending.sold')}</Button>
        {dayEnd ? null : <Button onClick={() => setAsk('not_sold')}>{t('pending.notSold')}</Button>}
      </div>
      {ask ? (
        <Modal open size="sm" title={t(dayEnd ? 'pending.dayDone' : ask === 'sold' ? 'pending.sold' : 'pending.notSold')} onClose={() => setAsk(null)}
          footer={<Button tone="primary" size="lg" block busy={solve.isPending} disabled={!reason.trim()} onClick={() => solve.mutate({ action: ask, documentNo: no.trim(), reason: reason.trim() })}>{t('common:save')}</Button>}>
          <div className="space-y-4">
            <p className="text-pretty">{t(dayEnd ? 'pending.dayHelp' : ask === 'sold' ? 'pending.soldHelp' : 'pending.notSoldHelp')}</p>
            {ask === 'sold' ? <Field label={t('pending.documentNo')} hint={t('common:optional')}><Input value={no} maxLength={40} onChange={(e) => setNo(e.target.value)} /></Field> : null}
            <Field label={t('common:reason')}><Input value={reason} maxLength={200} placeholder={t('pending.reasonHint')} onChange={(e) => setReason(e.target.value)} /></Field>
          </div>
        </Modal>
      ) : null}
    </li>
  );
}

/** Bağlantı seçimi ve seçilenin kurulumu. Kurulum bitmeden bağlantı satışta kullanılmaz. */
function Connection({ v }: { v: FiscalView }) {
  const { t } = useTranslation('fiscal');
  const [open, setOpen] = useState(v.adapter);
  const use = useCommand((adapter: string) => api.put<FiscalView>('/fiscal/adapter', { adapter }), { refresh: REFRESH, onDone: () => toast(t('common:saved')) });
  const ready: Record<string, boolean> = { none: true, simulator: true, 'tr-hugin': !!v.hugin, 'de-fiskaly': !!v.fiskaly?.steps.every((s) => s.done), 'de-epson': !!v.epson?.steps.every((s) => s.done) };
  const start = async () => {
    const leaving = v.adapter !== 'none' && v.adapter !== 'simulator';
    if (leaving && !(await confirm(t('switchAsk', { name: t(`adapter.${v.adapter}.name`) }), { body: t(`switchBody.${v.kind}`), yes: t('switchYes') }))) return;
    use.mutate(open);
  };
  return (
    <Block title={t(`connection.${v.kind}`)}>
      <div role="radiogroup" aria-label={t(`connection.${v.kind}`)} className="overflow-hidden rounded-ctl border border-line">
        {v.adapters.map((id) => (
          <button key={id} type="button" role="radio" aria-checked={open === id} onClick={() => setOpen(id)} className={clsx('flex min-h-14 w-full items-center gap-3 border-b border-line px-3.5 py-2.5 text-left last:border-b-0', open === id ? 'bg-primary-soft' : 'hover:bg-sunk')}>
            <span aria-hidden className={clsx('grid size-5 shrink-0 place-items-center rounded-full border-2', open === id ? 'border-primary' : 'border-line-strong')}>{open === id ? <span className="size-2.5 rounded-full bg-primary" /> : null}</span>
            <span className="min-w-0 flex-1"><span className="block font-semibold">{t(`adapter.${id}.name`)}</span><span className="block text-sm text-pretty text-muted">{t(`adapter.${id}.body`)}</span></span>
            {v.adapter === id && id !== 'none' ? <Badge hue={ready[id] ? 'green' : 'amber'}>{t(ready[id] ? 'inUse' : 'needsSetup')}</Badge> : null}
          </button>
        ))}
        {v.vendors.map((name) => (
          <div key={name} role="radio" aria-checked={false} aria-disabled tabIndex={-1} className="flex min-h-14 items-center gap-3 border-b border-line px-3.5 py-2.5 text-muted last:border-b-0">
            <span aria-hidden className="size-5 shrink-0 rounded-full border-2 border-line" />
            <span className="min-w-0 flex-1"><span className="block font-semibold">{name}</span><span className="block text-sm">{t('needsContract')}</span></span>
          </div>
        ))}
      </div>
      <div className="mt-4 space-y-4 empty:hidden">
        {open === 'simulator' ? <Simulator v={v} /> : null}
        {open === 'tr-hugin' ? <Hugin v={v} /> : null}
        {open === 'de-fiskaly' ? <Fiskaly v={v} /> : null}
        {open === 'de-epson' ? <Epson v={v} /> : null}
        {open !== v.adapter && ready[open] ? <Button tone="primary" size="lg" icon={PlugZap} className="max-sm:w-full" busy={use.isPending} onClick={start}>{t(open === 'none' ? 'turnOff' : 'use')}</Button> : null}
      </div>
    </Block>
  );
}
function Simulator({ v }: { v: FiscalView }) {
  const { t } = useTranslation('fiscal');
  const save = useCommand((x: FiscalView['simulator']) => api.put('/fiscal/simulator', x), { refresh: [['fiscal']] });
  return (
    <div className="space-y-3">
      <Switch label={t('simulator.offline')} hint={t(`simulator.offlineHint.${v.kind}`)} checked={v.simulator.offline} onChange={(offline) => save.mutate({ ...v.simulator, offline })} />
      <Field label={t('simulator.fail')} className="max-w-60"><NumberInput value={v.simulator.failPercent} min={0} max={100} onChange={(failPercent) => save.mutate({ ...v.simulator, failPercent })} /></Field>
    </div>
  );
}
const Steps = ({ steps, label }: { steps: { key: string; done: boolean }[]; label: (key: string) => string }) => {
  const next = steps.findIndex((s) => !s.done);
  return (
    <ol className="space-y-1.5">{steps.map((s, i) => (
      <li key={s.key} className={clsx('flex items-center gap-2.5', !s.done && i !== next && 'text-muted')}>
        <span className={clsx('num grid size-7 shrink-0 place-items-center rounded-full text-sm font-bold', s.done ? 'bg-green-soft text-green-text' : 'bg-sunk text-muted')}>{s.done ? <Check aria-hidden className="size-4" strokeWidth={3} /> : i + 1}</span>
        <span className={clsx(i === next && 'font-semibold')}>{label(s.key)}</span>
      </li>
    ))}</ol>
  );
};

function Hugin({ v }: { v: FiscalView }) {
  const { t } = useTranslation('fiscal');
  const h = v.hugin;
  const [edit, setEdit] = useState(!h);
  const [x, setX] = useState({ address: h?.address ?? '', port: h?.port ?? 4443, softwareId: h?.softwareId ?? '', hardwareId: h?.hardwareId ?? '', serialNo: '' });
  const set = (k: keyof typeof x) => (e: { target: { value: string } }) => setX({ ...x, [k]: e.target.value });
  const pair = useCommand((replace: boolean) => api.post<FiscalView>('/fiscal/hugin/pair', { ...x, replace }), {
    refresh: [['fiscal']],
    onDone: (r) => {
      setEdit(false);
      toast(t('hugin.paired', { serial: r.hugin?.serialNo ?? '' }));
    },
    onError: async (e) => {
      if (e instanceof ApiError && e.code === 'FISCAL_CERT_CHANGED' && (await confirm(t('hugin.replaceAsk'), { body: t('hugin.replaceBody'), yes: t('hugin.replaceYes') }))) pair.mutate(true);
      else if (!(e instanceof ApiError && e.code === 'FISCAL_CERT_CHANGED')) showError(e);
    },
  });
  const valid = x.address.trim() && /^\d{10,11}$/.test(x.softwareId.trim()) && x.hardwareId.trim().length > 3;
  if (h && !edit) return <><Rows rows={[[t('hugin.serial'), h.serialNo], ...(h.merchant ? [[t('hugin.merchant'), h.merchant] as [string, ReactNode]] : []), [t('address'), `${h.address}:${h.port}`], [t('hugin.fingerprint'), <span key="f" className="text-sm font-normal">{h.fingerprint}</span>]]} /><RegisterOptions v={v} /><Button onClick={() => setEdit(true)}>{t('hugin.again')}</Button></>;
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid) pair.mutate(false); }}>
      <p className="text-pretty text-muted">{t('hugin.help')}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('hugin.address')} hint={t('hugin.addressHint')}><Input value={x.address} inputMode="url" placeholder="192.168.1.50" onChange={set('address')} /></Field>
        <Field label={t('port')}><NumberInput value={x.port} min={1} max={65_535} onChange={(port) => setX({ ...x, port })} /></Field>
        <Field label={t('hugin.softwareId')}><Input value={x.softwareId} inputMode="numeric" maxLength={11} onChange={set('softwareId')} /></Field>
        <Field label={t('hugin.hardwareId')} hint={t('hugin.hardwareIdHint')}><Input value={x.hardwareId} placeholder="AA:BB:CC:DD:EE:FF" onChange={set('hardwareId')} /></Field>
        <Field label={t('hugin.serial')} hint={t('hugin.serialHint')}><Input value={x.serialNo} onChange={set('serialNo')} /></Field>
      </div>
      <div className="flex flex-wrap gap-2"><Button type="submit" tone="primary" disabled={!valid} busy={pair.isPending}>{t('hugin.pair')}</Button>{h ? <Button onClick={() => setEdit(false)}>{t('common:cancel')}</Button> : null}</div>
    </form>
  );
}
function RegisterOptions({ v }: { v: FiscalView }) {
  const { t } = useTranslation('fiscal');
  const [codes, setCodes] = useState(v.register.paymentTypes);
  const save = useCommand((x: FiscalView['register']) => api.put('/fiscal/register-options', x), { refresh: [['fiscal']], onDone: () => toast(t('common:saved')) });
  const changed = JSON.stringify(codes) !== JSON.stringify(v.register.paymentTypes);
  return (
    <div className="space-y-4 border-t border-line pt-4">
      <Switch label={t('register.printCopy')} hint={t('register.printCopyHint')} checked={v.register.printCopy} onChange={(printCopy) => save.mutate({ ...v.register, printCopy })} />
      <div><p className="font-semibold">{t('register.codes')}</p><p className="text-sm text-pretty text-muted">{t('register.codesHint')}</p></div>
      <div className="grid gap-4 sm:grid-cols-3">{(['transfer', 'account', 'platform'] as const).map((k) => <Field key={k} label={t(`register.code.${k}`)}><Input value={codes[k]} maxLength={40} onChange={(e) => setCodes({ ...codes, [k]: e.target.value.toUpperCase().replace(/[^A-Z_]/g, '') })} /></Field>)}</div>
      {changed ? <Button tone="primary" busy={save.isPending} onClick={() => save.mutate({ ...v.register, paymentTypes: codes })}>{t('common:save')}</Button> : null}
    </div>
  );
}

function Fiskaly({ v }: { v: FiscalView }) {
  const { t } = useTranslation('fiscal');
  const c = v.fiskaly;
  const [edit, setEdit] = useState(!c?.hasKeys);
  const [apiKey, setKey] = useState('');
  const [apiSecret, setSecret] = useState('');
  const keys = useCommand(() => api.post<FiscalView>('/fiscal/fiskaly/keys', { apiKey: apiKey.trim(), apiSecret: apiSecret.trim() }), {
    refresh: [['fiscal']],
    onDone: () => {
      setEdit(false);
      setSecret('');
      toast(t('common:saved'));
    },
  });
  const setup = useCommand(() => api.post<FiscalView>('/fiscal/fiskaly/setup'), { refresh: REFRESH, onDone: () => toast(t('setupDone')) });
  const done = !!c?.steps.every((s) => s.done);
  return (
    <>
      {edit ? (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); keys.mutate(); }}>
          <p className="text-pretty text-muted">{t('fiskaly.help')}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="API Key"><Input value={apiKey} autoComplete="off" onChange={(e) => setKey(e.target.value)} /></Field>
            <Field label="API Secret"><Input value={apiSecret} type="password" autoComplete="new-password" onChange={(e) => setSecret(e.target.value)} /></Field>
          </div>
          <div className="flex flex-wrap gap-2"><Button type="submit" tone="primary" disabled={!apiKey.trim() || !apiSecret.trim()} busy={keys.isPending}>{t('fiskaly.saveKeys')}</Button>{c?.hasKeys ? <Button onClick={() => setEdit(false)}>{t('common:cancel')}</Button> : null}</div>
        </form>
      ) : (
        <>
          {c?.env === 'TEST' ? <Notice hue="amber">{t('fiskaly.test')}</Notice> : null}
          {done ? <Rows rows={[[t('tse.serial'), <span key="s" className="text-sm">{c?.serial}</span>], [t('tse.posSerial'), v.posSerial]]} /> : <Steps steps={c?.steps ?? []} label={(k) => t(`fiskaly.step.${k}`)} />}
          <div className="flex flex-wrap gap-2">{done ? null : <Button tone="primary" busy={setup.isPending} onClick={() => setup.mutate()}>{t((c?.steps.filter((s) => s.done).length ?? 0) > 1 ? 'continueSetup' : 'startSetup')}</Button>}<Button onClick={() => setEdit(true)}>{t('fiskaly.changeKeys')}</Button></div>
          {setup.isPending ? <p className="text-sm text-muted">{t('setupWait')}</p> : null}
        </>
      )}
    </>
  );
}

function Epson({ v }: { v: FiscalView }) {
  const { t } = useTranslation('fiscal');
  const c = v.epson;
  const [edit, setEdit] = useState(!c);
  const [address, setAddress] = useState(c?.address ?? '');
  const [development, setDevelopment] = useState(c?.development ?? false);
  const [known, setKnown] = useState(false);
  const [pins, setPins] = useState({ puk: '', adminPin: '', timeAdminPin: '' });
  const connect = useCommand(() => api.post<FiscalView>('/fiscal/epson/connect', { address: address.trim(), ...(c ? { port: c.port, deviceId: c.deviceId } : {}), development }), { refresh: REFRESH, onDone: () => setEdit(false) });
  const setup = useCommand(() => api.post<FiscalView>('/fiscal/epson/setup', known ? Object.fromEntries(Object.entries(pins).filter(([, x]) => x)) : {}), { refresh: REFRESH, onDone: () => toast(t('setupDone')) });
  const done = !!c?.steps.every((s) => s.done);
  if (edit) {
    return (
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); connect.mutate(); }}>
        <p className="text-pretty text-muted">{t('epson.help')}</p>
        <Field label={t('epson.address')} className="max-w-sm"><Input value={address} inputMode="url" placeholder="192.168.1.60" onChange={(e) => setAddress(e.target.value)} /></Field>
        <Switch label={t('epson.development')} hint={t('epson.developmentHint')} checked={development} onChange={setDevelopment} />
        <div className="flex flex-wrap gap-2"><Button type="submit" tone="primary" disabled={!address.trim()} busy={connect.isPending}>{t('epson.connect')}</Button>{c ? <Button onClick={() => setEdit(false)}>{t('common:cancel')}</Button> : null}</div>
      </form>
    );
  }
  return (
    <>
      {c?.development ? <Notice hue="amber">{t('epson.developmentOn')}</Notice> : null}
      {done ? <Rows rows={[[t('address'), `${c?.address}:${c?.port}`], [t('tse.serial'), <span key="s" className="text-sm">{c?.serial}</span>], [t('tse.posSerial'), v.posSerial]]} /> : (
        <>
          <Steps steps={c?.steps ?? []} label={(k) => t(`epson.step.${k}`)} />
          <Switch label={t('epson.used')} hint={t('epson.usedHint')} checked={known} onChange={setKnown} />
          {known ? <div className="grid gap-4 sm:grid-cols-3">{([['puk', 6], ['adminPin', 5], ['timeAdminPin', 5]] as const).map(([k, n]) => <Field key={k} label={t(`epson.${k}`)}><Input type="password" autoComplete="new-password" maxLength={n} value={pins[k]} onChange={(e) => setPins({ ...pins, [k]: e.target.value })} /></Field>)}</div> : null}
        </>
      )}
      <div className="flex flex-wrap gap-2">{done ? null : <Button tone="primary" busy={setup.isPending} onClick={() => setup.mutate()}>{t((c?.steps.filter((s) => s.done).length ?? 0) > 1 ? 'continueSetup' : 'startSetup')}</Button>}<Button onClick={() => setEdit(true)}>{t('epson.change')}</Button></div>
      {setup.isPending ? <p className="text-sm text-muted">{t('setupWait')}</p> : null}
    </>
  );
}

const REASONS = ['TIMEOUT', 'RESTART', 'EXPORT', 'SELF_TEST', 'SIMULATOR', 'OTHER_TSE', 'OUTAGE', 'NOT_SOLD', 'FISCAL_OFFLINE', 'FISCAL_BUSY', 'FISCAL_CARD_TIP', 'FISCAL_KEYS'];
/** Çalışan bağlantının durumu: son işlem, sınama, kesintiler ve reddedilenler. */
function Health({ v }: { v: FiscalView }) {
  const { t } = useTranslation('fiscal');
  const f = useFormat();
  const [result, setResult] = useState<FiscalCheck | null>(null);
  const [more, setMore] = useState(false);
  const test = useCommand(() => api.post<FiscalCheck>('/fiscal/test'), {
    refresh: [['fiscal']],
    onDone: (r) => {
      setResult(r);
      toast(t('test.ok'));
    },
  });
  const [trial, setTrial] = useState<FiscalTrial | null>(null);
  const attempt = useCommand(() => api.post<FiscalTrial>('/fiscal/try'), { onDone: setTrial });
  /** Yanıt hiç gelmediyse TSE hatalı değildir; bağlantı düzeltilip yeniden denenir. */
  const stopped = !!trial?.steps.some((x) => x.error) && !trial.steps.some((x) => x.failed.length);
  const trialKey = trial?.ok ? 'ok' : stopped ? 'stopped' : 'failed';
  const down = v.outages.find((o) => !o.endedAt);
  const refused = v.failed.filter((r) => r.kind !== 'day_close');
  /** "KOD: ayrıntı": bilinen ayrıntı çevrilir, cihazın kendi yazısı olduğu gibi kalır. */
  const reason = (error: string) => {
    const [code = '', ...rest] = error.split(': ');
    const detail = rest.join(': ');
    const known = [detail, code].find((x) => REASONS.includes(x));
    return known ? t(`reason.${known}`) : detail || t('reason.OTHER');
  };
  return (
    <Block title={t('health.title')} aside={v.ready ? <Button icon={RefreshCw} busy={test.isPending} onClick={() => test.mutate()}>{t('test.button')}</Button> : null}>
      {down ? <Notice hue="coral" title={t('health.down', { at: f.dateTime(down.startedAt) })}>{t('health.downBody')}</Notice> : null}
      <Rows rows={[
        [t('health.lastOk'), v.lastOk ? f.dateTime(v.lastOk) : t('health.never')],
        ...(v.kind === 'tse' ? [[t('health.unsigned'), f.number(v.offlineCount)] as [string, ReactNode]] : []),
        ...(result ? [...(result.serial ? [[t('test.serial'), <span key="s" className="text-sm">{result.serial}</span>] as [string, ReactNode]] : []), ...result.details.map((d) => [t(`test.detail.${d.key}`, { defaultValue: d.key }), d.value] as [string, ReactNode])] : []),
      ]} />
      {v.canTry ? (
        <section className="mt-4 border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1 basis-56"><h3 className="font-bold">{t('try.title')}</h3><p className="text-sm text-pretty text-muted">{t('try.body')}</p></div>
            <Button busy={attempt.isPending} onClick={() => attempt.mutate()}>{t('try.button')}</Button>
          </div>
          {trial ? (
            <div className="mt-3" aria-live="polite">
              <Notice hue={trial.ok ? 'green' : stopped ? 'amber' : 'coral'} title={t(`try.${trialKey}`)}>{t(`try.${trialKey}Body`)}</Notice>
              <ul className="mt-2 divide-y divide-line">{trial.steps.map((s) => <li key={s.key} className="flex flex-wrap justify-between gap-x-4 py-2"><span className="font-semibold">{t(`try.step.${s.key}`)}</span><span className={clsx('min-w-0 [overflow-wrap:anywhere]', s.error || s.failed.length ? 'text-coral-text' : 'num text-muted')}>{s.error ? reason(s.error) : s.failed.length ? s.failed.map((k) => t(`try.check.${k}`)).join(', ') : t('try.took', { number: s.number, ms: f.number(s.ms) })}</span></li>)}</ul>
            </div>
          ) : null}
        </section>
      ) : null}
      {v.outages.length ? (
        <section className="mt-4"><h3 className="mb-1 font-bold">{t('health.outages')}</h3>
          <ul className="divide-y divide-line">{v.outages.slice(0, more ? 20 : 3).map((o) => <li key={o.id} className="flex flex-wrap justify-between gap-x-4 py-2"><span>{f.dateTime(o.startedAt)}{o.endedAt ? <span className="text-muted">, {f.elapsed(Math.max(60_000, o.endedAt - o.startedAt))}</span> : <span className="font-semibold text-coral-text">, {t('health.goingOn')}</span>}</span><span className="text-muted">{reason(o.reason)}</span></li>)}</ul>
          {v.outages.length > 3 && !more ? <Button size="sm" className="mt-1" onClick={() => setMore(true)}>{t('common:more')}</Button> : null}
        </section>
      ) : null}
      {refused.length ? (
        <section className="mt-4"><h3 className="mb-1 font-bold">{t('health.refused')}</h3>
          <ul className="divide-y divide-line">{refused.slice(0, 10).map((r) => <li key={r.id} className="py-2"><span className="flex flex-wrap justify-between gap-x-4"><span className="font-semibold">{t(`kind.${r.kind}`)}{r.title ? `, ${r.title}` : ''}</span><span className="num">{r.amount === null ? '' : f.money(r.amount)}</span></span><span className="block text-sm text-muted [overflow-wrap:anywhere]">{f.dateTime(r.startedAt)}{r.error ? `, ${reason(r.error)}` : ''}</span></li>)}</ul>
        </section>
      ) : null}
    </Block>
  );
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Vergi denetimi için dosyalar; yalnız kapanmış günleri içerir. */
function Audit({ v, manage }: { v: FiscalView; manage: boolean }) {
  const { t } = useTranslation('fiscal');
  const f = useFormat();
  const now = new Date();
  const [from, setFrom] = useState(iso(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [to, setTo] = useState(iso(now));
  const [training, setTraining] = useState(v.training);
  const get = useCommand(async () => {
    const r = await fetch(`/api/fiscal/dsfinvk?from=${from}&to=${to}${training ? '&training=1' : ''}`, { credentials: 'same-origin' });
    if (!r.ok) throw new ApiError(r.status, await r.json().catch(() => ({})));
    const url = URL.createObjectURL(await r.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'DSFinV-K.zip' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  });
  const tar = useCommand(() => api.post('/fiscal/tse-export'), { refresh: [['fiscal']] });
  const x = v.tseExport;
  return (
    <>
      {manage ? <Business key={v.adapter} v={v} /> : null}
      <Block title={t('audit.title')} sub={t('audit.body')}>
        <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label={t('audit.from')}><Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label={t('audit.to')}><Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field>
          <Button icon={Download} busy={get.isPending} disabled={!from || !to || from > to} onClick={() => get.mutate()}>{t('audit.dsfinvk')}</Button>
        </div>
        {v.training ? <div className="mt-3"><Switch label={t('audit.training')} hint={t('audit.trainingHint')} checked={training} onChange={setTraining} /></div> : null}
        {manage && v.adapter !== 'none' && v.adapter !== 'simulator' ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <div className="min-w-0 flex-1 basis-56"><p className="font-semibold">{t('audit.tar')}</p><p className="text-sm text-pretty text-muted">{x?.state === 'ready' ? t('audit.tarReady', { at: f.dateTime(x.at), size: f.number(Math.max(1, Math.round(x.size / 1024))) }) : x?.state === 'failed' ? t('audit.tarFailed') : t(v.adapter === 'de-epson' ? 'audit.tarHintEpson' : 'audit.tarHint')}</p></div>
            <div className="flex flex-wrap gap-2"><Button busy={x?.state === 'running' || tar.isPending} onClick={() => tar.mutate()}>{t('audit.tarMake')}</Button>{x?.state === 'ready' ? <a href="/api/fiscal/tse-export/file" download className="inline-flex h-11 items-center gap-2 rounded-ctl border border-line-strong bg-card px-4 font-semibold hover:bg-sunk"><Download aria-hidden className="size-5" />{t('audit.download')}</a> : null}</div>
          </div>
        ) : null}
        <div className="mt-4 border-t border-line pt-4"><a href="/api/fiscal/documentation" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary-text underline underline-offset-2"><FileText aria-hidden className="size-5" />{t('audit.documentation')}</a><p className="text-sm text-pretty text-muted">{t('audit.documentationHint')}</p></div>
      </Block>
    </>
  );
}
function Business({ v }: { v: FiscalView }) {
  const { t } = useTranslation('fiscal');
  const [x, setX] = useState(v.business);
  const save = useCommand(() => api.put('/fiscal/business', x), { refresh: [['fiscal']], onDone: () => toast(t('common:saved')) });
  const changed = JSON.stringify(x) !== JSON.stringify(v.business);
  const badId = !!x.certId && !BSI_ID.test(x.certId);
  const connected = v.adapter !== 'none' && v.adapter !== 'simulator' && v.ready;
  return (
    <Block title={t('business.title')} sub={t('business.body')}>
      <form onSubmit={(e) => { e.preventDefault(); if (!badId) save.mutate(); }}>
        <div className="grid gap-4 sm:grid-cols-6">{([['street', 60, 'sm:col-span-6'], ['zip', 10, 'sm:col-span-2'], ['city', 62, 'sm:col-span-4'], ['taxNumber', 20, 'sm:col-span-2'], ['vatId', 15, 'sm:col-span-2'], ['economicId', 20, 'sm:col-span-2']] as const).map(([k, max, span]) => <Field key={k} label={t(`business.${k}`)} className={span}><Input value={x[k]} maxLength={max} onChange={(e) => setX({ ...x, [k]: e.target.value })} /></Field>)}</div>
        <h3 className="mt-5 font-bold">{t('business.report')}</h3>
        <p className="mb-3 text-sm text-pretty text-muted">{t('business.reportBody')}</p>
        <div className="grid gap-4 sm:grid-cols-6">
          <Field label={t('business.purchasedOn')} className="sm:col-span-3"><Input type="date" value={x.purchasedOn} onChange={(e) => setX({ ...x, purchasedOn: e.target.value })} /></Field>
          <Field label={t('business.reportedOn')} hint={t('business.reportedOnHint')} className="sm:col-span-3"><Input type="date" value={x.reportedOn} onChange={(e) => setX({ ...x, reportedOn: e.target.value })} /></Field>
          {connected ? <Field label={t('business.certId')} hint={t('business.certIdHint')} error={badId ? t('business.certIdBad') : undefined} className="sm:col-span-6"><Input value={x.certId} maxLength={26} placeholder="BSI-K-TR-0000-2026" autoComplete="off" onChange={(e) => setX({ ...x, certId: e.target.value.toUpperCase().trim() })} /></Field> : null}
        </div>
        {changed ? <Button type="submit" tone="primary" className="mt-4" disabled={badId} busy={save.isPending}>{t('common:save')}</Button> : null}
      </form>
    </Block>
  );
}
