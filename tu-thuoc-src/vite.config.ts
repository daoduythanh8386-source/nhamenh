import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

// Đóng dấu phiên bản vào tên cache của service worker sau mỗi lần build.
const stampSw = () => ({
  name: 'stamp-sw',
  apply: 'build' as const,
  closeBundle() {
    const f = path.resolve(__dirname, '../tu-thuoc/sw.js');
    if (fs.existsSync(f)) fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('__BUILD__', Date.now().toString(36)));
  },
});

// App chạy ở https://nhamenh.vercel.app/tu-thuoc/ ; bản build ghi ra ../tu-thuoc (thư mục Vercel phục vụ).
export default defineConfig({
  base: '/tu-thuoc/',
  plugins: [react(), stampSw()],
  build: { outDir: '../tu-thuoc', emptyOutDir: true, assetsDir: 'assets', sourcemap: false },
  server: { port: 5174 },
  test: { environment: 'jsdom', include: ['tests/unit/**/*.test.ts'] },
} as any);
