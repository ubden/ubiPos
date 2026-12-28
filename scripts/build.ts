/**
 * Dağıtım paketini hazırlar: installer/build (çalışan program) ve installer/output (Windows'ta kurulum dosyası, Linux ve Mac'te arşiv).
 *   node scripts/build.ts            her şey
 *   node scripts/build.ts --no-setup yalnız installer/build
 *   node scripts/build.ts --docker   yalnız installer/build, node programı olmadan (Dockerfile kullanır)
 * Paket, üzerinde çalıştığı sistem içindir. Sunucu tek dosyaya toplanır, node programı bu komutu çalıştıran sürümden alınır.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, globSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { collect, find, notices, unfit } from './licenses.ts';
import { compile } from './windows.ts';

const root = resolve(import.meta.dirname, '..');
const out = join(root, 'installer/build');
const server = join(root, 'apps/server');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
const run = (cmd: string, args: string[], cwd = root) => execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: cmd === 'pnpm' });
const step = (text: string) => console.log(`\n· ${text}`);
const docker = process.argv.includes('--docker');
const windows = process.platform === 'win32';
const target = `${process.platform}-${process.arch}`;
if (!['win32-x64', 'linux-x64', 'linux-arm64', 'darwin-x64', 'darwin-arm64'].includes(target)) throw new Error(`${target} için paket hazırlanmaz.`);

step('Lisanslar');
const packages = collect();
const bad = unfit(packages);
if (bad.length) throw new Error(`AGPL ile dağıtılamayan paket: ${bad.map((p) => `${p.name} (${p.license})`).join(', ')}`);

step('Arayüzler');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
run('pnpm', ['--filter', '@ubipos/web', 'run', 'build']);
run('pnpm', ['--filter', '@ubipos/menu', 'run', 'build']);
for (const [from, to] of [['web', 'web'], ['menu', 'menu']] as const) cpSync(join(root, 'apps', from, 'dist'), join(out, to), { recursive: true });

step('Sunucu');
/** Ana sürecin yanında ayrı süreç ya da iş parçacığı olarak açılan dosyalar; kod bunları yanındaki .js adıyla arar. */
const sides = globSync('src/**/{spooler,snapshot,*-worker,*-child}.ts', { cwd: server });
const native = ['better-sqlite3', 'koffi', '@napi-rs/canvas'];
await build({
  absWorkingDir: server, entryPoints: { server: 'src/main.ts', ...Object.fromEntries(sides.map((f) => [basename(f, '.ts'), f])) },
  outdir: out, bundle: true, platform: 'node', target: 'node24', format: 'esm', minifySyntax: true, legalComments: 'none', logLevel: 'warning', external: native,
  banner: { js: "import { createRequire as __cr } from 'node:module'; import { fileURLToPath as __fp } from 'node:url'; import { dirname as __dn } from 'node:path'; const require = __cr(import.meta.url); const __filename = __fp(import.meta.url); const __dirname = __dn(__filename);" },
  define: { 'process.env.NODE_ENV': '"production"' },
});
writeFileSync(join(out, 'package.json'), `${JSON.stringify({ name: 'ubipos', version, private: true, type: 'module', license: 'AGPL-3.0-or-later', channel: docker ? 'docker' : 'package' }, null, 2)}\n`);
for (const [from, to] of [['apps/server/migrations', 'migrations'], ['apps/server/assets', 'assets'], ['packages/i18n/locales', 'locales']] as const) cpSync(join(root, from), join(out, to), { recursive: true });

step('İkili paketler');
const copyPackage = (name: string, from: string, keep: (path: string) => boolean): string => {
  const dir = find(name, from);
  if (!dir) throw new Error(`${name} kurulu değil`);
  cpSync(dir, join(out, 'node_modules', name), { recursive: true, filter: (p) => keep(p.slice(dir.length).replaceAll('\\', '/')) });
  return dir;
};
copyPackage('better-sqlite3', server, (p) => !/^\/(src|deps|binding\.gyp|README)/.test(p) && (!p.startsWith('/prebuilds/') || p.endsWith(`/${target}.node`)));
const koffi = copyPackage('koffi', server, (p) => !/^\/(vendor|doc|lib|CHANGELOG|README)/.test(p) && !/\.(cc|cpp|c|hh?|hpp|S|asm|inc|txt|def)$/.test(p.replace('/LICENSE.txt', '')));
copyPackage(`@koromix/koffi-${target}`, koffi, () => true);
const canvas = copyPackage('@napi-rs/canvas', server, (p) => !p.endsWith('README.md'));
copyPackage(`@napi-rs/canvas-${target}${windows ? '-msvc' : process.platform === 'linux' ? '-gnu' : ''}`, canvas, () => true);
if (!docker) copyFileSync(process.execPath, join(out, windows ? 'node.exe' : 'node'));

