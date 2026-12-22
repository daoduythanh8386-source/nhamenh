import { expect, test } from '@playwright/test';
import { signIn, signUp } from './helpers';

// App Nhà Tôi cũ và Tủ thuốc sống chung trên cùng tên miền mà không ảnh hưởng nhau.
test.describe.configure({ mode: 'serial' });

test('C01 app Nhà Tôi vẫn mở bình thường và có nút Tủ thuốc', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page).toHaveTitle(/Nhà Tôi/);
  await expect(page.locator('#root')).not.toBeEmpty();
  const btn = page.getByRole('link', { name: 'Mở Tủ thuốc gia đình' });
  await expect(btn).toBeVisible();
  await btn.click();
  await expect(page).toHaveURL(/\/tu-thuoc\/$/);
  await expect(page.getByRole('heading', { name: 'Tủ thuốc gia đình' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('C02 nếu file lối vào lỗi, app Nhà Tôi vẫn chạy', async ({ page }) => {
  await page.route('**/tu-thuoc/loi-vao.js', (r) => r.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await expect(page.locator('#root')).not.toBeEmpty();
  await expect(page.getByRole('link', { name: 'Mở Tủ thuốc gia đình' })).toHaveCount(0);
});

test('C03 dùng Tủ thuốc không đụng dữ liệu Nhà Tôi trên máy (localStorage nhaminh.*)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#root')).not.toBeEmpty();
  // Để app Nhà Tôi tự ghi dữ liệu của nó, rồi đổi một giá trị để nhận ra.
  await page.waitForFunction(() => localStorage.getItem('nhaminh.data.v1') !== null);
  await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('nhaminh.data.v1')!);
    d.family.name = 'Nhà thử nghiệm C03';
    localStorage.setItem('nhaminh.data.v1', JSON.stringify(d));
  });
  const before = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith('nhaminh.')).map((k) => [k, localStorage.getItem(k)])));
  await signUp(page, 'coexist@test.vn');
  await expect(page.getByText('Tài khoản này chưa thuộc gia đình nào.')).toBeVisible();
  await page.getByRole('button', { name: 'Đăng xuất' }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
  const after = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith('nhaminh.')).map((k) => [k, localStorage.getItem(k)])));
  expect(after).toEqual(before);
  await page.goto('/');
  await expect(page.locator('#root')).not.toBeEmpty();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('nhaminh.data.v1')!).family.name)).toBe('Nhà thử nghiệm C03');
});

test('C04 mất mạng: /tu-thuoc/ mở Tủ thuốc (không nhầm sang app cũ), / vẫn mở app cũ', async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.goto('/tu-thuoc/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await signIn(page, 'coexist@test.vn');
  await expect(page.getByText('Tài khoản này chưa thuộc gia đình nào.')).toBeVisible();
  const scopes = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map((r) => new URL(r.scope).pathname).sort());
  expect(scopes).toEqual(['/', '/tu-thuoc/']);
  await ctx.setOffline(true);
  await page.goto('/tu-thuoc/');
  await expect(page).toHaveTitle(/Tủ thuốc/);
  await expect(page.getByText('Tài khoản này chưa thuộc gia đình nào.')).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveTitle(/Nhà Tôi/);
  await expect(page.locator('#root')).not.toBeEmpty();
  await ctx.close();
});
