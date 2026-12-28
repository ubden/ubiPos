import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { collect, notices } from '../../scripts/licenses.ts';

const server = process.env.UBIPOS_SERVER ?? `http://localhost:${process.env.UBIPOS_PORT ?? 4100}`;
const root = fileURLToPath(new URL('../../', import.meta.url));
/** Hakkında sayfasının dosyaları: pakette scripts/build.ts koyar, geliştirmede istenince hazırlanır. */
const LEGAL: Record<string, [type: string, body: () => string | Buffer]> = {
  '/license.txt': ['text/plain; charset=utf-8', () => readFileSync(`${root}LICENSE`)],
  '/licenses.txt': ['text/plain; charset=utf-8', () => notices(collect())],
  '/source.zip': ['application/zip', () => execFileSync('git', ['archive', '--format=zip', 'HEAD'], { cwd: root, maxBuffer: 1e9 })],
};
const legal: Plugin = {
  name: 'legal',
  configureServer: (s) => void s.middlewares.use((req, res, next) => {
    const file = LEGAL[req.url ?? ''];
    if (!file) return next();
    res.setHeader('content-type', file[0]);
    res.end(file[1]());
  }),
};
/** Telefonun önceden indireceği dosyalar (public/sw.js). */
const files: Plugin = {
  name: 'files', apply: 'build',
  generateBundle(_, bundle) {
    this.emitFile({ type: 'asset', fileName: 'files.json', source: JSON.stringify(Object.keys(bundle).filter((f) => f.startsWith('assets/')).map((f) => `/${f}`)) });
  },
};
export default defineConfig({
  plugins: [react(), tailwindcss(), legal, files],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: Number(process.env.UBIPOS_WEB_PORT ?? 5173), strictPort: true, proxy: { '/api': { target: server, changeOrigin: false, ws: true }, '/ws': { target: server, changeOrigin: false, ws: true } } },
  build: {
    target: 'es2022', chunkSizeWarningLimit: 700,
    // Bir dilin bütün metinleri tek dosyada iner.
    rolldownOptions: { output: { codeSplitting: { groups: [{ debugName: 'dil', name: (id) => (/[\\/]locales[\\/](\w+)[\\/]/.exec(id)?.[1] ? `dil-${/[\\/]locales[\\/](\w+)[\\/]/.exec(id)?.[1]}` : null) }] } } },
  },
});