if (windows) {
  step('Windows hizmeti ve simge');
  copyFileSync(join(root, 'installer/ubiPos.ico'), join(out, 'ubiPos.ico'));
  compile(join(out, 'ubiPos.exe'), 'exe', ['Server.cs', 'Service.cs'], ['System.ServiceProcess.dll']);
} else if (!docker) {
  copyFileSync(join(root, 'installer/unix/install.sh'), join(out, 'install.sh'));
  for (const f of ['node', 'install.sh']) chmodSync(join(out, f), 0o755);
}

step('Kaynak kodu ve bildirimler');
const text = `${notices(packages)}\n${'='.repeat(78)}\nNode.js ${process.version} (MIT)\nhttps://github.com/nodejs/node/blob/${process.version}/LICENSE\n`;
copyFileSync(join(root, 'LICENSE'), join(out, 'LICENSE.txt'));
// AGPL: programı ağdan kullanan herkes çalışan sürümün kaynağını alabilmelidir.
if (execFileSync('git', ['status', '--porcelain'], { cwd: root }).length) console.warn('  Uyarı: kaydedilmemiş değişiklik var; source.zip son kaydı içerir.');
run('git', ['archive', '--format=zip', `--output=${join(out, 'web/source.zip')}`, 'HEAD']);
copyFileSync(join(out, 'web/source.zip'), join(out, 'menu/source.zip'));
for (const dir of ['web', 'menu']) {
  writeFileSync(join(out, dir, 'licenses.txt'), text);
  copyFileSync(join(root, 'LICENSE'), join(out, dir, 'license.txt'));
}

step('Sıkıştırma');
// Sunucu hazır sıkıştırılmış dosyayı gönderir; satış sırasında işlemci harcanmaz.
for (const f of globSync('{web,menu}/**/*.{js,css,html,svg,webmanifest,txt}', { cwd: out }).map((x) => join(out, x))) {
  const raw = readFileSync(f);
  if (raw.length < 1024) continue;
  writeFileSync(`${f}.br`, brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }));
  writeFileSync(`${f}.gz`, gzipSync(raw, { level: 9 }));
}

if (!windows && !docker && !process.argv.includes('--no-setup')) {
  step('Arşiv');
  const name = `ubiPos-${version}-${process.platform === 'darwin' ? 'mac' : 'linux'}-${process.arch}`;
  const file = join(root, `installer/output/${name}.tar.gz`);
  mkdirSync(join(root, 'installer/output'), { recursive: true });
  const stage = join(root, 'installer', name);
  renameSync(out, stage);
  try {
    // Mac'in ek dosya bilgileri (._*) arşive girmesin.
    execFileSync('tar', ['-czf', file, name], { cwd: join(root, 'installer'), stdio: 'inherit', env: { ...process.env, COPYFILE_DISABLE: '1' } });
  } finally {
    renameSync(stage, out);
  }
  copyFileSync(join(root, 'installer/unix/install.sh'), join(root, 'installer/output/install.sh'));
  console.log(`\n${file} (${(statSync(file).size / 1_048_576).toFixed(1)} MB)`);
}
if (windows && !docker && !process.argv.includes('--no-setup')) {
  step('Kurulum dosyası');
  const iscc = [process.env.ISCC, 'C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe', 'C:\\Program Files\\Inno Setup 7\\ISCC.exe', join(root, 'node_modules/innosetup/bin/ISCC.exe')].find((p) => p && existsSync(p));
  if (!iscc) throw new Error('Inno Setup bulunamadı. https://jrsoftware.org/isdl.php adresinden kurun veya ISCC değişkeninde ISCC.exe yolunu verin.');
  run(iscc, ['/Q', `/DAppVersion=${version}`, 'ubipos.iss'], join(root, 'installer'));
  const file = join(root, `installer/output/ubiPos-Setup-${version}.exe`);
  console.log(`\n${file} (${(statSync(file).size / 1_048_576).toFixed(1)} MB)`);
}
