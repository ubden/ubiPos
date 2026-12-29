import { randomUUID } from 'node:crypto';
import type { FiscalTrial } from '@ubipos/contracts';
import { orderProcessData, receiptAmounts, receiptProcessData } from '@ubipos/core';
import type { App } from '../../kernel/app.ts';
import { errorText, type TseAdapter, type TseSignature, type TseTransaction } from './adapter.ts';
import { currentModule, posSerial } from './config.ts';
import { signatureQr } from './payload.ts';

type Step = FiscalTrial['steps'][number];
const sample = (sign: 1 | -1): Pick<TseTransaction, 'processType' | 'processData' | 'receipt'> => {
  const receipt = receiptAmounts([{ rateBp: 1900, gross: sign * 350 }, { rateBp: 700, gross: sign * 890 }], [{ kind: 'cash', amount: sign * 1000, tip: 0, tipFor: 'staff' }, { kind: 'other', amount: sign * 240, tip: 0, tipFor: 'staff' }]);
  return { processType: 'Kassenbeleg-V1', receipt, processData: receiptProcessData(receipt) };
};
const samples = (): [Step['key'], Pick<TseTransaction, 'processType' | 'processData' | 'receipt' | 'order'>][] => {
  // Umlaut, tırnak ve yarım porsiyon bilerek var: metin yolda bozuluyorsa burada görülür.
  const order = [{ name: 'Käsespätzle "groß"', qty: 1500, price: 890 }];
  return [['order', { processType: 'Bestellung-V1', order, processData: orderProcessData(order) }], ['sale', sample(1)], ['refund', sample(-1)]];
};

/**
 * Sertifikasız TSE'ye sipariş, satış ve iade imzalatır; dönen yanıtta fişin ve denetimin istediği her şey var mı bakar.
 * İmzanın matematiği denetlenmez: karekodu denetim uygulamasıyla okutmak yine gerekir.
 */
export async function tryTse(app: App, a: TseAdapter): Promise<FiscalTrial> {
  const serial = posSerial(app);
  const module = currentModule(app);
  const steps: Step[] = [];
  let last: TseSignature | null = null;
  for (const [key, body] of samples()) {
    const from = Date.now();
    try {
      const s = await a.sign({ id: randomUUID(), ...body }, AbortSignal.timeout(app.fiscal.tse.timeoutMs));
      const now = Date.now();
      const qr = signatureQr(serial, body, s).split(';');
      const good: Record<Step['failed'][number], boolean> = {
        number: Number.isInteger(s.number) && s.number > (last?.number ?? 0),
        counter: /^\d+$/.test(s.counter) && BigInt(s.counter) > BigInt(last?.counter ?? 0),
        time: s.start <= s.end && Math.abs(now - s.end) < 5 * 60_000,
        serial: !!s.serial && (!module || module.serial === s.serial),
        signature: !!(s.value && s.publicKey && s.algorithm && s.timeFormat),
        // Sipariş fişe karekodla yazılmaz.
        qr: !!body.order || (qr.length === 12 && [['V0', 0], [serial, 1], [body.processType, 2], [body.processData, 3], [String(s.number), 4], [s.counter, 5], [s.value, 10], [s.publicKey, 11]].every(([v, i]) => qr[i as number] === v)),
      };
      last = s;
      steps.push({ key, ms: now - from, number: s.number, failed: (Object.keys(good) as Step['failed']).filter((k) => !good[k]), error: null });
    } catch (e) {
      steps.push({ key, ms: Date.now() - from, number: null, failed: [], error: errorText(e) });
      break;
    }
  }
  return { ok: steps.length === 3 && steps.every((x) => !x.error && !x.failed.length), steps };
}
