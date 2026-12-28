/** Windows araçları: C# derleyicisi her Windows'ta, makeappx Windows SDK'dadır. */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Windows PowerShell 5.1; PowerShell 7 içinden açılınca onun modül yolunu devralıp sertifika ve paket komutlarını bulamaz. */
export function powershell(command: string): string {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toLowerCase() !== 'psmodulepath'));
  return execFileSync('powershell', ['-NoProfile', '-c', `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; ${command}`], { encoding: 'utf8', env }).trim();
}
const root = resolve(import.meta.dirname, '..');
export function compile(out: string, kind: 'exe' | 'winexe', sources: string[], refs: string[]): void {
  const csc = join(process.env.WINDIR ?? 'C:\\Windows', 'Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe');
  execFileSync(csc, ['/nologo', '/optimize+', '/utf8output', `/target:${kind}`, '/platform:x64', `/win32icon:${join(root, 'installer/ubiPos.ico')}`, `/out:${out}`, ...refs.map((r) => `/r:${r}`), ...sources.map((s) => join(root, 'installer/service', s))], { stdio: 'inherit' });
}
/** Kurulu en yeni SDK'daki araç. */
export function kit(tool: string): string {
  const bin = 'C:\\Program Files (x86)\\Windows Kits\\10\\bin';
  const versions = existsSync(bin) ? readdirSync(bin).filter((v) => /^10\./.test(v)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })) : [];
  const found = versions.map((v) => join(bin, v, 'x64', tool)).find(existsSync);
  if (!found) throw new Error(`${tool} bulunamadı. Windows SDK kurun: https://developer.microsoft.com/windows/downloads/windows-sdk/`);
  return found;
}
