import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { collect, notices } from '../scripts/licenses.ts';

const slash = (p: string) => p.replaceAll('\\', '/');
const here = slash(dirname(fileURLToPath(import.meta.url)));
const root = dirname(here);
const server = `${root}/apps/server/src/`;
/** Depo adı; sayfa https://ubden.github.io/<ad>/ altında açılır. */
const base = process.env.DEMO_BASE ?? '/ubiPos/';

const REST = `${here}/src/node/rest.ts`;
const NET = `${here}/src/node/net.ts`;
const FS = `${here}/src/node/fs.ts`;
const PLUGIN = `${here}/src/node/plugin.ts`;
const NOTHING = `${here}/src/node/nothing.ts`;
/** Tarayıcıda olmayan modüller ve yerlerine geçenler. */
const STANDIN: Record<string, string> = {
  'better-sqlite3': `${here}/src/node/sqlite.ts`, '@napi-rs/canvas': `${here}/src/node/canvas.ts`, koffi: NOTHING, nodemailer: NOTHING, fastify: `${here}/src/node/fastify.ts`,
  '@fastify/cookie': PLUGIN, '@fastify/multipart': PLUGIN, '@fastify/static': PLUGIN, '@fastify/websocket': PLUGIN, '@fastify/rate-limit': PLUGIN,
  'node:fs': FS, 'node:fs/promises': FS, 'node:net': NET, 'node:tls': NET, 'node:http': NET, 'node:https': NET,
  'node:os': REST, 'node:url': REST, 'node:util': REST, 'node:stream': REST, 'node:stream/promises': REST, 'node:child_process': REST,
  ...Object.fromEntries(['crypto', 'zlib', 'path', 'events', 'worker_threads'].map((x) => [`node:${x}`, `${here}/src/node/${x}.ts`])),
};
/** Programın kendi modüllerinden demoda değişenler. */
const INSTEAD: Record<string, string> = { 'integrations/printing/render.ts': 'render', 'modules/backup/service.ts': 'backup', 'db/pg/open.ts': 'postgres', 'modules/updates/service.ts': 'updates' };

export function inBrowser(): Plugin {
  return {
    name: 'ubipos-tarayicida', enforce: 'pre',
    resolveId(source, importer) {
      const stand = STANDIN[source];
      if (stand) return stand;
      const from = slash(importer ?? '');
      if (!source.startsWith('.')) return undefined;
      const target = slash(resolve(dirname(from), source));
      // Üstteki demo şeridinin yerini sayfanın kendi şeridi tutar.
      if (from.includes('/apps/web/src/') && target.endsWith('/features/setup/demo-bar.tsx')) return `${here}/src/instead/demo-bar.ts`;
      const other = from.startsWith(server) && target.startsWith(server) ? INSTEAD[target.slice(server.length)] : undefined;
      return other && `${here}/src/instead/${other}.ts`;
    },
    transform(code, id) {
      const file = slash(id);
      if (file.endsWith('/apps/web/src/styles.css')) return `${code}\n@source '../../../apps/web/src';\n`;
      if (!file.startsWith(server) || !file.endsWith('.ts')) return undefined;
      const place = `/app/src/${file.slice(server.length)}`;
      return code.replaceAll('import.meta.dirname', JSON.stringify(dirname(place))).replaceAll('import.meta.url', JSON.stringify(`file://${place}`));
    },
  };
}
/** GitHub Pages bilmediği adreste 404.html gösterir; /floor gibi adresler de programı açar. */
const pages: Plugin = {
  name: 'ubipos-sayfalar', apply: 'build',
  closeBundle() {
    const out = `${here}/dist`;
    copyFileSync(`${out}/index.html`, `${out}/404.html`);
    mkdirSync(`${out}/qr`, { recursive: true });
    copyFileSync(`${out}/index.html`, `${out}/qr/index.html`);
    for (const f of ['sw.js', 'shots', 'badge.png', 'icon-maskable.png', 'icon-512.png']) rmSync(`${out}/${f}`, { recursive: true, force: true });
    writeFileSync(`${out}/license.txt`, readFileSync(`${root}/LICENSE`));
    writeFileSync(`${out}/licenses.txt`, notices(collect(['demo'])));
  },
};

export default defineConfig({
  root: here, base, publicDir: '../apps/web/public',
  plugins: [inBrowser(), react(), tailwindcss(), pages],
  define: { 'import.meta.env.VITE_MENU_URL': JSON.stringify(`${base}qr`) },
  resolve: { alias: { '@': `${root}/apps/web/src` } },
  worker: { format: 'es', plugins: () => [inBrowser()] },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  build: {
    target: 'es2023', chunkSizeWarningLimit: 4000, assetsInlineLimit: 0,
    rolldownOptions: { output: { codeSplitting: { groups: [{ debugName: 'dil', name: (id) => (/locales[\\/](\w+)[\\/]/.exec(id)?.[1] ? `dil-${/locales[\\/](\w+)[\\/]/.exec(id)?.[1]}` : null) }] } } },
  },
  server: { fs: { allow: [root] } },
});
