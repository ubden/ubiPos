/** Geliştirme: sunucu, personel arayüzü ve misafir menüsü birlikte çalışır. */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

const jobs = [
  ['sunucu', 'node', ['--watch-path=apps/server/src', '--watch-path=packages', 'apps/server/src/main.ts']],
  ['arayüz', 'pnpm', ['--filter', '@ubipos/web', 'run', 'dev']],
  ...(existsSync('apps/menu/index.html') ? [['menü', 'pnpm', ['--filter', '@ubipos/menu', 'run', 'dev']] as const] : []),
] as const;
// Yönetim ekranındaki önizleme geliştirmede menünün vite sunucusunu gösterir; kapıyı sunucu da bilmelidir.
const children = jobs.map(([name, cmd, args]) => {
  const c = spawn(cmd, [...args], { shell: process.platform === 'win32', env: { UBIPOS_MENU_PORT: '5174', ...process.env, FORCE_COLOR: '1' } });
  const tag = `\x1b[36m[${name}]\x1b[0m `;
  for (const s of [c.stdout, c.stderr]) s.on('data', (d: Buffer) => process.stdout.write(`${tag}${d.toString().trimEnd().replaceAll('\n', `\n${tag}`)}\n`));
  c.on('exit', (code) => code && console.log(`${tag}durdu (${code})`));
  return c;
});
process.on('SIGINT', () => {
  for (const c of children) c.kill();
  process.exit(0);
});
