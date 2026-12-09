import { defineConfig, devices } from '@playwright/test';

// Kiểm thử đầu cuối trên trang thử /tmp/e2e-site (xem tests/e2e/prepare.sh) với máy chủ giả lập Supabase.
// Dùng Chrome có sẵn trên máy (không tải trình duyệt).
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  globalSetup: './tests/e2e/global-setup.ts',
  use: {
    ...devices['Pixel 7'],
    baseURL: 'http://localhost:4173',
    launchOptions: { executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] },
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    serviceWorkers: 'allow',
    trace: 'off',
  },
  webServer: [
    { command: 'node dev-server/server.mjs', url: 'http://localhost:54321/health', reuseExistingServer: false },
    { command: 'node tests/e2e/static-server.mjs /tmp/e2e-site 4173', url: 'http://localhost:4173/', reuseExistingServer: false },
  ],
});
