/** Ayrı süreç: üreticinin cid.dll dosyasını yükler, arayan numarayı ana sürece iletir. */
import koffi from 'koffi';
import type { CidMessage } from './cidshow.ts';

const send = (m: CidMessage, then?: () => void) => void process.send?.(m, undefined, undefined, () => then?.());
const text = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 120) : '');
const fail = (code: string, e: unknown) => send({ t: 'fail', code, detail: (e as Error).message.slice(0, 200) }, () => process.exit(2));

process.on('disconnect', () => process.exit(0));
// Kapanan pencere veya boş olay döngüsü dinlemeyi bitirmesin.
setInterval(() => {}, 60_000);

const load = (path: string) => {
  try {
    return koffi.load(path);
  } catch (e) {
    fail('DLL_BAD', e);
    return null;
  }
};
const lib = load(process.argv[2] ?? '');
if (lib) {
  try {
    const CallerId = koffi.proto('void __cdecl CallerIDCb(str16 serial, str16 line, str16 phone, str16 dateTime, str16 other)');
    const Signal = koffi.proto('void __cdecl SignalCb(str16 model, str16 serial, int s1, int s2, int s3, int s4)');
    const SetEvents = lib.func('SetEvents', 'void', [koffi.pointer(CallerId), koffi.pointer(Signal)]);
    // Geri çağrılar süreç boyunca yaşamalıdır; bırakılırsa dosya boş adrese çağrı yapar.
    const onCall = koffi.register((serial: string, line: string, phone: string, dateTime: string, other: string) => send({ t: 'call', serial: text(serial), line: text(line), phone: text(phone), at: text(dateTime), other: text(other) }), koffi.pointer(CallerId));
    const onSignal = koffi.register((model: string, serial: string) => send({ t: 'signal', model: text(model), serial: text(serial) }), koffi.pointer(Signal));
    SetEvents(onCall, onSignal);
    send({ t: 'ready' });
  } catch (e) {
    fail('DLL_OLD', e);
  }
}
