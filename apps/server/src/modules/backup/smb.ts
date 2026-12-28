import koffi from 'koffi';

/** \\sunucu\paylaşım\klasör; "smb://nas/yedek" ve "//nas/yedek" yazımları da kabul edilir. */
export function uncPath(raw: string): { share: string; path: string } | null {
  const parts = raw.trim().replace(/^smb:/i, '').split(/[\\/]+/).filter(Boolean);
  if (parts.length < 2 || parts.some((p) => p === '..' || /[<>:"|?*]/.test(p))) return null;
  return { share: `\\\\${parts[0]}\\${parts[1]}`, path: `\\\\${parts.join('\\')}` };
}

const CODES: Record<number, string> = { 5: 'SMB_DENIED', 53: 'SMB_UNREACHABLE', 64: 'SMB_UNREACHABLE', 65: 'SMB_DENIED', 67: 'SMB_NO_SHARE', 86: 'SMB_LOGIN', 1203: 'SMB_UNREACHABLE', 1231: 'SMB_UNREACHABLE', 1326: 'SMB_LOGIN', 1330: 'SMB_LOGIN', 1331: 'SMB_LOGIN', 1909: 'SMB_LOGIN' };
type Async = { async: (...a: unknown[]) => void };
let api: { add: Async; cancel: Async } | null = null;
function load() {
  if (api) return api;
  const mpr = koffi.load('mpr.dll');
  koffi.struct('NETRESOURCEW', { dwScope: 'uint32', dwType: 'uint32', dwDisplayType: 'uint32', dwUsage: 'uint32', lpLocalName: 'str16', lpRemoteName: 'str16', lpComment: 'str16', lpProvider: 'str16' });
  api = {
    add: mpr.func('uint32 __stdcall WNetAddConnection2W(NETRESOURCEW *res, str16 password, str16 user, uint32 flags)') as unknown as Async,
    cancel: mpr.func('uint32 __stdcall WNetCancelConnection2W(str16 name, uint32 flags, int force)') as unknown as Async,
  };
  return api;
}
const call = (fn: Async, ...args: unknown[]) => new Promise<number>((resolve, reject) => fn.async(...args, (e: Error | null, r: number) => (e ? reject(e) : resolve(r))));

/**
 * NAS'a kullanıcı adıyla bağlanır. Program Windows hizmeti olarak çalıştığından kişinin kayıtlı ağ parolalarını göremez.
 * Parola komut satırına yazılmaz, sürücü harfi açılmaz ve Windows'a kaydedilmez.
 */
export async function connectShare(share: string, user: string, password: string): Promise<() => Promise<void>> {
  if (process.platform !== 'win32') throw new Error('WINDOWS_ONLY');
  const { add, cancel } = load();
  const code = await call(add, { dwScope: 0, dwType: 1, dwDisplayType: 0, dwUsage: 0, lpLocalName: null, lpRemoteName: share, lpComment: null, lpProvider: null }, user ? password : null, user || null, 4);
  // 1219: bu sunucuya başka kimlikle zaten bağlanılmış; var olan bağlantı kullanılır ve kapatılmaz.
  if (code === 1219) return async () => {};
  const name = CODES[code] ?? `SMB_${code}`;
  if (code) throw new Error(!user && (name === 'SMB_LOGIN' || name === 'SMB_DENIED') ? 'SMB_NEEDS_USER' : name);
  // Kullanıcı adı yazılmadıysa bağlantı bu programa ait olmayabilir; kapatılmaz.
  if (!user) return async () => {};
  return async () => void (await call(cancel, share, 0, 1).catch(() => 0));
}
