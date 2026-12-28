import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const server = process.env.QR_SERVER ?? `http://localhost:${process.env.QR_PORT ?? 4100}`;
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: Number(process.env.QR_WEB_PORT ?? 5173), strictPort: true, proxy: { '/api': { target: server, changeOrigin: false, ws: true }, '/ws': { target: server, changeOrigin: false, ws: true } } },
  build: {
    target: 'es2022', chunkSizeWarningLimit: 700,
    // Bir dilin bütün metinleri tek dosyada iner.
    rolldownOptions: { output: { codeSplitting: { groups: [{ debugName: 'dil', name: (id) => (/[\\/]locales[\\/](\w+)[\\/]/.exec(id)?.[1] ? `dil-${/[\\/]locales[\\/](\w+)[\\/]/.exec(id)?.[1]}` : null) }] } } },
  },
});
