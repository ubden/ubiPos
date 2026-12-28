/**
 * Store paketini geçici bir sertifikayla imzalayıp kurar, açar, dener ve kaldırır: node e2e/store.ts
 * Makinenin güvenilen sertifikalarına ekleme yaptığı için yalnız GitHub'ın geçici makinesinde çalışır.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, globSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { kit } from '../scripts/windows.ts';

if (!process.env.GITHUB_ACTIONS) throw new Error('Yalnız GitHub Actions üzerinde çalışır.');
const ok = (name: string, value: unknown) => {
  console.log(`${value ? 'tamam ' : 'HATA  '} ${name}`);
  if (!value) process.exitCode = 1;
};
const ps = (c: string) => execFileSync('powershell', ['-NoProfile', '-c', `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; ${c}`], { encoding: 'utf8' }).trim();
const healthy = () => fetch('http://localhost:4100/api/health', { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false);
const until = async (want: boolean, ms: number) => {
  const t = Date.now();
  for (; Date.now() - t < ms; await new Promise((r) => setTimeout(r, 200))) if ((await healthy()) === want) return Date.now() - t || 1;
  return 0;
};

const [file] = globSync('installer/output/store/*.msix', { cwd: resolve(import.meta.dirname, '..') }).map((f) => resolve(import.meta.dirname, '..', f));
if (!file) throw new Error('Önce node scripts/store.ts');
// Dağıtılacak dosya imzasız kalır, kopyası imzalanır.
const signed = join(process.env.RUNNER_TEMP as string, 'deneme.msix');
copyFileSync(file, signed);
const publisher = ps(`Add-Type -A System.IO.Compression.FileSystem; $z=[IO.Compression.ZipFile]::OpenRead('${file}'); $r=New-Object IO.StreamReader($z.GetEntry('AppxManifest.xml').Open()); ([xml]$r.ReadToEnd()).Package.Identity.Publisher`);
const thumb = ps(`$c=New-SelfSignedCertificate -Type Custom -Subject '${publisher}' -KeyUsage DigitalSignature -CertStoreLocation Cert:\\CurrentUser\\My -TextExtension '2.5.29.37={text}1.3.6.1.5.5.7.3.3','2.5.29.19={text}'; Export-Certificate $c -FilePath $env:RUNNER_TEMP\\d.cer | Out-Null; Import-Certificate $env:RUNNER_TEMP\\d.cer -CertStoreLocation Cert:\\LocalMachine\\TrustedPeople | Out-Null; $c.Thumbprint`);
execFileSync(kit('signtool.exe'), ['sign', '/fd', 'SHA256', '/sha1', thumb, signed], { stdio: 'inherit' });

ps(`Add-AppxPackage '${signed}'`);
const pack = JSON.parse(ps("Get-AppxPackage | Where-Object InstallLocation -like '*ubiPos*' | Select-Object Name,PackageFullName,PackageFamilyName,InstallLocation | ConvertTo-Json")) as Record<'PackageFullName' | 'PackageFamilyName' | 'InstallLocation', string>;
ok(`kuruldu: ${pack.PackageFullName}`, pack.PackageFamilyName);
ps(`Start-Process 'shell:AppsFolder\\${pack.PackageFamilyName}!ubiPos'`);
const t = await until(true, 60_000);
ok(`açıldı, ${t} ms`, t);
const running = () => ps(`(Get-CimInstance Win32_Process | Where-Object ExecutablePath -like '${pack.InstallLocation}*' | ForEach-Object Name) -join ' '`);
ok(`çalışanlar: ${running()}`, /node\.exe/.test(running()));
const boot = (await (await fetch('http://localhost:4100/api/bootstrap')).json()) as Record<string, unknown>;
ok(`ilk kurulum bekliyor: ${JSON.stringify(boot).slice(0, 80)}`, boot);
ok('kayıtlar kişinin klasöründe', existsSync(join(homedir(), 'ubiPos', 'ubipos.db')));
const rules = ps("Get-NetFirewallRule -PolicyStore ActiveStore | Where-Object { $_.DisplayName -like '*ubiPos*' -or $_.PackageFamilyName -like '*ubiPos*' -or $_.Owner } | Get-NetFirewallPortFilter | ForEach-Object LocalPort | Sort-Object -Unique");
ok(`güvenlik duvarı: ${rules.replace(/\s+/g, ' ')}`, /4100/.test(rules));

ps(`Stop-Process -Name ubiPos -Force; Remove-AppxPackage '${pack.PackageFullName}'`);
ok('kaldırıldı', (await until(false, 20_000)) && !existsSync(pack.InstallLocation));
ok('kaldırınca kayıtlar duruyor', existsSync(join(homedir(), 'ubiPos', 'ubipos.db')));
