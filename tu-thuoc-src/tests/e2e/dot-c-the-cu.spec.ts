import { test, expect } from '@playwright/test';
import { signUp } from './helpers';
// Tái hiện trang trắng khi một tab cũ (bản trước, CSDL trình duyệt phiên bản 1) còn mở.
test('C05 thẻ bản cũ còn mở: bản mới vẫn mở được, báo đóng thẻ cũ', async ({ browser }) => {
  const ctx = await browser.newContext();
  const a = await ctx.newPage();
  const email = `trong${Date.now()}@example.com`;
  await signUp(a, email);
  await a.getByLabel('Tên gia đình').fill('Nhà thử');
  await a.getByText('Tôi chưa được ai mời').click();
  await a.getByRole('button', { name: 'Tạo gia đình' }).click();
  await a.getByRole('button', { name: 'Bật Tủ thuốc' }).click();
  await expect(a.getByRole('heading', { name: /^Chào/ })).toBeVisible();
  // Giả lập tab cũ: xoá CSDL rồi mở lại ở phiên bản 1 và giữ kết nối (như bản build trước).
  const old = await ctx.newPage();
  await old.goto('/tu-thuoc/icons/favicon-32.png');
  await a.close();
  await old.evaluate(() => new Promise<void>((res) => {
    const d = indexedDB.deleteDatabase('tu-thuoc');
    d.onsuccess = d.onerror = d.onblocked = () => {
      const r = indexedDB.open('tu-thuoc', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('cache', { keyPath: 'key' });
      r.onsuccess = () => { (window as any).keep = r.result; res(); };
    };
  }));
  const b = await ctx.newPage();
  const errs: string[] = [];
  b.on('pageerror', (e) => errs.push(e.message));
  await b.goto('/tu-thuoc/');
  await expect(b.getByRole('heading', { name: /^Chào/ })).toBeVisible({ timeout: 15000 });
  await expect(b.getByText('Tủ thuốc đang mở ở một thẻ khác bằng bản cũ')).toBeVisible();
  // Đóng thẻ cũ rồi tải lại: hết cảnh báo, CSDL được nâng cấp bình thường.
  await old.close();
  await b.reload();
  await expect(b.getByRole('heading', { name: /^Chào/ })).toBeVisible();
  await expect(b.getByText('Tủ thuốc đang mở ở một thẻ khác bằng bản cũ')).toHaveCount(0);
  expect(errs).toEqual([]);
});

test('C06 không tải được tệp app: hiện lý do, không để trang trắng', async ({ page }) => {
  await page.route(/\/tu-thuoc\/assets\/.*\.js$/, (r) => r.fulfill({ status: 404, body: 'not found' }));
  await page.goto('/tu-thuoc/');
  await expect(page.getByText('Đang mở Tủ thuốc…')).toBeVisible();
  await expect(page.getByText(/Lỗi: không tải được .*assets/)).toBeVisible();
});
