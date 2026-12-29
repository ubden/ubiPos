import { X509Certificate } from 'node:crypto';
import type { FiscalTodo } from '@ubipos/contracts';
import { addMonth } from '@ubipos/core';
import { countryOf, type Ctx } from '../../kernel/app.ts';
import { receiptPrinter } from '../../modules/billing/print.ts';
import { currentModule, fiscalConfig } from './config.ts';

const DAY = 86_400_000;
/** Sertifika bitmeden bu kadar önce uyarılır; yeni TSE almak ve bildirmek zaman ister. */
const WARN = 90 * DAY;

const pems = (s: string) => s.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
/** Sertifikanın veya zincirdeki en erken bitenin son günü; PEM, base64 PEM ve base64 DER okunur. Okunamıyorsa null. */
export function validUntil(certificate: string): number | null {
  const raw = Buffer.from(certificate, 'base64');
  const list = pems(certificate) ?? pems(raw.toString('latin1')) ?? [raw];
  try {
    const at = Math.min(...list.map((c) => Date.parse(new X509Certificate(c).validTo)));
    return Number.isFinite(at) ? at : null;
  } catch {
    return null;
  }
}

/** Alman kasası gerçek satışa geçmeden önce ne eksik? Hepsi tamamsa boş döner. Kaynak: AEAO zu § 146a, Nr. 1.16 ve 2.4.4. */
export function fiscalTodo(ctx: Ctx): FiscalTodo[] {
  const { app } = ctx;
  if (countryOf(app).fiscalKind !== 'tse' || app.settings.get('demo')) return [];
  const venue = app.settings.get('venue');
  const { business, reportedFor } = fiscalConfig(app);
  const tse = app.fiscal.adapter;
  const certified = tse?.kind === 'tse' && tse.certified;
  const module = currentModule(app);
  const until = certified && module ? validUntil(module.certificate) : null;
  const reported = !!business.reportedOn && reportedFor === (module?.serial ?? '');
  const list: FiscalTodo[] = [
    { key: 'tse', done: certified },
    { key: 'venue', done: !!(venue.legalName && venue.address) },
    { key: 'business', done: !!(business.street && business.zip && business.city && (business.taxNumber || venue.taxNumber)) },
    { key: 'printer', done: !!receiptPrinter(ctx) },
    ...(until ? [{ key: 'certificate' as const, done: until - ctx.now > WARN, until }] : []),
    { key: 'report', done: reported, ...(business.purchasedOn && !business.reportedOn ? { due: addMonth(business.purchasedOn) } : {}) },
  ];
  return list.every((x) => x.done) ? [] : list;
}
