import { spawn } from 'node:child_process';

class CupsError extends Error {
  readonly partial = false;
}
function run(cmd: string, args: string[], input?: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'], timeout: 20_000, env: { ...process.env, LC_ALL: 'C' } });
    let out = '';
    let err = '';
    p.stdout.on('data', (d: Buffer) => (out += d));
    p.stderr.on('data', (d: Buffer) => (err += d));
    p.stdin.on('error', () => {});
    p.on('error', (e: NodeJS.ErrnoException) => reject(new CupsError(e.code === 'ENOENT' ? 'NO_CUPS' : 'QUEUE_REFUSED')));
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new CupsError(/exist|unknown|no such/i.test(err) ? 'PRINTER_NOT_FOUND' : 'QUEUE_REFUSED'))));
    p.stdin.end(input);
  });
}
/** Linux ve Mac'te USB yazıcı sistemin kendi kuyruğundan (CUPS) çalışır. Fiş, sürücü değiştirmesin diye ham gönderilir. */
export const cupsPrinters = async (): Promise<string[]> => (await run('lpstat', ['-e'])).split('\n').map((x) => x.trim()).filter(Boolean);
export const cupsPrint = async (name: string, data: Buffer): Promise<void> => void (await run('lp', ['-d', name, '-o', 'raw', '-t', 'ubiPos', '-'], data));
