import { createReadStream } from 'node:fs';
import { zAuditExport, zEpsonConnect, zEpsonSetup, zFiscalAdapter, zFiscalBusiness, zFiscalResolve, zFiscalSimulator, zFiskalyKeys, zHuginPair, zRegisterOptions } from '@ubipos/contracts';
import { countryOf, Ctx } from '../../kernel/app.ts';
import { conflict } from '../../kernel/errors.ts';
import { type Guard, type Router, zEmpty } from '../../kernel/http.ts';
import { FISKALY_URL, fiscalConfig, patchConfig, posSerial, rememberModule, saveBusiness, type TseModule } from './config.ts';
import { documentationHtml } from './documentation.ts';
import { auditArchive } from './dsfinvk.ts';
import { connectEpson, setupEpson } from './epson.ts';
import { FiskalyClient, setupFiskaly } from './fiskaly.ts';
import { pairHugin } from './hugin.ts';
import { tryTse } from './trial.ts';
import { fiscalView } from './view.ts';

export function fiscalRoutes(r: Router): void {
  const { app } = r;
  const manage = { perm: 'settings.manage' } as const;
  /** Demo verisi hiçbir mali cihaza veya resmî dökümle karışmaz. */
  const real = () => {
    if (app.settings.get('demo')) throw conflict('DEMO_NO_FISCAL');
  };
  const look: Guard = { anyPerm: ['settings.manage', 'cash.day_close'] };
  const audit: Guard = { anyPerm: ['settings.manage', 'reports.financial'] };
  /** Kurulum adımları dış cihaz bekler; her kayıt kendi işleminde yazılır. */
  const save = (from: Ctx, action: string, fn: (c: Ctx) => void, details: Record<string, unknown> = {}) => {
    const c = new Ctx(app, from.user, from.device);
    c.run(() => {
      fn(c);
      c.audit(action, 'fiscal', null, details);
      c.emit('fiscal');
    });
  };
  const remember = (m?: TseModule) => {
    if (m) rememberModule(app, m);
  };

  r.get('/fiscal/status', look, (ctx) => fiscalView(ctx));
  r.put('/fiscal/adapter', manage, zFiscalAdapter, (ctx, { body }) => {
    real();
    const now = app.settings.get('fiscal');
    if (!countryOf(app).fiscalAdapters.includes(body.adapter)) throw conflict('FISCAL_NOT_AVAILABLE');
    if (body.adapter === now.adapter) return fiscalView(ctx);
    if (app.fiscal.register.pending().some((x) => !x.processType)) throw conflict('FISCAL_PENDING');
    app.fiscal.tse.reset(ctx);
    ctx.audit('fiscal.adapter', 'fiscal', body.adapter, { from: now.adapter, to: body.adapter });
    app.settings.set('fiscal', { ...now, adapter: body.adapter });
    ctx.emit('fiscal');
    return fiscalView(ctx);
  });
  r.put('/fiscal/simulator', manage, zFiscalSimulator, (ctx, { body }) => {
    patchConfig(app, { simulator: body });
    ctx.emit('fiscal');
  });
  r.put('/fiscal/register-options', manage, zRegisterOptions, (ctx, { body }) => {
    patchConfig(app, { register: body });
    ctx.audit('fiscal.options', 'fiscal', null, body);
    ctx.emit('fiscal');
  });
  r.put('/fiscal/business', manage, zFiscalBusiness, (ctx, { body }) => {
    saveBusiness(app, body);
    ctx.audit('fiscal.business', 'fiscal', null, body);
    ctx.emit('fiscal');
  });
  r.action('POST', '/fiscal/test', look, zEmpty, async () => {
    const a = app.fiscal.adapter;
    if (!a) throw conflict('FISCAL_NOT_READY');
    return app.fiscal.single('test', () => (a.kind === 'tse' ? app.fiscal.tse.queue(() => a.test()) : a.test()));
  });

  /** Örnek kayıtlar yalnız sertifikasız TSE'ye gider; gerçek TSE'de karşılığı olmayan kayıt bırakılmaz. */
  r.action('POST', '/fiscal/try', manage, zEmpty, async (ctx) => {
    const a = app.fiscal.adapter;
    if (a?.kind !== 'tse') throw conflict('FISCAL_NOT_READY');
    if (a.certified) throw conflict('FISCAL_NOT_AVAILABLE');
    const out = await app.fiscal.single('try', () => app.fiscal.tse.queue(() => tryTse(app, a)));
    save(ctx, 'fiscal.try', () => {}, { adapter: a.id, ok: out.ok });
    return out;
  });

  r.action('POST', '/fiscal/hugin/pair', manage, zHuginPair, async (ctx, { body: { replace, ...input } }) => {
    real();
    await app.fiscal.single('pair', async () => {
      const hugin = await pairHugin(input, fiscalConfig(app).hugin, replace);
      save(ctx, 'fiscal.pair', () => patchConfig(app, { hugin }), { address: hugin.address, serial: hugin.serialNo, fingerprint: hugin.fingerprint, replace });
    });
    return fiscalView(ctx);
  });

  r.action('POST', '/fiscal/fiskaly/keys', manage, zFiskalyKeys, async (ctx, { body }) => {
    real();
    await app.fiscal.single('keys', async () => {
      const old = fiscalConfig(app).fiskaly;
      const keys = { baseUrl: body.baseUrl ?? old?.baseUrl ?? FISKALY_URL, apiKey: body.apiKey, apiSecret: body.apiSecret };
      const api = new FiskalyClient(keys);
      await api.auth();
      // Yenilenen anahtar aynı TSS'i görüyorsa kurulum korunur.
      const same = old?.tssId && old.baseUrl === keys.baseUrl ? await api.call('GET', `/tss/${old.tssId}`).then(() => true, () => false) : false;
      save(ctx, 'fiscal.keys', () => patchConfig(app, { fiskaly: old && same ? { ...old, ...keys } : { ...keys, env: api.env, done: 'keys' } }), { env: api.env });
    });
    return fiscalView(ctx);
  });
  r.action('POST', '/fiscal/fiskaly/setup', manage, zEmpty, async (ctx) => {
    real();
    await app.fiscal.single('setup', async () => {
      const start = fiscalConfig(app).fiskaly;
      if (!start) throw conflict('FISCAL_NOT_READY');
      const done = await setupFiskaly(start, posSerial(app), (fiskaly, m) => {
        patchConfig(app, { fiskaly });
        remember(m);
      });
      save(ctx, 'fiscal.setup', () => {}, { adapter: 'de-fiskaly', serial: done.serial, env: done.env });
    });
    return fiscalView(ctx);
  });

  r.action('POST', '/fiscal/epson/connect', manage, zEpsonConnect, async (ctx, { body }) => {
    real();
    await app.fiscal.single('connect', async () => {
      const found = await connectEpson(body);
      const old = fiscalConfig(app).epson;
      // Aynı modül başka adrese taşındıysa PIN'ler ve kurulum korunur.
      const keep = old && (!old.serial || old.serial === found.serial) ? old : null;
      save(ctx, 'fiscal.connect', () => patchConfig(app, { epson: { ...(keep ?? { done: 'connected' as const }), ...body, serial: found.serial } }), { address: body.address, serial: found.serial, state: found.state });
    });
    return fiscalView(ctx);
  });
  r.action('POST', '/fiscal/epson/setup', manage, zEpsonSetup, async (ctx, { body }) => {
    real();
    await app.fiscal.single('setup', async () => {
      const start = fiscalConfig(app).epson;
      if (!start) throw conflict('FISCAL_NOT_READY');
      const done = await setupEpson(start, body, posSerial(app), (epson, m) => {
        patchConfig(app, { epson });
        remember(m);
      });
      save(ctx, 'fiscal.setup', () => {}, { adapter: 'de-epson', serial: done.serial, development: done.development });
    });
    return fiscalView(ctx);
  });

  r.action('POST', '/fiscal/records/:id/resolve', { perm: 'cash.day_close' }, zFiscalResolve, (ctx, { body, params }) => app.fiscal.register.resolve(ctx, params.id as string, body));

  r.post('/fiscal/tse-export', manage, zEmpty, (ctx) => {
    app.fiscal.exportTse(ctx);
    ctx.audit('fiscal.tse_export', 'fiscal', null);
    ctx.emit('fiscal');
  });
  r.get('/fiscal/tse-export/file', audit, async (_ctx, { reply }) => {
    const x = app.fiscal.tseExport;
    if (x?.state !== 'ready') throw conflict('FISCAL_NOT_READY');
    await reply.header('content-disposition', `attachment; filename="TSE-${new Date(x.at).toISOString().slice(0, 10)}.tar"`).type('application/x-tar').send(createReadStream(app.fiscal.tseExportFile));
  });
  r.get('/fiscal/dsfinvk', audit, async (ctx, { query, reply }) => {
    if (countryOf(app).auditExport !== 'dsfinvk') throw conflict('FISCAL_NOT_AVAILABLE');
    real();
    const range = zAuditExport.parse(query);
    // Gün az önce kapandıysa son imzalar hâlâ yolda olabilir.
    await app.fiscal.idle();
    const { name, data } = auditArchive(ctx, { ...range, training: query.training === '1' });
    save(ctx, 'fiscal.audit_export', () => {}, range);
    await reply.header('content-disposition', `attachment; filename="${name}"`).type('application/zip').send(data);
  });
  r.get('/fiscal/documentation', audit, async (ctx, { reply }) => {
    if (countryOf(app).auditExport !== 'dsfinvk') throw conflict('FISCAL_NOT_AVAILABLE');
    real();
    await reply.type('text/html; charset=utf-8').send(documentationHtml(ctx));
  });
}
