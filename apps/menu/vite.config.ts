import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const server = process.env.UBIPOS_GUEST_SERVER ?? `http://localhost:${process.env.UBIPOS_GUEST_PORT ?? 4180}`;
export default defineConfig({
  plugins: [react()],
  server: { port: Number(process.env.UBIPOS_MENU_PORT ?? 5174), strictPort: true, proxy: { '/api': { target: server, changeOrigin: false } } },
  // Yazı tipleri CSS'in içine gömülmez: yalnız seçilen temanınki iner, güvenlik kuralı da gömülü veriye izin vermez.
  build: { target: 'es2022', assetsInlineLimit: 0, modulePreload: { polyfill: false } },
});
