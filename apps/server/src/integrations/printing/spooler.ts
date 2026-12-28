/** Ayrı süreç: Windows yazıcı kuyruğuna ham bayt gönderir (sürücüden geçmeden). */
import koffi from 'koffi';

const lib = koffi.load('winspool.drv');
const DOC_INFO_1W = koffi.struct('DOC_INFO_1W', { pDocName: 'str16', pOutputFile: 'str16', pDatatype: 'str16' });
const PRINTER_INFO_4W = koffi.struct('PRINTER_INFO_4W', { pPrinterName: 'str16', pServerName: 'str16', Attributes: 'uint32' });
void DOC_INFO_1W;
const OpenPrinter = lib.func('int __stdcall OpenPrinterW(str16 name, _Out_ void **handle, void *defaults)');
const ClosePrinter = lib.func('int __stdcall ClosePrinter(void *handle)');
const StartDoc = lib.func('uint32 __stdcall StartDocPrinterW(void *handle, uint32 level, DOC_INFO_1W *info)');
const EndDoc = lib.func('int __stdcall EndDocPrinter(void *handle)');
const StartPage = lib.func('int __stdcall StartPagePrinter(void *handle)');
const EndPage = lib.func('int __stdcall EndPagePrinter(void *handle)');
const Write = lib.func('int __stdcall WritePrinter(void *handle, void *data, uint32 size, _Out_ uint32 *written)');
const Enum = lib.func('int __stdcall EnumPrintersW(uint32 flags, str16 name, uint32 level, void *buffer, uint32 size, _Out_ uint32 *needed, _Out_ uint32 *count)');

class Fail extends Error {
  readonly partial: boolean;
  constructor(code: string, partial: boolean) {
    super(code);
    this.partial = partial;
  }
}

function print(name: string, data: Buffer): void {
  const handle: [unknown] = [null];
  if (!OpenPrinter(name, handle, null)) throw new Fail('PRINTER_NOT_FOUND', false);
  const h = handle[0];
  try {
    if (!StartDoc(h, 1, { pDocName: 'QrAdisyon', pOutputFile: null, pDatatype: 'RAW' })) throw new Fail('QUEUE_REFUSED', false);
    try {
      if (!StartPage(h)) throw new Fail('QUEUE_REFUSED', false);
      const written: [number] = [0];
      if (!Write(h, data, data.length, written) || written[0] !== data.length) throw new Fail('WRITE_FAILED', written[0] > 0);
      EndPage(h);
    } finally {
      EndDoc(h);
    }
  } finally {
    ClosePrinter(h);
  }
}

function list(): string[] {
  const flags = 0x2 | 0x4; // yerel + bağlı
  const needed: [number] = [0];
  const count: [number] = [0];
  Enum(flags, null, 4, null, 0, needed, count);
  if (!needed[0]) return [];
  const buf = Buffer.alloc(needed[0]);
  if (!Enum(flags, null, 4, buf, buf.length, needed, count)) return [];
  return (koffi.decode(buf, koffi.array(PRINTER_INFO_4W, count[0])) as { pPrinterName: string }[]).map((p) => p.pPrinterName);
}

process.on('message', (m: { id: number; cmd: 'print' | 'list'; name?: string; data?: Uint8Array }) => {
  try {
    const value = m.cmd === 'list' ? list() : print(m.name ?? '', Buffer.from(m.data ?? []));
    process.send?.({ id: m.id, ok: true, value });
  } catch (e) {
    process.send?.({ id: m.id, ok: false, error: (e as Error).message, partial: (e as Fail).partial ?? false });
  }
});
process.on('disconnect', () => process.exit(0));
